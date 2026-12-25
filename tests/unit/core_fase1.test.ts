import { beforeEach, describe, expect, it } from 'vitest';
import { coreAdminActions } from '../../backends/api-core/src/admin_core';
import { coverageCandidates, isoWeekday } from '../../backends/api-core/src/coverage';
import { coreGestionActions, coreGetActions } from '../../backends/api-core/src/gestion';
import { CORE_IMPORT_TABLES, coreAuthorize, coreRecordFilter } from '../../backends/api-core/src/policy';
import { adminActions } from '../../backends/shared/admin';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, SYSTEM_USER, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, FakeMail, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;
let mail: FakeMail;
const BACKUPS = 'carpeta_respaldos_001';

function session(sub: string, role: Role, extra: string[] = []): SessionInput {
  return { sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, extra, []), courses: courseScope(role, []), replacesUserId: null, sessionVer: 0 };
}
const ADMIN = session('usr_admin', 'admin');
const UTP = session('usr_utp', 'directivo_utp');
const DOC = session('usr_doc', 'docente');

function router() {
  const served = ['DB_CORE', 'DB_GESTION'];
  return createRouter({
    service: 'API_CORE',
    version: '0.3.0',
    schema: env.schema,
    servedBooks: served,
    deps: { ...env },
    authorize: coreAuthorize,
    recordFilter: coreRecordFilter,
    actions: {
      ...coreGestionActions(),
      ...coreAdminActions({ drive: () => env.drive, mail: () => mail }),
      ...adminActions(served, { importTables: CORE_IMPORT_TABLES, drive: () => env.drive }),
    },
    getActions: coreGetActions(),
    logger: { error: () => {}, warn: () => {} },
  });
}

function post(user: SessionInput, action: string, payload: Record<string, unknown> = {}) {
  const token = signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return router().handlePost(JSON.stringify({ action, token, payload }));
}
const data = <T = Record<string, unknown>>(r: unknown) => (r as ApiSuccess).data as T;
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';

function book(key: 'DB_CORE' | 'DB_GESTION', year = TEST_YEAR): HeadlessBook {
  const prop = key === 'DB_CORE' ? 'DB_CORE_ID' : `DB_GESTION_${year}_ID`;
  return new HeadlessBook(env.schema.books[key]!, env.props.get(prop)!, env, env.schema.engine);
}
function seed(key: 'DB_CORE' | 'DB_GESTION', table: string, records: Record<string, unknown>[]) {
  book(key).mutate(
    records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })),
    { userId: 'usr_semilla' },
  );
}
const all = (key: 'DB_CORE' | 'DB_GESTION', table: string): HeadlessRecord[] => book(key).sync({ sinceRev: 0, tables: [table] }).changes[table]!.upserts;

function auditActions(): string[] {
  return env.sheets.dump(env.props.get(`DB_AUDIT_${TEST_YEAR}_ID`)!, 'audit_log').slice(1).map((r) => String(r[5]));
}

beforeEach(() => {
  env = createSimEnv();
  mail = new FakeMail();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE');
});

