/**
 * Enfermería del Libro (área `/libro/enfermeria`): atenciones, accidente escolar con su declaración y estadísticas.
 * Todo son `student_events` del área enfermería (o accidentes con `flags.seguro_escolar` de otras áreas).
 *
 * Privacidad: la política del servidor decide qué registros llegan. Quien no es de enfermería ni del equipo con
 * `libro.protocolos` solo ve estadísticas sin grupos pequeños (menos de `MINIMO_PERSONAS` estudiantes).
 */
import { claveCurso, plano } from './libroAsistenciaCarga';
import { MESES_NOMBRE } from './libroAsistencia';
import { can } from './nav';
import type { SessionUser } from './session';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
type U = Pick<SessionUser, 'role' | 'perms'>;

export const MINIMO_PERSONAS = 5;

/** Enfermería y equipo de protocolos: ven los registros de salud y las estadísticas completas. */
export const verSalud = (u: U) => (u.role !== 'admin' && u.perms.includes('libro.quick_only')) || u.perms.includes('libro.protocolos');
/** Dirección ve la lista de lo que la política le entrega; docentes y PIE, solo estadísticas agrupadas. */
export const verAtenciones = (u: U) => verSalud(u) || u.role === 'admin' || can(u, 'libro.edit_fichas');

export const DESTINOS = ['Vuelve a clases', 'Se avisa al apoderado', 'Se retira con el apoderado', 'Se deriva a un centro de salud'];

const MOTIVOS: { label: string; re: RegExp }[] = [
  { label: 'Golpe o caída', re: /golpe|caida|cayo|choque|pelotazo|contusion|tec\b/ },
  { label: 'Herida o corte', re: /herida|corte|cortadura|rasp|erosion|sangr|epistaxis|ampolla|quemad/ },
  { label: 'Dolor muscular o esguince', re: /esguince|torced|torcio|tobillo|muneca|rodilla|espalda|muscular|lumbar|calambre|dedo|brazo|pierna|hombro|cuello/ },
  { label: 'Dolor de cabeza', re: /cabeza|cefalea|jaqueca|migrana/ },
  { label: 'Dolor menstrual', re: /menstrua|dismenorrea|periodo|toalla/ },
  { label: 'Malestar digestivo', re: /estomag|abdom|guata|nausea|vomit|diarrea|colico|digest|acidez/ },
  { label: 'Fiebre o síntomas respiratorios', re: /fiebre|temperatura|tos\b|resfri|garganta|asma|respirat|congesti|gripe|ahogo|inhalador/ },
  { label: 'Alergia o picadura', re: /alerg|picadura|roncha|urticaria|picazon|abeja/ },
  { label: 'Mareo o desmayo', re: /mareo|desmay|sincope|presion|lipotimia|glicemia|hipoglic/ },
  { label: 'Malestar emocional', re: /ansiedad|angustia|crisis|llanto|panico|emocional|desregula/ },
  { label: 'Dental u ojos', re: /diente|dental|muela|encia|ojo|vista/ },
  { label: 'Medicamento o control', re: /medicament|control|insulina|remedio|curacion/ },
];
export const MOTIVOS_RAPIDOS = ['Dolor de cabeza', 'Malestar digestivo', 'Golpe o caída', 'Herida o corte', 'Dolor muscular o esguince', 'Fiebre o síntomas respiratorios', 'Malestar emocional'];
const OTRO = 'Otro motivo';

export function grupoMotivo(e: Rec): string {
  const d = obj(e.details);
  const t = plano(d.motivo) || plano(d.tipo_original) || plano(e.summary);
  if (!t) return 'Sin motivo escrito';
  return MOTIVOS.find((m) => plano(m.label) === t)?.label ?? MOTIVOS.find((m) => m.re.test(t))?.label ?? OTRO;
}

/* ───────── Atenciones y accidentes ───────── */

