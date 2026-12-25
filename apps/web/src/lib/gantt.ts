/**
 * Carta Gantt del PME (Actividades → Carta Gantt), como en la plataforma publicada: una columna por semana
 * del año escolar (tabla `school_weeks`), columnas «R» para los recesos, la fila de hitos del calendario
 * (actividades de la sección Información) y una barra por tarea. Funciones puras, sin E/S.
 */
import { addDays, isoWeekday } from './dates';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** Áreas del PME con su color (punto de la píldora y barra de las tareas). */
export const AREAS_PME = [
  { value: 'Gestión Pedagógica', color: 'blue' },
  { value: 'Liderazgo', color: 'violet' },
  { value: 'Convivencia', color: 'green' },
  { value: 'Gestión de Recursos', color: 'amber' },
] as const;

export const areaColor = (area: unknown): string => AREAS_PME.find((a) => a.value === s(area))?.color ?? 'blue';

export const TASK_STATUSES = [
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'en_curso', label: 'En curso' },
  { value: 'hecha', label: 'Hecha' },
];

export const PROJECT_STATUSES = [
  { value: 'en_curso', label: 'En curso' },
  { value: 'borrador', label: 'Borrador' },
  { value: 'cerrado', label: 'Cerrado' },
];

const monday = (iso: string) => addDays(iso, 1 - isoWeekday(iso));
const end = (t: Rec) => s(t.date_end) || s(t.date_start);

export const isDone = (t: Rec) => s(t.status) === 'hecha';
/** Pendiente con la fecha límite ya pasada. */
export const isLate = (t: Rec, today: string) => !isDone(t) && !!end(t) && end(t) < today;

export interface GanttColumn {
  /** Lunes de la semana. */
  lunes: string;
  /** Número de semana de clases (0 en recesos y fuera del año lectivo). */
  num: number;
  tipo: 'lectiva' | 'receso' | 'fuera';
  semestre: number;
}

/** Semanas del año base cuando aún no se cargan las del año: marzo a la tercera semana de diciembre. */
function provisionalWeeks(year: number): GanttColumn[] {
  const out: GanttColumn[] = [];
  let d = monday(`${year}-03-01`);
  if (d < `${year}-03-01`) d = addDays(d, 7);
  for (let n = 1; d <= `${year}-12-18`; d = addDays(d, 7), n++) out.push({ lunes: d, num: n, tipo: 'lectiva', semestre: Number(d.slice(5, 7)) < 7 ? 1 : 2 });
  return out;
}

/**
 * Columnas de la Gantt: un lunes por columna, desde la primera semana del año escolar hasta la última. Se
 * extiende si alguna tarea del año empieza antes o termina después. `provisional` indica que el año no tiene
 * semanas cargadas y se usa un año base.
 */
export function ganttColumns(weeks: Rec[], year: number, tasks: Rec[] = []): { cols: GanttColumn[]; provisional: boolean } {
  const y = String(year);
  const own = weeks.filter((w) => s(w.inicio).startsWith(y)).sort((a, b) => s(a.inicio).localeCompare(s(b.inicio)));
  let base: GanttColumn[];
  if (own.length) {
    let n = 0;
    base = own.map((w) => {
      const lectiva = s(w.tipo).toLowerCase() === 'lectiva';
      if (lectiva) n++;
      return { lunes: monday(s(w.inicio)), num: lectiva ? n : 0, tipo: lectiva ? 'lectiva' : 'receso', semestre: Number(w.semestre) || (Number(s(w.inicio).slice(5, 7)) < 7 ? 1 : 2) };
    });
  } else base = provisionalWeeks(year);
  const byMonday = new Map(base.map((c) => [c.lunes, c]));
  let first = base[0]!.lunes;
  let last = base[base.length - 1]!.lunes;
  for (const t of tasks) {
    const a = s(t.date_start);
    const b = end(t);
    if (a.startsWith(y) && monday(a) < first) first = monday(a);
    if (b.startsWith(y) && monday(b) > last) last = monday(b);
  }
  const cols: GanttColumn[] = [];
  for (let d = first; d <= last; d = addDays(d, 7)) {
    // Una semana sin registro dentro del año (p. ej. entre recesos) queda en el semestre de la anterior.
    const prev = cols[cols.length - 1];
    cols.push(byMonday.get(d) ?? { lunes: d, num: 0, tipo: 'fuera', semestre: prev && d <= base[base.length - 1]!.lunes ? prev.semestre : Number(d.slice(5, 7)) < 7 ? 1 : 2 });
  }
  return { cols, provisional: !own.length };
}

