/**
 * Administración y mantenimiento compartidos por los 3 backends (docs/03 §2.7, docs/01 §6).
 *
 * - `admin.importBatch`: importación idempotente por lotes (≤ 500): calcula `expectedRev` desde lo vigente
 *   y omite registros sin cambios. Cada servicio define qué tablas admite y con qué permiso. No recupera
 *   registros eliminados, salvo con `revive: true` en las tablas que el servicio permita (restaurar un respaldo).
 * - `admin.completeBatch`: agrega solo lo que falta a registros existentes, sin devolver su contenido (`complete.ts`).
 * - `admin.backup`: respaldo JSON de los libros atendidos (año activo) en la carpeta `BACKUP_FOLDER_ID`,
 *   con retención rotativa (`BACKUP_RETENTION_DAYS`, por defecto 30). Lo usa también la tarea diaria.
 * - `admin.closeYear`: respaldo + creación de los libros del año siguiente + congelación (`readonly`) de los del año +
 *   `ACTIVE_YEAR` = año siguiente. Cada paso es repetible: si se corta, volver a llamar completa lo que falta.
 */
import { bootstrapSpreadsheets } from './bootstrap';
import { completeActions } from './complete';
import { relocateFile } from './drive_v3';
import { ApiError, validation } from './errors';
import { hasPerm, isAdmin, type SessionClaims } from './jwt_auth';
import type { ActionContext, ActionDef, ApiSuccess } from './router';
import { quoteSheet } from './a1';
import { bookPropertyKey, dataTables, type BookDef, type HeadlessSchema } from './schema';
import { ENGINE_LIMITS, HeadlessBook, type EngineDeps, type HeadlessRecord, type MutateOp } from './sheets_engine';
import { ACTIVE_YEAR_PROP, CLOSE_LOCK_PROP, closingInProgress, resolveActiveYear, santiagoYear } from './school_year';
import type { DriveApi, PropertyStore } from './types';

