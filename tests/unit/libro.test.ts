import { beforeEach, describe, expect, it } from 'vitest';
import { libroActions } from '../../backends/api-libro/src/actions';
import { EVIDENCE_FOLDER_PROP, libroFileActions } from '../../backends/api-libro/src/files';
import { libroAuthorize, libroPrepareOps, libroRecordFilter } from '../../backends/api-libro/src/policy';
import { aiActions, mailActions, piiFindings } from '../../backends/shared/ai_mail';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import type { HttpClient } from '../../backends/shared/types';
import { bootstrapService, createSimEnv, FakeMail, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

class FakeHttp implements HttpClient {
  readonly calls: { url: string; auth: string; json: unknown }[] = [];
  statuses: number[] = [];
  request(url: string, opts: { method: 'get' | 'post'; headers?: Record<string, string>; json?: unknown }) {
    this.calls.push({ url, auth: opts.headers?.Authorization ?? '', json: opts.json });
    const status = this.statuses.shift() ?? 200;
    return { status, body: JSON.stringify({ choices: [{ message: { content: 'Respuesta de prueba' } }] }) };
  }
}

let env: SimEnv;
let http: FakeHttp;
let mail: FakeMail;

function session(sub: string, role: Role, courses: string[], extra: string[] = [], replaces: string | null = null): SessionInput {
  return { sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, extra, []), courses: courseScope(role, courses), replacesUserId: replaces, sessionVer: 0 };
}
const ADMIN = session('usr_admin', 'admin', []);
const DOC = session('usr_doc', 'docente', ['crs_1a']);
const DOC_B = session('usr_docb', 'docente', ['crs_1a']);
const DOC_2 = session('usr_doc2', 'docente', ['crs_2a']);
const CONV = session('usr_conv', 'convivencia', []);
const PIE = session('usr_pie', 'pie', ['crs_1a']);
const ENF = session('usr_enf', 'asistente_enfermeria', ['crs_1a']);
const UTP = session('usr_utp', 'directivo_utp', []);