describe('coberturas', () => {
  const u = (id: string, role: string, extra: Record<string, unknown> = {}) => ({ id, rev: 1, role, status: 'active', nombres: id, apellidos: '', ...extra }) as unknown as HeadlessRecord;
  const blk = (id: string, user: string, day: unknown, start: string, end: string) => ({ id, rev: 1, user_id: user, day, start, end, course_id: 'crs_1a', subject: 'Mat' }) as unknown as HeadlessRecord;

  it('día ISO sin depender de la zona horaria', () => {
    expect(isoWeekday('2026-03-02')).toBe(1);
    expect(isoWeekday('2026-03-08')).toBe(7);
  });

  it('propone libres, ordenados por prioridad de perfil y carga del día', () => {
    const res = coverageCandidates({
      date: '2026-03-02',
      absentUserId: 'usr_aus',
      users: [u('usr_aus', 'docente'), u('usr_doc', 'docente'), u('usr_pie', 'pie'), u('usr_ocupado', 'docente'), u('usr_baja', 'docente', { status: 'inactive' }), u('usr_dir', 'admin')],
      blocks: [blk('blk_1', 'usr_aus', 1, '08:00', '09:30'), blk('blk_2', 'usr_aus', 'lunes', '10:00', '11:30'), blk('blk_x', 'usr_ocupado', 1, '09:00', '10:30'), blk('blk_m', 'usr_doc', 2, '08:00', '09:30')],
      absences: [],
    });
    expect(res.map((b) => b.blockId)).toEqual(['blk_1', 'blk_2']);
    expect(res[0]!.candidates.map((c) => c.userId)).toEqual(['usr_pie', 'usr_doc']);
    expect(res[1]!.candidates.map((c) => c.userId)).toEqual(['usr_pie', 'usr_doc']);
  });

  it('excluye ausentes del día y a quien ya cubre ese horario; hereda horario del titular', () => {
    const res = coverageCandidates({
      date: '2026-03-02',
      absentUserId: 'usr_aus',
      users: [u('usr_aus', 'docente'), u('usr_a', 'docente'), u('usr_b', 'docente'), u('usr_c', 'docente'), u('usr_reemp', 'docente', { replaces_user_id: 'usr_tit' }), u('usr_tit', 'docente', { status: 'inactive' })],
      blocks: [blk('blk_1', 'usr_aus', 1, '08:00', '09:30'), blk('blk_t', 'usr_tit', 1, '08:30', '09:00')],
      absences: [
        { id: 'abs_1', rev: 1, user_id: 'usr_a', date_from: '2026-03-01', date_to: '2026-03-05' } as unknown as HeadlessRecord,
        { id: 'abs_2', rev: 1, user_id: 'usr_otro', date_from: '2026-03-02', block_coverages: [{ date: '2026-03-02', user_id: 'usr_b', start: '08:15', end: '09:00' }] } as unknown as HeadlessRecord,
      ],
    });
    expect(res[0]!.candidates.map((c) => c.userId)).toEqual(['usr_c']);
  });

  it('coverage.candidates exige core.gestion_edit y lee del año de la fecha', () => {
    seed('DB_CORE', 'users', [
      { id: 'usr_aus', email: 'a@example.cl', role: 'docente', status: 'active' },
      { id: 'usr_pie', email: 'p@example.cl', role: 'pie', status: 'active' },
    ]);
    seed('DB_GESTION', 'schedule_blocks', [{ id: 'blk_1', user_id: 'usr_aus', day: 1, start: '08:00', end: '09:00', course_id: 'crs_1a' }]);
    expect(code(post(DOC, 'coverage.candidates', { date: '2026-03-02', userId: 'usr_aus' }))).toBe('FORBIDDEN');
    const res = data<{ blocks: { candidates: { userId: string }[] }[] }>(post(UTP, 'coverage.candidates', { date: '2026-03-02', userId: 'usr_aus' }));
    expect(res.blocks[0]!.candidates.map((c) => c.userId)).toEqual(['usr_pie']);
    expect(code(post(UTP, 'coverage.candidates', { date: '02-03-2026', userId: 'usr_aus' }))).toBe('VALIDATION_ERROR');
  });
});

describe('leave.resolve', () => {
  beforeEach(() => {
    seed('DB_GESTION', 'leave_requests', [
      {
        id: 'req_1',
        user_id: 'usr_doc',
        status: 'pendiente',
        date_from: '2026-03-10',
        date_to: '2026-03-10',
        kind: 'administrativo',
        block_materials: [{ block_id: 'blk_1', instructions: 'Guía pág. 4' }],
      },
    ]);
  });

  it('aprobar crea la ausencia con el material del bloque en el mismo lote', () => {
    const req = all('DB_GESTION', 'leave_requests')[0]!;
    const res = post(UTP, 'leave.resolve', {
      id: 'req_1',
      expectedRev: req.rev,
      decision: 'aprobada',
      blockCoverages: [{ date: '2026-03-10', block_id: 'blk_1', start: '08:00', end: '09:00', user_id: 'usr_pie' }],
    }) as ApiSuccess;
    expect(res.ok).toBe(true);
    const [updated] = all('DB_GESTION', 'leave_requests');
    const [absence] = all('DB_GESTION', 'absences');
    expect(updated).toMatchObject({ status: 'aprobada', absence_id: 'abs_1', resolved_by: 'usr_utp', rev: res.rev });
    expect(absence).toMatchObject({ id: 'abs_1', user_id: 'usr_doc', date_from: '2026-03-10', kind: 'administrativo', rev: res.rev });
    expect((absence!.block_coverages as Record<string, unknown>[])[0]).toMatchObject({ user_id: 'usr_pie', material: { instructions: 'Guía pág. 4' } });
    expect(auditActions()).toEqual(['leave.resolve', 'leave.resolve']);
  });

  it('rechazar no crea ausencia; resolver dos veces o con rev viejo falla', () => {
    const req = all('DB_GESTION', 'leave_requests')[0]!;
    expect(code(post(DOC, 'leave.resolve', { id: 'req_1', expectedRev: req.rev, decision: 'aprobada' }))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'leave.resolve', { id: 'req_1', expectedRev: req.rev + 5, decision: 'rechazada' }))).toBe('CONFLICT');
    expect(code(post(UTP, 'leave.resolve', { id: 'req_1', expectedRev: req.rev, decision: 'rechazada', resolution: 'Sin reemplazo' }))).toBe('OK');
    expect(all('DB_GESTION', 'absences')).toEqual([]);
    const again = all('DB_GESTION', 'leave_requests')[0]!;
    expect(again.status).toBe('rechazada');
    expect(code(post(UTP, 'leave.resolve', { id: 'req_1', expectedRev: again.rev, decision: 'aprobada' }))).toBe('VALIDATION_ERROR');
  });
});

