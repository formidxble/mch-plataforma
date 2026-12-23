import { beforeEach, describe, expect, it } from 'vitest';
import { MATERIAL_FOLDERS, materialActions } from '../../backends/api-material/src/actions';
import { materialAuthorize, materialPrepareOps, materialRecordFilter } from '../../backends/api-material/src/policy';
import { adminActions } from '../../backends/shared/admin';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from './simulator';

let env: SimEnv;

function session(sub: string, role: Role, extra: string[] = [], revoked: string[] = []): SessionInput {
  return { sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, extra, revoked), courses: courseScope(role, role === 'docente' ? ['crs_1a'] : []), replacesUserId: null, sessionVer: 0 };
}
const ADMIN = session('usr_admin', 'admin');
const ADMIN_SIN_QRN = session('usr_admin2', 'admin', [], ['material.quarantine_admin']);
const UTP = session('usr_utp', 'directivo_utp');
const DOC = session('usr_doc', 'docente');
const DOC_B = session('usr_docb', 'docente');
const CONV = session('usr_conv', 'convivencia');

const FOLDERS = { entrada: 'carpeta_entrada_0001', banco: 'carpeta_banco_00001', archivo: 'carpeta_archivo_0001', cuarentena: 'carpeta_cuarentena_01' };
const b64 = (n: number) => Buffer.alloc(n, 7).toString('base64');

function router() {
  return createRouter({
    service: 'API_MATERIAL',
    version: '0.3.0',
    schema: env.schema,
    servedBooks: ['DB_MATERIAL'],
    deps: { ...env },
    authorize: materialAuthorize,
    recordFilter: materialRecordFilter,
    prepareOps: materialPrepareOps,
    actions: {
      ...materialActions(() => env.drive),
      ...adminActions(['DB_MATERIAL'], { importTables: { materials: ['material.relocate'] }, drive: () => env.drive }),
    },
    logger: { error: () => {}, warn: () => {} },
  });
}

function post(user: SessionInput, action: string, payload: Record<string, unknown> = {}) {
  const token = signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return router().handlePost(JSON.stringify({ action, token, payload }));
}
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
const data = <T = Record<string, unknown>>(r: unknown) => (r as ApiSuccess).data as T;

function rows(user: SessionInput, table: string): HeadlessRecord[] {
  const r = post(user, 'sync', { tables: [table] });
  expect(code(r)).toBe('OK');
  return data<{ changes: Record<string, { upserts: HeadlessRecord[] }> }>(r).changes[table]!.upserts;
}
function book(): HeadlessBook {
  return new HeadlessBook(env.schema.books.DB_MATERIAL!, env.props.get('DB_MATERIAL_ID')!, env, env.schema.engine);
}
function seed(table: string, records: Record<string, unknown>[]) {
  book().mutate(records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });
}
const mat = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: `${id}.pdf`, curso: '1b', asignatura: 'lenguaje', unidad: '1', kind: 'guia', status: 'activo', author_id: 'usr_utp', drive_id: '', extracto: 'resumen', ...extra });
const upload = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: 'guia.pdf', mimeType: 'application/pdf', dataBase64: b64(64), curso: '1b', asignatura: 'lenguaje', oas: ['oa_1b_len_3'], ...extra });

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE');
  bootstrapService(env, 'API_MATERIAL');
  for (const [k, v] of Object.entries(FOLDERS)) env.props.set(MATERIAL_FOLDERS[k as keyof typeof FOLDERS], v);
});

