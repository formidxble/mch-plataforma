/**
 * Reglas de las reuniones de curso y del consejo de promoción (`course_events` de tipo `reunion_lineal`,
 * `reunion_apoderados` y `consejo_evaluacion`), conectadas desde `policy.ts` y `actions.ts`:
 *
 * - Dirige quien la creó, admin o quien tiene `libro.edit_fichas`: cambia fecha, lugar, participantes y PIN, y la cierra.
 * - Quien figura en `participants[]` (con `libro.course_events` y el curso en su alcance) escribe solo el contenido
 *   (`summary` y `details`); el resto se conserva del registro vigente aunque el cliente envíe otra cosa.
 * - Una versión atrasada responde `CONFLICT` (409), para que el cliente una o recupere lo escrito.
 * - Cerrada (`closed_at`) no admite cambios, PIN ni asistencia; sus acuerdos solo cambian de cumplimiento. El cierre y la
 *   reapertura son acciones (`course.close`, `course.reopen`) con la hora del servidor; reabre solo `libro.edit_fichas`.
 * - `repitencia`: marcas directas de quién repite, sin consejo. Las escriben admin y UTP; el servidor sella quién y cuándo.
 */
import { ApiError, validation } from '../../shared/errors';
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { ActionContext, ActionDef } from '../../shared/router';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';

type Data = Record<string, unknown>;

export const REUNION_KINDS = new Set(['reunion_lineal', 'reunion_apoderados', 'consejo_evaluacion']);
const REPITENCIA = 'repitencia';
const MAX_PARTICIPANTS = 80;
/** Lo único que cambia en un acuerdo cuando su reunión ya se cerró. */
const CUMPLIMIENTO = new Set(['status', 'history', 'outcome', 'due_date', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);
/** Lo que un participante puede escribir. */
const CONTENIDO = ['summary', 'details'] as const;
/** Solo los escribe el servidor. */
const DEL_SERVIDOR = ['closed_at', 'closed_by', 'reopened'] as const;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Data => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Data) : {});
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export const esReunion = (r: Data | undefined): boolean => !!r && REUNION_KINDS.has(str(r.kind));
export const estaCerrada = (r: Data | undefined): boolean => !!r && Number(r.closed_at) > 0;
export const dirige = (u: SessionClaims, r: Data): boolean => isAdmin(u) || r.author_id === u.sub || hasPerm(u, 'libro.edit_fichas');

function participa(u: SessionClaims, r: Data): boolean {
  return Array.isArray(r.participants) && r.participants.some((p) => obj(p).user_id === u.sub);
}

function conflicto(op: MutateOp, cur: HeadlessRecord): ApiError {
  return new ApiError('CONFLICT', 'Otra persona guardó cambios en esta reunión. Actualice antes de guardar.', { id: op.id, serverRev: cur.rev, conflicts: [{ table: op.table, id: op.id, expectedRev: op.expectedRev, serverRev: cur.rev }] });
}

/**
 * Autoriza un cambio sobre una reunión existente. `undefined` = no es una reunión (siguen las reglas generales).
 * El permiso `libro.course_events` ya se comprobó.
 */
export function authorizeReunion(u: SessionClaims, op: MutateOp, cur: HeadlessRecord | undefined, inScope: boolean): boolean | undefined {
  if (op.table !== 'course_events') return undefined;
  if (op.op === 'upsert' && (cur ?? op.data)?.kind === REPITENCIA && !isAdmin(u) && !hasPerm(u, 'libro.edit_fichas')) return false;
  if (!cur || !(esReunion(cur) || cur.kind === REPITENCIA)) return undefined;
  if (!isAdmin(u) && !inScope) return false;
  const manda = dirige(u, cur);
  if (!manda && !(op.op === 'upsert' && participa(u, cur))) return false;
  if (cur.rev !== op.expectedRev) throw conflicto(op, cur);
  if (estaCerrada(cur)) throw new ApiError('FORBIDDEN', 'La reunión está cerrada: solo se puede registrar el cumplimiento de sus acuerdos.');
  return true;
}

