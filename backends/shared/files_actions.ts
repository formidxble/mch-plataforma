/**
 * Acciones de archivos compartidas (docs/03 §2.5) sobre `drive_v3.ts`:
 * - `files.upload`: sube el binario a la carpeta del servicio (fuera del lock), crea el registro de
 *   metadatos (`evidences` o `materials`) y, si el registro falla, envía el archivo a la papelera.
 * - `files.get`: entrega el contenido solo si el usuario puede ver el registro padre (mismos filtros que `sync`).
 */
import { readFile, uploadFile, type StorageThresholds } from './drive_v3';
import { ApiError, validation } from './errors';
import { claimsForYear, type SessionClaims } from './jwt_auth';
import type { ActionContext, ActionDef } from './router';
import type { HeadlessRecord, MutateOp, RecordFilter } from './sheets_engine';
import type { DriveApi, DriveFileMeta } from './types';

export interface FileActionsOptions {
  bookKey: string;
  table: 'evidences' | 'materials';
  /** Propiedad con la carpeta de destino de las subidas. */
  uploadFolderProp: string;
  /** Propiedades con carpetas desde las que `files.get` puede leer. */
  readFolderProps: string[];
  drive: () => DriveApi;
  /** Valida permisos y forma del pedido ANTES de subir; lanza `FORBIDDEN`/`VALIDATION_ERROR`. */
  checkUpload: (user: SessionClaims, payload: Record<string, unknown>, ctx: ActionContext) => void;
  /** Arma el registro de metadatos (con `author_id` sellado) para el archivo ya subido. */
  buildRecord: (user: SessionClaims, payload: Record<string, unknown>, file: DriveFileMeta, ctx: ActionContext) => { id: string; data: Record<string, unknown> };
  /** Filtro de lectura del servicio (alcance y confidencialidad). */
  readFilter: (user: SessionClaims) => RecordFilter;
  thresholds?: StorageThresholds;
}

function folders(ctx: ActionContext, props: string[]): string[] {
  return props.map((p) => ctx.deps.props.get(p)).filter((v): v is string => !!v);
}

export function fileActions(opts: FileActionsOptions): Record<string, ActionDef> {
  return {
    'files.upload': {
      handler(ctx) {
        const u = ctx.user as SessionClaims;
        const folderId = ctx.deps.props.get(opts.uploadFolderProp);
        if (!folderId) throw new ApiError('INTERNAL_ERROR', `${opts.uploadFolderProp} no configurado.`);
        const p = ctx.payload;
        opts.checkUpload(u, p, ctx);
        const drive = opts.drive();
        const file = uploadFile(drive, { name: p.name, mimeType: p.mimeType, dataBase64: p.dataBase64, folderId }, opts.thresholds ? { thresholds: opts.thresholds } : {});
        try {
          const { id, data } = opts.buildRecord(u, p, file, ctx);
          const op: MutateOp = { table: opts.table, op: 'upsert', id, expectedRev: 0, data };
          const res = ctx.openBook(opts.bookKey).mutate([op], { userId: u.sub });
          ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'files.upload', table: opts.table, record_id: id, summary: `bytes=${file.size}` }]);
          return { ok: true, rev: res.rev, data: { record: res.results[0]?.record ?? null } };
        } catch (err) {
          // Sin registro el archivo quedaría huérfano: se envía a la papelera.
          try {
            drive.trashFile(file.id);
          } catch {
            /* se informa el error original */
          }
          throw err;
        }
      },
    },

    'files.get': {
      handler(ctx) {
        const u = ctx.user as SessionClaims;
        const id = ctx.payload.id;
        if (typeof id !== 'string') throw validation('id inválido', { field: 'id' });
        // `year` (libros anuales): documento de un año cerrado, con el alcance de cursos que tenía ese año.
        const year = ctx.schema.books[opts.bookKey]?.sharding === 'yearly' ? ctx.payload.year : undefined;
        const scope = Number.isInteger(year) ? claimsForYear(u, year as number, ctx.activeYear()) : u;
        const rec = (ctx.openBook(opts.bookKey, year).sync({ sinceRev: 0, tables: [opts.table] }).changes[opts.table]?.upserts ?? []).find((r) => r.id === id);
        const visible: HeadlessRecord | null = rec ? opts.readFilter(scope)(opts.table, rec) : null;
        if (!visible || visible.restricted === true || typeof visible.drive_id !== 'string' || visible.drive_id === '') {
          throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
        }
        const res = readFile(opts.drive(), visible.drive_id, { allowedFolderIds: folders(ctx, opts.readFolderProps) });
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'files.get', table: opts.table, record_id: id, summary: `bytes=${res.meta.size}` }]);
        return { ok: true, data: { name: res.meta.name, mimeType: res.meta.mimeType, dataBase64: res.dataBase64 } };
      },
    },
  };
}
