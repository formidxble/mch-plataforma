/**
 * Libro de Clases: tipos de registro del modal «Nuevo registro», como en la plataforma anterior, montados
 * sobre el registro único (`student_events`, docs/04) y la asistencia mensual (`attendance`).
 *
 * Solo decide qué mostrar y arma las operaciones: el servidor vuelve a imponer permisos, alcance de cursos,
 * áreas y confidencialidad (`backends/api-libro/src/policy.ts`). Reglas que se mantienen:
 * - Registrar eventos requiere `libro.create_events` y un área del perfil que admita el tipo.
 * - La asistencia (atrasos, inasistencias, justificaciones) solo la marcan quienes tienen
 *   `libro.attendance_edit` (equipo directivo y paradocentes); los docentes solo la consultan.
 * - Confidencialidad `normal` / `area` / `restricted`; el protocolo siempre es `restricted`.
 * - «Marcar para seguimiento» (`flags.requiere_seguimiento`) y el archivo adjunto (`evidences` con `event_id`,
 *   subido a Drive por `files.upload`) solo en los tipos cuyo catálogo los admite. El adjunto hereda la
 *   confidencialidad, el área y los destinatarios del registro.
 */
import catalog from '../../../../schemas/event-catalog.json' with { type: 'json' };
import { attendanceId, storedTotals, type AttStatus } from '../../../../backends/shared/attendance';
import { addDays } from './dates';
import { areasFor } from './eventForm';
import { dayStatus, findAttendance, isOpen } from './libroDiario';
import { can } from './nav';
import type { SessionUser } from './session';
import type { MutateOp, Rec } from './sync';

type User = Pick<SessionUser, 'role' | 'perms'> & { courses?: string[] };

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const KINDS = catalog.studentEvents.kinds as Record<string, { label: string; areas: string[]; defaultConfidentiality?: string; lockConfidentiality?: boolean; optionalFlags?: string[] }>;
const SEGURO_AREAS = (catalog.studentEvents.flags as Record<string, { onlyAreas?: string[] }>).seguro_escolar?.onlyAreas ?? [];

export type TipoId = 'entrevista' | 'anotacion_pos' | 'anotacion_neg' | 'atraso' | 'inasistencia' | 'justificacion' | 'enfermeria' | 'accidente' | 'carta' | 'protocolo' | 'suspension' | 'atencion' | 'derivacion' | 'observacion';

export type Grupo = 'Entrevistas' | 'Anotaciones' | 'Asistencia' | 'Salud' | 'Convivencia' | 'Seguimiento';

export interface CampoDef {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'date' | 'time';
  options?: { value: string; label: string }[];
  /** `summary` va en la raíz del registro; el resto en `details`. */
  target: 'summary' | 'details';
  half?: boolean;
  required?: boolean;
}

export interface TipoDef {
  id: TipoId;
  label: string;
  grupo: Grupo;
  /** Registro del libro o marca de asistencia del día. */
  destino: 'evento' | 'asistencia';
  kind?: string;
  polaridad?: 'positiva' | 'negativa';
  flags?: Record<string, true>;
  /** Áreas admitidas además de las del catálogo (p. ej. solo enfermería). */
  areas?: string[];
  st?: AttStatus;
  max: number;
  campos: CampoDef[];
  acuerdos?: boolean;
}

const op = (...v: [string, string][]) => v.map(([value, label]) => ({ value, label }));

const CON_QUIEN = op(['Apoderado', 'Apoderado'], ['Estudiante', 'Estudiante'], ['Apoderado y estudiante', 'Apoderado y estudiante'], ['Otro', 'Otro']);

const ATENCION: CampoDef[] = [
  { key: 'motivo', label: 'Motivo de consulta', type: 'text', target: 'details', required: true },
  { key: 'intervencion', label: 'Atención realizada', type: 'textarea', target: 'details', required: true },
];

