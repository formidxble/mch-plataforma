/**
 * Formulario único declarativo de `student_events` y `course_events` (docs/04), guiado por
 * `schemas/event-catalog.json`. Solo decide qué mostrar y arma el registro: la confidencialidad y el
 * alcance los vuelve a imponer el servidor.
 */
import catalog from '../../../../schemas/event-catalog.json' with { type: 'json' };
import { roleAreas } from '../../../../backends/shared/rbac';
import type { SessionUser } from './session';

export type Scope = 'student' | 'course';

interface KindDef {
  label: string;
  areas: string[];
  defaultConfidentiality?: string;
  lockConfidentiality?: boolean;
  requiredFields: string[];
  optionalFlags?: string[];
  dimensions?: string[];
  /** Se registra en su propia pantalla, no en el formulario general. */
  ownScreen?: boolean;
}
interface FlagDef {
  label: string;
  onlyAreas?: string[];
  fields?: string[];
  setsConfidentiality?: string;
  createsChildTable?: string;
}

const STUDENT_KINDS = catalog.studentEvents.kinds as Record<string, KindDef>;
const COURSE_KINDS = catalog.courseEvents.kinds as Record<string, KindDef>;
const STUDENT_FLAGS = catalog.studentEvents.flags as Record<string, FlagDef>;
/** Flags de curso que no están en el catálogo de estudiantes. */
const COURSE_ONLY_FLAGS: Record<string, FlagDef> = {
  asistencia_pin: { label: 'Asistencia con PIN (se genera después de guardar)' },
  sintesis_ia: { label: 'Preparar síntesis con IA (texto anonimizado)' },
  es_cierre_ciclo: { label: 'Cierre de ciclo (4° medio u otro egreso)' },
  derivacion_red: { label: 'Incluye derivación a red externa' },
};

export const AREAS = catalog.areas as { id: string; label: string; color: string }[];
export const areaLabel = (id: string) => AREAS.find((a) => a.id === id)?.label ?? id;

export type FieldType = 'text' | 'textarea' | 'date' | 'time' | 'select';
export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  options?: { value: string; label: string }[];
}

const opts = (...values: [string, string][]) => values.map(([value, label]) => ({ value, label }));

const FIELD_META: Record<string, Omit<FieldDef, 'name'>> = {
  summary: { label: 'Resumen', type: 'textarea' },
  title: { label: 'Título', type: 'text' },
  polaridad: { label: 'Polaridad', type: 'select', options: opts(['positiva', 'Positiva'], ['negativa', 'Negativa']) },
  participantes: { label: 'Participantes', type: 'text' },
  motivo: { label: 'Motivo', type: 'textarea' },
  desarrollo: { label: 'Desarrollo', type: 'textarea' },
  intervencion: { label: 'Intervención realizada', type: 'textarea' },
  tipo_protocolo: { label: 'Tipo de protocolo', type: 'text' },
  hechos: { label: 'Hechos', type: 'textarea' },
  acciones_inmediatas: { label: 'Acciones inmediatas', type: 'textarea' },
  tipo_medida: { label: 'Tipo de medida', type: 'text' },
  fecha_inicio: { label: 'Fecha de inicio', type: 'date' },
  fecha_termino: { label: 'Fecha de término', type: 'date' },
  institucion: { label: 'Institución o especialista', type: 'text' },
  tipo_carta: { label: 'Tipo de carta', type: 'select', options: opts(['compromiso', 'Carta de compromiso'], ['citacion', 'Citación formal'], ['condicionalidad', 'Condicionalidad']) },
  dimension: { label: 'Dimensión', type: 'select' },
  temas: { label: 'Temas tratados', type: 'textarea' },
  resoluciones: { label: 'Resoluciones', type: 'textarea' },
  fortalezas: { label: 'Fortalezas', type: 'textarea' },
  desafios: { label: 'Desafíos', type: 'textarea' },
  recomendaciones: { label: 'Recomendaciones', type: 'textarea' },
  hora_accidente: { label: 'Hora del accidente', type: 'time' },
  lugar_accidente: { label: 'Lugar del accidente', type: 'text' },
  tipo_accidente: { label: 'Tipo de accidente', type: 'select', options: opts(['escolar', 'En el colegio'], ['trayecto', 'De trayecto']) },
  circunstancias: { label: 'Circunstancias', type: 'textarea' },
};

const DIMENSION_LABELS: Record<string, string> = {
  pedagogica: 'Pedagógica',
  convivencia: 'Convivencia',
  asistencia: 'Asistencia',
  pie: 'PIE',
  socioemocional: 'Socioemocional',
  ritmo: 'Ritmo de trabajo',
  general: 'General',
};

/** Campos que van en la raíz del registro; el resto queda en `details`. */
const TOP_LEVEL = new Set(['summary', 'title']);

