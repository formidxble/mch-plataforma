/**
 * Política RBAC de API_MATERIAL (docs/05 §2):
 * - Lectura de `materials` y `unit_plannings`: `material.view`. `pii_quarantine`: solo admin con
 *   `material.quarantine_admin` (además es `adminOnly` en el esquema).
 * - `materials`: UTP (`material.relocate`) o admin mantienen el banco; con `material.plan_edit` un docente
 *   propone material propio que queda `pendiente` hasta su revisión.
 * - `unit_plannings`: `material.plan_edit`; cada autor edita las suyas; UTP/admin, todas.
 * - `material_reviews` (revisión de material por docente): solo UTP/admin (`material.relocate`) la leen y
 *   escriben; sobre una revisión existente solo cambia el seguimiento.
 * - `copy_requests`: con `material.plan_edit` se piden copias propias (editables o anulables mientras están
 *   pendientes); `material.copies` (UTP o encargado de multicopiado) ve todas y cambia su estado.
 */
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { AccessContext } from '../../shared/router';
import type { MutateOp, RecordFilter } from '../../shared/sheets_engine';
import { prepareCopyRequest } from './copy_rules';
import { prepareMaterialReview } from './review_rules';

/** UTP o admin: mantienen el banco de material. */
export const isCurator = (u: SessionClaims): boolean => isAdmin(u) || hasPerm(u, 'material.relocate');
/** Revisión de cuarentena PII: admin con el permiso explícito (revocable; `hasPerm` no basta para admin). */
export const canQuarantineAdmin = (u: SessionClaims): boolean => isAdmin(u) && u.perms.includes('material.quarantine_admin');
const curator = isCurator;
/** Atiende solicitudes de fotocopiado (ve todas y cambia su estado). */
export const isCopyProcessor = (u: SessionClaims): boolean => isAdmin(u) || hasPerm(u, 'material.copies');

export function materialRecordFilter(u: SessionClaims): RecordFilter {
  return (table, r) => {
    if (table === 'copy_requests') return isCopyProcessor(u) || r.author_id === u.sub ? r : null;
    if (table === 'material_reviews') return curator(u) ? r : null;
    if (table !== 'materials') return r;
    if (r.status === 'cuarentena') {
      if (!curator(u)) return null;
      // El extracto de un material en cuarentena puede contener PII.
      if (!canQuarantineAdmin(u)) {
        const { extracto: _e, ...rest } = r;
        return rest as typeof r;
      }
    }
    if (r.status === 'pendiente' && !curator(u) && r.author_id !== u.sub) return null;
    return r;
  };
}

export function materialAuthorize(u: SessionClaims, ctx: AccessContext): boolean {
  if (ctx.action === 'sync') {
    return ctx.tables.every((t) => (t === 'pii_quarantine' ? canQuarantineAdmin(u) : t === 'copy_requests' ? isCopyProcessor(u) || hasPerm(u, 'material.plan_edit') : t === 'material_reviews' ? curator(u) : isAdmin(u) || hasPerm(u, 'material.view')));
  }
  for (const op of ctx.ops ?? []) {
    const cur = ctx.current(op.table).get(op.id);
    if (op.expectedRev > 0 && (!cur || cur.rev !== op.expectedRev)) return false;
    if (op.table === 'pii_quarantine') {
      if (!canQuarantineAdmin(u)) return false;
      continue;
    }
    if (op.table === 'materials') {
      // La cuarentena solo cambia con `files.relocate` (o la revisa el admin de cuarentena).
      if ((cur?.status === 'cuarentena' || op.data?.status === 'cuarentena') && !canQuarantineAdmin(u)) return false;
      if (curator(u)) continue;
      if (!hasPerm(u, 'material.plan_edit')) return false;
      if (cur && (cur.author_id !== u.sub || cur.status !== 'pendiente')) return false;
      if (op.op === 'upsert' && op.data?.status !== 'pendiente') return false;
      continue;
    }
    if (op.table === 'material_reviews') {
      if (!curator(u)) return false;
      continue;
    }
    if (op.table === 'copy_requests') {
      if (isCopyProcessor(u)) continue;
      if (!hasPerm(u, 'material.plan_edit')) return false;
      // Quien solicita solo toca las suyas y mientras siguen pendientes.
      if (cur && (cur.author_id !== u.sub || cur.status !== 'pendiente')) return false;
      continue;
    }
    if (op.table === 'unit_plannings') {
      if (!hasPerm(u, 'material.plan_edit') && !curator(u)) return false;
      if (cur && cur.author_id !== u.sub && !curator(u)) return false;
      continue;
    }
    return false;
  }
  return true;
}

/** Campos del archivo en Drive: solo los fijan `files.upload`, `files.relocate` o una importación. */
const FILE_FIELDS = ['drive_id', 'folder_id', 'mime_type', 'size'] as const;

/** Sella `author_id` (alta: quien crea; edición: se conserva) y conserva los campos del archivo. */
export function materialPrepareOps(u: SessionClaims, ctx: AccessContext): MutateOp[] {
  return (ctx.ops ?? []).map((op) => {
    if (op.table === 'copy_requests' && op.op === 'upsert' && op.data) {
      return { ...op, data: prepareCopyRequest(op.data, { processor: isCopyProcessor(u), current: ctx.current(op.table).get(op.id), userId: u.sub }) };
    }
    if (op.table === 'material_reviews' && op.op === 'upsert' && op.data) {
      return { ...op, data: prepareMaterialReview(op.data, { current: ctx.current(op.table).get(op.id), userId: u.sub }) };
    }
    if (op.op === 'delete' || !op.data || (op.table !== 'materials' && op.table !== 'unit_plannings')) return op;
    const cur = ctx.current(op.table).get(op.id);
    const data: Record<string, unknown> = { ...op.data, author_id: cur ? cur.author_id : u.sub };
    if (op.table === 'materials') for (const f of FILE_FIELDS) data[f] = cur ? (cur[f] ?? null) : null;
    return { ...op, data };
  });
}
