import { beforeEach, describe, expect, it } from 'vitest';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { createRouter, santiagoYear, type ApiFailure, type ApiSuccess } from '../../backends/shared/router';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from './simulator';

const ADMIN: SessionInput = {
  sub: 'usr_admin',
  email: 'admin.prueba@example.cl',
  role: 'admin',
  perms: ['core.admin'],
  courses: [],
  replacesUserId: null,
  sessionVer: 1,
};
const DOCENTE: SessionInput = { ...ADMIN, sub: 'usr_doc', email: 'docente.prueba@example.cl', role: 'docente', perms: [], courses: ['crs_1a'] };

let env: SimEnv;
let logs: unknown[][];

function router(service: 'API_CORE' | 'API_LIBRO' = 'API_LIBRO') {
  return createRouter({
    service,
    version: '0.1.0',
    schema: env.schema,
    servedBooks: service === 'API_LIBRO' ? ['DB_LIBRO'] : ['DB_CORE', 'DB_GESTION'],
    deps: { ...env },
    logger: { error: (...a: unknown[]) => logs.push(a), warn: (...a: unknown[]) => logs.push(a) },
  });
}

function post(body: unknown, service?: 'API_CORE' | 'API_LIBRO') {
  return router(service).handlePost(JSON.stringify(body));
}

function token(user: SessionInput = ADMIN) {
  return signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
}

const sevOp = (id: string, expectedRev = 0) => ({
  table: 'student_events',
  op: 'upsert',
  id,
  expectedRev,
  data: { student_id: 'stu_0001', area: 'convivencia', kind: 'entrevista', summary: 'Contenido sensible de prueba' },
});

beforeEach(() => {
  env = createSimEnv();
  logs = [];
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE'); // crea DB_AUDIT del año
  bootstrapService(env, 'API_LIBRO');
});

