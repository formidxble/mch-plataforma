/**
 * Avisos del formulario de actividad («Cosas por resolver») y unión de hitos repetidos, sin interfaz para
 * poder probarlos:
 * - Lugar ocupado: el espacio de la actividad (su `space_id` o el lugar de cada línea del detalle) ya tiene
 *   otra actividad, una actividad fija, una clase o una reserva a la misma hora.
 * - Curso con evaluación ese día: un curso de la actividad tiene ese día una evaluación del calendario de
 *   evaluaciones o una actividad que es una prueba (ensayo, SIMCE, control…).
 * - Hitos repetidos: un hito del calendario mensual y una actividad solo de la semana, el mismo día y con el
 *   mismo nombre, que conviene dejar en una sola.
 */
import { activeOn } from './gestionDiaria';
import { parseDetail } from './detalle';
import { hasClasses, isMonthly, routineOn, sectionOf } from './semana';
import { sameWeekday } from './dates';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' && v ? v.split(',').map((x) => x.trim()) : []);
const norm = (t: unknown) =>
  s(t)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const toMin = (v: unknown) => {
  const m = /(\d{1,2})[:.](\d{2})/.exec(s(v));
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
};
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Jornada completa cuando la actividad no tiene hora. */
const FULL_DAY: [number, number] = [8 * 60, 19 * 60];

/** «09:00-10:30» → minutos; solo inicio → una hora; sin hora → el día completo. */
export function timeRange(time: unknown): [number, number] {
  const m = /(\d{1,2}[:.]\d{2})\s*(?:-|–|a)\s*(\d{1,2}[:.]\d{2})/.exec(s(time));
  if (m) return [toMin(m[1]), toMin(m[2])];
  const a = toMin(time);
  return a >= 0 ? [a, a + 60] : FULL_DAY;
}
const hasTime = (v: unknown) => toMin(v) >= 0;
const overlaps = (a: number, b: number, c: number, d: number) => a < d && c < b;

export interface SpaceUse {
  id: string;
  a: number;
  b: number;
}

/** Id del espacio que nombra un texto (su nombre o su id). */
export function spaceFromText(text: unknown, spaces: Rec[]): string {
  const k = norm(text).trim();
  if (!k) return '';
  return spaces.find((x) => norm(x.name).trim() === k || norm(x.id) === k)?.id ?? '';
}

/** Espacios que ocupa una actividad: el suyo y el de cada línea del detalle, con la hora de la línea o la de la actividad. */
export function spaceUses(e: Rec, spaces: Rec[]): SpaceUse[] {
  const out: SpaceUse[] = [];
  const add = (id: string, time: unknown) => {
    if (!id) return;
    const [a, b] = timeRange(hasTime(time) ? time : e.time);
    if (!out.some((u) => u.id === id && u.a === a && u.b === b)) out.push({ id, a, b });
  };
  for (const id of arr(e.space_id)) add(id, '');
  for (const i of parseDetail(e.detail_lines)) if (!('sub' in i) && i.lugar) add(spaceFromText(i.lugar, spaces), i.hora);
  return out;
}

/* ---------- Cursos que nombra un texto ---------- */

const ROMAN: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4' };
/** «II° Medios» → «2 medio»; «1° Básico A» → «1 basico a». */
const courseKey = (t: unknown) =>
  ` ${norm(t)
    .replace(/\b(iv|iii|ii|i)(?=\s*[°º]|\s+medio)/g, (m) => ROMAN[m] ?? m)
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(basico|medio)s\b/g, '$1')
    .replace(/\bbasicos?\b/g, 'basico')
    .trim()} `;

/** Cursos que afecta un texto: su nombre, todo su nivel («4° básicos»), su ciclo o «todos». */
export function coursesFromText(text: unknown, courses: Rec[]): string[] {
  const t = courseKey(text);
  if (!t.trim()) return [];
  if (/ todos( los)?( cursos| ciclos)? /.test(t) && !/ todos los (profesores|docentes|funcionarios|asistentes) /.test(t)) return courses.map((c) => c.id);
  return courses
    .filter((c) => {
      const name = courseKey(c.name);
      if (name.trim() && t.includes(name)) return true;
      const level = /^ (\d+ (?:basico|medio))(?: [a-z])? $/.exec(name)?.[1];
      if (level && new RegExp(` ${level} (?![a-z] )`).test(t)) return true;
      const ciclo = courseKey(c.ciclo);
      return ciclo.trim().length > 3 && t.includes(ciclo);
    })
    .map((c) => c.id);
}