describe('public.webFeed', () => {
  it('solo eventos web desde hace 7 días, solo campos públicos y en caché', () => {
    seed('DB_GESTION', 'calendar_events', [
      { id: 'cal_1', date: '2026-03-05', time: '10:00', title: 'Acto', section: 'COLEGIO', web: true, public_detail: 'Patio', courses: ['crs_1a'], detail_lines: ['interno'] },
      { id: 'cal_2', date: '2026-03-04', title: 'Consejo', section: 'UTP', web: false },
      { id: 'cal_3', date: '2026-02-01', title: 'Antiguo', section: 'INFO', web: 'SI' },
      { id: 'cal_4', date: '2026-03-01', title: 'Feria', section: 'ESTUDIANTES', web: 'SI' },
    ]);
    const res = router().handleGet({ action: 'public.webFeed' }) as ApiSuccess;
    const events = (res.data as { events: Record<string, unknown>[] }).events;
    expect(events.map((e) => e.id)).toEqual(['cal_4', 'cal_1']);
    expect(Object.keys(events[1]!).sort()).toEqual(['date', 'id', 'public_detail', 'section', 'time', 'title']);
    env.sheets.resetCounters();
    router().handleGet({ action: 'public.webFeed' });
    expect(env.sheets.totalCalls()).toBe(0);
  });
});

describe('admin.importBatch', () => {
  const rec = (id: string, extra: Record<string, unknown> = {}) => ({ id, course_id: 'crs_1a', status: 'activo', nombres: id, ...extra });

  it('es idempotente: la segunda carga igual no escribe; cambios aplican con el rev vigente', () => {
    expect(data(post(ADMIN, 'admin.importBatch', { table: 'students', records: [rec('stu_1'), rec('stu_2')] }))).toMatchObject({ applied: 2, unchanged: 0 });
    env.sheets.resetCounters();
    expect(data(post(ADMIN, 'admin.importBatch', { table: 'students', records: [rec('stu_1'), rec('stu_2')] }))).toMatchObject({ applied: 0, unchanged: 2 });
    expect(data(post(ADMIN, 'admin.importBatch', { table: 'students', records: [rec('stu_1', { nombres: 'Nuevo' }), rec('stu_2')] }))).toMatchObject({ applied: 1, unchanged: 1 });
    expect(all('DB_CORE', 'students').find((s) => s.id === 'stu_1')!.nombres).toBe('Nuevo');
  });

  it('permisos y tablas admitidas', () => {
    expect(code(post(DOC, 'admin.importBatch', { table: 'students', records: [rec('stu_1')] }))).toBe('FORBIDDEN');
    expect(code(post(session('usr_imp', 'docente', ['core.imports']), 'admin.importBatch', { table: 'students', records: [rec('stu_1')] }))).toBe('OK');
    expect(code(post(session('usr_imp', 'docente', ['core.imports']), 'admin.importBatch', { table: 'users', records: [{ id: 'usr_x' }] }))).toBe('FORBIDDEN');
    expect(code(post(ADMIN, 'admin.importBatch', { table: 'variables', records: [{ id: 'var_x' }] }))).toBe('VALIDATION_ERROR');
  });
});

