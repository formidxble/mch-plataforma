/**
 * Reglas de los planes de apoyo (`plans`, docs/09): quién escribe qué y quién aprueba.
 *
 * - Edita el plan completo quien trabaja en su área (la vigente y la que quede), UTP con `libro.edit_fichas` y admin.
 * - Tipos con área fija: PAI y PACI son del equipo PIE; Decreto 67 es de UTP; convivencia, de su equipo.
 * - Quien tiene acciones asignadas (`actions[].responsable_id`) o figura en `participantes[]` solo actualiza lo suyo:
 *   estado y bitácora de sus acciones, y su propia valoración en la evaluación.
 * - Aprueba solo `libro.edit_fichas` o admin (con acceso al contenido); un cambio de fondo posterior anula la aprobación.
 */
import { validation } from '../../shared/errors';
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import { roleAreas } from '../../shared/rbac';

type Data = Record<string, unknown>;

/** Áreas admitidas por tipo; los tipos que no están aquí admiten cualquiera. */
export const PLAN_AREAS: Record<string, string[]> = {
  pai: ['pie'],
  paci: ['pie'],
  dec67: ['utp'],
  convivencia: ['convivencia', 'orientacion', 'inspectoria', 'direccion'],
};
export const PLAN_STATUSES = ['borrador', 'vigente', 'cerrado'];
export const PLAN_LEVELS = ['normal', 'area', 'restricted'];

const META = new Set(['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v', 'restricted']);
/** Campos de seguimiento: cambiarlos no anula la aprobación. */
const FOLLOW_UP = new Set(['evaluation', 'evaluacion_final', 'signatures', 'socializado_el', 'evidence_ids', 'status', 'approval', 'seguimiento', 'confidentiality', 'shared_with', 'participantes', 'cierre']);

const obj = (v: unknown): Data => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Data) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** JSON con claves ordenadas y sin vacíos, para comparar sin depender del orden en que las envía el cliente. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.entries(v as Data)
      .filter(([, x]) => x !== undefined && x !== null && x !== '')
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${canon(x)}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? '');
}

const content = (r: Data, skip: (k: string) => boolean): Data => Object.fromEntries(Object.entries(r).filter(([k]) => !META.has(k) && !skip(k)));
const steps = (r: Data) => list(r.actions).map((a) => (a && typeof a === 'object' ? obj(a) : { texto: a }));

export const canApprovePlan = (u: SessionClaims) => isAdmin(u) || hasPerm(u, 'libro.edit_fichas');

function fullEditor(u: SessionClaims, area: unknown): boolean {
  return canApprovePlan(u) || roleAreas(u.role).includes(typeof area === 'string' ? area : '');
}

/** Lo que cambia un participante, ¿se limita a sus acciones y a su valoración? */
function onlyOwnPart(u: SessionClaims, cur: Data, data: Data): boolean {
  const before = steps(cur);
  const after = steps(data);
  const mine = before.some((a) => a.responsable_id === u.sub) || list(cur.participantes).includes(u.sub);
  if (!mine || before.length !== after.length) return false;
  if (canon(content(cur, (k) => k === 'actions' || k === 'evaluation')) !== canon(content(data, (k) => k === 'actions' || k === 'evaluation'))) return false;
  const free = (a: Data) => (a.responsable_id === u.sub ? content(a, (k) => k === 'estado' || k === 'bitacora') : a);
  if (before.some((a, i) => canon(free(a)) !== canon(free(after[i]!)) || a.responsable_id !== after[i]!.responsable_id)) return false;
  const ev = list(cur.evaluation);
  const ev2 = list(data.evaluation);
  const others = (x: unknown) => {
    const { valores, ...rest } = obj(x);
    const { [u.sub]: _own, ...v } = obj(valores);
    return canon(typeof x === 'object' ? { ...rest, ...(Object.keys(v).length ? { valores: v } : {}) } : x);
  };
  return ev.length === ev2.length && ev.every((x, i) => others(x) === others(ev2[i]));
}

export function planAuthorize(u: SessionClaims, cur: Data | undefined, op: 'upsert' | 'delete', data: Data): boolean {
  if (op === 'delete') return !!cur && fullEditor(u, cur.area);
  if (!cur) return fullEditor(u, data.area);
  return (fullEditor(u, cur.area) && fullEditor(u, data.area)) || onlyOwnPart(u, cur, data);
}

export function preparePlan(u: SessionClaims, data: Data, cur: Data | undefined): Data {
  const out: Data = { ...data, author_id: cur ? (cur.author_id ?? null) : u.sub };
  const type = typeof out.type === 'string' ? out.type : '';
  const area = typeof out.area === 'string' ? out.area : '';
  const nuevo = !cur || cur.type !== out.type || cur.area !== out.area;
  if (nuevo && PLAN_AREAS[type] && !PLAN_AREAS[type].includes(area)) throw validation('El área no corresponde a este tipo de plan', { field: 'area' });
  if ((!cur || cur.status !== out.status) && !PLAN_STATUSES.includes(String(out.status ?? ''))) throw validation('Estado de plan inválido', { field: 'status' });
  if (out.confidentiality !== undefined && !PLAN_LEVELS.includes(String(out.confidentiality))) throw validation('confidentiality inválida');
  if (canApprovePlan(u)) {
    if (canon(out.approval) !== canon(cur?.approval) && out.approval) out.approval = { ...obj(out.approval), by: u.sub };
  } else {
    const same = !!cur && canon(fondo(cur)) === canon(fondo(out));
    if (same && cur!.approval) out.approval = cur!.approval;
    else delete out.approval;
  }
  return out;
}

/** Lo que se aprueba: todo menos el seguimiento (y, en las acciones, su avance). */
function fondo(r: Data): Data {
  return { ...content(r, (k) => FOLLOW_UP.has(k) || k === 'actions' || k === 'author_id'), actions: steps(r).map((a) => content(a, (k) => k === 'estado' || k === 'bitacora')) };
}
