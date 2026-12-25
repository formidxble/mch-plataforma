/**
 * Cierre de año (docs/03 §2.7) en los 3 servicios reales, cada uno con sus propias propiedades: cortes en cada punto,
 * reanudación, año calendario, bitácora del año siguiente y consulta del año cerrado.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { coreService } from '../../backends/api-core/src/service';
import { libroService } from '../../backends/api-libro/src/service';
import { materialService } from '../../backends/api-material/src/service';
import { reopenYear } from '../../backends/shared/admin';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import { resolveActiveYear } from '../../backends/shared/school_year';
import type { ServiceName } from '../../backends/shared/schema';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import { bootstrapService, copyAudit, createServiceEnvs, createSimEnv, FakeMail, SERVICES, TEST_SECRET, type SimEnv } from './simulator';

const DOMINGO = Date.UTC(2026, 11, 27, 14, 0, 0); // 27-12-2026, 11:00 en Chile
const ENERO = Date.UTC(2027, 0, 1, 12, 0, 0);
const BACKUPS = 'carpeta_respaldos_001';
let envs: Record<ServiceName, SimEnv>;

const session = (sub: string, role: Role, courses: string[] = [], extra: Partial<SessionInput> = {}): SessionInput => ({ sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0, ...extra });
const ADMIN = session('usr_admin', 'admin');

function router(s: ServiceName) {
  const env = envs[s];
  const mail = () => new FakeMail();
  const drive = () => env.drive;
  const http = () => ({ request: () => ({ status: 200, body: '{}' }) });
  const cfg = s === 'API_CORE' ? coreService({ tokenInfo: () => ({ fetch: () => ({}) as never }), drive, mail }) : s === 'API_LIBRO' ? libroService({ drive, http, mail }) : materialService({ drive, http });
  return createRouter({ service: s, version: 'prueba', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...cfg });
}
function post(s: ServiceName, action: string, payload: Record<string, unknown> = {}, user: SessionInput = ADMIN) {
  const env = envs[s];
  const token = signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return router(s).handlePost(JSON.stringify({ action, token, payload }));
}
const data = <T = Record<string, unknown>>(r: unknown) => (r as ApiSuccess).data as T;
const error = (r: unknown) => (r as { error?: { code: string; message: string } }).error;
const code = (r: unknown) => error(r)?.code ?? 'OK';
const cerrar = (s: ServiceName, year = 2026) => post(s, 'admin.closeYear', { year, confirm: `CERRAR ${year}` });
const diag = (s: ServiceName) => data<{ activeYear: number; activeYearSet: boolean; yearly: Record<string, Record<string, string>>; audits: Record<string, boolean>; closing: unknown }>(post(s, 'admin.diagnostico'));
const props = (s: ServiceName) => Object.fromEntries(envs[s].props.map);

function book(s: ServiceName, key: string, year?: number): HeadlessBook {
  const def = envs[s].schema.books[key]!;
  return new HeadlessBook(def, envs[s].props.get(year ? `${key}_${year}_ID` : `${key}_ID`)!, envs[s], envs[s].schema.engine);
}
function seed(s: ServiceName, key: string, table: string, records: Record<string, unknown>[], year?: number) {
  book(s, key, year).mutate(records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });
}
const respaldos = (s: ServiceName) => envs[s].drive.listChildren(BACKUPS).map((f) => f.name).filter((n) => n.startsWith(`respaldo_${s}_`));
const libros = (title: string) => [...envs.API_CORE.sheets.books.values()].filter((b) => b.title === title).length;
const EVENTO = { student_id: 'stu_1', course_id: 'crs_1a', date: '2026-05-04', area: 'docente', kind: 'anotacion', author_id: 'usr_doc', confidentiality: 'normal' };

beforeEach(() => {
  envs = createServiceEnvs(2026, DOMINGO);
  for (const s of SERVICES) {
    envs[s].props.set('ACTIVE_YEAR', '2026');
    envs[s].props.set('BACKUP_FOLDER_ID', BACKUPS);
  }
  seed('API_LIBRO', 'DB_LIBRO', 'student_events', [{ id: 'sev_1', ...EVENTO }], 2026);
});

describe('admin.closeYear: reglas', () => {
  it('cierra los 3 servicios en cualquier orden y repetirlo no cambia nada', () => {
    for (const s of ['API_LIBRO', 'API_MATERIAL', 'API_CORE'] as const) expect(data(cerrar(s))).toMatchObject({ closedYear: 2026, activeYear: 2027, alreadyClosed: false });
    expect(diag('API_LIBRO')).toMatchObject({ activeYear: 2027, activeYearSet: true, yearly: { DB_LIBRO: { 2026: 'congelado', 2027: 'abierto', 2028: 'falta' } }, closing: null });
    const antes = SERVICES.map(props);
    const archivos = envs.API_CORE.drive.files.size;
    for (const s of SERVICES) expect(data(cerrar(s))).toMatchObject({ alreadyClosed: true, activeYear: 2027 });
    expect(SERVICES.map(props)).toEqual(antes);
    expect(envs.API_CORE.drive.files.size).toBe(archivos);
    const op = (date: string) => ({ ops: [{ table: 'student_events', op: 'upsert', id: `sev_${date.slice(0, 4)}`, expectedRev: 0, data: { ...EVENTO, date } }] });
    expect(code(post('API_LIBRO', 'mutate', { year: 2026, ...op('2026-12-28') }))).toBe('READONLY_ARCHIVE');
    expect(code(post('API_LIBRO', 'mutate', op('2027-03-04')))).toBe('OK');
  });

  it('no deja cerrar 2027 el 27-12-2026, ni un año que no sea el activo', () => {
    for (const s of SERVICES) cerrar(s);
    const antes = SERVICES.map(props);
    for (const s of SERVICES) {
      const r = cerrar(s, 2027);
      expect(code(r)).toBe('VALIDATION_ERROR');
      expect(error(r)!.message).toContain('todavía no comienza');
      expect(code(cerrar(s, 2025))).toBe('VALIDATION_ERROR');
    }
    expect(SERVICES.map(props)).toEqual(antes);
    expect(code(post('API_CORE', 'admin.closeYear', { year: 2026, confirm: 'CERRAR 2026' }, session('usr_utp', 'directivo_utp')))).toBe('FORBIDDEN');
    // El 31-12 a las 23:30 en Chile sigue siendo 2026.
    for (const s of SERVICES) envs[s].clock.t = Date.UTC(2027, 0, 1, 2, 30);
    expect(code(cerrar('API_CORE', 2027))).toBe('VALIDATION_ERROR');
  });

  it('si falta algo, falla con un mensaje claro y sin cambiar nada', () => {
    const intacto = (s: ServiceName, falla: string) => {
      const antes = props(s);
      const libros = envs[s].sheets.books.size;
      const archivos = envs[s].drive.files.size;
      const r = cerrar(s);
      expect(error(r)!.message).toContain(falla);
      expect(error(r)!.message).toContain('No se cambió nada');
      expect([props(s), envs[s].sheets.books.size, envs[s].drive.files.size]).toEqual([antes, libros, archivos]);
      expect(code(post('API_LIBRO', 'mutate', { year: 2026, ops: [{ table: 'student_events', op: 'upsert', id: `sev_${falla.length}`, expectedRev: 0, data: EVENTO }] }))).toBe('OK');
    };
    envs.API_LIBRO.props.map.delete('BACKUP_FOLDER_ID');
    intacto('API_LIBRO', 'BACKUP_FOLDER_ID');
    envs.API_LIBRO.props.set('BACKUP_FOLDER_ID', BACKUPS);
    const list = envs.API_LIBRO.drive.listChildren;
    envs.API_LIBRO.drive.listChildren = () => {
      throw new Error('404');
    };
    intacto('API_LIBRO', 'carpeta de respaldos');
    envs.API_LIBRO.drive.listChildren = list;
    const id = envs.API_CORE.props.get('DB_GESTION_2026_ID')!;
    envs.API_CORE.props.map.delete('DB_GESTION_2026_ID');
    intacto('API_CORE', 'DB_GESTION_2026_ID');
    envs.API_CORE.props.set('DB_GESTION_2026_ID', id);
    expect(code(cerrar('API_CORE'))).toBe('OK');
  });

  it('el respaldo de cierre trae los datos completos y la retención diaria nunca lo borra', () => {
    const { backupFileId } = data<{ backupFileId: string }>(cerrar('API_LIBRO'));
    const snap = JSON.parse(envs.API_LIBRO.drive.text(backupFileId)) as { year: number; books: Record<string, Record<string, unknown[][]>> };
    expect(snap.year).toBe(2026);
    expect(snap.books.DB_LIBRO!.student_events![1]![0]).toBe('sev_1');
    envs.API_LIBRO.clock.t += 60 * 86_400_000;
    expect(code(post('API_LIBRO', 'admin.backup'))).toBe('OK');
    expect(envs.API_LIBRO.drive.files.get(backupFileId)!.trashed).toBe(false);
  });
});

describe('admin.closeYear: cortes y reanudación', () => {
  /** Lanza `boom` en la escritura número `n` contando propiedades, Sheets y Drive: recorre todos los puntos de corte. */
  function cortarEn(s: ServiceName, n: number): { hecho: () => boolean; restaurar: () => void } {
    const env = envs[s];
    let left = n;
    let cortado = false;
    const orig: [Record<string, unknown>, string, unknown][] = [];
    const wrap = (obj: object, name: string, before: boolean) => {
      const o = obj as Record<string, unknown>;
      const fn = o[name] as (...a: unknown[]) => unknown;
      orig.push([o, name, Object.prototype.hasOwnProperty.call(o, name) ? fn : undefined]);
      o[name] = function (this: unknown, ...a: unknown[]) {
        // Terminada la ejecución por el límite de tiempo, ni siquiera el `finally` alcanza a escribir.
        if (cortado) throw new Error('ejecución terminada');
        if (before && --left === 0) {
          cortado = true;
          throw new Error('Exceeded maximum execution time');
        }
        const out = fn.apply(obj, a);
        if (!before && --left === 0) {
          cortado = true;
          throw new Error('Exceeded maximum execution time');
        }
        return out;
      };
    };
    // Mitad de los cortes ocurre antes de escribir y mitad justo después (respuesta perdida).
    const before = n % 2 === 0;
    wrap(env.props, 'set', before);
    for (const m of ['createSpreadsheet', 'batchUpdate', 'append']) wrap(env.sheets, m, before);
    for (const m of ['createTextFile', 'setParents']) wrap(env.drive, m, before);
    return {
      hecho: () => cortado,
      restaurar: () => {
        for (const [o, name, fn] of orig) {
          if (fn === undefined) delete o[name];
          else o[name] = fn;
        }
      },
    };
  }

  for (const s of ['API_CORE', 'API_LIBRO', 'API_MATERIAL'] as const) {
    it(`${s}: tras un corte en cualquier escritura, repetir termina bien, con un solo libro y sin perder datos`, () => {
      const anual = s === 'API_CORE' ? 'DB_GESTION' : s === 'API_LIBRO' ? 'DB_LIBRO' : '';
      let cortes = 0;
      for (let n = 1; n < 80; n++) {
        envs = createServiceEnvs(2026, DOMINGO);
        for (const x of SERVICES) {
          envs[x].props.set('ACTIVE_YEAR', '2026');
          envs[x].props.set('BACKUP_FOLDER_ID', BACKUPS);
        }
        seed('API_LIBRO', 'DB_LIBRO', 'student_events', [{ id: 'sev_1', ...EVENTO }], 2026);
        seed('API_CORE', 'DB_CORE', 'users', [{ id: 'usr_doc', email: 'd@example.cl', role: 'docente', status: 'active', assigned_courses: ['crs_1a'] }]);
        const corte = cortarEn(s, n);
        cerrar(s);
        corte.restaurar();
        if (!corte.hecho()) break;
        cortes++;
        // La marca de un cierre cortado dura 7 minutos: antes avisa que está en curso; después se puede reanudar.
        if (diag(s).closing && diag(s).activeYear === 2026) {
          expect(code(cerrar(s))).toBe('RATE_LIMIT');
          envs[s].clock.advance(7 * 60_000);
        }
        const r = cerrar(s);
        expect([n, code(r)]).toEqual([n, 'OK']);
        expect(diag(s)).toMatchObject({ activeYear: 2027, activeYearSet: true });
        if (anual) {
          expect(diag(s).yearly[anual]).toMatchObject({ 2026: 'congelado', 2027: 'abierto' });
          expect(libros(`${anual}_2027`)).toBeLessThanOrEqual(2);
          // El libro nuevo quedó completo: acepta escrituras.
          expect(book(s, anual, 2027).getMeta().globalRev).toBe(0);
          expect(respaldos(s).length).toBeGreaterThanOrEqual(1);
        }
        if (s === 'API_LIBRO') expect(book(s, 'DB_LIBRO', 2026).sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events!.upserts).toHaveLength(1);
        if (s === 'API_CORE') expect((book(s, 'DB_CORE').sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts[0]!.cursos_por_anio as Record<string, string[]>)['2026']).toEqual(['crs_1a']);
      }
      expect(cortes).toBeGreaterThan(anual ? 6 : 3);
    });
  }

  it('una falla al crear el año siguiente deja el año abierto: se puede seguir trabajando', () => {
    envs.API_LIBRO.sheets.failNext('createSpreadsheet');
    expect(code(cerrar('API_LIBRO'))).toBe('INTERNAL_ERROR');
    expect(diag('API_LIBRO')).toMatchObject({ activeYear: 2026, yearly: { DB_LIBRO: { 2026: 'abierto', 2027: 'falta' } } });
    expect(code(post('API_LIBRO', 'mutate', { ops: [{ table: 'student_events', op: 'upsert', id: 'sev_2', expectedRev: 0, data: EVENTO }] }))).toBe('OK');
    // Como hubo un cambio, el respaldo de cierre se rehace con todo.
    const { backupFileId } = data<{ backupFileId: string }>(cerrar('API_LIBRO'));
    expect(envs.API_LIBRO.drive.text(backupFileId)).toContain('sev_2');
    expect(respaldos('API_LIBRO')).toHaveLength(2);
  });

  it('al reanudar sin cambios reutiliza el respaldo; si alguien guardó entre el respaldo y el congelamiento, lo rehace', () => {
    envs.API_LIBRO.sheets.failNext('createSpreadsheet');
    cerrar('API_LIBRO');
    expect(code(cerrar('API_LIBRO'))).toBe('OK');
    expect(respaldos('API_LIBRO')).toHaveLength(1);

    const create = envs.API_CORE.sheets.createSpreadsheet.bind(envs.API_CORE.sheets);
    envs.API_CORE.sheets.createSpreadsheet = (...a) => {
      envs.API_CORE.sheets.createSpreadsheet = create;
      seed('API_CORE', 'DB_GESTION', 'calendar_events', [{ id: 'cal_tarde', date: '2026-12-27' }], 2026);
      return create(...a);
    };
    const { backupFileId } = data<{ backupFileId: string }>(cerrar('API_CORE'));
    expect(envs.API_CORE.drive.text(backupFileId)).toContain('cal_tarde');
  });

  it('un servicio atrasado se cierra después aunque ya sea 2027 y aunque alguien haya fijado ACTIVE_YEAR a mano', () => {
    cerrar('API_CORE');
    for (const s of SERVICES) envs[s].clock.t = ENERO;
    expect(diag('API_LIBRO').activeYear).toBe(2026);
    expect(data(cerrar('API_LIBRO'))).toMatchObject({ activeYear: 2027 });
    envs.API_MATERIAL.props.set('ACTIVE_YEAR', '2027');
    expect(data(cerrar('API_MATERIAL'))).toMatchObject({ alreadyClosed: true });

    envs = createServiceEnvs(2026, DOMINGO);
    envs.API_LIBRO.props.set('BACKUP_FOLDER_ID', BACKUPS);
    envs.API_LIBRO.props.set('ACTIVE_YEAR', '2027');
    expect(data(cerrar('API_LIBRO'))).toMatchObject({ alreadyClosed: false, created: ['DB_LIBRO_2027'] });
    expect(diag('API_LIBRO').yearly.DB_LIBRO).toMatchObject({ 2026: 'congelado', 2027: 'abierto' });
  });

  it('sin ACTIVE_YEAR, el cierre la fija', () => {
    envs.API_LIBRO.props.map.delete('ACTIVE_YEAR');
    expect(diag('API_LIBRO')).toMatchObject({ activeYear: 2026, activeYearSet: false });
    envs.API_LIBRO.sheets.failNext('createSpreadsheet');
    cerrar('API_LIBRO');
    expect(envs.API_LIBRO.props.get('ACTIVE_YEAR')).toBe('2026');
    expect(data(cerrar('API_LIBRO'))).toMatchObject({ activeYear: 2027 });
  });
});

