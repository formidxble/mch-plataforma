import { beforeEach, describe, expect, it } from 'vitest';
import { libroActions } from '../../backends/api-libro/src/actions';
import { libroAuthorize, libroPrepareOps, libroRecordFilter } from '../../backends/api-libro/src/policy';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;

const session = (sub: string, role: Role, courses: string[]): SessionInput => ({ sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0 });
const DOC = session('usr_doc', 'docente', ['crs_1a']);
const PIE = session('usr_pie', 'pie', ['crs_1a']);
const AJENO = session('usr_ajeno', 'docente', ['crs_1a']);
const OTRO_CURSO = session('usr_otro', 'docente', ['crs_2a']);
const UTP = session('usr_utp', 'directivo_utp', []);
const CONV = session('usr_conv', 'convivencia', []);

function post(user: SessionInput, action: string, payload: Record<string, unknown> = {}) {
  const router = createRouter({
    service: 'API_LIBRO',
    version: '0.0.0',
    schema: env.schema,
    servedBooks: ['DB_LIBRO'],
    deps: { ...env },
    authorize: libroAuthorize,
    recordFilter: libroRecordFilter,
    prepareOps: libroPrepareOps,
    actions: libroActions(),
    logger: { error: () => {}, warn: () => {} },
  });
  return router.handlePost(JSON.stringify({ action, token: signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload }));
}
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
const data = <T = Record<string, unknown>>(r: unknown) => (r as ApiSuccess).data as T;

const book = () => new HeadlessBook(env.schema.books.DB_LIBRO!, env.props.get(`DB_LIBRO_${TEST_YEAR}_ID`)!, env, env.schema.engine);
const all = (table: string) => book().sync({ sinceRev: 0, tables: [table] }).changes[table]!.upserts;
const cev = (id = 'cev_1') => all('course_events').find((r) => r.id === id)!;

const REUNION = {
  course_id: 'crs_1a',
  date: '2026-06-10',
  area: 'docente',
  kind: 'reunion_lineal',
  title: 'Reunión 1',
  status: 'registrado',
  flags: { asistencia_pin: true },
  details: { bloques: { vision: 'Texto inicial' } },
  participants: [
    { user_id: 'usr_doc', nombre: 'Docente Ficticio', cargo: 'Profesor jefe' },
    { user_id: 'usr_pie', nombre: 'PIE Ficticio', cargo: 'Educadora diferencial' },
    { user_id: 'usr_otro', nombre: 'Otro Ficticio', cargo: 'Docente' },
    { nombre: 'Externa Ficticia', cargo: 'Red de salud' },
  ],
};
const save = (u: SessionInput, d: Record<string, unknown>, rev = cev()?.rev ?? 0, id = 'cev_1') => post(u, 'mutate', { ops: [{ table: 'course_events', op: 'upsert', id, expectedRev: rev, data: d }] });
const escribir = (u: SessionInput, texto: string, extra: Record<string, unknown> = {}) => save(u, { ...cev(), details: { bloques: { vision: texto } }, ...extra });
const cerrar = (u: SessionInput, rev = cev().rev) => post(u, 'course.close', { eventId: 'cev_1', expectedRev: rev });

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE');
  bootstrapService(env, 'API_LIBRO');
  expect(code(save(DOC, REUNION, 0))).toBe('OK');
});

