/** Acceso a registros reservados: pedirlo, compartirlo y quitarlo (backends/api-libro/src/entrevistas_rules.ts). */
import { beforeEach, describe, expect, it } from 'vitest';
import { libroService } from '../../backends/api-libro/src/service';
import { EVIDENCE_FOLDER_PROP } from '../../backends/api-libro/src/files';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import type { HeadlessRecord } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, FakeMail, TEST_SECRET, type SimEnv } from './simulator';

let env: SimEnv;

const session = (sub: string, role: Role, courses: string[], extra: string[] = []): SessionInput => ({
  sub,
  email: `${sub}@example.cl`,
  role,
  perms: effectivePerms(role, extra, []),
  courses: courseScope(role, courses),
  replacesUserId: null,
  sessionVer: 0,
});
const ADMIN = session('usr_admin', 'admin', []);
const DOC = session('usr_doc', 'docente', ['crs_1a']);
const DOC_B = session('usr_docb', 'docente', ['crs_1a']);
const DOC_2 = session('usr_doc2', 'docente', ['crs_2a']);
const CONV = session('usr_conv', 'convivencia', []);
const PIE = session('usr_pie', 'pie', ['crs_1a']);
const ENF = session('usr_enf', 'asistente_enfermeria', ['crs_1a']);
const PARA = session('usr_para', 'paradocente', []);

function post(user: SessionInput, action: string, payload: Record<string, unknown> = {}) {
  const router = createRouter({
    service: 'API_LIBRO',
    version: '0.0.0-test',
    schema: env.schema,
    deps: { ...env },
    logger: { error: () => {}, warn: () => {} },
    ...libroService({ drive: () => env.drive, http: () => ({ request: () => ({ status: 500, body: '' }) }), mail: () => new FakeMail() }),
  });
  const token = signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return router.handlePost(JSON.stringify({ action, token, payload }));
}
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
function rows(user: SessionInput, table = 'student_events'): HeadlessRecord[] {
  const r = post(user, 'sync', { tables: [table] });
  expect(code(r)).toBe('OK');
  return ((r as ApiSuccess).data as { changes: Record<string, { upserts: HeadlessRecord[] }> }).changes[table]!.upserts;
}
const guardar = (user: SessionInput, id: string, expectedRev: number, data: Record<string, unknown>) => post(user, 'mutate', { ops: [{ table: 'student_events', op: 'upsert', id, expectedRev, data }] });
const entrevista = (extra: Record<string, unknown> = {}) => ({ student_id: 'stu_1', course_id: 'crs_1a', date: '2026-04-01', area: 'docente', kind: 'entrevista', confidentiality: 'restricted', summary: 'Contenido reservado', details: { motivo: 'Tema familiar' }, entrevista: { hora: '10:00' }, ...extra });
const pedir = (u: SessionInput, motivo = 'Debo entrevistar a la familia') => post(u, 'event.requestAccess', { id: 'sev_r', motivo });
const compartir = (u: SessionInput, persona: string, allow = true) => post(u, 'event.setAccess', { id: 'sev_r', user_id: persona, allow });

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('ALLOWED_DOMAIN', 'example.cl');
  bootstrapService(env, 'API_CORE');
  bootstrapService(env, 'API_LIBRO');
  expect(code(guardar(DOC, 'sev_r', 0, entrevista()))).toBe('OK');
});

