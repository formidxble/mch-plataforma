/**
 * Acciones propias de API_MATERIAL (docs/03 §2.5):
 * - `files.upload`: todo archivo nuevo entra a la carpeta de ENTRADA como `pendiente`.
 * - `files.get`: descarga desde entrada, banco o archivo (nunca desde cuarentena).
 * - `files.relocate`: mueve en Drive y actualiza `materials` (y `pii_quarantine`) de forma atómica:
 *   si la escritura falla (p. ej. `409 CONFLICT`), el archivo vuelve a sus carpetas originales.
 *
 * Carpetas (PropertiesService): MATERIAL_ENTRADA_FOLDER_ID, MATERIAL_BANCO_FOLDER_ID,
 * MATERIAL_ARCHIVO_FOLDER_ID, MATERIAL_CUARENTENA_FOLDER_ID.
 */
import { relocateFile } from '../../shared/drive_v3';
import { ApiError, validation } from '../../shared/errors';
import { fileActions } from '../../shared/files_actions';
import { hasPerm, type SessionClaims } from '../../shared/jwt_auth';
import type { ActionContext, ActionDef } from '../../shared/router';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';
import type { DriveApi } from '../../shared/types';
import { canQuarantineAdmin, isCurator, materialRecordFilter } from './policy';

export const MATERIAL_FOLDERS = {
  entrada: 'MATERIAL_ENTRADA_FOLDER_ID',
  banco: 'MATERIAL_BANCO_FOLDER_ID',
  archivo: 'MATERIAL_ARCHIVO_FOLDER_ID',
  cuarentena: 'MATERIAL_CUARENTENA_FOLDER_ID',
} as const;

type Destino = 'banco' | 'archivo' | 'cuarentena';
const STATUS_BY_DESTINO: Record<Destino, string> = { banco: 'activo', archivo: 'archivado', cuarentena: 'cuarentena' };
const MAT_ID_RE = /^mat_[A-Za-z0-9_-]{1,80}$/;
const SHORT_FIELDS = ['ciclo', 'curso', 'asignatura', 'unidad', 'kind', 'tipo', 'ruta', 'version_group', 'version_tag'] as const;

function forbidden(): never {
  throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
}

function shortText(v: unknown, field: string, max = 120): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' || v.length > max) throw validation(`${field} inválido`, { field });
  return v.trim();
}

function oaList(v: unknown): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 60 || !v.every((x) => typeof x === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(x))) {
    throw validation('oas inválido', { field: 'oas' });
  }
  return v as string[];
}

function folder(ctx: ActionContext, key: keyof typeof MATERIAL_FOLDERS): string {
  const id = ctx.deps.props.get(MATERIAL_FOLDERS[key]);
  if (!id) throw new ApiError('INTERNAL_ERROR', `${MATERIAL_FOLDERS[key]} no configurado.`);
  return id;
}

function readTable(ctx: ActionContext, table: string): Map<string, HeadlessRecord> {
  return new Map((ctx.openBook('DB_MATERIAL').sync({ sinceRev: 0, tables: [table] }).changes[table]?.upserts ?? []).map((r) => [r.id, r]));
}