describe('API_MATERIAL · lectura', () => {
  beforeEach(() => {
    seed('materials', [mat('mat_activo'), mat('mat_pend_doc', { status: 'pendiente', author_id: 'usr_doc' }), mat('mat_qrn', { status: 'cuarentena', extracto: 'texto sensible' })]);
    seed('pii_quarantine', [{ id: 'qrn_qrn', drive_id: 'archivo_x_000000', status: 'pendiente', reason: 'datos personales' }]);
  });

  it('docente ve el banco y sus pendientes, nunca la cuarentena', () => {
    expect(rows(DOC, 'materials').map((r) => r.id).sort()).toEqual(['mat_activo', 'mat_pend_doc']);
    expect(rows(DOC_B, 'materials').map((r) => r.id)).toEqual(['mat_activo']);
  });

  it('UTP ve la cuarentena sin el extracto; el admin de cuarentena lo ve completo', () => {
    const forUtp = rows(UTP, 'materials').find((r) => r.id === 'mat_qrn')!;
    expect(forUtp).not.toHaveProperty('extracto');
    expect(rows(ADMIN, 'materials').find((r) => r.id === 'mat_qrn')).toHaveProperty('extracto', 'texto sensible');
    expect(rows(ADMIN_SIN_QRN, 'materials').find((r) => r.id === 'mat_qrn')).not.toHaveProperty('extracto');
  });

  it('pii_quarantine: solo admin con material.quarantine_admin', () => {
    expect(rows(ADMIN, 'pii_quarantine')).toHaveLength(1);
    for (const u of [UTP, DOC, ADMIN_SIN_QRN]) expect(code(post(u, 'sync', { tables: ['pii_quarantine'] }))).toBe('FORBIDDEN');
  });

  it('sin material.view no hay acceso al banco', () => {
    const sinPermiso = session('usr_x', 'docente', [], ['material.view']);
    expect(code(post(sinPermiso, 'sync', { tables: ['materials'] }))).toBe('FORBIDDEN');
    expect(rows(CONV, 'materials').map((r) => r.id)).toContain('mat_activo');
  });
});

describe('API_MATERIAL · escritura por mutate', () => {
  it('planificaciones: cada autor edita las suyas y se sella author_id', () => {
    const op = { table: 'unit_plannings', op: 'upsert', id: 'upl_1', expectedRev: 0, data: { title: 'Unidad 1', curso: '1b', asignatura: 'lenguaje', author_id: 'usr_otro' } };
    expect(code(post(DOC, 'mutate', { ops: [op] }))).toBe('OK');
    const rec = rows(DOC, 'unit_plannings')[0]!;
    expect(rec.author_id).toBe('usr_doc');
    expect(code(post(DOC_B, 'mutate', { ops: [{ ...op, expectedRev: rec.rev, data: { title: 'ajena' } }] }))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'mutate', { ops: [{ ...op, expectedRev: rec.rev, data: { title: 'revisada' } }] }))).toBe('OK');
    expect(rows(DOC, 'unit_plannings')[0]).toMatchObject({ title: 'revisada', author_id: 'usr_doc' });
    expect(code(post(CONV, 'mutate', { ops: [{ ...op, id: 'upl_2' }] }))).toBe('FORBIDDEN');
  });

  it('docente solo propone material pendiente; no fija el archivo de Drive', () => {
    const op = { table: 'materials', op: 'upsert', id: 'mat_prop', expectedRev: 0, data: { name: 'x', status: 'activo', drive_id: 'archivo_ajeno_0001' } };
    expect(code(post(DOC, 'mutate', { ops: [op] }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: [{ ...op, data: { ...op.data, status: 'pendiente' } }] }))).toBe('OK');
    expect(rows(DOC, 'materials')[0]).toMatchObject({ status: 'pendiente', drive_id: '', author_id: 'usr_doc' });
  });

  it('la cuarentena no se cambia por mutate (ni UTP)', () => {
    seed('materials', [mat('mat_q', { status: 'cuarentena' }), mat('mat_a')]);
    const [q, a] = ['mat_q', 'mat_a'].map((id) => rows(UTP, 'materials').find((r) => r.id === id)!);
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'materials', op: 'upsert', id: 'mat_q', expectedRev: q!.rev, data: { ...q, status: 'activo' } }] }))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'materials', op: 'upsert', id: 'mat_a', expectedRev: a!.rev, data: { ...a, status: 'cuarentena' } }] }))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'materials', op: 'upsert', id: 'mat_a', expectedRev: a!.rev, data: { ...a, name: 'renombrado' } }] }))).toBe('OK');
  });

  it('pii_quarantine no se escribe sin material.quarantine_admin', () => {
    const op = { table: 'pii_quarantine', op: 'upsert', id: 'qrn_x', expectedRev: 0, data: { status: 'pendiente' } };
    expect(code(post(UTP, 'mutate', { ops: [op] }))).toBe('FORBIDDEN');
    expect(code(post(ADMIN_SIN_QRN, 'mutate', { ops: [op] }))).toBe('FORBIDDEN');
    expect(code(post(ADMIN, 'mutate', { ops: [op] }))).toBe('OK');
  });
});