function router() {
  return createRouter({
    service: 'API_LIBRO',
    version: '0.2.0',
    schema: env.schema,
    servedBooks: ['DB_LIBRO'],
    deps: { ...env },
    authorize: libroAuthorize,
    recordFilter: libroRecordFilter,
    prepareOps: libroPrepareOps,
    actions: {
      ...libroActions(),
      ...libroFileActions(() => env.drive),
      ...aiActions({ perms: ['libro.create_events'], http: () => http }),
      ...mailActions({ perms: ['libro.create_events'], mail: () => mail }),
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

function libro(year = TEST_YEAR): HeadlessBook {
  return new HeadlessBook(env.schema.books.DB_LIBRO!, env.props.get(`DB_LIBRO_${year}_ID`)!, env, env.schema.engine);
}
function seed(table: string, records: Record<string, unknown>[], year = TEST_YEAR) {
  libro(year).mutate(records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });
}
const ev = (id: string, extra: Record<string, unknown>) => ({ id, student_id: 'stu_1', course_id: 'crs_1a', date: '2026-03-02', area: 'docente', kind: 'anotacion', author_id: 'usr_doc', confidentiality: 'normal', summary: `texto ${id}`, ...extra });
const create = (id: string, extra: Record<string, unknown>) => ({ table: 'student_events', op: 'upsert', id, expectedRev: 0, data: ev(id, extra) });

beforeEach(() => {
  env = createSimEnv();
  http = new FakeHttp();
  mail = new FakeMail();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('ALLOWED_DOMAIN', 'example.cl');
  bootstrapService(env, 'API_CORE');
  bootstrapService(env, 'API_LIBRO');
});

describe('API_LIBRO · lectura y confidencialidad', () => {
  beforeEach(() => {
    seed('student_events', [
      ev('sev_normal', {}),
      ev('sev_otro_curso', { course_id: 'crs_2a', student_id: 'stu_9' }),
      ev('sev_area_pie', { area: 'pie', kind: 'derivacion', author_id: 'usr_pie', confidentiality: 'area' }),
      ev('sev_protocolo', { area: 'convivencia', kind: 'protocolo', author_id: 'usr_conv', confidentiality: 'restricted', shared_with: ['usr_docb'], summary: 'hechos reservados' }),
      ev('sev_enf', { area: 'enfermeria', kind: 'atencion', author_id: 'usr_enf' }),
    ]);
  });

  it('solo dentro de los cursos asignados', () => {
    expect(rows(DOC, 'student_events').map((r) => r.id)).not.toContain('sev_otro_curso');
    expect(rows(DOC_2, 'student_events').map((r) => r.id)).toEqual(['sev_otro_curso']);
  });

  it('restringido: redactado para el resto; completo para autor, shared_with y libro.protocolos', () => {
    const forDoc = rows(DOC, 'student_events').find((r) => r.id === 'sev_protocolo')!;
    expect(forDoc).toMatchObject({ restricted: true, kind: 'protocolo', date: '2026-03-02' });
    expect(forDoc).not.toHaveProperty('summary');
    expect(forDoc).not.toHaveProperty('shared_with');
    expect(rows(DOC_B, 'student_events').find((r) => r.id === 'sev_protocolo')).toHaveProperty('summary', 'hechos reservados');
    expect(rows(CONV, 'student_events').find((r) => r.id === 'sev_protocolo')).toHaveProperty('summary');
    // Admin sin libro.protocolos tampoco ve el contenido.
    expect(rows(ADMIN, 'student_events').find((r) => r.id === 'sev_protocolo')).not.toHaveProperty('summary');
    expect(rows(session('usr_dir', 'admin', [], ['libro.protocolos']), 'student_events').find((r) => r.id === 'sev_protocolo')).toHaveProperty('summary');
  });

  it('área: completo para autor y misma área; reservado (redactado) para el resto con acceso al curso', () => {
    const forDoc = rows(DOC, 'student_events').find((r) => r.id === 'sev_area_pie')!;
    expect(forDoc).toMatchObject({ restricted: true, confidentiality: 'area', area: 'pie', kind: 'derivacion' });
    expect(forDoc).not.toHaveProperty('summary');
    expect(forDoc).not.toHaveProperty('author_id');
    expect(rows(ADMIN, 'student_events').find((r) => r.id === 'sev_area_pie')).toMatchObject({ restricted: true });
    expect(rows(PIE, 'student_events').find((r) => r.id === 'sev_area_pie')).toHaveProperty('summary');
    // Registro rápido (enfermería) no ve historial de otras áreas, ni siquiera redactado.
    expect(rows(ENF, 'student_events').map((r) => r.id)).not.toContain('sev_area_pie');
  });

  it('un reemplazo no hereda lo reservado del titular', () => {
    const reemplazo = session('usr_reemp', 'convivencia', ['crs_1a'], [], 'usr_conv');
    const sinProtocolos = { ...reemplazo, perms: reemplazo.perms.filter((p) => p !== 'libro.protocolos') };
    expect(rows(sinProtocolos, 'student_events').find((r) => r.id === 'sev_protocolo')).toMatchObject({ restricted: true });
  });

  it('enfermería ve las atenciones reservadas a su área aunque las registrara otra persona, y nada de otras áreas', () => {
    seed('student_events', [
      { id: 'sev_e1', student_id: 'stu_1', course_id: 'crs_1a', date: '2026-04-01', area: 'enfermeria', kind: 'atencion', confidentiality: 'area', status: 'vigente', author_id: '' },
      { id: 'sev_e2', student_id: 'stu_1', course_id: 'crs_1a', date: '2026-04-01', area: 'enfermeria', kind: 'atencion', confidentiality: 'restricted', status: 'vigente', author_id: 'usr_x' },
      { id: 'sev_e3', student_id: 'stu_1', course_id: 'crs_1a', date: '2026-04-01', area: 'pie', kind: 'atencion', confidentiality: 'area', status: 'vigente', author_id: 'usr_x' },
    ]);
    const vistos = rows(ENF, 'student_events').map((r) => r.id);
    expect(vistos).toContain('sev_e1');
    expect(vistos).not.toContain('sev_e2');
    expect(vistos).not.toContain('sev_e3');
    expect(rows(DOC, 'student_events').find((r) => r.id === 'sev_e1')).toMatchObject({ restricted: true });
  });

  it('registro rápido (enfermería): solo su área y sin planes ni notas', () => {
    expect(rows(ENF, 'student_events').map((r) => r.id)).toEqual(['sev_enf']);
    expect(code(post(ENF, 'sync', { tables: ['grades'] }))).toBe('FORBIDDEN');
    expect(code(post(ENF, 'sync', { tables: ['plans'] }))).toBe('FORBIDDEN');
  });
});

describe('API_LIBRO · escritura', () => {
  it('crea en su curso y área; fuera de curso, de área o de catálogo se rechaza', () => {
    expect(code(post(DOC, 'mutate', { ops: [create('sev_a', {})] }))).toBe('OK');
    expect(code(post(DOC, 'mutate', { ops: [create('sev_b', { course_id: 'crs_2a' })] }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: [create('sev_c', { area: 'convivencia', kind: 'entrevista' })] }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: [create('sev_d', { kind: 'protocolo' })] }))).toBe('FORBIDDEN');
    expect(code(post(ENF, 'mutate', { ops: [create('sev_e', {})] }))).toBe('FORBIDDEN');
    expect(code(post(ENF, 'mutate', { ops: [create('sev_f', { area: 'enfermeria', kind: 'atencion' })] }))).toBe('OK');
  });

  it('el servidor sella el autor y fuerza la confidencialidad', () => {
    post(CONV, 'mutate', { ops: [create('sev_p', { area: 'convivencia', kind: 'protocolo', confidentiality: 'normal', author_id: 'usr_doc' })] });
    post(DOC, 'mutate', { ops: [create('sev_q', { flags: { confidencial: true } })] });
    const all = libro().sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events!.upserts;
    expect(all.find((r) => r.id === 'sev_p')).toMatchObject({ author_id: 'usr_conv', confidentiality: 'restricted' });
    expect(all.find((r) => r.id === 'sev_q')).toMatchObject({ author_id: 'usr_doc', confidentiality: 'restricted' });
  });

  it('solo el autor edita (o libro.edit_fichas); no se puede tomar la autoría', () => {
    post(DOC, 'mutate', { ops: [create('sev_a', {})] });
    const r = rows(DOC, 'student_events')[0]!;
    const edit = (user: SessionInput, extra: Record<string, unknown> = {}) =>
      post(user, 'mutate', { ops: [{ table: 'student_events', op: 'upsert', id: 'sev_a', expectedRev: r.rev, data: { ...ev('sev_a', { summary: 'editado' }), ...extra } }] });
    expect(code(edit(DOC_B))).toBe('FORBIDDEN');
    expect(code(edit(UTP))).toBe('OK');
    const r2 = rows(DOC, 'student_events')[0]!;
    expect(r2).toMatchObject({ author_id: 'usr_doc', summary: 'editado' });
  });

  it('notas solo por importación; el PIN no se escribe por mutate', () => {
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'grades', op: 'upsert', id: 'grd_stu_1_S1', expectedRev: 0, data: { course_id: 'crs_1a', student_id: 'stu_1', period: 'S1' } }] }))).toBe('FORBIDDEN');
    const reunion = { table: 'course_events', op: 'upsert', id: 'cev_1', expectedRev: 0, data: { course_id: 'crs_1a', area: 'docente', kind: 'acta_curso', title: 'Acta', pin_hash: 'falso', attendees: [{ user_id: 'usr_x' }] } };
    expect(code(post(DOC, 'mutate', { ops: [reunion] }))).toBe('OK');
    const saved = libro().sync({ sinceRev: 0, tables: ['course_events'] }).changes.course_events!.upserts[0]!;
    expect(saved).not.toHaveProperty('pin_hash');
    expect(saved).not.toHaveProperty('attendees');
  });

  it('acuerdos y planes de estudiante exigen course_id dentro del alcance', () => {
    const agr = (course?: string) => ({ table: 'agreements', op: 'upsert', id: 'agr_1', expectedRev: 0, data: { scope_type: 'student', scope_id: 'stu_1', status: 'pendiente', ...(course ? { course_id: course } : {}) } });
    expect(code(post(DOC, 'mutate', { ops: [agr()] }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: [agr('crs_2a')] }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: [agr('crs_1a')] }))).toBe('OK');
  });
});