export const TIPOS: TipoDef[] = [
  {
    id: 'entrevista',
    label: 'Entrevista',
    grupo: 'Entrevistas',
    destino: 'evento',
    kind: 'entrevista',
    max: 8,
    acuerdos: true,
    campos: [
      { key: 'participantes', label: 'Con quién', type: 'select', options: CON_QUIEN, target: 'details', half: true, required: true },
      { key: 'motivo', label: 'Motivo', type: 'text', target: 'details', half: true, required: true },
      { key: 'desarrollo', label: 'Desarrollo', type: 'textarea', target: 'summary', required: true },
    ],
  },
  { id: 'anotacion_pos', label: 'Anotación positiva', grupo: 'Anotaciones', destino: 'evento', kind: 'anotacion', polaridad: 'positiva', max: 8, campos: [{ key: 'detalle', label: 'Detalle', type: 'textarea', target: 'summary', required: true }] },
  { id: 'anotacion_neg', label: 'Anotación negativa', grupo: 'Anotaciones', destino: 'evento', kind: 'anotacion', polaridad: 'negativa', max: 8, campos: [{ key: 'detalle', label: 'Detalle', type: 'textarea', target: 'summary', required: true }] },
  {
    id: 'atraso',
    label: 'Atraso',
    grupo: 'Asistencia',
    destino: 'asistencia',
    st: 'T',
    max: 60,
    campos: [
      { key: 'hora', label: 'Hora de llegada', type: 'time', target: 'details', half: true },
      { key: 'obs', label: 'Observación', type: 'text', target: 'details', half: true },
    ],
  },
  { id: 'inasistencia', label: 'Inasistencia', grupo: 'Asistencia', destino: 'asistencia', st: 'A', max: 60, campos: [{ key: 'obs', label: 'Observación', type: 'text', target: 'details' }] },
  { id: 'justificacion', label: 'Justificación o certificado', grupo: 'Asistencia', destino: 'asistencia', st: 'J', max: 60, campos: [{ key: 'obs', label: 'Detalle', type: 'text', target: 'details' }] },
  { id: 'enfermeria', label: 'Atención de enfermería', grupo: 'Salud', destino: 'evento', kind: 'atencion', areas: ['enfermeria'], max: 8, campos: ATENCION },
  {
    id: 'accidente',
    label: 'Accidente escolar',
    grupo: 'Salud',
    destino: 'evento',
    kind: 'atencion',
    flags: { seguro_escolar: true },
    areas: SEGURO_AREAS,
    max: 8,
    campos: [
      ...ATENCION,
      { key: 'hora_accidente', label: 'Hora del accidente', type: 'time', target: 'details', half: true, required: true },
      { key: 'lugar_accidente', label: 'Lugar del accidente', type: 'text', target: 'details', half: true, required: true },
      { key: 'tipo_accidente', label: 'Tipo de accidente', type: 'select', options: op(['escolar', 'En el colegio'], ['trayecto', 'De trayecto']), target: 'details', required: true },
      { key: 'circunstancias', label: 'Circunstancias', type: 'textarea', target: 'details', required: true },
    ],
  },
  {
    id: 'carta',
    label: 'Carta de compromiso',
    grupo: 'Convivencia',
    destino: 'evento',
    kind: 'carta',
    max: 8,
    acuerdos: true,
    campos: [
      { key: 'tipo_carta', label: 'Tipo de carta', type: 'select', options: op(['compromiso', 'Carta de compromiso'], ['citacion', 'Citación formal'], ['condicionalidad', 'Condicionalidad']), target: 'details', required: true },
      { key: 'detalle', label: 'Detalle', type: 'textarea', target: 'summary', required: true },
    ],
  },
  {
    id: 'protocolo',
    label: 'Protocolo',
    grupo: 'Convivencia',
    destino: 'evento',
    kind: 'protocolo',
    max: 8,
    acuerdos: true,
    campos: [
      { key: 'tipo_protocolo', label: 'Tipo de protocolo', type: 'text', target: 'details', required: true },
      { key: 'hechos', label: 'Hechos', type: 'textarea', target: 'summary', required: true },
      { key: 'acciones_inmediatas', label: 'Acciones inmediatas', type: 'textarea', target: 'details', required: true },
    ],
  },
  {
    id: 'suspension',
    label: 'Suspensión',
    grupo: 'Convivencia',
    destino: 'evento',
    kind: 'suspension',
    max: 8,
    acuerdos: true,
    campos: [
      { key: 'tipo_medida', label: 'Tipo de medida', type: 'text', target: 'details', required: true },
      { key: 'fecha_inicio', label: 'Desde', type: 'date', target: 'details', half: true, required: true },
      { key: 'fecha_termino', label: 'Hasta', type: 'date', target: 'details', half: true, required: true },
      { key: 'motivo', label: 'Motivo', type: 'textarea', target: 'summary', required: true },
    ],
  },
  {
    id: 'atencion',
    label: 'Atención / Intervención',
    grupo: 'Seguimiento',
    destino: 'evento',
    kind: 'atencion',
    max: 8,
    acuerdos: true,
    campos: [
      { key: 'motivo', label: 'Motivo', type: 'text', target: 'details', required: true },
      { key: 'intervencion', label: 'Intervención realizada', type: 'textarea', target: 'summary', required: true },
    ],
  },
  {
    id: 'derivacion',
    label: 'Derivación',
    grupo: 'Seguimiento',
    destino: 'evento',
    kind: 'derivacion',
    max: 8,
    acuerdos: true,
    campos: [
      { key: 'institucion', label: 'Institución o especialista', type: 'text', target: 'details', required: true },
      { key: 'motivo', label: 'Motivo', type: 'textarea', target: 'summary', required: true },
    ],
  },
  { id: 'observacion', label: 'Observación', grupo: 'Seguimiento', destino: 'evento', kind: 'observacion', max: 8, campos: [{ key: 'texto', label: 'Observación', type: 'textarea', target: 'summary', required: true }] },
];