export const esAccidente = (e: Rec) => e.kind === 'atencion' && obj(e.flags).seguro_escolar === true;
export const esAtencion = (e: Rec) => e.kind === 'atencion' && (e.area === 'enfermeria' || esAccidente(e));
export const vigente = (e: Rec) => e.status !== 'anulado';
export const horaDe = (e: Rec): string => {
  const d = obj(e.details);
  const h = /^(\d{1,2}):(\d{2})/.exec(s(d.hora) || s(d.hora_accidente) || s(obj(d.seguro).hora));
  return h ? `${h[1]!.padStart(2, '0')}:${h[2]}` : '';
};
export const intervencionDe = (e: Rec) => s(obj(e.details).intervencion) || s(obj(e.details).atencion) || s(e.summary);

/** Atenciones del libro visibles para el usuario, de la más reciente a la más antigua. */
export function atenciones(events: Rec[]): Rec[] {
  const k = (e: Rec) => `${s(e.date)}${horaDe(e)}${s(e.updated_at)}`;
  return events.filter((e) => esAtencion(e) && vigente(e)).sort((a, b) => k(b).localeCompare(k(a)));
}

export interface Seguro {
  hora: string;
  lugar: string;
  tipo: string;
  circunstancias: string;
  testigos: string[];
  /** `null`: todavía no se decide si se activa. */
  activado: boolean | null;
  declaracionId: string;
}

/** Los campos sueltos (registro simple) y `details.seguro` se leen como uno solo; mandan los sueltos, que edita el modal. */
export function seguroDe(e: Rec): Seguro {
  const d = obj(e.details);
  const g = obj(d.seguro);
  return {
    hora: s(d.hora_accidente) || s(g.hora),
    lugar: s(d.lugar_accidente) || s(g.lugar),
    tipo: s(d.tipo_accidente) || s(g.tipo) || 'escolar',
    circunstancias: s(d.circunstancias) || s(g.circunstancias),
    testigos: (Array.isArray(g.testigos) ? g.testigos : []).map((t) => (typeof t === 'string' ? t : s(obj(t).nombre))).filter(Boolean),
    activado: g.activado === null ? null : g.activado !== false,
    declaracionId: s(g.declaracion_evidence_id),
  };
}

export type EstadoSeguro = 'por_definir' | 'no_activado' | 'firma_pendiente' | 'firmada';
export const ESTADO_SEGURO: Record<EstadoSeguro, { label: string; tone: 'neutral' | 'ok' | 'warn' | 'info' }> = {
  por_definir: { label: 'Por definir', tone: 'info' },
  no_activado: { label: 'Sin activar el seguro', tone: 'neutral' },
  firma_pendiente: { label: 'Declaración firmada pendiente', tone: 'warn' },
  firmada: { label: 'Declaración firmada', tone: 'ok' },
};
export const DECLARACION = 'declaracion_accidente';

export const declaracionesDe = (e: Rec, evidences: Rec[]) => evidences.filter((x) => x.event_id === e.id && x.kind === DECLARACION && x.restricted !== true);

export function estadoSeguro(e: Rec, evidences: Rec[]): EstadoSeguro {
  const g = seguroDe(e);
  if (declaracionesDe(e, evidences).length || g.declaracionId) return 'firmada';
  return g.activado === null ? 'por_definir' : g.activado ? 'firma_pendiente' : 'no_activado';
}

export interface FormAtencion {
  date: string;
  hora: string;
  motivo: string;
  intervencion: string;
  destino: string;
  aviso: boolean;
  sensible: boolean;
  accidente: boolean;
  seguro: { hora: string; lugar: string; tipo: string; circunstancias: string; testigos: string; activado: 'si' | 'no' | '' };
}

export const formVacio = (date: string, hora: string): FormAtencion => ({ date, hora, motivo: '', intervencion: '', destino: '', aviso: false, sensible: false, accidente: false, seguro: { hora: '', lugar: '', tipo: 'escolar', circunstancias: '', testigos: '', activado: 'si' } });

export function formDe(e: Rec): FormAtencion {
  const d = obj(e.details);
  const g = seguroDe(e);
  return {
    date: s(e.date),
    hora: s(d.hora),
    motivo: s(d.motivo),
    intervencion: intervencionDe(e),
    destino: s(d.destino),
    aviso: s(d.aviso_apoderado) !== '',
    sensible: s(e.confidentiality) !== 'normal' && s(e.confidentiality) !== '',
    accidente: esAccidente(e),
    seguro: { hora: g.hora, lugar: g.lugar, tipo: g.tipo, circunstancias: g.circunstancias, testigos: g.testigos.join('\n'), activado: g.activado === null ? '' : g.activado ? 'si' : 'no' },
  };
}

