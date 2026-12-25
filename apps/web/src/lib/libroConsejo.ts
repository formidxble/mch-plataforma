/**
 * Consejo de promoción (Decreto 67/2018 de Evaluación, arts. 7, 8, 10, 11 y 12). Lógica pura: quién requiere análisis según
 * notas y asistencia, brecha con el curso, resoluciones y plan de acompañamiento. Es una ayuda: decide el consejo.
 */
import { storedTotals } from '../../../../backends/shared/attendance';
import { cursoOrigen, estaActivo, nivelDe, yaPaso, type Decision } from './pasoCurso';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const plain = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Umbrales del decreto (no son configurables). */
export const D67 = {
  aprobacion: 4,
  /** Promedio final mínimo con 1 y con 2 asignaturas reprobadas, incluidas estas. */
  promedioCon1: 4.5,
  promedioCon2: 5,
  asistencia: 85,
  url: 'https://www.bcn.cl/leychile/navegar?idNorma=1127255',
} as const;

/** Días de clases del año si el colegio no los definió (`variables.dias_totales_clases`). */
export const DIAS_CLASES = 180;

/** Días de clases definidos por el colegio, o la cifra habitual. */
export function diasDeClases(variables: Rec[]): number {
  const v = variables.find((x) => x.id === 'var_dias_totales_clases');
  const n = Number(v?.value ?? v?.valor);
  return Number.isInteger(n) && n >= 100 && n <= 250 ? n : DIAS_CLASES;
}

/** Nota 1,0–7,0 con punto o coma; vacío, «--» o fuera de escala → null. */
export function nota(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(s(v).trim().replace(',', '.') || NaN);
  return Number.isFinite(n) && n >= 1 && n <= 7 ? n : null;
}

/** Aproxima a un decimal, 0,05 hacia arriba (sin el error de 4,45 en binario). */
export const decimal = (n: number): number => Math.round(Number((n * 10).toFixed(6))) / 10;
export const fmtNota = (n: number | null): string => (n === null ? '—' : n.toFixed(1).replace('.', ','));
export const fmtPct = (n: number | null): string => (n === null ? '—' : `${n.toFixed(1).replace('.', ',').replace(',0', '')} %`);
const prom = (l: number[]): number | null => (l.length ? decimal(l.reduce((a, b) => a + b, 0) / l.length) : null);

/** Religión, Consejo de Curso y Orientación no inciden en el promedio final ni en la promoción (art. 7). */
export const incide = (asignatura: string): boolean => !/^(religion|orientacion|consejo de curso)\b/.test(plain(asignatura));

/** El decreto aplica a básica y media; en prebásica no hay repitencia. Un curso de nombre desconocido se incluye. */
export const aplicaDecreto = (course: Rec | undefined): boolean => !!course && (nivelDe(course)?.nivel ?? 2) >= 2;

export interface NotaFinal {
  nombre: string;
  final: number;
  incide: boolean;
}
export interface Rendimiento {
  asignaturas: NotaFinal[];
  promedio: number | null;
  reprobadas: NotaFinal[];
  /** De dónde salen las notas: final del año, o solo los semestres cargados. */
  base: 'final' | 'semestres' | 'primer_semestre' | 'segundo_semestre' | 'sin_notas';
}

const asignaturasDe = (g: Rec | undefined) => (Array.isArray(g?.asignaturas) ? (g.asignaturas as unknown[]).map(obj).filter((a) => s(a.nombre).trim()) : []);

/** Nota final de una asignatura en un período: `final` o, como en las planillas cargadas, la última celda (su promedio). */
function finalDe(a: Record<string, unknown>): number | null {
  const f = nota(a.final);
  if (f !== null) return f;
  const notas = Array.isArray(a.notas) ? a.notas.map(nota).filter((n): n is number => n !== null) : [];
  return notas.length ? notas[notas.length - 1]! : null;
}