describe('reabrirAnio (último recurso, desde el editor)', () => {
  const SERVED = { API_CORE: ['DB_CORE', 'DB_GESTION'], API_LIBRO: ['DB_LIBRO'], API_MATERIAL: ['DB_MATERIAL'] } as Record<ServiceName, string[]>;
  const reabrir = (s: ServiceName) => reopenYear(envs[s], envs[s].schema, SERVED[s]);
  const guardar = (date: string) => post('API_LIBRO', 'mutate', { ops: [{ table: 'student_events', op: 'upsert', id: `sev_r${date.slice(0, 4)}`, expectedRev: 0, data: { ...EVENTO, date } }] });

  it('deja todo en 2026, con efecto inmediato, y después se puede volver a cerrar', () => {
    for (const s of SERVICES) cerrar(s);
    // La lectura deja `_meta` congelado en caché: reabrir debe invalidarla.
    expect(code(post('API_LIBRO', 'sync', { year: 2026, tables: ['student_events'] }))).toBe('OK');
    for (const s of SERVICES) expect(reabrir(s).reopened).toBe(2026);
    for (const s of SERVICES) expect(diag(s).activeYear).toBe(2026);
    expect(code(guardar('2026-12-28'))).toBe('OK');
    // Repetirlo no retrocede otro año.
    for (const s of SERVICES) expect(() => reabrir(s)).toThrow('no consta un cierre de 2025');
    for (const s of SERVICES) expect(data(cerrar(s))).toMatchObject({ activeYear: 2027, alreadyClosed: false, created: [] });
    expect(libros('DB_LIBRO_2027')).toBe(1);
  });

  it('se niega si ya se trabajó en 2027', () => {
    for (const s of SERVICES) cerrar(s);
    expect(code(guardar('2027-03-04'))).toBe('OK');
    seed('API_CORE', 'DB_CORE', 'students', [{ id: 'stu_1', course_id: 'crs_2a', status: 'activo', promoted_year: 2027 }]);
    for (const s of ['API_LIBRO', 'API_CORE'] as const) {
      const antes = props(s);
      expect(() => reabrir(s)).toThrow('No se cambió nada');
      expect(props(s)).toEqual(antes);
    }
    expect(diag('API_LIBRO').yearly.DB_LIBRO).toMatchObject({ 2026: 'congelado' });
  });
});

