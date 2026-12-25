/**
 * Administración exclusiva de API_CORE (docs/03 §2.5 y §2.7):
 * - `admin.audit`: lectura paginada de `DB_AUDIT_<AAAA>.audit_log`, de lo más reciente a lo más antiguo.
 * - `admin.accessSummary`: tabla `user_access_summary` (último ingreso, conteo, último rechazo).
 * - `files.quota` y `files.quotaCheck`: nivel de cuota de Drive; la verificación diaria avisa por correo a los admins.
 * - `admin.promoteStudents` y `admin.correctPromotion`: paso de curso al año nuevo (`promotion.ts`).
 */
import { columnLetter, quoteSheet } from '../../shared/a1';
import { quotaStatus, DEFAULT_THRESHOLDS, type StorageThresholds } from '../../shared/drive_v3';
import { ApiError, validation } from '../../shared/errors';
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { ActionContext, ActionDef } from '../../shared/router';
import { currentAuditBook, santiagoYear } from '../../shared/school_year';
import { bookPropertyKey } from '../../shared/schema';
import { ENGINE_LIMITS } from '../../shared/sheets_engine';
import type { CellValue, DriveApi, MailSender } from '../../shared/types';
import { readVariables } from './gestion';
import { promotionActions } from './promotion';

const MAX_PAGE = 500;

function requireAny(u: SessionClaims | null, perms: string[]): SessionClaims {
  if (!u || !(isAdmin(u) || perms.some((p) => hasPerm(u, p)))) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
  return u;
}

function auditBookId(ctx: Pick<ActionContext, 'deps' | 'schema'>, year?: number): string | null {
  const book = ctx.schema.books.DB_AUDIT;
  if (!book) return null;
  return year === undefined ? (currentAuditBook(ctx.deps.props, ctx.schema, ctx.deps.clock.now())?.id ?? null) : ctx.deps.props.get(bookPropertyKey(book, year));
}

function rowsToObjects(columns: string[], rows: CellValue[][]): Record<string, CellValue>[] {
  return rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? ''])));
}

/**
 * Actualiza `user_access_summary` tras un ingreso o rechazo de un usuario conocido. Bajo lock; nunca lanza.
 */
export function recordAccess(
  ctx: Pick<ActionContext, 'deps' | 'schema'>,
  entry: { userId: string; email: string; ok: boolean; reason?: string },
): void {
  try {
    const id = auditBookId(ctx);
    const table = ctx.schema.books.DB_AUDIT?.tables.user_access_summary;
    if (!id || !table) return;
    const cols = table.columns;
    const now = ctx.deps.clock.now();
    ctx.deps.lock.withLock(ENGINE_LIMITS.lockTimeoutMs, () => {
      const values = ctx.deps.sheets.batchGet(id, [quoteSheet('user_access_summary')])[0]?.values ?? [];
      const at = values.findIndex((r, i) => i > 0 && r[0] === entry.userId);
      const prev = at > 0 ? (values[at] as CellValue[]) : [];
      const get = (c: string) => prev[cols.indexOf(c)] ?? '';
      const row: Record<string, CellValue> = {
        user_id: entry.userId,
        email: entry.email,
        last_login_at: entry.ok ? now : get('last_login_at'),
        login_count: (Number(get('login_count')) || 0) + (entry.ok ? 1 : 0),
        last_failed_at: entry.ok ? get('last_failed_at') : now,
        last_failed_reason: entry.ok ? get('last_failed_reason') : (entry.reason ?? '').slice(0, 200),
        updated_at: now,
      };
      const out = cols.map((c) => row[c] ?? '');
      if (at > 0) {
        ctx.deps.sheets.batchUpdate(id, [{ range: `${quoteSheet('user_access_summary')}!A${at + 1}:${columnLetter(cols.length - 1)}${at + 1}`, values: [out] }]);
      } else {
        ctx.deps.sheets.append(id, `${quoteSheet('user_access_summary')}!A1`, [out]);
      }
    });
  } catch {
    /* el resumen es auxiliar: un fallo no impide ingresar */
  }
}

function thresholds(ctx: ActionContext): StorageThresholds {
  try {
    const t = readVariables(ctx).storage_thresholds as Partial<StorageThresholds> | undefined;
    if (t && typeof t.warn === 'number' && typeof t.block === 'number') return { warn: t.warn, block: t.block };
  } catch {
    /* sin DB_CORE: valores por defecto */
  }
  return DEFAULT_THRESHOLDS;
}

