/**
 * Planes de apoyo y de curso (`plans`, docs/09): tipos, lectura tolerante de lo migrado, qué falta, qué vence y vista PIE
 * por curso. Quién escribe, quién aprueba y qué ve cada uno lo decide el servidor (`plan_rules.ts`, `policy.ts`); aquí se
 * usan las mismas reglas solo para mostrar o no los botones.
 */
import { PLAN_AREAS } from '../../../../backends/api-libro/src/plan_rules';
import { roleAreas } from '../../../../backends/shared/rbac';
import { addDays, formatDate } from './dates';
import { documentosDe, estudiantesDe, vigentes } from './libroDocumentos';
import type { SessionUser } from './session';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

type User = Pick<SessionUser, 'id' | 'role' | 'perms'>;

export type TipoPlanId = 'apoyo' | 'pai' | 'paci' | 'dec67' | 'convivencia' | 'curso';

export interface TipoPlan {
  id: TipoPlanId;
  label: string;
  corto: string;
  /** Textos propios del tipo (`details`). */
  campos: { key: string; label: string }[];
  /** Columnas de la tabla por asignatura (`details.asignaturas`), si el tipo la usa. */
  asignaturas?: { key: string; label: string }[];
  firmas: string[];
  criterios: string[];
}

export const TIPOS_PLAN: TipoPlan[] = [
  {
    id: 'apoyo',
    label: 'Plan de apoyo individual',
    corto: 'Apoyo',
    campos: [
      { key: 'fortalezas', label: 'Fortalezas' },
      { key: 'necesidades', label: 'Necesidades de apoyo' },
      { key: 'redes', label: 'Redes de apoyo' },
    ],
    firmas: ['Apoderado(a)', 'Profesor(a) jefe', 'Responsable del plan'],
    criterios: ['Se realizaron las acciones comprometidas', 'El estudiante avanzó hacia el objetivo', 'La familia participó en el proceso'],
  },
  {
    id: 'pai',
    label: 'Plan de apoyo individual PIE (PAI)',
    corto: 'PAI',
    campos: [
      { key: 'fortalezas', label: 'Fortalezas y preferencias' },
      { key: 'necesidades', label: 'Barreras y necesidades de apoyo' },
      { key: 'adecuaciones_acceso', label: 'Adecuaciones de acceso' },
      { key: 'apoyos_especializados', label: 'Apoyos especializados (profesional, frecuencia y lugar)' },
      { key: 'trabajo_colaborativo', label: 'Trabajo colaborativo con el aula' },
    ],
    asignaturas: [
      { key: 'apoyo', label: 'Apoyo en la asignatura' },
      { key: 'evaluacion', label: 'Evaluación diversificada' },
    ],
    firmas: ['Apoderado(a)', 'Educador(a) diferencial', 'Profesor(a) jefe', 'Coordinador(a) PIE'],
    criterios: ['Los apoyos se entregaron con la frecuencia prevista', 'El estudiante avanzó hacia el objetivo', 'Las adecuaciones se aplicaron en el aula', 'La familia participó en el proceso'],
  },
  {
    id: 'paci',
    label: 'Plan de adecuaciones curriculares individualizadas (PACI)',
    corto: 'PACI',
    campos: [
      { key: 'fortalezas', label: 'Fortalezas y preferencias' },
      { key: 'necesidades', label: 'Barreras y necesidades de apoyo' },
      { key: 'adecuaciones_acceso', label: 'Adecuaciones de acceso' },
      { key: 'criterios_promocion', label: 'Criterios de evaluación y promoción' },
      { key: 'trabajo_colaborativo', label: 'Trabajo colaborativo con el aula' },
    ],
    asignaturas: [
      { key: 'objetivos', label: 'Objetivos adecuados' },
      { key: 'apoyo', label: 'Adecuación y estrategia' },
      { key: 'evaluacion', label: 'Evaluación' },
    ],
    firmas: ['Apoderado(a)', 'Educador(a) diferencial', 'Profesor(a) jefe', 'Jefe(a) de UTP'],
    criterios: ['Se logró lo definido en los objetivos adecuados', 'Las adecuaciones se aplicaron en el aula', 'La evaluación consideró las adecuaciones', 'La familia participó en el proceso'],
  },
  {
    id: 'dec67',
    label: 'Plan de acompañamiento por riesgo de repitencia (Decreto 67)',
    corto: 'Decreto 67',
    campos: [
      { key: 'situacion', label: 'Situación académica y de asistencia' },
      { key: 'causas', label: 'Factores que explican la situación' },
      { key: 'compromiso_familia', label: 'Compromisos de la familia y del estudiante' },
    ],
    asignaturas: [
      { key: 'nota', label: 'Promedio' },
      { key: 'apoyo', label: 'Apoyo pedagógico' },
      { key: 'evaluacion', label: 'Evaluaciones y plazos' },
    ],
    firmas: ['Apoderado(a)', 'Estudiante', 'Profesor(a) jefe', 'Jefe(a) de UTP'],
    criterios: ['Se entregaron los apoyos en las asignaturas señaladas', 'El rendimiento mejoró', 'La asistencia permite la promoción', 'La familia cumplió sus compromisos'],
  },
  {
    id: 'convivencia',
    label: 'Plan de acompañamiento de convivencia',
    corto: 'Convivencia',
    campos: [
      { key: 'situacion', label: 'Situación que motiva el plan' },
      { key: 'fortalezas', label: 'Factores protectores' },
      { key: 'medidas', label: 'Medidas formativas y de apoyo' },
      { key: 'redes', label: 'Redes de apoyo' },
    ],
    firmas: ['Apoderado(a)', 'Estudiante', 'Profesor(a) jefe', 'Convivencia educativa'],
    criterios: ['Se aplicaron las medidas formativas', 'La situación que motivó el plan mejoró', 'La familia participó en el proceso'],
  },
  {
    id: 'curso',
    label: 'Plan de curso',
    corto: 'Curso',
    campos: [
      { key: 'fortalezas', label: 'Fortalezas del curso' },
      { key: 'necesidades', label: 'Necesidades detectadas' },
      { key: 'justificacion', label: 'Fundamento normativo' },
      { key: 'redes', label: 'Redes de apoyo' },
    ],
    firmas: ['Profesor(a) jefe', 'Jefe(a) de UTP'],
    criterios: ['Se realizaron las acciones comprometidas', 'El curso avanzó hacia el objetivo', 'Participó el equipo del curso'],
  },
];
export const TIPO_PLAN = Object.fromEntries(TIPOS_PLAN.map((t) => [t.id, t])) as Record<TipoPlanId, TipoPlan>;