describe('acceso a una entrevista reservada', () => {
  it('al compartirla o dejar de hacerlo, el delta entrega o retira también sus acuerdos', () => {
    expect(code(post(DOC, 'mutate', { ops: [{ table: 'agreements', op: 'upsert', id: 'agr_1', expectedRev: 0, data: { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', event_id: 'sev_r', text: 'Acuerdo reservado', status: 'pendiente', responsible_id: 'usr_doc' } }] }))).toBe('OK');
    expect(rows(DOC_B, 'agreements')).toEqual([]);
    const delta = (sinceRev: number) => (post(DOC_B, 'sync', { sinceRev, tables: ['student_events', 'agreements'] }) as ApiSuccess).data as { rev: number; changes: Record<string, { upserts: HeadlessRecord[]; deletes: string[] }> };
    const antes = delta(0).rev;
    expect(code(compartir(DOC, 'usr_docb'))).toBe('OK');
    const con = delta(antes);
    expect(con.changes.agreements!.upserts).toEqual([expect.objectContaining({ id: 'agr_1', text: 'Acuerdo reservado' })]);
    expect(code(compartir(DOC, 'usr_docb', false))).toBe('OK');
    expect(delta(con.rev).changes.agreements).toEqual({ upserts: [], deletes: ['agr_1'] });
  });

  it('quien la ve redactada la pide; solo ve el estado de su solicitud y el autor recibe el motivo', () => {
    expect(rows(DOC_B)[0]).toMatchObject({ id: 'sev_r', restricted: true });
    expect(code(pedir(DOC_B))).toBe('OK');
    const [red] = rows(DOC_B);
    expect(red).toMatchObject({ restricted: true, solicitud: 'pendiente' });
    for (const f of ['summary', 'details', 'entrevista', 'access_requests', 'shared_with']) expect(red).not.toHaveProperty(f);
    expect(rows(PIE)[0]).not.toHaveProperty('solicitud');
    expect(rows(DOC)[0]!.access_requests).toEqual([expect.objectContaining({ user_id: 'usr_docb', motivo: 'Debo entrevistar a la familia', estado: 'pendiente' })]);
    // Repetirla no la duplica.
    pedir(DOC_B);
    expect(rows(DOC)[0]!.access_requests).toHaveLength(1);
  });

  it('el autor comparte: la persona ve el contenido, pero no las solicitudes de otras ni puede compartir', () => {
    pedir(DOC_B);
    pedir(PIE);
    expect(code(compartir(DOC, 'usr_docb'))).toBe('OK');
    const [ev] = rows(DOC_B);
    expect(ev).toMatchObject({ summary: 'Contenido reservado', shared_with: ['usr_docb'] });
    expect(ev).not.toHaveProperty('access_requests');
    expect(code(compartir(DOC_B, 'usr_pie'))).toBe('FORBIDDEN');
    expect(rows(PIE)[0]).toMatchObject({ restricted: true, solicitud: 'pendiente' });
    // Y puede volver atrás.
    expect(code(compartir(DOC, 'usr_docb', false))).toBe('OK');
    expect(rows(DOC_B)[0]).toMatchObject({ restricted: true, solicitud: 'rechazada' });
  });

  it('también decide quien accede a todo lo reservado; ser administrador no basta', () => {
    pedir(DOC_B);
    expect(rows(ADMIN)[0]).toMatchObject({ restricted: true });
    expect(code(compartir(ADMIN, 'usr_docb'))).toBe('FORBIDDEN');
    expect(code(compartir(CONV, 'usr_docb'))).toBe('OK');
    expect(rows(DOC_B)[0]).toMatchObject({ summary: 'Contenido reservado' });
  });

  it('fuera del curso, sin acceso a fichas o con datos inválidos no se puede pedir', () => {
    // Mismo error que si no existiera: no revela el registro.
    expect(code(pedir(DOC_2))).toBe('VALIDATION_ERROR');
    expect(code(pedir(ENF))).toBe('VALIDATION_ERROR');
    expect(code(pedir(PARA))).toBe('VALIDATION_ERROR');
    expect(code(pedir(DOC_B, 'ya'))).toBe('VALIDATION_ERROR');
    expect(code(post(DOC_B, 'event.requestAccess', { id: 'agr_1', motivo: 'Motivo válido' }))).toBe('VALIDATION_ERROR');
    expect(code(compartir(DOC, 'no-es-usuario'))).toBe('VALIDATION_ERROR');
    expect(rows(DOC)[0]).not.toHaveProperty('access_requests');
  });

  it('el cliente no puede escribir solicitudes ni compartir por `mutate` lo ajeno', () => {
    pedir(DOC_B);
    const [mio] = rows(DOC);
    expect(code(guardar(DOC, 'sev_r', mio!.rev, entrevista({ summary: 'Corregido', access_requests: [] })))).toBe('OK');
    expect(rows(DOC)[0]).toMatchObject({ summary: 'Corregido', access_requests: [expect.objectContaining({ user_id: 'usr_docb' })] });

    // Un directivo con quien se compartió puede corregir el texto, no a quién se muestra ni el nivel.
    const UTP = session('usr_utp', 'directivo_utp', []);
    compartir(DOC, 'usr_utp');
    const [ev] = rows(UTP);
    const igual = entrevista({ shared_with: ['usr_utp'] });
    expect(code(guardar(UTP, 'sev_r', ev!.rev, { ...igual, shared_with: ['usr_utp', 'usr_pie'] }))).toBe('FORBIDDEN');
    expect(code(guardar(UTP, 'sev_r', ev!.rev, { ...igual, confidentiality: 'normal' }))).toBe('FORBIDDEN');
    expect(code(guardar(UTP, 'sev_r', ev!.rev, { ...igual, summary: 'Precisión' }))).toBe('OK');
  });

  it('nivel «Área»: compartir abre el registro a una persona de otra área', () => {
    guardar(PIE, 'sev_a', 0, entrevista({ area: 'pie', confidentiality: 'area', summary: 'Solo PIE' }));
    const ver = () => rows(DOC_B).find((r) => r.id === 'sev_a');
    expect(ver()).toMatchObject({ restricted: true });
    expect(code(post(PIE, 'event.setAccess', { id: 'sev_a', user_id: 'usr_docb', allow: true }))).toBe('OK');
    expect(ver()).toMatchObject({ summary: 'Solo PIE' });
  });

  it('los archivos adjuntos reservados siguen al registro', () => {
    env.props.set(EVIDENCE_FOLDER_PROP, 'carpeta_evidencias');
    const up = post(DOC, 'files.upload', { id: 'ev_1', name: 'acta.pdf', mimeType: 'application/pdf', dataBase64: 'JVBERi0xLjQ=', scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', course_id: 'crs_1a', event_id: 'sev_r', kind: 'entrevista_firmada', confidentiality: 'restricted', area: 'docente' });
    expect(code(up)).toBe('OK');
    expect(code(post(DOC_B, 'files.get', { id: 'ev_1' }))).toBe('FORBIDDEN');
    compartir(DOC, 'usr_docb');
    expect(code(post(DOC_B, 'files.get', { id: 'ev_1' }))).toBe('OK');
    compartir(DOC, 'usr_docb', false);
    expect(code(post(DOC_B, 'files.get', { id: 'ev_1' }))).toBe('FORBIDDEN');
  });
});