describe('PIN de asistencia', () => {
  beforeEach(() => seed('course_events', [{ id: 'cev_r', course_id: 'crs_1a', area: 'utp', kind: 'reunion_lineal', author_id: 'usr_doc', title: 'Reunión' }]));

  it('genera un PIN de 6 dígitos que nunca se entrega en sync', () => {
    expect(code(post(DOC_2, 'course.setPin', { eventId: 'cev_r' }))).toBe('FORBIDDEN');
    const { pin } = data<{ pin: string }>(post(DOC, 'course.setPin', { eventId: 'cev_r', minutes: 30 }));
    expect(pin).toMatch(/^\d{6}$/);
    expect(rows(DOC, 'course_events')[0]).not.toHaveProperty('pin_hash');
  });

  it('marca asistencia con el PIN correcto, una sola vez, y limita intentos', () => {
    const { pin } = data<{ pin: string }>(post(DOC, 'course.setPin', { eventId: 'cev_r' }));
    const wrong = pin === '000000' ? '111111' : '000000';
    expect(code(post(DOC_2, 'course.checkInPin', { eventId: 'cev_r', pin: wrong }))).toBe('FORBIDDEN');
    expect(data(post(DOC_2, 'course.checkInPin', { eventId: 'cev_r', pin }))).toEqual({ alreadyCheckedIn: false });
    expect(data(post(DOC_2, 'course.checkInPin', { eventId: 'cev_r', pin }))).toEqual({ alreadyCheckedIn: true });
    const attendees = libro().sync({ sinceRev: 0, tables: ['course_events'] }).changes.course_events!.upserts[0]!.attendees as { user_id: string }[];
    expect(attendees.map((a) => a.user_id)).toEqual(['usr_doc2']);
    for (let i = 0; i < 4; i++) post(PIE, 'course.checkInPin', { eventId: 'cev_r', pin: wrong });
    expect(code(post(PIE, 'course.checkInPin', { eventId: 'cev_r', pin: wrong }))).toBe('FORBIDDEN');
    expect(code(post(PIE, 'course.checkInPin', { eventId: 'cev_r', pin }))).toBe('RATE_LIMIT');
  });

  it('el PIN vence', () => {
    const { pin } = data<{ pin: string }>(post(DOC, 'course.setPin', { eventId: 'cev_r', minutes: 5 }));
    env.clock.t += 6 * 60_000;
    expect(code(post(DOC_2, 'course.checkInPin', { eventId: 'cev_r', pin }))).toBe('FORBIDDEN');
  });
});

describe('archive.read', () => {
  it('lee un año cerrado con el alcance que tenía ese año y con redacción', () => {
    const DOC: SessionInput = { ...session('usr_doc', 'docente', ['crs_3a']), coursesByYear: { 2025: ['crs_1a'] } };
    const DOC_2: SessionInput = { ...session('usr_doc2', 'docente', ['crs_1a']), coursesByYear: { 2025: ['crs_2a'] } };
    bootstrapService(env, 'API_LIBRO', 2025);
    seed('student_events', [ev('sev_old', {}), ev('sev_old_p', { area: 'convivencia', kind: 'protocolo', author_id: 'usr_conv', confidentiality: 'restricted' })], 2025);
    expect(code(post(DOC, 'archive.read', { year: TEST_YEAR, tables: ['student_events'], scope: { studentId: 'stu_1' } }))).toBe('VALIDATION_ERROR');
    const res = data<{ tables: { student_events: HeadlessRecord[] } }>(post(DOC, 'archive.read', { year: 2025, tables: ['student_events'], scope: { studentId: 'stu_1' } }));
    expect(res.tables.student_events.map((r) => r.id)).toEqual(['sev_old', 'sev_old_p']);
    expect(res.tables.student_events[1]).toMatchObject({ restricted: true });
    expect(data<{ tables: { student_events: HeadlessRecord[] } }>(post(DOC_2, 'archive.read', { year: 2025, tables: ['student_events'], scope: { studentId: 'stu_1' } })).tables.student_events).toEqual([]);
    // Sin registro de los cursos de ese año no se abre nada: el `crs_1a` de ahora es otro grupo de estudiantes.
    const NUEVO = session('usr_nuevo', 'docente', ['crs_1a']);
    expect(data<{ tables: { student_events: HeadlessRecord[] } }>(post(NUEVO, 'archive.read', { year: 2025, tables: ['student_events'], scope: { courseId: 'crs_1a' } })).tables.student_events).toEqual([]);
    // `sync` con el año indicado aplica el mismo alcance.
    const synced = (u: SessionInput) => data<{ changes: Record<string, { upserts: HeadlessRecord[] }> }>(post(u, 'sync', { year: 2025, tables: ['student_events'] })).changes.student_events!.upserts.map((r) => r.id);
    expect(synced(NUEVO)).toEqual([]);
    expect(synced(DOC)).toEqual(['sev_old', 'sev_old_p']);
    expect(synced(UTP)).toEqual(['sev_old', 'sev_old_p']);
  });
});

// Datos de ejemplo armados por partes: el repositorio no debe contener RUTs ni correos literales.
const RUT_EJEMPLO = `RUN ${['12', '345', '678'].join('.')}-5`;
const CORREO_EJEMPLO = ['apoderado', 'correo.cl'].join('@');

