import { beforeEach, describe, expect, it } from 'vitest';
import { coreService } from '../../backends/api-core/src/service';
import { EVIDENCE_FOLDER_PROP } from '../../backends/api-libro/src/files';
import { LEGACY_COPY_MAX, type LegacyCopyResult } from '../../backends/api-libro/src/legacy';
import { libroService } from '../../backends/api-libro/src/service';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import type { HeadlessRecord } from '../../backends/shared/sheets_engine';
import type { GoogleTokenInfo, HttpClient } from '../../backends/shared/types';
import { bootstrapService, createSimEnv, FakeMail, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;
const CARPETA = 'carpeta_evidencias_01';
const AJENA = 'carpeta_de_otra_cuenta_01';

function session(sub: string, role: Role, courses: string[] = []): SessionInput {
  return { sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0 };
}
const ADMIN = session('usr_admin', 'admin');
const UTP = session('usr_utp', 'directivo_utp');

const noHttp: HttpClient = { request: () => ({ status: 500, body: '' }) };
const noTokenInfo: GoogleTokenInfo = { fetch: () => ({}) };

function libro() {
  return createRouter({ service: 'API_LIBRO', version: 'test', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...libroService({ drive: () => env.drive, http: () => noHttp, mail: () => new FakeMail() }) });
}
function core() {
  return createRouter({ service: 'API_CORE', version: 'test', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...coreService({ tokenInfo: () => noTokenInfo, drive: () => env.drive, mail: () => new FakeMail() }) });
}
function post(r: ReturnType<typeof libro>, user: SessionInput, action: string, payload: Record<string, unknown>) {
  const token = signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return r.handlePost(JSON.stringify({ action, token, payload }));
}
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
const data = <T = Record<string, unknown>>(r: unknown) => (r as ApiSuccess).data as T;

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('ALLOWED_DOMAIN', 'example.cl');
  env.props.set(EVIDENCE_FOLDER_PROP, CARPETA);
  bootstrapService(env, 'API_CORE');
  bootstrapService(env, 'API_LIBRO');
});

describe('Migración · admin.copyLegacyFiles', () => {
  it('copia archivos de otra cuenta a la carpeta restringida, sin tocar el original', () => {
    const a = env.drive.seed({ name: 'acta.pdf', parents: [AJENA] });
    const b = env.drive.seed({ name: 'informe.pdf', parents: [AJENA] });
    const r = post(libro(), ADMIN, 'admin.copyLegacyFiles', { drive_ids: [a.id, b.id] });
    expect(code(r)).toBe('OK');
    const res = data<{ results: LegacyCopyResult[] }>(r).results;
    expect(res.every((x) => x.ok && x.copied)).toBe(true);
    for (const x of res) {
      expect(x.new_id).not.toBe(x.drive_id);
      expect(env.drive.files.get(x.new_id!)!.parents).toEqual([CARPETA]);
    }
    expect(env.drive.files.get(a.id)!.parents).toEqual([AJENA]);
  });

  it('idempotente si ya está en la carpeta; errores por archivo sin detener el lote', () => {
    const dentro = env.drive.seed({ parents: [CARPETA] });
    const enPapelera = env.drive.seed({ parents: [AJENA], trashed: true });
    const carpeta = env.drive.seed({ parents: [AJENA], mimeType: 'application/vnd.google-apps.folder' });
    const r = post(libro(), ADMIN, 'admin.copyLegacyFiles', { drive_ids: [dentro.id, 'id_inexistente_0001', enPapelera.id, carpeta.id, 'x'] });
    const res = data<{ results: LegacyCopyResult[] }>(r).results;
    expect(res.map((x) => (x.ok ? (x.copied ? 'copiado' : 'ya') : x.code))).toEqual(['ya', 'FORBIDDEN', 'FORBIDDEN', 'VALIDATION_ERROR', 'VALIDATION_ERROR']);
    expect(res[0]!.new_id).toBe(dentro.id);
    expect(env.drive.calls.copyFile).toBe(0);
  });

  it('solo admin, con carpeta configurada y lotes acotados', () => {
    const a = env.drive.seed({ parents: [AJENA] });
    expect(code(post(libro(), UTP, 'admin.copyLegacyFiles', { drive_ids: [a.id] }))).toBe('FORBIDDEN');
    expect(code(post(libro(), ADMIN, 'admin.copyLegacyFiles', { drive_ids: Array(LEGACY_COPY_MAX + 1).fill(a.id) }))).toBe('VALIDATION_ERROR');
    env.props.set(EVIDENCE_FOLDER_PROP, '');
    expect(code(post(libro(), ADMIN, 'admin.copyLegacyFiles', { drive_ids: [a.id] }))).toBe('INTERNAL_ERROR');
    expect(env.drive.calls.copyFile).toBe(0);
  });

  it('respeta el umbral crítico de almacenamiento', () => {
    const a = env.drive.seed({ parents: [AJENA] });
    env.drive.quota = { limit: 100, usage: 99 };
    const res = data<{ results: LegacyCopyResult[] }>(post(libro(), ADMIN, 'admin.copyLegacyFiles', { drive_ids: [a.id] })).results;
    expect(res[0]).toMatchObject({ ok: false, code: 'QUOTA_BLOCKED' });
  });
});

