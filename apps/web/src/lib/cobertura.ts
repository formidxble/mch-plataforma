/**
 * Coberturas del día (Actividades → Hoy), como en la plataforma publicada: bloques M1–T7, tramos de clases que
 * deja cada ausencia y propuestas de reemplazo agrupadas por prioridad (colores). Funciones puras, sin E/S.
 *
 * Prioridad de las propuestas:
 *  1. PIE_CURSO (verde): profesional PIE que acompaña a ese curso a esa hora.
 *  2. PIE_AR (amarillo): PIE del curso que a esa hora está en aula de recursos.
 *  3. CONV (celeste): equipo de convivencia que toma cursos de ese ciclo (`cubre_ciclos`).
 *  4. DOC (rojo): docente cuyo curso no tiene clases a esa hora, o PIE del curso en horas no lectivas o con otro curso.
 *  5. OTRO (gris): otra PIE en aula de recursos (solo en «Otros»).
 * Quien solo tiene horas no lectivas no se propone: se asigna con «Otro nombre…».
 */
import { addDays, isoWeekday, sameWeekday } from './dates';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const list = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.map(s).filter(Boolean)
    : s(v)
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);

/** Bloques de la jornada (mañana M1–M8, tarde T1–T7). */
export const BLOQUES = [
  ['M1', '08:00', '08:45'],
  ['M2', '08:45', '09:30'],
  ['M3', '09:45', '10:30'],
  ['M4', '10:30', '11:15'],
  ['M5', '11:30', '12:15'],
  ['M6', '12:15', '13:00'],
  ['M7', '13:00', '13:45'],
  ['M8', '13:45', '14:30'],
  ['T1', '14:00', '14:45'],
  ['T2', '14:45', '15:30'],
  ['T3', '15:45', '16:30'],
  ['T4', '16:30', '17:15'],
  ['T5', '17:30', '18:15'],
  ['T6', '18:15', '19:00'],
  ['T7', '19:00', '19:45'],
].map(([code, start, end]) => ({ code: code!, start: start!, end: end!, a: toMin(start), b: toMin(end) }));

