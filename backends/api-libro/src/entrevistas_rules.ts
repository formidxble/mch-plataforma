/**
 * Acceso a registros reservados (docs/05 §3, docs/09): quien ve un registro redactado puede pedirlo y solo su autor o
 * quien tiene `libro.protocolos` decide. Aceptar agrega a la persona a `shared_with` del registro y de sus adjuntos.
 *
 * Las solicitudes viven en el propio registro (`access_requests`): las escribe solo el servidor, las ven quienes pueden
 * decidir, y quien pide recibe únicamente el estado de la suya (`solicitud`) junto al redactado.
 */
import { ApiError, validation } from '../../shared/errors';
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { ActionContext, ActionDef } from '../../shared/router';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';

export type Access = 'full' | 'redacted' | 'none';
type Rec = Record<string, unknown>;

interface Solicitud {
  user_id: string;
  motivo: string;
  at: number;
  estado: 'pendiente' | 'compartida' | 'rechazada';
  by?: string;
  resuelta_at?: number;
}

const MAX_SOLICITUDES = 40;
const MAX_COMPARTIDOS = 20;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const solicitudes = (r: Rec): Solicitud[] => (Array.isArray(r.access_requests) ? (r.access_requests as Solicitud[]) : []);
const compartidos = (r: Rec): string[] => (Array.isArray(r.shared_with) ? r.shared_with.filter((x): x is string => typeof x === 'string') : []);
const nivel = (r: Rec) => str(r.confidentiality) || 'normal';

/** Solo el autor o quien accede a todo lo reservado decide con quién se comparte (ser admin no basta). */
export const puedeCompartir = (u: SessionClaims, r: Rec): boolean => r.author_id === u.sub || u.perms.includes('libro.protocolos');

/** Registro completo: las solicitudes solo van a quien puede decidir. */
export function sinSolicitudes(u: SessionClaims, r: HeadlessRecord): HeadlessRecord {
  if (r.access_requests === undefined || puedeCompartir(u, r)) return r;
  const { access_requests: _s, ...rest } = r;
  return rest as HeadlessRecord;
}

/** Redactado: agrega el estado de la solicitud de esta persona, si la hizo. */
export function conMiSolicitud(u: SessionClaims, r: HeadlessRecord, out: HeadlessRecord): HeadlessRecord {
  const mia = solicitudes(r).find((s) => s.user_id === u.sub);
  return mia ? ({ ...out, solicitud: mia.estado } as HeadlessRecord) : out;
}

/** En `mutate`: las solicitudes no se escriben desde el cliente y lo ya reservado no lo reabre ni comparte otra persona. */
export function sellarCompartir(u: SessionClaims, data: Rec, cur: HeadlessRecord | undefined): void {
  if (cur && solicitudes(cur).length) data.access_requests = cur.access_requests;
  else delete data.access_requests;
  delete data.solicitud;
  if (!cur || nivel(cur) === 'normal' || puedeCompartir(u, cur)) return;
  const igual = JSON.stringify(compartidos(cur).sort()) === JSON.stringify(compartidos(data).sort());
  if (!igual || nivel(data) !== nivel(cur)) throw new ApiError('FORBIDDEN', 'Solo quien registró puede cambiar con quién se comparte.');
}

/** Reintenta una vez si otra persona guardó entremedio. */
function conReintento<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (!(err instanceof ApiError && err.code === 'CONFLICT')) throw err;
    return fn();
  }
}