export function faltan(f: FormAtencion): string[] {
  const out: string[] = [];
  if (!f.date) out.push('fecha');
  if (!f.motivo.trim()) out.push('motivo');
  if (!f.intervencion.trim()) out.push('atención realizada');
  if (f.accidente) {
    if (!f.seguro.hora) out.push('hora del accidente');
    if (!f.seguro.lugar.trim()) out.push('lugar');
    if (!f.seguro.circunstancias.trim()) out.push('circunstancias');
  }
  return out;
}

/** Registro nuevo o editado. Conserva lo que el formulario no muestra y nunca baja una reserva mayor. */
export function opAtencion(f: FormAtencion, ctx: { id: string; area: string; studentId: string; courseId: string; prev?: Rec }): MutateOp {
  const { id: _i, rev, restricted: _r, ...prev } = (ctx.prev ?? { id: '', rev: 0 }) as Rec;
  const details: Record<string, unknown> = { ...obj(prev.details), motivo: f.motivo.trim(), intervencion: f.intervencion.trim(), hora: f.hora, destino: f.destino, aviso_apoderado: f.aviso ? 'Sí' : '' };
  const flags: Record<string, unknown> = { ...obj(prev.flags) };
  if (f.accidente) {
    const g = f.seguro;
    const datos = { hora: g.hora, lugar: g.lugar.trim(), tipo: g.tipo, circunstancias: g.circunstancias.trim() };
    Object.assign(details, { hora_accidente: datos.hora, lugar_accidente: datos.lugar, tipo_accidente: datos.tipo, circunstancias: datos.circunstancias });
    details.seguro = { ...obj(obj(prev.details).seguro), ...datos, testigos: g.testigos.split('\n').map((t) => t.trim()).filter(Boolean).map((nombre) => ({ nombre })), activado: g.activado === '' ? null : g.activado === 'si' };
    flags.seguro_escolar = true;
  } else {
    for (const k of ['seguro', 'hora_accidente', 'lugar_accidente', 'tipo_accidente', 'circunstancias']) delete details[k];
    delete flags.seguro_escolar;
  }
  const antes = s(prev.confidentiality);
  return {
    table: 'student_events',
    op: 'upsert',
    id: ctx.id,
    expectedRev: rev,
    data: {
      status: 'registrado',
      ...prev,
      student_id: ctx.studentId,
      course_id: ctx.courseId,
      area: s(prev.area) || ctx.area,
      kind: 'atencion',
      date: f.date,
      summary: s(prev.summary) || '',
      details,
      flags,
      confidentiality: antes === 'restricted' ? 'restricted' : f.sensible ? 'area' : 'normal',
    },
  };
}

/** Datos de `files.upload` para la declaración firmada: hereda área y reserva del accidente. */
export function declaracionData(e: Rec, file: { name: string; type: string }, id: string): Record<string, unknown> {
  const conf = s(e.confidentiality) || 'normal';
  return {
    id,
    name: file.name,
    mimeType: file.type || 'application/octet-stream',
    scope_type: 'student',
    scope_id: s(e.student_id),
    student_id: s(e.student_id),
    course_id: s(e.course_id),
    event_id: e.id,
    kind: DECLARACION,
    title: `Declaración de accidente ${s(e.date)}`,
    area: s(e.area),
    confidentiality: conf,
    ...(conf === 'restricted' && Array.isArray(e.shared_with) && e.shared_with.length ? { shared_with: e.shared_with } : {}),
  };
}

export function edadEn(nacimiento: string, fecha: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(nacimiento) || !fecha) return '';
  const n = Number(fecha.slice(0, 4)) - Number(nacimiento.slice(0, 4)) - (fecha.slice(5, 10) < nacimiento.slice(5, 10) ? 1 : 0);
  return n >= 0 && n < 100 ? String(n) : '';
}

/* ───────── Estadísticas ───────── */

export type AlcanceTipo = 'colegio' | 'ciclo' | 'nivel' | 'curso';