describe('router unificado (contrato docs/03)', () => {
  it('GET health responde sin autenticación', () => {
    const res = router().handleGet({ action: 'health' }) as ApiSuccess;
    expect(res).toEqual({ ok: true, data: { service: 'API_LIBRO', version: '0.1.0', time: env.clock.now() } });
  });

  it('errores con formato estándar: JSON inválido, sin token, acción desconocida', () => {
    expect(router().handlePost('{no json')).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    expect(post({ action: 'sync', payload: {} })).toMatchObject({ ok: false, error: { code: 'AUTH_REQUIRED' } });
    expect(post({ action: 'borrarTodo', token: token() })).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
  });

  it('token expirado → AUTH_EXPIRED', () => {
    const t = token();
    env.clock.advance(7 * 3600 * 1000);
    expect(post({ action: 'sync', token: t, payload: { tables: ['student_events'] } })).toMatchObject({ error: { code: 'AUTH_EXPIRED' } });
  });

  it('Fase 0 es segura por defecto: un usuario no admin recibe FORBIDDEN', () => {
    const res = post({ action: 'sync', token: token(DOCENTE), payload: { tables: ['student_events'] } }) as ApiFailure;
    expect(res.error.code).toBe('FORBIDDEN');
  });

  it('mutate + sync de punta a punta con rev en la respuesta', () => {
    const m = post({ action: 'mutate', token: token(), payload: { ops: [sevOp('sev_1')] } }) as ApiSuccess;
    expect(m).toMatchObject({ ok: true, rev: 1 });
    const s = post({ action: 'sync', token: token(), payload: { sinceRev: 0, tables: ['student_events'] } }) as ApiSuccess;
    expect(s.rev).toBe(1);
    expect((s.data as { changes: Record<string, { upserts: unknown[] }> }).changes.student_events?.upserts).toHaveLength(1);
    const u = post({ action: 'sync', token: token(), payload: { sinceRev: 1, tables: ['student_events'] } }) as ApiSuccess;
    expect(u.data).toMatchObject({ unchanged: true, rev: 1 });
  });

  it('CONFLICT viaja con details { id, serverRev }', () => {
    post({ action: 'mutate', token: token(), payload: { ops: [sevOp('sev_1')] } });
    const res = post({ action: 'mutate', token: token(), payload: { ops: [sevOp('sev_1', 0)] } }) as ApiFailure;
    expect(res.error).toMatchObject({ code: 'CONFLICT', details: { id: 'sev_1', serverRev: 1 } });
  });

  it('registra la bitácora en DB_AUDIT sin el contenido del registro (0 PII)', () => {
    post({ action: 'mutate', token: token(), payload: { ops: [sevOp('sev_1')] } });
    const auditId = env.props.get(`DB_AUDIT_${santiagoYear(env.clock.now())}_ID`) as string;
    const rows = env.sheets.dump(auditId, 'audit_log');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual([env.clock.now(), 'API_LIBRO', 'usr_admin', 'admin.prueba@example.cl', 'admin', 'mutate.upsert', 'student_events', 'sev_1', 'applied rev=1']);
    expect(JSON.stringify(rows)).not.toContain('Contenido sensible');
  });

  it('si la bitácora falla, la mutación se confirma igual y queda en logs', () => {
    post({ action: 'mutate', token: token(), payload: { ops: [sevOp('sev_1')] } });
    env.sheets.failNext('append'); // una edición no hace append de datos: el único append es el de bitácora
    const res = post({ action: 'mutate', token: token(), payload: { ops: [sevOp('sev_1', 1)] } });
    expect(res).toMatchObject({ ok: true, rev: 2 });
    expect(logs.some((l) => String(l[0]).includes('bitácora'))).toBe(true);
  });

  it('las tablas de una solicitud deben ser de un mismo libro atendido por el servicio', () => {
    expect(post({ action: 'sync', token: token(), payload: { tables: ['users'] } })).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    expect(post({ action: 'sync', token: token(), payload: { tables: ['users', 'school_weeks'] } }, 'API_CORE')).toMatchObject({
      error: { code: 'VALIDATION_ERROR', message: expect.stringContaining('mismo libro') },
    });
  });

  it('un año sin libro aprovisionado → VALIDATION_ERROR', () => {
    expect(post({ action: 'sync', token: token(), payload: { year: 2031, tables: ['student_events'] } })).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('los errores inesperados no filtran detalles internos', () => {
    env.sheets.failNext('batchGet', new Error('detalle interno con ID secreto'));
    const res = post({ action: 'sync', token: token(), payload: { tables: ['student_events'] } }) as ApiFailure;
    expect(res.error).toEqual({ code: 'INTERNAL_ERROR', message: 'Error interno del servidor.' });
  });
});

describe('admin.diagnostico', () => {
  it('informa libros y bitácora configurados, sin IDs ni secretos', () => {
    const res = post({ action: 'admin.diagnostico', token: token() }) as ApiSuccess;
    expect(res).toEqual({ ok: true, data: { service: 'API_LIBRO', version: '0.1.0', activeYear: 2026, activeYearSet: false, calendarYear: 2026, books: { DB_LIBRO: true }, yearly: { DB_LIBRO: { 2025: 'falta', 2026: 'abierto', 2027: 'falta' } }, audit: true, audits: { 2026: true, 2027: false }, backupFolder: false, closing: null, jwt: true } });
    expect(JSON.stringify(res)).not.toMatch(/spreadsheet|sheet_|TEST_SECRET|_ID/);
    expect((post({ action: 'admin.diagnostico', token: token() }, 'API_CORE') as ApiSuccess).data).toMatchObject({
      books: { DB_CORE: true, DB_GESTION: true },
      audit: true,
    });
  });

  it('detecta un backend sin la bitácora del año copiada', () => {
    env = createSimEnv();
    env.props.set('JWT_SECRET', TEST_SECRET);
    bootstrapService(env, 'API_LIBRO');
    expect((post({ action: 'admin.diagnostico', token: token() }) as ApiSuccess).data).toMatchObject({ books: { DB_LIBRO: true }, audit: false });
  });

  it('exige sesión de administrador', () => {
    expect(post({ action: 'admin.diagnostico', token: token(DOCENTE) })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(post({ action: 'admin.diagnostico' })).toMatchObject({ ok: false, error: { code: 'AUTH_REQUIRED' } });
  });
});

describe('santiagoYear', () => {
  it('el 31-dic a las 22:00 en Chile sigue siendo el mismo año', () => {
    expect(santiagoYear(Date.UTC(2027, 0, 1, 1, 0))).toBe(2026);
    expect(santiagoYear(Date.UTC(2027, 0, 1, 3, 0))).toBe(2027);
  });
});