describe('API_MATERIAL · files.upload / files.get', () => {
  it('sube a la carpeta de entrada como pendiente y registra metadatos', () => {
    const r = post(DOC, 'files.upload', upload('mat_subido'));
    expect(code(r)).toBe('OK');
    const rec = data<{ record: HeadlessRecord }>(r).record;
    expect(rec).toMatchObject({ id: 'mat_subido', status: 'pendiente', author_id: 'usr_doc', folder_id: FOLDERS.entrada, oas: ['oa_1b_len_3'] });
    expect(env.drive.files.get(rec.drive_id as string)!.parents).toEqual([FOLDERS.entrada]);
    // Nada en base64 dentro de la planilla.
    expect(JSON.stringify(rec)).not.toContain(b64(64));
  });

  it('rechaza antes de subir: sin permiso, id inválido o repetido', () => {
    const sinPlan = session('usr_y', 'docente', [], ['material.plan_edit']);
    expect(code(post(sinPlan, 'files.upload', upload('mat_a1')))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'files.upload', upload('otro_id')))).toBe('VALIDATION_ERROR');
    expect(code(post(DOC, 'files.upload', upload('mat_a2', { oas: ['con espacio'] })))).toBe('VALIDATION_ERROR');
    expect(env.drive.calls.createFile).toBe(0);
    // Los id del catálogo oficial pueden ser largos (p. ej. Historia, Geografía y Ciencias Sociales).
    expect(code(post(DOC, 'files.upload', upload('mat_largo', { oas: ['oa_1b_historia-geografia-y-ciencias-sociales_12'] })))).toBe('OK');
    expect(code(post(DOC, 'files.upload', upload('mat_a3')))).toBe('OK');
    expect(code(post(DOC, 'files.upload', upload('mat_a3')))).toBe('VALIDATION_ERROR');
    expect(env.drive.calls.createFile).toBe(2);
  });

  it('si el registro falla, el archivo subido va a la papelera', () => {
    env.props.set('DB_MATERIAL_ID', 'planilla_inexistente_000');
    expect(code(post(DOC, 'files.upload', upload('mat_huerfano')))).not.toBe('OK');
    expect([...env.drive.files.values()].every((f) => f.trashed)).toBe(true);
  });

  it('cuota bloqueada: QUOTA_BLOCKED sin crear el archivo', () => {
    env.drive.quota = { limit: 1000, usage: 990 };
    expect(code(post(DOC, 'files.upload', upload('mat_cuota')))).toBe('QUOTA_BLOCKED');
    expect(env.drive.calls.createFile).toBe(0);
  });

  it('files.get respeta la visibilidad del registro y nunca lee cuarentena', () => {
    const f = env.drive.seed({ parents: [FOLDERS.entrada] });
    const q = env.drive.seed({ parents: [FOLDERS.cuarentena] });
    seed('materials', [mat('mat_p', { status: 'pendiente', author_id: 'usr_doc', drive_id: f.id }), mat('mat_q', { status: 'cuarentena', drive_id: q.id })]);
    expect(code(post(DOC, 'files.get', { id: 'mat_p' }))).toBe('OK');
    expect(data(post(DOC, 'files.get', { id: 'mat_p' }))).toHaveProperty('dataBase64', 'aG9sYQ==');
    expect(code(post(DOC_B, 'files.get', { id: 'mat_p' }))).toBe('FORBIDDEN');
    expect(code(post(ADMIN, 'files.get', { id: 'mat_q' }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'files.get', { id: 'mat_no_existe' }))).toBe('FORBIDDEN');
  });
});