/** Nivel de un curso: su nombre sin la letra («1° Básico A» → «1° Básico»). */
export function nivelDe(c: Rec | undefined): string {
  const name = s(c?.name).trim();
  return /[a-f]$/.test(claveCurso(name)) && claveCurso(name).length > 1 ? name.replace(/\s*[A-Fa-f]$/, '') : name;
}

export interface Fila {
  id: string;
  label: string;
  n: number;
  personas: number;
  seguro: number;
  /** Grupo que lo contiene (curso → nivel → ciclo). */
  grupo: string;
  /** Oculta por tener pocos casos (o para que no se deduzca otra por resta). */
  oculta?: boolean;
}

export interface Estadisticas {
  total: number;
  personas: number;
  accidentes: number;
  seguros: number;
  motivos: Fila[];
  horas: Fila[];
  sinHora: number;
  meses: Fila[];
  ciclos: Fila[];
  niveles: Fila[];
  cursos: Fila[];
}

export function enAlcance(e: Rec, tipo: AlcanceTipo, valor: string, courses: Map<string, Rec>): boolean {
  if (tipo === 'colegio' || !valor) return true;
  const c = courses.get(s(e.course_id));
  return tipo === 'curso' ? e.course_id === valor : tipo === 'nivel' ? nivelDe(c) === valor : s(c?.ciclo) === valor;
}

export function periodos(year: number): { value: string; label: string; from: string; to: string }[] {
  return [
    { value: 'anio', label: `Año ${year}`, from: `${year}-01-01`, to: `${year}-12-31` },
    { value: 's1', label: 'Primer semestre', from: `${year}-03-01`, to: `${year}-07-31` },
    { value: 's2', label: 'Segundo semestre', from: `${year}-08-01`, to: `${year}-12-31` },
    ...MESES_NOMBRE.slice(2).map((m, i) => ({ value: String(i + 3).padStart(2, '0'), label: m, from: `${year}-${String(i + 3).padStart(2, '0')}-01`, to: `${year}-${String(i + 3).padStart(2, '0')}-31` })),
  ];
}

export function estadisticas(events: Rec[], courses: Rec[]): Estadisticas {
  const byId = new Map(courses.map((c) => [c.id, c]));
  const l = events.filter((e) => esAtencion(e) && vigente(e));
  const agrupar = (clave: (e: Rec) => { id: string; label: string; grupo?: string } | null): Fila[] => {
    const m = new Map<string, Fila & { p: Set<string> }>();
    for (const e of l) {
      const k = clave(e);
      if (!k) continue;
      const f = m.get(k.id) ?? { id: k.id, label: k.label, grupo: k.grupo ?? '', n: 0, personas: 0, seguro: 0, p: new Set<string>() };
      f.n++;
      if (activo(e)) f.seguro++;
      f.p.add(s(e.student_id));
      m.set(k.id, f);
    }
    return [...m.values()].map(({ p, ...f }) => ({ ...f, personas: p.size }));
  };
  const activo = (e: Rec) => esAccidente(e) && seguroDe(e).activado === true;
  const orden = new Map([...courses].sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0)).map((c, i) => [c.id, i]));
  const pos = (f: (c: Rec) => string) => {
    const m = new Map<string, number>();
    for (const c of courses) m.set(f(c), Math.min(m.get(f(c)) ?? 999, orden.get(c.id) ?? 999));
    return (a: Fila, b: Fila) => (m.get(a.id) ?? 999) - (m.get(b.id) ?? 999);
  };
  const ciclo = (c: Rec | undefined) => s(c?.ciclo) || 'Sin ciclo';
  return {
    total: l.length,
    personas: new Set(l.map((e) => s(e.student_id))).size,
    accidentes: l.filter(esAccidente).length,
    seguros: l.filter(activo).length,
    // Lo reservado de otra área llega sin contenido: se cuenta, pero su motivo no se puede clasificar.
    motivos: agrupar((e) => (e.restricted === true ? { id: 'reservado', label: 'Registro reservado' } : { id: grupoMotivo(e), label: grupoMotivo(e) })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)),
    horas: agrupar((e) => (horaDe(e) ? { id: horaDe(e).slice(0, 2), label: `${horaDe(e).slice(0, 2)}:00` } : null)).sort((a, b) => a.id.localeCompare(b.id)),
    sinHora: l.filter((e) => !horaDe(e)).length,
    meses: agrupar((e) => ({ id: s(e.date).slice(0, 7), label: MESES_NOMBRE[Number(s(e.date).slice(5, 7)) - 1] ?? '' })).sort((a, b) => a.id.localeCompare(b.id)),
    ciclos: agrupar((e) => ({ id: ciclo(byId.get(s(e.course_id))), label: ciclo(byId.get(s(e.course_id))), grupo: 'todo' })).sort(pos(ciclo)),
    niveles: agrupar((e) => ({ id: nivelDe(byId.get(s(e.course_id))) || '—', label: nivelDe(byId.get(s(e.course_id))) || 'Sin curso', grupo: ciclo(byId.get(s(e.course_id))) })).sort(pos(nivelDe)),
    cursos: agrupar((e) => ({ id: s(e.course_id), label: s(byId.get(s(e.course_id))?.name) || 'Sin curso', grupo: nivelDe(byId.get(s(e.course_id))) })).sort(pos((c) => c.id)),
  };
}

