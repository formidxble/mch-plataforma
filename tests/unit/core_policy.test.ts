import { beforeEach, describe, expect, it } from 'vitest';
import { coreAuthorize, coreRecordFilter } from '../../backends/api-core/src/policy';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;

function session(sub: string, role: Role, courses: string[] = [], extra: string[] = []): SessionInput {
  return {
    sub,
    email: `${sub}@example.cl`,
    role,
    perms: effectivePerms(role, extra, []),
    courses: courseScope(role, courses),
    replacesUserId: null,
    sessionVer: 0,
  };
}

const ADMIN = session('usr_admin', 'admin');
const UTP = session('usr_utp', 'directivo_utp');
const DOC = session('usr_doc', 'docente', ['crs_1a']);
const DOC2 = session('usr_doc2', 'docente', ['crs_2a']);
const ENF = session('usr_enf', 'asistente_enfermeria', ['crs_1a']);

function post(user: SessionInput, action: string, payload: Record<string, unknown>) {
  const token = signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return createRouter({
    service: 'API_CORE',
    version: '0.2.0',
    schema: env.schema,
    servedBooks: ['DB_CORE', 'DB_GESTION'],
    deps: { ...env },
    authorize: coreAuthorize,
    recordFilter: coreRecordFilter,
    logger: { error: () => {}, warn: () => {} },
  }).handlePost(JSON.stringify({ action, token, payload }));
}

function rows(user: SessionInput, table: string): HeadlessRecord[] {
  const res = post(user, 'sync', { tables: [table] }) as ApiSuccess;
  expect(res.ok).toBe(true);
  return (res.data as { changes: Record<string, { upserts: HeadlessRecord[] }> }).changes[table]!.upserts;
}

const mutate = (user: SessionInput, ops: unknown[]) => post(user, 'mutate', { ops });
const code = (r: unknown) => (r as { ok: boolean; error?: { code: string } }).error?.code ?? 'OK';

function book(key: 'DB_CORE' | 'DB_GESTION'): HeadlessBook {
  const prop = key === 'DB_CORE' ? 'DB_CORE_ID' : `DB_GESTION_${TEST_YEAR}_ID`;
  return new HeadlessBook(env.schema.books[key]!, env.props.get(prop)!, env, env.schema.engine);
}

function seed(key: 'DB_CORE' | 'DB_GESTION', table: string, id: string, data: Record<string, unknown>) {
  book(key).mutate([{ table, op: 'upsert', id, expectedRev: 0, data }], { userId: 'usr_semilla' });
}

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE');
});