export type EstadoPlan = 'borrador' | 'vigente' | 'cerrado';
export const ESTADOS_PLAN: { value: EstadoPlan; label: string }[] = [
  { value: 'borrador', label: 'Borrador' },
  { value: 'vigente', label: 'Vigente' },
  { value: 'cerrado', label: 'Cerrado' },
];

export type EstadoAccion = 'pendiente' | 'en_proceso' | 'cumplida' | 'no_cumplida';
export const ESTADOS_ACCION: { value: EstadoAccion; label: string }[] = [
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'en_proceso', label: 'En proceso' },
  { value: 'cumplida', label: 'Cumplida' },
  { value: 'no_cumplida', label: 'No cumplida' },
];

export const NIVELES_LOGRO: { value: string; label: string }[] = [
  { value: 'logrado', label: 'Logrado' },
  { value: 'en_desarrollo', label: 'En desarrollo' },
  { value: 'no_logrado', label: 'No logrado' },
  { value: 'no_observado', label: 'No observado' },
];
export const ESCALA: { value: number; label: string }[] = [
  { value: 1, label: 'Nada' },
  { value: 2, label: 'Poco' },
  { value: 3, label: 'Parcial' },
  { value: 4, label: 'Bastante' },
  { value: 5, label: 'Totalmente' },
];