describe('año activo y bitácora en el cambio de año', () => {
  it('sin ACTIVE_YEAR usa el último año con libros, nunca uno futuro; una instalación nueva usa el calendario', () => {
    const env = createSimEnv();
    const year = (served: string[], now: number) => resolveActiveYear(env.props, env.schema, served, now);
    expect(year(['DB_LIBRO'], ENERO)).toEqual({ year: 2027, fixed: false });
    bootstrapService(env, 'API_LIBRO', 2026);
    expect(year(['DB_LIBRO'], ENERO)).toEqual({ year: 2026, fixed: false });
    bootstrapService(env, 'API_LIBRO', 2027);
    expect(year(['DB_LIBRO'], DOMINGO)).toEqual({ year: 2026, fixed: false });
    expect(year(['DB_LIBRO'], ENERO)).toEqual({ year: 2027, fixed: false });
    expect(year(['DB_MATERIAL'], ENERO)).toEqual({ year: 2027, fixed: false });
    env.props.set('ACTIVE_YEAR', '2026');
    expect(year(['DB_LIBRO'], ENERO)).toEqual({ year: 2026, fixed: true });
  });

  it('el 1 de enero sin cierre ni ACTIVE_YEAR la plataforma sigue en 2026 en vez de fallar', () => {
    for (const s of SERVICES) {
      envs[s].props.map.delete('ACTIVE_YEAR');
      envs[s].clock.t = ENERO;
    }
    expect(code(post('API_LIBRO', 'sync', { tables: ['student_events'] }))).toBe('OK');
    expect(data<{ activeYear: number }>(post('API_CORE', 'auth.bootstrap')).activeYear).toBe(2026);
  });

  it('avisa si falta la bitácora del año y, mientras tanto, anota en la última que exista', () => {
    for (const s of SERVICES) cerrar(s);
    expect(diag('API_CORE').audits).toMatchObject({ 2026: true, 2027: true });
    expect(diag('API_LIBRO').audits).toMatchObject({ 2026: true, 2027: false });
    for (const s of SERVICES) envs[s].clock.t = ENERO;
    const filas = (y: number) => envs.API_CORE.sheets.dump(envs.API_CORE.props.get(`DB_AUDIT_${y}_ID`)!, 'audit_log').slice(1);
    const antes = filas(2026).length;
    const escribir = (id: string) => post('API_LIBRO', 'mutate', { ops: [{ table: 'student_events', op: 'upsert', id, expectedRev: 0, data: { ...EVENTO, date: '2027-01-04' } }] });
    expect(code(escribir('sev_10'))).toBe('OK');
    expect(filas(2026)).toHaveLength(antes + 1);
    copyAudit(envs, 'API_LIBRO', 2027);
    expect(diag('API_LIBRO').audits).toMatchObject({ 2027: true });
    escribir('sev_11');
    expect(filas(2027).map((r) => r[7])).toEqual(['sev_11']);
    expect(JSON.stringify(diag('API_LIBRO'))).not.toContain('sim-');
  });
});

