/**
 * Administración y mantenimiento compartidos por los 3 backends (docs/03 §2.7, docs/01 §6).
 *
 * - `admin.importBatch`: importación idempotente por lotes (≤ 500): calcula `expectedRev` desde lo vigente
 *   y omite registros sin cambios. Cada servicio define qué tablas admite y con qué permiso. No recupera
 *   registros eliminados, salvo con `revive: true` en las tablas que el servicio permita (restaurar un respaldo).
 * - `admin.backup`: respaldo JSON de los libros atendidos (año activo) en la carpeta `BACKUP_FOLDER_ID`,
 *   con retención rotativa (`BACKUP_RETENTION_DAYS`, por defecto 30). Lo usa también la tarea diaria.
 * - `admin.closeYear`: respaldo + congelación (`readonly`) de los libros anuales del año + creación de los
 *   del año siguiente + `ACTIVE_YEAR` = año siguiente.
 */
import { bootstrapSpreadsheets } from './bootstrap';
import { relocateFile } from './drive_v3';
import { ApiError, validation } from './errors';
import { hasPerm, isAdmin, type SessionClaims } from './jwt_auth';
import type { ActionContext, ActionDef } from './router';
import { bookPropertyKey, dataTables, type BookDef } from './schema';
import { quoteSheet } from './a1';
import { ENGINE_LIMITS, type HeadlessRecord, type MutateOp } from './sheets_engine';
import type { DriveApi } from './types';

export const BACKUP_PREFIX = 'respaldo_';
export const DEFAULT_RETENTION_DAYS = 30;
const SYSTEM = new Set(['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);

export interface AdminOptions {
  /** Tabla → permisos que habilitan importarla (además de admin). */
  importTables: Record<string, string[]>;
  /** Tablas en que `revive: true` puede recuperar registros eliminados. */
  reviveTables?: string[];
  drive: () => DriveApi;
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

/** Respaldo crudo (todas las filas, incluidas las eliminadas) de los libros atendidos. */
export function runBackup(ctx: Pick<ActionContext, 'deps' | 'schema' | 'service'>, served: string[], year: number, drive: DriveApi): BackupReport {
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
  const name = `${BACKUP_PREFIX}${ctx.service}_${date}_${now}.json`;
  const file = drive.createTextFile(
    { name, mimeType: 'application/json', parents: [folder] },
    JSON.stringify({ service: ctx.service, year, createdAt: now, schemaVersion: 1, books }),
  );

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
          const rec = raw as Record<string, unknown>;
          const id = rec.id;
          if (typeof id !== 'string') throw validation(`Registro ${i} sin id`, { index: i });
          const cur = current.get(id);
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
        const year = ctx.payload.year;
        if (!Number.isInteger(year) || year !== ctx.activeYear()) throw validation('Solo se puede cerrar el año activo', { year, activeYear: ctx.activeYear() });
        if (ctx.payload.confirm !== `CERRAR ${year}`) throw validation(`Para confirmar envíe confirm = "CERRAR ${year}"`);
        const y = year as number;
        const yearly = servedBookDefs(ctx, served).filter((b) => b.sharding === 'yearly');
        const drive = opts.drive();
        const backup = runBackup(ctx, served, y, drive);
        // Marca el respaldo como de cierre (no lo borra la retención).
        const closing = drive.createTextFile(
          { name: `${BACKUP_PREFIX}${ctx.service}_${y}_cierre_${ctx.deps.clock.now()}.json`, mimeType: 'application/json', parents: [ctx.deps.props.get('BACKUP_FOLDER_ID') as string] },
          JSON.stringify({ closedYear: y, backupFileId: backup.fileId }),
        );
        for (const b of yearly) ctx.openBook(b.key, y).setReadonly(true);
        const folderId = ctx.deps.props.get('HEADLESS_FOLDER_ID');
        const created = bootstrapSpreadsheets(
          { schema: ctx.schema, service: ctx.service, year: y + 1, folderId },
          { sheets: ctx.deps.sheets, props: ctx.deps.props, clock: ctx.deps.clock, drive: { moveToFolder: (id, f) => void relocateFile(drive, id, f) } },
        );
        ctx.deps.props.set('ACTIVE_YEAR', String(y + 1));
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'admin.closeYear', table: '', record_id: closing.id, summary: `cerrado=${y} activo=${y + 1}` }]);
        return {
          ok: true,
          data: { closedYear: y, activeYear: y + 1, frozen: yearly.map((b) => b.key), backupFileId: backup.fileId, created: created.filter((r) => r.created).map((r) => r.title) },
        };
      },
    },
  };
}