export interface Accion {
  texto: string;
  indicador: string;
  responsable_id: string;
  responsable: string;
  plazo: string;
  estado: EstadoAccion;
  bitacora: { fecha: string; texto: string }[];
}
export interface Criterio {
  criterio: string;
  /** Valoración 1–5 por funcionario. */
  valores: Record<string, number>;
}
export interface PlanDatos {
  type: TipoPlanId;
  area: string;
  responsible_id: string;
  status: EstadoPlan;
  objective: string;
  desde: string;
  hasta: string;
  details: Record<string, string>;
  asignaturas: Record<string, string>[];
  actions: Accion[];
  strategies: string[];
  seguimiento: { fecha: string; asignatura: string; nivel: string; observacion: string }[];
  evaluation: Criterio[];
  evaluacion_final: string;
  signatures: { cargo: string; nombre: string; fecha: string }[];
  approval: { estado: string; nombre: string; fecha: string; nota: string; by: string } | null;
  socializado_el: string;
  confidentiality: 'normal' | 'area' | 'restricted';
  /** Equipo del plan: lo ve aunque sea reservado y valora su evaluación (los responsables de acciones, también). */
  participantes: string[];
  evidence_ids: string[];
}

/** Tipo de un plan, incluidos los de la plataforma anterior (texto libre). */
export function tipoPlan(p: Rec): TipoPlanId {
  const t = s(p.type).toLowerCase();
  let id: TipoPlanId;
  if (TIPOS_PLAN.some((x) => x.id === t)) id = t as TipoPlanId;
  else if (p.scope_type === 'course') id = 'curso';
  else if (/paci|^pie$/.test(t)) id = 'paci';
  else if (/\bpai\b/.test(t)) id = 'pai';
  else if (/67|repitencia|acad[eé]mico/.test(t)) id = 'dec67';
  else if (/convivencia|asistencia/.test(t)) id = 'convivencia';
  else id = 'apoyo';
  // Un tipo antiguo guardado en otra área se trata como plan de apoyo: el servidor exige el área de cada tipo.
  const areas = PLAN_AREAS[id];
  return id !== t && areas && !areas.includes(s(p.area)) ? 'apoyo' : id;
}
/** Rótulo del plan: el de su tipo, o el texto que traía de la plataforma anterior. */
export const nombrePlan = (p: Rec): string => (p.restricted === true ? 'Plan reservado' : s(p.type_label) ? s(p.type_label) : TIPOS_PLAN.some((t) => t.id === p.type) || !s(p.type) || ['pie', 'academico'].includes(s(p.type)) ? TIPO_PLAN[tipoPlan(p)].label : s(p.type));
export const estadoPlan = (p: Rec): EstadoPlan => (p.status === 'borrador' ? 'borrador' : /cerrad|finaliz/i.test(s(p.status)) ? 'cerrado' : 'vigente');

