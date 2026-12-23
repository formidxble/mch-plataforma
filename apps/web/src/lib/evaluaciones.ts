/**
 * Calendario de evaluaciones (sin interfaz, para poder probarlo): tipos, cuadrícula del mes de lunes a
 * viernes, aviso de carga del día por curso y texto para copiar.
 */
import { cursosDeNivel, nivelDeCurso, type Catalog } from './catalog';
import type { Rec } from './sync';

export const EVALUATION_TYPES = [
  { value: 'prueba', label: 'Prueba escrita', tone: 'eva-prueba' },
  { value: 'trabajo', label: 'Trabajo / proyecto', tone: 'eva-trabajo' },
  { value: 'disertacion', label: 'Disertación', tone: 'eva-disertacion' },
  { value: 'control', label: 'Control / guía evaluada', tone: 'eva-control' },
  { value: 'formativa', label: 'Evaluación formativa', tone: 'eva-formativa' },
  { value: 'otra', label: 'Otra', tone: 'eva-otra' },
] as const;
export const typeLabel = (v: unknown) => EVALUATION_TYPES.find((t) => t.value === v)?.label ?? 'Evaluación';
export const typeTone = (v: unknown) => EVALUATION_TYPES.find((t) => t.value === v)?.tone ?? 'eva-otra';

/** Sobre este número de evaluaciones sumativas (no formativas) por curso y día se advierte. */
export const MAX_SUMMATIVE_PER_DAY = 2;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

export function monthOf(date: string): string {
  return date.slice(0, 7);
}
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const name = MONTHS[m - 1] ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}

export interface DayCell {
  date: string;
  day: number;
  inMonth: boolean;
}

/** Semanas del mes de lunes a viernes (incluye los días hábiles de los meses vecinos para completar). */
export function monthGrid(month: string): DayCell[][] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  const start = new Date(first);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7)); // lunes de la primera semana
  const weeks: DayCell[][] = [];
  for (const d = new Date(start); d <= last; d.setUTCDate(d.getUTCDate() + 7)) {
    const week: DayCell[] = [];
    for (let i = 0; i < 5; i++) {
      const day = new Date(d);
      day.setUTCDate(d.getUTCDate() + i);
      week.push({ date: iso(day), day: day.getUTCDate(), inMonth: day.getUTCMonth() === m - 1 });
    }
    if (week.some((c) => c.inMonth)) weeks.push(week);
  }
  return weeks;
}

export function byDate(evals: Rec[]): Map<string, Rec[]> {
  const out = new Map<string, Rec[]>();
  for (const e of evals) out.set(str(e.date), [...(out.get(str(e.date)) ?? []), e]);
  return out;
}

/** Evaluaciones sumativas del curso ese día (sin contar la que se está editando). */
export function summativeCount(evals: Rec[], courseId: string, date: string, exceptId = ''): number {
  return evals.filter((e) => e.course_id === courseId && e.date === date && e.id !== exceptId && e.tipo !== 'formativa').length;
}

/** Días del mes en que algún curso supera el máximo de evaluaciones sumativas. */
export function overloadedDays(evals: Rec[]): Set<string> {
  const count = new Map<string, number>();
  for (const e of evals) if (e.tipo !== 'formativa') count.set(`${str(e.course_id)}|${str(e.date)}`, (count.get(`${str(e.course_id)}|${str(e.date)}`) ?? 0) + 1);
  return new Set([...count].filter(([, n]) => n > MAX_SUMMATIVE_PER_DAY).map(([k]) => k.split('|')[1]!));
}

/** Asignaturas del catálogo para un curso del colegio (todas si el nivel no se reconoce). */
export function subjectsForCourse(cat: Catalog, course: Rec | undefined): { id: string; nombre: string }[] {
  const nivel = course ? nivelDeCurso(course.id) || nivelDeCurso(str(course.name)) : '';
  const cursos = new Set(nivel ? cursosDeNivel(cat, nivel).map((c) => c.id) : []);
  const ids = new Set(cat.oas.filter((o) => cursos.has(o.curso)).map((o) => o.asignatura));
  const list = ids.size ? cat.asignaturas.filter((a) => ids.has(a.id)) : cat.asignaturas;
  return list.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Curso del catálogo donde están los OA de esa asignatura para el curso del colegio (para elegir OA). */
export function catalogCourseFor(cat: Catalog, course: Rec | undefined, asignatura: string): string {
  const nivel = course ? nivelDeCurso(course.id) || nivelDeCurso(str(course.name)) : '';
  if (!nivel) return '';
  return cursosDeNivel(cat, nivel).find((c) => cat.oas.some((o) => o.curso === c.id && o.asignatura === asignatura))?.id ?? '';
}

const fmtDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Texto del calendario para pegar en un correo o mensaje. */
export function calendarText(evals: Rec[], opts: { month: string; courseName: (id: string) => string; subjectName: (id: string) => string; course?: string }): string {
  const lines = [`Calendario de evaluaciones · ${monthLabel(opts.month)}`, opts.course ? `Curso: ${opts.courseName(opts.course)}` : 'Todos los cursos', ''];
  const list = evals.slice().sort((a, b) => str(a.date).localeCompare(str(b.date)) || opts.courseName(str(a.course_id)).localeCompare(opts.courseName(str(b.course_id)), 'es'));
  if (!list.length) lines.push('Sin evaluaciones registradas.');
  for (const e of list) lines.push(`${fmtDate(str(e.date))} · ${opts.course ? '' : `${opts.courseName(str(e.course_id))} · `}${opts.subjectName(str(e.asignatura))} · ${typeLabel(e.tipo)}: ${str(e.titulo)}`);
  return lines.join('\n');
}
