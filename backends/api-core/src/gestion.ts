/**
 * Acciones de Gestión de API_CORE (docs/03 §2.6, docs/01 §5):
 * - `coverage.candidates`: candidatos para cubrir los bloques de un funcionario ausente (`core.gestion_edit`).
 * - `leave.resolve`: aprueba o rechaza una solicitud y, si se aprueba, crea la ausencia con el material
 *   de cada bloque en el mismo lote atómico (`core.gestion_edit`).
 * - `public.webFeed` (GET público): eventos `web` del calendario, solo campos públicos, en caché 20 min.
 */
import { ApiError, validation } from '../../shared/errors';
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { ActionContext, ActionDef, ApiSuccess } from '../../shared/router';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';
import { coverageCandidates, DEFAULT_COVERAGE_PRIORITY } from './coverage';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const WEBFEED_TTL_SECONDS = 20 * 60;
const WEBFEED_PAST_DAYS = 7;

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function requireGestion(u: SessionClaims | null): SessionClaims {
  if (!u || !(isAdmin(u) || hasPerm(u, 'core.gestion_edit'))) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
  return u;
}

export function readVariables(ctx: ActionContext): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const r of ctx.openBook('DB_CORE').sync({ sinceRev: 0, tables: ['variables'] }).changes.variables?.upserts ?? []) {
    out[r.id.replace(/^var_/, '')] = r.value;
  }
  return out;
}

function table(ctx: ActionContext, book: 'DB_CORE' | 'DB_GESTION', name: string, year?: unknown): HeadlessRecord[] {
  return ctx.openBook(book, year).sync({ sinceRev: 0, tables: [name] }).changes[name]?.upserts ?? [];
}

/** Como `table`, pero un año sin libro no aporta filas (p. ej. enero antes del cierre). */
function tableIfBook(ctx: ActionContext, name: string, year: number): HeadlessRecord[] {
  try {
    return table(ctx, 'DB_GESTION', name, year);
  } catch (err) {
    if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') return [];
    throw err;
  }
}

/**
 * Registros con fecha que pueden tocar `year`: quedan en el libro que estaba activo al registrarlos, así que se suman
 * el libro de ese año, el anterior y el activo. Con el mismo id manda el activo (la copia que continúa algo de un
 * libro cerrado) y luego el más reciente; `anulada` es lo que se eliminó después del cierre.
 */
function datedRows(ctx: ActionContext, name: string, year: number): HeadlessRecord[] {
  const active = ctx.activeYear();
  const byId = new Map<string, HeadlessRecord>();
  for (const y of new Set([active, year, year - 1])) for (const r of tableIfBook(ctx, name, y)) if (!byId.has(r.id)) byId.set(r.id, r);
  return [...byId.values()].filter((r) => r.anulada !== true);
}