describe('respaldos y tarea diaria', () => {
  it('respalda los libros en Drive y aplica la retención', () => {
    expect(code(post(ADMIN, 'admin.backup'))).toBe('INTERNAL_ERROR');
    env.props.set('BACKUP_FOLDER_ID', BACKUPS);
    seed('DB_CORE', 'courses', [{ id: 'crs_1a', anio: 2026, status: 'activo' }]);
    env.drive.seed({ name: 'respaldo_API_CORE_2025-12-01_1.json', parents: [BACKUPS] });
    env.drive.seed({ name: 'respaldo_API_CORE_2025_cierre_1.json', parents: [BACKUPS] });
    env.drive.seed({ name: 'otro_archivo.pdf', parents: [BACKUPS] });
    const res = data<{ fileId: string; books: string[]; trashed: number }>(post(ADMIN, 'admin.backup'));
    expect(res.books).toEqual(['DB_CORE', 'DB_GESTION']);
    expect(res.trashed).toBe(1);
    const snap = JSON.parse(env.drive.text(res.fileId)) as { books: Record<string, Record<string, unknown[][]>> };
    expect(snap.books.DB_CORE!.courses![1]![0]).toBe('crs_1a');
    expect(env.drive.listChildren(BACKUPS).map((f) => f.name).filter((n) => !n.startsWith('respaldo_API_CORE_2026'))).toEqual(['respaldo_API_CORE_2025_cierre_1.json', 'otro_archivo.pdf']);
    expect(code(post(UTP, 'admin.backup'))).toBe('FORBIDDEN');
  });

  it('la verificación de cuota avisa a los admins una vez por día y nivel', () => {
    seed('DB_CORE', 'users', [
      { id: 'usr_a1', email: 'admin1@example.cl', role: 'admin', status: 'active' },
      { id: 'usr_d1', email: 'doc1@example.cl', role: 'docente', status: 'active' },
    ]);
    env.drive.quota = { limit: 100, usage: 85 };
    const r = router();
    expect(r.invoke('files.quotaCheck', {}, SYSTEM_USER)).toMatchObject({ ok: true, data: { level: 'warn', notified: 1 } });
    expect(mail.sent[0]!.to).toEqual(['admin1@example.cl']);
    expect(r.invoke('files.quotaCheck', {}, SYSTEM_USER)).toMatchObject({ data: { notified: 0 } });
    env.drive.quota = { limit: 100, usage: 99 };
    expect(r.invoke('files.quotaCheck', {}, SYSTEM_USER)).toMatchObject({ data: { level: 'blocked', notified: 1 } });
    expect(mail.sent).toHaveLength(2);
  });
});

describe('cierre de año y promoción', () => {
  it('congela DB_GESTION del año, crea el siguiente y cambia ACTIVE_YEAR', () => {
    env.props.set('BACKUP_FOLDER_ID', BACKUPS);
    expect(code(post(ADMIN, 'admin.closeYear', { year: TEST_YEAR }))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'admin.closeYear', { year: TEST_YEAR, confirm: `CERRAR ${TEST_YEAR}` }))).toBe('FORBIDDEN');
    const res = data<Record<string, unknown>>(post(ADMIN, 'admin.closeYear', { year: TEST_YEAR, confirm: `CERRAR ${TEST_YEAR}` }));
    expect(res).toMatchObject({ closedYear: 2026, activeYear: 2027, frozen: ['DB_GESTION'] });
    expect(env.props.get('ACTIVE_YEAR')).toBe('2027');
    expect(env.props.get('DB_GESTION_2027_ID')).toBeTruthy();
    expect(env.props.get('DB_AUDIT_2027_ID')).toBeTruthy();
    const op = { table: 'calendar_events', op: 'upsert', id: 'cal_9', expectedRev: 0, data: { date: '2026-12-30' } };
    expect(code(post(ADMIN, 'mutate', { year: 2026, ops: [op] }))).toBe('READONLY_ARCHIVE');
    expect(code(post(ADMIN, 'mutate', { ops: [{ ...op, data: { date: '2027-03-01' } }] }))).toBe('OK');
  });

  it('promueve según el mapa una sola vez (sin cascadas al repetir)', () => {
    seed('DB_CORE', 'students', [
      { id: 'stu_1', course_id: 'crs_1a', status: 'activo' },
      { id: 'stu_2', course_id: 'crs_2a', status: 'activo' },
      { id: 'stu_3', course_id: 'crs_4m', status: 'activo' },
    ]);
    const payload = { toYear: 2027, mapping: { crs_1a: 'crs_2a', crs_2a: 'crs_3a', crs_4m: 'egresado' } };
    expect(data(post(ADMIN, 'admin.promoteStudents', payload))).toEqual({ promoted: 3, remaining: 0 });
    expect(data(post(ADMIN, 'admin.promoteStudents', payload))).toEqual({ promoted: 0, remaining: 0 });
    const byId = Object.fromEntries(all('DB_CORE', 'students').map((s) => [s.id, s]));
    expect(byId.stu_1).toMatchObject({ course_id: 'crs_2a', promoted_year: 2027 });
    expect(byId.stu_2).toMatchObject({ course_id: 'crs_3a' });
    expect(byId.stu_3).toMatchObject({ course_id: 'crs_4m', status: 'egresado' });
    expect(byId.stu_1!.historial_cursos).toEqual([{ anio: 2026, curso: 'crs_1a', situacion: 'promovido' }]);
  });
});