describe('IA y correo', () => {
  it('detecta datos personales', () => {
    expect(piiFindings('El estudiante [ESTUDIANTE] faltó')).toEqual([]);
    expect(piiFindings(RUT_EJEMPLO)).toEqual(['RUT']);
    expect(piiFindings(`escribir a ${CORREO_EJEMPLO} o +56 9 1234 5678`)).toEqual(['correo', 'teléfono']);
  });

  it('ai.complete exige anonimización, rota claves ante 429 y no guarda el texto', () => {
    env.props.set('GROQ_KEYS', 'clave-a, clave-b');
    expect(code(post(DOC, 'ai.complete', { prompt: 'Resume la reunión' }))).toBe('VALIDATION_ERROR');
    expect(code(post(DOC, 'ai.complete', { prompt: RUT_EJEMPLO, anonymized: true }))).toBe('VALIDATION_ERROR');
    http.statuses = [429, 200];
    expect(data(post(DOC, 'ai.complete', { prompt: 'Resume: [ESTUDIANTE] mejoró', anonymized: true, purpose: 'sintesis' }))).toEqual({ text: 'Respuesta de prueba' });
    expect(http.calls.map((c) => c.auth)).toEqual(['Bearer clave-a', 'Bearer clave-b']);
    const audit = env.sheets.dump(env.props.get(`DB_AUDIT_${TEST_YEAR}_ID`)!, 'audit_log').slice(1);
    expect(audit.map((r) => r[5])).toEqual(['ai.complete']);
    expect(JSON.stringify(audit)).not.toContain('mejoró');
    http.statuses = [429, 429];
    expect(code(post(DOC, 'ai.complete', { prompt: 'Hola', anonymized: true }))).toBe('RATE_LIMIT');
  });

  it('mail.send solo a cuentas del dominio y con cuota', () => {
    expect(code(post(DOC, 'mail.send', { to: ['externo@example.org'], subject: 'Aviso', body: 'Hola' }))).toBe('VALIDATION_ERROR');
    expect(data(post(DOC, 'mail.send', { to: ['jefe@example.cl', 'JEFE@example.cl'], subject: 'Aviso\nBcc: x', body: 'Hola' }))).toEqual({ sent: 1 });
    expect(mail.sent[0]).toMatchObject({ to: ['jefe@example.cl'], subject: 'Aviso Bcc: x' });
    mail.quota = 0;
    expect(code(post(DOC, 'mail.send', { to: ['jefe@example.cl'], subject: 'Aviso', body: 'Hola' }))).toBe('RATE_LIMIT');
    mail.quota = 100;
    expect(code(post(ENF, 'mail.send', { to: ['jefe@example.cl'], subject: 'Aviso', body: 'Hola' }))).toBe('OK');
  });
});

describe('API_LIBRO · evidencias en Drive', () => {
  const CARPETA = 'carpeta_evidencias_01';
  const b64 = Buffer.alloc(32, 1).toString('base64');
  const up = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: 'certificado.pdf', mimeType: 'application/pdf', dataBase64: b64, scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', course_id: 'crs_1a', kind: 'certificado', title: 'Certificado', ...extra });
  beforeEach(() => env.props.set(EVIDENCE_FOLDER_PROP, CARPETA));

  it('sube con autor sellado; nada de base64 en la planilla', () => {
    const r = post(DOC, 'files.upload', up('ev_1', { uploaded_by: 'usr_otro' }));
    expect(code(r)).toBe('OK');
    const rec = data<{ record: HeadlessRecord }>(r).record;
    expect(rec).toMatchObject({ uploaded_by: 'usr_doc', file_name: 'certificado.pdf', course_id: 'crs_1a' });
    expect(env.drive.files.get(rec.drive_id as string)!.parents).toEqual([CARPETA]);
    expect(JSON.stringify(rec)).not.toContain(b64);
  });

  it('fuera del curso o sin permiso: FORBIDDEN antes de subir', () => {
    expect(code(post(DOC_2, 'files.upload', up('ev_2')))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'files.upload', up('ev_3', { confidentiality: 'secreta' })))).toBe('VALIDATION_ERROR');
    expect(env.drive.calls.createFile).toBe(0);
  });

  it('files.get: reservado solo para quien ve el registro completo', () => {
    expect(code(post(DOC, 'files.upload', up('ev_r', { confidentiality: 'restricted' })))).toBe('OK');
    expect(code(post(DOC, 'files.get', { id: 'ev_r' }))).toBe('OK');
    expect(code(post(DOC_B, 'files.get', { id: 'ev_r' }))).toBe('FORBIDDEN');
    expect(code(post(CONV, 'files.get', { id: 'ev_r' }))).toBe('OK');
    expect(code(post(DOC_2, 'files.get', { id: 'ev_r' }))).toBe('FORBIDDEN');
  });

  it('files.get: documento de área visible como reservado, pero solo la misma área lo descarga', () => {
    const archivo = env.drive.seed({ parents: [CARPETA] });
    seed('evidences', [{ id: 'ev_pie', scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', course_id: 'crs_1a', area: 'pie', kind: 'informe', title: 'Informe PIE', confidentiality: 'area', uploaded_by: 'usr_otro_pie', drive_id: archivo.id }]);
    expect(rows(DOC, 'evidences').find((r) => r.id === 'ev_pie')).toMatchObject({ restricted: true, confidentiality: 'area' });
    expect(rows(DOC, 'evidences').find((r) => r.id === 'ev_pie')).not.toHaveProperty('drive_id');
    expect(code(post(DOC, 'files.get', { id: 'ev_pie' }))).toBe('FORBIDDEN');
    expect(code(post(ADMIN, 'files.get', { id: 'ev_pie' }))).toBe('FORBIDDEN');
    expect(code(post(PIE, 'files.get', { id: 'ev_pie' }))).toBe('OK');
  });

  it('mutate no puede redirigir drive_id a otro archivo', () => {
    expect(code(post(DOC, 'files.upload', up('ev_a')))).toBe('OK');
    const ajeno = env.drive.seed({ parents: [CARPETA] });
    const op = { table: 'evidences', op: 'upsert', id: 'ev_b', expectedRev: 0, data: { scope_type: 'student', student_id: 'stu_1', course_id: 'crs_1a', kind: 'otro', drive_id: ajeno.id } };
    expect(code(post(DOC, 'mutate', { ops: [op] }))).toBe('OK');
    expect(code(post(DOC, 'files.get', { id: 'ev_b' }))).toBe('FORBIDDEN');
  });
});

describe('API_LIBRO · asistencia diaria', () => {
  const att = (id: string, data: Record<string, unknown>, expectedRev = 0) => ({ table: 'attendance', op: 'upsert', id, expectedRev, data: { course_id: 'crs_1a', student_id: 'stu_1', month: '2026-03', ...data } });

  it('el servidor calcula los totales y normaliza el mes', () => {
    const r = post(UTP, 'mutate', { ops: [att('att_stu_1_202603', { month: '202603', days: { '02': { st: 'P' }, '03': { st: 'A' }, '04': { st: 'T' }, '05': { st: 'J', note: 'Certificado médico' } }, totals: { ausentes: 99 }, totals_base: { ausentes: 50 } })] });
    expect(code(r)).toBe('OK');
    const [rec] = rows(UTP, 'attendance');
    expect(rec).toMatchObject({ month: '2026-03', totals: { ausentes: 2, atrasos: 1, justificados: 1, presentes: 2, registrados: 4 } });
    expect(rec!.totals_base).toBeUndefined();
    expect((rec!.days as Record<string, unknown>)['05']).toEqual({ st: 'J', note: 'Certificado médico' });
  });

  it('conserva los totales migrados sin detalle diario al marcar el primer día', () => {
    seed('attendance', [{ id: 'att_migrado_202603', course_id: 'crs_1a', student_id: 'stu_1', month: '2026-03', days: {}, totals: { ausentes: 7 }, source: 'migracion_prototipo' }]);
    const cur = rows(UTP, 'attendance')[0]!;
    expect(code(post(UTP, 'mutate', { ops: [att('att_migrado_202603', { ...cur, days: { '20': { st: 'A' } } }, cur.rev)] }))).toBe('OK');
    let rec = rows(UTP, 'attendance')[0]!;
    expect(rec.totals_base).toMatchObject({ ausentes: 7 });
    expect(rec.totals).toMatchObject({ ausentes: 8, registrados: 1 });
    // Una segunda edición sigue sumando sobre la misma base (no la duplica).
    expect(code(post(UTP, 'mutate', { ops: [att('att_migrado_202603', { ...rec, days: { '20': { st: 'P' }, '21': { st: 'A' } } }, rec.rev)] }))).toBe('OK');
    rec = rows(UTP, 'attendance')[0]!;
    expect(rec.totals).toMatchObject({ ausentes: 8, presentes: 1, registrados: 2 });
  });

  it('rechaza días, estados o meses inválidos y cambios de estudiante', () => {
    expect(code(post(UTP, 'mutate', { ops: [att('att_stu_1_202602', { month: '2026-02', days: { '30': { st: 'A' } } })] }))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', { ops: [att('att_stu_1_202603', { days: { '03': { st: 'X' } } })] }))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', { ops: [att('att_stu_1_202613', { month: '2026-13' })] }))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', { ops: [att('att_stu_1_202603', { days: { '03': { st: 'A', note: 'x'.repeat(201) } } })] }))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', { ops: [att('att_stu_1_202603', { days: { '03': { st: 'A' } } })] }))).toBe('OK');
    const cur = rows(UTP, 'attendance')[0]!;
    expect(code(post(UTP, 'mutate', { ops: [att('att_stu_1_202603', { ...cur, student_id: 'stu_2' }, cur.rev)] }))).toBe('VALIDATION_ERROR');
  });

  it('solo quien tiene libro.attendance_edit marca asistencia, y dentro de sus cursos', () => {
    expect(code(post(DOC, 'mutate', { ops: [att('att_stu_1_202603', { days: { '03': { st: 'A' } } })] }))).toBe('FORBIDDEN');
    expect(code(post(ENF, 'mutate', { ops: [att('att_stu_1_202603', { days: { '03': { st: 'A' } } })] }))).toBe('FORBIDDEN');
    const DOC_ASIST = session('usr_doc', 'docente', ['crs_1a'], ['libro.attendance_edit']);
    expect(code(post(DOC_ASIST, 'mutate', { ops: [att('att_stu_1_202603', { days: { '03': { st: 'A' } } })] }))).toBe('OK');
    expect(code(post(DOC_ASIST, 'mutate', { ops: [att('att_stu_3_202603', { course_id: 'crs_2a', student_id: 'stu_3', days: { '03': { st: 'A' } } })] }))).toBe('FORBIDDEN');
  });

  it('equipo directivo y paradocentes marcan asistencia; el docente solo la consulta', () => {
    const PARA = session('usr_para', 'paradocente', []);
    expect(PARA.courses).toEqual(['*']);
    expect(code(post(CONV, 'mutate', { ops: [att('att_stu_1_202603', { days: { '03': { st: 'A' } } })] }))).toBe('OK');
    expect(code(post(PARA, 'mutate', { ops: [att('att_stu_3_202603', { course_id: 'crs_2a', student_id: 'stu_3', days: { '03': { st: 'T' } } })] }))).toBe('OK');
    expect(code(post(PARA, 'sync', { sinceRev: 0, tables: ['attendance'] }))).toBe('OK');
    expect(rows(DOC, 'attendance').map((r) => r.student_id)).toEqual(['stu_1']);
    // El paradocente no ve fichas, registros, acuerdos ni planes, ni puede registrar eventos.
    for (const t of ['student_events', 'agreements', 'plans', 'grades', 'evidences']) expect(code(post(PARA, 'sync', { sinceRev: 0, tables: [t] }))).toBe('FORBIDDEN');
    const ev = { table: 'student_events', op: 'upsert', id: 'sev_para', expectedRev: 0, data: { student_id: 'stu_1', course_id: 'crs_1a', date: '2026-03-03', area: 'inspectoria', kind: 'anotacion', summary: 'x', details: { polaridad: 'negativa' } } };
    expect(code(post(PARA, 'mutate', { ops: [ev] }))).toBe('FORBIDDEN');
  });
});