function kinds(scope: Scope): Record<string, KindDef> {
  return scope === 'student' ? STUDENT_KINDS : COURSE_KINDS;
}

function flagDef(id: string): FlagDef | undefined {
  return STUDENT_FLAGS[id] ?? COURSE_ONLY_FLAGS[id];
}

/** Áreas en que el usuario puede registrar (admin: todas las de dirección; resto: las de su perfil). */
export function areasFor(u: Pick<SessionUser, 'role' | 'perms'>, scope: Scope): string[] {
  const own = roleAreas(u.role);
  const used = new Set(Object.values(kinds(scope)).flatMap((k) => k.areas));
  return own.filter((a) => used.has(a));
}

export function kindsFor(scope: Scope, area: string): { id: string; label: string }[] {
  return Object.entries(kinds(scope))
    .filter(([, k]) => k.areas.includes(area) && !k.ownScreen)
    .map(([id, k]) => ({ id, label: k.label }));
}

export function kindLabel(scope: Scope, kind: string): string {
  return kinds(scope)[kind]?.label ?? kind;
}

export interface FormSpec {
  fields: FieldDef[];
  flags: { id: string; label: string }[];
  confidentiality: { value: 'normal' | 'area' | 'restricted'; locked: boolean };
  createsAgreements: boolean;
}

export function formSpec(scope: Scope, area: string, kind: string, active: Record<string, boolean>, chosen?: string): FormSpec {
  const k = kinds(scope)[kind];
  if (!k) return { fields: [], flags: [], confidentiality: { value: 'normal', locked: false }, createsAgreements: false };
  const flags = (k.optionalFlags ?? [])
    .map((id) => ({ id, def: flagDef(id) }))
    .filter((f): f is { id: string; def: FlagDef } => !!f.def && (!f.def.onlyAreas || f.def.onlyAreas.includes(area)))
    .map(({ id, def }) => ({ id, label: def.label }));

  const names = [...k.requiredFields];
  for (const f of flags) if (active[f.id]) for (const extra of flagDef(f.id)?.fields ?? []) if (FIELD_META[extra] && !names.includes(extra)) names.push(extra);
  const fields = names
    .filter((n) => FIELD_META[n])
    .map((n) => {
      const meta = FIELD_META[n]!;
      if (n === 'dimension') return { name: n, ...meta, options: (k.dimensions ?? []).map((d) => ({ value: d, label: DIMENSION_LABELS[d] ?? d })) };
      return { name: n, ...meta };
    });

  let value = (k.defaultConfidentiality ?? 'normal') as FormSpec['confidentiality']['value'];
  let locked = !!k.lockConfidentiality;
  if (!locked && chosen && ['normal', 'area', 'restricted'].includes(chosen)) value = chosen as typeof value;
  if (active.confidencial) {
    value = 'restricted';
    locked = true;
  }
  if (kind === 'protocolo') {
    value = 'restricted';
    locked = true;
  }
  return { fields, flags, confidentiality: { value, locked }, createsAgreements: !!active.tiene_acuerdos && flags.some((f) => f.id === 'tiene_acuerdos') };
}

export function validateForm(spec: FormSpec, values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of spec.fields) if (!(values[f.name] ?? '').trim()) errors[f.name] = 'Obligatorio';
  if (values.fecha_inicio && values.fecha_termino && values.fecha_termino < values.fecha_inicio) errors.fecha_termino = 'Debe ser posterior al inicio';
  return errors;
}

export interface AgreementDraft {
  text: string;
  due_date: string;
  responsible_name: string;
}

export function validAgreements(list: AgreementDraft[]): AgreementDraft[] {
  return list.filter((a) => a.text.trim() !== '' && /^\d{4}-\d{2}-\d{2}$/.test(a.due_date));
}

/** Arma `data` del registro: `summary`/`title` en la raíz, el resto en `details`. */
export function buildEventData(
  scope: Scope,
  input: { area: string; kind: string; date: string; values: Record<string, string>; flags: Record<string, boolean>; spec: FormSpec; studentId?: string; courseId: string },
): Record<string, unknown> {
  const details: Record<string, string> = {};
  const data: Record<string, unknown> = {};
  for (const f of input.spec.fields) {
    const v = (input.values[f.name] ?? '').trim();
    if (TOP_LEVEL.has(f.name)) data[f.name] = v;
    else details[f.name] = v;
  }
  const flags: Record<string, boolean> = {};
  for (const f of input.spec.flags) if (input.flags[f.id]) flags[f.id] = true;
  return {
    ...data,
    ...(scope === 'student' ? { student_id: input.studentId } : {}),
    course_id: input.courseId,
    date: input.date,
    area: input.area,
    kind: input.kind,
    status: flags.requiere_seguimiento ? 'seguimiento' : 'registrado',
    ...(scope === 'student' ? { confidentiality: input.spec.confidentiality.value } : {}),
    flags,
    details,
  };
}