describe('bitácora y accesos', () => {
  it('admin.audit pagina de lo más reciente a lo más antiguo', () => {
    for (let i = 0; i < 5; i++) post(ADMIN, 'mutate', { ops: [{ table: 'calendar_events', op: 'upsert', id: `cal_${i}`, expectedRev: 0, data: { date: '2026-03-02' } }] });
    const page = data<{ total: number; rows: Record<string, unknown>[] }>(post(ADMIN, 'admin.audit', { limit: 2 }));
    expect(page.total).toBe(5);
    expect(page.rows.map((r) => r.record_id)).toEqual(['cal_4', 'cal_3']);
    const next = data<{ rows: Record<string, unknown>[] }>(post(ADMIN, 'admin.audit', { limit: 2, offset: 4 }));
    expect(next.rows.map((r) => r.record_id)).toEqual(['cal_0']);
    expect(code(post(UTP, 'admin.audit'))).toBe('FORBIDDEN');
  });
});

describe('cambio de año: libro activo y libro cerrado', () => {
  beforeEach(() => {
    bootstrapService(env, 'API_CORE', 2025);
    seed('DB_CORE', 'users', [
      { id: 'usr_aus', email: 'a@example.cl', role: 'docente', status: 'active' },
      { id: 'usr_lic', email: 'l@example.cl', role: 'docente', status: 'active' },
      { id: 'usr_pie', email: 'p@example.cl', role: 'pie', status: 'active' },
    ]);
  });
  const seed25 = (table: string, records: Record<string, unknown>[]) =>
    new HeadlessBook(env.schema.books.DB_GESTION!, env.props.get('DB_GESTION_2025_ID')!, env, env.schema.engine).mutate(
      records.map((x) => ({ table, op: 'upsert' as const, id: x.id as string, expectedRev: 0, data: x })),
      { userId: 'usr_semilla' },
    );
  const names = (date: string) => data<{ blocks: { candidates: { userId: string }[] }[] }>(post(UTP, 'coverage.candidates', { date, userId: 'usr_aus' })).blocks[0]?.candidates.map((c) => c.userId);

  it('coverage.candidates no ofrece a quien sigue con licencia registrada el año anterior', () => {
    seed('DB_GESTION', 'schedule_blocks', [{ id: 'blk_1', user_id: 'usr_aus', day: 1, start: '08:00', end: '09:00', course_id: 'crs_1a' }]);
    seed25('absences', [{ id: 'abs_lic', user_id: 'usr_lic', kind: 'licencia', date_from: '2025-12-15', date_to: '2026-03-31' }]);
    expect(names('2026-03-02')).toEqual(['usr_pie']);
    // La copia del activo manda: se acortó y ya está disponible.
    seed('DB_GESTION', 'absences', [{ id: 'abs_lic', user_id: 'usr_lic', kind: 'licencia', date_from: '2025-12-15', date_to: '2026-02-27', libro_origen: 2025 }]);
    expect(names('2026-03-02')!.sort()).toEqual(['usr_lic', 'usr_pie']);
  });

  it('coverage.candidates en un año sin libro responde sin bloques', () => {
    expect(names('2031-03-03')).toBeUndefined();
  });

  it('public.webFeed suma lo que quedó en el libro anterior y omite lo anulado', () => {
    seed25('calendar_events', [
      { id: 'cal_a', date: '2026-03-04', title: 'Agendado antes del cierre', section: 'INFO', web: true },
      { id: 'cal_b', date: '2026-03-05', title: 'Suspendido', section: 'INFO', web: true },
    ]);
    seed('DB_GESTION', 'calendar_events', [
      { id: 'cal_b', date: '2026-03-05', title: 'Suspendido', section: 'INFO', web: true, anulada: true },
      { id: 'cal_c', date: '2026-03-06', title: 'Nuevo', section: 'INFO', web: true },
    ]);
    const res = router().handleGet({ action: 'public.webFeed' }) as ApiSuccess;
    expect((res.data as { events: { id: string }[] }).events.map((e) => e.id)).toEqual(['cal_a', 'cal_c']);
  });
});