/** Oculta grupos con menos de `MINIMO_PERSONAS` y, si queda uno solo oculto en su conjunto, también el siguiente menor. */
export function ocultarPequenos(filas: Fila[]): Fila[] {
  const out = filas.map((f) => ({ ...f, oculta: f.personas < MINIMO_PERSONAS }));
  for (const g of new Set(out.map((f) => f.grupo))) {
    const l = out.filter((f) => f.grupo === g);
    if (l.filter((f) => f.oculta).length !== 1) continue;
    const otra = l.filter((f) => !f.oculta).sort((a, b) => a.n - b.n)[0];
    if (otra) otra.oculta = true;
  }
  // `seguro` puede señalar a una persona aunque el grupo sea grande.
  return out.map((f) => (f.oculta ? { ...f, n: 0, personas: 0, seguro: 0 } : { ...f, seguro: f.seguro > 0 && f.seguro < MINIMO_PERSONAS ? -1 : f.seguro }));
}

/** Versión para vistas que no son de enfermería. `null`: hay tan pocos casos que no se muestra nada. */
export function protegidas(x: Estadisticas): Estadisticas | null {
  if (x.personas < MINIMO_PERSONAS) return null;
  return {
    ...x,
    accidentes: x.accidentes > 0 && x.accidentes < MINIMO_PERSONAS ? -1 : x.accidentes,
    seguros: x.seguros > 0 && x.seguros < MINIMO_PERSONAS ? -1 : x.seguros,
    motivos: ocultarPequenos(x.motivos),
    horas: ocultarPequenos(x.horas),
    sinHora: 0,
    meses: ocultarPequenos(x.meses),
    ciclos: ocultarPequenos(x.ciclos),
    niveles: ocultarPequenos(x.niveles),
    cursos: ocultarPequenos(x.cursos),
  };
}

/** −1 marca una cifra protegida. */
export const cifra = (n: number) => (n < 0 ? `menos de ${MINIMO_PERSONAS}` : String(n));

export function filasEstadisticas(titulo: string, x: Estadisticas): { name: string; rows: (string | number)[][] }[] {
  const tabla = (label: string, l: Fila[]) => [[label, 'Atenciones', 'Estudiantes', 'Seguro escolar'], ...l.map((f) => (f.oculta ? [f.label, 'Pocos casos', '', ''] : [f.label, f.n, f.personas, f.seguro < 0 ? cifra(-1) : f.seguro]))];
  return [
    { name: 'Resumen', rows: [[titulo], ['Atenciones', x.total], ['Estudiantes atendidos', x.personas], ['Accidentes', x.accidentes < 0 ? cifra(-1) : x.accidentes], ['Seguro activado', x.seguros < 0 ? cifra(-1) : x.seguros]] },
    { name: 'Motivos', rows: tabla('Motivo', x.motivos) },
    { name: 'Meses', rows: tabla('Mes', x.meses) },
    { name: 'Horas', rows: tabla('Hora', x.horas) },
    { name: 'Cursos', rows: [...tabla('Ciclo', x.ciclos), [], ...tabla('Nivel', x.niveles), [], ...tabla('Curso', x.cursos)] },
  ];
}
