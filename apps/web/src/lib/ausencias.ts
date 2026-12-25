/**
 * Permisos administrativos y licencias médicas (Actividades → Trámites), como en la plataforma publicada:
 * calendario del mes de lunes a viernes, vigentes y próximos, conteo anual por funcionario y la tabla de
 * licencias del mes con sus reemplazos. Funciones puras sobre la tabla `absences`, sin E/S.
 */
import { courseRulesOf, coveragesOf, modeOf } from './cobertura';
import { addDays, isoWeekday } from './dates';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

export const ADMIN_KINDS = ['administrativo', 'admin_medio'];
export const LICENSE_KIND = 'licencia';

export const from = (a: Rec) => s(a.date_from);
export const to = (a: Rec) => s(a.date_to) || s(a.date_from);
export const isHalf = (a: Rec) => s(a.kind) === 'admin_medio';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «04 Mar». */
export const dayMonth2 = (iso: string) => (iso ? `${iso.slice(8, 10)} ${MESES[Number(iso.slice(5, 7)) - 1] ?? ''}` : '');
/** «octubre». */
export const monthName = (ym: string) => MESES_LARGOS[Number(ym.slice(5, 7)) - 1] ?? '';
/** «Octubre». */
export const monthTitle = (ym: string) => {
  const m = monthName(ym);
  return m.charAt(0).toUpperCase() + m.slice(1);
};
/** Mes `YYYY-MM` desplazado. */
export function shiftMonth(ym: string, n: number): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1 + n;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, '0')}`;
}

/** Días entre dos fechas, ambos incluidos, recortados al rango [lo, hi] si se indica. */
function days(a: string, b: string, lo = '', hi = '9999'): string[] {
  const out: string[] = [];
  const start = a > lo ? a : lo;
  const stop = b < hi ? b : hi;
  for (let d = start, n = 0; d && d <= stop && n < 800; d = addDays(d, 1), n++) out.push(d);
  return out;
}
const weekdays = (list: string[]) => list.filter((d) => isoWeekday(d) <= 5);

/* ---------- calendario del mes ---------- */

export interface CalDay {
  date: string;
  /** Pertenece al mes que se muestra. */
  inMonth: boolean;
}

/** Semanas de lunes a viernes que cubren el mes (con los días vecinos atenuados). */
export function monthWeeks(ym: string): CalDay[][] {
  const first = `${ym}-01`;
  const lastDay = addDays(`${shiftMonth(ym, 1)}-01`, -1);
  let d = addDays(first, 1 - isoWeekday(first));
  if (isoWeekday(first) >= 6) d = addDays(d, 7);
  const out: CalDay[][] = [];
  while (d <= lastDay) {
    const week = [0, 1, 2, 3, 4].map((i) => {
      const x = addDays(d, i);
      return { date: x, inMonth: x.slice(0, 7) === ym };
    });
    if (week.some((x) => x.inMonth)) out.push(week);
    d = addDays(d, 7);
  }
  return out;
}

/** Ausencias de esos motivos que tocan el día. */
export function onDay(absences: Rec[], date: string, kinds: string[] | null): Rec[] {
  return absences.filter((a) => (!kinds || kinds.includes(s(a.kind))) && from(a) <= date && date <= to(a));
}

/** Clave para ordenar por apellido: la ficha si existe; si no, el nombre libre. */
export function surnameKey(user: Rec | undefined, fallback = ''): string {
  return `${s(user?.apellidos)} ${s(user?.nombres)}`.trim() || fallback;
}

/** Nómina que se suma a los conteos del año para mostrar también a quienes no han usado días. */
export interface Staff {
  users: Rec[];
  nameOf: (id: string) => string;
}
/** Fichas de la nómina que todavía no están en el conteo. */
const missing = (staff: Staff | undefined, seen: Map<string, unknown>) => (staff?.users ?? []).filter((u) => u.status !== 'inactive' && !u.deleted_at && !seen.has(u.id));
/** Orden por apellido de las filas de un conteo. */
function bySurname(staff: Staff | undefined) {
  const users = new Map((staff?.users ?? []).map((u) => [u.id, u]));
  const key = (x: { userId: string; name: string }) => surnameKey(users.get(x.userId), x.name);
  return (a: { userId: string; name: string }, b: { userId: string; name: string }) => key(a).localeCompare(key(b), 'es');
}

/**
 * Ausencias del libro activo más las del libro del año que se mira. Una ausencia queda en el libro que estaba
 * activo al registrarla, aunque sus fechas crucen a otro año, así que hacen falta los dos. Si un id está en
 * ambos cuenta una vez y manda el del libro activo. `otherIds`: las que deben guardarse en el otro libro.
 */
export function mergeBooks(active: Rec[], other: Rec[]): { list: Rec[]; otherIds: Set<string> } {
  const seen = new Set(active.map((a) => a.id));
  const extra = other.filter((a) => !seen.has(a.id));
  return { list: [...active, ...extra], otherIds: new Set(extra.map((a) => a.id)) };
}

/* ---------- días administrativos del año ---------- */

export interface AdminRow {
  userId: string;
  name: string;
  full: number;
  half: number;
  total: number;
  /** Fechas hábiles del año, con medio día marcado. */
  dates: { date: string; half: boolean }[];
}

/** Días administrativos usados en el año por funcionario: completos, medios y total (medio = 0,5). Con `staff`, también quienes tienen 0. */
export function adminDaysByUser(absences: Rec[], year: number, nameOf: (a: Rec) => string, staff?: Staff): { rows: AdminRow[]; full: number; half: number; total: number } {
  const y = String(year);
  const map = new Map<string, AdminRow>();
  for (const a of absences) {
    if (!ADMIN_KINDS.includes(s(a.kind))) continue;
    const list = weekdays(days(from(a), to(a), `${y}-01-01`, `${y}-12-31`));
    if (!list.length) continue;
    const key = s(a.user_id) || `n:${s(a.name)}`;
    const row = map.get(key) ?? { userId: s(a.user_id), name: nameOf(a), full: 0, half: 0, total: 0, dates: [] };
    for (const d of list) {
      if (isHalf(a)) row.half++;
      else row.full++;
      row.dates.push({ date: d, half: isHalf(a) });
    }
    map.set(key, row);
  }
  for (const u of missing(staff, map)) map.set(u.id, { userId: u.id, name: staff!.nameOf(u.id), full: 0, half: 0, total: 0, dates: [] });
  const surname = bySurname(staff);
  const rows = [...map.values()].map((r) => ({ ...r, total: r.full + r.half / 2, dates: r.dates.sort((a, b) => a.date.localeCompare(b.date)) }));
  rows.sort((a, b) => b.total - a.total || surname(a, b));
  const full = rows.reduce((n, r) => n + r.full, 0);
  const half = rows.reduce((n, r) => n + r.half, 0);
  return { rows, full, half, total: full + half / 2 };
}

/** «8,5». */
export const fmtDays = (n: number) => String(n).replace('.', ',');

/** «01 Abr (½), 03 Abr». */
export const adminDatesText = (r: AdminRow) => r.dates.map((d) => `${dayMonth2(d.date)}${d.half ? ' (½)' : ''}`).join(', ');

/* ---------- licencias del año ---------- */

export interface LicenseRow {
  userId: string;
  name: string;
  count: number;
  calendarDays: number;
  workDays: number;
  periods: { from: string; to: string }[];
}

/** Licencias médicas del año por funcionario: cantidad, días corridos, días hábiles y períodos. Con `staff`, también quienes tienen 0. */
export function licenseDaysByUser(absences: Rec[], year: number, nameOf: (a: Rec) => string, staff?: Staff): { rows: LicenseRow[]; count: number; calendarDays: number; workDays: number } {
  const y = String(year);
  const map = new Map<string, LicenseRow>();
  for (const a of absences) {
    if (s(a.kind) !== LICENSE_KIND) continue;
    const list = days(from(a), to(a), `${y}-01-01`, `${y}-12-31`);
    if (!list.length) continue;
    const key = s(a.user_id) || `n:${s(a.name)}`;
    const row = map.get(key) ?? { userId: s(a.user_id), name: nameOf(a), count: 0, calendarDays: 0, workDays: 0, periods: [] };
    row.count++;
    row.calendarDays += list.length;
    row.workDays += weekdays(list).length;
    row.periods.push({ from: from(a), to: to(a) });
    map.set(key, row);
  }
  for (const u of missing(staff, map)) map.set(u.id, { userId: u.id, name: staff!.nameOf(u.id), count: 0, calendarDays: 0, workDays: 0, periods: [] });
  const surname = bySurname(staff);
  const rows = [...map.values()].map((r) => ({ ...r, periods: r.periods.sort((a, b) => a.from.localeCompare(b.from)) }));
  rows.sort((a, b) => b.calendarDays - a.calendarDays || surname(a, b));
  return {
    rows,
    count: rows.reduce((n, r) => n + r.count, 0),
    calendarDays: rows.reduce((n, r) => n + r.calendarDays, 0),
    workDays: rows.reduce((n, r) => n + r.workDays, 0),
  };
}

/** «04 Mar al 09 Nov, 10 Nov al 09 Dic». */
export const periodsText = (r: LicenseRow) => r.periods.map((p) => (p.from === p.to ? dayMonth2(p.from) : `${dayMonth2(p.from)} al ${dayMonth2(p.to)}`)).join(', ');

/* ---------- licencias del mes, vigentes y próximas ---------- */

/** Días corridos del período (ambos incluidos). */
export const calendarDays = (a: Rec) => days(from(a), to(a)).length;
/** Días hábiles del período. */
export const workDays = (a: Rec) => weekdays(days(from(a), to(a))).length;

export type Phase = 'terminada' | 'vigente' | 'proxima';
export function phaseOf(a: Rec, today: string): Phase {
  if (to(a) < today) return 'terminada';
  return from(a) <= today ? 'vigente' : 'proxima';
}
export const PHASE_LABEL: Record<Phase, string> = { terminada: 'Terminada', vigente: 'En curso', proxima: 'Próxima' };

/** Ausencias de esos motivos que tocan el mes, por fecha de inicio. */
export function ofMonth(absences: Rec[], ym: string, kinds: string[]): Rec[] {
  const lo = `${ym}-01`;
  const hi = addDays(`${shiftMonth(ym, 1)}-01`, -1);
  return absences
    .filter((a) => kinds.includes(s(a.kind)) && from(a) <= hi && to(a) >= lo)
    .sort((a, b) => from(a).localeCompare(from(b)) || to(a).localeCompare(to(b)));
}

/** Vigentes hoy o que empiezan después, por fecha de inicio. */
export function currentAndUpcoming(absences: Rec[], today: string, kinds: string[] | null): Rec[] {
  return absences.filter((a) => (!kinds || kinds.includes(s(a.kind))) && to(a) >= today).sort((a, b) => from(a).localeCompare(from(b)));
}

/**
 * Cómo se resolvió el reemplazo: contratado para todo el período, «No requiere reemplazo», reemplazantes por
 * curso, o la cantidad de bloques asignados por día. Vacío si nadie lo cubre aún.
 */
export function replacementText(a: Rec, nameOf: (id: string) => string, courseName: (id: string) => string): string {
  const mode = modeOf(a);
  if (mode === 'full_period') {
    const who = nameOf(s(a.replacement_user_id)) || s(a.replacement_name);
    return who ? `Contratado: ${who}` : 'Reemplazo contratado';
  }
  if (mode === 'sin_reemplazo') return 'No requiere reemplazo';
  const rules = courseRulesOf(a);
  if (rules.length) {
    const withPerson = rules.filter((r) => r.user_id || r.name);
    if (!withPerson.length && rules.every((r) => r.special === 'no_requiere')) return 'No requiere reemplazo';
    if (withPerson.length)
      return withPerson
        .map((r) => {
          const course = courseName(r.course_key) || r.course_key;
          const who = r.user_id ? nameOf(r.user_id) : s(r.name);
          return course ? `${course}: ${who}` : who;
        })
        .join(' · ');
  }
  const covered = coveragesOf(a).filter((c) => c.user_id || c.name || c.special);
  if (!covered.length) return '';
  if (covered.every((c) => c.special === 'no_requiere')) return 'No requiere reemplazo';
  const perDay = new Map<string, number>();
  for (const c of covered) perDay.set(c.date, (perDay.get(c.date) ?? 0) + 1);
  const max = Math.max(...perDay.values());
  return `${max} bloque${max > 1 ? 's' : ''} asignado${max > 1 ? 's' : ''} por día`;
}

/** «29 Dic · 1 día hábil» o «03 Nov al 02 Dic · 22 días hábiles». */
export function periodText(a: Rec): string {
  const n = workDays(a);
  const range = from(a) === to(a) ? dayMonth2(from(a)) : `${dayMonth2(from(a))} al ${dayMonth2(to(a))}`;
  return `${range} · ${n} día${n === 1 ? '' : 's'} hábil${n === 1 ? '' : 'es'}`;
}