/** Cursos de una actividad: los suyos, los de cada línea o subsección del detalle y, si se pide, los que nombra el título. */
export function eventCourses(e: Rec, courses: Rec[], withTitle = false): Set<string> {
  const texts: unknown[] = [withTitle && sectionOf(e) !== 'EXTERNA' ? e.title : ''];
  for (const i of parseDetail(e.detail_lines)) texts.push('sub' in i ? i.sub : i.curso || i.act);
  const out = new Set(arr(e.courses).filter((id) => courses.some((c) => c.id === id)));
  for (const t of texts) for (const id of coursesFromText(t, courses)) out.add(id);
  return out;
}

/* ---------- Cosas por resolver ---------- */

export interface ClashInput {
  events: Rec[];
  matrix: Rec[];
  blocks: Rec[];
  bookings: Rec[];
  suspensions: Rec[];
  weeks: Rec[];
  evaluations: Rec[];
  spaces: Rec[];
  courses: Rec[];
}

const RE_EVAL = /\b(evaluacion(es)?|pruebas?|control(es)?|ensayos?|simce|paes|examen(es)?|disertacion(es)?|interrogacion(es)?)\b/;
/** Actividad del calendario que es una evaluación (no la evaluación docente ni el calendario de evaluaciones). */
export const isEvaluationEvent = (e: Rec) => RE_EVAL.test(norm(e.title)) && !/evaluacion docente|calendario (de )?ev/.test(norm(e.title));

/** Curso sin clases a esa hora (salida pedagógica, jornada suspendida…). */
function courseOff(input: ClashInput, course: string, date: string, a: number, b: number): boolean {
  return activeOn(input.suspensions, date).some((x) => {
    if (!arr(x.courses).includes(course)) return false;
    const j = norm(x.jornada).trim();
    if (j === 'manana') return a < 14 * 60;
    if (j === 'tarde') return b > 14 * 60;
    const r = /\d/.test(j) ? timeRange(j) : null;
    return r ? overlaps(a, b, r[0], r[1]) : true;
  });
}

/** Choques de lugar de la actividad `e` (sin contar la propia). */
export function placeClashes(e: Rec, input: ClashInput): string[] {
  const date = s(e.date);
  if (!date) return [];
  const uses = spaceUses(e, input.spaces);
  if (!uses.length) return [];
  const out: string[] = [];
  const add = (t: string) => !out.includes(t) && out.push(t);
  const spaceName = (id: string) => s(input.spaces.find((x) => x.id === id)?.name) || id;
  const courseName = (id: string) => s(input.courses.find((c) => c.id === id)?.name) || id;
  const others = input.events.filter((o) => o.id !== e.id && o.date === date && !o.deleted_at).map((o) => [o, spaceUses(o, input.spaces)] as const);
  const fixed = routineOn({ matrix: input.matrix, events: input.events, weeks: input.weeks }, date, ['REUNION_FIJA', 'TALLER_ACLE', 'REFORZAMIENTO', 'USO_ESPACIO']);
  const classesToday = hasClasses(input, date);
  const roomOf = (b: Rec) => s(b.space_id) || s(input.courses.find((c) => c.id === b.course_id)?.sala_id);
  for (const u of uses) {
    const nom = spaceName(u.id);
    for (const [o, vs] of others) for (const v of vs) if (v.id === u.id && overlaps(u.a, u.b, v.a, v.b)) add(`${nom}: ${s(o.title)} (${s(o.time) || `${hhmm(v.a)}–${hhmm(v.b)}`})`);
    for (const m of fixed) if (m.id !== s(e.fixed_override_id) && s(m.space_id) === u.id && overlaps(u.a, u.b, toMin(m.start), toMin(m.end))) add(`${nom}: ${s(m.title)} (actividad fija ${s(m.start)}–${s(m.end)})`);
    if (classesToday)
      for (const b of input.blocks) {
        if (b.deleted_at || roomOf(b) !== u.id || !sameWeekday(b.day, date) || norm(b.type || 'clase') !== 'clase') continue;
        const [a, z] = [toMin(b.start), toMin(b.end)];
        if (!overlaps(u.a, u.b, a, z) || courseOff(input, s(b.course_id), date, a, z)) continue;
        add(`${nom}: clase ${[courseName(s(b.course_id)), s(b.subject)].filter(Boolean).join(' ')} (${s(b.start)}–${s(b.end)})`);
      }
    for (const r of input.bookings)
      if (!r.deleted_at && r.date === date && s(r.space_id) === u.id && overlaps(u.a, u.b, toMin(r.start), toMin(r.end)))
        add(`${nom}: reservado ${[r.course_id ? courseName(s(r.course_id)) : '', s(r.activity)].filter(Boolean).join(' ') || 'por otra persona'} (${s(r.start)}–${s(r.end)})`);
  }
  return out;
}