export const BACKUP_PREFIX = 'respaldo_';
export const DEFAULT_RETENTION_DAYS = 30;
/** Último respaldo de cierre (`{ year, fileId, revs }`): al reanudar no se repite si nada cambió desde entonces. */
const CLOSE_BACKUP_PROP = 'CIERRE_RESPALDO';
const SYSTEM = new Set(['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);

export interface AdminOptions {
  /** Tabla → permisos que habilitan importarla (además de admin). */
  importTables: Record<string, string[]>;
  /** Tablas en que `revive: true` puede recuperar registros eliminados. */
  reviveTables?: string[];
  /** Tabla → campos que escribe el servidor: una importación que no los trae (o los trae vacíos) no los borra. */
  preserveFields?: Record<string, string[]>;
  drive: () => DriveApi;
  /** Paso propio del servicio antes de activar el año siguiente. Debe poder repetirse. */
  beforeYearChange?: (ctx: ActionContext, closedYear: number, user: SessionClaims) => void;
}

function requireAny(u: SessionClaims | null, perms: string[]): SessionClaims {
  if (!u || !(isAdmin(u) || perms.some((p) => hasPerm(u, p)))) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
  return u;
}

function sameContent(a: HeadlessRecord, b: Record<string, unknown>): boolean {
  const strip = (r: Record<string, unknown>) =>
    JSON.stringify(
      Object.keys(r)
        .filter((k) => !SYSTEM.has(k) && r[k] !== undefined && r[k] !== '')
        .sort()
        .map((k) => [k, r[k]]),
    );
  return strip(a) === strip(b);
}

function servedBookDefs(ctx: ActionContext, served: string[]): BookDef[] {
  return served.map((k) => ctx.schema.books[k]).filter((b): b is BookDef => !!b);
}

export interface BackupReport {
  fileId: string;
  name: string;
  books: string[];
  trashed: number;
}

/**
 * Respaldo crudo (todas las filas, incluidas las eliminadas) de los libros atendidos. Con `closing`, el archivo lleva
 * `_cierre_` en el nombre y la retención nunca lo retira.
 */
export function runBackup(ctx: Pick<ActionContext, 'deps' | 'schema' | 'service'>, served: string[], year: number, drive: DriveApi, closing = false): BackupReport {
  const folder = ctx.deps.props.get('BACKUP_FOLDER_ID');
  if (!folder) throw new ApiError('INTERNAL_ERROR', 'BACKUP_FOLDER_ID no configurado.');
  const now = ctx.deps.clock.now();
  const books: Record<string, unknown> = {};
  for (const key of served) {
    const book = ctx.schema.books[key];
    if (!book) continue;
    const id = ctx.deps.props.get(bookPropertyKey(book, book.sharding === 'yearly' ? year : undefined));
    if (!id) continue;
    const tables = ['_meta', ...dataTables(book).map((t) => t.name)].filter((t) => book.tables[t]);
    const res = ctx.deps.sheets.batchGet(id, tables.map(quoteSheet));
    books[key] = Object.fromEntries(tables.map((t, i) => [t, res[i]?.values ?? []]));
  }
  const date = new Date(now - 3 * 3_600_000).toISOString().slice(0, 10);
  const name = closing ? `${BACKUP_PREFIX}${ctx.service}_${year}_cierre_${now}.json` : `${BACKUP_PREFIX}${ctx.service}_${date}_${now}.json`;
  const file = drive.createTextFile(
    { name, mimeType: 'application/json', parents: [folder] },
    JSON.stringify({ service: ctx.service, year, createdAt: now, schemaVersion: 1, books }),
  );

  if (closing) return { fileId: file.id, name, books: Object.keys(books), trashed: 0 };

  // Retención rotativa por fecha en el nombre (no se tocan archivos ajenos a los respaldos de este servicio).
  const days = Number(ctx.deps.props.get('BACKUP_RETENTION_DAYS')) || DEFAULT_RETENTION_DAYS;
  const limit = new Date(now - 3 * 3_600_000 - days * 86_400_000).toISOString().slice(0, 10);
  let trashed = 0;
  for (const f of drive.listChildren(folder)) {
    const m = new RegExp(`^${BACKUP_PREFIX}${ctx.service}_(\\d{4}-\\d{2}-\\d{2})_`).exec(f.name);
    if (m && (m[1] as string) < limit && !f.name.includes('_cierre')) {
      drive.trashFile(f.id);
      trashed++;
    }
  }
  return { fileId: file.id, name, books: Object.keys(books), trashed };
}

export function adminActions(served: string[], opts: AdminOptions): Record<string, ActionDef> {
  return {
    ...completeActions(served, opts.importTables),
    'admin.importBatch': {
      handler(ctx) {
        const table = ctx.payload.table;
        if (typeof table !== 'string' || !opts.importTables[table]) throw validation('Tabla no importable en este servicio', { table: String(table) });
        const u = requireAny(ctx.user, opts.importTables[table] as string[]);
        const revive = ctx.payload.revive === true;
        if (revive && !opts.reviveTables?.includes(table)) throw validation('Esta tabla no admite recuperar registros eliminados', { table });
        const records = ctx.payload.records;
        if (!Array.isArray(records) || records.length === 0) throw validation('records debe ser una lista no vacía');
        if (records.length > ENGINE_LIMITS.maxOpsPerBatch) throw validation(`Máximo ${ENGINE_LIMITS.maxOpsPerBatch} registros por lote`);
        const bookKey = served.find((k) => ctx.schema.books[k]?.tables[table]);
        if (!bookKey) throw validation('Tabla no atendida por este servicio', { table });
        const book = ctx.openBook(bookKey, ctx.payload.year);
        const current = new Map((book.sync({ sinceRev: 0, tables: [table] }).changes[table]?.upserts ?? []).map((r) => [r.id, r]));
        const missing = revive ? records.map((r) => (r as Record<string, unknown> | null)?.id).filter((id): id is string => typeof id === 'string' && !current.has(id)) : [];
        const tombstones = missing.length ? book.tombstoneRevs(table, missing) : new Map<string, number>();
        const ops: MutateOp[] = [];
        let unchanged = 0;
        let revived = 0;
        for (const [i, raw] of records.entries()) {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation(`Registro ${i} inválido`);
          const rec = { ...(raw as Record<string, unknown>) };
          const id = rec.id;
          if (typeof id !== 'string') throw validation(`Registro ${i} sin id`, { index: i });
          const cur = current.get(id);
          for (const f of cur ? (opts.preserveFields?.[table] ?? []) : []) {
            const v = rec[f];
            const vacio = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
            if (vacio && cur![f] !== undefined) rec[f] = cur![f];
          }
          if (cur && sameContent(cur, rec)) {
            unchanged++;
            continue;
          }
          const data = Object.fromEntries(Object.entries(rec).filter(([k]) => !SYSTEM.has(k)));
          // Sin `revive`, un registro eliminado no se resucita: se informa como conflicto del lote.
          const dead = tombstones.get(id);
          if (dead !== undefined) revived++;
          ops.push({ table, op: 'upsert', id, expectedRev: cur ? cur.rev : (dead ?? 0), data });
        }
        if (ops.length === 0) return { ok: true, data: { applied: 0, unchanged, revived: 0, rev: null } };
        const res = book.mutate(ops, { userId: u.sub });
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'admin.importBatch', table, record_id: '', summary: `aplicados=${ops.length} sin_cambios=${unchanged}${revive ? ` recuperados=${revived}` : ''} rev=${res.rev}` }]);
        return { ok: true, rev: res.rev, data: { applied: ops.length, unchanged, revived, rev: res.rev } };
      },
    },

    'admin.backup': {
      handler(ctx) {
        const u = requireAny(ctx.user, []);
        const report = runBackup(ctx, served, ctx.activeYear(), opts.drive());
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'admin.backup', table: '', record_id: report.fileId, summary: `libros=${report.books.join(',')} retirados=${report.trashed}` }]);
        return { ok: true, data: report };
      },
    },

    'admin.closeYear': {
      handler(ctx) {
        const u = requireAny(ctx.user, ['core.year_close']);
        return closeYear(ctx, u, served, opts);
      },
    },
  };
}

