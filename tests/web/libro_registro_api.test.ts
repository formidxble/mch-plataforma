/**
 * Las operaciones que arma el modal «Nuevo registro» del Libro de Clases (apps/web/src/lib/libroRegistro.ts)
 * pasan por la política real de API_LIBRO en el simulador: el cliente nunca obtiene más de lo que el servidor permite.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { libroActions } from '../../backends/api-libro/src/actions';
import { EVIDENCE_FOLDER_PROP, libroFileActions } from '../../backends/api-libro/src/files';
import { libroAuthorize, libroPrepareOps, libroRecordFilter } from '../../backends/api-libro/src/policy';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import type { HeadlessRecord } from '../../backends/shared/sheets_engine';
import { adjuntosDe, documentoData, opAcuerdo, opAnular, opsAsistencia, opsEditarEvento, opsNuevoEvento, puedeEditarEvento, TIPO, type Nivel, type TipoId } from '../../apps/web/src/lib/libroRegistro';
import type { Rec } from '../../apps/web/src/lib/sync';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from '../unit/simulator';

let env: SimEnv;

function session(sub: string, role: Role, courses: string[], extra: string[] = []): SessionInput {
  return { sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, extra, []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0 };
}
const DOC = session('usr_doc', 'docente', ['crs_1a']);
const DOC_B = session('usr_docb', 'docente', ['crs_1a']);
const UTP = session('usr_utp', 'directivo_utp', []);
const CONV = session('usr_conv', 'convivencia', []);
const ENF = session('usr_enf', 'asistente_enfermeria', ['crs_1a']);
const PARA = session('usr_para', 'paradocente', []);

function post(user: SessionInput, action: string, payload: Record<string, unknown> = {}) {
  const router = createRouter({
    service: 'API_LIBRO',
    version: '0.0.0-test',
    schema: env.schema,
    servedBooks: ['DB_LIBRO'],
    deps: { ...env },
    authorize: libroAuthorize,
    recordFilter: libroRecordFilter,
    prepareOps: libroPrepareOps,
    actions: { ...libroActions(), ...libroFileActions(() => env.drive) },
    logger: { error: () => {}, warn: () => {} },
  });
  const token = signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return router.handlePost(JSON.stringify({ action, token, payload }));
}
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
function rows(user: SessionInput, table: string): HeadlessRecord[] {
  const r = post(user, 'sync', { tables: [table] });
  expect(code(r)).toBe('OK');
  return ((r as ApiSuccess).data as { changes: Record<string, { upserts: HeadlessRecord[] }> }).changes[table]!.upserts;
}

let n = 0;
const makeId = (prefix: string) => `${prefix}t${++n}`;
const uid = (s: SessionInput) => ({ id: s.sub, role: s.role, perms: s.perms });

function nuevo(user: SessionInput, tipo: TipoId, area: string, values: Record<string, string>, nivel: Nivel = 'normal', extra: Partial<Parameters<typeof opsNuevoEvento>[0]> = {}) {
  return opsNuevoEvento({ tipo: TIPO[tipo], area, date: '2026-04-01', values, students: [{ id: 'stu_1', courseId: 'crs_1a' }], nivel, sharedWith: [], acuerdos: [], responsables: new Map(), userId: user.sub, userName: 'Paula Prueba', ...extra }, makeId);
}

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('ALLOWED_DOMAIN', 'example.cl');
  bootstrapService(env, 'API_CORE');
  bootstrapService(env, 'API_LIBRO');
});

describe('modal «Nuevo registro» contra la política de API_LIBRO', () => {
  it('el docente registra una entrevista con acuerdos en su curso', () => {
    const ops = nuevo(DOC, 'entrevista', 'docente', { participantes: 'Apoderado', motivo: 'Rendimiento', desarrollo: 'Se conversa.' }, 'normal', { acuerdos: [{ texto: 'Revisar agenda', responsableId: '', plazo: '2026-04-15' }] });
    expect(code(post(DOC, 'mutate', { ops }))).toBe('OK');
    const [agr] = rows(DOC, 'agreements');
    expect(agr).toMatchObject({ event_id: ops[0]!.id, responsible_id: 'usr_doc', status: 'pendiente' });
  });

  it('el protocolo de convivencia queda reservado aunque el cliente pida otra cosa', () => {
    const ops = nuevo(CONV, 'protocolo', 'convivencia', { tipo_protocolo: 'Convivencia', hechos: 'Hechos de prueba', acciones_inmediatas: 'Contención' }, 'normal');
    expect(code(post(CONV, 'mutate', { ops }))).toBe('OK');
    const forDoc = rows(DOC, 'student_events').find((r) => r.id === ops[0]!.id)!;
    expect(forDoc).toMatchObject({ restricted: true });
    expect(forDoc).not.toHaveProperty('summary');
    // La tarjeta no ofrece editar ni anular un registro reservado.
    expect(puedeEditarEvento(uid(UTP), forDoc as Rec)).toBe(false);
  });

  it('el docente no puede registrar en áreas o tipos que no le corresponden', () => {
    expect(code(post(DOC, 'mutate', { ops: nuevo(DOC, 'protocolo', 'docente', { tipo_protocolo: 'x', hechos: 'y', acciones_inmediatas: 'z' }) }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: nuevo(DOC, 'atencion', 'convivencia', { motivo: 'x', intervencion: 'y' }) }))).toBe('FORBIDDEN');
  });

  it('enfermería registra un accidente escolar en su área, pero no una anotación', () => {
    expect(code(post(ENF, 'mutate', { ops: nuevo(ENF, 'accidente', 'enfermeria', { motivo: 'Caída', intervencion: 'Curación', hora_accidente: '10:00', lugar_accidente: 'Patio', tipo_accidente: 'escolar', circunstancias: 'Recreo' }) }))).toBe('OK');
    expect(code(post(ENF, 'mutate', { ops: nuevo(ENF, 'anotacion_neg', 'enfermeria', { detalle: 'x' }) }))).toBe('FORBIDDEN');
  });

  it('anular: el autor y libro.edit_fichas sí; otro docente no', () => {
    const [op] = nuevo(DOC, 'anotacion_neg', 'docente', { detalle: 'Interrumpe la clase' });
    expect(code(post(DOC, 'mutate', { ops: [op] }))).toBe('OK');
    const saved = rows(DOC, 'student_events')[0]! as Rec;
    expect(puedeEditarEvento(uid(DOC_B), saved)).toBe(false);
    expect(code(post(DOC_B, 'mutate', { ops: [opAnular(saved, 'Registrado por error', DOC_B.sub, 1)] }))).toBe('FORBIDDEN');
    expect(puedeEditarEvento(uid(UTP), saved)).toBe(true);
    expect(code(post(UTP, 'mutate', { ops: [opAnular(saved, 'Registrado por error', UTP.sub, 1)] }))).toBe('OK');
    const anulado = rows(DOC, 'student_events')[0]!;
    expect(anulado).toMatchObject({ status: 'anulado', author_id: 'usr_doc', anulacion: { motivo: 'Registrado por error', by: 'usr_utp' } });
    expect(anulado.deleted_at ?? '').toBe('');
  });

  it('marcar como cumplido un acuerdo propio', () => {
    const ops = nuevo(DOC, 'entrevista', 'docente', { participantes: 'Apoderado', motivo: 'x', desarrollo: 'y' }, 'normal', { acuerdos: [{ texto: 'Revisar agenda', responsableId: '', plazo: '' }] });
    expect(code(post(DOC, 'mutate', { ops }))).toBe('OK');
    const agr = rows(DOC, 'agreements')[0]! as Rec;
    expect(code(post(DOC, 'mutate', { ops: [opAcuerdo(agr, 'cumplido', DOC.sub, 1)] }))).toBe('OK');
    expect(rows(DOC, 'agreements')[0]).toMatchObject({ status: 'cumplido' });
  });
});

describe('«Pasar inasistencias» y «Registrar atrasos» contra la política de API_LIBRO', () => {
  const alumnos = [
    { id: 'stu_1', courseId: 'crs_1a' },
    { id: 'stu_2', courseId: 'crs_1a' },
  ];

  it('el docente solo consulta la asistencia: sus marcas se rechazan', () => {
    expect(code(post(DOC, 'mutate', { ops: opsAsistencia([], '2026-04-01', alumnos, 'A') }))).toBe('FORBIDDEN');
  });

  it('el equipo directivo y los paradocentes la modifican; el servidor calcula los totales', () => {
    expect(code(post(UTP, 'mutate', { ops: opsAsistencia([], '2026-04-01', alumnos, 'A') }))).toBe('OK');
    const list = rows(UTP, 'attendance') as Rec[];
    expect(list.map((r) => r.student_id).sort()).toEqual(['stu_1', 'stu_2']);
    const ops = opsAsistencia(list, '2026-04-02', alumnos, 'T', 'Llegó a las 08:20');
    expect(ops.every((o) => o.expectedRev > 0)).toBe(true);
    expect(code(post(PARA, 'mutate', { ops }))).toBe('OK');
    expect(rows(UTP, 'attendance').find((r) => r.student_id === 'stu_1')).toMatchObject({ days: { '01': { st: 'A' }, '02': { st: 'T', note: 'Llegó a las 08:20' } }, totals: { ausentes: 1, atrasos: 1 } });
  });
});

describe('archivo adjunto y marca de seguimiento del modal contra la política de API_LIBRO', () => {
  const b64 = Buffer.alloc(24, 7).toString('base64');
  const archivo = { name: 'respaldo.pdf', type: 'application/pdf' };
  beforeEach(() => env.props.set(EVIDENCE_FOLDER_PROP, 'carpeta_evidencias_01'));
  const subir = (user: SessionInput, ops: ReturnType<typeof nuevo>) => adjuntosDe(ops, archivo, makeId).map((p) => post(user, 'files.upload', { ...p, dataBase64: b64 }));

  it('el adjunto va a Drive con el id del registro; en la planilla no queda el contenido', () => {
    const ops = nuevo(DOC, 'anotacion_pos', 'docente', { detalle: 'Ayuda a sus compañeros' }, 'normal', { seguimiento: true, adjunto: true });
    expect(code(post(DOC, 'mutate', { ops }))).toBe('OK');
    const [r] = subir(DOC, ops);
    expect(code(r)).toBe('OK');
    const ev = rows(DOC, 'student_events')[0]!;
    expect(ev).toMatchObject({ flags: { requiere_seguimiento: true, adjuntar_archivo: true } });
    const [evi] = rows(DOC_B, 'evidences');
    expect(evi).toMatchObject({ event_id: ev.id, student_id: 'stu_1', course_id: 'crs_1a', kind: 'respaldo', confidentiality: 'normal', area: 'docente', uploaded_by: 'usr_doc', file_name: 'respaldo.pdf' });
    expect(typeof evi!.drive_id).toBe('string');
    expect(JSON.stringify(rows(DOC, 'evidences'))).not.toContain(b64);
    expect(code(post(DOC_B, 'files.get', { id: evi!.id }))).toBe('OK');
  });

  it('el adjunto de un registro reservado es igual de reservado: otro docente no lo ve ni lo descarga', () => {
    const ops = nuevo(DOC, 'entrevista', 'docente', { participantes: 'Apoderado', motivo: 'x', desarrollo: 'y' }, 'restricted', { adjunto: true });
    expect(code(post(DOC, 'mutate', { ops }))).toBe('OK');
    const [r] = subir(DOC, ops);
    expect(code(r)).toBe('OK');
    const id = rows(DOC, 'evidences')[0]!.id;
    expect(rows(DOC_B, 'evidences')[0]).toMatchObject({ id, restricted: true });
    expect(rows(DOC_B, 'evidences')[0]).not.toHaveProperty('drive_id');
    expect(code(post(DOC_B, 'files.get', { id }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'files.get', { id }))).toBe('OK');
    expect(code(post(CONV, 'files.get', { id }))).toBe('OK');
  });

  it('si el registro pasa a reservado al editarlo, su adjunto también', () => {
    const ops = nuevo(DOC, 'observacion', 'docente', { texto: 'Trabaja concentrado' }, 'normal', { adjunto: true });
    expect(code(post(DOC, 'mutate', { ops }))).toBe('OK');
    expect(code(subir(DOC, ops)[0])).toBe('OK');
    const ev = rows(DOC, 'student_events')[0]! as Rec;
    const adjuntos = rows(DOC, 'evidences') as Rec[];
    const edit = opsEditarEvento(ev, { tipo: TIPO.observacion, date: '2026-04-01', values: { texto: 'Trabaja concentrado' }, nivel: 'restricted', sharedWith: [], acuerdos: [], responsables: new Map(), userId: DOC.sub, userName: 'Paula Prueba', adjuntos }, makeId);
    expect(edit.map((o) => o.table)).toEqual(['student_events', 'evidences']);
    expect(code(post(DOC, 'mutate', { ops: edit }))).toBe('OK');
    expect(rows(DOC_B, 'evidences')[0]).toMatchObject({ restricted: true });
    expect(code(post(DOC_B, 'files.get', { id: adjuntos[0]!.id }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'files.get', { id: adjuntos[0]!.id }))).toBe('OK');
  });

  it('quien no ve el curso no puede adjuntar a sus registros', () => {
    const ops = nuevo(DOC, 'anotacion_pos', 'docente', { detalle: 'x' });
    expect(code(post(DOC, 'mutate', { ops }))).toBe('OK');
    const otro = session('usr_doc2', 'docente', ['crs_2a']);
    expect(code(subir(otro, ops)[0])).toBe('FORBIDDEN');
    expect(env.drive.calls.createFile).toBe(0);
  });
});

describe('documentos de la ficha (pestaña Documentos) contra la política de API_LIBRO', () => {
  const b64 = Buffer.alloc(16, 3).toString('base64');
  beforeEach(() => env.props.set(EVIDENCE_FOLDER_PROP, 'carpeta_evidencias_01'));
  const PIE = session('usr_pie', 'pie', ['crs_1a']);
  const PIE_B = session('usr_pieb', 'pie', ['crs_1a']);
  const subir = (user: SessionInput, confidentiality: Nivel) =>
    post(user, 'files.upload', { ...documentoData(uid(user), { scope: 'student', scopeId: 'stu_1', courseId: 'crs_1a', studentId: 'stu_1', file: { name: 'informe.pdf', type: 'application/pdf' }, title: 'Informe', confidentiality }, makeId), dataBase64: b64 });

  it('un documento de «Área» lo ve completo la misma área; el resto del curso solo sabe que existe', () => {
    expect(code(subir(PIE, 'area'))).toBe('OK');
    const [doc] = rows(PIE, 'evidences');
    expect(doc).toMatchObject({ area: 'pie', confidentiality: 'area', uploaded_by: 'usr_pie' });
    expect(code(post(PIE_B, 'files.get', { id: doc!.id }))).toBe('OK');
    expect(rows(DOC, 'evidences')[0]).toMatchObject({ restricted: true, confidentiality: 'area' });
    expect(code(post(DOC, 'files.get', { id: doc!.id }))).toBe('FORBIDDEN');
  });

  it('restringido: solo el autor y el equipo de protocolos', () => {
    expect(code(subir(DOC, 'restricted'))).toBe('OK');
    const id = rows(DOC, 'evidences')[0]!.id;
    expect(code(post(DOC_B, 'files.get', { id }))).toBe('FORBIDDEN');
    expect(code(post(CONV, 'files.get', { id }))).toBe('OK');
  });
});