/** Cursos de la actividad que ese día tienen una evaluación (calendario de evaluaciones o una prueba en el calendario). */
export function evaluationClashes(e: Rec, input: ClashInput): string[] {
  const date = s(e.date);
  if (!date) return [];
  const mine = eventCourses(e, input.courses);
  if (!mine.size) return [];
  const courseName = (id: string) => s(input.courses.find((c) => c.id === id)?.name) || id;
  const say = (ids: string[], what: string) => `${ids.length > 3 ? `${ids.length} cursos` : ids.map(courseName).join(', ')} tiene${ids.length > 1 ? 'n' : ''} ${what}`;
  const out: string[] = [];
  const byCourse = new Map<string, string[]>();
  for (const v of input.evaluations)
    if (!v.deleted_at && v.date === date && mine.has(s(v.course_id))) {
      const what = [s(v.titulo) || s(v.title) || 'una evaluación', s(v.asignatura) ? `(${s(v.asignatura)})` : ''].filter(Boolean).join(' ');
      byCourse.set(what, [...(byCourse.get(what) ?? []), s(v.course_id)]);
    }
  for (const [what, ids] of byCourse) out.push(say(ids, what));
  for (const o of input.events) {
    if (o.id === e.id || o.deleted_at || o.date !== date || !isEvaluationEvent(o)) continue;
    const ids = [...eventCourses(o, input.courses, true)].filter((x) => mine.has(x));
    if (ids.length) out.push(say(ids, `${s(o.title)}${s(o.time) ? ` (${s(o.time)})` : ''}`));
  }
  return out;
}

/** Lista corta para el aviso: hasta 5 y «…y N más». */
export function shortList(items: string[], max = 5): string[] {
  return items.length > max ? [...items.slice(0, max), `…y ${items.length - max} más`] : items;
}

/* ---------- Hitos del mensual repetidos en la semana ---------- */

const titleKey = (t: unknown) =>
  norm(t)
    .replace(/\b(iv|iii|ii)(?=\s*[°º]|\s*medio)/g, (m) => ROMAN[m] ?? m)
    .replace(/[^a-z0-9]/g, '');

/** Mismo nombre: igual, o uno contenido en el otro si no es un fragmento demasiado corto. */
export function sameTitle(a: unknown, b: unknown): boolean {
  const x = titleKey(a);
  const y = titleKey(b);
  const short = Math.min(x.length, y.length);
  const long = Math.max(x.length, y.length);
  if (short < 4) return false;
  if (x === y) return true;
  return short >= 6 && (x.includes(y) || y.includes(x)) && (short >= 10 || short / long >= 0.4);
}

/** Pares [hito del mensual, actividad solo de la semana] del mismo día y con el mismo nombre. */
export function repeatedPairs(events: Rec[]): [Rec, Rec][] {
  const byDay = new Map<string, Rec[]>();
  for (const e of events) if (s(e.date) && !e.deleted_at) byDay.set(s(e.date), [...(byDay.get(s(e.date)) ?? []), e]);
  const out: [Rec, Rec][] = [];
  for (const list of byDay.values()) {
    const used = new Set<string>();
    const week = list.filter((e) => !isMonthly(e));
    for (const a of list.filter(isMonthly)) {
      const b = week.find((x) => !used.has(x.id) && sameTitle(a.title, x.title));
      if (b) {
        used.add(b.id);
        out.push([a, b]);
      }
    }
  }
  return out.sort((x, y) => s(x[0].date).localeCompare(s(y[0].date)) || s(x[0].title).localeCompare(s(y[0].title), 'es'));
}

/** Une un par: queda el hito (con su nombre) y recibe la hora, el detalle, el lugar y los cursos de la actividad semanal. */
export function mergePair(a: Rec, b: Rec): Rec {
  const lines = [...new Set([...arr(a.detail_lines), ...arr(b.detail_lines)].map((l) => l.trim()).filter(Boolean))];
  return {
    ...a,
    monthly: true,
    time: s(a.time).trim() || s(b.time).trim(),
    detail_lines: lines,
    space_id: s(a.space_id) || s(b.space_id),
    courses: arr(a.courses).length ? a.courses : arr(b.courses),
    section: sectionOf(a) === 'INFO' || sectionOf(b) === 'INFO' ? 'INFO' : sectionOf(b),
    web: a.web === true || b.web === true,
    public_detail: s(a.public_detail) || s(b.public_detail),
    origin: 'Calendario anual + semanal',
  };
}