/** Minutos desde medianoche de «HH:MM» (o NaN). */
export function toMin(v: unknown): number {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(s(v).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

/** Código M1…T7 del bloque que más se traslapa con el horario. */
export function blockCode(start: unknown, end: unknown): string {
  const a = toMin(start);
  const b = toMin(end);
  let best = '';
  let most = 0;
  for (const k of BLOQUES) {
    const o = Math.min(b, k.b) - Math.max(a, k.a);
    if (o > most) {
      most = o;
      best = k.code;
    }
  }
  return best;
}

const RE_HOURS = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/;
const norm = (v: unknown) =>
  s(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** ¿El horario cae en el tramo de la ausencia? (`completa`, `mañana`, `tarde` desde las 14:00, o «HH:MM-HH:MM»). */
export function inJornada(jornada: unknown, start: unknown, end?: unknown): boolean {
  const j = norm(jornada);
  if (!j || j === 'completa' || j === 'ambas') return true;
  const m = RE_HOURS.exec(j);
  if (m) return toMin(start) < toMin(m[2]) && toMin(end ?? start) > toMin(m[1]);
  const morning = toMin(start) < 14 * 60;
  return j === 'manana' ? morning : j === 'tarde' ? !morning : true;
}

/** «solo mañana», «solo tarde (desde 14:00)» o «de 11:00 a 14:00»; vacío si es el día completo. */
export function jornadaText(jornada: unknown): string {
  const j = norm(jornada);
  const m = RE_HOURS.exec(j);
  if (m) return `de ${m[1]} a ${m[2]}`;
  return j === 'manana' ? 'solo mañana' : j === 'tarde' ? 'solo tarde (desde 14:00)' : '';
}

export const ABSENCE_KIND_LABEL: Record<string, string> = {
  administrativo: 'Día administrativo',
  admin_medio: '½ día administrativo',
  licencia: 'Licencia médica',
  salida_campeonato: 'Salida pedagógica / Campeonato / Ensayo',
  capacitacion: 'Capacitación',
  permiso: 'Otro permiso',
  otro: 'Otro permiso',
};
export const absenceKind = (k: unknown) => ABSENCE_KIND_LABEL[s(k)] ?? s(k);

export function absenceOn(a: Rec, date: string): boolean {
  const from = s(a.date_from);
  const to = s(a.date_to) || from;
  return !!from && from <= date && date <= to;
}

/** Electivo de 3° y 4° medio a partir de la asignatura «… Electivo 1 · Física» → «E1·Física». */
export function electiveOf(subject: unknown): string {
  const m = /electivo\s*(\d)\s*·\s*(.+?)\s*$/i.exec(s(subject));
  return m ? `E${m[1]}·${m[2]!.trim()}` : '';
}
/** Lo que se cubre: el curso o, en un electivo, el electivo. */
export const unitOf = (b: Rec) => s(b.course_id) || electiveOf(b.subject);
const isElectiveUnit = (u: string) => /^E\d·/.test(u);

// ---------- reemplazos guardados en la ausencia ----------

export type Special = 'inspectoria' | 'no_requiere';
export interface Cover {
  user_id?: string;
  /** Persona externa a la nómina (reemplazo contratado sin cuenta, practicante…). */
  name?: string;
  special?: Special;
}
export interface BlockCoverage extends Cover {
  date: string;
  block_id: string;
  start?: string;
  end?: string;
  note?: string;
  material?: unknown;
}
export interface CourseRule extends Cover {
  /** Curso (o «asignatura» si el bloque no tiene curso) que se cubre en todo el período. */
  course_key: string;
}

export const INSPECTORIA_LABEL = 'Inspectoría + Guía pedagógica';
export const NO_REQUIERE_LABEL = 'No requiere';

export const coveragesOf = (a: Rec): BlockCoverage[] => (Array.isArray(a.block_coverages) ? (a.block_coverages as BlockCoverage[]) : []);
export const courseRulesOf = (a: Rec): CourseRule[] => (Array.isArray(a.course_rules) ? (a.course_rules as CourseRule[]) : []);
export const isCovered = (c: Cover | null | undefined): boolean => !!c && (!!c.user_id || !!c.name || !!c.special);
/** Modo de la ausencia: por bloque (por defecto), reemplazo contratado todo el período o sin reemplazo. */
export function modeOf(a: Rec): 'blocks' | 'full_period' | 'sin_reemplazo' {
  const m = s(a.replacement_mode);
  return m === 'full_period' || m === 'sin_reemplazo' ? m : 'blocks';
}

const courseKey = (b: Rec) => s(b.course_id) || s(b.subject) || '—';

/** Quién cubre un bloque en una fecha: la asignación del día manda sobre la regla del curso y la del período. */
export function coverOf(a: Rec, date: string, b: Rec): Cover | null {
  const own = coveragesOf(a).find((c) => c.date === date && c.block_id === b.id);
  if (own) return isCovered(own) ? own : null;
  const rule = courseRulesOf(a).find((r) => r.course_key === courseKey(b));
  if (rule && isCovered(rule)) return rule;
  if (modeOf(a) === 'full_period' && (s(a.replacement_user_id) || s(a.replacement_name))) return { user_id: s(a.replacement_user_id), name: s(a.replacement_name) };
  return null;
}

export function coverLabel(c: Cover | null, nameOf: (id: string) => string): string {
  if (!c) return '';
  if (c.special === 'inspectoria') return INSPECTORIA_LABEL;
  if (c.special === 'no_requiere') return NO_REQUIERE_LABEL;
  return c.user_id ? nameOf(c.user_id) || c.name || '' : c.name || '';
}
const sameCover = (x: Cover | null, y: Cover | null) => (x?.user_id ?? '') === (y?.user_id ?? '') && (x?.name ?? '') === (y?.name ?? '') && (x?.special ?? '') === (y?.special ?? '');

// ---------- contexto ----------

export interface CoverageData {
  users: Rec[];
  blocks: Rec[];
  courses: Rec[];
  absences: Rec[];
  suspensions: Rec[];
  matrix: Rec[];
  bookings: Rec[];
}

/** Suspensión de clases que alcanza al curso en ese horario (salida, cierre de año…). */
export function suspensionFor(data: Pick<CoverageData, 'suspensions'>, courseId: unknown, date: string, start: unknown, end: unknown): Rec | undefined {
  const c = s(courseId);
  if (!c) return undefined;
  return data.suspensions.find((x) => absenceOn(x, date) && list(x.courses).includes(c) && inJornada(x.jornada, start, end));
}

const dayBlocks = (blocks: Rec[], date: string) => blocks.filter((b) => sameWeekday(b.day, date));
const byStart = (x: Rec, y: Rec) => toMin(x.start) - toMin(y.start);

export interface Affected {
  block: Rec;
  code: string;
  cover: Cover | null;
}

/** Bloques de clase que deja una ausencia ese día (sin contar cursos que no tienen clases). */
export function affectedBlocks(data: CoverageData, a: Rec, date: string, jornada: unknown = a.jornada): Affected[] {
  const uid = s(a.user_id);
  if (!uid || isoWeekday(date) > 5) return [];
  return dayBlocks(data.blocks, date)
    .filter((b) => s(b.user_id) === uid && s(b.type) === 'clase' && inJornada(jornada, b.start, b.end) && !suspensionFor(data, b.course_id, date, b.start, b.end))
    .sort(byStart)
    .map((b) => ({ block: b, code: blockCode(b.start, b.end), cover: coverOf(a, date, b) }));
}

export interface Tramo {
  block: Rec;
  blocks: Rec[];
  start: string;
  end: string;
  /** «M1» o «M1–M2». */
  code: string;
  cover: Cover | null;
  /** Algunos bloques del tramo están cubiertos y otros no (o por personas distintas). */
  partial: boolean;
  note: string;
}

/** Bloques afectados agrupados en tramos: horas seguidas con el mismo curso y asignatura. */
export function tramosOf(data: CoverageData, a: Rec, date: string): Tramo[] {
  const out: (Tramo & { covers: (Cover | null)[]; last: string })[] = [];
  for (const x of affectedBlocks(data, a, date)) {
    const t = out[out.length - 1];
    if (t && t.end === s(x.block.start) && s(t.block.course_id) === s(x.block.course_id) && s(t.block.subject) === s(x.block.subject)) {
      t.end = s(x.block.end);
      t.blocks.push(x.block);
      t.covers.push(x.cover);
      t.last = x.code;
      continue;
    }
    out.push({ block: x.block, blocks: [x.block], start: s(x.block.start), end: s(x.block.end), code: x.code, cover: null, partial: false, note: '', covers: [x.cover], last: '' });
  }
  return out.map(({ covers, last, ...t }) => {
    const first = covers[0] ?? null;
    const same = covers.every((c) => sameCover(c, first));
    const note = coveragesOf(a).find((c) => c.date === date && c.block_id === t.block.id)?.note ?? '';
    return { ...t, code: last && last !== t.code ? `${t.code}–${last}` : t.code, cover: same ? first : null, partial: !same, note };
  });
}

/** Reemplazos hechos por persona en el mes de la fecha (equidad: se propone primero a quien menos lleva). */
export function monthlyCounts(absences: Rec[], date: string): Map<string, number> {
  const month = date.slice(0, 7);
  const n = new Map<string, number>();
  for (const a of absences) for (const c of coveragesOf(a)) if (c.date?.slice(0, 7) === month && c.user_id && !c.special) n.set(c.user_id, (n.get(c.user_id) ?? 0) + 1);
  return n;
}

export const isPie = (u: Rec | undefined) => !!u && (u.role === 'pie' || /pie/i.test(s(u.estamento)) || /pie/i.test(s(u.departamento)) || /\bpie\b/i.test(s(u.cargo)));
export const isProfPie = (u: Rec | undefined) => !!u && /educadora diferencial|profesor.*diferencial|docente.*pie/i.test(s(u.cargo));

const CICLO_KEYS: [RegExp, string][] = [
  [/parvul|pre\s*k|kinder|nt[12]/, 'parvularia'],
  [/primer|^1/, 'primer'],
  [/segundo|^2/, 'segundo'],
  [/media/, 'media'],
];
export function cicloKey(v: unknown): string {
  const k = norm(v);
  return CICLO_KEYS.find(([re]) => re.test(k))?.[1] ?? '';
}

/** Equipo PIE de un curso: profesor/a PIE, el resto anotado en el curso y quienes tienen co-docencia o aula de recursos con él. */
export function pieTeam(data: CoverageData, course: Rec | undefined): string[] {
  if (!course) return [];
  const users = new Map(data.users.map((u) => [u.id, u]));
  const ids = new Set<string>([s(course.profesor_pie_id), ...list(course.equipo_pie_ids)].filter(Boolean));
  for (const b of data.blocks) {
    if (s(b.course_id) === course.id && !electiveOf(b.subject) && (b.type === 'codocencia' || b.type === 'recurso') && isPie(users.get(s(b.user_id)))) ids.add(s(b.user_id));
  }
  return [...ids];
}

export type Group = 'PIE_CURSO' | 'PIE_AR' | 'CONV' | 'DOC' | 'OTRO';
export const GROUPS: Record<Group, { label: string; hint: string; cls: string }> = {
  PIE_CURSO: { label: 'PIE en el curso', hint: 'Acompaña a este curso en ese horario', cls: 'g-verde' },
  PIE_AR: { label: 'PIE en aula de recursos', hint: 'PIE de este curso; a esa hora está en aula de recursos', cls: 'g-amarillo' },
  CONV: { label: 'Equipo de convivencia', hint: 'Disponible para tomar cursos de este ciclo', cls: 'g-celeste' },
  DOC: { label: 'Curso sin clases o PIE del curso', hint: 'Docente cuyo curso no tiene clases a esa hora, o PIE de este curso en horas no lectivas o con otro curso', cls: 'g-rojo' },
  OTRO: { label: 'Otras PIE en aula de recursos', hint: 'Equipo PIE en aula de recursos con otro curso', cls: 'g-gris' },
};
const ORDER: Record<Group, number> = { PIE_CURSO: 0, PIE_AR: 1, CONV: 2, DOC: 3, OTRO: 4 };
/** Horas en que una persona puede tomar otro curso. */
const FREE_TYPES = new Set(['no_lectivo', 'recurso']);

export interface Candidate {
  id: string;
  group: Group;
  /** Le hace clases a este curso (punto verde). */
  teaches: boolean;
  /** Es la profesora o el profesor PIE titular del curso. */
  profPie: boolean;
  /** Su curso no tiene clases a esa hora. */
  freed: boolean;
  /** PIE del curso que está en horas no lectivas o con otro curso. */
  pieOfCourse: boolean;
  /** «con 3° MEDIO A» o «no lectivo». */
  where: string;
  /** Titular a quien reemplaza (toma su horario). */
  replaces: string;
  count: number;
}

/** Personas ocupadas en el tramo: reemplazos ya asignados, actividades fijas con participantes y reservas de espacios. */
export function busyIds(data: CoverageData, date: string, a0: number, b0: number, exceptAbsence = ''): Set<string> {
  const out = new Set<string>();
  const hit = (st: unknown, en: unknown) => toMin(st) < b0 && toMin(en) > a0;
  for (const a of data.absences) {
    if (a.id === exceptAbsence || !absenceOn(a, date)) continue;
    for (const x of affectedBlocks(data, a, date)) if (x.cover?.user_id && hit(x.block.start, x.block.end)) out.add(x.cover.user_id);
  }
  for (const m of data.matrix) {
    if (!sameWeekday(m.day, date) || !hit(m.start, m.end)) continue;
    if ((s(m.valid_from) && date < s(m.valid_from)) || (s(m.valid_to) && date > s(m.valid_to)) || list(m.excluded_dates).includes(date)) continue;
    for (const id of list(m.participant_ids)) out.add(id);
  }
  for (const r of data.bookings) if (s(r.date) === date && s(r.user_id) && hit(r.start, r.end)) out.add(s(r.user_id));
  return out;
}

/** ¿Quién puede cubrir el tramo de esa unidad (curso o electivo)? Presentes, libres en todo el tramo y por prioridad. */
export function candidates(data: CoverageData, date: string, start: string, end: string, unit: string, exceptAbsence = ''): Candidate[] {
  const A = toMin(start);
  const B = toMin(end);
  const dur = B - A;
  const users = new Map(data.users.map((u) => [u.id, u]));
  const today = data.absences.filter((a) => absenceOn(a, date));
  const away = new Set(today.filter((a) => inJornada(a.jornada, start, end)).map((a) => s(a.user_id)));
  const counts = monthlyCounts(data.absences, date);
  const busy = busyIds(data, date, A, B, exceptAbsence);

  // Reemplazo contratado: quien reemplaza toma el horario del titular mientras dure la ausencia.
  const sub = new Map<string, string>();
  const titularOf = new Map<string, string>();
  for (const a of today) {
    const r = s(a.replacement_user_id);
    if (modeOf(a) === 'full_period' && r && r !== s(a.user_id)) {
      sub.set(s(a.user_id), r);
      titularOf.set(r, s(a.user_id));
    }
  }
  const who = (id: string) => sub.get(id) ?? id;

  const elective = isElectiveUnit(unit);
  const inUnit = (b: Rec) => (elective ? electiveOf(b.subject) === unit : s(b.course_id) === unit && !electiveOf(b.subject));
  const course = unit && !elective ? data.courses.find((c) => c.id === unit) : undefined;
  const profPieId = s(course?.profesor_pie_id);
  const team = new Set(pieTeam(data, course).map(who));
  const teaches = new Set<string>();
  const freed = new Set<string>();
  const during = new Map<string, Rec[]>();

  for (const b0 of data.blocks) {
    const owner = who(s(b0.user_id));
    if (unit && inUnit(b0) && (b0.type === 'codocencia' || b0.type === 'recurso')) team.add(owner);
    if (unit && b0.type === 'clase' && (elective ? electiveOf(b0.subject) === unit : s(b0.course_id) === unit)) teaches.add(owner);
    if (!sameWeekday(b0.day, date) || toMin(b0.start) >= B || toMin(b0.end) <= A) continue;
    const mine = during.get(owner) ?? [];
    if (b0.type === 'clase' && suspensionFor(data, b0.course_id, date, b0.start, b0.end)) {
      freed.add(owner);
      during.set(owner, mine);
      continue;
    }
    mine.push(b0);
    during.set(owner, mine);
  }

  const out: Candidate[] = [];
  for (const [id, bs] of during) {
    if (!id || away.has(id) || busy.has(id)) continue;
    const titular = users.get(titularOf.get(id) ?? '');
    const u = users.get(id);
    if (!u && !titular) continue;
    const pie = isPie(u) || isPie(titular);
    const ofTeam = !!unit && team.has(id);
    const here = (b: Rec) => (b.type === 'codocencia' || b.type === 'recurso') && !!unit && inUnit(b);
    const overlap = (b: Rec) => Math.min(toMin(b.end), B) - Math.max(toMin(b.start), A);
    const other = bs.filter((b) => !FREE_TYPES.has(s(b.type)) && !here(b));
    let group: Group | '' = '';
    let where = '';
    if (pie && !other.length && bs.some((b) => b.type === 'codocencia' && here(b) && overlap(b) >= Math.min(20, dur))) group = 'PIE_CURSO';
    else if (pie && ofTeam && !other.length && bs.some((b) => b.type === 'recurso')) group = 'PIE_AR';
    else if (pie && ofTeam && other.every((b) => b.type === 'codocencia')) {
      group = 'DOC';
      where = other.length ? `con ${[...new Set(other.map(unitOf))].map((c) => s(data.courses.find((x) => x.id === c)?.name) || c).join(', ')}` : 'no lectivo';
    } else if (!pie && freed.has(id) && !other.length) group = 'DOC';
    else if (pie && !other.length && bs.some((b) => b.type === 'recurso')) group = 'OTRO';
    if (!group) continue;
    out.push({
      id,
      group,
      teaches: teaches.has(id),
      profPie: !!profPieId && id === profPieId,
      freed: freed.has(id) && !pie,
      pieOfCourse: group === 'DOC' && pie,
      where,
      replaces: titular ? titular.id : '',
      count: counts.get(id) ?? 0,
    });
  }

  // Convivencia u orientación: toma cursos de los ciclos indicados en `cubre_ciclos`.
  const ciclo = elective ? 'media' : cicloKey(course?.ciclo);
  if (ciclo) {
    for (const u of data.users) {
      if (u.status === 'inactive' || during.has(u.id) || away.has(u.id) || busy.has(u.id)) continue;
      if (list(u.cubre_ciclos).map(cicloKey).includes(ciclo)) out.push({ id: u.id, group: 'CONV', teaches: false, profPie: false, freed: false, pieOfCourse: false, where: '', replaces: '', count: counts.get(u.id) ?? 0 });
    }
  }
  const surname = (id: string) => `${s(users.get(id)?.apellidos)} ${s(users.get(id)?.nombres)}`;
  return out.sort((x, y) => ORDER[x.group] - ORDER[y.group] || Number(y.profPie) - Number(x.profPie) || x.count - y.count || surname(x.id).localeCompare(surname(y.id), 'es'));
}

/** Propuestas visibles en la tarjeta: todas las prioritarias y hasta 3 docentes (primero PIE titular y quien conoce al curso). */
export function visibleCandidates(all: Candidate[]): { shown: Candidate[]; rest: number } {
  const main = all.filter((c) => c.group !== 'DOC' && c.group !== 'OTRO');
  const docs = all.filter((c) => c.group === 'DOC').sort((x, y) => Number(y.profPie) - Number(x.profPie) || Number(y.teaches) - Number(x.teaches));
  const shown = [...main, ...docs.slice(0, 3)];
  return { shown, rest: all.length - shown.length };
}

export interface DaySummary {
  /** Ausencias que dejan clases que cubrir ese día. */
  needing: Rec[];
  /** Ausentes ese día que no tienen clases que cubrir. */
  withoutClasses: Rec[];
  /** Ausencias resueltas para todo el período (reemplazo contratado o sin reemplazo). */
  noAction: Rec[];
  affected: number;
  covered: number;
}

export function daySummary(data: CoverageData, date: string): DaySummary {
  const today = data.absences.filter((a) => absenceOn(a, date));
  const noAction = today.filter((a) => modeOf(a) !== 'blocks');
  const managed = today.filter((a) => modeOf(a) === 'blocks');
  const withoutClasses = managed.filter((a) => affectedBlocks(data, a, date, 'completa').length === 0);
  const needing = managed.filter((a) => !withoutClasses.includes(a));
  let affected = 0;
  let covered = 0;
  for (const a of needing) {
    for (const x of affectedBlocks(data, a, date)) {
      affected++;
      if (x.cover) covered++;
    }
  }
  return { needing, withoutClasses, noAction, affected, covered };
}

/** Por qué una ausencia no deja cursos sin docente ese día. */
export function noClassesReason(data: CoverageData, a: Rec, date: string): string {
  if (isoWeekday(date) > 5) return 'Fin de semana.';
  const all = affectedBlocks(data, a, date, 'completa').length;
  const days = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes'];
  if (!all) return `No tiene clases lectivas el ${days[isoWeekday(date) - 1]}.`;
  return `No tiene clases en el tramo registrado: ${jornadaText(a.jornada)}. Ese día tiene ${all} bloque${all > 1 ? 's' : ''} de clases fuera de ese tramo. Si también falta a ${all > 1 ? 'esas horas' : 'esa hora'}, edite la ausencia y elija «Día completo» o «Por horas».`;
}

/**
 * Asigna (o quita, con `cover = null`) quién cubre los bloques de un tramo ese día. Devuelve la nueva lista de
 * `block_coverages`, sin tocar las asignaciones de otros días ni las notas.
 */
export function assignCover(a: Rec, date: string, blocks: Rec[], cover: Cover | null): BlockCoverage[] {
  const ids = new Set(blocks.map((b) => b.id));
  const kept = coveragesOf(a).filter((c) => !(c.date === date && ids.has(c.block_id)));
  const prev = new Map(coveragesOf(a).filter((c) => c.date === date && ids.has(c.block_id)).map((c) => [c.block_id, c]));
  const added = blocks.map((b) => {
    const p = prev.get(b.id);
    const base: BlockCoverage = { date, block_id: b.id, start: s(b.start), end: s(b.end) };
    if (p?.note) base.note = p.note;
    if (p?.material) base.material = p.material;
    if (cover?.user_id) base.user_id = cover.user_id;
    if (cover?.name) base.name = cover.name;
    if (cover?.special) base.special = cover.special;
    return base;
  });
  return [...kept, ...added].filter((c) => isCovered(c) || c.note || c.material);
}

/** Guarda la nota de un tramo (se ancla al primer bloque del tramo). */
export function setNote(a: Rec, date: string, block: Rec, note: string): BlockCoverage[] {
  const all = coveragesOf(a);
  const i = all.findIndex((c) => c.date === date && c.block_id === block.id);
  const next = [...all];
  if (i >= 0) next[i] = { ...next[i]!, note: note.trim() };
  else next.push({ date, block_id: block.id, start: s(block.start), end: s(block.end), note: note.trim() });
  return next.filter((c) => isCovered(c) || c.note || c.material);
}

/** Lunes a viernes de la semana de la fecha. */
export function weekDays(date: string): string[] {
  const monday = addDays(date, 1 - isoWeekday(date));
  return [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
}
