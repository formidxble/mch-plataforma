/** Estudiantes sin registros o sin entrevistas en un período, y resumen comparado de los cursos. Lógica pura. */
import { storedTotals } from '../../../../backends/shared/attendance';
import { anulado, tipoDeEvento } from './libroRegistro';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');

export interface Periodo {
  desde: string;
  hasta: string;
}
export type Falta = 'registros' | 'entrevistas';

const enPeriodo = (e: Rec, p: Periodo) => s(e.date) >= p.desde && s(e.date) <= p.hasta;
const esEntrevista = (e: Rec) => (e.restricted === true ? e.kind === 'entrevista' : tipoDeEvento(e) === 'entrevista');

export interface FilaCurso {
  course: Rec;
  matricula: number;
  sinRegistros: Rec[];
  sinEntrevistas: Rec[];
  /** Último registro del año de cada estudiante (fecha), aunque quede fuera del período. */
  ultimo: Map<string, string>;
}

/** Un registro reservado también cuenta: solo se sabe que existe, no su contenido. */
export function sinReportes(courses: Rec[], students: Rec[], events: Rec[], p: Periodo): FilaCurso[] {
  const con = new Set<string>();
  const entrevistados = new Set<string>();
  const ultimo = new Map<string, string>();
  for (const e of events) {
    if (anulado(e)) continue;
    const id = s(e.student_id);
    if (s(e.date) > (ultimo.get(id) ?? '')) ultimo.set(id, s(e.date));
    if (!enPeriodo(e, p)) continue;
    con.add(id);
    if (esEntrevista(e)) entrevistados.add(id);
  }
  return courses.map((course) => {
    const l = students.filter((x) => x.course_id === course.id);
    return { course, matricula: l.length, sinRegistros: l.filter((x) => !con.has(x.id)), sinEntrevistas: l.filter((x) => !entrevistados.has(x.id)), ultimo };
  });
}

export const COLUMNAS = [
  { id: 'matricula', label: 'Matrícula' },
  { id: 'registros', label: 'Registros' },
  { id: 'porEstudiante', label: 'Por estudiante' },
  { id: 'entrevistas', label: 'Entrevistas' },
  { id: 'positivas', label: 'Anot. +' },
  { id: 'negativas', label: 'Anot. −' },
  { id: 'observaciones', label: 'Observ.' },
  { id: 'protocolos', label: 'Protocolos' },
  { id: 'convivencia', label: 'Convivencia' },
  { id: 'pie', label: 'PIE' },
  { id: 'enfermeria', label: 'Enfermería' },
  { id: 'inasistencias', label: 'Inasist.' },
  { id: 'atrasos', label: 'Atrasos' },
  { id: 'planes', label: 'Planes' },
  { id: 'planesCurso', label: 'Planes de curso' },
  { id: 'reuniones', label: 'Reuniones' },
] as const;
export type Columna = (typeof COLUMNAS)[number]['id'];
export type ResumenFila = { course: Rec } & Record<Columna, number>;

/** Resumen comparado: qué se registró en cada curso en el período. Los planes son los vigentes. */
export function resumenCursos(courses: Rec[], src: { students: Rec[]; events: Rec[]; attendance: Rec[]; plans: Rec[]; courseEvents: Rec[] }, p: Periodo): ResumenFila[] {
  const activos = (x: Rec) => !['cerrado', 'finalizado', 'anulado', 'inactivo'].includes(s(x.status));
  return courses.map((course) => {
    const ids = new Set(src.students.filter((x) => x.course_id === course.id).map((x) => x.id));
    const ev = src.events.filter((e) => ids.has(s(e.student_id)) && !anulado(e) && enPeriodo(e, p));
    const n = (f: (e: Rec) => boolean) => ev.filter(f).length;
    const tipo = (t: string) => n((e) => e.restricted !== true && tipoDeEvento(e) === t);
    const att = src.attendance.filter((a) => ids.has(s(a.student_id)) && s(a.month) >= p.desde.slice(0, 7) && s(a.month) <= p.hasta.slice(0, 7)).map(storedTotals);
    return {
      course,
      matricula: ids.size,
      registros: ev.length,
      porEstudiante: ids.size ? Math.round((ev.length / ids.size) * 10) / 10 : 0,
      entrevistas: n(esEntrevista),
      positivas: tipo('anotacion_pos'),
      negativas: tipo('anotacion_neg'),
      observaciones: tipo('observacion'),
      protocolos: n((e) => e.kind === 'protocolo'),
      convivencia: n((e) => e.area === 'convivencia'),
      pie: n((e) => e.area === 'pie'),
      enfermeria: n((e) => e.area === 'enfermeria'),
      inasistencias: att.reduce((a, t) => a + t.ausentes, 0),
      atrasos: att.reduce((a, t) => a + t.atrasos, 0),
      planes: src.plans.filter((x) => x.scope_type !== 'course' && ids.has(s(x.scope_id)) && activos(x)).length,
      planesCurso: src.plans.filter((x) => x.scope_type === 'course' && x.scope_id === course.id && activos(x)).length,
      reuniones: src.courseEvents.filter((e) => e.course_id === course.id && !anulado(e) && enPeriodo(e, p) && ['reunion_lineal', 'reunion_apoderados', 'consejo_evaluacion'].includes(s(e.kind))).length,
    };
  });
}

export function periodos(year: number, today: string): { id: string; label: string; p: Periodo }[] {
  const fin = today < `${year}-12-31` ? today : `${year}-12-31`;
  const menos = (d: number) => new Date(Date.parse(`${fin}T12:00:00Z`) - d * 86_400_000).toISOString().slice(0, 10);
  return [
    { id: 'anio', label: 'Todo el año', p: { desde: `${year}-01-01`, hasta: `${year}-12-31` } },
    { id: 's1', label: '1.er semestre', p: { desde: `${year}-03-01`, hasta: `${year}-07-31` } },
    { id: 's2', label: '2.º semestre', p: { desde: `${year}-08-01`, hasta: `${year}-12-31` } },
    { id: '30', label: 'Últimos 30 días', p: { desde: menos(30), hasta: fin } },
    { id: '60', label: 'Últimos 60 días', p: { desde: menos(60), hasta: fin } },
  ];
}