/** Notas finales de un estudiante: las del año si están cargadas; si no, el promedio de los semestres disponibles. */
export function rendimiento(grades: Rec[]): Rendimiento {
  const por = (p: string) => grades.filter((g) => plain(s(g.period)) === p).sort((a, b) => b.rev - a.rev)[0];
  const anual = por('final');
  const conNotas = (g: Rec | undefined) => asignaturasDe(g).some((a) => finalDe(a) !== null);
  const usaFinal = conNotas(anual);
  const [s1, s2] = [por('s1'), por('s2')];
  const fuentes = usaFinal ? [anual!] : [s1, s2].filter((g): g is Rec => conNotas(g));
  const m = new Map<string, { nombre: string; notas: number[] }>();
  for (const g of fuentes)
    for (const a of asignaturasDe(g)) {
      const f = finalDe(a);
      if (f === null) continue;
      const nombre = s(a.nombre).trim();
      const k = plain(nombre);
      const cur = m.get(k) ?? { nombre, notas: [] };
      cur.notas.push(f);
      m.set(k, cur);
    }
  const asignaturas = [...m.values()].map((x) => ({ nombre: x.nombre, final: prom(x.notas)!, incide: incide(x.nombre) }));
  const cuentan = asignaturas.filter((a) => a.incide);
  const oficial = usaFinal ? nota(anual!.promedio_general) : null;
  return {
    asignaturas,
    promedio: oficial !== null ? decimal(oficial) : prom(cuentan.map((a) => a.final)),
    reprobadas: cuentan.filter((a) => a.final < D67.aprobacion),
    base: !asignaturas.length ? 'sin_notas' : usaFinal ? 'final' : fuentes.length === 2 ? 'semestres' : fuentes[0] === s1 ? 'primer_semestre' : 'segundo_semestre',
  };
}

export const BASE_NOTAS: Record<Rendimiento['base'], string> = {
  final: 'notas finales del año',
  semestres: 'promedio de los dos semestres',
  primer_semestre: 'solo el primer semestre',
  segundo_semestre: 'solo el segundo semestre',
  sin_notas: 'sin notas cargadas',
};

export interface Asistencia {
  ausentes: number;
  pct: number;
  dias: number;
  /** Fecha de la planilla de asistencia, si el cálculo sale de ella. */
  fecha?: string;
}

/** Un decimal, sin aproximar hacia arriba: 84,96 % no llega a 85 %. */
const pct = (ausentes: number, dias: number) => Math.max(0, Math.floor((1 - ausentes / dias) * 1000 + 1e-9) / 10);

/** Días de clases del año: `forzar` cuando la persona los escribió y deben mandar sobre la planilla. */
export interface Dias {
  n: number;
  forzar?: boolean;
}

/** Última planilla de asistencia del estudiante (`grades.asistencia.planilla`): trae sus propios días de clases. */
function planilla(grades: Rec[]): Asistencia | null {
  const list = grades.map((g) => obj(obj(g.asistencia).planilla)).filter((p) => Number(p.dias_clases) > 0 && Number(p.inasistencias) >= 0);
  const p = list.sort((a, b) => s(b.fecha).localeCompare(s(a.fecha)))[0];
  if (!p) return null;
  const [ausentes, dias] = [Number(p.inasistencias), Number(p.dias_clases)];
  return { ausentes, dias, pct: pct(ausentes, dias), fecha: s(p.fecha) };
}

/**
 * Asistencia del año: días de clases menos inasistencias, justificadas o no. Usa la planilla del estudiante o, si no hay,
 * las inasistencias registradas sobre los días de clases del colegio. Sin datos → null.
 */
export function asistenciaAnual(attendance: Rec[], grades: Rec[], dias: Dias): Asistencia | null {
  const p = dias.forzar ? null : planilla(grades);
  if (p) return p;
  if (!attendance.length || dias.n <= 0) return null;
  const ausentes = attendance.reduce((n, r) => n + storedTotals(r).ausentes, 0);
  return { ausentes, dias: dias.n, pct: pct(ausentes, dias.n) };
}