describe('API_MATERIAL · files.relocate', () => {
  let fileId: string;
  let rev: number;
  beforeEach(() => {
    fileId = env.drive.seed({ parents: [FOLDERS.entrada] }).id;
    seed('materials', [mat('mat_r', { status: 'pendiente', author_id: 'usr_doc', drive_id: fileId })]);
    rev = rows(ADMIN, 'materials')[0]!.rev;
  });

  it('UTP aprueba al banco: mueve en Drive y actualiza el registro', () => {
    const r = post(UTP, 'files.relocate', { id: 'mat_r', expectedRev: rev, destino: 'banco' });
    expect(code(r)).toBe('OK');
    expect(env.drive.files.get(fileId)!.parents).toEqual([FOLDERS.banco]);
    expect(data<{ record: HeadlessRecord }>(r).record).toMatchObject({ status: 'activo', folder_id: FOLDERS.banco, author_id: 'usr_doc' });
  });

  it('solo UTP/admin; expectedRev obsoleto responde 409 sin mover', () => {
    expect(code(post(DOC, 'files.relocate', { id: 'mat_r', expectedRev: rev, destino: 'banco' }))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'files.relocate', { id: 'mat_r', expectedRev: rev - 1, destino: 'banco' }))).toBe('CONFLICT');
    expect(env.drive.calls.setParents).toBe(0);
  });

  it('cambio concurrente entre el movimiento y la escritura: 409 y el archivo vuelve atrás', () => {
    const original = env.drive.setParents.bind(env.drive);
    env.drive.setParents = (id, add, remove) => {
      original(id, add, remove);
      env.drive.setParents = original;
      const cur = rows(ADMIN, 'materials')[0]!;
      book().mutate([{ table: 'materials', op: 'upsert', id: 'mat_r', expectedRev: cur.rev, data: { ...cur, name: 'editado en paralelo' } }], { userId: 'usr_otro' });
    };
    expect(code(post(UTP, 'files.relocate', { id: 'mat_r', expectedRev: rev, destino: 'banco' }))).toBe('CONFLICT');
    expect(env.drive.files.get(fileId)!.parents).toEqual([FOLDERS.entrada]);
  });

  it('cuarentena: exige motivo, crea registro privado; solo el admin de cuarentena la levanta', () => {
    expect(code(post(UTP, 'files.relocate', { id: 'mat_r', expectedRev: rev, destino: 'cuarentena' }))).toBe('VALIDATION_ERROR');
    const r = post(UTP, 'files.relocate', { id: 'mat_r', expectedRev: rev, destino: 'cuarentena', reason: 'contiene datos personales' });
    expect(code(r)).toBe('OK');
    expect(env.drive.files.get(fileId)!.parents).toEqual([FOLDERS.cuarentena]);
    expect(rows(ADMIN, 'pii_quarantine')[0]).toMatchObject({ id: 'qrn_r', status: 'pendiente', reported_by: 'usr_utp', material_id: 'mat_r' });
    expect(rows(DOC, 'materials')).toHaveLength(0);

    const rev2 = data<{ record: HeadlessRecord }>(r).record.rev;
    expect(code(post(UTP, 'files.relocate', { id: 'mat_r', expectedRev: rev2, destino: 'banco' }))).toBe('FORBIDDEN');
    expect(code(post(ADMIN_SIN_QRN, 'files.relocate', { id: 'mat_r', expectedRev: rev2, destino: 'banco' }))).toBe('FORBIDDEN');
    expect(code(post(ADMIN, 'files.relocate', { id: 'mat_r', expectedRev: rev2, destino: 'archivo' }))).toBe('OK');
    expect(rows(ADMIN, 'pii_quarantine')[0]).toMatchObject({ status: 'resuelto', reviewed_by: 'usr_admin' });
    expect(env.drive.files.get(fileId)!.parents).toEqual([FOLDERS.archivo]);
  });
});