describe('API_CORE · lectura', () => {
  beforeEach(() => {
    seed('DB_CORE', 'users', 'usr_doc', { email: 'doc@example.cl', role: 'docente', status: 'active', nombres: 'Ana', horas: { contrato: 44 }, perms: ['x'], session_ver: 2 });
    seed('DB_CORE', 'users', 'usr_otro', { email: 'otro@example.cl', role: 'docente', status: 'active', nombres: 'Beto', horas: { contrato: 30 } });
    seed('DB_CORE', 'students', 'stu_1', { course_id: 'crs_1a', rut_norm: 'ficticio1', rut: 'rut-ficticio-1', nombres: 'Est Uno', direccion: 'Calle 1', status: 'activo' });
    seed('DB_CORE', 'students', 'stu_2', { course_id: 'crs_2a', rut_norm: 'ficticio2', nombres: 'Est Dos', status: 'activo' });
  });

  it('directorio de usuarios sin datos internos, salvo el propio y core.users', () => {
    const forDoc = rows(DOC, 'users');
    expect(forDoc.find((u) => u.id === 'usr_otro')).not.toHaveProperty('horas');
    expect(forDoc.find((u) => u.id === 'usr_doc')).toHaveProperty('horas');
    expect(rows(ADMIN, 'users').find((u) => u.id === 'usr_otro')).toHaveProperty('horas');
  });

  it('estudiantes solo de sus cursos y sin RUT ni dirección para el docente', () => {
    const doc = rows(DOC, 'students');
    expect(doc.map((s) => s.id)).toEqual(['stu_1']);
    expect(doc[0]).not.toHaveProperty('rut');
    expect(doc[0]).not.toHaveProperty('rut_norm');
    expect(doc[0]).not.toHaveProperty('direccion');
    expect(rows(UTP, 'students').map((s) => s.id)).toEqual(['stu_1', 'stu_2']);
    expect(rows(UTP, 'students')[0]).toHaveProperty('rut', 'rut-ficticio-1');
  });

  it('enfermería ve los estudiantes de su curso (registro rápido)', () => {
    expect(rows(ENF, 'students').map((s) => s.id)).toEqual(['stu_1']);
  });

  it('paradocente ve la lista de todo el colegio para la asistencia, sin RUT ni dirección', () => {
    const para = rows(session('usr_para', 'paradocente'), 'students');
    expect(para.map((s) => s.id)).toEqual(['stu_1', 'stu_2']);
    expect(para[0]).not.toHaveProperty('rut');
    expect(para[0]).not.toHaveProperty('direccion');
  });

  it('PME requiere core.pme_view', () => {
    expect(code(post(DOC, 'sync', { tables: ['pme_projects'] }))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'sync', { tables: ['pme_projects', 'pme_tasks'] }))).toBe('OK');
    expect(code(post(session('usr_x', 'docente', [], ['core.pme_view']), 'sync', { tables: ['pme_tasks'] }))).toBe('OK');
  });

  it('solicitudes de permiso: cada uno ve las suyas; gestión ve todas. Notas de ausencias ocultas', () => {
    seed('DB_GESTION', 'leave_requests', 'req_1', { user_id: 'usr_doc', status: 'pendiente', reason: 'trámite' });
    seed('DB_GESTION', 'leave_requests', 'req_2', { user_id: 'usr_doc2', status: 'pendiente', reason: 'médico' });
    seed('DB_GESTION', 'absences', 'abs_1', { user_id: 'usr_doc2', kind: 'licencia', note: 'diagnóstico' });
    expect(rows(DOC, 'leave_requests').map((r) => r.id)).toEqual(['req_1']);
    expect(rows(UTP, 'leave_requests').map((r) => r.id)).toEqual(['req_1', 'req_2']);
    expect(rows(DOC, 'absences')[0]).not.toHaveProperty('note');
    expect(rows(DOC2, 'absences')[0]).toHaveProperty('note', 'diagnóstico');
    expect(rows(UTP, 'absences')[0]).toHaveProperty('note');
  });
});