/** Se edita como texto; lo demás de `details` (estructuras de la plataforma anterior) se conserva y solo se muestra. */
const esTexto = (v: unknown) => typeof v === 'string' || typeof v === 'number' || (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string'));

export function leerPlan(p: Rec): PlanDatos {
  const type = tipoPlan(p);
  const { asignaturas, ...textos } = obj(p.details);
  const ap = p.approval ? obj(p.approval) : null;
  return {
    type,
    area: s(p.area),
    responsible_id: s(p.responsible_id),
    status: estadoPlan(p),
    objective: s(p.objective),
    desde: s(p.desde) || s(p.date),
    hasta: s(p.hasta),
    details: Object.fromEntries(Object.entries(textos).flatMap(([k, v]) => (esTexto(v) ? [[k, Array.isArray(v) ? v.join('\n') : s(v)]] : []))),
    asignaturas: (typeof asignaturas === 'string' ? asignaturas.split(/[,;\n]/).map((n) => ({ nombre: n.trim() })).filter((n) => n.nombre) : arr(asignaturas)).map((a) => Object.fromEntries(Object.entries(obj(a)).map(([k, v]) => [k, s(v)]))),
    actions: arr(p.actions).map((a) => {
      const x = typeof a === 'string' ? { texto: a } : obj(a);
      // Se conservan los demás campos (`ambito`, `estrategia`…).
      return {
        ...x,
        texto: s(x.texto),
        indicador: s(x.indicador),
        responsable_id: s(x.responsable_id),
        responsable: s(x.responsable),
        plazo: s(x.plazo),
        estado: ESTADOS_ACCION.some((e) => e.value === x.estado) ? (x.estado as EstadoAccion) : 'pendiente',
        bitacora: arr(x.bitacora).map((b) => ({ fecha: s(obj(b).fecha), texto: s(obj(b).texto) })),
      };
    }),
    strategies: arr(p.strategies).map((x) => (typeof x === 'string' ? x : s(obj(x).texto) || s(obj(x).descripcion))).filter(Boolean),
    seguimiento: arr(p.seguimiento).map((x) => ({ fecha: s(obj(x).fecha), asignatura: s(obj(x).asignatura), nivel: s(obj(x).nivel), observacion: s(obj(x).observacion) })),
    evaluation: arr(p.evaluation)
      .map((x) => (typeof x === 'string' ? { criterio: x, valores: {} } : { criterio: s(obj(x).criterio), valores: Object.fromEntries(Object.entries(obj(obj(x).valores)).filter((v): v is [string, number] => typeof v[1] === 'number' && v[1] >= 1 && v[1] <= 5)) }))
      .filter((x) => x.criterio),
    evaluacion_final: s(p.evaluacion_final),
    signatures: arr(p.signatures)
      .filter((x) => obj(x).incluir !== false)
      .map((x) => ({ ...obj(x), cargo: s(obj(x).cargo), nombre: s(obj(x).nombre), fecha: s(obj(x).fecha) })),
    approval: ap ? { estado: s(ap.estado), nombre: s(ap.nombre), fecha: s(ap.fecha), nota: s(ap.nota), by: s(ap.by) } : null,
    socializado_el: s(p.socializado_el),
    confidentiality: p.confidentiality === 'area' || p.confidentiality === 'restricted' ? p.confidentiality : 'normal',
    participantes: [...new Set([...arr(p.participantes), ...arr(p.shared_with)])].filter((x): x is string => typeof x === 'string' && !arr(p.actions).some((a) => obj(a).responsable_id === x)),
    evidence_ids: arr(p.evidence_ids).filter((x): x is string => typeof x === 'string'),
  };
}

// ---------- Permisos (espejo del servidor) ----------

/** Los planes PIE y de convivencia nunca quedan abiertos a todo el curso (`planLevel` del servidor)… */
export const planSensible = (area: string) => area === 'pie' || area === 'convivencia';
/** …salvo el PAI y el PACI, que los leen quienes ven el curso mientras no se marquen «Reservado» (`planAccess` del servidor). */
export const planDeAula = (type: string) => type === 'pai' || type === 'paci';

const edita = (u: User) => u.role === 'admin' || u.perms.includes('libro.edit_fichas');
export const puedeAprobar = edita;

/** Área con la que el usuario escribiría un plan de este tipo; vacío si no puede. */
export function areaPlan(u: User, type: TipoPlanId): string {
  if (!edita(u) && !u.perms.includes('libro.create_events')) return '';
  const propias = roleAreas(u.role);
  const admitidas = PLAN_AREAS[type];
  const mia = propias.find((a) => !admitidas || admitidas.includes(a));
  return mia ?? (edita(u) ? (admitidas?.[0] ?? 'utp') : '');
}
export const tiposPosibles = (u: User, scope: 'student' | 'course'): TipoPlan[] => TIPOS_PLAN.filter((t) => (t.id === 'curso') === (scope === 'course') && areaPlan(u, t.id));

export function puedeEditarPlan(u: User, p: Rec): boolean {
  return p.restricted !== true && (edita(u) || (u.perms.includes('libro.create_events') && roleAreas(u.role).includes(s(p.area))));
}
/** Sin editar el plan, puede actualizar sus propias acciones y su valoración. */
export const participaEnPlan = (u: User, p: Rec): boolean => p.restricted !== true && u.perms.includes('libro.create_events') && (arr(p.actions).some((a) => obj(a).responsable_id === u.id) || arr(p.participantes).includes(u.id));

// ---------- Alta y guardado ----------

/** Los planes PIE y de convivencia parten reservados a su área (PAI y PACI, además, los lee quien ve el curso). */
export function planNuevo(type: TipoPlanId, area: string, hoy: string): PlanDatos {
  const t = TIPO_PLAN[type];
  return {
    type,
    area,
    responsible_id: '',
    status: 'borrador',
    objective: '',
    desde: hoy,
    hasta: `${hoy.slice(0, 4)}-12-31`,
    details: {},
    asignaturas: [],
    actions: [],
    strategies: [],
    seguimiento: [],
    evaluation: t.criterios.map((criterio) => ({ criterio, valores: {} })),
    evaluacion_final: '',
    signatures: t.firmas.map((cargo) => ({ cargo, nombre: '', fecha: '' })),
    approval: null,
    socializado_el: '',
    confidentiality: planSensible(area) ? 'area' : 'normal',
    participantes: [],
    evidence_ids: [],
  };
}

export interface AlcancePlan {
  scope: 'student' | 'course';
  id: string;
  courseId: string;
}

export function opPlan(prev: Rec | null, d: PlanDatos, a: AlcancePlan, id: string): MutateOp {
  const { id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...resto } = prev ?? ({} as Rec);
  const { asignaturas, details, approval, ...campos } = d;
  const lleno = (v: Record<string, unknown>) => Object.values(v).some((x) => s(x).trim());
  const data: Record<string, unknown> = {
    ...resto,
    scope_type: a.scope,
    scope_id: a.id,
    ...(a.scope === 'student' ? { student_id: a.id } : {}),
    course_id: a.courseId,
    ...campos,
    objective: d.objective.trim(),
    strategies: d.strategies.map((x) => x.trim()).filter(Boolean),
    actions: d.actions.filter((x) => x.texto.trim()),
    seguimiento: d.seguimiento.filter((x) => x.asignatura.trim() || x.observacion.trim()),
    evaluation: d.evaluation.filter((x) => x.criterio.trim()),
    signatures: d.signatures.filter(lleno),
    details: { ...obj(prev?.details), ...details, ...(asignaturas.some(lleno) ? { asignaturas: asignaturas.filter(lleno) } : {}) },
  };
  // El texto del tipo migrado se conserva mientras el tipo no cambie.
  if (prev && tipoPlan(prev) === d.type && s(prev.type)) data.type = prev.type;
  if (approval) data.approval = approval;
  else delete data.approval;
  // En un plan reservado, el equipo y los responsables necesitan verlo.
  const equipo = [...new Set([...d.participantes, ...d.actions.map((x) => x.responsable_id)])].filter(Boolean);
  if (d.confidentiality !== 'normal' && equipo.length) data.shared_with = equipo;
  else delete data.shared_with;
  return { table: 'plans', op: 'upsert', id, expectedRev: prev?.rev ?? 0, data };
}

/** Guardado de un participante: solo su avance y su valoración sobre el registro tal como está. */
export function opParticipante(p: Rec, d: PlanDatos, userId: string): MutateOp {
  const { id, rev, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...data } = p;
  const actions = arr(p.actions).map((a, i) => (obj(a).responsable_id === userId && d.actions[i] ? { ...obj(a), estado: d.actions[i].estado, bitacora: d.actions[i].bitacora } : a));
  const evaluation = arr(p.evaluation).map((x) => {
    if (!x || typeof x !== 'object') return x;
    const v = d.evaluation.find((y) => y.criterio === s(obj(x).criterio))?.valores[userId];
    return v ? { ...obj(x), valores: { ...obj(obj(x).valores), [userId]: v } } : x;
  });
  return { table: 'plans', op: 'upsert', id, expectedRev: rev, data: { ...data, actions, evaluation } };
}

// ---------- Avance, pendientes y vencimientos ----------

/** Promedio de la evaluación (0–100), o `null` si nadie ha valorado. */
export function logro(ev: Criterio[]): number | null {
  const v = ev.flatMap((c) => Object.values(c.valores));
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / (v.length * 5)) * 100) : null;
}