export function accesoActions(access: (u: SessionClaims, r: Rec) => Access): Record<string, ActionDef> {
  const leer = (ctx: ActionContext) => {
    const u = ctx.user as SessionClaims;
    const id = str(ctx.payload.id);
    if (!/^sev_[A-Za-z0-9_-]+$/.test(id)) throw validation('id inválido (sev_…)', { field: 'id' });
    const { changes } = ctx.openBook('DB_LIBRO').sync({ sinceRev: 0, tables: ['student_events', 'evidences', 'agreements'] });
    const ev = (changes.student_events?.upserts ?? []).find((r) => r.id === id);
    const visible = !!ev && hasPerm(u, 'libro.view_fichas') && (isAdmin(u) || u.courses.includes('*') || u.courses.includes(str(ev.course_id)));
    if (!ev || !visible || access(u, ev) === 'none') throw validation('El registro no existe', { id });
    return {
      u,
      ev,
      adjuntos: (changes.evidences?.upserts ?? []).filter((e) => e.event_id === id && nivel(e) !== 'normal'),
      acuerdos: (changes.agreements?.upserts ?? []).filter((a) => a.event_id === id),
    };
  };
  const guardar = (ctx: ActionContext, u: SessionClaims, ops: MutateOp[], action: string, summary: string) => {
    const res = ctx.openBook('DB_LIBRO').mutate(ops, { userId: u.sub });
    ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action, table: 'student_events', record_id: ops[0]!.id, summary }]);
    return res.rev;
  };

  return {
    'event.requestAccess': {
      handler: (ctx) =>
        conReintento(() => {
          const { u, ev } = leer(ctx);
          const motivo = str(ctx.payload.motivo).trim();
          if (motivo.length < 5 || motivo.length > 500) throw validation('Indique el motivo (entre 5 y 500 caracteres)', { field: 'motivo' });
          if (access(u, ev) === 'full') return { ok: true, data: { estado: 'compartida' } };
          const lista = solicitudes(ev);
          if (lista.some((s) => s.user_id === u.sub && s.estado === 'pendiente')) return { ok: true, data: { estado: 'pendiente' } };
          const otras = lista.filter((s) => s.user_id !== u.sub);
          if (otras.length >= MAX_SOLICITUDES) throw validation('Este registro ya tiene demasiadas solicitudes');
          const data = { ...ev, access_requests: [...otras, { user_id: u.sub, motivo, at: ctx.deps.clock.now(), estado: 'pendiente' }] };
          const rev = guardar(ctx, u, [{ table: 'student_events', op: 'upsert', id: ev.id, expectedRev: ev.rev, data }], 'event.requestAccess', '');
          return { ok: true, rev, data: { estado: 'pendiente' } };
        }),
    },

    'event.setAccess': {
      handler: (ctx) =>
        conReintento(() => {
          const { u, ev, adjuntos, acuerdos } = leer(ctx);
          const persona = str(ctx.payload.user_id);
          const allow = ctx.payload.allow;
          if (!puedeCompartir(u, ev)) throw new ApiError('FORBIDDEN', 'Solo quien registró puede compartirlo.');
          if (!/^usr_[A-Za-z0-9_-]{1,80}$/.test(persona) || persona === ev.author_id) throw validation('user_id inválido', { field: 'user_id' });
          if (typeof allow !== 'boolean') throw validation('allow debe ser verdadero o falso', { field: 'allow' });
          if (nivel(ev) === 'normal') throw validation('El registro no es reservado');
          const cambiar = (r: Rec) => {
            const resto = compartidos(r).filter((x) => x !== persona);
            return allow ? [...resto, persona] : resto;
          };
          if (cambiar(ev).length > MAX_COMPARTIDOS) throw validation(`Se puede compartir con hasta ${MAX_COMPARTIDOS} personas`);
          const access_requests = solicitudes(ev).map((s) => (s.user_id === persona ? { ...s, estado: allow ? 'compartida' : 'rechazada', by: u.sub, resuelta_at: ctx.deps.clock.now() } : s));
          const ops: MutateOp[] = [{ table: 'student_events', op: 'upsert', id: ev.id, expectedRev: ev.rev, data: { ...ev, shared_with: cambiar(ev), ...(access_requests.length ? { access_requests } : {}) } }];
          for (const a of adjuntos) ops.push({ table: 'evidences', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...a, shared_with: cambiar(a) } });
          // Los acuerdos heredan la reserva: se vuelven a guardar para que el delta los entregue (o los retire) junto con el registro.
          for (const a of acuerdos) ops.push({ table: 'agreements', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...a } });
          const rev = guardar(ctx, u, ops, 'event.setAccess', `${allow ? 'comparte' : 'quita'}=${persona}`);
          return { ok: true, rev, data: { shared_with: cambiar(ev) } };
        }),
    },
  };
}
