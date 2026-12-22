/**
 * Evidencias en Drive de API_LIBRO (docs/03 §2.5): `files.upload` registra en `evidences` con las mismas
 * reglas que `mutate` (curso, permiso, autor sellado y confidencialidad) y `files.get` solo entrega el
 * archivo a quien ve el registro completo (un registro reservado redactado no se descarga).
 * Carpeta (PropertiesService): LIBRO_EVIDENCIAS_FOLDER_ID.
 */
import { ApiError, validation } from '../../shared/errors';
import { fileActions } from '../../shared/files_actions';
import type { SessionClaims } from '../../shared/jwt_auth';
import type { AccessContext, ActionContext, ActionDef } from '../../shared/router';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';
import type { DriveApi } from '../../shared/types';
import { libroAuthorize, libroPrepareOps, libroRecordFilter } from './policy';

export const EVIDENCE_FOLDER_PROP = 'LIBRO_EVIDENCIAS_FOLDER_ID';
const EV_ID_RE = /^ev_[A-Za-z0-9_-]{1,80}$/;
const FIELDS = ['scope_type', 'scope_id', 'student_id', 'course_id', 'event_id', 'kind', 'title', 'confidentiality', 'area'] as const;

function opFor(p: Record<string, unknown>, extra: Record<string, unknown> = {}): MutateOp {
  if (typeof p.id !== 'string' || !EV_ID_RE.test(p.id)) throw validation('id inválido (ev_…)', { field: 'id' });
  const data: Record<string, unknown> = {};
  for (const f of FIELDS) {
    const v = p[f];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'string' || v.length > 200) throw validation(`${f} inválido`, { field: f });
    data[f] = v;
  }
  if (p.shared_with !== undefined) {
    if (!Array.isArray(p.shared_with) || p.shared_with.length > 20 || !p.shared_with.every((x) => typeof x === 'string' && /^usr_[A-Za-z0-9_-]{1,80}$/.test(x))) {
      throw validation('shared_with inválido', { field: 'shared_with' });
    }
    data.shared_with = p.shared_with;
  }
  return { table: 'evidences', op: 'upsert', id: p.id, expectedRev: 0, data: { ...data, ...extra } };
}

function access(ctx: ActionContext, op: MutateOp): AccessContext {
  let cache: Map<string, HeadlessRecord> | null = null;
  return {
    action: 'mutate',
    book: ctx.schema.books.DB_LIBRO!,
    tables: ['evidences'],
    ops: [op],
    current: () => (cache ??= new Map((ctx.openBook('DB_LIBRO').sync({ sinceRev: 0, tables: ['evidences'] }).changes.evidences?.upserts ?? []).map((r) => [r.id, r]))),
  };
}

export function libroFileActions(drive: () => DriveApi): Record<string, ActionDef> {
  return fileActions({
    bookKey: 'DB_LIBRO',
    table: 'evidences',
    uploadFolderProp: EVIDENCE_FOLDER_PROP,
    readFolderProps: [EVIDENCE_FOLDER_PROP],
    drive,
    checkUpload(u, p, ctx) {
      const op = opFor(p);
      const acc = access(ctx, op);
      if (acc.current('evidences').has(op.id)) throw validation('La evidencia ya existe', { id: op.id });
      if (!libroAuthorize(u as SessionClaims, acc)) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
      libroPrepareOps(u, acc); // valida confidencialidad
    },
    buildRecord(u, p, file, ctx) {
      const op = opFor(p);
      const prepared = libroPrepareOps(u, access(ctx, op))[0]!;
      return { id: op.id, data: { ...prepared.data, drive_id: file.id, file_name: file.name, mime_type: file.mimeType, size: file.size } };
    },
    readFilter(u) {
      // Mismo control de tabla que `sync` (p. ej. sin `libro.view_fichas` no hay evidencias).
      const syncCtx = { action: 'sync', book: {} as AccessContext['book'], tables: ['evidences'], current: () => new Map() } satisfies AccessContext;
      const filter = libroRecordFilter(u);
      return libroAuthorize(u, syncCtx) ? filter : () => null;
    },
  });
}