export function coreAdminActions(deps: { drive: () => DriveApi; mail: () => MailSender }): Record<string, ActionDef> {
  return {
    'admin.audit': {
      handler(ctx) {
        requireAny(ctx.user, ['core.audit']);
        const now = ctx.deps.clock.now();
        const year = ctx.payload.year ?? currentAuditBook(ctx.deps.props, ctx.schema, now)?.year ?? santiagoYear(now);
        if (!Number.isInteger(year)) throw validation('year inválido');
        const id = auditBookId(ctx, year as number);
        if (!id) throw validation(`No existe la bitácora del año ${String(year)}`);
        const offset = Number.isInteger(ctx.payload.offset) ? Math.max(0, ctx.payload.offset as number) : 0;
        const limit = Number.isInteger(ctx.payload.limit) ? Math.min(MAX_PAGE, Math.max(1, ctx.payload.limit as number)) : 100;
        const cols = ctx.schema.books.DB_AUDIT?.tables.audit_log?.columns ?? [];
        const grid = ctx.deps.sheets.getSheets(id).find((s) => s.title === 'audit_log');
        const total = Math.max(0, (grid?.rowCount ?? 1) - 1);
        const lastRow = total + 1 - offset;
        const firstRow = Math.max(2, lastRow - limit + 1);
        if (lastRow < 2) return { ok: true, data: { year, total, offset, rows: [] } };
        const range = `${quoteSheet('audit_log')}!A${firstRow}:${columnLetter(cols.length - 1)}${lastRow}`;
        const values = ctx.deps.sheets.batchGet(id, [range])[0]?.values ?? [];
        return { ok: true, data: { year, total, offset, rows: rowsToObjects(cols, values).reverse() } };
      },
    },

    'admin.accessSummary': {
      handler(ctx) {
        requireAny(ctx.user, ['core.audit']);
        const id = auditBookId(ctx);
        if (!id) throw validation('No existe la bitácora del año');
        const cols = ctx.schema.books.DB_AUDIT?.tables.user_access_summary?.columns ?? [];
        const values = ctx.deps.sheets.batchGet(id, [quoteSheet('user_access_summary')])[0]?.values ?? [];
        return { ok: true, data: { rows: rowsToObjects(cols, values.slice(1)) } };
      },
    },

    'files.quota': {
      handler(ctx) {
        requireAny(ctx.user, []);
        return { ok: true, data: quotaStatus(deps.drive().getQuota(), thresholds(ctx)) };
      },
    },

    /** Tarea diaria: si la cuota está en alerta o bloqueo, avisa a los admins activos (una vez por nivel y día). */
    'files.quotaCheck': {
      handler(ctx) {
        requireAny(ctx.user, []);
        const status = quotaStatus(deps.drive().getQuota(), thresholds(ctx));
        if (status.level === 'ok') return { ok: true, data: { ...status, notified: 0 } };
        const key = `QUOTA_ALERT_${status.level}`;
        const today = new Date(ctx.deps.clock.now() - 3 * 3_600_000).toISOString().slice(0, 10);
        if (ctx.deps.props.get(key) === today) return { ok: true, data: { ...status, notified: 0 } };
        const admins = (ctx.openBook('DB_CORE').sync({ sinceRev: 0, tables: ['users'] }).changes.users?.upserts ?? [])
          .filter((u) => u.role === 'admin' && u.status === 'active' && typeof u.email === 'string' && u.email !== '')
          .map((u) => u.email as string);
        const mail = deps.mail();
        if (admins.length > 0 && mail.remainingQuota() > 0) {
          const pct = status.ratio === null ? '?' : Math.round(status.ratio * 100);
          mail.send(
            admins,
            status.level === 'blocked' ? 'Plataforma MCH: subidas de archivos pausadas' : 'Plataforma MCH: almacenamiento de Drive en alerta',
            `El almacenamiento de Drive de la plataforma está al ${pct} %.\n` +
              (status.level === 'blocked' ? 'Las subidas de archivos quedaron pausadas; los registros de texto siguen funcionando.\n' : '') +
              'Revise el panel de Administración para liberar espacio.',
          );
        }
        ctx.deps.props.set(key, today);
        return { ok: true, data: { ...status, notified: admins.length } };
      },
    },

    ...promotionActions((u) => requireAny(u, ['core.year_close', 'core.imports'])),
  };
}