export const TIPO = Object.fromEntries(TIPOS.map((t) => [t.id, t])) as Record<TipoId, TipoDef>;

/** Tipos del «Registro rápido» de Inicio, en el orden de la plataforma anterior. */
export const RAPIDOS: TipoId[] = ['entrevista', 'anotacion_pos', 'anotacion_neg', 'atraso', 'observacion'];

export const GRUPO_TONO: Record<Grupo, string> = { Entrevistas: 'info', Anotaciones: 'warn', Asistencia: 'mut', Salud: 'err', Convivencia: 'err', Seguimiento: 'ok' };

const quickOnly = (u: User) => u.role !== 'admin' && u.perms.includes('libro.quick_only') && !u.perms.includes('libro.view_fichas');

/** Áreas en que el usuario puede registrar este tipo (vacío = no puede). */
export function areasDe(u: User, t: TipoDef): string[] {
  if (t.destino !== 'evento' || !t.kind || !can(u, 'libro.create_events')) return [];
  const def = KINDS[t.kind];
  if (!def) return [];
  // Enfermería (`libro.quick_only`): solo atenciones de su área, igual que el servidor.
  if (quickOnly(u) && t.kind !== 'atencion') return [];
  return areasFor(u, 'student').filter((a) => def.areas.includes(a) && (!t.areas || t.areas.includes(a)) && (t.id !== 'atencion' || a !== 'enfermeria'));
}

export function puedeRegistrar(u: User, t: TipoDef): boolean {
  if (t.destino === 'asistencia') return can(u, 'libro.attendance_edit');
  return areasDe(u, t).length > 0;
}

/** Tipos que el usuario puede registrar, en el orden del selector. */
export function tiposDisponibles(u: User): TipoDef[] {
  return TIPOS.filter((t) => puedeRegistrar(u, t));
}

export type Nivel = 'normal' | 'area' | 'restricted';

/** Confidencialidad que se envía: el protocolo (y los tipos con nivel fijo) siempre son reservados. */
export function confidencialidad(kind: string, sensible: boolean | null, nivel: 'area' | 'restricted'): { value: Nivel; locked: boolean } {
  const def = KINDS[kind];
  if (!def) return { value: 'normal', locked: false };
  if (def.lockConfidentiality || kind === 'protocolo') return { value: 'restricted', locked: true };
  if (sensible === null) return { value: (def.defaultConfidentiality as Nivel | undefined) ?? 'normal', locked: false };
  return { value: sensible ? nivel : 'normal', locked: false };
}

