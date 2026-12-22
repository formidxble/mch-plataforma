import { beforeEach, describe, expect, it } from 'vitest';
import { normBirthday, normHours, parseHours, prepareSuspension } from '../../backends/api-core/src/gestion_rules';
import { coreService } from '../../backends/api-core/src/service';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import type { HeadlessRecord } from '../../backends/shared/sheets_engine';
import type { GoogleTokenInfo } from '../../backends/shared/types';
import { bootstrapService, createSimEnv, FakeMail, TEST_SECRET, type SimEnv } from './simulator';

let env: SimEnv;
const noTokenInfo: GoogleTokenInfo = { fetch: () => ({}) };

function session(sub: string, role: Role, courses: string[] = []): SessionInput {
  return { sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0 };
}
const ADMIN = session('usr_admin', 'admin');
const UTP = session('usr_utp', 'directivo_utp');
const DOC = session('usr_doc', 'docente', ['crs_1a']);

function post(user: SessionInput, action: string, payload: Record<string, unknown>) {
  const token = signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  const r = createRouter({ service: 'API_CORE', version: 'test', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...coreService({ tokenInfo: () => noTokenInfo, drive: () => env.drive, mail: () => new FakeMail() }) });
  return r.handlePost(JSON.stringify({ action, token, payload }));
}
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
function rows(user: SessionInput, table: string): HeadlessRecord[] {
  const res = post(user, 'sync', { tables: [table] }) as ApiSuccess;
  return (res.data as { changes: Record<string, { upserts: HeadlessRecord[] }> }).changes[table]?.upserts ?? [];
}
const sus = (id: string, data: Record<string, unknown>, expectedRev = 0) => ({ table: 'class_suspensions', op: 'upsert', id, expectedRev, data: { date_from: '2026-05-04', date_to: '2026-05-05', courses: ['crs_1a'], jornada: 'ambas', reason: 'Salida pedagógica', ...data } });

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE');
});

describe('API_CORE · cursos sin clases', () => {
  it('gestión los registra; el servidor normaliza y el docente solo los lee', () => {
    expect(code(post(UTP, 'mutate', { ops: [sus('sus_1', { date_to: '', courses: ['crs_1a', 'crs_1a', 'crs_2a'], reason: '  Jornada de reflexión  ' })] }))).toBe('OK');
    const [r] = rows(DOC, 'class_suspensions');
    expect(r).toMatchObject({ date_from: '2026-05-04', date_to: '2026-05-04', courses: ['crs_1a', 'crs_2a'], jornada: 'ambas', reason: 'Jornada de reflexión' });
    expect(code(post(DOC, 'mutate', { ops: [sus('sus_2', {})] }))).toBe('FORBIDDEN');
  });

  it('rechaza fechas, cursos, jornada o motivo inválidos', () => {
    for (const bad of [{ date_from: '2026-02-30' }, { date_to: '2026-05-01' }, { courses: [] }, { courses: ['1a'] }, { jornada: 'noche' }, { reason: '' }, { reason: 'x'.repeat(201) }]) {
      expect(code(post(UTP, 'mutate', { ops: [sus('sus_x', bad)] }))).toBe('VALIDATION_ERROR');
    }
  });

  it('se eliminan con soft-delete (control de versión)', () => {
    post(UTP, 'mutate', { ops: [sus('sus_1', {})] });
    const [r] = rows(UTP, 'class_suspensions');
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'class_suspensions', op: 'delete', id: 'sus_1', expectedRev: r!.rev }] }))).toBe('OK');
    expect(rows(UTP, 'class_suspensions')).toHaveLength(0);
  });
});

describe('API_CORE · datos del personal', () => {
  const user = (data: Record<string, unknown>) => ({ table: 'users', op: 'upsert', id: 'usr_x', expectedRev: 0, data: { email: 'x@example.cl', role: 'docente', status: 'active', nombres: 'X', ...data } });

  it('normaliza cumpleaños y horas (acepta 28:30 del sistema anterior)', () => {
    expect(code(post(ADMIN, 'mutate', { ops: [user({ cumpleanos: '3-7', horas: { contrato: '44', lectivas: '28:30', no_lectivas: '15,5' } })] }))).toBe('OK');
    expect(rows(ADMIN, 'users')[0]).toMatchObject({ cumpleanos: '03-07', horas: { contrato: 44, lectivas: 28.5, no_lectivas: 15.5 } });
  });

  it('rechaza cumpleaños o horas inválidas', () => {
    expect(code(post(ADMIN, 'mutate', { ops: [user({ cumpleanos: '02-30' })] }))).toBe('VALIDATION_ERROR');
    expect(code(post(ADMIN, 'mutate', { ops: [user({ horas: { contrato: 50 } })] }))).toBe('VALIDATION_ERROR');
    expect(code(post(ADMIN, 'mutate', { ops: [user({ horas: { contrato: 30, lectivas: 20, no_lectivas: 15 } })] }))).toBe('VALIDATION_ERROR');
  });

  it('funciones de validación', () => {
    expect(parseHours('37:45')).toBeCloseTo(37.75);
    expect(parseHours('')).toBe(0);
    expect(Number.isNaN(parseHours('abc'))).toBe(true);
    expect(normBirthday('')).toBe('');
    expect(normHours(undefined)).toEqual({ contrato: 0, lectivas: 0, no_lectivas: 0 });
    expect(() => prepareSuspension({ date_from: '2026-05-04', courses: ['crs_1a'], reason: 'x', jornada: 'ambas' })).not.toThrow();
  });
});