describe('API_LIBRO · calendario de evaluaciones', () => {
  const evl = (id: string, extra: Record<string, unknown> = {}, expectedRev = 0) => ({ table: 'evaluations', op: 'upsert', id, expectedRev, data: { date: '2026-05-12', course_id: 'crs_1a', asignatura: 'matematica', tipo: 'prueba', titulo: 'Prueba de fracciones', ...extra } });

  it('el docente registra en sus cursos; el servidor sella el autor y normaliza', () => {
    expect(code(post(DOC, 'mutate', { ops: [evl('evl_1', { author_id: 'usr_otro', titulo: '  Prueba de fracciones ', oas: ['oa_1b_matematica_5', 'oa_1b_matematica_5'], extra: 'x' })] }))).toBe('OK');
    const [r] = rows(DOC_B, 'evaluations');
    expect(r).toMatchObject({ author_id: 'usr_doc', titulo: 'Prueba de fracciones', oas: ['oa_1b_matematica_5'], tipo: 'prueba', notas: '', plan_id: '' });
    expect(r).not.toHaveProperty('extra');
    // Fuera de su curso: ni lo ve ni lo registra.
    expect(rows(DOC_2, 'evaluations')).toHaveLength(0);
    expect(code(post(DOC_2, 'mutate', { ops: [evl('evl_2', { course_id: 'crs_1a' })] }))).toBe('FORBIDDEN');
  });

  it('cada autor edita las suyas; UTP y admin, todas', () => {
    post(DOC, 'mutate', { ops: [evl('evl_1')] });
    const [r] = rows(DOC, 'evaluations');
    expect(code(post(DOC_B, 'mutate', { ops: [evl('evl_1', { titulo: 'Cambio ajeno' }, r!.rev)] }))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'mutate', { ops: [evl('evl_1', { date: '2026-05-13' }, r!.rev)] }))).toBe('OK');
    const [r2] = rows(DOC, 'evaluations');
    expect(r2).toMatchObject({ date: '2026-05-13', author_id: 'usr_doc' });
    expect(code(post(DOC, 'mutate', { ops: [{ table: 'evaluations', op: 'delete', id: 'evl_1', expectedRev: r2!.rev }] }))).toBe('OK');
    expect(rows(ADMIN, 'evaluations')).toHaveLength(0);
  });

  it('rechaza fecha, curso, asignatura, tipo, título u OA inválidos; enfermería no accede', () => {
    expect(code(post(UTP, 'mutate', { ops: [evl('evl_x', { course_id: '1a' })] }))).toBe('VALIDATION_ERROR');
    for (const bad of [{ date: '2026-02-30' }, { asignatura: 'Matemática' }, { tipo: 'examen' }, { titulo: '' }, { oas: ['con espacio'] }, { plan_id: 'x' }]) {
      expect(code(post(DOC, 'mutate', { ops: [evl('evl_x', bad)] }))).toBe('VALIDATION_ERROR');
    }
    expect(code(post(ENF, 'sync', { tables: ['evaluations'] }))).toBe('FORBIDDEN');
  });
});