/** Tipo de la plataforma anterior al que corresponde un registro del libro. */
export function tipoDeEvento(e: Rec): TipoId | null {
  const d = obj(e.details);
  switch (s(e.kind)) {
    case 'entrevista':
      return 'entrevista';
    case 'anotacion':
      return d.polaridad === 'negativa' ? 'anotacion_neg' : 'anotacion_pos';
    case 'observacion':
      return 'observacion';
    case 'atencion':
      return obj(e.flags).seguro_escolar === true ? 'accidente' : e.area === 'enfermeria' ? 'enfermeria' : 'atencion';
    case 'carta':
      return 'carta';
    case 'protocolo':
      return 'protocolo';
    case 'suspension':
      return 'suspension';
    case 'derivacion':
      return 'derivacion';
    default:
      return null;
  }
}

export function etiquetaEvento(e: Rec): { label: string; tono: string } {
  const t = tipoDeEvento(e);
  if (!t) return { label: KINDS[s(e.kind)]?.label ?? s(e.kind), tono: 'mut' };
  return { label: TIPO[t].label, tono: GRUPO_TONO[TIPO[t].grupo] };
}

export const anulado = (e: Rec) => e.status === 'anulado';
export const sensibleEv = (e: Rec) => e.restricted === true || (s(e.confidentiality) !== '' && s(e.confidentiality) !== 'normal');

const SKIP = new Set(['tipo_original', 'registrado_por', 'origen', 'polaridad', 'atencion', 'seguro']);
const LABELS: Record<string, string> = { participantes: 'Con quién', motivo: 'Motivo', compromisos: 'Compromisos', acompanan: 'Acompañaron', detalle: 'Detalle', desarrollo: 'Desarrollo', intervencion: 'Intervención realizada' };

export interface Fila {
  label: string;
  value: string;
  largo: boolean;
}

/** Filas a mostrar de un registro: datos breves, el texto principal y los datos largos. */
export function filasEvento(e: Rec): Fila[] {
  const t = tipoDeEvento(e);
  const def = t ? TIPO[t] : undefined;
  const d = obj(e.details);
  const summary = s(e.summary).trim();
  const out: Fila[] = [];
  const used = new Set<string>();
  const campos = def?.campos ?? [];
  const label = (k: string) => campos.find((c) => c.key === k && c.target === 'details')?.label ?? LABELS[k] ?? k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' ');
  const optLabel = (k: string, v: string) => campos.find((c) => c.key === k)?.options?.find((o) => o.value === v)?.label ?? v;
  for (const c of campos.filter((c) => c.target === 'details' && c.type !== 'textarea')) {
    used.add(c.key);
    const v = s(d[c.key]).trim();
    if (v) out.push({ label: c.label, value: optLabel(c.key, v), largo: false });
  }
  // Registros migrados sin motivo: el tipo original hace de motivo.
  if (!s(d.motivo).trim() && s(d.tipo_original).trim() && campos.some((c) => c.key === 'motivo')) out.push({ label: label('motivo'), value: s(d.tipo_original).trim(), largo: false });
  if (summary) out.push({ label: campos.find((c) => c.target === 'summary')?.label ?? (t === 'enfermeria' || t === 'accidente' ? 'Atención realizada' : 'Desarrollo'), value: summary, largo: true });
  for (const c of campos.filter((c) => c.target === 'details' && c.type === 'textarea')) {
    used.add(c.key);
    const v = s(d[c.key]).trim();
    if (v && v !== summary) out.push({ label: c.label, value: v, largo: true });
  }
  for (const [k, raw] of Object.entries(d)) {
    if (used.has(k) || SKIP.has(k) || (k === 'motivo' && campos.some((c) => c.key === 'motivo'))) continue;
    const v = s(raw).trim();
    if (!v || v === summary) continue;
    out.push({ label: label(k), value: v, largo: v.length > 60 });
  }
  return out;
}

/** Valores del formulario a partir de un registro existente (para «Editar»). */
export function valoresDe(e: Rec, t: TipoDef): Record<string, string> {
  const d = obj(e.details);
  const out: Record<string, string> = {};
  for (const c of t.campos) out[c.key] = c.target === 'summary' ? s(e.summary) : s(d[c.key]) || (c.key === 'intervencion' ? s(d.atencion) : '');
  return out;
}

export function faltantes(t: TipoDef, values: Record<string, string>): string[] {
  const out = t.campos.filter((c) => c.required && !(values[c.key] ?? '').trim()).map((c) => c.key);
  if (values.fecha_inicio && values.fecha_termino && values.fecha_termino < values.fecha_inicio) out.push('fecha_termino');
  return out;
}

