/**
 * Migración de documentos del sistema anterior: copia a la carpeta restringida de evidencias archivos que hoy
 * pertenecen a otras cuentas del colegio, para que la plataforma los sirva con sus propias reglas de acceso.
 *
 * - `admin.copyLegacyFiles { drive_ids: string[] }` (≤ 25 por llamada, solo admin): devuelve por archivo el id
 *   nuevo o el código de error, sin detener el lote. Es idempotente para archivos que ya están en la carpeta.
 * - No escribe en las planillas: el cliente de migración arma `evidences` con los ids nuevos y los importa con
 *   `admin.importBatch`.
 */
import { copyIntoFolder } from '../../shared/drive_v3';
import { ApiError, validation } from '../../shared/errors';
import { isAdmin } from '../../shared/jwt_auth';
import type { ActionDef } from '../../shared/router';
import type { DriveApi } from '../../shared/types';
import { EVIDENCE_FOLDER_PROP } from './files';

export const LEGACY_COPY_MAX = 25;

export interface LegacyCopyResult {
  drive_id: string;
  ok: boolean;
  new_id?: string;
  copied?: boolean;
  mime_type?: string;
  size?: number;
  code?: string;
}

export function legacyCopyActions(drive: () => DriveApi): Record<string, ActionDef> {
  return {
    'admin.copyLegacyFiles': {
      handler(ctx) {
        const u = ctx.user;
        if (!u || !isAdmin(u)) throw new ApiError('FORBIDDEN', 'Solo administración puede migrar archivos.');
        const folder = ctx.deps.props.get(EVIDENCE_FOLDER_PROP);
        if (!folder) throw new ApiError('INTERNAL_ERROR', `${EVIDENCE_FOLDER_PROP} no configurado.`);
        const ids = ctx.payload.drive_ids;
        if (!Array.isArray(ids) || ids.length === 0 || ids.length > LEGACY_COPY_MAX) {
          throw validation(`drive_ids debe ser una lista de 1 a ${LEGACY_COPY_MAX} ids`);
        }
        const d = drive();
        const results: LegacyCopyResult[] = ids.map((raw) => {
          const driveId = typeof raw === 'string' ? raw : String(raw);
          try {
            const { meta, copied } = copyIntoFolder(d, raw, folder);
            return { drive_id: driveId, ok: true, new_id: meta.id, copied, mime_type: meta.mimeType, size: meta.size };
          } catch (e) {
            if (e instanceof ApiError) return { drive_id: driveId, ok: false, code: e.code };
            throw e;
          }
        });
        const copied = results.filter((r) => r.copied).length;
        const failed = results.filter((r) => !r.ok).length;
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'admin.copyLegacyFiles', table: 'evidences', record_id: '', summary: `copiados=${copied} ya_estaban=${results.length - copied - failed} fallidos=${failed}` }]);
        return { ok: true, data: { results } };
      },
    },
  };
}
