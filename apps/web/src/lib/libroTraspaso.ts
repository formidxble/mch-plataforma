/**
 * Ficha de traspaso por secciones (`course_sections`, docs/09): catálogo, avance, plazos, asignación, tareas de cada
 * persona, guardado y reinicio. Lógica pura: el servidor vuelve a imponer quién escribe cada sección.
 */
import { courseScope, effectivePerms, isRole } from '../../../../backends/shared/rbac';
import { estaActivo, nivelDe } from './pasoCurso';
import { newId, type MutateOp, type Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const lista = (v: unknown): string[] => (Array.isArray(v) ? v.map(s).filter(Boolean) : []);

export type Grupo = 1 | 2 | 3 | 4 | 5;
export type Panel = 'matricula' | 'notas' | 'riesgo' | 'disciplina' | 'asistencia' | 'convivencia' | 'pie' | 'salud' | 'resultados' | 'planes' | '';
export interface SeccionDef {
  key: string;
  titulo: string;
  ayuda: string;
  grupo: Grupo;
  tipo: 'texto' | 'foco' | 'ritmo' | 'sugerencias' | 'conclusion';
  /** Observación del profesor jefe. */
  docente: boolean;
  /** Se pide también en 4° medio (cierre de ciclo). */
  cierre: boolean;
  /** A quién se asigna sola. */
  asigna: 'jefe' | 'pie' | '';
  /** Datos de la plataforma que acompañan la sección. */
  panel: Panel;
  preguntas: string[];
  ejemplo: string;
}

export const GRUPOS: Record<Grupo, { titulo: string; ayuda: string }> = {
  1: { titulo: 'Trayectoria del curso', ayuda: 'Cómo empezó y cómo termina el año.' },
  2: { titulo: 'Fortalezas y desafíos', ayuda: 'Qué conviene mantener y qué hay que trabajar.' },
  3: { titulo: 'Estudiantes a focalizar', ayuda: 'A quién acompañar desde el inicio del próximo año y por qué, en pocas palabras.' },
  4: { titulo: 'Antecedentes del curso', ayuda: 'Lo que el próximo equipo necesita saber del grupo.' },
  5: { titulo: 'Conclusión y próximo año', ayuda: 'La síntesis final y las sugerencias para quien recibe el curso.' },
};

const S = (key: string, titulo: string, ayuda: string, grupo: Grupo, o: Partial<SeccionDef>): SeccionDef => ({ key, titulo, ayuda, grupo, tipo: 'texto', docente: false, cierre: false, asigna: '', panel: '', preguntas: [], ejemplo: '', ...o });
const JEFE = { docente: true, asigna: 'jefe' } as const;

export const SECCIONES: SeccionDef[] = [
  S('tray_ped', 'Trayectoria pedagógica', 'Cómo llegó el curso en marzo y cómo termina en lo académico.', 1, { ...JEFE, cierre: true, panel: 'notas', preguntas: ['¿Con qué nivel de base empezó el curso?', '¿Qué avances fueron más claros durante el año?', '¿Qué contenidos quedaron sin consolidar?'], ejemplo: 'El curso inició el año con diferencias importantes en comprensión lectora. Con el plan de lectura diaria, la mayoría logró leer con fluidez en el segundo semestre. Queda pendiente reforzar la resolución de problemas.' }),
  S('tray_conv', 'Trayectoria en convivencia y clima de aula', 'Cómo llegó el curso y cómo termina en relaciones, normas y clima.', 1, { ...JEFE, cierre: true, panel: 'convivencia', preguntas: ['¿Cómo se relacionaba el grupo en marzo y cómo se relaciona hoy?', '¿Qué normas costó instalar?', '¿Qué estrategias dieron resultado?'], ejemplo: 'Durante el primer semestre hubo conflictos frecuentes en los recreos. Los acuerdos de curso y las tutorías bajaron la frecuencia y hoy el grupo resuelve la mayoría de los desacuerdos conversando.' }),
  S('fort_ped', 'Fortalezas pedagógicas', 'Prácticas, hábitos o intereses del curso que funcionan y conviene mantener.', 2, { ...JEFE, cierre: true, preguntas: ['¿Qué actividades motivan más al curso?', '¿Qué hábitos de estudio están instalados?'], ejemplo: 'Responden muy bien al trabajo en parejas y a los proyectos con producto final. Llegan con materiales y cumplen las tareas breves.' }),
  S('fort_conv', 'Fortalezas en convivencia', 'Lo que ayuda al buen clima del curso.', 2, { ...JEFE, cierre: true, preguntas: ['¿Qué rutinas o acuerdos conviene mantener?', '¿Cómo participan las familias?'], ejemplo: 'Es un curso acogedor con quienes se integran. Mantener la asamblea de los viernes y los encargados semanales.' }),
  S('des_ped', 'Desafíos pedagógicos', 'Lo que el próximo equipo debería trabajar en aprendizaje.', 2, { ...JEFE, preguntas: ['¿Qué habilidad conviene priorizar en marzo?', '¿Qué apoyo no alcanzó a funcionar?'], ejemplo: 'Priorizar operaciones básicas durante marzo y mantener el reforzamiento de lectura para un tercio del curso.' }),
  S('des_conv', 'Desafíos en convivencia', 'Lo que el próximo equipo debería trabajar en convivencia.', 2, { ...JEFE, preguntas: ['¿Qué situaciones se repiten?', '¿Qué acuerdos hay que renovar en marzo?'], ejemplo: 'Reforzar el uso responsable de redes sociales y revisar los puestos de la sala al iniciar el año.' }),
  S('foco_ped', 'Ámbito pedagógico', 'Estudiantes que necesitan seguimiento académico y el motivo.', 3, { ...JEFE, tipo: 'foco', preguntas: ['¿Quién necesita apoyo desde la primera semana?', '¿Quién podría avanzar más con desafíos adicionales?'] }),
  S('foco_disc', 'Ámbito disciplinario y de convivencia', 'Estudiantes que necesitan seguimiento de convivencia o conducta y el motivo.', 3, { ...JEFE, tipo: 'foco', preguntas: ['¿Quién necesita un adulto de referencia?', '¿Qué estrategia ha funcionado con cada estudiante?'] }),
  S('matricula', 'Matrícula', 'Incorporaciones, retiros y su contexto.', 4, { cierre: true, panel: 'matricula', preguntas: ['¿Hubo ingresos o retiros durante el año y por qué?', '¿Se esperan cambios para el próximo año?'] }),
  S('rendimiento', 'Rendimiento por asignatura', 'Lectura de los promedios del curso y de las asignaturas más descendidas.', 4, { cierre: true, panel: 'notas', preguntas: ['¿Qué asignaturas requieren atención?', '¿A qué se atribuyen los resultados?'] }),
  S('dia', 'Resultados DIA', 'Lectura de los resultados del Diagnóstico Integral de Aprendizajes.', 4, { panel: 'resultados', preguntas: ['¿Qué ejes avanzaron entre el inicio y el cierre?', '¿Qué eje conviene priorizar?'] }),
  S('riesgo', 'Riesgo de repitencia', 'Estudiantes que repiten o estuvieron en riesgo, y los apoyos realizados.', 4, { cierre: true, panel: 'riesgo', preguntas: ['¿Quiénes estuvieron en riesgo y qué apoyo recibieron?', '¿Qué seguimiento se necesita en marzo?'] }),
  S('asistencia', 'Asistencia', 'Inasistencias reiteradas, causas conocidas y apoyos realizados.', 4, { cierre: true, panel: 'asistencia', preguntas: ['¿Qué causas se repiten?', '¿Qué acciones con las familias funcionaron?'] }),
  S('disciplina', 'Disciplina', 'Cumplimiento de normas durante el año y medidas aplicadas, en términos generales.', 4, { panel: 'disciplina', preguntas: ['¿Qué normas costó cumplir?', '¿Qué medidas formativas dieron resultado?'] }),
  S('convivencia', 'Convivencia escolar', 'Situaciones del año, acuerdos y normas que conviene mantener o cambiar.', 4, { cierre: true, panel: 'convivencia', preguntas: ['¿Qué situaciones marcaron el año?', '¿Qué acuerdos siguen vigentes?'] }),
  S('socioemocional', 'Situación socioemocional y familiar', 'Necesidades de apoyo del grupo, sin detalles sensibles ni casos identificables.', 4, { preguntas: ['¿Qué apoyos del grupo conviene mantener?', '¿Hay redes o talleres para las familias?'] }),
  S('salud', 'Salud en términos generales', 'Lo que hay que considerar para el cuidado del curso, sin diagnósticos ni medicamentos.', 4, { panel: 'salud', preguntas: ['¿Qué cuidados generales necesita el curso?', '¿Con quién confirmar los casos particulares?'], ejemplo: 'Hay estudiantes con indicaciones de cuidado en actividad física. Confirmar en marzo con enfermería y las familias.' }),
  S('pie', 'Programa de Integración (PIE)', 'Apoyos del año, avances y evaluaciones pendientes.', 4, { asigna: 'pie', panel: 'pie', preguntas: ['¿Qué apoyos funcionaron mejor en el aula?', '¿Qué evaluaciones quedan pendientes?'] }),
  S('aprendizaje', 'Dificultades sin diagnóstico', 'Necesidades observadas que convendría evaluar el próximo año.', 4, { asigna: 'pie', preguntas: ['¿Qué dificultades se observan sin evaluación?', '¿Qué derivaciones quedan en curso?'] }),
  S('ritmo', 'Ritmo de trabajo', 'Cómo avanzó el curso con el programa y la priorización curricular.', 4, { tipo: 'ritmo', preguntas: ['¿Qué parte del programa quedó sin ver?', '¿Cuánto tiempo necesitan para cerrar una actividad?'] }),
  S('talleres', 'Talleres', 'Talleres realizados este año y los que se piden para el próximo.', 4, { panel: 'planes', preguntas: ['¿Qué talleres hubo y cómo resultaron?', '¿Cuáles se necesitan el próximo año?'] }),
  S('otros', 'Otros antecedentes', 'Cualquier otro dato útil para el próximo equipo.', 4, { cierre: true }),
  S('sugerencias', 'Sugerencias para el año siguiente', 'Acciones concretas para quien recibe el curso. Solo las marcadas pasan a la conclusión.', 5, { tipo: 'sugerencias' }),
  S('conclusion', 'Conclusión final', 'Síntesis del curso. Al cerrarla queda como registro del curso.', 5, { tipo: 'conclusion', cierre: true }),
];
export const SECCION: Record<string, SeccionDef> = Object.fromEntries(SECCIONES.map((x) => [x.key, x]));
/** Las que completa el equipo; la conclusión y las sugerencias las cierra UTP y no cuentan en el avance. */
const DEL_EQUIPO = (d: SeccionDef) => d.grupo !== 5;

export const RITMOS = [
  { value: 'muy_bueno', label: 'Muy bueno: avanza con agilidad y necesita desafíos adicionales' },
  { value: 'bueno', label: 'Bueno: cumplió lo planificado' },
  { value: 'apoyo', label: 'Necesita apoyo: hubo que ajustar o priorizar' },
];

export type Estado = 'pendiente' | 'en_proceso' | 'lista';
export const ESTADO: Record<Estado, { label: string; tone: 'neutral' | 'warn' | 'ok' }> = {
  pendiente: { label: 'Sin comenzar', tone: 'neutral' },
  en_proceso: { label: 'En proceso', tone: 'warn' },
  lista: { label: 'Lista', tone: 'ok' },
};

export const fichaTraspaso = (year: number) => `traspaso_${year}`;
export const fichaNuevo = (year: number) => `nuevo_${year}`;
/** Curso de destino visto como curso nuevo: aunque sea 4° medio, todavía no egresa. */
export const comoNuevo = (course: Rec, nombre: string): Rec => ({ ...course, name: nombre, proyeccion: true });
export const esCierre = (course: Rec | undefined): boolean => !!course && course.proyeccion !== true && (course.es_cierre_ciclo === true || nivelDe(course)?.nivel === 13);

/** Cursos activos en el orden del colegio. */
export function cursosEnOrden(courses: Rec[]): Rec[] {
  const n = (c: Rec) => (Number.isFinite(Number(c.orden)) && c.orden !== '' && c.orden !== undefined && c.orden !== null ? Number(c.orden) : 999);
  return courses.filter((c) => c.status !== 'inactivo').sort((a, b) => n(a) - n(b) || s(a.name).localeCompare(s(b.name), 'es'));
}

export type Filas = Map<string, Map<string, Rec>>;
/** Filas de una ficha por curso y sección. Si hubiera dos de la misma sección, vale la última guardada. */
export function filasDe(rows: Rec[], ficha: string): Filas {
  const out: Filas = new Map();
  for (const r of rows) {
    if (r.ficha !== ficha) continue;
    const c = s(r.course_id);
    const m = out.get(c) ?? new Map<string, Rec>();
    const prev = m.get(s(r.seccion));
    if (!prev || r.rev > prev.rev) m.set(s(r.seccion), r);
    out.set(c, m);
  }
  return out;
}
const NADA: ReadonlyMap<string, Rec> = new Map();
export const filasCurso = (f: Filas, courseId: string): ReadonlyMap<string, Rec> => f.get(courseId) ?? NADA;

export interface Item {
  texto: string;
  student_id?: string;
}
export const itemsDe = (r: Rec | undefined): Item[] => (Array.isArray(r?.items) ? (r.items as unknown[]) : []).map(obj).map((x) => ({ ...x, texto: s(x.texto) }) as Item);
export const dataDe = (r: Rec | undefined) => obj(r?.data);

export function tieneContenido(r: Rec | undefined): boolean {
  if (!r) return false;
  const d = dataDe(r);
  return s(r.texto).trim() !== '' || itemsDe(r).length > 0 || d.ninguno === true || s(d.ritmo) !== '';
}
export function estadoDe(r: Rec | undefined): Estado {
  if (!r) return 'pendiente';
  if (r.status === 'lista') return 'lista';
  return r.status === 'en_proceso' || tieneContenido(r) ? 'en_proceso' : 'pendiente';
}
/** Borrador hecho con datos o IA que nadie ha revisado. */
export const porRevisar = (r: Rec | undefined): boolean => {
  const a = obj(dataDe(r).auto);
  return Object.keys(a).length > 0 && a.revisado !== true;
};

/** Secciones que se piden al curso, más las que ya tienen contenido aunque no se pidan. */
export function seccionesDe(course: Rec | undefined, filas: ReadonlyMap<string, Rec>): SeccionDef[] {
  const cierre = esCierre(course);
  return SECCIONES.filter((d) => !cierre || d.cierre || tieneContenido(filas.get(d.key)));
}
export const sePide = (d: SeccionDef, course: Rec | undefined): boolean => DEL_EQUIPO(d) && (!esCierre(course) || d.cierre);

export interface Avance {
  total: number;
  listas: number;
  enProceso: number;
  pct: number;
  faltan: SeccionDef[];
  sinAsignar: SeccionDef[];
  concluida: boolean;
}
export function avanceDe(course: Rec | undefined, filas: ReadonlyMap<string, Rec>): Avance {
  const pide = SECCIONES.filter((d) => sePide(d, course));
  const est = pide.map((d) => estadoDe(filas.get(d.key)));
  const listas = est.filter((e) => e === 'lista').length;
  return {
    total: pide.length,
    listas,
    enProceso: est.filter((e) => e === 'en_proceso').length,
    pct: pide.length ? Math.round((listas / pide.length) * 100) : 0,
    faltan: pide.filter((_, i) => est[i] !== 'lista'),
    sinAsignar: pide.filter((d) => estadoDe(filas.get(d.key)) !== 'lista' && encargados(filas.get(d.key)).length === 0),
    concluida: s(dataDe(filas.get('conclusion')).evento_id) !== '',
  };
}

export const encargados = (r: Rec | undefined): string[] => [...new Set([s(r?.responsible_id), ...lista(r?.colaborador_ids)].filter(Boolean))];

// ── Plazo ──

export interface Excepcion {
  tipo: 'usuario' | 'curso';
  id: string;
  fecha: string;
  motivo: string;
}
export interface Guia {
  preguntas: string[];
  ejemplo: string;
}
export interface Config {
  fecha_tope: string;
  excepciones: Excepcion[];
  guias: Record<string, Guia>;
}
export const CONFIG_ID = 'lcf_traspaso';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function leerConfig(rows: Rec[]): Config & { rev: number } {
  const r = rows.find((x) => x.id === CONFIG_ID);
  const guias: Record<string, Guia> = {};
  for (const [k, v] of Object.entries(obj(r?.guias))) guias[k] = { preguntas: lista(obj(v).preguntas), ejemplo: s(obj(v).ejemplo) };
  const excepciones = (Array.isArray(r?.excepciones) ? (r.excepciones as unknown[]) : [])
    .map(obj)
    .filter((x) => (x.tipo === 'usuario' || x.tipo === 'curso') && s(x.id) && FECHA.test(s(x.fecha)))
    .map((x) => ({ tipo: x.tipo as Excepcion['tipo'], id: s(x.id), fecha: s(x.fecha), motivo: s(x.motivo) }));
  return { rev: r?.rev ?? 0, fecha_tope: FECHA.test(s(r?.fecha_tope)) ? s(r?.fecha_tope) : '', excepciones, guias };
}
export const opConfig = (c: Config, rev: number): MutateOp => ({ table: 'libro_config', op: 'upsert', id: CONFIG_ID, expectedRev: rev, data: { clave: 'traspaso', fecha_tope: c.fecha_tope, excepciones: c.excepciones, guias: c.guias } });

export function guiaDe(key: string, c: Config): Guia {
  const base = SECCION[key];
  const own = c.guias[key];
  return { preguntas: own?.preguntas.length ? own.preguntas : (base?.preguntas ?? []), ejemplo: own?.ejemplo || (base?.ejemplo ?? '') };
}

/** Fecha de una sección: la propia; si no, la excepción más amplia de la persona o del curso; si no, la común. */
export function plazoDe(c: Config, courseId: string, r: Rec | undefined, userId = ''): string {
  if (s(r?.due_date)) return s(r?.due_date);
  const personas = userId ? [userId] : encargados(r);
  const ex = c.excepciones.filter((x) => (x.tipo === 'curso' ? x.id === courseId : personas.includes(x.id))).map((x) => x.fecha);
  return ex.length ? ex.sort().at(-1)! : c.fecha_tope;
}
export function textoPlazo(fecha: string, hoy: string): { texto: string; vencido: boolean; dias: number } | null {
  if (!FECHA.test(fecha)) return null;
  const dias = Math.round((Date.parse(`${fecha}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86_400_000);
  const texto = dias < 0 ? `Venció hace ${-dias} ${dias === -1 ? 'día' : 'días'}` : dias === 0 ? 'Vence hoy' : dias === 1 ? 'Vence mañana' : `Quedan ${dias} días`;
  return { texto, vencido: dias < 0, dias };
}

// ── Personas ──

/** Personas a quienes se puede asignar una sección del curso: el servidor no les mostraría la de un curso ajeno. */
export function asignables(users: Rec[], courseId: string): Rec[] {
  return users
    .filter((u) => {
      const role = s(u.role);
      if (!isRole(role) || (u.status !== undefined && u.status !== 'active')) return false;
      if (!effectivePerms(role, u.perms, u.revoked_perms).includes('libro.course_events')) return false;
      const scope = courseScope(role, u.assigned_courses);
      return scope.includes('*') || scope.includes(courseId);
    })
    .sort((a, b) => `${s(a.apellidos)} ${s(a.nombres)}`.localeCompare(`${s(b.apellidos)} ${s(b.nombres)}`, 'es'));
}

export interface Tarea {
  course: Rec;
  def: SeccionDef;
  fila: Rec;
  estado: Estado;
  plazo: string;
  vencida: boolean;
}
export function tareasDe(userId: string, courses: Rec[], filas: Filas, c: Config, hoy: string): Tarea[] {
  const out: Tarea[] = [];
  for (const course of cursosEnOrden(courses)) {
    const f = filasCurso(filas, course.id);
    for (const def of SECCIONES) {
      const fila = f.get(def.key);
      if (!fila || !encargados(fila).includes(userId)) continue;
      if (DEL_EQUIPO(def) && !sePide(def, course)) continue;
      const estado = estadoDe(fila);
      const plazo = plazoDe(c, course.id, fila, userId);
      out.push({ course, def, fila, estado, plazo, vencida: estado !== 'lista' && plazo !== '' && plazo < hoy });
    }
  }
  return out;
}

export interface AvancePersona {
  userId: string;
  total: number;
  listas: number;
  vencidas: number;
  pct: number;
  cursos: string[];
  faltan: Tarea[];
}
export function avancePersonas(courses: Rec[], filas: Filas, c: Config, hoy: string): AvancePersona[] {
  const ids = new Set<string>();
  for (const m of filas.values()) for (const r of m.values()) for (const u of encargados(r)) ids.add(u);
  return [...ids]
    .map((userId) => {
      const t = tareasDe(userId, courses, filas, c, hoy);
      const listas = t.filter((x) => x.estado === 'lista').length;
      return { userId, total: t.length, listas, vencidas: t.filter((x) => x.vencida).length, pct: t.length ? Math.round((listas / t.length) * 100) : 0, cursos: [...new Set(t.map((x) => x.course.id))], faltan: t.filter((x) => x.estado !== 'lista') };
    })
    .filter((x) => x.total > 0)
    .sort((a, b) => a.pct - b.pct || b.faltan.length - a.faltan.length);
}

// ── Escritura ──

/** Campos de la fila sin los que asigna el servidor. */
function cuerpo(r: Rec): Record<string, unknown> {
  const { id: _i, rev: _r, updated_at: _a, updated_by: _b, deleted_at: _d, schema_v: _s, ...rest } = r;
  return rest;
}
/**
 * Id de la primera fila de una sección: igual para todos, así dos personas no crean dos filas a la vez. Un curso nuevo se
 * puede eliminar y volver a preparar: ahí el id fijo ya estaría usado, y se usa uno propio.
 */
export const idSeccion = (ficha: string, courseId: string, key: string) => (ficha.startsWith('nuevo_') ? newId('cse_') : `cse_${ficha}_${courseId}_${key}`);
const vacia = (ficha: string, courseId: string, key: string): Record<string, unknown> => ({ course_id: courseId, ficha, seccion: key, responsible_id: '', colaborador_ids: [], status: 'pendiente', due_date: '', texto: '', items: [], data: {} });

export function opSeccion(ficha: string, courseId: string, key: string, fila: Rec | undefined, cambios: Record<string, unknown>): MutateOp {
  const data = { ...(fila ? cuerpo(fila) : vacia(ficha, courseId, key)), ...cambios };
  return { table: 'course_sections', op: 'upsert', id: fila?.id ?? idSeccion(ficha, courseId, key), expectedRev: fila?.rev ?? 0, data };
}

export interface Contenido {
  texto?: string;
  items?: unknown[];
  data?: Record<string, unknown>;
}
export interface Firma {
  hoy: string;
  por: string;
}
/** Guardado de una sección: queda firmada y, si venía de un borrador, revisada. */
export function opGuardar(ficha: string, courseId: string, key: string, fila: Rec | undefined, x: Contenido, status: Estado, f: Firma): MutateOp {
  const prev = dataDe(fila);
  const data: Record<string, unknown> = { ...prev, ...x.data, firma: { fecha: f.hoy, por: f.por } };
  if (Object.keys(obj(prev.auto)).length) data.auto = { ...obj(prev.auto), revisado: true, revisado_por: f.por };
  return opSeccion(ficha, courseId, key, fila, { ...(x.texto !== undefined ? { texto: x.texto.trim() } : {}), ...(x.items ? { items: x.items } : {}), data, status });
}
/** Borrador hecho con datos o IA: queda en proceso y por revisar. */
export function opBorrador(ficha: string, courseId: string, key: string, fila: Rec | undefined, x: Contenido, origen: 'datos' | 'ia' | 'origen', hoy: string): MutateOp {
  return opSeccion(ficha, courseId, key, fila, { ...(x.texto !== undefined ? { texto: x.texto.trim() } : {}), ...(x.items ? { items: x.items } : {}), data: { ...dataDe(fila), ...x.data, auto: { fecha: hoy, origen, revisado: false } }, status: 'en_proceso' });
}

/** ¿Se puede dar por lista? Texto explica qué falta. */
export function faltaPara(def: SeccionDef, x: { texto: string; items: unknown[]; data: Record<string, unknown> }): string {
  if (def.tipo === 'foco') {
    if (x.data.ninguno === true || x.items.length) return x.items.every((i) => s(obj(i).texto).trim()) ? '' : 'Indique el motivo de cada estudiante.';
    return 'Agregue estudiantes o marque que no hay a quién focalizar.';
  }
  if (def.tipo === 'ritmo' && !s(x.data.ritmo)) return 'Elija el ritmo de trabajo del curso.';
  if (def.tipo === 'ritmo') return '';
  if (def.tipo === 'sugerencias') return x.items.length ? '' : 'Agregue al menos una sugerencia.';
  return x.texto.trim() ? '' : 'Escriba el contenido de la sección.';
}

export interface Asignacion {
  course: Rec;
  def: SeccionDef;
  userId: string;
}
export interface Propuesta {
  asignar: Asignacion[];
  /** Cursos donde falta la persona o no tiene el curso a su cargo. */
  avisos: { course: Rec; falta: 'jefe' | 'pie'; motivo: string }[];
}
/** Asignación automática: observaciones al profesor jefe y PIE a su profesional. Nunca cambia lo ya asignado. */
export function proponerAsignacion(courses: Rec[], users: Rec[], filas: Filas): Propuesta {
  const out: Propuesta = { asignar: [], avisos: [] };
  for (const course of cursosEnOrden(courses)) {
    const f = filasCurso(filas, course.id);
    const ok = new Set(asignables(users, course.id).map((u) => u.id));
    const persona = { jefe: s(course.profesor_jefe_id), pie: [s(course.profesor_pie_id), ...lista(course.equipo_pie_ids)].find((id) => ok.has(id)) ?? s(course.profesor_pie_id) };
    for (const tipo of ['jefe', 'pie'] as const) {
      const faltan = SECCIONES.filter((d) => d.asigna === tipo && sePide(d, course) && encargados(f.get(d.key)).length === 0);
      if (!faltan.length) continue;
      const userId = persona[tipo];
      if (!userId || !ok.has(userId)) {
        if (tipo === 'jefe' || userId) out.avisos.push({ course, falta: tipo, motivo: userId ? 'no tiene este curso a su cargo' : 'el curso no tiene profesor jefe registrado' });
        continue;
      }
      for (const def of faltan) out.asignar.push({ course, def, userId });
    }
  }
  return out;
}
export function opsAsignar(ficha: string, list: Asignacion[], filas: Filas, hoy: string, auto: boolean): MutateOp[] {
  return list.map(({ course, def, userId }) => {
    const fila = filasCurso(filas, course.id).get(def.key);
    return opSeccion(ficha, course.id, def.key, fila, { responsible_id: userId, data: { ...dataDe(fila), asignado: { fecha: hoy, auto } } });
  });
}

export const FRASE_REINICIO = 'REINICIAR';
/**
 * Reinicio: elimina las filas (quedan en la planilla con su fecha de eliminación) y crea otras vacías con id nuevo. La
 * asignación y el plazo propio se conservan si se pide.
 */
export function opsReiniciar(filas: Rec[], o: { conservarAsignacion: boolean; motivo: string; hoy: string; por: string }, makeId: (prefix: string) => string): MutateOp[] {
  const reinicio = { fecha: o.hoy, por: o.por, motivo: o.motivo.trim() };
  return [
    ...filas.map((r): MutateOp => ({ table: 'course_sections', op: 'delete', id: r.id, expectedRev: r.rev })),
    ...filas.map((r): MutateOp => {
      const asig = o.conservarAsignacion;
      const data = { ...(asig && dataDe(r).asignado ? { asignado: dataDe(r).asignado } : {}), reinicio };
      return { table: 'course_sections', op: 'upsert', id: makeId('cse_'), expectedRev: 0, data: { ...vacia(s(r.ficha), s(r.course_id), s(r.seccion)), ...(r.lector_ids ? { lector_ids: r.lector_ids } : {}), ...(asig ? { responsible_id: s(r.responsible_id), colaborador_ids: lista(r.colaborador_ids), due_date: s(r.due_date) } : {}), data } };
    }),
  ];
}

// ── Sugerencias y conclusión ──

export interface Sugerencia {
  texto: string;
  detalle: string;
  ambito: string;
  elegida: boolean;
  origen: 'ia' | 'propia';
}
export const AMBITOS = ['Pedagógico', 'Convivencia', 'Asistencia', 'PIE y apoyos', 'Familias', 'Gestión'];
export const sugerenciasDe = (r: Rec | undefined): Sugerencia[] =>
  itemsDe(r).map((x) => {
    const o = x as unknown as Record<string, unknown>;
    return { texto: s(o.texto), detalle: s(o.detalle), ambito: s(o.ambito), elegida: o.elegida !== false, origen: o.origen === 'ia' ? 'ia' : 'propia' };
  });

export interface Conclusion {
  texto: string;
  fortalezas: string;
  desafios: string;
  recomendaciones: string;
}
const lineas = (v: unknown): string => (Array.isArray(v) ? v.map(s).filter(Boolean).join('\n') : s(v));
export function conclusionDe(r: Rec | undefined): Conclusion {
  const d = dataDe(r);
  return { texto: s(r?.texto), fortalezas: lineas(d.fortalezas), desafios: lineas(d.desafios), recomendaciones: lineas(d.recomendaciones) };
}
const enLista = (v: string): string[] => v.split('\n').map((x) => x.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);

/** Texto para la conclusión sin IA, tomado de las secciones ya escritas. */
export function conclusionDesdeSecciones(filas: ReadonlyMap<string, Rec>): Conclusion {
  const t = (...keys: string[]) => keys.map((k) => s(filas.get(k)?.texto).trim()).filter(Boolean).join('\n');
  const sug = sugerenciasDe(filas.get('sugerencias')).filter((x) => x.elegida);
  return { texto: t('tray_ped', 'tray_conv'), fortalezas: t('fort_ped', 'fort_conv'), desafios: t('des_ped', 'des_conv'), recomendaciones: sug.map((x) => (x.detalle ? `${x.texto}: ${x.detalle}` : x.texto)).join('\n') };
}

/** Guarda la conclusión y su registro del curso (`cierre_traspaso`). Reabrir y volver a cerrar actualiza el mismo. */
export function opsConcluir(ficha: string, course: Rec, filas: ReadonlyMap<string, Rec>, c: Conclusion, evento: Rec | undefined, o: { area: string; ia: boolean; idEvento: string } & Firma): MutateOp[] {
  const fila = filas.get('conclusion');
  const id = evento?.id ?? o.idEvento;
  const sug = sugerenciasDe(filas.get('sugerencias')).filter((x) => x.elegida);
  const prev = evento ? cuerpo(evento) : {};
  return [
    {
      table: 'course_events',
      op: 'upsert',
      id,
      expectedRev: evento?.rev ?? 0,
      data: {
        ...prev,
        course_id: course.id,
        area: evento ? evento.area : o.area,
        kind: 'cierre_traspaso',
        date: evento ? evento.date : o.hoy,
        summary: c.texto.trim(),
        flags: { ...obj(prev.flags), ...(esCierre(course) ? { es_cierre_ciclo: true } : {}), ...(o.ia ? { sintesis_ia: true } : {}) },
        details: { ...obj(prev.details), fortalezas: c.fortalezas.trim(), desafios: c.desafios.trim(), recomendaciones: c.recomendaciones.trim(), sugerencias: sug.map((x) => (x.detalle ? `${x.texto}: ${x.detalle}` : x.texto)).join('\n'), ficha },
      },
    },
    opGuardar(ficha, course.id, 'conclusion', fila, { texto: c.texto, data: { fortalezas: enLista(c.fortalezas), desafios: enLista(c.desafios), recomendaciones: enLista(c.recomendaciones), evento_id: id } }, 'lista', o),
  ];
}

// ── Curso nuevo ──

export const plano = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const run = (v: string) => v.replace(/[^0-9kK]/g, '').toLowerCase();

export interface Coincidencias {
  ids: string[];
  /** Líneas que no calzan con nadie. */
  sinCalce: string[];
  /** Líneas que calzan con más de una persona. */
  dudosas: { linea: string; ids: string[] }[];
}
/** Busca estudiantes por RUN o por nombre completo (en cualquier orden) en una lista pegada o leída de una planilla. */
export function calzarEstudiantes(lineasIn: string[], students: Rec[]): Coincidencias {
  const activos = students.filter(estaActivo);
  const porRun = new Map(activos.filter((x) => run(s(x.rut)).length >= 7).map((x) => [run(s(x.rut)), x.id]));
  const nombres = activos.map((x) => ({ id: x.id, w: new Set(plano(`${s(x.nombres)} ${s(x.apellido_paterno)} ${s(x.apellido_materno)}`).split(' ')) }));
  const out: Coincidencias = { ids: [], sinCalce: [], dudosas: [] };
  for (const raw of lineasIn) {
    const linea = raw.trim();
    if (!linea) continue;
    const byRun = [...linea.matchAll(/\d[\d.]{5,11}-?[\dkK]/g)].map((m) => porRun.get(run(m[0]))).find(Boolean);
    if (byRun) {
      out.ids.push(byRun);
      continue;
    }
    const words = plano(linea.replace(/[\d.-]+[kK]?\b/g, ' ')).split(' ').filter((w) => w.length > 1);
    if (words.length < 2) {
      if (words.length || /\d{6}/.test(linea)) out.sinCalce.push(linea);
      continue;
    }
    // Todas las palabras de la línea están en el nombre, o el nombre completo está en la línea.
    const hit = nombres.filter((n) => words.every((w) => n.w.has(w)) || (n.w.size >= 3 && [...n.w].every((w) => words.includes(w))));
    if (hit.length === 1) out.ids.push(hit[0]!.id);
    else if (hit.length) out.dudosas.push({ linea, ids: hit.map((h) => h.id) });
    else out.sinCalce.push(linea);
  }
  out.ids = [...new Set(out.ids)];
  return out;
}

export interface CursoNuevo {
  fila: Rec;
  course: Rec | undefined;
  nombre: string;
  studentIds: string[];
  jefeId: string;
}
export function cursosNuevos(rows: Rec[], ficha: string, courses: Rec[]): CursoNuevo[] {
  return [...filasDe(rows, ficha).entries()]
    .flatMap(([courseId, m]) => {
      const fila = m.get('curso_nuevo');
      if (!fila) return [];
      const d = dataDe(fila);
      const course = courses.find((c) => c.id === courseId);
      return [{ fila, course, nombre: s(d.nombre) || s(course?.name), studentIds: lista(d.student_ids), jefeId: s(d.profesor_jefe_id) }];
    })
    .sort((a, b) => Number(a.course?.orden ?? 999) - Number(b.course?.orden ?? 999));
}

export interface Origen {
  course: Rec | undefined;
  courseId: string;
  n: number;
}
export function composicion(studentIds: string[], students: Map<string, Rec>, courses: Map<string, Rec>): Origen[] {
  const n = new Map<string, number>();
  for (const id of studentIds) {
    const c = s(students.get(id)?.course_id);
    n.set(c, (n.get(c) ?? 0) + 1);
  }
  return [...n.entries()].map(([courseId, x]) => ({ courseId, course: courses.get(courseId), n: x })).sort((a, b) => b.n - a.n);
}

/** Lo que las fichas de origen aportan a cada sección del curso nuevo (sin IA). Los focos, solo de quienes pasan. */
export function traerDeOrigen(studentIds: string[], origen: Origen[], traspaso: Filas): Record<string, Contenido> {
  const van = new Set(studentIds);
  const out: Record<string, Contenido> = {};
  for (const def of SECCIONES) {
    if (def.grupo === 5) continue;
    if (def.tipo === 'foco') {
      const vistos = new Map<string, string>();
      for (const o of origen) for (const i of itemsDe(filasCurso(traspaso, o.courseId).get(def.key))) if (i.student_id && van.has(i.student_id)) vistos.set(i.student_id, i.texto);
      if (vistos.size) out[def.key] = { items: [...vistos].map(([student_id, texto]) => ({ student_id, texto })) };
      continue;
    }
    // Matrícula, notas y asistencia se calculan con los estudiantes elegidos: el texto del curso de origen no aplica.
    if (['matricula', 'rendimiento', 'riesgo', 'asistencia', 'ritmo'].includes(def.key)) continue;
    const partes = origen
      .map((o) => ({ o, t: s(filasCurso(traspaso, o.courseId).get(def.key)?.texto).trim() }))
      .filter((x) => x.t)
      .map(({ o, t }) => `Desde ${s(o.course?.name) || 'otro curso'} (${o.n} ${o.n === 1 ? 'estudiante' : 'estudiantes'}): ${t}`);
    if (partes.length) out[def.key] = { texto: partes.join('\n\n').slice(0, 11_000) };
  }
  return out;
}

/** Guarda la lista del curso nuevo. Quien lo recibirá (`lector_ids`) puede consultar toda la proyección. */
export function opsCursoNuevo(ficha: string, courseId: string, filas: ReadonlyMap<string, Rec>, x: { nombre: string; studentIds: string[]; jefeId: string }): MutateOp[] {
  const lector_ids = x.jefeId ? [x.jefeId] : [];
  const fila = filas.get('curso_nuevo');
  const cab = opSeccion(ficha, courseId, 'curso_nuevo', fila, { status: 'en_proceso', lector_ids, data: { ...dataDe(fila), nombre: x.nombre.trim(), student_ids: x.studentIds, profesor_jefe_id: x.jefeId } });
  return [
    cab,
    ...[...filas.values()].filter((r) => r.seccion !== 'curso_nuevo' && lista(r.lector_ids).join() !== lector_ids.join()).map((r) => opSeccion(ficha, courseId, s(r.seccion), r, { lector_ids })),
  ];
}

/** Estudiantes que estaban en el curso ese año (también después del paso de curso). */
export function estudiantesDe(students: Rec[], courseId: string, year: number, activeYear: number): Rec[] {
  return students.filter((x) => {
    const h = (Array.isArray(x.historial_cursos) ? (x.historial_cursos as unknown[]) : []).map(obj).find((e) => Number(e.anio) === year);
    if (h) return s(h.curso) === courseId;
    return Number(x.promoted_year) > year ? year === activeYear - 1 && s(obj(x.paso_curso).desde) === courseId : s(x.course_id) === courseId;
  });
}

/** Cursos de `year` de los que vienen quienes hoy están en el curso (para saber qué ficha consultar). */
export function cursosDeOrigen(students: Rec[], courseId: string, year: number, courses: Map<string, Rec>): Origen[] {
  const n = new Map<string, number>();
  for (const x of students) {
    if (s(x.course_id) !== courseId || !estaActivo(x)) continue;
    const h = (Array.isArray(x.historial_cursos) ? (x.historial_cursos as unknown[]) : []).map(obj).find((e) => Number(e.anio) === year);
    const from = s(h?.curso) || s(obj(x.paso_curso).desde);
    if (from) n.set(from, (n.get(from) ?? 0) + 1);
  }
  return [...n.entries()].map(([id, x]) => ({ courseId: id, course: courses.get(id), n: x })).sort((a, b) => b.n - a.n);
}