describe('Migración · admin.importBatch amplía tablas', () => {
  it('API_LIBRO importa registros, acuerdos, planes y evidencias del año indicado', () => {
    const lib = libro();
    const cases: [string, Record<string, unknown>][] = [
      ['student_events', { id: 'sev_m1', student_id: 'stu_1', course_id: 'crs_1a', date: '2026-04-01', area: 'convivencia', kind: 'entrevista', confidentiality: 'area', status: 'vigente', author_id: 'usr_conv', summary: 'Registro migrado' }],
      ['course_events', { id: 'cev_m1', course_id: 'crs_1a', date: '2026-04-02', area: 'utp', kind: 'traspaso', status: 'vigente', author_id: 'usr_utp', title: 'Traspaso' }],
      ['agreements', { id: 'agr_m1', scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', event_id: 'sev_m1', due_date: '2026-05-01', status: 'pendiente', text: 'Acuerdo' }],
      ['plans', { id: 'pln_m1', scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', area: 'pie', status: 'activo', objective: 'Objetivo' }],
      ['evidences', { id: 'ev_m1', scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', event_id: '', kind: 'documento', drive_id: 'archivo_copiado_0001' }],
    ];
    for (const [table, rec] of cases) {
      const r = post(lib, ADMIN, 'admin.importBatch', { table, year: TEST_YEAR, records: [rec] });
      expect([table, code(r)]).toEqual([table, 'OK']);
      expect(data<{ applied: number }>(r).applied).toBe(1);
    }
    const again = post(lib, ADMIN, 'admin.importBatch', { table: 'student_events', year: TEST_YEAR, records: [cases[0]![1]] });
    expect(data<{ applied: number; unchanged: number }>(again)).toMatchObject({ applied: 0, unchanged: 1 });
    const sync = post(lib, ADMIN, 'sync', { tables: ['student_events'], sinceRev: 0 });
    const rows = data<{ changes: Record<string, { upserts: HeadlessRecord[] }> }>(sync).changes.student_events!.upserts;
    expect(rows.map((x) => x.id)).toEqual(['sev_m1']);
  });

  it('API_CORE importa licencias y cursos sin clases; un perfil sin core.imports no puede', () => {
    const c = core();
    const abs = { id: 'abs_m1', user_id: 'usr_doc', date_from: '2026-04-01', date_to: '2026-04-03', kind: 'licencia', replacement_mode: 'none' };
    expect(code(post(c, ADMIN, 'admin.importBatch', { table: 'absences', year: TEST_YEAR, records: [abs] }))).toBe('OK');
    expect(code(post(c, ADMIN, 'admin.importBatch', { table: 'class_suspensions', year: TEST_YEAR, records: [{ id: 'sus_m1', date_from: '2026-05-01', date_to: '2026-05-01', courses: ['crs_1a'] }] }))).toBe('OK');
    expect(code(post(c, session('usr_doc', 'docente', ['crs_1a']), 'admin.importBatch', { table: 'absences', year: TEST_YEAR, records: [abs] }))).toBe('FORBIDDEN');
  });
});