/** Fecha de hoy en America/Santiago como `YYYY-MM-DD` (desfase −3 h; suficiente para filtrar por día). */
export function santiagoDate(nowMs: number): string {
  return new Date(nowMs - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function isWeb(v: unknown): boolean {
  return v === true || v === 'true' || v === 'TRUE' || v === 'SI' || v === 'Sí' || v === 'SÍ' || v === 1;
}

export function coreGestionActions(): Record<string, ActionDef> {
  return {
    'coverage.candidates': {
      handler(ctx) {
        requireGestion(ctx.user);
        const date = str(ctx.payload.date);
        const userId = str(ctx.payload.userId);
        if (!DATE_RE.test(date)) throw validation('date debe tener formato AAAA-MM-DD', { field: 'date' });
        if (!/^usr_[A-Za-z0-9_-]+$/.test(userId)) throw validation('userId inválido', { field: 'userId' });
        const year = Number(date.slice(0, 4));
        const vars = readVariables(ctx);
        const priority = Array.isArray(vars.coverage_priority) ? (vars.coverage_priority as unknown[]).filter((x): x is string => typeof x === 'string') : DEFAULT_COVERAGE_PRIORITY;
        const blocks = coverageCandidates({
          date,
          absentUserId: userId,
          users: table(ctx, 'DB_CORE', 'users'),
          blocks: tableIfBook(ctx, 'schedule_blocks', year),
          absences: datedRows(ctx, 'absences', year),
          priority,
        });
        return { ok: true, data: { date, userId, blocks } };
      },
    },

    'leave.resolve': {
      handler(ctx) {
        const u = requireGestion(ctx.user);
        const id = str(ctx.payload.id);
        const expectedRev = ctx.payload.expectedRev;
        const decision = ctx.payload.decision;
        if (!/^req_[A-Za-z0-9_-]+$/.test(id)) throw validation('id de solicitud inválido', { field: 'id' });
        if (!Number.isInteger(expectedRev) || (expectedRev as number) < 1) throw validation('expectedRev es obligatorio', { field: 'expectedRev' });
        if (decision !== 'aprobada' && decision !== 'rechazada') throw validation('decision debe ser aprobada o rechazada', { field: 'decision' });
        const resolution = str(ctx.payload.resolution).slice(0, 2000);
        const book = ctx.openBook('DB_GESTION', ctx.payload.year);
        const req = (book.sync({ sinceRev: 0, tables: ['leave_requests'] }).changes.leave_requests?.upserts ?? []).find((r) => r.id === id);
        if (!req) throw validation('La solicitud no existe', { id });
        if (req.rev !== expectedRev) {
          throw new ApiError('CONFLICT', 'El registro fue modificado por otro usuario. Actualice antes de guardar.', { id, serverRev: req.rev });
        }
        if (req.status !== 'pendiente') throw validation('La solicitud ya fue resuelta', { id, status: req.status });

        const absenceId = `abs_${id.slice(4)}`;
        const ops: MutateOp[] = [];
        const reqData: Record<string, unknown> = { ...req, status: decision, resolution, resolved_by: u.sub };
        if (decision === 'aprobada') {
          const mode = ctx.payload.replacementMode ?? 'blocks';
          if (mode !== 'blocks' && mode !== 'full_period' && mode !== 'none') throw validation('replacementMode inválido', { field: 'replacementMode' });
          const coverages = Array.isArray(ctx.payload.blockCoverages) ? (ctx.payload.blockCoverages as Record<string, unknown>[]) : [];
          const materials = new Map(
            (Array.isArray(req.block_materials) ? (req.block_materials as Record<string, unknown>[]) : []).map((m) => [str(m.block_id), m]),
          );
          ops.push({
            table: 'absences',
            op: 'upsert',
            id: absenceId,
            expectedRev: 0,
            data: {
              user_id: req.user_id,
              date_from: req.date_from,
              date_to: str(req.date_to) || req.date_from,
              kind: str(req.kind) || 'permiso',
              jornada: req.jornada ?? '',
              note: '',
              leave_request_id: id,
              replacement_mode: mode,
              replacement_user_id: mode === 'full_period' ? str(ctx.payload.replacementUserId) : '',
              block_coverages: coverages.map((c) => ({
                date: str(c.date),
                block_id: str(c.block_id),
                start: str(c.start),
                end: str(c.end),
                user_id: str(c.user_id),
                material: materials.get(str(c.block_id)) ?? null,
              })),
            },
          });
          reqData.absence_id = absenceId;
        }
        ops.unshift({ table: 'leave_requests', op: 'upsert', id, expectedRev: req.rev, data: reqData });
        const res = book.mutate(ops, { userId: u.sub });
        ctx.audit(
          res.results.map((r) => ({ user_id: u.sub, email: u.email, role: u.role, action: 'leave.resolve', table: r.table, record_id: r.id, summary: `${decision} rev=${r.rev}` })),
        );
        return { ok: true, rev: res.rev, data: { results: res.results } };
      },
    },
  };
}

export function coreGetActions(): Record<string, (ctx: ActionContext) => ApiSuccess> {
  return {
    'public.webFeed': (ctx) => {
      const year = ctx.activeYear();
      const key = `mch:webfeed:${year}`;
      const cached = ctx.deps.cache.get(key);
      if (cached) {
        try {
          return { ok: true, data: JSON.parse(cached) as unknown };
        } catch {
          /* caché corrupta: se recalcula */
        }
      }
      const from = santiagoDate(ctx.deps.clock.now() - WEBFEED_PAST_DAYS * 86_400_000);
      // Tras el cierre siguen a la vista los últimos días de diciembre y lo que ya estaba agendado para el año nuevo.
      const events = datedRows(ctx, 'calendar_events', year)
        .filter((e) => isWeb(e.web) && str(e.date) >= from)
        .map((e) => ({
          id: e.id,
          date: str(e.date),
          time: str(e.time),
          title: str(e.title),
          section: str(e.section),
          public_detail: str(e.public_detail),
        }))
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
      const data = { year, generatedAt: ctx.deps.clock.now(), events };
      ctx.deps.cache.put(key, JSON.stringify(data), WEBFEED_TTL_SECONDS);
      return { ok: true, data };
    },
  };
}