export const textoDias = (d: Dias): string => (d.forzar ? `${d.n} días de clases` : `los días de la planilla de asistencia de cada estudiante o, si falta, ${d.n} días de clases`);

export type Estado = 'requiere' | 'atencion' | 'cumple' | 'sin_datos';
export interface Situacion extends Rendimiento {
  estado: Estado;
  asistencia: Asistencia | null;
  porNotas: boolean;
  porAsistencia: boolean;
  motivos: string[];
}

/** Requisitos del art. 10: notas (0, 1 o 2 reprobadas con su promedio) y asistencia ≥ 85 %. */
export function situacion(grades: Rec[], attendance: Rec[], dias: Dias): Situacion {
  const r = rendimiento(grades);
  const a = asistenciaAnual(attendance, grades, dias);
  const n = r.reprobadas.length;
  const p = r.promedio ?? 0;
  const nombres = r.reprobadas.map((x) => `${x.nombre} ${fmtNota(x.final)}`).join(', ');
  const motivos: string[] = [];
  let porNotas = false;
  if (n >= 3) {
    porNotas = true;
    motivos.push(`${n} asignaturas reprobadas: ${nombres}`);
  } else if (n === 2 && p < D67.promedioCon2) {
    porNotas = true;
    motivos.push(`2 asignaturas reprobadas y promedio ${fmtNota(r.promedio)} (requiere 5,0): ${nombres}`);
  } else if (n === 1 && p < D67.promedioCon1) {
    porNotas = true;
    motivos.push(`1 asignatura reprobada y promedio ${fmtNota(r.promedio)} (requiere 4,5): ${nombres}`);
  } else if (n) motivos.push(`Cumple con ${n} ${n === 1 ? 'reprobada' : 'reprobadas'} y promedio ${fmtNota(r.promedio)}: ${nombres}`);
  const porAsistencia = !!a && a.pct < D67.asistencia;
  if (porAsistencia) motivos.push(`Asistencia ${fmtPct(a.pct)} (requiere 85 %): ${a.ausentes} inasistencias en ${a.dias} días${a.fecha ? `, al ${a.fecha.split('-').reverse().join('-')}` : ''}`);
  return { ...r, asistencia: a, porNotas, porAsistencia, motivos, estado: porNotas || porAsistencia ? 'requiere' : n ? 'atencion' : r.base === 'sin_notas' && !a ? 'sin_datos' : 'cumple' };
}

export const ESTADO_LABEL: Record<Estado, string> = { requiere: 'Requiere análisis', atencion: 'Con reprobadas, cumple', cumple: 'Cumple', sin_datos: 'Sin datos' };

const porEstudiante = (list: Rec[]) => {
  const m = new Map<string, Rec[]>();
  for (const r of list) {
    const id = s(r.student_id);
    m.set(id, [...(m.get(id) ?? []), r]);
  }
  return m;
};

/** Situación de cada estudiante. Las notas y la asistencia son las del libro del año que se analiza. */
export function situaciones(students: Rec[], grades: Rec[], attendance: Rec[], dias: Dias): Map<string, Situacion> {
  const g = porEstudiante(grades);
  const a = porEstudiante(attendance);
  return new Map(students.map((x) => [x.id, situacion(g.get(x.id) ?? [], a.get(x.id) ?? [], dias)]));
}

/** Estudiantes de un curso en `year`; tras el paso de curso, quienes estaban en él el año anterior. */
export function estudiantesDelCurso(students: Rec[], courseId: string, year: number, activeYear: number): Rec[] {
  return students.filter((x) => (year < activeYear && yaPaso(x, activeYear) ? cursoOrigen(x, activeYear) : s(x.course_id)) === courseId && (estaActivo(x) || (year < activeYear && yaPaso(x, activeYear) && obj(x.paso_curso).accion !== 'retira')));
}

