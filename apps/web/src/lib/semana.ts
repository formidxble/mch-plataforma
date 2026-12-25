/**
 * Semana y Calendario de Actividades (sin interfaz, para poder probarlos): bandas por día, reuniones fijas
 * agrupadas, talleres y reforzamientos de `weekly_matrix`, posibles duplicados, boletín del viernes y la
 * grilla mensual. Es la misma organización que usa la plataforma publicada.
 */
import { addDays, inRange, isoWeekday, sameWeekday } from './dates';
import { itemText, parseDetail, sectionRank, startMinutes } from './detalle';
import { birthdaysBetween, type Birthday } from './gestionDiaria';
import { dayMonth, schoolWeek, type SchoolWeek } from './semanas';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const norm = (t: unknown) =>
  s(t)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const toMin = (hhmm: unknown) => {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(s(hhmm).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
};

export const SECTION_IDS = ['INFO', 'ESTUDIANTES', 'UTP', 'PIE', 'COLEGIO', 'EXTERNA'] as const;
export type SectionId = (typeof SECTION_IDS)[number];
export const STAFF_SECTIONS: SectionId[] = ['UTP', 'PIE', 'COLEGIO'];

/** Sección del evento (las desconocidas cuentan como actividades de estudiantes). */
export function sectionOf(e: Rec): SectionId {
  const v = s(e.section).toUpperCase();
  return (SECTION_IDS as readonly string[]).includes(v) ? (v as SectionId) : 'ESTUDIANTES';
}

/** Hito del calendario mensual (`monthly`). */
export const isMonthly = (e: Rec) => e.monthly === true || e.monthly === 'true' || e.monthly === 'SI';

/** «Karina Filun»: primer nombre y primer apellido. */
export function shortName(u: Rec | undefined): string {
  if (!u) return '';
  const first = s(u.nombres).trim().split(/\s+/)[0] ?? '';
  const last = s(u.apellidos).trim().split(/\s+/)[0] ?? '';
  return `${first} ${last}`.trim() || s(u.email);
}

/** Orden de las actividades de un día: sin hora primero y luego por hora de inicio. */
export const byStartTime = (a: Rec, b: Rec) => startMinutes(a) - startMinutes(b);

/* ---------- Rutina semanal (`weekly_matrix`) ---------- */

const RE_NO_CLASSES = /\b(feriado|interferiado|vacaciones|receso|suspension de clases|sin clases)\b/;

/** Evento que deja el día sin clases (feriado, receso…). «Recuperación de interferiado» sí tiene clases. */
export function noClassesEvent(events: Rec[], date: string): Rec | undefined {
  return events.find((e) => e.date === date && RE_NO_CLASSES.test(norm(e.title)) && !/^recuperacion\b/.test(norm(e.title)));
}

/** Día con clases: de lunes a viernes, en semana lectiva (si hay calendario cargado) y sin feriado ni receso. */
export function hasClasses(input: { events: Rec[]; weeks: Rec[] }, date: string): boolean {
  if (isoWeekday(date) > 5) return false;
  if (input.weeks.length) {
    const w = schoolWeek(input.weeks, date);
    if (!w || !w.lectiva) return false;
  }
  return !noClassesEvent(input.events, date);
}

/**
 * Actividades permanentes de una fecha: de lunes a viernes, en semanas lectivas (si hay calendario cargado),
 * fuera de feriados, dentro de su vigencia y sin las fechas quitadas.
 */
export function routineOn(input: { matrix: Rec[]; events: Rec[]; weeks: Rec[] }, date: string, categories: string[]): Rec[] {
  if (!hasClasses(input, date)) return [];
  return input.matrix
    .filter((m) => categories.includes(s(m.category)) && sameWeekday(m.day, date))
    .filter((m) => inRange(date, m.valid_from || '0000-01-01', m.valid_to || '9999-12-31'))
    .filter((m) => !arr(m.excluded_dates).includes(date))
    .sort((a, b) => toMin(a.start) - toMin(b.start) || s(a.title).localeCompare(s(b.title), 'es'));
}

/* ---------- Reuniones fijas ---------- */

export type MeetingKind = 'CONSEJO' | 'LINEAL' | 'GEN' | 'DEPTO' | 'PIE';

export function meetingKind(title: unknown): MeetingKind {
  const t = norm(title);
  if (/colaborativo/.test(t)) return 'PIE';
  if (/\b(departamento|depto)\b/.test(t) && !/\bcoordinador/.test(t)) return 'DEPTO';
  if (/\bconsejo\b/.test(t) && !/escolar/.test(t)) return 'CONSEJO';
  if (/\blineal(es)?\b/.test(t)) return 'LINEAL';
  return 'GEN';
}

export const MEETING_GROUPS: Record<MeetingKind, { section: SectionId; label: string; ord: number }> = {
  CONSEJO: { section: 'COLEGIO', label: 'Consejo de profesores', ord: 10 },
  LINEAL: { section: 'UTP', label: 'Reuniones lineales', ord: 11 },
  DEPTO: { section: 'UTP', label: 'Reuniones de departamento', ord: 12 },
  PIE: { section: 'PIE', label: 'Trabajo colaborativo PIE', ord: 13 },
  GEN: { section: 'UTP', label: 'Reuniones', ord: 14 },
};

const MEETING_PREFIX: Partial<Record<MeetingKind, RegExp>> = {
  CONSEJO: /^consejo\s+de\s+profesores\s*[-–:]?\s*/i,
  LINEAL: /^reuni[oó]n(es)?\s+lineal(es)?\s*[-–:]?\s*/i,
  DEPTO: /^reuni[oó]n(es)?\s+(de\s+)?(departamento|depto\.?)\s*[-–:]?\s*/i,
  PIE: /^trabajo\s+colaborativo\s+pie\s*[-–:]?\s*/i,
};

/** Título dentro de su grupo, sin repetir el nombre del grupo («Reunión de Departamento Historia» → «Historia»). */
export function meetingShortTitle(m: Rec): string {
  const re = MEETING_PREFIX[meetingKind(m.title)];
  const t = re ? s(m.title).replace(re, '').trim() : '';
  return t || s(m.title);
}

/** Taller o reforzamiento sin la palabra inicial («Taller de Ajedrez» → «Ajedrez»). */
export function routineShortTitle(m: Rec): string {
  const t = s(m.title);
  const out = s(m.category) === 'REFORZAMIENTO' ? t.replace(/^reforzamiento\s+/i, '') : t.replace(/^taller(es)?\s+(de\s+)?/i, '');
  return out.trim() || t;
}

/* ---------- Cambiar una actividad fija en una fecha ---------- */

/** Quitarla solo esa fecha (queda en `excluded_dates`). */
export function skipDate(m: Rec, date: string): Rec {
  return { ...m, excluded_dates: [...new Set([...arr(m.excluded_dates), date])].sort() };
}

/**
 * Dejar de hacerla desde una fecha: vigente hasta el día anterior y sin las fechas quitadas posteriores.
 * Si no alcanzó a empezar, devuelve `null` (corresponde eliminarla).
 */
export function endFrom(m: Rec, date: string): Rec | null {
  const until = addDays(date, -1);
  if (s(m.valid_from) && until < s(m.valid_from)) return null;
  return { ...m, valid_to: until, excluded_dates: arr(m.excluded_dates).filter((d) => d <= until) };
}

/** Datos de la actividad que reemplaza una reunión fija solo esa fecha. */
export function overrideOf(m: Rec, date: string): Record<string, unknown> {
  return {
    date,
    title: s(m.title),
    time: `${s(m.start)}-${s(m.end)}`,
    section: s(m.category) === 'REUNION_FIJA' ? MEETING_GROUPS[meetingKind(m.title)].section : 'COLEGIO',
    monthly: false,
    space_id: s(m.space_id),
    fixed_override_id: m.id,
    origin: `Reunión fija · ${m.id}`,
  };
}

/* ---------- Bloques de cada día ---------- */

export type Block =
  | { kind: 'event'; section: SectionId; t: number; ord: number; e: Rec; fixed: Rec | null }
  | { kind: 'group'; section: SectionId; t: number; ord: number; label: string; meeting: MeetingKind; items: Rec[] }
  | { kind: 'ref' | 'tal'; section: 'REF' | 'TAL'; t: number; ord: number; items: Rec[] };

const ORD_STAFF: Record<string, number> = { UTP: 0, PIE: 1, COLEGIO: 2 };

/** Evento que reemplaza una reunión fija ese día: si no trae hora, usa la de la reunión. */
export function withFixedTime(e: Rec, fixed: Rec | null): Rec {
  if (!fixed || s(e.time).trim()) return e;
  return { ...e, time: `${s(fixed.start)}-${s(fixed.end)}`, ...(!s(e.space_id) && !parseDetail(e.detail_lines).length && s(fixed.space_id) ? { space_id: fixed.space_id } : {}) };
}

/**
 * Franja «Actividades funcionarios» de un día, por hora de inicio (sin hora primero).
 * Un consejo o reunión lineal del calendario (o un evento con `fixed_override_id`) es la reunión de ese día:
 * la reunión fija que cambia no se muestra. Las reuniones fijas restantes se agrupan por tipo.
 */
export function staffBlocks(dayEvents: Rec[], fixedMeetings: Rec[]): Block[] {
  const removed = new Set<string>();
  const out: Block[] = [];
  for (const e of dayEvents.filter((x) => STAFF_SECTIONS.includes(sectionOf(x)))) {
    const section = sectionOf(e);
    const own = fixedMeetings.find((m) => m.id === s(e.fixed_override_id));
    const kind = own ? meetingKind(own.title) : meetingKind(e.title);
    if (!own && kind !== 'CONSEJO' && kind !== 'LINEAL') {
      out.push({ kind: 'event', section, t: startMinutes(e), ord: ORD_STAFF[section] ?? 9, e, fixed: null });
      continue;
    }
    let replaced = own ? [own] : fixedMeetings.filter((m) => meetingKind(m.title) === kind);
    if (!own && replaced.length > 1) {
      const a = toMin(s(e.time));
      const b = toMin(s(e.time).split(/\s*[-–a]\s*/)[1] ?? '');
      if (a >= 0) {
        const cross = replaced.filter((m) => toMin(m.start) < (b > a ? b : a + 1) && toMin(m.end) > a);
        if (cross.length) replaced = cross;
      }
    }
    for (const m of replaced) removed.add(m.id);
    const fixed = replaced[0] ?? null;
    const t = startMinutes(e);
    out.push({ kind: 'event', section, t: t >= 0 ? t : fixed ? toMin(fixed.start) : -1, ord: ORD_STAFF[section] ?? 9, e, fixed });
  }
  const groups = new Map<MeetingKind, Extract<Block, { kind: 'group' }>>();
  for (const m of fixedMeetings.filter((x) => !removed.has(x.id))) {
    const k = meetingKind(m.title);
    const g = MEETING_GROUPS[k];
    let block = groups.get(k);
    if (!block) {
      block = { kind: 'group', section: g.section, t: toMin(m.start), ord: g.ord, label: g.label, meeting: k, items: [] };
      groups.set(k, block);
    }
    block.items.push(m);
  }
  for (const g of groups.values()) {
    g.items.sort((a, b) => toMin(a.start) - toMin(b.start) || s(a.title).localeCompare(s(b.title), 'es'));
    g.t = toMin(g.items[0]!.start);
    out.push(g);
  }
  return out.sort((a, b) => a.t - b.t || a.ord - b.ord);
}

export interface WeekDay {
  date: string;
  /** Ausencias registradas ese día (insignia «N aus.»). */
  absences: number;
  info: Rec[];
  /** Cumpleaños del día; el viernes también los del fin de semana. */
  birthdays: Birthday[];
  students: Rec[];
  /** Funcionarios (eventos y reuniones fijas agrupadas) y al final las externas. */
  staff: Block[];
  ref: Rec[];
  tal: Rec[];
  /** Orden cronológico: todo salvo información y cumpleaños, que van fijos bajo la fecha. */
  chrono: Block[];
  events: Rec[];
}

export interface WeekInput {
  monday: string;
  events: Rec[];
  matrix: Rec[];
  users: Rec[];
  absences: Rec[];
  weeks: Rec[];
}

export interface WeekModel {
  monday: string;
  week: SchoolWeek | null;
  title: string;
  subtitle: string;
  /** «Semana 31 de clases» (o la etiqueta del receso) para el boletín. */
  label: string;
  days: WeekDay[];
  count: number;
  duplicates: Set<string>;
}

export function weekTitle(week: SchoolWeek | null): string {
  if (!week) return 'Semana';
  return week.lectiva ? `Semana ${week.n} de clases` : week.etiqueta || 'Receso';
}

export function weekModel(input: WeekInput): WeekModel {
  const { monday } = input;
  const dates = [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
  const week = input.weeks.length ? schoolWeek(input.weeks, monday) : null;
  const birthdays = birthdaysBetween(input.users, monday, addDays(monday, 6));
  const duplicates = new Set<string>();
  let count = 0;
  const days = dates.map((date, i): WeekDay => {
    const events = input.events.filter((e) => e.date === date).sort(byStartTime);
    count += events.length;
    for (const id of possibleDuplicates(events)) duplicates.add(id);
    const of = (sec: SectionId) => events.filter((e) => sectionOf(e) === sec);
    const fixed = routineOn(input, date, ['REUNION_FIJA']);
    const ref = routineOn(input, date, ['REFORZAMIENTO']);
    const tal = routineOn(input, date, ['TALLER_ACLE']);
    const staff = [...staffBlocks(events, fixed), ...of('EXTERNA').map((e): Block => ({ kind: 'event', section: 'EXTERNA', t: startMinutes(e), ord: 40, e, fixed: null }))];
    const chrono: Block[] = [
      ...of('ESTUDIANTES').map((e): Block => ({ kind: 'event', section: 'ESTUDIANTES', t: startMinutes(e), ord: 0, e, fixed: null })),
      ...staff.map((b) => ({ ...b, ord: b.section === 'EXTERNA' ? 40 : 10 + b.ord })),
      ...(ref.length ? [{ kind: 'ref', section: 'REF', t: Math.min(...ref.map((m) => toMin(m.start))), ord: 50, items: ref } as Block] : []),
      ...(tal.length ? [{ kind: 'tal', section: 'TAL', t: Math.min(...tal.map((m) => toMin(m.start))), ord: 51, items: tal } as Block] : []),
    ].sort((a, b) => a.t - b.t || a.ord - b.ord);
    return {
      date,
      absences: input.absences.filter((a) => inRange(date, a.date_from, a.date_to)).length,
      info: of('INFO'),
      birthdays: birthdays.filter((b) => b.date === date || (i === 4 && b.date > date)),
      students: of('ESTUDIANTES'),
      staff,
      ref,
      tal,
      chrono,
      events,
    };
  });
  const label = weekTitle(week);
  const year = monday.slice(0, 4);
  return {
    monday,
    week,
    title: label,
    subtitle: `${dayMonth(monday)} al ${dayMonth(dates[4]!)} ${year}${week ? (week.semestre ? ` · Semestre ${week.semestre}` : '') : ' · fuera del año lectivo'}`,
    label,
    days,
    count,
    duplicates,
  };
}

/** Posibles duplicados de un mismo día («SIMCE 2° Medio» / «SIMCE II° Medio»): ids de los repetidos. */
export function possibleDuplicates(events: Rec[]): Set<string> {
  const ROMAN: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4' };
  const key = (t: unknown) =>
    norm(t)
      .replace(/\b(iv|iii|ii|i)(?=\s*°|\s*medio)/g, (m) => ROMAN[m] ?? m)
      .replace(/[^a-z0-9]/g, '');
  const seen: string[] = [];
  const dup = new Set<string>();
  for (const e of events) {
    const k = key(e.title);
    if (k.length >= 4 && seen.some((v) => v === k || (Math.min(v.length, k.length) >= 8 && (v.includes(k) || k.includes(v))))) dup.add(e.id);
    seen.push(k);
  }
  return dup;
}

/* ---------- Boletín del viernes ---------- */

const DAY_UPPER = ['LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES'];

export interface BulletinNames {
  person: (u: Rec) => string;
  space: (id: string) => string;
  course: (id: string) => string;
}

function eventLines(e: Rec, pre: string, n: BulletinNames): string[] {
  const items = parseDetail(e.detail_lines);
  const courses = arr(e.courses).map(n.course).filter(Boolean).join(', ');
  const place = s(e.space_id) ? n.space(s(e.space_id)) : '';
  const time = s(e.time).trim();
  const head = `   ${pre} ${time ? `${time} ` : ''}${s(e.title)}${!items.length && courses ? ` (${courses})` : ''}${!items.length && place ? ` — ${place}` : ''}`;
  return [head, ...items.map((i) => `       ${'sub' in i ? `-- ${i.sub} --` : [i.hora, itemText(i)].filter(Boolean).join(' ')}`)];
}

function routineLines(title: string, items: Rec[], n: BulletinNames, short: (m: Rec) => string = (m) => s(m.title)): string[] {
  if (!items.length) return [];
  return [`   • ${title}:`, ...items.map((m) => `       ${s(m.start)}–${s(m.end)} ${short(m)}${s(m.space_id) ? ` (${n.space(s(m.space_id))})` : ''}`)];
}

function blockLines(b: Block, n: BulletinNames): string[] {
  if (b.kind === 'event') return eventLines(withFixedTime(b.e, b.fixed), '•', n);
  if (b.kind === 'group') return routineLines(b.label, b.items, n, b.meeting === 'GEN' ? undefined : meetingShortTitle);
  return routineLines(b.kind === 'ref' ? 'Reforzamiento' : 'Talleres extraescolares', b.items, n);
}

function infoLines(d: WeekDay, n: BulletinNames): string[] {
  const out = d.info.flatMap((e) => eventLines(e, '[!]', n));
  if (d.birthdays.length) out.push(`   ¡FELIZ CUMPLEAÑOS! ${d.birthdays.map((b) => n.person(b.user)).join(', ')}`);
  return out;
}

/** Texto del boletín semanal, listo para copiar en un correo o WhatsApp. */
export function bulletin(model: WeekModel, names: BulletinNames, chrono = false): { text: string; subject: string } {
  const friday = addDays(model.monday, 4);
  const ln = [`BOLETÍN SEMANAL — ${model.label} (${dayMonth(model.monday)} al ${dayMonth(friday)})`, ''];
  const dayHead = (d: WeekDay, i: number, indent: string) => `${indent}${DAY_UPPER[i]} ${dayMonth(d.date)}`;
  if (chrono) {
    model.days.forEach((d, i) => {
      const b = [...infoLines(d, names), ...d.chrono.flatMap((x) => blockLines(x, names))];
      if (b.length) ln.push(dayHead(d, i, ''), ...b, '');
    });
  } else {
    const bands: [string, (d: WeekDay) => string[]][] = [
      ['INFORMACIÓN', (d) => infoLines(d, names)],
      ['ACTIVIDADES ESTUDIANTES', (d) => d.students.flatMap((e) => eventLines(e, '•', names))],
      ['ACTIVIDADES FUNCIONARIOS', (d) => d.staff.flatMap((x) => blockLines(x, names))],
      ['TALLERES Y REFORZAMIENTOS', (d) => [...routineLines('Reforzamiento', d.ref, names), ...routineLines('Talleres extraescolares', d.tal, names)]],
    ];
    for (const [title, lines] of bands) {
      ln.push(title);
      model.days.forEach((d, i) => {
        const b = lines(d);
        if (b.length) ln.push(dayHead(d, i, '  '), ...b);
      });
      ln.push('');
    }
  }
  return { text: ln.join('\n'), subject: `Boletín semanal · ${model.label}` };
}

/* ---------- Calendario mensual ---------- */

export const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** Días de la grilla del mes (`YYYY-MM`), de lunes a domingo, completando con los meses vecinos. */
export function monthGrid(ym: string): string[] {
  const first = `${ym}-01`;
  let d = addDays(first, 1 - isoWeekday(first));
  const out: string[] = [];
  do {
    for (let i = 0; i < 7; i++, d = addDays(d, 1)) out.push(d);
  } while (d.slice(0, 7) === ym);
  return out;
}

/** Hitos del calendario mensual por mes (`YYYY-MM` → cantidad). */
export function monthCounts(events: Rec[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of events) if (isMonthly(e) && s(e.date)) out.set(s(e.date).slice(0, 7), (out.get(s(e.date).slice(0, 7)) ?? 0) + 1);
  return out;
}

/** Hitos de un día del calendario: información primero, externas al final y por hora. */
export function monthDayEvents(events: Rec[], date: string, section = ''): Rec[] {
  return events
    .filter((e) => e.date === date && isMonthly(e) && (!section || sectionOf(e) === section))
    .sort((a, b) => sectionRank(sectionOf(a)) - sectionRank(sectionOf(b)) || startMinutes(a) - startMinutes(b));
}

/** «S31» en el lunes de una semana lectiva, «Receso» en un receso o vacío. */
export function weekTag(weeks: Rec[], monday: string): string {
  if (!weeks.length || isoWeekday(monday) !== 1) return '';
  const w = schoolWeek(weeks, monday);
  if (!w) return '';
  return w.lectiva ? `S${w.n}` : 'Receso';
}

/** Año escolar: el de la primera semana lectiva cargada o el de la fecha dada. */
export function schoolYear(weeks: Rec[], fallback: string): number {
  const first = weeks.map((w) => s(w.inicio)).filter(Boolean).sort()[0];
  return Number((first ?? fallback).slice(0, 4));
}

/* ---------- Detalle (editor del formulario) ---------- */

export type DetailRow = { sub: string } | { hora: string; curso: string; act: string; lugar: string };

/** Serializa las líneas del editor como `detail_lines` (lo inverso de `parseDetail`). */
export function serializeDetail(rows: DetailRow[]): string[] {
  const out: string[] = [];
  for (const r of rows) {
    if ('sub' in r) {
      if (r.sub.trim()) out.push(`## ${r.sub.trim()}`);
      continue;
    }
    const [hora, curso, act, lugar] = [r.hora, r.curso, r.act, r.lugar].map((x) => x.trim().replace(/\|/g, '/'));
    if (!hora && !curso && !act && !lugar) continue;
    // Sin curso ni lugar queda «08:00 Actividad»; si falta la hora se usa el formato con barras para que no se lea como subsección.
    out.push(curso || lugar || !hora ? `${hora} | ${curso} | ${act} | ${lugar}`.trim() : `${hora} ${act}`.trim());
  }
  return out;
}
