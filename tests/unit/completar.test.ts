import { beforeEach, describe, expect, it } from 'vitest';
import { coreService } from '../../backends/api-core/src/service';
import { libroService } from '../../backends/api-libro/src/service';
import { fillMissing, isEmpty, replaceIfSame } from '../../backends/shared/fill';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter } from '../../backends/shared/router';
import type { GoogleTokenInfo, HttpClient } from '../../backends/shared/types';
import { completar, diferencia, planificar, type Call, type Entrada, type Rec } from '../../scripts/migracion/completar_lib';
import { bootstrapService, createSimEnv, FakeMail, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;
const noHttp: HttpClient = { request: () => ({ status: 500, body: '' }) };
const noTokenInfo: GoogleTokenInfo = { fetch: () => ({}) };

function session(sub: string, role: Role, courses: string[] = []): SessionInput {
  return { sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0 };
}
const CARGA = session('usr_carga', 'admin');
const CONV = session('usr_conv', 'convivencia', ['crs_1a']);
const PIE = session('usr_pie', 'pie', ['crs_1a']);

function router(service: 'API_LIBRO' | 'API_CORE') {
  const common = { version: 'test', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} } };
  return service === 'API_LIBRO'
    ? createRouter({ service, ...common, ...libroService({ drive: () => env.drive, http: () => noHttp, mail: () => new FakeMail() }) })
    : createRouter({ service, ...common, ...coreService({ tokenInfo: () => noTokenInfo, drive: () => env.drive, mail: () => new FakeMail() }) });
}
const como = (user: SessionInput, service: 'API_LIBRO' | 'API_CORE' = 'API_LIBRO'): Call => {
  const r = router(service);
  return (action, payload) => Promise.resolve(r.handlePost(JSON.stringify({ action, token: signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload })) as unknown as Awaited<ReturnType<Call>>);
};
async function ok(call: Call, action: string, payload: Record<string, unknown>) {
  const r = await call(action, payload);
  if (!r.ok) throw new Error(`${action}: ${r.error.code} ${r.error.message}`);
  return r.data;
}
/** Lo que hay de verdad en el libro, sin redactar. */
function guardado(table: string, id: string): Record<string, unknown> {
  let rec: Record<string, unknown> | undefined;
  const r = createRouter({ service: 'API_LIBRO', version: 'test', schema: env.schema, deps: { ...env }, servedBooks: ['DB_LIBRO'], authorize: () => true });
  const res = r.handlePost(JSON.stringify({ action: 'sync', token: signJwt(CARGA, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload: { tables: [table], sinceRev: 0, year: TEST_YEAR } })) as unknown as { data: { changes: Record<string, { upserts: Record<string, unknown>[] }> } };
  rec = res.data.changes[table]!.upserts.find((x) => x.id === id);
  return rec!;
}

const evento = (id: string, extra: Record<string, unknown> = {}): Rec => ({ id, student_id: 'stu_1', course_id: 'crs_1a', date: '2026-04-01', area: 'convivencia', kind: 'entrevista', confidentiality: 'area', status: 'vigente', author_id: 'usr_conv', summary: 'Resumen inventado', ...extra });
const entrada = (base: Rec[], objetivo: Rec[], extra: Partial<Entrada> = {}): Entrada => ({ tabla: 'student_events', anio: TEST_YEAR, base, objetivo, cargador: 'usr_carga', enviar: true, ...extra });
const cargar = (records: Rec[], table = 'student_events') => ok(como(CARGA), 'admin.importBatch', { table, year: TEST_YEAR, records });

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('ALLOWED_DOMAIN', 'example.cl');
  bootstrapService(env, 'API_CORE');
  bootstrapService(env, 'API_LIBRO');
});