/** Toma la marca de cierre en curso (bajo lock) y la libera al terminar, aunque falle. */
function withCloseLock<T>(ctx: ActionContext, year: number, fn: () => T): T {
  const { props, lock, clock } = ctx.deps;
  lock.withLock(ENGINE_LIMITS.lockTimeoutMs, () => {
    const running = closingInProgress(props, clock.now());
    if (running) throw new ApiError('RATE_LIMIT', `El cierre de ${running.year} ya está en curso en ${ctx.service}. Espere unos minutos y revise de nuevo.`, { closing: running });
    props.set(CLOSE_LOCK_PROP, `${year}|${clock.now()}`);
  });
  try {
    return fn();
  } finally {
    props.set(CLOSE_LOCK_PROP, '-');
  }
}

/**
 * Cierre del año escolar en un servicio. Orden y puntos de corte:
 * 1. Revisiones previas (si algo falta, falla sin cambiar nada).
 * 2. Respaldo de cierre. 3. Libros del año siguiente, creados y verificados: hasta aquí el año sigue abierto.
 * 4. Congelar los libros del año. 5. `ACTIVE_YEAR`, siempre al final.
 * Repetir la llamada tras un corte en cualquier punto completa lo que falta; con todo hecho responde `alreadyClosed`.
 */