/** Columnas de la vista elegida: el año completo o un semestre. */
export function columnsFor(cols: GanttColumn[], tramo: 'anio' | '1' | '2'): GanttColumn[] {
  return tramo === 'anio' ? cols : cols.filter((c) => c.semestre === Number(tramo));
}

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/** Encabezado de meses: cuántas columnas ocupa cada mes y su rótulo (inicial si solo tiene una semana). */
export function monthSpans(cols: GanttColumn[]): { label: string; span: number }[] {
  const out: { m: number; span: number }[] = [];
  for (const c of cols) {
    const m = Number(c.lunes.slice(5, 7)) - 1;
    const lastSpan = out[out.length - 1];
    if (lastSpan && lastSpan.m === m) lastSpan.span++;
    else out.push({ m, span: 1 });
  }
  return out.map(({ m, span }) => ({ label: span > 1 ? MESES[m]! : MESES[m]!.charAt(0), span }));
}

/** Rótulo de la columna: número de semana de clases, «R» en recesos y «·» fuera del año lectivo. */
export const weekLabel = (c: GanttColumn) => (c.num ? String(c.num) : c.tipo === 'receso' ? 'R' : '·');

/** Hitos del calendario por semana (lunes → actividades de la sección Información del año). */
export function milestonesByWeek(events: Rec[], year: number): Map<string, Rec[]> {
  const out = new Map<string, Rec[]>();
  for (const e of events) {
    const d = s(e.date);
    if (!d.startsWith(String(year)) || s(e.section).toUpperCase() !== 'INFO') continue;
    const k = monday(d);
    out.set(k, [...(out.get(k) ?? []), e]);
  }
  for (const l of out.values()) l.sort((a, b) => s(a.date).localeCompare(s(b.date)));
  return out;
}

/** Años con datos (semanas o tareas) más el año escolar vigente, en orden. */
export function yearsOf(weeks: Rec[], tasks: Rec[], current: number): number[] {
  const set = new Set<number>([current]);
  for (const w of weeks) if (/^\d{4}/.test(s(w.inicio))) set.add(Number(s(w.inicio).slice(0, 4)));
  for (const t of tasks) if (/^\d{4}/.test(s(t.date_start))) set.add(Number(s(t.date_start).slice(0, 4)));
  return [...set].sort((a, b) => a - b);
}

/** ¿La barra de la tarea (o el rango del proyecto) ocupa esa columna? */
export function inColumn(c: GanttColumn, from: string, to: string): boolean {
  return !!from && c.lunes >= monday(from) && c.lunes <= monday(to || from);
}

export const isFirstColumn = (c: GanttColumn, from: string) => !!from && c.lunes === monday(from);
export const isLastColumn = (c: GanttColumn, from: string, to: string) => !!from && c.lunes === monday(to || from);

/** Tareas de un proyecto que tocan el año, ordenadas por inicio y título. */
export function tasksOf(tasks: Rec[], projectId: string, year: number): Rec[] {
  const y = String(year);
  return tasks
    .filter((t) => t.project_id === projectId && (s(t.date_start).startsWith(y) || end(t).startsWith(y)))
    .sort((a, b) => s(a.date_start).localeCompare(s(b.date_start)) || s(a.title).localeCompare(s(b.title), 'es'));
}

/** Rango que ocupan las tareas del proyecto (para su barra resumen). */
export function projectRange(tasks: Rec[]): { from: string; to: string } | null {
  if (!tasks.length) return null;
  const from = tasks.map((t) => s(t.date_start)).filter(Boolean).sort()[0] ?? '';
  const to = tasks.map(end).filter(Boolean).sort().pop() ?? from;
  return from ? { from, to } : null;
}

/** Orden de los proyectos en la Gantt: campo «orden» (vacío al final) y luego por nombre. */
export function byProjectOrder(a: Rec, b: Rec): number {
  const oa = Number(a.orden) || 99;
  const ob = Number(b.orden) || 99;
  return oa - ob || s(a.name).localeCompare(s(b.name), 'es');
}

/** Normaliza una tarea antes de guardarla: un hito dura un día y sin fecha límite termina el día que empieza. */
export function normalizeTask<T extends { date_start: string; date_end: string; milestone: boolean }>(t: T): T {
  if (t.milestone) return { ...t, date_end: t.date_start };
  return { ...t, date_end: t.date_end && t.date_end >= t.date_start ? t.date_end : t.date_start };
}