describe('ficha de curso por secciones y resultados', () => {
  const up = (table: string, id: string, expectedRev: number, d: Record<string, unknown>) => ({ ops: [{ table, op: 'upsert', id, expectedRev, data: d }] });
  const cse = { course_id: 'crs_1a', ficha: 'traspaso_2026', seccion: 'convivencia', responsible_id: 'usr_doc', status: 'pendiente', texto: '' };

  it('UTP crea y asigna; el responsable solo escribe la suya y no la reasigna', () => {
    expect(code(post(DOC, 'mutate', up('course_sections', 'cse_1', 0, cse)))).toBe('FORBIDDEN');
    const rev = (post(UTP, 'mutate', up('course_sections', 'cse_1', 0, cse)) as ApiSuccess).rev!;
    expect(code(post(DOC_B, 'mutate', up('course_sections', 'cse_1', rev, { ...cse, texto: 'x' })))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', up('course_sections', 'cse_1', rev, { ...cse, responsible_id: 'usr_docb' })))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: [{ table: 'course_sections', op: 'delete', id: 'cse_1', expectedRev: rev }] }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', up('course_sections', 'cse_1', rev, { ...cse, texto: 'Avance', status: 'lista' })))).toBe('OK');
    expect(rows(DOC_B, 'course_sections')).toHaveLength(1);
    expect(rows(DOC_2, 'course_sections')).toHaveLength(0);
    expect(code(post(ENF, 'sync', { tables: ['course_sections'] }))).toBe('FORBIDDEN');
  });

  it('los resultados respetan el curso y la autoría', () => {
    const res = { course_id: 'crs_1a', kind: 'dia', asignatura: 'mat', periodo: 'inicial', author_id: 'usr_otro' };
    expect(code(post(DOC_2, 'mutate', up('results', 'res_1', 0, res)))).toBe('FORBIDDEN');
    const rev = (post(DOC, 'mutate', up('results', 'res_1', 0, res)) as ApiSuccess).rev!;
    expect(rows(DOC, 'results')[0]!.author_id).toBe('usr_doc');
    expect(code(post(DOC_B, 'mutate', up('results', 'res_1', rev, res)))).toBe('FORBIDDEN');
    expect(rows(DOC_2, 'results')).toHaveLength(0);
    expect(code(post(ENF, 'sync', { tables: ['results'] }))).toBe('FORBIDDEN');
  });
});