export interface AcuerdoBorrador {
  texto: string;
  responsableId: string;
  plazo: string;
}

export interface Destinatario {
  id: string;
  courseId: string;
}

/** Operaciones de un registro nuevo para uno o varios estudiantes (un registro por estudiante). */
export function opsNuevoEvento(
  input: { tipo: TipoDef; area: string; date: string; values: Record<string, string>; students: Destinatario[]; nivel: Nivel; sharedWith: string[]; acuerdos: AcuerdoBorrador[]; responsables: Map<string, string>; userId: string; userName: string } & Marcas,
  makeId: (prefix: string) => string,
): MutateOp[] {
  const { tipo } = input;
  const acuerdos = tipo.acuerdos ? input.acuerdos.filter((a) => a.texto.trim()) : [];
  const ops: MutateOp[] = [];
  for (const st of input.students) {
    const id = makeId('sev_');
    const data = eventoData(tipo, input.values, { student_id: st.id, course_id: st.courseId, date: input.date, area: input.area, status: 'registrado' }, input.nivel, input.sharedWith, {}, { seguimiento: input.seguimiento, adjunto: input.adjunto });
    if (acuerdos.length) (data.flags as Record<string, boolean>).tiene_acuerdos = true;
    ops.push({ table: 'student_events', op: 'upsert', id, expectedRev: 0, data });
    for (const a of acuerdos) ops.push(acuerdoOp(a, { studentId: st.id, courseId: st.courseId, eventId: id, responsables: input.responsables, userId: input.userId, userName: input.userName }, makeId));
  }
  return ops;
}

export type Marca = 'requiere_seguimiento' | 'adjuntar_archivo';

/** ¿El tipo admite esta marca opcional del catálogo (`optionalFlags`)? */
export function admiteMarca(t: TipoDef, flag: Marca): boolean {
  return t.destino === 'evento' && !!t.kind && (KINDS[t.kind]?.optionalFlags ?? []).includes(flag);
}

export const seguimientoEv = (e: Rec) => obj(e.flags).requiere_seguimiento === true;

export interface Marcas {
  /** Marcar (true) o quitar (false) la marca de seguimiento; sin definir la deja como estaba. */
  seguimiento?: boolean;
  /** Se adjunta un archivo en este guardado. */
  adjunto?: boolean;
}

function eventoData(tipo: TipoDef, values: Record<string, string>, base: Record<string, unknown>, nivel: Nivel, sharedWith: string[], prev: Record<string, unknown> = {}, marcas: Marcas = {}): Record<string, unknown> {
  const details: Record<string, unknown> = { ...obj(prev.details) };
  let summary = s(prev.summary);
  for (const c of tipo.campos) {
    const v = (values[c.key] ?? '').trim();
    if (c.target === 'summary') summary = v;
    else details[c.key] = v;
  }
  if (tipo.polaridad) details.polaridad = tipo.polaridad;
  const flags: Record<string, boolean> = { ...(obj(prev.flags) as Record<string, boolean>), ...(tipo.flags ?? {}) };
  if (marcas.seguimiento !== undefined) {
    if (marcas.seguimiento && admiteMarca(tipo, 'requiere_seguimiento')) flags.requiere_seguimiento = true;
    else delete flags.requiere_seguimiento;
  }
  if (marcas.adjunto && admiteMarca(tipo, 'adjuntar_archivo')) flags.adjuntar_archivo = true;
  const data: Record<string, unknown> = { ...prev, ...base, kind: tipo.kind, summary, details, flags, confidentiality: nivel };
  // En «Área» el formulario no elige personas, pero se conserva a quienes el autor ya dio acceso (`event.setAccess`).
  const compartido = nivel === 'restricted' ? sharedWith : nivel === 'area' && prev.confidentiality === 'area' && Array.isArray(prev.shared_with) ? prev.shared_with : [];
  if (compartido.length) data.shared_with = compartido;
  else delete data.shared_with;
  return data;
}