/** Acuerdos de una reunión cerrada: ni nuevos ni eliminados; solo cambia su cumplimiento. */
export function authorizeAcuerdo(op: MutateOp, cur: HeadlessRecord | undefined, reunion: (id: string) => HeadlessRecord | undefined): boolean {
  if (op.table !== 'agreements') return true;
  const cerrada = (id: string) => id.startsWith('cev_') && estaCerrada(reunion(id));
  const next = op.op === 'delete' ? undefined : (op.data ?? {});
  if (![str(cur?.event_id), str(next?.event_id)].some(cerrada)) return true;
  if (!cur || !next) return false;
  if (!same(cur.due_date, next.due_date) && next.status !== 'reprogramado') return false;
  return [...new Set([...Object.keys(cur), ...Object.keys(next)])].every((k) => CUMPLIMIENTO.has(k) || same(cur[k], next[k]));
}

function participantes(v: unknown): Data[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_PARTICIPANTS) throw validation(`participants admite hasta ${MAX_PARTICIPANTS} personas`, { field: 'participants' });
  const seen = new Set<string>();
  const out: Data[] = [];
  for (const raw of v) {
    // Un identificador suelto también vale: así los guardaban los registros anteriores.
    const p = typeof raw === 'string' ? { user_id: raw } : obj(raw);
    const user = str(p.user_id);
    const nombre = str(p.nombre).trim().slice(0, 120);
    if (user && !/^usr_[A-Za-z0-9_-]{1,80}$/.test(user)) throw validation('participants: user_id inválido', { field: 'participants' });
    if (!user && !nombre) throw validation('participants: falta la persona', { field: 'participants' });
    const key = user || `nombre:${nombre.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...(user ? { user_id: user } : { externo: true }), nombre, cargo: str(p.cargo).trim().slice(0, 120) });
  }
  return out;
}

/** Quién escribió cada bloque por última vez, sellado por el servidor. */
function sellarBloques(u: SessionClaims, data: Data, cur: Data | undefined, now: number): Data {
  const details = obj(data.details);
  if (!details.bloques) return details;
  const antes = obj(obj(cur?.details).bloques);
  const por = { ...obj(obj(cur?.details).bloques_por) };
  for (const [k, v] of Object.entries(obj(details.bloques))) if (!same(v ?? '', antes[k] ?? '')) por[k] = { by: u.sub, at: now };
  return { ...details, bloques_por: por };
}

/** Marcas de repitencia: valida cada una y sella quién y cuándo la puso o la cambió. */
function prepareRepitencia(u: SessionClaims, data: Data, cur: HeadlessRecord | undefined, now: number): Data {
  const antes = new Map((Array.isArray(obj(cur?.details).casos) ? (obj(cur?.details).casos as unknown[]) : []).map((c) => [str(obj(c).student_id), obj(c)]));
  const casos = obj(data.details).casos;
  if (!Array.isArray(casos)) throw validation('Falta la lista de estudiantes', { field: 'details.casos' });
  const next = new Map<string, Data>();
  for (const raw of casos) {
    const c = { student_id: str(obj(raw).student_id), resolucion: str(obj(raw).resolucion), texto: str(obj(raw).texto).trim().slice(0, 2000) };
    if (!c.student_id || PENDIENTE(c)) throw validation('Marca de repitencia inválida', { field: 'details.casos' });
    const a = antes.get(c.student_id);
    const igual = a && a.resolucion === c.resolucion && str(a.texto) === c.texto;
    next.set(c.student_id, { ...c, by: igual ? a.by : u.sub, at: igual ? a.at : now });
  }
  const fijos = cur ? Object.fromEntries(['kind', 'area', 'course_id', 'anio'].map((f) => [f, cur[f]])) : {};
  return { ...data, ...fijos, details: { casos: [...next.values()] } };
}

/** Datos definitivos de una reunión (alta o cambio ya autorizado). Devuelve `data` igual si no es una reunión. */
export function prepareReunion(u: SessionClaims, data: Data, cur: HeadlessRecord | undefined, now: number = Date.now()): Data {
  if ((cur ?? data).kind === REPITENCIA) return prepareRepitencia(u, data, cur, now);
  if (!esReunion(cur ?? data)) return data;
  let out: Data = { ...data };
  if (cur) {
    if (!same(cur.closed_at, data.closed_at)) throw validation('La reunión se cierra con course.close', { field: 'closed_at' });
    if (dirige(u, cur)) for (const f of ['kind', 'area', 'course_id', 'scope_type', 'scope_id']) out[f] = cur[f];
    else out = { ...cur, ...Object.fromEntries(CONTENIDO.filter((f) => data[f] !== undefined).map((f) => [f, data[f]])) };
  }
  for (const f of DEL_SERVIDOR) {
    if (cur && cur[f] !== undefined) out[f] = cur[f];
    else delete out[f];
  }
  if (out.participants !== undefined) out.participants = participantes(out.participants);
  out.details = sellarBloques(u, out, cur, now);
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

const PENDIENTE = (c: unknown) => !['promueve', 'repite'].includes(str(obj(c).resolucion));

export function assertAbierta(ev: Data): void {
  if (estaCerrada(ev)) throw new ApiError('FORBIDDEN', 'La reunión está cerrada.');
}

export function reunionActions(find: (ctx: ActionContext, id: string) => HeadlessRecord, courseOf: (r: Data) => string): Record<string, ActionDef> {
  const cargar = (ctx: ActionContext): { u: SessionClaims; ev: HeadlessRecord } => {
    const u = ctx.user as SessionClaims;
    const ev = find(ctx, str(ctx.payload.eventId));
    if (!esReunion(ev)) throw validation('El registro no es una reunión', { field: 'eventId' });
    if (!isAdmin(u) && !(hasPerm(u, 'libro.course_events') && (u.courses.includes('*') || u.courses.includes(courseOf(ev))))) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
    return { u, ev };
  };
  const vigente = (ctx: ActionContext, ev: HeadlessRecord): void => {
    if (!Number.isInteger(ctx.payload.expectedRev)) throw validation('expectedRev es obligatorio', { field: 'expectedRev' });
    if (ctx.payload.expectedRev !== ev.rev) throw conflicto({ table: 'course_events', op: 'upsert', id: ev.id, expectedRev: ctx.payload.expectedRev as number }, ev);
  };
  const guardar = (ctx: ActionContext, u: SessionClaims, ev: HeadlessRecord, data: Data, action: string) => {
    const res = ctx.openBook('DB_LIBRO').mutate([{ table: 'course_events', op: 'upsert', id: ev.id, expectedRev: ev.rev, data }], { userId: u.sub });
    ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action, table: 'course_events', record_id: ev.id, summary: '' }]);
    const { pin_hash: _pin, ...record } = (res.results[0]?.record ?? { ...data, id: ev.id, rev: res.rev }) as HeadlessRecord;
    return { ok: true as const, rev: res.rev, data: { record } };
  };
  return {
    'course.close': {
      handler(ctx) {
        const { u, ev } = cargar(ctx);
        if (!dirige(u, ev)) throw new ApiError('FORBIDDEN', 'Solo cierra la reunión quien la dirige.');
        vigente(ctx, ev);
        assertAbierta(ev);
        const casos = obj(ev.details).casos;
        const faltan = ev.kind === 'consejo_evaluacion' && Array.isArray(casos) ? casos.filter(PENDIENTE).length : 0;
        if (faltan) throw validation(`Falta la resolución de ${faltan} ${faltan === 1 ? 'estudiante' : 'estudiantes'}`, { faltan });
        // El PIN deja de servir al cerrar.
        const { pin_hash: _pin, pin_expires_at: _exp, ...rest } = ev;
        return guardar(ctx, u, ev, { ...rest, status: 'cerrada', closed_at: ctx.deps.clock.now(), closed_by: u.sub }, 'course.close');
      },
    },
    'course.reopen': {
      handler(ctx) {
        const { u, ev } = cargar(ctx);
        if (!isAdmin(u) && !hasPerm(u, 'libro.edit_fichas')) throw new ApiError('FORBIDDEN', 'Solo UTP o administración reabre una reunión cerrada.');
        vigente(ctx, ev);
        if (!estaCerrada(ev)) throw validation('La reunión no está cerrada');
        const reason = str(ctx.payload.reason).trim().slice(0, 300);
        if (!reason) throw validation('Indique el motivo', { field: 'reason' });
        const { closed_at, closed_by, ...rest } = ev;
        const reopened = [...(Array.isArray(ev.reopened) ? ev.reopened : []), { at: ctx.deps.clock.now(), by: u.sub, reason, closed_at, closed_by }].slice(-20);
        return guardar(ctx, u, ev, { ...rest, status: 'registrado', reopened }, 'course.reopen');
      },
    },
  };
}