describe('planes de apoyo', () => {
  const plan = (extra: Record<string, unknown> = {}) => ({ scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', course_id: 'crs_1a', area: 'pie', type: 'pai', status: 'borrador', objective: 'Leer con apoyo', strategies: ['Lectura guiada'], actions: [], evaluation: [], ...extra });
  const op = (data: Record<string, unknown>, id = 'pln_1', expectedRev = 0) => ({ ops: [{ table: 'plans', op: 'upsert', id, expectedRev, data }] });
  const cur = (id = 'pln_1') => libro().sync({ sinceRev: 0, tables: ['plans'] }).changes.plans!.upserts.find((r) => r.id === id)!;
  const strip = ({ id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...r }: HeadlessRecord) => r;

  it('cada área escribe los suyos: PIE los PAI/PACI, UTP los de Decreto 67', () => {
    expect(code(post(DOC, 'mutate', op(plan())))).toBe('FORBIDDEN');
    expect(code(post(PIE, 'mutate', op(plan())))).toBe('OK');
    expect(cur()).toMatchObject({ author_id: 'usr_pie', area: 'pie' });
    expect(code(post(PIE, 'mutate', op(plan({ type: 'dec67' }), 'pln_2')))).toBe('VALIDATION_ERROR');
    expect(code(post(DOC, 'mutate', op(plan({ type: 'dec67', area: 'utp' }), 'pln_2')))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'mutate', op(plan({ type: 'dec67', area: 'utp' }), 'pln_2')))).toBe('OK');
    expect(code(post(PIE, 'mutate', op(plan({ status: 'otro' }), 'pln_3')))).toBe('VALIDATION_ERROR');
  });

  it('otra área no puede apropiarse ni eliminar un plan ajeno cambiando su área', () => {
    post(PIE, 'mutate', op(plan()));
    const { rev } = cur();
    expect(code(post(DOC, 'mutate', op(plan({ area: 'docente', type: 'apoyo' }), 'pln_1', rev)))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: [{ table: 'plans', op: 'delete', id: 'pln_1', expectedRev: rev }] }))).toBe('FORBIDDEN');
    expect(code(post(PIE, 'mutate', { ops: [{ table: 'plans', op: 'delete', id: 'pln_1', expectedRev: rev }] }))).toBe('OK');
  });

  it('PAI y PACI: los lee quien ve el curso, sin poder editarlos; PIE puede reservarlos', () => {
    post(PIE, 'mutate', op(plan({ confidentiality: 'area' })));
    seed('plans', [{ ...plan({ type: 'PAI (Plan de Apoyo Individual)' }), id: 'pln_antiguo' }]);
    for (const u of [DOC, UTP]) for (const p of rows(u, 'plans')) expect(p).toMatchObject({ objective: 'Leer con apoyo', confidentiality: 'area' });
    expect(rows(DOC_2, 'plans')).toHaveLength(0);
    expect(code(post(DOC, 'mutate', op(plan({ objective: 'Otro' }), 'pln_1', cur().rev)))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', { ops: [{ table: 'plans', op: 'delete', id: 'pln_1', expectedRev: cur().rev }] }))).toBe('FORBIDDEN');
    expect(code(post(PIE, 'mutate', op(plan({ confidentiality: 'restricted' }), 'pln_1', cur().rev)))).toBe('OK');
    expect(rows(DOC, 'plans').find((r) => r.id === 'pln_1')).toMatchObject({ restricted: true });
  });

  it('confidencialidad: otro plan reservado al área llega redactado al resto, salvo a quien se le comparte', () => {
    post(PIE, 'mutate', op(plan({ type: 'apoyo', confidentiality: 'area', shared_with: ['usr_docb'] })));
    const forDoc = rows(DOC, 'plans')[0]!;
    expect(forDoc).toMatchObject({ restricted: true, area: 'pie', scope_id: 'stu_1' });
    for (const f of ['objective', 'strategies', 'type', 'shared_with']) expect(forDoc).not.toHaveProperty(f);
    expect(rows(DOC_B, 'plans')[0]).toHaveProperty('objective');
    expect(rows(UTP, 'plans')[0]).toMatchObject({ restricted: true });
    expect(code(post(UTP, 'mutate', op(plan({ type: 'apoyo' }), 'pln_1', cur().rev)))).toBe('FORBIDDEN');
  });

  it('quien tiene una acción asignada solo actualiza su avance y su valoración', () => {
    const actions = [
      { texto: 'Apoyo en aula', responsable_id: 'usr_doc', plazo: '2026-06-30', estado: 'pendiente' },
      { texto: 'Taller de lectura', responsable_id: 'usr_pie', plazo: '2026-06-30', estado: 'pendiente' },
    ];
    post(PIE, 'mutate', op(plan({ actions, shared_with: ['usr_doc'], evaluation: [{ criterio: 'Avance', valores: { usr_pie: 4 } }] })));
    const base = strip(cur());
    const con = (a: Record<string, unknown>, b: Record<string, unknown> = {}, ev: unknown = base.evaluation) => op({ ...base, actions: [{ ...actions[0], ...a }, { ...actions[1], ...b }], evaluation: ev }, 'pln_1', cur().rev);
    expect(code(post(DOC, 'mutate', con({ texto: 'Otra cosa' })))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', con({}, { estado: 'cumplida' })))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', con({}, {}, [{ criterio: 'Avance', valores: { usr_pie: 1, usr_doc: 5 } }])))).toBe('FORBIDDEN');
    expect(code(post(DOC_B, 'mutate', con({ estado: 'cumplida' })))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'mutate', con({ estado: 'cumplida', bitacora: [{ fecha: '2026-05-02', texto: 'Se aplicó' }] }, {}, [{ criterio: 'Avance', valores: { usr_pie: 4, usr_doc: 5 } }])))).toBe('OK');
    expect((cur().actions as { estado: string }[])[0]!.estado).toBe('cumplida');
    // Cargado sin nivel: el cliente lo recibe como `area` y lo devuelve así, sin que cuente como un cambio ajeno.
    seed('plans', [{ id: 'pln_viejo', ...plan({ actions, shared_with: ['usr_doc'] }) }]);
    const viejo = rows(DOC, 'plans').find((r) => r.id === 'pln_viejo')!;
    expect(viejo.confidentiality).toBe('area');
    expect(code(post(DOC, 'mutate', op({ ...strip(viejo), actions: [{ ...actions[0], estado: 'cumplida' }, actions[1]] }, 'pln_viejo', viejo.rev)))).toBe('OK');
  });

  it('solo UTP o admin aprueba; un cambio de fondo anula la aprobación y el seguimiento no', () => {
    const aprobado = { estado: 'aprobado', nombre: 'Ulises Prueba', fecha: '2026-04-01' };
    post(PIE, 'mutate', op(plan({ approval: aprobado, shared_with: ['usr_utp'] })));
    expect(cur()).not.toHaveProperty('approval');
    expect(code(post(UTP, 'mutate', op({ ...strip(cur()), approval: aprobado }, 'pln_1', cur().rev)))).toBe('OK');
    expect(cur().approval).toMatchObject({ estado: 'aprobado', by: 'usr_utp' });
    expect(code(post(PIE, 'mutate', op({ ...strip(cur()), socializado_el: '2026-04-05', status: 'vigente' }, 'pln_1', cur().rev)))).toBe('OK');
    expect(cur()).toHaveProperty('approval');
    post(PIE, 'mutate', op({ ...strip(cur()), objective: 'Otro objetivo' }, 'pln_1', cur().rev));
    expect(cur()).not.toHaveProperty('approval');
  });
});