describe('API_CORE · escritura', () => {
  const req = (id: string, rev: number, data: Record<string, unknown>, op: 'upsert' | 'delete' = 'upsert') => ({
    table: 'leave_requests',
    op,
    id,
    expectedRev: rev,
    ...(op === 'upsert' ? { data } : {}),
  });

  it('maestros: solo admin; usuarios: core.users', () => {
    const course = { table: 'courses', op: 'upsert', id: 'crs_1a', expectedRev: 0, data: { anio: 2026, status: 'activo' } };
    expect(code(mutate(DOC, [course]))).toBe('FORBIDDEN');
    expect(code(mutate(UTP, [course]))).toBe('FORBIDDEN');
    expect(code(mutate(ADMIN, [course]))).toBe('OK');
    const user = { table: 'users', op: 'upsert', id: 'usr_n', expectedRev: 0, data: { email: 'n@example.cl', role: 'docente', status: 'active' } };
    expect(code(mutate(UTP, [user]))).toBe('FORBIDDEN');
    expect(code(mutate(ADMIN, [user]))).toBe('OK');
  });

  it('gestión y PME según permiso', () => {
    const cal = { table: 'calendar_events', op: 'upsert', id: 'cal_1', expectedRev: 0, data: { date: '2026-03-02', section: 'INFO' } };
    const prj = { table: 'pme_projects', op: 'upsert', id: 'prj_1', expectedRev: 0, data: { area: 'Liderazgo', status: 'activo' } };
    expect(code(mutate(DOC, [cal]))).toBe('FORBIDDEN');
    expect(code(mutate(UTP, [cal]))).toBe('OK');
    expect(code(mutate(DOC, [prj]))).toBe('FORBIDDEN');
    expect(code(mutate(UTP, [prj]))).toBe('OK');
  });

  it('un lote con una sola operación prohibida se rechaza completo', () => {
    const own = req('req_a', 0, { user_id: 'usr_doc', status: 'pendiente' });
    const cal = { table: 'calendar_events', op: 'upsert', id: 'cal_1', expectedRev: 0, data: { date: '2026-03-02' } };
    expect(code(mutate(DOC, [own, cal]))).toBe('FORBIDDEN');
    expect(rows(UTP, 'leave_requests')).toEqual([]);
  });

  it('solicitudes propias: crear y editar pendientes; no aprobarse ni tocar las ajenas', () => {
    expect(code(mutate(DOC, [req('req_a', 0, { user_id: 'usr_doc', status: 'pendiente', reason: 'x' })]))).toBe('OK');
    expect(code(mutate(DOC, [req('req_b', 0, { user_id: 'usr_doc', status: 'aprobada' })]))).toBe('FORBIDDEN');
    expect(code(mutate(DOC, [req('req_c', 0, { user_id: 'usr_doc2', status: 'pendiente' })]))).toBe('FORBIDDEN');

    const mine = rows(DOC, 'leave_requests')[0]!;
    expect(code(mutate(DOC2, [req('req_a', mine.rev, { user_id: 'usr_doc2', status: 'pendiente' })]))).toBe('FORBIDDEN');
    expect(code(mutate(DOC, [req('req_a', mine.rev, { user_id: 'usr_doc', status: 'pendiente', reason: 'y' })]))).toBe('OK');
    // Con un rev desactualizado no hay permiso: el cliente debe sincronizar primero.
    expect(code(mutate(DOC, [req('req_a', mine.rev, { user_id: 'usr_doc', status: 'pendiente' })]))).toBe('FORBIDDEN');
  });

  it('una solicitud ya resuelta no la puede editar ni borrar su autor; gestión sí', () => {
    mutate(DOC, [req('req_a', 0, { user_id: 'usr_doc', status: 'pendiente' })]);
    const r1 = rows(UTP, 'leave_requests')[0]!;
    expect(code(mutate(UTP, [req('req_a', r1.rev, { user_id: 'usr_doc', status: 'aprobada' })]))).toBe('OK');
    const r2 = rows(DOC, 'leave_requests')[0]!;
    expect(code(mutate(DOC, [req('req_a', r2.rev, { user_id: 'usr_doc', status: 'pendiente' })]))).toBe('FORBIDDEN');
    expect(code(mutate(DOC, [req('req_a', r2.rev, {}, 'delete')]))).toBe('FORBIDDEN');
  });

  it('reservas de espacios: propias sí, ajenas no (salvo gestión)', () => {
    const res = (id: string, rev: number, user: string) => ({ table: 'space_bookings', op: 'upsert', id, expectedRev: rev, data: { user_id: user, date: '2026-03-02', space_id: 'spc_lab' } });
    expect(code(mutate(DOC, [res('res_1', 0, 'usr_doc')]))).toBe('OK');
    const b = rows(DOC, 'space_bookings')[0]!;
    expect(code(mutate(DOC2, [res('res_1', b.rev, 'usr_doc2')]))).toBe('FORBIDDEN');
    expect(code(mutate(DOC2, [{ table: 'space_bookings', op: 'delete', id: 'res_1', expectedRev: b.rev }]))).toBe('FORBIDDEN');
    expect(code(mutate(DOC, [{ table: 'space_bookings', op: 'delete', id: 'res_1', expectedRev: b.rev }]))).toBe('OK');
    expect(code(mutate(UTP, [res('res_2', 0, 'usr_doc2')]))).toBe('OK');
  });

  it('libro.edit_fichas sin core.imports: solo estudiantes de sus cursos', () => {
    const editor = session('usr_ed', 'docente', ['crs_1a'], ['libro.edit_fichas']);
    const stu = (id: string, course: string, rev = 0) => ({ table: 'students', op: 'upsert', id, expectedRev: rev, data: { course_id: course, status: 'activo' } });
    expect(code(mutate(editor, [stu('stu_9', 'crs_1a')]))).toBe('OK');
    expect(code(mutate(editor, [stu('stu_8', 'crs_2a')]))).toBe('FORBIDDEN');
    // Tampoco puede "traerse" a su curso un estudiante de otro curso.
    seed('DB_CORE', 'students', 'stu_7', { course_id: 'crs_2a', status: 'activo' });
    expect(code(mutate(editor, [stu('stu_7', 'crs_1a', 1)]))).toBe('FORBIDDEN');
    expect(code(mutate(DOC, [stu('stu_6', 'crs_1a')]))).toBe('FORBIDDEN');
  });
});