function acuerdoOp(a: AcuerdoBorrador, ctx: { studentId: string; courseId: string; eventId: string; responsables: Map<string, string>; userId: string; userName: string }, makeId: (prefix: string) => string): MutateOp {
  const responsible = a.responsableId || ctx.userId;
  return {
    table: 'agreements',
    op: 'upsert',
    id: makeId('agr_'),
    expectedRev: 0,
    data: {
      scope_type: 'student',
      scope_id: ctx.studentId,
      course_id: ctx.courseId,
      event_id: ctx.eventId,
      text: a.texto.trim(),
      due_date: /^\d{4}-\d{2}-\d{2}$/.test(a.plazo) ? a.plazo : '',
      responsible_id: responsible,
      responsible_name: ctx.responsables.get(responsible) ?? (responsible === ctx.userId ? ctx.userName : ''),
      status: 'pendiente',
      history: [],
    },
  };
}

/** Edición: conserva lo que el formulario no muestra (adjuntos, flags, autoría) y respeta `expectedRev`. */
export function opsEditarEvento(
  e: Rec,
  input: { tipo: TipoDef; date: string; values: Record<string, string>; nivel: Nivel; sharedWith: string[]; acuerdos: AcuerdoBorrador[]; responsables: Map<string, string>; userId: string; userName: string; adjuntos?: Rec[] } & Marcas,
  makeId: (prefix: string) => string,
): MutateOp[] {
  const { id: _id, rev, restricted: _r, ...prev } = e;
  const data = eventoData(input.tipo, input.values, { date: input.date }, input.nivel, input.sharedWith, prev, { seguimiento: input.seguimiento, adjunto: input.adjunto });
  const acuerdos = input.tipo.acuerdos ? input.acuerdos.filter((a) => a.texto.trim()) : [];
  if (acuerdos.length) (data.flags as Record<string, boolean>).tiene_acuerdos = true;
  const ops: MutateOp[] = [{ table: 'student_events', op: 'upsert', id: e.id, expectedRev: rev, data }];
  for (const a of acuerdos) ops.push(acuerdoOp(a, { studentId: s(e.student_id), courseId: s(e.course_id), eventId: e.id, responsables: input.responsables, userId: input.userId, userName: input.userName }, makeId));
  // Los adjuntos ya subidos siguen la confidencialidad del registro (nunca quedan más abiertos que él).
  for (const a of input.adjuntos ?? []) {
    if (a.restricted === true || s(a.event_id) !== e.id) continue;
    const conf = adjuntoConf(data);
    const actual = { confidentiality: s(a.confidentiality) || 'normal', area: s(a.area), shared_with: Array.isArray(a.shared_with) ? a.shared_with : [] };
    if (actual.confidentiality === conf.confidentiality && actual.area === conf.area && JSON.stringify(actual.shared_with) === JSON.stringify(conf.shared_with ?? [])) continue;
    const { id: aid, rev: arev, restricted: _ar, shared_with: _sw, ...resto } = a;
    ops.push({ table: 'evidences', op: 'upsert', id: aid, expectedRev: arev, data: { ...resto, ...conf } });
  }
  return ops;
}

/** Confidencialidad, área y destinatarios que hereda un adjunto de su registro. */
function adjuntoConf(ev: Record<string, unknown>): { confidentiality: string; area: string; shared_with?: string[] } {
  const confidentiality = s(ev.confidentiality) || 'normal';
  const shared = Array.isArray(ev.shared_with) ? ev.shared_with.filter((x): x is string => typeof x === 'string') : [];
  return { confidentiality, area: s(ev.area), ...(confidentiality !== 'normal' && shared.length ? { shared_with: shared } : {}) };
}

/**
 * Datos de `files.upload` para adjuntar un archivo a cada registro guardado (sin el contenido, que se agrega al
 * enviar). El archivo va a Drive; en la planilla solo queda su id (`drive_id`).
 */
export function adjuntosDe(ops: MutateOp[], file: { name: string; type: string }, makeId: (prefix: string) => string): Record<string, unknown>[] {
  return ops
    .filter((o) => o.table === 'student_events' && o.op === 'upsert' && o.data)
    .map((o) => {
      const d = o.data!;
      return {
        id: makeId('ev_'),
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        scope_type: 'student',
        scope_id: s(d.student_id),
        student_id: s(d.student_id),
        course_id: s(d.course_id),
        event_id: o.id,
        kind: 'respaldo',
        title: file.name.slice(0, 200),
        ...adjuntoConf(d),
      };
    });
}