describe('API_MATERIAL · importación', () => {
  it('UTP importa el banco existente de forma idempotente', () => {
    const records = [mat('mat_i1'), mat('mat_i2')];
    expect(code(post(UTP, 'admin.importBatch', { table: 'materials', records }))).toBe('OK');
    expect(code(post(UTP, 'admin.importBatch', { table: 'materials', records }))).toBe('OK');
    expect(rows(UTP, 'materials')).toHaveLength(2);
    expect(code(post(DOC, 'admin.importBatch', { table: 'materials', records }))).toBe('FORBIDDEN');
  });
});

describe('API_MATERIAL · solicitudes de copias', () => {
  const PARA_COPIAS = session('usr_para', 'paradocente', ['material.copies']);
  const pedido = (extra: Record<string, unknown> = {}) => ({ recurso: 'Guía de potencias', enlace: 'https://drive.google.com/file/d/archivo_guia_0001/view', curso: '1° Medio A', copias: 38, needed_by: '2026-04-10', caras: 'doble', color: 'bn', terminacion: 'corchete', ...extra });
  const op = (data: Record<string, unknown>, expectedRev = 0, id = 'cpy_1') => ({ ops: [{ table: 'copy_requests', op: 'upsert', id, expectedRev, data }] });

  it('el docente pide copias: queda pendiente, con su autoría, y solo la ven él y quien atiende', () => {
    expect(code(post(DOC, 'mutate', op(pedido({ status: 'lista', author_id: 'usr_otro', handled_by: 'usr_doc', extra: 'x' }))))).toBe('OK');
    const rec = rows(DOC, 'copy_requests')[0]!;
    expect(rec).toMatchObject({ status: 'pendiente', author_id: 'usr_doc', handled_by: '', copias: 38, caras: 'doble' });
    expect(rec.extra).toBeUndefined();
    expect(rows(DOC_B, 'copy_requests')).toHaveLength(0);
    expect(rows(PARA_COPIAS, 'copy_requests')).toHaveLength(1);
    expect(rows(UTP, 'copy_requests')).toHaveLength(1);
    // Sin material.plan_edit ni material.copies no se pide ni se lee.
    expect(code(post(CONV, 'mutate', op(pedido(), 0, 'cpy_2')))).toBe('FORBIDDEN');
    expect(code(post(CONV, 'sync', { tables: ['copy_requests'] }))).toBe('FORBIDDEN');
  });

  it('valida cantidad, fecha y enlace solo de Drive', () => {
    for (const bad of [{ copias: 0 }, { copias: 2001 }, { copias: 2.5 }, { needed_by: '2026-02-30' }, { needed_by: '' }, { enlace: 'https://ejemplo.cl/archivo.pdf' }, { recurso: '  ' }, { material_id: 'otro_1' }]) {
      expect(code(post(DOC, 'mutate', op(pedido(bad))))).toBe('VALIDATION_ERROR');
    }
    expect(code(post(DOC, 'mutate', op(pedido({ enlace: '', material_id: 'mat_guia', caras: 'triple' }))))).toBe('OK');
    expect(rows(DOC, 'copy_requests')[0]).toMatchObject({ caras: 'doble', material_id: 'mat_guia' });
  });

  it('quien atiende cambia el estado sin tocar lo pedido; el docente ya no la edita', () => {
    expect(code(post(DOC, 'mutate', op(pedido())))).toBe('OK');
    let rec = rows(DOC, 'copy_requests')[0]!;
    expect(code(post(PARA_COPIAS, 'mutate', op({ ...rec, status: 'en_proceso', copias: 1, recurso: 'otro', status_note: 'Hoy en la tarde' }, rec.rev)))).toBe('OK');
    rec = rows(DOC, 'copy_requests')[0]!;
    expect(rec).toMatchObject({ status: 'en_proceso', copias: 38, recurso: 'Guía de potencias', handled_by: 'usr_para', status_note: 'Hoy en la tarde', author_id: 'usr_doc' });
    expect(code(post(DOC, 'mutate', op({ ...rec, copias: 40 }, rec.rev)))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: [{ table: 'copy_requests', op: 'delete', id: 'cpy_1', expectedRev: rec.rev }] }))).toBe('FORBIDDEN');
    // Otro docente tampoco toca una pendiente ajena.
    expect(code(post(DOC, 'mutate', op(pedido(), 0, 'cpy_3')))).toBe('OK');
    const otra = rows(DOC, 'copy_requests').find((r) => r.id === 'cpy_3')!;
    expect(code(post(DOC_B, 'mutate', op({ ...otra, copias: 2 }, otra.rev, 'cpy_3')))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', op({ ...otra, copias: 2, status: 'entregada' }, otra.rev, 'cpy_3')))).toBe('OK');
    expect(rows(DOC, 'copy_requests').find((r) => r.id === 'cpy_3')).toMatchObject({ copias: 2, status: 'pendiente' });
  });
});