export interface Brecha {
  nombre: string;
  estudiante: number;
  curso: number | null;
  diferencia: number | null;
  /** Porcentaje del curso con nota bajo 4,0 en la asignatura. */
  bajoCuatro: number | null;
  incide: boolean;
}

/** Brecha por asignatura con el promedio del curso (art. 11 b). La primera fila es el promedio general. */
export function brechas(studentId: string, sit: Map<string, Situacion>): Brecha[] {
  const yo = sit.get(studentId);
  if (!yo) return [];
  const todos = [...sit.values()];
  const fila = (nombre: string, mia: number, lista: number[], inc: boolean): Brecha => {
    const curso = prom(lista);
    return { nombre, estudiante: mia, curso, diferencia: curso === null ? null : decimal(mia - curso), bajoCuatro: lista.length ? Math.round((lista.filter((n) => n < D67.aprobacion).length / lista.length) * 100) : null, incide: inc };
  };
  const out: Brecha[] = [];
  if (yo.promedio !== null) out.push(fila('Promedio general', yo.promedio, todos.flatMap((x) => (x.promedio === null ? [] : [x.promedio])), true));
  for (const a of yo.asignaturas) out.push(fila(a.nombre, a.final, todos.flatMap((x) => x.asignaturas.filter((y) => plain(y.nombre) === plain(a.nombre)).map((y) => y.final)), a.incide));
  return [out[0], ...out.slice(1).sort((x, y) => (x.diferencia ?? 0) - (y.diferencia ?? 0))].filter((x): x is Brecha => !!x);
}

const signo = (n: number) => `${n > 0 ? '+' : ''}${fmtNota(n)}`;

/** Texto de la brecha para insertar en el informe. */
export function textoBrecha(list: Brecha[], max = 5): string {
  const [general, ...resto] = list;
  if (!general) return '';
  const linea = (b: Brecha) => `${b.nombre}: ${fmtNota(b.estudiante)} (curso ${fmtNota(b.curso)}${b.diferencia === null ? '' : `, diferencia ${signo(b.diferencia)}`})`;
  const lejos = resto.filter((b) => b.incide && (b.estudiante < D67.aprobacion || (b.diferencia ?? 0) <= -0.5)).slice(0, max);
  return [linea(general), ...lejos.map(linea)].join('\n');
}

export type Resolucion = 'promueve' | 'repite' | '';
/** Un estudiante en `details.casos` de un consejo. */
export interface Caso {
  student_id: string;
  motivos?: string[];
  promedio?: number | null;
  asistencia?: number | null;
  progreso?: string;
  brecha?: string;
  socioemocional?: string;
  vision_estudiante?: string;
  vision_apoderado?: string;
  fuentes?: string;
  resolucion?: Resolucion;
  texto?: string;
  medidas?: string[];
  medidas_texto?: string;
  /** Solo en las marcas directas: las sella el servidor. */
  by?: string;
  at?: number;
}

export const RESOLUCION_LABEL: Record<string, string> = { promueve: 'Se promueve', repite: 'Repite curso', '': 'Pendiente' };

/** Criterios mínimos del informe por estudiante (art. 11). */
export const CRITERIOS: { id: 'progreso' | 'brecha' | 'socioemocional'; label: string; ayuda: string }[] = [
  { id: 'progreso', label: 'a) Progreso en el aprendizaje durante el año', ayuda: 'Avances del estudiante, apoyos recibidos y evidencias de distintos momentos.' },
  { id: 'brecha', label: 'b) Brecha con los aprendizajes de su curso y sus consecuencias', ayuda: 'Distancia con el grupo y qué significa para continuar en el curso siguiente.' },
  { id: 'socioemocional', label: 'c) Situación socioemocional', ayuda: 'Qué curso resulta más adecuado para su bienestar y desarrollo integral.' },
];