export function materialActions(drive: () => DriveApi): Record<string, ActionDef> {
  const files = fileActions({
    bookKey: 'DB_MATERIAL',
    table: 'materials',
    uploadFolderProp: MATERIAL_FOLDERS.entrada,
    readFolderProps: [MATERIAL_FOLDERS.entrada, MATERIAL_FOLDERS.banco, MATERIAL_FOLDERS.archivo],
    drive,
    checkUpload(u, p, ctx) {
      if (!isCurator(u) && !hasPerm(u, 'material.plan_edit')) forbidden();
      if (typeof p.id !== 'string' || !MAT_ID_RE.test(p.id)) throw validation('id inválido (mat_…)', { field: 'id' });
      if (readTable(ctx, 'materials').has(p.id)) throw validation('El material ya existe', { id: p.id });
      for (const f of SHORT_FIELDS) shortText(p[f], f, f === 'ruta' ? 300 : 120);
      oaList(p.oas);
      shortText(p.extracto, 'extracto', 2000);
    },
    buildRecord(u, p, file) {
      const data: Record<string, unknown> = {
        name: file.name,
        drive_id: file.id,
        folder_id: file.parents[0] ?? '',
        mime_type: file.mimeType,
        size: file.size,
        status: 'pendiente',
        author_id: u.sub,
        oas: oaList(p.oas),
        extracto: shortText(p.extracto, 'extracto', 2000),
        es_electivo: p.es_electivo === true,
        anio: Number.isInteger(p.anio) ? p.anio : null,
      };
      for (const f of SHORT_FIELDS) data[f] = shortText(p[f], f, f === 'ruta' ? 300 : 120);
      return { id: p.id as string, data };
    },
    readFilter(u) {
      const filter = materialRecordFilter(u);
      return isCurator(u) || hasPerm(u, 'material.view') ? filter : () => null;
    },
  });

  return {
    ...files,

    'files.relocate': {
      handler(ctx) {
        const u = ctx.user as SessionClaims;
        if (!isCurator(u)) forbidden();
        const { id, expectedRev, destino } = ctx.payload;
        if (typeof id !== 'string' || !MAT_ID_RE.test(id)) throw validation('id inválido', { field: 'id' });
        if (!Number.isInteger(expectedRev)) throw validation('expectedRev requerido', { field: 'expectedRev' });
        if (destino !== 'banco' && destino !== 'archivo' && destino !== 'cuarentena') throw validation('destino inválido', { field: 'destino' });
        const reason = shortText(ctx.payload.reason, 'reason', 300);

        const mat = readTable(ctx, 'materials').get(id);
        if (!mat) throw validation('El material no existe', { id });
        if (mat.rev !== expectedRev) throw new ApiError('CONFLICT', 'El material cambió; sincronice e intente de nuevo.', { id, currentRev: mat.rev });
        // Sacar de cuarentena es exclusivo del administrador con `material.quarantine_admin`.
        if (mat.status === 'cuarentena' && destino !== 'cuarentena' && !canQuarantineAdmin(u)) forbidden();
        if (destino === 'cuarentena' && reason === '') throw validation('Indique el motivo de la cuarentena', { field: 'reason' });
        if (typeof mat.drive_id !== 'string' || mat.drive_id === '') throw validation('El material no tiene archivo en Drive', { id });

        const now = ctx.deps.clock.now();
        const target = folder(ctx, destino);
        const qrnId = `qrn_${id.slice(4)}`;
        const qrn = readTable(ctx, 'pii_quarantine').get(qrnId);
        const ops: MutateOp[] = [{ table: 'materials', op: 'upsert', id, expectedRev: mat.rev, data: { ...mat, status: STATUS_BY_DESTINO[destino], folder_id: target } }];
        if (destino === 'cuarentena') {
          ops.push({ table: 'pii_quarantine', op: 'upsert', id: qrnId, expectedRev: qrn?.rev ?? 0, data: { drive_id: mat.drive_id, material_id: id, status: 'pendiente', reason, detected_at: now, reported_by: u.sub, reviewed_by: null } });
        } else if (qrn && qrn.status === 'pendiente') {
          ops.push({ table: 'pii_quarantine', op: 'upsert', id: qrnId, expectedRev: qrn.rev, data: { ...qrn, status: 'resuelto', reviewed_by: u.sub, reviewed_at: now } });
        }

        // Drive primero (lento, fuera del lock); si la escritura falla se revierte el movimiento.
        const d = drive();
        const before = d.getFile(mat.drive_id).parents;
        const moved = relocateFile(d, mat.drive_id, target);
        let res;
        try {
          res = ctx.openBook('DB_MATERIAL').mutate(ops, { userId: u.sub });
        } catch (err) {
          if (moved) {
            try {
              d.setParents(mat.drive_id, before.filter((p) => p !== target), before.includes(target) ? [] : [target]);
            } catch {
              /* se informa el error original */
            }
          }
          throw err;
        }
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'files.relocate', table: 'materials', record_id: id, summary: `destino=${destino}` }]);
        return { ok: true, rev: res.rev, data: { record: res.results[0]?.record ?? null, moved } };
      },
    },
  };
}