describe('API_MATERIAL · revisión de material por docente', () => {
  const revision = (extra: Record<string, unknown> = {}) => ({ material_id: 'mat_guia', drive_id: 'archivo_guia_0001', name: 'Guía 1', anio: 2026, curso: '1° Básico', asignatura: 'Matemática', teacher_ids: ['usr_doc', 'nada'], severity: 'critico', findings: [{ categoria: 'oa_numero_erroneo', severidad: 'critico', titulo: 'OA 5 no corresponde', evidencia: 'Declara OA 5 pero trabaja OA 9' }, { categoria: 'inventada', titulo: 'Tildes' }], recomendacion: 'Revisar el OA', ...extra });
  const op = (data: Record<string, unknown>, expectedRev = 0, id = 'mrv_1') => ({ ops: [{ table: 'material_reviews', op: 'upsert', id, expectedRev, data }] });

  it('solo UTP/admin leen y registran; el docente no ve ni sus propias revisiones', () => {
    expect(code(post(DOC, 'mutate', op(revision())))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'mutate', op(revision({ source: 'ia', reviewer_id: 'usr_otro' }))))).toBe('OK');
    const rec = rows(UTP, 'material_reviews')[0]!;
    expect(rec).toMatchObject({ teacher_ids: ['usr_doc'], severity: 'critico', categories: ['oa_numero_erroneo', 'ortografia_redaccion'], source: 'utp', reviewer_id: 'usr_utp', follow_up: 'pendiente' });
    expect((rec.findings as unknown[]).length).toBe(2);
    expect(code(post(DOC, 'sync', { tables: ['material_reviews'] }))).toBe('FORBIDDEN');
    expect(code(post(CONV, 'sync', { tables: ['material_reviews'] }))).toBe('FORBIDDEN');
    expect(rows(ADMIN, 'material_reviews')).toHaveLength(1);
  });

  it('valida material, docentes y hallazgos; el seguimiento no reescribe la revisión', () => {
    expect(code(post(UTP, 'mutate', op(revision({ material_id: '' }))))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', op(revision({ teacher_ids: ['x'] }))))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', op(revision({ findings: [] }))))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', op(revision({ severity: 'limpio', findings: [] }))))).toBe('OK');
    const rec = rows(UTP, 'material_reviews')[0]!;
    expect(code(post(ADMIN, 'mutate', op({ ...rec, severity: 'critico', findings: [{ titulo: 'otro' }], follow_up: 'conversado', follow_note: 'Conversado en reunión de ciclo' }, rec.rev)))).toBe('OK');
    expect(rows(UTP, 'material_reviews')[0]).toMatchObject({ severity: 'limpio', findings: [], follow_up: 'conversado', follow_note: 'Conversado en reunión de ciclo', follow_by: 'usr_admin', reviewer_id: 'usr_utp' });
  });
});