describe('Reuniones · quién escribe', () => {
  it('un participante de otra área escribe el contenido y queda su autoría por bloque', () => {
    expect(code(escribir(PIE, 'Aporte de PIE'))).toBe('OK');
    const e = cev();
    expect(e).toMatchObject({ author_id: 'usr_doc', area: 'docente', details: { bloques: { vision: 'Aporte de PIE' } } });
    expect((e.details as { bloques_por: Record<string, { by: string }> }).bloques_por.vision!.by).toBe('usr_pie');
  });

  it('un participante no cambia título, fecha, autoría, participantes, PIN ni área', () => {
    post(DOC, 'course.setPin', { eventId: 'cev_1' });
    const antes = cev();
    expect(code(escribir(PIE, 'x', { title: 'Otro', date: '2026-01-01', author_id: 'usr_pie', participants: [], area: 'pie', kind: 'comentario', course_id: 'crs_1a', pin_hash: 'x' }))).toBe('OK');
    const e = cev();
    for (const f of ['title', 'date', 'author_id', 'participants', 'area', 'kind', 'pin_hash', 'pin_expires_at']) expect(e[f]).toEqual(antes[f]);
  });

  it('quien no participa, o no tiene el curso, no escribe; un participante no la elimina', () => {
    expect(code(escribir(AJENO, 'x'))).toBe('FORBIDDEN');
    expect(code(escribir(OTRO_CURSO, 'x'))).toBe('FORBIDDEN');
    expect(code(post(PIE, 'mutate', { ops: [{ table: 'course_events', op: 'delete', id: 'cev_1', expectedRev: cev().rev }] }))).toBe('FORBIDDEN');
  });

  it('quien dirige y UTP cambian los datos, pero no el tipo ni el curso', () => {
    expect(code(save(UTP, { ...cev(), title: 'Nuevo', kind: 'comentario', course_id: 'crs_2a' }))).toBe('OK');
    expect(cev()).toMatchObject({ title: 'Nuevo', kind: 'reunion_lineal', course_id: 'crs_1a', author_id: 'usr_doc' });
  });

  it('dos personas a la vez: la segunda recibe 409 y no pisa lo guardado', () => {
    const vieja = cev();
    escribir(PIE, 'Primero');
    const r = save(DOC, { ...vieja, details: { bloques: { vision: 'Segundo' } } }, vieja.rev);
    expect(code(r)).toBe('CONFLICT');
    expect(cev().details).toMatchObject({ bloques: { vision: 'Primero' } });
  });

  it('valida participantes', () => {
    expect(code(save(DOC, { ...cev(), participants: [{ cargo: 'sin nombre' }] }))).toBe('VALIDATION_ERROR');
    expect(code(save(DOC, { ...cev(), participants: ['usr_pie', { user_id: 'usr_pie' }] }))).toBe('OK');
    expect(cev().participants).toEqual([{ user_id: 'usr_pie', nombre: '', cargo: '' }]);
  });
});

