/**
 * Lectura de Actividades con dos años (libros anuales `DB_GESTION_<AAAA>`), sin E/S para poder probarla.
 *
 * - Lo que se repite cada semana (horario, actividades permanentes, semanas lectivas) vale solo para el año de su
 *   libro: cada fecha usa el libro de SU año.
 * - Lo que tiene fecha (ausencias, solicitudes, calendario, reservas, cursos sin clases) queda en el libro que
 *   estaba activo al registrarlo, aunque su fecha sea de otro año: se suman los libros del año que se mira, del
 *   anterior y del activo.
 * - Un año menor que el activo está cerrado: se consulta y no se escribe. Si algo registrado ahí sigue vigente y
 *   cambia, el cambio se guarda en el libro activo con el mismo id, y esa copia manda.
 */
import { isoWeekday, mondayOf } from './dates';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Tablas con fecha propia: se suman entre libros y se pueden continuar en el libro activo. */
export const DATED_TABLES = new Set(['absences', 'leave_requests', 'calendar_events', 'space_bookings', 'class_suspensions']);
/** Tablas que se suman entre libros solo para mostrarlas (el PME se edita en su año). */
const MERGED_TABLES = new Set([...DATED_TABLES, 'pme_projects', 'pme_tasks']);

export const yearOf = (iso: string): number => Number(iso.slice(0, 4));
export const isMerged = (table: string): boolean => MERGED_TABLES.has(table);
/** El libro de ese año ya se cerró. */
export const isClosedYear = (year: number, active: number): boolean => year < active;
export const isClosedDate = (iso: string, active: number): boolean => /^\d{4}-/.test(iso) && isClosedYear(yearOf(iso), active);

/** Marca de lo que se eliminó después del cierre (el libro cerrado conserva el original). */
export const isVoided = (r: Rec): boolean => r.anulada === true;

/** Fecha utilizable: mientras se escribe el año en un campo de fecha pasan valores como «0002-03-01». */
export const isDay = (d: string): boolean => /^20\d{2}-\d{2}-\d{2}$/.test(d);

/** Años que hacen falta para esas fechas: el de cada una y el de su lunes (la semana lectiva se numera por el lunes). */
export function yearsFor(dates: string[]): number[] {
  const out = new Set<number>();
  for (const d of dates) {
    if (!isDay(d)) continue;
    out.add(yearOf(d));
    out.add(yearOf(mondayOf(d)));
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * Qué tablas pedir a cada libro. El activo va siempre completo; los años que se miran también; del año anterior a
 * cada uno (si tiene libro) y del activo se piden las tablas que se suman.
 */
export function bookPlan(tables: string[], years: number[], active: number, archived: number[]): Map<number, string[]> {
  const plan = new Map<number, string[]>([[active, tables]]);
  for (const y of years) plan.set(y, tables);
  const merged = tables.filter(isMerged);
  if (merged.length) for (const y of years) if (!plan.has(y - 1) && archived.includes(y - 1)) plan.set(y - 1, merged);
  return plan;
}

/** Une los libros sin repetir ids: manda el activo y luego el más reciente. Lo anulado no aparece. */
export function mergeYears(books: Map<number, Rec[]>, active: number): Rec[] {
  const order = [...books.keys()].sort((a, b) => Number(b === active) - Number(a === active) || b - a);
  const seen = new Map<string, Rec>();
  for (const y of order) for (const r of books.get(y) ?? []) if (!seen.has(r.id)) seen.set(r.id, r);
  return [...seen.values()].filter((r) => !isVoided(r));
}

const DAY_KEYS = ['lu', 'ma', 'mi', 'ju', 'vi', 'sa', 'do'];
/** Día 1–7 de `day` (número, «lunes» o «LU»). */
function dayOf(day: unknown): number {
  const n = Number(day);
  if (Number.isInteger(n) && n >= 1 && n <= 7) return n;
  const k = s(day)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .slice(0, 2);
  return DAY_KEYS.indexOf(k) + 1;
}

/**
 * Horario o actividades permanentes de una semana: cada día sale del libro del año de su fecha. En la semana que
 * cruza de año, lunes a jueves pueden venir de un libro y el viernes de otro.
 */
export function weekRows(book: (year: number) => Rec[], dates: string[]): Rec[] {
  const yearByDay = new Map<number, number>();
  for (const d of dates) if (!yearByDay.has(isoWeekday(d))) yearByDay.set(isoWeekday(d), yearOf(d));
  const years = [...new Set(yearByDay.values())];
  if (years.length <= 1) return years.length ? book(years[0]!) : [];
  return years.flatMap((y) => book(y).filter((r) => yearByDay.get(dayOf(r.day)) === y));
}

/**
 * Lo que tiene período (ausencia, curso sin clases) y quedó en un libro cerrado se puede cambiar (prolongar, asignar
 * reemplazo) mientras siga vigente o alcance el año activo; lo que ya terminó queda como está.
 */
export function canContinue(a: Rec, origin: number, active: number, today: string): boolean {
  if (!isClosedYear(origin, active)) return true;
  const end = s(a.date_to) || s(a.date_from);
  return end >= today || end >= `${active}-01-01`;
}
