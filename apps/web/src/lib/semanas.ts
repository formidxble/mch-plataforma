/** Semanas lectivas del año (tabla `school_weeks`): número de semana de clases, semestre y recesos. */
import { addDays, isoWeekday, longDate } from './dates';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');

export interface SchoolWeek {
  /** Número de semana de clases (los recesos no cuentan); 0 si es receso o fuera del año lectivo. */
  n: number;
  semestre: number;
  lectiva: boolean;
  etiqueta: string;
  inicio: string;
  fin: string;
}

/** Semana del calendario escolar que contiene la fecha (de lunes a domingo), o `null` si está fuera del año. */
export function schoolWeek(weeks: Rec[], date: string): SchoolWeek | null {
  const monday = addDays(date, 1 - isoWeekday(date));
  const sorted = weeks.filter((w) => s(w.inicio)).sort((a, b) => s(a.inicio).localeCompare(s(b.inicio)));
  let n = 0;
  for (const w of sorted) {
    const lectiva = s(w.tipo).toLowerCase() === 'lectiva';
    if (lectiva) n++;
    const start = addDays(s(w.inicio), 1 - isoWeekday(s(w.inicio)));
    if (start === monday) return { n: lectiva ? n : 0, semestre: Number(w.semestre) || 0, lectiva, etiqueta: s(w.etiqueta), inicio: s(w.inicio), fin: s(w.fin) };
  }
  return null;
}

/** «Semana 31 de clases · Sem. 2», «Receso de invierno» o vacío. */
export function weekLabel(weeks: Rec[], date: string): string {
  const w = schoolWeek(weeks, date);
  if (!w) return '';
  if (!w.lectiva) return w.etiqueta || 'Receso';
  return `Semana ${w.n} de clases${w.semestre ? ` · Sem. ${w.semestre}` : ''}`;
}

/** «Miércoles 14 de octubre de 2026 · Semana 31 de clases · Sem. 2». */
export function dayLine(weeks: Rec[], date: string): string {
  return [longDate(date), weekLabel(weeks, date)].filter(Boolean).join(' · ');
}

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
/** «12 Oct». */
export function dayMonth(date: string): string {
  return `${Number(date.slice(8, 10))} ${MESES[Number(date.slice(5, 7)) - 1] ?? ''}`;
}