export function avance(actions: Accion[]): { cumplidas: number; total: number } {
  return { cumplidas: actions.filter((a) => a.estado === 'cumplida').length, total: actions.length };
}

export const accionVencida = (a: Accion, hoy: string) => !!a.plazo && a.plazo < hoy && (a.estado === 'pendiente' || a.estado === 'en_proceso');

export interface Aviso {
  texto: string;
  tono: 'warn' | 'danger';
}

/** Qué le falta a un plan para estar completo. */
export function faltaPlan(p: PlanDatos): string[] {
  const out: string[] = [];
  if (p.status === 'cerrado') return p.evaluacion_final.trim() || logro(p.evaluation) !== null ? out : ['Evaluación final'];
  if (!p.objective.trim()) out.push('Objetivo');
  if (!p.actions.length && !p.strategies.length) out.push('Acciones o estrategias');
  if (p.approval?.estado !== 'aprobado') out.push('Aprobación');
  if (!p.socializado_el && p.type !== 'curso') out.push('Socialización con la familia');
  if (p.signatures.length && p.signatures.some((f) => !f.fecha)) out.push('Firmas');
  return out;
}

export interface Antecedente {
  titulo: string;
  lineas: string[];
}
const rotulo = (k: string) => {
  const t = k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};
/** Lo que el plan traía de la plataforma anterior y no tiene campo propio en el editor: solo lectura. */
export function antecedentes(p: Rec): Antecedente[] {
  if (p.restricted === true) return [];
  const propios = new Set(['asignaturas', ...TIPO_PLAN[tipoPlan(p)].campos.map((c) => c.key)]);
  const linea = (v: unknown): string =>
    Array.isArray(v) ? v.map(linea).filter(Boolean).join('; ') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => (linea(x) ? `${rotulo(k)}: ${linea(x)}` : '')).filter(Boolean).join(' · ') : v === true ? 'Sí' : v === false ? 'No' : s(v).trim();
  const out: Antecedente[] = [];
  const agregar = (obj_: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(obj_)) {
      if (propios.has(k)) continue;
      if (k === 'paci') agregar(obj(v));
      else {
        const lineas = (Array.isArray(v) ? v : [v]).map(linea).filter(Boolean);
        if (lineas.length) out.push({ titulo: rotulo(k), lineas });
      }
    }
  };
  agregar(obj(p.details));
  return out;
}