describe('planes y acuerdos: no filtran lo reservado', () => {
  const plan = (id: string, area: string, extra: Record<string, unknown> = {}) => ({ id, scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', area, status: 'activo', type: 'apoyo', objective: 'Diagnóstico ficticio', ...extra });
  const agr = (id: string, extra: Record<string, unknown> = {}) => ({ id, scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', status: 'pendiente', text: 'Texto del acuerdo', ...extra });
  const ev = (id: string, confidentiality: string, area: string, extra: Record<string, unknown> = {}) => ({ id, student_id: 'stu_1', course_id: 'crs_1a', date: '2026-05-04', area, kind: 'entrevista', confidentiality, status: 'vigente', author_id: 'usr_x', ...extra });

  it('un plan PIE o de convivencia ya cargado sin nivel se entrega reservado fuera de su área', () => {
    seed('plans', [plan('pln_pie', 'pie'), plan('pln_conv', 'convivencia'), plan('pln_utp', 'utp')]);
    const doc = Object.fromEntries(rows(DOC, 'plans').map((r) => [r.id, r]));
    expect(doc.pln_pie).toMatchObject({ restricted: true, confidentiality: 'area', area: 'pie', scope_id: 'stu_1' });
    expect(JSON.stringify([doc.pln_pie, doc.pln_conv])).not.toContain('Diagnóstico');
    expect(doc.pln_pie).not.toHaveProperty('type');
    expect(doc.pln_utp).toMatchObject({ objective: 'Diagnóstico ficticio' });
    expect(rows(PIE, 'plans').find((r) => r.id === 'pln_pie')).toMatchObject({ objective: 'Diagnóstico ficticio' });
    expect(rows(CONV, 'plans').every((r) => !r.restricted)).toBe(true); // libro.protocolos
    expect(rows(UTP, 'plans').find((r) => r.id === 'pln_pie')).toMatchObject({ restricted: true });
  });

  it('nadie edita un plan que no puede leer ni rebaja su nivel', () => {
    seed('plans', [plan('pln_pie', 'pie')]);
    const rev = rows(PIE, 'plans')[0]!.rev;
    const edit = (user: SessionInput) => post(user, 'mutate', { ops: [{ table: 'plans', op: 'upsert', id: 'pln_pie', expectedRev: rev, data: { ...plan('pln_pie', 'pie'), confidentiality: 'normal' } }] });
    expect(code(edit(UTP))).toBe('FORBIDDEN');
    expect(code(edit(PIE))).toBe('OK');
    expect(libro().sync({ sinceRev: 0, tables: ['plans'] }).changes.plans!.upserts[0]!.confidentiality).toBe('area');
  });

  it('un acuerdo hereda la reserva de su registro, salvo para su responsable', () => {
    seed('student_events', [ev('sev_n', 'normal', 'docente'), ev('sev_a', 'area', 'pie'), ev('sev_r', 'restricted', 'convivencia', { shared_with: ['usr_docb'] })]);
    seed('agreements', [agr('agr_n', { event_id: 'sev_n' }), agr('agr_a', { event_id: 'sev_a' }), agr('agr_r', { event_id: 'sev_r' }), agr('agr_mio', { event_id: 'sev_r', responsible_id: 'usr_doc' }), agr('agr_huerfano', { event_id: 'sev_borrado' }), agr('agr_libre')]);
    const ids = (u: SessionInput) => rows(u, 'agreements').map((r) => r.id).sort();
    expect(ids(DOC)).toEqual(['agr_libre', 'agr_mio', 'agr_n']);
    expect(ids(DOC_B)).toEqual(['agr_libre', 'agr_mio', 'agr_n', 'agr_r']); // el registro está compartido con esta persona
    expect(ids(PIE)).toEqual(['agr_a', 'agr_libre', 'agr_n']);
    expect(ids(ADMIN)).toEqual(['agr_libre', 'agr_n']);
    expect(ids(CONV)).toEqual(['agr_a', 'agr_libre', 'agr_mio', 'agr_n', 'agr_r']);
    const cur = libro().sync({ sinceRev: 0, tables: ['agreements'] }).changes.agreements!.upserts;
    const cumplir = (u: SessionInput, id: string) => {
      const r = cur.find((x) => x.id === id)!;
      return code(post(u, 'mutate', { ops: [{ table: 'agreements', op: 'upsert', id, expectedRev: r.rev, data: { ...agr(id), event_id: r.event_id, status: 'cumplido' } }] }));
    };
    expect(cumplir(DOC, 'agr_r')).toBe('FORBIDDEN');
    expect(cumplir(DOC, 'agr_mio')).toBe('OK');
  });

  it('al reservar un registro, sus acuerdos se retiran en la siguiente sincronización de quien ya los tenía', () => {
    const base = ev('sev_n', 'normal', 'convivencia', { author_id: 'usr_conv' });
    seed('student_events', [base]);
    seed('agreements', [agr('agr_n', { event_id: 'sev_n' }), agr('agr_otro')]);
    const first = data<{ rev: number; changes: Record<string, { upserts: HeadlessRecord[] }> }>(post(DOC, 'sync', { tables: ['agreements'] }));
    expect(first.changes.agreements!.upserts).toHaveLength(2);
    const rev = libro().sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events!.upserts[0]!.rev;
    const res = post(CONV, 'mutate', { ops: [{ table: 'student_events', op: 'upsert', id: 'sev_n', expectedRev: rev, data: { ...base, confidentiality: 'restricted' } }] });
    expect(code(res)).toBe('OK');
    const next = data<{ changes: Record<string, { upserts: HeadlessRecord[]; deletes: string[] }> }>(post(DOC, 'sync', { sinceRev: first.rev, tables: ['agreements'] }));
    expect(next.changes.agreements).toEqual({ upserts: [], deletes: ['agr_n'] });
    // Un cambio que no afecta el acceso no toca los acuerdos.
    const before = libro().sync({ sinceRev: 0, tables: ['agreements'] }).changes.agreements!.upserts.map((r) => r.rev);
    const rev2 = libro().sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events!.upserts[0]!.rev;
    expect(code(post(CONV, 'mutate', { ops: [{ table: 'student_events', op: 'upsert', id: 'sev_n', expectedRev: rev2, data: { ...base, confidentiality: 'restricted', summary: 'otro' } }] }))).toBe('OK');
    expect(libro().sync({ sinceRev: 0, tables: ['agreements'] }).changes.agreements!.upserts.map((r) => r.rev)).toEqual(before);
  });

  it('un año cerrado aplica las mismas reglas aunque solo se pidan los acuerdos', () => {
    bootstrapService(env, 'API_LIBRO', TEST_YEAR - 1);
    seed('student_events', [ev('sev_r', 'restricted', 'convivencia'), ev('sev_n', 'normal', 'docente')], TEST_YEAR - 1);
    seed('agreements', [agr('agr_r', { event_id: 'sev_r' }), agr('agr_n', { event_id: 'sev_n' })], TEST_YEAR - 1);
    seed('plans', [plan('pln_pie', 'pie')], TEST_YEAR - 1);
    const docente = { ...DOC, coursesByYear: { [TEST_YEAR - 1]: ['crs_1a'] } };
    const res = data<{ tables: Record<string, HeadlessRecord[]> }>(post(docente, 'archive.read', { year: TEST_YEAR - 1, tables: ['agreements', 'plans'], scope: { studentId: 'stu_1' } }));
    expect(Object.keys(res.tables)).toEqual(['agreements', 'plans']);
    expect(res.tables.agreements!.map((r) => r.id)).toEqual(['agr_n']);
    expect(res.tables.plans![0]).toMatchObject({ restricted: true });
  });
});
