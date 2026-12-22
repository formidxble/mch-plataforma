/**
 * Lógica de la gestión diaria (sin interfaz, para poder probarla): cumpleaños, cursos sin clases,
 * parte diario, hoja semanal imprimible y horas del personal.
 */
import { parseHours } from '../../../../backends/api-core/src/gestion_rules';
import { addDays, inRange, isoWeekday, sameWeekday } from './dates';
import type { Rec } from './sync';

export { parseHours };

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function personName(u: Rec | undefined): string {
  return `${s(u?.nombres)} ${s(u?.apellidos)}`.trim() || s(u?.email);
}

/** Horas decimales como `HH:MM` (28,5 → `28:30`). */
export function fmtHours(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0:00';
  const total = Math.round(n * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/* ---------- Cumpleaños ---------- */

export interface Birthday {
  date: string;
  user: Rec;
}

/** Cumpleaños de funcionarios activos entre dos fechas (inclusive, máximo 62 días). */
export function birthdaysBetween(users: Rec[], from: string, to: string): Birthday[] {
  const byDay = new Map<string, Rec[]>();
  for (const u of users) {
    const c = s(u.cumpleanos);
    if (u.status === 'inactive' || !/^\d{2}-\d{2}$/.test(c)) continue;
    byDay.set(c, [...(byDay.get(c) ?? []), u]);
  }
  const out: Birthday[] = [];
  for (let d = from, n = 0; d <= to && n < 62; d = addDays(d, 1), n++) {
    for (const u of (byDay.get(d.slice(5)) ?? []).sort((a, b) => personName(a).localeCompare(personName(b)))) out.push({ date: d, user: u });
  }
  return out;
}

/* ---------- Cursos sin clases ---------- */

export const SUSPENSION_JORNADAS = [
  { value: 'ambas', label: 'Jornada completa' },
  { value: 'manana', label: 'Mañana' },
  { value: 'tarde', label: 'Tarde' },
];

/** Etiqueta de jornada (acepta también las del sistema anterior: `mañana`, `completa` o un tramo `11:00-14:00`). */
export function jornadaLabel(v: unknown): string {
  const j = s(v).trim();
  if (!j || j === 'ambas' || j === 'completa') return 'Jornada completa';
  if (j === 'manana' || j === 'mañana') return 'Mañana';
  if (j === 'tarde') return 'Tarde';
  return j.replace('-', '–');
}

export function activeOn(list: Rec[], date: string): Rec[] {
  return list.filter((r) => inRange(date, r.date_from, r.date_to || r.date_from));
}

export function courseNames(ids: unknown, courses: Map<string, Rec>): string {
  return arr(ids)
    .map((id) => courses.get(id))
    .sort((a, b) => Number(a?.orden ?? 0) - Number(b?.orden ?? 0))
    .map((c, i) => s(c?.name) || arr(ids)[i] || '')
    .join(', ');
}

/** Cursos sin clases vigentes o futuros primero (por fecha), luego los pasados (más recientes primero). */
export function splitSuspensions(list: Rec[], today: string): { current: Rec[]; past: Rec[] } {
  const end = (r: Rec) => s(r.date_to) || s(r.date_from);
  return {
    current: list.filter((r) => end(r) >= today).sort((a, b) => s(a.date_from).localeCompare(s(b.date_from))),
    past: list.filter((r) => end(r) < today).sort((a, b) => end(b).localeCompare(end(a))),
  };
}

/* ---------- Ausencias ---------- */

const ABSENCE_LABEL: Record<string, string> = {
  administrativo: 'Día administrativo',
  admin_medio: 'Medio día administrativo',
  permiso: 'Permiso',
  licencia: 'Licencia médica',
  capacitacion: 'Capacitación / comisión',
  salida_campeonato: 'Salida a campeonato',
  otro: 'Otro',
};

export function absenceLabel(kind: unknown): string {
  const k = s(kind);
  return ABSENCE_LABEL[k] ?? (k ? k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' ') : 'Ausencia');
}

/* ---------- Parte diario ---------- */

export interface ReportRow {
  when: string;
  lines: string[];
  warn?: boolean;
}
export interface ReportGroup {
  title: string;
  rows: ReportRow[];
}

export const SECTION_ORDER = ['INFO', 'COLEGIO', 'ESTUDIANTES', 'UTP', 'PIE', 'EXTERNA'];
const sectionRank = (e: Rec) => {
  const i = SECTION_ORDER.indexOf(s(e.section));
  return i < 0 ? SECTION_ORDER.length : i;
};

/** Talleres y reuniones fijas de la matriz semanal vigentes ese día. */
export function matrixOn(matrix: Rec[], date: string, categories: string[]): Rec[] {
  return matrix
    .filter((m) => categories.includes(s(m.category)) && sameWeekday(m.day, date))
    .filter((m) => inRange(date, m.valid_from || '0000-01-01', m.valid_to || '9999-12-31'))
    .filter((m) => !arr(m.excluded_dates).includes(date))
    .sort((a, b) => s(a.start).localeCompare(s(b.start)) || s(a.title).localeCompare(s(b.title)));
}

export function dailyReport(input: { date: string; users: Rec[]; courses: Rec[]; spaces: Rec[]; absences: Rec[]; suspensions: Rec[]; events: Rec[]; matrix: Rec[] }): ReportGroup[] {
  const { date } = input;
  const users = new Map(input.users.map((u) => [u.id, u]));
  const courses = new Map(input.courses.map((c) => [c.id, c]));
  const spaces = new Map(input.spaces.map((x) => [x.id, x]));
  const groups: ReportGroup[] = [];

  const abs = activeOn(input.absences, date).sort((a, b) => personName(users.get(s(a.user_id))).localeCompare(personName(users.get(s(b.user_id)))));
  if (abs.length) {
    groups.push({
      title: 'Ausencias y coberturas',
      rows: abs.map((a) => {
        const cov = (Array.isArray(a.block_coverages) ? (a.block_coverages as Rec[]) : []).filter((c) => !c.date || c.date === date).sort((x, y) => s(x.start).localeCompare(s(y.start)));
        const lines = [`${personName(users.get(s(a.user_id))) || 'Funcionario'} — ${absenceLabel(a.kind)}`];
        if (a.replacement_mode === 'full_period' && a.replacement_user_id) lines.push(`Reemplazo: ${personName(users.get(s(a.replacement_user_id)))}`);
        for (const c of cov) lines.push(`${s(c.start)}–${s(c.end)} cubre ${personName(users.get(s(c.user_id))) || 'sin asignar'}`);
        return { when: jornadaLabel(a.jornada), lines };
      }),
    });
  }

  const sus = activeOn(input.suspensions, date);
  if (sus.length) groups.push({ title: 'Cursos sin clases', rows: sus.map((x) => ({ when: jornadaLabel(x.jornada), lines: [courseNames(x.courses, courses), s(x.reason)].filter(Boolean), warn: true })) });

  // Avisos generales primero; luego por hora (las de todo el día antes) y por sección.
  const evs = input.events.filter((e) => e.date === date).sort((a, b) => Number(b.section === 'INFO') - Number(a.section === 'INFO') || s(a.time).localeCompare(s(b.time)) || sectionRank(a) - sectionRank(b));
  if (evs.length) {
    groups.push({
      title: 'Actividades del día',
      rows: evs.map((e) => {
        const extra = [courseNames(e.courses, courses), s(spaces.get(s(e.space_id))?.name)].filter(Boolean).join(' · ');
        return { when: s(e.time) || 'Todo el día', lines: [s(e.title), ...(extra ? [extra] : [])], warn: e.section === 'INFO' };
      }),
    });
  }

  const tal = matrixOn(input.matrix, date, ['TALLER_ACLE']);
  if (tal.length) groups.push({ title: 'Talleres', rows: tal.map((m) => ({ when: `${s(m.start)}–${s(m.end)}`, lines: [s(m.title)] })) });

  const cum = birthdaysBetween(input.users, date, date);
  if (cum.length) groups.push({ title: 'Cumpleaños', rows: [{ when: '', lines: [cum.map((b) => personName(b.user)).join(', ')] }] });
  return groups;
}

/** Texto plano del parte diario, para pegar en un correo o mensaje. */
export function reportText(title: string, groups: ReportGroup[]): string {
  const out = [title, ''];
  for (const g of groups) {
    out.push(g.title.toUpperCase());
    for (const r of g.rows) out.push(`- ${[r.when, r.lines[0]].filter(Boolean).join(' · ')}`, ...r.lines.slice(1).map((l) => `    ${l}`));
    out.push('');
  }
  if (groups.length === 0) out.push('Sin novedades registradas.');
  return out.join('\n').trim();
}

/* ---------- Hoja semanal ---------- */

export type BubbleKind = 'ESTUDIANTES' | 'UTP' | 'PIE' | 'COLEGIO' | 'INFO' | 'EXTERNA' | 'SIN_CLASES' | 'CUMPLE';
export interface Bubble {
  kind: BubbleKind;
  time: string;
  title: string;
  sub: string;
}
export interface WeekDay {
  date: string;
  students: Bubble[];
  staff: Bubble[];
}

/** Días lunes a viernes con las actividades separadas en estudiantes y funcionarios, como en la hoja semanal. */
export function weekSheet(input: { monday: string; users: Rec[]; courses: Rec[]; events: Rec[]; suspensions: Rec[] }): WeekDay[] {
  const courses = new Map(input.courses.map((c) => [c.id, c]));
  const days = [0, 1, 2, 3, 4].map((i) => addDays(input.monday, i)).filter((d) => isoWeekday(d) <= 5);
  const cum = birthdaysBetween(input.users, input.monday, addDays(input.monday, 6));
  return days.map((date) => {
    const evs = input.events.filter((e) => e.date === date).sort((a, b) => s(a.time).localeCompare(s(b.time)) || s(a.title).localeCompare(s(b.title)));
    const bubble = (e: Rec): Bubble => ({ kind: (SECTION_ORDER.includes(s(e.section)) ? s(e.section) : 'COLEGIO') as BubbleKind, time: s(e.time), title: s(e.title), sub: courseNames(e.courses, courses) });
    const sus = activeOn(input.suspensions, date).map((x): Bubble => ({ kind: 'SIN_CLASES', time: '', title: `Sin clases: ${courseNames(x.courses, courses)}`, sub: [jornadaLabel(x.jornada), s(x.reason)].filter(Boolean).join(' · ') }));
    // Los cumpleaños de sábado y domingo se muestran el viernes.
    const isFriday = isoWeekday(date) === 5;
    const birthdays = cum.filter((b) => b.date === date || (isFriday && b.date > date)).map((b): Bubble => ({ kind: 'CUMPLE', time: '', title: `Cumpleaños: ${personName(b.user)}`, sub: b.date === date ? '' : 'fin de semana' }));
    return {
      date,
      students: [...sus, ...evs.filter((e) => e.section === 'ESTUDIANTES').map(bubble)],
      staff: [...evs.filter((e) => e.section !== 'ESTUDIANTES').map(bubble), ...birthdays],
    };
  });
}

/* ---------- Personal ---------- */

export const BLOCK_TYPE_LABEL: Record<string, string> = {
  clase: 'Clases',
  codocencia: 'Codocencia',
  lineal: 'Lineal',
  recurso: 'Aula de recursos',
  acle: 'Talleres ACLE',
  no_lectivo: 'No lectivo',
  colaborativo: 'Trabajo colaborativo',
  consejo: 'Consejo de profesores',
  coord: 'Coordinación',
  depto: 'Departamento',
  apod: 'Atención de apoderados',
  gestion: 'Gestión',
  turno: 'Turnos',
  colacion: 'Colación',
};

function minutes(t: unknown): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(s(t));
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number.NaN;
}