export function vencePlan(p: PlanDatos, hoy: string, dias: number): Aviso[] {
  if (p.status === 'cerrado') return [];
  const out: Aviso[] = [];
  if (p.hasta && p.hasta < hoy) out.push({ texto: `Terminó el ${formatDate(p.hasta)}: evaluar y cerrar`, tono: 'danger' });
  else if (p.hasta && p.hasta <= addDays(hoy, dias)) out.push({ texto: `Termina el ${formatDate(p.hasta)}`, tono: 'warn' });
  const v = p.actions.filter((a) => accionVencida(a, hoy)).length;
  if (v) out.push({ texto: v === 1 ? '1 acción fuera de plazo' : `${v} acciones fuera de plazo`, tono: 'danger' });
  return out;
}

export interface FilaPie {
  student: Rec;
  pie: boolean;
  planes: Rec[];
  /** Registros PIE que existen, pero cuyo contenido el usuario no puede ver. */
  reservados: number;
  documentos: Rec[];
  atenciones: Rec[];
  falta: string[];
  vence: Aviso[];
}

/** Estudiantes del curso con marca PIE, planes, documentos o atenciones del equipo PIE. */
export function filasPie(students: Rec[], t: { plans: Rec[]; evidences: Rec[]; events: Rec[] }, hoy: string, dias: number): FilaPie[] {
  const ultimos = vigentes(t.evidences);
  return students
    .map((student) => {
      const planes = t.plans.filter((p) => estudiantesDe(p).includes(student.id));
      const documentos = documentosDe(ultimos, student.id).filter((e) => e.area === 'pie');
      const atenciones = t.events.filter((e) => e.student_id === student.id && e.area === 'pie' && e.status !== 'anulado');
      const pie = obj(student.flags).pie === true;
      const visibles = planes.filter((p) => p.restricted !== true);
      const abiertos = visibles.filter((p) => estadoPlan(p) !== 'cerrado');
      const pieAbierto = abiertos.some((p) => p.area === 'pie') || planes.some((p) => p.restricted === true && p.area === 'pie');
      const falta: string[] = [];
      if (!pieAbierto && (pie || documentos.length)) falta.push('PAI o PACI vigente');
      for (const p of abiertos) for (const f of faltaPlan(leerPlan(p))) falta.push(`${TIPO_PLAN[tipoPlan(p)].corto}: ${f.toLowerCase()}`);
      const vence = abiertos.flatMap((p) => vencePlan(leerPlan(p), hoy, dias).map((v) => ({ ...v, texto: `${TIPO_PLAN[tipoPlan(p)].corto}: ${v.texto.toLowerCase()}` })));
      for (const d of documentos) {
        const f = s(d.vence);
        if (d.restricted !== true && f && f <= addDays(hoy, dias)) vence.push({ texto: `${s(d.title) || 'Documento'}: ${f < hoy ? 'venció' : 'vence'} el ${formatDate(f)}`, tono: f < hoy ? 'danger' : 'warn' });
      }
      const reservados = [...planes, ...documentos, ...atenciones].filter((x) => x.restricted === true).length;
      return { student, pie, planes, reservados, documentos, atenciones, falta, vence };
    })
    .filter((f) => f.pie || f.planes.length > 0 || f.documentos.length > 0 || f.atenciones.length > 0);
}