/**
 * Datos de `files.upload` para un documento subido desde la pestaña Documentos (sin el contenido). Lleva el área
 * principal de quien lo sube: con confidencialidad «Área» es la que decide quién lo ve (sin área, solo el autor
 * y el equipo de protocolos lo verían).
 */
export function documentoData(
  u: User,
  input: { scope: 'student' | 'course'; scopeId: string; courseId: string; studentId?: string; file: { name: string; type: string }; title: string; confidentiality: Nivel },
  makeId: (prefix: string) => string,
): Record<string, unknown> {
  const area = areasFor(u, 'student')[0] ?? '';
  return {
    id: makeId('ev_'),
    name: input.file.name,
    mimeType: input.file.type || 'application/octet-stream',
    scope_type: input.scope,
    scope_id: input.scopeId,
    ...(input.studentId ? { student_id: input.studentId } : {}),
    course_id: input.courseId,
    kind: 'documento',
    title: (input.title.trim() || input.file.name).slice(0, 200),
    confidentiality: input.scope === 'student' ? input.confidentiality : 'normal',
    ...(area ? { area } : {}),
  };
}

/** Área con que se registran los documentos del usuario (vacío si no tiene). */
export const areaDocumentos = (u: User): string => areasFor(u, 'student')[0] ?? '';

/** Adjuntos de cada registro (`evidences` con `event_id`). */
export function adjuntosPorRegistro(list: Rec[]): Map<string, Rec[]> {
  const out = new Map<string, Rec[]>();
  for (const a of list) {
    const k = s(a.event_id);
    if (k) out.set(k, [...(out.get(k) ?? []), a]);
  }
  return out;
}

/** Nota del día para un atraso o una inasistencia (hasta 200 caracteres, límite del servidor). */
export function notaAsistencia(tipo: TipoDef, values: Record<string, string>): string {
  const hora = (values.hora ?? '').trim();
  const obs = (values.obs ?? '').trim();
  return [tipo.st === 'T' && hora ? `Llegó a las ${hora}` : '', obs].filter(Boolean).join(' · ').slice(0, 200);
}

/** Marca el mismo estado (y nota) del día a varios estudiantes; omite a quienes ya lo tienen. */
export function opsAsistencia(list: Rec[], date: string, students: Destinatario[], st: AttStatus, note = ''): MutateOp[] {
  const month = date.slice(0, 7);
  const day = date.slice(8, 10);
  const ops: MutateOp[] = [];
  for (const x of students) {
    const cur = findAttendance(list, x.id, month);
    const prevDay = obj(obj(cur?.days)[day]);
    if (dayStatus(cur, date) === st && s(prevDay.note) === note) continue;
    const days = { ...obj(cur?.days), [day]: note ? { st, note } : { st } };
    ops.push({
      table: 'attendance',
      op: 'upsert',
      id: cur?.id ?? attendanceId(x.id, month),
      expectedRev: cur?.rev ?? 0,
      data: { ...(cur ?? {}), course_id: s(cur?.course_id) || x.courseId, student_id: x.id, month, days },
    });
  }
  return ops;
}

/** ¿Puede editar o anular este registro? Autor o `libro.edit_fichas`, con acceso completo (no reservado). */
export function puedeEditarEvento(u: User & { id: string }, e: Rec): boolean {
  if (e.restricted === true || anulado(e)) return false;
  if (!can(u, 'libro.create_events')) return false;
  return e.author_id === u.id || can(u, 'libro.edit_fichas');
}

export function opAnular(e: Rec, motivo: string, userId: string, now: number): MutateOp {
  const { id: _id, rev, restricted: _r, ...prev } = e;
  return { table: 'student_events', op: 'upsert', id: e.id, expectedRev: rev, data: { ...prev, status: 'anulado', anulacion: { motivo: motivo.trim(), by: userId, at: now } } };
}

/** Cierra o reabre un acuerdo dejando el historial. */
export function opAcuerdo(a: Rec, status: 'cumplido' | 'pendiente', userId: string, now: number): MutateOp {
  return { table: 'agreements', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...a, status, history: [...(Array.isArray(a.history) ? a.history : []), { at: now, by: userId, from: a.status, to: status }] } };
}

export interface Conteo {
  pos: number;
  neg: number;
  atr: number;
  ina: number;
  ent: number;
}