describe('Completar · mezcla sin pisar', () => {
  it('agrega solo lo vacío, campo a campo, y nunca toca lo que ya tiene valor', () => {
    const cur = { a: 'x', b: '', c: [], d: { x: 1, y: '' }, e: false, f: 0, g: ['uno'] };
    expect(fillMissing(cur, { a: 'z', b: 'b', c: [1], d: { x: 9, y: 'y', z: 'z' }, e: true, f: 5, g: ['dos'], h: '' })).toEqual({ a: 'x', b: 'b', c: [1], d: { x: 1, y: 'y', z: 'z' }, e: false, f: 0, g: ['uno'] });
    expect(cur.d).toEqual({ x: 1, y: '' });
    expect(isEmpty({ a: '', b: [] })).toBe(true);
    expect(Object.keys(fillMissing({}, JSON.parse('{"__proto__":{"x":1},"ok":1}') as Record<string, unknown>))).toEqual(['ok']);
  });

  it('reemplaza solo si conserva el valor esperado', () => {
    expect(replaceIfSame({ d: { x: 1, y: 2 } }, { path: ['d', 'x'], from: 1, to: 3 })).toEqual({ d: { x: 3, y: 2 } });
    expect(replaceIfSame({ d: { x: 7 } }, { path: ['d', 'x'], from: 1, to: 3 })).toBeNull();
    expect(replaceIfSame({ d: { x: 3 } }, { path: ['d', 'x'], from: 1, to: 3 })).toEqual({ d: { x: 3 } });
  });

  it('separa lo agregado de lo corregido e ignora lo que solo estaba en la base', () => {
    expect(diferencia({ id: 'a', t: 'corto', d: { x: 1 }, solo: 1 }, { id: 'a', t: 'corto y largo', d: { x: 1, y: 2 }, n: 3 })).toEqual({ add: { d: { y: 2 }, n: 3 }, replace: [{ path: ['t'], from: 'corto', to: 'corto y largo' }] });
  });

  it('no rellena un campo que alguien vació a propósito', () => {
    const base = [evento('sev_1', { text: 'Texto' })];
    const p = planificar(entrada(base, [evento('sev_1', { text: 'Texto', hora: '10:00' })], { incluirEditados: true }), [{ ...evento('sev_1'), text: '', rev: 2, updated_by: 'usr_conv' }]);
    expect(p.items).toEqual([{ id: 'sev_1', rev: 2, add: { hora: '10:00' } }]);
  });
});