export const MEDIDAS: { id: string; label: string }[] = [
  { id: 'reforzamiento', label: 'Reforzamiento en las asignaturas descendidas' },
  { id: 'tutoria', label: 'Tutoría de un docente o par' },
  { id: 'asistencia', label: 'Plan de mejora de la asistencia' },
  { id: 'evaluacion', label: 'Adecuación y diversificación de la evaluación' },
  { id: 'pie', label: 'Evaluación o apoyo de PIE' },
  { id: 'psicosocial', label: 'Apoyo socioemocional' },
  { id: 'familia', label: 'Compromiso y seguimiento con la familia' },
  { id: 'red', label: 'Derivación a red externa' },
];
export const medidaLabel = (id: string) => MEDIDAS.find((m) => m.id === id)?.label ?? id;

export const casosDe = (e: Rec | undefined): Caso[] => {
  const c = obj(e?.details).casos;
  return Array.isArray(c) ? (c.filter((x) => s(obj(x).student_id)) as Caso[]) : [];
};

/** Caso nuevo, con la foto de los datos que lo llevaron al consejo. */
export const casoNuevo = (studentId: string, x: Situacion | undefined): Caso => ({ student_id: studentId, motivos: x?.motivos ?? [], promedio: x?.promedio ?? null, asistencia: x?.asistencia?.pct ?? null, resolucion: '' });

/** Lo que falta para cerrar: resolución (la exige el servidor) y su fundamento (art. 11: decisión fundada). */
export function pendientesDeCierre(casos: Caso[]): { sinResolucion: string[]; sinFundamento: string[] } {
  return {
    sinResolucion: casos.filter((c) => !c.resolucion).map((c) => c.student_id),
    sinFundamento: casos.filter((c) => c.resolucion && !s(c.texto).trim()).map((c) => c.student_id),
  };
}

/** Año del que trata un consejo: puede hacerse cuando el libro del año siguiente ya está abierto. */
export const anioDe = (e: Rec): number => Number(e.anio) || Number(s(e.date).slice(0, 4));

export interface RepitenciaAcordada {
  studentId: string;
  courseId: string;
  eventId: string;
  date: string;
  /** Marcada en la lista de repitentes, sin consejo. */
  directa: boolean;
  texto: string;
  by: string;
}

/**
 * Quién repite según los consejos **cerrados** de `year` y las marcas directas (`repitencia`), del libro de ese año y del activo. Si un
 * estudiante tiene más de una decisión, vale la última: la hora la pone el servidor.
 */
export function repitenciasAcordadas(events: Rec[], year: number): Map<string, RepitenciaAcordada> {
  const out = new Map<string, RepitenciaAcordada>();
  const decisiones = events
    .filter((e) => anioDe(e) === year && e.status !== 'anulado' && (e.kind === 'repitencia' || (e.kind === 'consejo_evaluacion' && Number(e.closed_at) > 0)))
    .flatMap((e) => casosDe(e).map((c) => ({ e, c, directa: e.kind === 'repitencia', at: Number(e.kind === 'repitencia' ? c.at : e.closed_at) || 0 })))
    .sort((a, b) => a.at - b.at);
  for (const { e, c, directa } of decisiones) {
    if (c.resolucion === 'repite') out.set(c.student_id, { studentId: c.student_id, courseId: s(e.course_id), eventId: e.id, date: s(e.date), directa, texto: s(c.texto), by: directa ? s(c.by) : s(e.closed_by) });
    else if (c.resolucion === 'promueve') out.delete(c.student_id);
  }
  return out;
}

/** Marca (o quita, con `promueve`) a un estudiante en la lista directa de su curso; `cur` es la lista del libro activo, si existe. */
export function opRepitencia(cur: Rec | undefined, x: { studentId: string; courseId: string; year: number; hoy: string; area: string; resolucion: 'promueve' | 'repite'; texto: string }, id: string): MutateOp {
  const casos = [...casosDe(cur).filter((c) => c.student_id !== x.studentId), { student_id: x.studentId, resolucion: x.resolucion, texto: x.texto }];
  const base = cur ?? { course_id: x.courseId, kind: 'repitencia', area: x.area, date: x.hoy, anio: x.year, status: 'registrado', title: `Estudiantes que repiten ${x.year}`, summary: '' };
  return { table: 'course_events', op: 'upsert', id: cur?.id ?? id, expectedRev: cur?.rev ?? 0, data: { ...base, details: { casos } } };
}