// ---------- IA (texto anonimizado antes de enviar) ----------

export function promptPropuesta(d: PlanDatos, normas: string): string {
  const t = TIPO_PLAN[d.type];
  const textos = t.campos.map((c) => (d.details[c.key]?.trim() ? `${c.label}: ${d.details[c.key]!.trim()}` : '')).filter(Boolean).join('\n');
  return `Propón un ${t.label.toLowerCase()} para un colegio chileno, usando solo la información entregada. No supongas diagnósticos ni datos que no aparezcan.
${normas ? `Normativa de referencia:\n${normas}\n` : ''}Información:
${d.objective.trim() ? `Idea de objetivo: ${d.objective.trim()}\n` : ''}${textos || 'Sin antecedentes adicionales.'}

Responde solo con líneas en este formato, sin comentarios:
OBJETIVO: un objetivo específico, medible y con plazo
ESTRATEGIA: una estrategia (de 3 a 5 líneas)
ACCION: una acción | su indicador de logro (de 3 a 5 líneas)`.slice(0, 7800);
}

export function leerPropuesta(texto: string): { objective: string; strategies: string[]; actions: { texto: string; indicador: string }[] } {
  const out = { objective: '', strategies: [] as string[], actions: [] as { texto: string; indicador: string }[] };
  for (const linea of texto.split('\n')) {
    const m = /^[\s*\-•\d.)]*(OBJETIVO|ESTRATEGIA|ACCI[OÓ]N)\s*\d*\s*:\**\s*(.+)$/i.exec(linea);
    if (!m) continue;
    const v = m[2]!.replace(/\*+/g, '').trim();
    if (/^obj/i.test(m[1]!)) out.objective ||= v;
    else if (/^est/i.test(m[1]!)) out.strategies.push(v);
    else {
      const [texto, ...ind] = v.split('|');
      out.actions.push({ texto: texto!.trim(), indicador: ind.join('|').trim() });
    }
  }
  return out;
}

export function promptEvaluacion(d: PlanDatos): string {
  const pct = logro(d.evaluation);
  const acciones = d.actions.map((a) => `- ${a.texto} (${ESTADOS_ACCION.find((e) => e.value === a.estado)?.label}): ${a.bitacora.map((b) => b.texto).join('; ') || 'sin registros'}`).join('\n');
  const seg = d.seguimiento.map((x) => `- ${x.asignatura}: ${NIVELES_LOGRO.find((n) => n.value === x.nivel)?.label ?? ''} ${x.observacion}`).join('\n');
  return `Redacta la evaluación final de un ${TIPO_PLAN[d.type].label.toLowerCase()} en uno o dos párrafos formales, con lo logrado, lo pendiente y la recomendación. Usa solo estos datos.
Objetivo: ${d.objective}
Valoración del equipo: ${pct === null ? 'sin valorar' : `${pct} %`}
Acciones:
${acciones || 'Sin acciones.'}
${seg ? `Seguimiento por asignatura:\n${seg}` : ''}`.slice(0, 7800);
}