function closeYear(ctx: ActionContext, u: SessionClaims, served: string[], opts: AdminOptions): ApiSuccess {
  const { props, clock } = ctx.deps;
  const { year: active, fixed } = resolveActiveYear(props, ctx.schema, served, clock.now());
  const y = ctx.payload.year as number;
  if (!Number.isInteger(y) || (y !== active && y !== active - 1)) throw validation('Solo se puede cerrar el año activo', { year: ctx.payload.year, activeYear: active });
  const calendar = santiagoYear(clock.now());
  if (y > calendar) throw validation(`El año ${y} todavía no comienza: no se puede cerrar antes de enero de ${y}.`, { year: y, calendarYear: calendar });
  if (ctx.payload.confirm !== `CERRAR ${y}`) throw validation(`Para confirmar envíe confirm = "CERRAR ${y}"`);

  const yearly = servedBookDefs(ctx, served).filter((b) => b.sharding === 'yearly');
  const ready = (book: BookDef, year: number, readonly: boolean) => {
    if (!props.get(bookPropertyKey(book, year))) return false;
    try {
      return ctx.openBook(book.key, year).getMeta().readonly === readonly;
    } catch {
      return false; // creado a medias
    }
  };
  if (y === active - 1 && fixed && yearly.every((b) => ready(b, y, true) && ready(b, active, false))) {
    return { ok: true, data: { closedYear: y, activeYear: active, alreadyClosed: true, frozen: yearly.map((b) => b.key), backupFileId: null, created: [] } };
  }

  // 1. Revisiones previas.
  const abort = (msg: string): ApiError => validation(`${msg} No se cambió nada en ${ctx.service}.`, { service: ctx.service });
  const folder = props.get('BACKUP_FOLDER_ID');
  if (!folder) throw abort(`Falta la propiedad BACKUP_FOLDER_ID en ${ctx.service} (carpeta de respaldos de Drive).`);
  const drive = opts.drive();
  try {
    drive.listChildren(folder);
  } catch {
    throw abort(`No se puede abrir la carpeta de respaldos (BACKUP_FOLDER_ID) de ${ctx.service}.`);
  }
  for (const b of yearly) {
    if (!props.get(bookPropertyKey(b, y))) throw abort(`Falta la propiedad ${bookPropertyKey(b, y)} en ${ctx.service}.`);
    let meta;
    try {
      meta = ctx.openBook(b.key, y).getMeta();
    } catch {
      throw abort(`No se puede leer el libro ${b.key}_${y}.`);
    }
    if (!meta.entries.readonly) throw abort(`El libro ${b.key}_${y} no tiene la clave readonly en _meta. Ejecute bootstrapSpreadsheets().`);
  }

  return withCloseLock(ctx, y, () => {
    // Sin ACTIVE_YEAR el año se deduce: se fija antes de crear libros nuevos, para que no cambie a mitad del cierre.
    if (!fixed) props.set(ACTIVE_YEAR_PROP, String(active));

    // 2. Respaldo de cierre (se reutiliza el de un intento anterior si nada cambió desde entonces).
    const present = servedBookDefs(ctx, served).filter((b) => props.get(bookPropertyKey(b, b.sharding === 'yearly' ? y : undefined)));
    const revs = (books: BookDef[]) => JSON.stringify(books.map((b) => [b.key, ctx.openBook(b.key, y).getMeta().globalRev]));
    let backup = savedBackup(ctx, y, revs(present), drive);
    let backedUp = '';
    const takeBackup = () => {
      const all = revs(present);
      backedUp = revs(yearly);
      backup = runBackup(ctx, served, y, drive, true).fileId;
      props.set(CLOSE_BACKUP_PROP, JSON.stringify({ year: y, fileId: backup, revs: all }));
    };
    if (backup) backedUp = revs(yearly);
    else takeBackup();

    // 3. Libros del año siguiente, creados y verificados antes de congelar.
    const created = bootstrapSpreadsheets(
      { schema: ctx.schema, service: ctx.service, year: y + 1, folderId: props.get('HEADLESS_FOLDER_ID'), onlyYearly: true },
      { sheets: ctx.deps.sheets, props, clock, drive: { moveToFolder: (id, f) => void relocateFile(drive, id, f) } },
    );
    for (const b of yearly) {
      if (ctx.openBook(b.key, y + 1).getMeta().readonly) throw new ApiError('INTERNAL_ERROR', `El libro ${b.key}_${y + 1} está congelado: revíselo antes de continuar.`);
    }

    // 4. Congelar. Si alguien alcanzó a guardar después del respaldo, se respalda de nuevo con todo ya congelado.
    for (const b of yearly) if (!ready(b, y, true)) ctx.openBook(b.key, y).setReadonly(true);
    if (revs(yearly) !== backedUp) takeBackup();
    opts.beforeYearChange?.(ctx, y, u);

    // 5. Activar el año siguiente.
    props.set(ACTIVE_YEAR_PROP, String(y + 1));
    ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'admin.closeYear', table: '', record_id: backup, summary: `cerrado=${y} activo=${y + 1}` }]);
    return {
      ok: true,
      data: {
        closedYear: y,
        activeYear: y + 1,
        alreadyClosed: false,
        frozen: yearly.map((b) => b.key),
        backupFileId: backup,
        created: created.filter((r) => r.created).map((r) => r.title),
      },
    };
  });
}