describe('Completar · contra el servidor', () => {
  it('simula sin escribir; al enviar completa, crea lo nuevo y repetirlo no cambia nada', async () => {
    const base = [evento('sev_1', { details: { motivo: 'M' } }), evento('sev_2')];
    const objetivo = [evento('sev_1', { details: { motivo: 'M', hora: '10:00' } }), evento('sev_2'), evento('sev_3')];
    await cargar(base);
    const sim = await completar(entrada(base, objetivo, { enviar: false }), como(CARGA));
    expect(sim).toMatchObject({ por_completar: 1, nuevos: 1, al_dia: 1, aplicados: 0 });
    expect(guardado('student_events', 'sev_1').details).toEqual({ motivo: 'M' });

    expect(await completar(entrada(base, objetivo), como(CARGA))).toMatchObject({ aplicados: 2, omitidos: {} });
    expect(guardado('student_events', 'sev_1')).toMatchObject({ details: { motivo: 'M', hora: '10:00' }, summary: 'Resumen inventado' });
    const { rev } = guardado('student_events', 'sev_1');
    expect(await completar(entrada(base, objetivo), como(CARGA))).toMatchObject({ por_completar: 0, nuevos: 0, al_dia: 3, aplicados: 0 });
    expect(guardado('student_events', 'sev_1').rev).toBe(rev);
  });

  it('omite lo editado después de la carga, salvo que se pida completar sus vacíos', async () => {
    const base = [evento('sev_1')];
    const objetivo = [evento('sev_1', { summary: 'Corregido', hora: '10:00' })];
    await cargar(base);
    const cur = guardado('student_events', 'sev_1');
    await ok(como(CONV), 'mutate', { year: TEST_YEAR, ops: [{ table: 'student_events', op: 'upsert', id: 'sev_1', expectedRev: cur.rev, data: evento('sev_1', { summary: 'Editado en la plataforma' }) }] });
    expect(await completar(entrada(base, objetivo, { corregir: true }), como(CARGA))).toMatchObject({ aplicados: 0, omitidos: { editado_despues: ['sev_1'] } });
    await completar(entrada(base, objetivo, { corregir: true, incluirEditados: true }), como(CARGA));
    expect(guardado('student_events', 'sev_1')).toMatchObject({ summary: 'Editado en la plataforma', hora: '10:00' });
  });

  it('corrige un valor solo con --corregir', async () => {
    const base = [evento('sev_1', { text: 'cortado' })];
    const objetivo = [evento('sev_1', { text: 'cortado y completo' })];
    await cargar(base);
    expect(await completar(entrada(base, objetivo), como(CARGA))).toMatchObject({ correcciones: 1, aplicados: 0 });
    expect(await completar(entrada(base, objetivo, { corregir: true }), como(CARGA))).toMatchObject({ aplicados: 1 });
    expect(guardado('student_events', 'sev_1').text).toBe('cortado y completo');
  });

  it('completa un registro reservado que no puede leer, sin perder nada ni recibir su contenido', async () => {
    const base = [evento('sev_r', { area: 'pie', kind: 'observacion', confidentiality: 'restricted', author_id: 'usr_pie', text: 'Texto reservado' }), evento('sev_e', { area: 'pie', kind: 'observacion', confidentiality: 'restricted', author_id: 'usr_pie', text: 'Otro' })];
    const objetivo = base.map((r) => ({ ...r, hora: '10:00' }));
    await cargar(base);
    const cur = guardado('student_events', 'sev_e');
    const { id: _i, rev: _r, updated_at: _a, updated_by: _b, ...resto } = cur;
    await ok(como(PIE), 'mutate', { year: TEST_YEAR, ops: [{ table: 'student_events', op: 'upsert', id: 'sev_e', expectedRev: cur.rev, data: { ...resto, text: 'Editado' } }] });

    const llamadas: string[] = [];
    const espia: Call = async (a, p) => {
      const r = await como(CARGA)(a, p);
      llamadas.push(JSON.stringify(r));
      return r;
    };
    expect(await completar(entrada(base, objetivo), espia)).toMatchObject({ reservados: 1, aplicados: 1, omitidos: { reservado_editado_despues: ['sev_e'] } });
    expect(llamadas.join('')).not.toContain('Texto reservado');
    expect(guardado('student_events', 'sev_r')).toMatchObject({ text: 'Texto reservado', hora: '10:00', confidentiality: 'restricted' });
    expect(guardado('student_events', 'sev_e')).toMatchObject({ text: 'Editado' });
    expect(guardado('student_events', 'sev_e').hora).toBeUndefined();
  });

  it('acuerdos reservados: no se entregan, pero se completan si siguen como los dejó la carga', async () => {
    await cargar([evento('sev_a', { area: 'pie' })]);
    const acuerdo = (id: string, text: string, extra = {}): Rec => ({ id, scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', event_id: 'sev_a', status: 'pendiente', text, ...extra });
    const base = ['agr_1', 'agr_editado', 'agr_borrado'].map((id) => acuerdo(id, 'Texto cor'));
    await cargar(base, 'agreements');
    const rev = (id: string) => Number(guardado('agreements', id).rev);
    await ok(como(PIE), 'mutate', { ops: [{ table: 'agreements', op: 'upsert', id: 'agr_editado', expectedRev: rev('agr_editado'), data: acuerdo('agr_editado', 'Lo cambió PIE') }] });
    await ok(como(PIE), 'mutate', { ops: [{ table: 'agreements', op: 'delete', id: 'agr_borrado', expectedRev: rev('agr_borrado') }] });
    const pedidos: string[] = [];
    const call: Call = async (action, payload) => {
      const r = await como(CARGA)(action, payload);
      pedidos.push(JSON.stringify(r));
      return r;
    };
    const e = entrada(base, base.map((r) => ({ ...r, text: 'Texto cortado', responsible_name: 'Persona inventada' })), { tabla: 'agreements', corregir: true });
    const c = await completar(e, call);
    expect(c).toMatchObject({ vigentes: 0, nuevos: 0, reservados: 3, aplicados: 1, omitidos: { servidor_modificado: ['agr_editado'], servidor_no_existe: ['agr_borrado'] } });
    expect(guardado('agreements', 'agr_1')).toMatchObject({ text: 'Texto cortado', responsible_name: 'Persona inventada' });
    expect(guardado('agreements', 'agr_editado')).toMatchObject({ text: 'Lo cambió PIE' });
    expect(guardado('agreements', 'agr_borrado')).toBeUndefined();
    expect(pedidos.join('')).not.toMatch(/Texto|Lo cambió/);
    expect(await completar(e, call)).toMatchObject({ aplicados: 0, sin_cambios: 1 });
  });

  it('un id eliminado en la plataforma no vuelve ni detiene el resto', async () => {
    const base = [evento('sev_1'), evento('sev_n')];
    await cargar(base);
    const c = createRouter({ service: 'API_LIBRO', version: 'test', schema: env.schema, deps: { ...env }, servedBooks: ['DB_LIBRO'], authorize: () => true });
    for (const id of ['sev_1', 'sev_n']) {
      const r = c.handlePost(JSON.stringify({ action: 'mutate', token: signJwt(CARGA, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload: { year: TEST_YEAR, ops: [{ table: 'student_events', op: 'delete', id, expectedRev: guardado('student_events', id).rev }] } })) as { ok: boolean };
      expect(r.ok).toBe(true);
    }
    const r = await completar(entrada([evento('sev_1')], [evento('sev_1'), evento('sev_n'), evento('sev_2')]), como(CARGA));
    expect(r.omitidos.eliminado_en_la_plataforma?.sort()).toEqual(['sev_1', 'sev_n']);
    expect(guardado('student_events', 'sev_1')).toBeUndefined();
    expect(guardado('student_events', 'sev_2')).toBeDefined();
  });

  it('con un servidor antiguo o un token vencido se detiene con un mensaje claro y sin escribir', async () => {
    const base = [evento('sev_1')];
    const objetivo = [evento('sev_1', { hora: '10:00' }), evento('sev_2')];
    await cargar(base);
    const viejo: Call = (a, p) => (a === 'admin.completeBatch' ? Promise.resolve({ ok: false, error: { code: 'VALIDATION_ERROR', message: `Acción desconocida: ${a}` } }) : como(CARGA)(a, p));
    await expect(completar(entrada(base, objetivo), viejo)).rejects.toThrow(/publique la versión nueva/);
    expect(guardado('student_events', 'sev_2')).toBeUndefined();
    const vencido: Call = () => Promise.resolve({ ok: false, error: { code: 'AUTH_EXPIRED', message: '' } });
    await expect(completar(entrada(base, objetivo), vencido)).rejects.toThrow(/retoma donde quedó/);
  });
});

describe('admin.completeBatch', () => {
  const lote = (items: unknown[], table = 'student_events') => ({ table, year: TEST_YEAR, items });

  it('omite lo que cambió, no existe o tiene otro valor, y audita sin contenido', async () => {
    await cargar([evento('sev_1'), evento('sev_2')]);
    const rev = guardado('student_events', 'sev_1').rev as number;
    const d = await ok(como(CARGA), 'admin.completeBatch', lote([{ id: 'sev_1', rev: rev + 5, add: { hora: '1' } }, { id: 'sev_x', rev: 1, add: { hora: '1' } }, { id: 'sev_2', rev, replace: [{ path: ['summary'], from: 'otro', to: 'nuevo' }] }]));
    expect(d).toMatchObject({ applied: 0, skipped: { sev_1: 'modificado', sev_x: 'no_existe', sev_2: 'distinto' } });
  });

  it('no rebaja la confidencialidad ni deja tocar campos del sistema', async () => {
    await cargar([evento('sev_1')]);
    const rev = guardado('student_events', 'sev_1').rev;
    const baja = await como(CARGA)('admin.completeBatch', lote([{ id: 'sev_1', rev, replace: [{ path: ['confidentiality'], from: 'area', to: 'normal' }] }]));
    expect(baja).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    expect(await como(CARGA)('admin.completeBatch', lote([{ id: 'sev_1', rev, replace: [{ path: ['updated_by'], from: 'usr_carga', to: 'usr_x' }] }]))).toMatchObject({ ok: false });
    await ok(como(CARGA), 'admin.completeBatch', lote([{ id: 'sev_1', rev, add: { deleted_at: 5, updated_by: 'usr_x', hora: '1' } }]));
    expect(guardado('student_events', 'sev_1')).toMatchObject({ updated_by: 'usr_carga', hora: '1' });
  });

  it('exige el mismo permiso que importar y una tabla importable', async () => {
    await cargar([evento('sev_1')]);
    const rev = guardado('student_events', 'sev_1').rev;
    expect(await como(CONV)('admin.completeBatch', lote([{ id: 'sev_1', rev, add: { hora: '1' } }]))).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(await como(CARGA)('admin.completeBatch', lote([{ id: 'x', rev: 1 }], 'no_existe'))).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
  });
});

describe('students.ficha_matricula', () => {
  it('solo la recibe quien puede editar fichas o importar', async () => {
    await ok(como(CARGA, 'API_CORE'), 'admin.importBatch', { table: 'students', records: [{ id: 'stu_1', first_names: 'Nombre', last_names: 'Inventado', course_id: 'crs_1a', status: 'activo', ficha_matricula: { salud: 'dato inventado' } }] });
    const ver = async (u: SessionInput) => JSON.stringify(await ok(como(u, 'API_CORE'), 'sync', { tables: ['students'], sinceRev: 0 }));
    expect(await ver(session('usr_utp', 'directivo_utp'))).toContain('dato inventado');
    for (const u of [session('usr_doc', 'docente', ['crs_1a']), CONV, PIE]) {
      const visto = await ver(u);
      expect(visto).toContain('stu_1');
      expect(visto).not.toContain('dato inventado');
    }
  });
});