/** Quienes repiten pero ya hicieron el paso de curso de otra forma: hay que corregirlos uno a uno. */
export const repitenYaPasaron = (acordadas: Map<string, RepitenciaAcordada>, students: Rec[], toYear: number): Rec[] => students.filter((x) => acordadas.has(x.id) && estaActivo(x) && yaPaso(x, toYear) && obj(x.paso_curso).accion !== 'repite');

/** Excepciones «repite» que se proponen al paso de curso: solo de quien falta por pasar y aún no tiene una decisión distinta. */
export function propuestaRepite(acordadas: Map<string, RepitenciaAcordada>, students: Rec[], toYear: number, excepciones: Record<string, Decision | null>): Record<string, Decision> {
  const out: Record<string, Decision> = {};
  for (const x of students) {
    const a = acordadas.get(x.id);
    if (!a || yaPaso(x, toYear) || !estaActivo(x) || excepciones[x.id]) continue;
    out[x.id] = { accion: 'repite', destino: s(x.course_id) || a.courseId };
  }
  return out;
}

/** Plan de acompañamiento (art. 12, para quien fue promovido o no) a partir de las medidas acordadas. */
export function opPlanDec67(e: Rec, c: Caso, ctx: { courseId: string; userId: string; plazo: string }, id: string): MutateOp {
  const medidas = [...(c.medidas ?? []).map(medidaLabel), ...s(c.medidas_texto).split('\n').map((x) => x.trim())].filter(Boolean);
  return {
    table: 'plans',
    op: 'upsert',
    id,
    expectedRev: 0,
    data: {
      scope_type: 'student',
      scope_id: c.student_id,
      course_id: ctx.courseId,
      // Los planes del Decreto 67 son de UTP (`plan_rules.ts`): nacen como borrador y UTP los aprueba.
      area: 'utp',
      status: 'borrador',
      type: 'dec67',
      objective: c.resolucion === 'repite' ? 'Acompañar al estudiante en el curso que repite' : 'Acompañar al estudiante promovido con aprendizajes por reforzar',
      strategies: medidas,
      actions: medidas.map((texto) => ({ texto, responsable_id: ctx.userId, plazo: ctx.plazo, estado: 'pendiente' })),
      evaluation: [],
      signatures: [],
      details: { event_id: e.id, resolucion: c.resolucion ?? '', fundamento: s(c.texto) },
      evidence_ids: [],
    },
  };
}

/** Plan ya creado desde este consejo para el estudiante. */
export const planDelConsejo = (plans: Rec[], eventId: string, studentId: string): Rec | undefined => plans.find((p) => p.type === 'dec67' && p.scope_id === studentId && obj(p.details).event_id === eventId);

export interface ResumenCurso {
  course: Rec;
  total: number;
  requieren: number;
  porNotas: number;
  porAsistencia: number;
  ambos: number;
  atencion: number;
  sinDatos: number;
}

export function resumenCurso(course: Rec, students: Rec[], sit: Map<string, Situacion>): ResumenCurso {
  const l = students.map((x) => sit.get(x.id)!).filter(Boolean);
  const n = (f: (x: Situacion) => boolean) => l.filter(f).length;
  return { course, total: students.length, requieren: n((x) => x.estado === 'requiere'), porNotas: n((x) => x.porNotas), porAsistencia: n((x) => x.porAsistencia), ambos: n((x) => x.porNotas && x.porAsistencia), atencion: n((x) => x.estado === 'atencion'), sinDatos: n((x) => x.estado === 'sin_datos') };
}