/**
 * Último recurso si hay que volver atrás el mismo día: reabre en este servicio el año que se cerró. Solo se ejecuta desde
 * el editor de Apps Script (`reabrirAnio`), porque editar `_meta` a mano no surte efecto mientras dure su caché (6 h).
 * No borra nada: los libros del año nuevo quedan y se reutilizan al cerrar otra vez. Se niega si ya hay trabajo en ellos.
 */
export function reopenYear(deps: EngineDeps & { props: PropertyStore }, schema: HeadlessSchema, served: string[]): { reopened: number; books: string[] } {
  const { props, clock } = deps;
  const { year: active } = resolveActiveYear(props, schema, served, clock.now());
  const y = active - 1;
  let closed: { year?: number };
  try {
    closed = JSON.parse(props.get(CLOSE_BACKUP_PROP) ?? '{}') as { year?: number };
  } catch {
    closed = {};
  }
  if (closed.year !== y) throw validation(`El año activo es ${active} y aquí no consta un cierre de ${y}. No se cambió nada.`);
  if (closingInProgress(props, clock.now())) throw validation('Hay un cierre en curso. Espere 7 minutos y repita. No se cambió nada.');
  const open = (def: BookDef, year?: number) => {
    const id = props.get(bookPropertyKey(def, year));
    if (!id) throw validation(`Falta la propiedad ${bookPropertyKey(def, year)}. No se cambió nada.`);
    return new HeadlessBook(def, id, deps, schema.engine);
  };
  const defs = served.map((k) => schema.books[k]).filter((b): b is BookDef => !!b);
  const yearly = defs.filter((b) => b.sharding === 'yearly');
  for (const b of yearly) {
    open(b, y);
    if (open(b, active).getMeta().globalRev > 0) throw validation(`Ya hay registros en ${b.key}_${active}: si se reabre ${y}, dejarían de verse. No se cambió nada.`);
  }
  const core = defs.find((b) => b.tables.students && b.sharding !== 'yearly');
  if (core && (open(core).sync({ sinceRev: 0, tables: ['students'] }).changes.students?.upserts ?? []).some((s) => s.promoted_year === active)) {
    throw validation(`Ya hay estudiantes con el paso de curso a ${active}: deshágalo antes en la plataforma («Corregir» → «Deshacer»). No se cambió nada.`);
  }
  for (const b of yearly) open(b, y).setReadonly(false);
  props.set(ACTIVE_YEAR_PROP, String(y));
  return { reopened: y, books: yearly.map((b) => `${b.key}_${y}`) };
}

function savedBackup(ctx: ActionContext, year: number, revs: string, drive: DriveApi): string {
  try {
    const saved = JSON.parse(ctx.deps.props.get(CLOSE_BACKUP_PROP) ?? '{}') as { year?: number; fileId?: string; revs?: string };
    if (saved.year !== year || saved.revs !== revs || !saved.fileId) return '';
    return drive.getFile(saved.fileId).trashed ? '' : saved.fileId;
  } catch {
    return '';
  }
}
