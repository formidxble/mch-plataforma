import { beforeEach, describe, expect, it } from 'vitest';
import { normTable6535 } from '../../backends/api-core/src/dotacion_rules';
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
const CONV = session('usr_conv', 'convivencia');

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

const teacher = (id: string, data: Record<string, unknown> = {}, expectedRev = 0) => ({
  table: 'staffing_teachers',
  op: 'upsert',
  id,
  expectedRev,
  data: { anio: 2027, nombre: 'Docente Prueba', depto: 'Lenguaje', ciclo: 'Media', horas: { sr_tit: 30, sep_cta: 6 }, ...data },
});
const assignment = (id: string, data: Record<string, unknown> = {}) => ({
  table: 'staffing_assignments',
  op: 'upsert',
  id,
  expectedRev: 0,
  data: { anio: 2027, docente_id: 'stt_a', asignatura: 'len', tipo: 'SR', horas: 6, cursos: ['1MA'], ...data },
});

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE');
});

describe('API_CORE · planificación de dotación', () => {
  it('solo admin y UTP (core.dotacion) la leen y la editan', () => {
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_a')] }))).toBe('OK');
    expect(rows(ADMIN, 'staffing_teachers')).toHaveLength(1);
    for (const u of [DOC, CONV]) {
      expect(code(post(u, 'sync', { tables: ['staffing_teachers'] }))).toBe('FORBIDDEN');
      expect(code(post(u, 'mutate', { ops: [teacher('stt_b')] }))).toBe('FORBIDDEN');
    }
  });

  it('normaliza el docente: horas por tipo, sin campos desconocidos (p. ej. RUT)', () => {
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_a', { rut: '1-9', horas: { sr_tit: '30', sr_cta: '2,5', pie_tit: 4 }, vacante: 'si', nombre: '  Docente Prueba ' })] }))).toBe('OK');
    const [r] = rows(UTP, 'staffing_teachers');
    expect(r).toMatchObject({ anio: 2027, nombre: 'Docente Prueba', vacante: false, horas: { sr_tit: 30, sr_cta: 2.5, sep_tit: 0, sep_cta: 0, pie_tit: 4, pie_cta: 0 }, contrato_anterior: null });
    expect(r).not.toHaveProperty('rut');
    // Sobre 44 h en total se acepta (casos reales de la planilla); la interfaz lo advierte.
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_b', { horas: { sr_tit: 25, sr_cta: 13, sep_tit: 10 } })] }))).toBe('OK');
  });

  it('rechaza docentes inválidos: sin nombre, horas fuera de rango o contrato total sobre 60 h', () => {
    for (const bad of [{ nombre: '' }, { horas: { sr_tit: -1 } }, { horas: { sr_tit: 45 } }, { horas: { sr_tit: 30, sep_tit: 20, pie_tit: 11 } }, { anio: 1999 }, { user_id: 'otro_1' }, { jef_hist: { abc: '1° A' } }]) {
      expect(code(post(UTP, 'mutate', { ops: [teacher('stt_x', bad)] }))).toBe('VALIDATION_ERROR');
    }
  });

  it('las asignaciones exigen un docente existente del mismo año (o ninguno)', () => {
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_a'), assignment('sta_1', { cursos: ['1MA', '1MA', '1MB'], horas: '4,5' })] }))).toBe('OK');
    expect(rows(UTP, 'staffing_assignments')[0]).toMatchObject({ docente_id: 'stt_a', cursos: ['1MA', '1MB'], horas: 4.5, tipo: 'SR', franja: '', horas_franja: null });
    expect(code(post(UTP, 'mutate', { ops: [assignment('sta_2', { docente_id: '' })] }))).toBe('OK');
    expect(code(post(UTP, 'mutate', { ops: [assignment('sta_3', { docente_id: 'stt_otro' })] }))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_b', { anio: 2026 }), assignment('sta_4', { docente_id: 'stt_b' })] }))).toBe('VALIDATION_ERROR');
    for (const bad of [{ tipo: 'XX' }, { cursos: [] }, { cursos: ['1 MA'] }, { asignatura: 'Lenguaje' }, { horas: 50 }]) {
      expect(code(post(UTP, 'mutate', { ops: [assignment('sta_x', bad)] }))).toBe('VALIDATION_ERROR');
    }
  });

  it('configuración por año: id stc_<año>, tabla 65/35 y cursos validados', () => {
    const cfg = (id: string, data: Record<string, unknown>) => ({ table: 'staffing_config', op: 'upsert', id, expectedRev: 0, data: { anio: 2027, ...data } });
    expect(code(post(UTP, 'mutate', { ops: [cfg('stc_2027', { tabla6535: { 44: 38, '30': 26 }, cursos: [{ id: '1MA', nombre: '1° Medio A', ciclo: 'Media', horas_plan: 42 }] })] }))).toBe('OK');
    expect(rows(UTP, 'staffing_config')[0]).toMatchObject({ tabla6535: { 30: 26, 44: 38 }, cursos: [{ id: '1MA', nombre: '1° Medio A', orden: 1, horas_plan: 42 }] });
    expect(code(post(UTP, 'mutate', { ops: [cfg('stc_2026', {})] }))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', { ops: [cfg('stc_2027', { cursos: [{ id: '1MA', nombre: 'A' }, { id: '1MA', nombre: 'B' }] })] }))).toBe('VALIDATION_ERROR');
    expect(() => normTable6535({ 10: 40 })).toThrow();
    expect(() => normTable6535({ 0: 1 })).toThrow();
  });
});