/** Horas semanales del horario cargado, por tipo de bloque (sin contar colación en el total). */
export function scheduleHours(blocks: Rec[], userId: string): { byType: { type: string; label: string; hours: number }[]; total: number } {
  const acc = new Map<string, number>();
  for (const b of blocks) {
    if (b.user_id !== userId) continue;
    const d = minutes(b.end) - minutes(b.start);
    if (!Number.isFinite(d) || d <= 0) continue;
    const t = s(b.type) || 'otro';
    acc.set(t, (acc.get(t) ?? 0) + d);
  }
  const byType = [...acc.entries()]
    .map(([type, m]) => ({ type, label: BLOCK_TYPE_LABEL[type] ?? type, hours: m / 60 }))
    .sort((a, b) => b.hours - a.hours);
  return { byType, total: byType.filter((x) => x.type !== 'colacion').reduce((n, x) => n + x.hours, 0) };
}

/** Horas declaradas del contrato (acepta números o `HH:MM`). */
export function declaredHours(u: Rec | undefined): { contrato: number; lectivas: number; no_lectivas: number } | null {
  const h = u?.horas;
  if (!h || typeof h !== 'object') return null;
  const r = h as Record<string, unknown>;
  const n = (v: unknown) => {
    const x = parseHours(v);
    return Number.isFinite(x) ? x : 0;
  };
  return { contrato: n(r.contrato), lectivas: n(r.lectivas), no_lectivas: n(r.no_lectivas) };
}

export function estamentos(u: Rec): string[] {
  return s(u.estamento)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Cumpleaños `MM-DD` como «14 de marzo». */
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function birthdayLabel(v: unknown): string {
  const m = /^(\d{2})-(\d{2})$/.exec(s(v));
  if (!m) return '';
  return `${Number(m[2])} de ${MONTHS[Number(m[1]) - 1] ?? ''}`.trim();
}