describe('Reuniones · cierre', () => {
  it('cierra quien dirige, con la versión vigente y hora del servidor', () => {
    expect(code(cerrar(PIE))).toBe('FORBIDDEN');
    expect(code(cerrar(DOC, cev().rev - 1))).toBe('CONFLICT');
    expect(code(save(DOC, { ...cev(), closed_at: 5 }))).toBe('VALIDATION_ERROR');
    const r = cerrar(DOC);
    expect(code(r)).toBe('OK');
    expect(data<{ record: HeadlessRecord }>(r).record).toMatchObject({ closed_at: env.clock.now(), closed_by: 'usr_doc', status: 'cerrada' });
  });

  it('una reunión nueva no puede nacer cerrada', () => {
    save(DOC, { ...REUNION, closed_at: 5, closed_by: 'usr_x' }, 0, 'cev_2');
    expect(cev('cev_2')).not.toHaveProperty('closed_at');
  });

  it('cerrada: nadie la edita ni elimina, no hay PIN ni asistencia', () => {
    const { pin } = data<{ pin: string }>(post(DOC, 'course.setPin', { eventId: 'cev_1' }));
    cerrar(DOC);
    for (const u of [DOC, PIE, UTP]) expect(code(escribir(u, 'tarde'))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: [{ table: 'course_events', op: 'delete', id: 'cev_1', expectedRev: cev().rev }] }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'course.setPin', { eventId: 'cev_1' }))).toBe('FORBIDDEN');
    expect(code(post(PIE, 'course.checkInPin', { eventId: 'cev_1', pin }))).toBe('FORBIDDEN');
    expect(cev()).not.toHaveProperty('pin_hash');
  });

  it('sus acuerdos solo cambian de cumplimiento', () => {
    const acuerdo = { scope_type: 'course', scope_id: 'crs_1a', course_id: 'crs_1a', event_id: 'cev_1', text: 'Citar', due_date: '2026-07-01', status: 'pendiente' };
    const op = (id: string, d: Record<string, unknown>, rev: number) => post(PIE, 'mutate', { ops: [{ table: 'agreements', op: 'upsert', id, expectedRev: rev, data: d }] });
    expect(code(op('agr_1', acuerdo, 0))).toBe('OK');
    cerrar(DOC);
    const a = () => all('agreements').find((x) => x.id === 'agr_1')!;
    expect(code(op('agr_2', acuerdo, 0))).toBe('FORBIDDEN');
    expect(code(op('agr_1', { ...a(), text: 'Otra cosa' }, a().rev))).toBe('FORBIDDEN');
    expect(code(op('agr_1', { ...a(), due_date: '2026-08-01' }, a().rev))).toBe('FORBIDDEN');
    expect(code(op('agr_1', { ...a(), event_id: '' }, a().rev))).toBe('FORBIDDEN');
    expect(code(op('agr_1', { ...a(), status: 'cumplido', history: [{ to: 'cumplido' }] }, a().rev))).toBe('OK');
    expect(code(op('agr_1', { ...a(), status: 'reprogramado', due_date: '2026-08-01' }, a().rev))).toBe('OK');
    expect(code(post(PIE, 'mutate', { ops: [{ table: 'agreements', op: 'delete', id: 'agr_1', expectedRev: a().rev }] }))).toBe('FORBIDDEN');
  });

  it('reabre solo quien edita fichas, con motivo, y queda registrado', () => {
    cerrar(DOC);
    const abrir = (u: SessionInput, reason = 'Faltó un acuerdo') => post(u, 'course.reopen', { eventId: 'cev_1', expectedRev: cev().rev, reason });
    expect(code(abrir(DOC))).toBe('FORBIDDEN');
    expect(code(abrir(CONV))).toBe('FORBIDDEN');
    expect(code(abrir(UTP, ' '))).toBe('VALIDATION_ERROR');
    expect(code(abrir(UTP))).toBe('OK');
    expect(cev()).not.toHaveProperty('closed_at');
    expect(cev().reopened).toMatchObject([{ by: 'usr_utp', reason: 'Faltó un acuerdo', closed_by: 'usr_doc' }]);
    expect(code(escribir(PIE, 'ahora sí'))).toBe('OK');
  });

  it('marcas de repitencia: solo UTP y administración, selladas por el servidor y con control de versión', () => {
    const marca = (casos: unknown, extra = {}) => ({ course_id: 'crs_1a', date: '2026-12-26', area: 'utp', kind: 'repitencia', anio: 2026, status: 'registrado', details: { casos }, ...extra });
    const a = { student_id: 'stu_1', resolucion: 'repite', texto: '', by: 'usr_falso', at: 1 };
    for (const u of [DOC, PIE, CONV]) expect(code(save(u, marca([a]), 0, 'cev_r'))).toBe('FORBIDDEN');
    expect(code(save(UTP, marca([{ student_id: 'stu_1', resolucion: '' }]), 0, 'cev_r'))).toBe('VALIDATION_ERROR');
    expect(code(save(UTP, marca([a]), 0, 'cev_r'))).toBe('OK');
    const v1 = cev('cev_r');
    expect(v1.details).toMatchObject({ casos: [{ student_id: 'stu_1', by: 'usr_utp' }] });
    expect((v1.details as { casos: { at: number }[] }).casos[0]!.at).toBeGreaterThan(1);
    expect(code(save(UTP, marca([a, { student_id: 'stu_2', resolucion: 'repite' }], { course_id: 'crs_2a' }), v1.rev, 'cev_r'))).toBe('OK');
    expect(cev('cev_r').course_id).toBe('crs_1a');
    expect(code(save(UTP, marca([]), v1.rev, 'cev_r'))).toBe('CONFLICT');
    expect(code(save(DOC, marca([]), cev('cev_r').rev, 'cev_r'))).toBe('FORBIDDEN');
  });

  it('un consejo no se cierra con resoluciones pendientes', () => {
    const consejo = (resolucion: string) => ({ ...REUNION, kind: 'consejo_evaluacion', area: 'utp', details: { casos: [{ student_id: 'stu_1', resolucion }] } });
    save(UTP, consejo(''), 0, 'cev_c');
    const close = () => post(UTP, 'course.close', { eventId: 'cev_c', expectedRev: cev('cev_c').rev });
    expect(code(close())).toBe('VALIDATION_ERROR');
    save(UTP, { ...cev('cev_c'), ...consejo('repite') }, cev('cev_c').rev, 'cev_c');
    expect(code(close())).toBe('OK');
  });
});
