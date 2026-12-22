/** Fechas en hora de Chile continental (America/Santiago), siempre como `YYYY-MM-DD`. */
const TZ = 'America/Santiago';

export function todayIso(now: number = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}

function parse(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12));
}

export function addDays(iso: string, days: number): string {
  const d = parse(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 1 = lunes … 7 = domingo. */
export function isoWeekday(iso: string): number {
  const wd = parse(iso).getUTCDay();
  return wd === 0 ? 7 : wd;
}

export function mondayOf(iso: string): string {
  return addDays(iso, 1 - isoWeekday(iso));
}

export function inRange(iso: string, from: unknown, to: unknown): boolean {
  const f = typeof from === 'string' && from ? from : iso;
  const t = typeof to === 'string' && to ? to : f;
  return iso >= f && iso <= t;
}

const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

export function dayName(iso: string): string {
  return DAY_NAMES[isoWeekday(iso) - 1] ?? '';
}

export function formatDate(iso: unknown, withDay = false): string {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  const base = `${d}-${m}-${y}`;
  return withDay ? `${dayName(iso.slice(0, 10))} ${base}` : base;
}

const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «Martes 22 de diciembre de 2026». */
export function longDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const day = dayName(iso.slice(0, 10));
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${d} de ${MONTH_NAMES[(m ?? 1) - 1]} de ${y}`;
}

/** «Miércoles 23» (título corto de un día que no es hoy). */
export function shortDay(iso: string): string {
  const day = dayName(iso.slice(0, 10));
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${Number(iso.slice(8, 10))}`;
}

export function formatDateTime(ms: unknown): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  return new Intl.DateTimeFormat('es-CL', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
}

/** Coincidencia del día de un bloque (`day`: 1–7, `"lunes"` o `"LU"`). */
export function sameWeekday(day: unknown, iso: string): boolean {
  const wd = isoWeekday(iso);
  if (typeof day === 'number') return day === wd;
  if (typeof day !== 'string') return false;
  const n = Number(day);
  if (Number.isInteger(n) && n > 0) return n === wd;
  const s = day.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const name = (DAY_NAMES[wd - 1] ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return s === name || (s.length >= 2 && name.startsWith(s));
}