/** Columnas A+, A−, Atr., Ina. y Ent. de la ficha de curso (año en curso, sin anulados). */
export function conteosPorEstudiante(events: Rec[], attendance: Rec[]): Map<string, Conteo> {
  const out = new Map<string, Conteo>();
  const get = (id: string) => {
    let c = out.get(id);
    if (!c) out.set(id, (c = { pos: 0, neg: 0, atr: 0, ina: 0, ent: 0 }));
    return c;
  };
  for (const e of events) {
    if (anulado(e)) continue;
    const t = tipoDeEvento(e);
    const c = get(s(e.student_id));
    if (t === 'entrevista') c.ent++;
    else if (t === 'anotacion_neg' && e.restricted !== true) c.neg++;
    else if (t === 'anotacion_pos' && e.restricted !== true) c.pos++;
  }
  for (const a of attendance) {
    const t = storedTotals(a);
    const c = get(s(a.student_id));
    c.atr += t.atrasos;
    c.ina += t.ausentes;
  }
  return out;
}

/** Indicador «Registros (30 días)»: registros del libro y marcas de asistencia de los últimos 30 días. */
export function registros30(events: Rec[], attendance: Rec[], today: string): { total: number; atrasos: number; inasistencias: number; negativas: number } {
  const from = addDays(today, -30);
  const inRange = (d: string) => d >= from && d <= today;
  const ev = events.filter((e) => !anulado(e) && inRange(s(e.date)));
  const negativas = ev.filter((e) => e.kind === 'anotacion' && obj(e.details).polaridad === 'negativa').length;
  let atrasos = 0;
  let inasistencias = 0;
  for (const a of attendance) {
    const month = s(a.month).replace(/^(\d{4})-?(\d{2})$/, '$1-$2');
    for (const [day, v] of Object.entries(obj(a.days))) {
      if (!inRange(`${month}-${day}`)) continue;
      const st = obj(v).st;
      if (st === 'T') atrasos++;
      else if (st === 'A') inasistencias++;
    }
  }
  return { total: ev.length + atrasos + inasistencias, atrasos, inasistencias, negativas };
}

/** Bandeja «Pendientes»: acuerdos abiertos de los que el usuario es responsable (sin entrevistas agendadas). */
export function pendientesDe(agreements: Rec[], userId: string): Rec[] {
  return agreements.filter((a) => isOpen(a) && a.responsible_id === userId && a.kind !== 'entrevista').sort((a, b) => (s(a.due_date) || '9999').localeCompare(s(b.due_date) || '9999'));
}

/** «Apellido Apellido Nombres», como en las listas de la plataforma anterior. */
export function nombreLista(x: Rec | undefined): string {
  if (!x) return '';
  return `${s(x.apellido_paterno)} ${s(x.apellido_materno)} ${s(x.nombres)}`.replace(/\s+/g, ' ').trim() || x.id;
}

const norm = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Búsqueda por nombre (sin tildes, todas las palabras) o por RUN (solo dígitos). */
export function coincideEstudiante(x: Rec, q: string): boolean {
  const query = q.trim();
  if (!query) return true;
  const digits = query.replace(/[^0-9kK]/g, '');
  if (digits.length >= 3 && /^[\d.\-kK\s]+$/.test(query))
    return s(x.rut)
      .replace(/[^0-9kK]/g, '')
      .toLowerCase()
      .startsWith(digits.toLowerCase());
  const name = norm(`${s(x.nombres)} ${s(x.apellido_paterno)} ${s(x.apellido_materno)}`);
  return norm(query)
    .split(/\s+/)
    .every((w) => name.includes(w));
}

/** Rótulo del perfil, como en el pie del menú de la plataforma anterior. */
export const PERFIL: Record<string, string> = {
  admin: 'Gestión',
  directivo_utp: 'Gestión',
  convivencia: 'Convivencia',
  pie: 'PIE',
  docente: 'Docente',
  asistente_enfermeria: 'Enfermería',
  paradocente: 'Paradocente',
};

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «7 sep 2026». */
export function fechaCorta(iso: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s(iso));
  return m ? `${Number(m[3])} ${MESES[Number(m[2]) - 1]} ${m[1]}` : s(iso);
}