describe('el Libro después del cierre', () => {
  const login = (id: string) => {
    // Sesión como la emite API_CORE: se renueva desde el registro vigente del usuario.
    const u = book('API_CORE', 'DB_CORE').sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts.find((x) => x.id === id)!;
    const token = data<{ token: string }>(post('API_CORE', 'auth.refresh', {}, session(id, u.role as Role, [], { email: String(u.email) }))).token;
    return (s: ServiceName, action: string, payload: Record<string, unknown>) => router(s).handlePost(JSON.stringify({ action, token, payload }));
  };

  beforeEach(() => {
    seed('API_CORE', 'DB_CORE', 'users', [
      { id: 'usr_doc', email: 'usr_doc@example.cl', role: 'docente', status: 'active', assigned_courses: ['crs_1a'] },
      { id: 'usr_otro', email: 'usr_otro@example.cl', role: 'docente', status: 'active', assigned_courses: ['crs_2a'] },
      { id: 'usr_reemp', email: 'usr_reemp@example.cl', role: 'docente', status: 'active', assigned_courses: [], replaces_user_id: 'usr_doc' },
      { id: 'usr_utp', email: 'usr_utp@example.cl', role: 'directivo_utp', status: 'active', assigned_courses: [] },
    ]);
    envs.API_LIBRO.props.set('LIBRO_EVIDENCIAS_FOLDER_ID', 'carpeta_evidencias_01');
    const f = envs.API_LIBRO.drive.seed({ name: 'certificado.pdf', parents: ['carpeta_evidencias_01'] });
    seed('API_LIBRO', 'DB_LIBRO', 'evidences', [{ id: 'ev_1', scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', course_id: 'crs_1a', confidentiality: 'normal', drive_id: f.id }], 2026);
    for (const s of SERVICES) cerrar(s);
    // 2027: quien tenía 1°A pasa a tener 2°A, y al revés.
    const users = book('API_CORE', 'DB_CORE').sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts;
    const cambia = (id: string, courses: string[]) => {
      const u = users.find((x) => x.id === id) as HeadlessRecord;
      return { table: 'users', op: 'upsert' as const, id, expectedRev: u.rev, data: { ...u, assigned_courses: courses } };
    };
    expect(code(post('API_CORE', 'mutate', { ops: [cambia('usr_doc', ['crs_2a']), cambia('usr_otro', ['crs_1a'])] }))).toBe('OK');
  });

  const leer = (id: string, scope: Record<string, unknown>) => data<{ tables: { student_events: HeadlessRecord[] } }>(login(id)('API_LIBRO', 'archive.read', { year: 2026, tables: ['student_events'], scope })).tables.student_events.map((r) => r.id);

  it('cada docente consulta 2026 con los cursos que tenía en 2026, no con los de 2027', () => {
    expect(leer('usr_doc', { studentId: 'stu_1' })).toEqual(['sev_1']);
    expect(leer('usr_reemp', { studentId: 'stu_1' })).toEqual(['sev_1']);
    expect(leer('usr_utp', { studentId: 'stu_1' })).toEqual(['sev_1']);
    // `crs_1a` en 2027 es otro grupo: no abre los registros de quienes estaban ahí en 2026.
    expect(leer('usr_otro', { studentId: 'stu_1' })).toEqual([]);
    expect(leer('usr_otro', { courseId: 'crs_1a' })).toEqual([]);
  });

  it('los documentos del año cerrado se descargan indicando el año, con el mismo alcance', () => {
    expect(code(login('usr_doc')('API_LIBRO', 'files.get', { id: 'ev_1', year: 2026 }))).toBe('OK');
    expect(code(login('usr_doc')('API_LIBRO', 'files.get', { id: 'ev_1' }))).toBe('FORBIDDEN');
    expect(code(login('usr_otro')('API_LIBRO', 'files.get', { id: 'ev_1', year: 2026 }))).toBe('FORBIDDEN');
  });

  it('el 2027 vacío responde sin errores y no recibe asistencia de 2026', () => {
    const r = data<{ changes: Record<string, { upserts: unknown[] }> }>(post('API_LIBRO', 'sync', { tables: ['student_events', 'attendance', 'grades', 'evaluations', 'agreements', 'plans', 'evidences', 'course_events'] }));
    expect(Object.values(r.changes).every((c) => c.upserts.length === 0)).toBe(true);
    const asistencia = (month: string) => post('API_LIBRO', 'mutate', { ops: [{ table: 'attendance', op: 'upsert', id: `att_stu_1_${month.replace('-', '')}`, expectedRev: 0, data: { student_id: 'stu_1', course_id: 'crs_1a', month, days: { '04': { st: 'A' } } } }] });
    expect(code(asistencia('2026-12'))).toBe('VALIDATION_ERROR');
    expect(code(asistencia('2027-03'))).toBe('OK');
    expect(code(post('API_LIBRO', 'mutate', { ops: [{ table: 'evaluations', op: 'upsert', id: 'evl_1', expectedRev: 0, data: { date: '2027-03-20', course_id: 'crs_1a', asignatura: 'matematica', titulo: 'Diagnóstico' } }] }))).toBe('OK');
  });

  it('los cursos guardados de 2026 no salen en el directorio ni los borra una importación de usuarios', () => {
    const dir = data<{ changes: { users: { upserts: HeadlessRecord[] } } }>(login('usr_otro')('API_CORE', 'sync', { tables: ['users'] })).changes.users.upserts;
    expect(dir.find((x) => x.id === 'usr_doc')).not.toHaveProperty('cursos_por_anio');
    post('API_CORE', 'admin.importBatch', { table: 'users', records: [{ id: 'usr_doc', email: 'usr_doc@example.cl', role: 'docente', status: 'active', assigned_courses: ['crs_3a'] }] });
    expect(leer('usr_doc', { studentId: 'stu_1' })).toEqual(['sev_1']);
  });
});
