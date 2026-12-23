/**
 * Planificación de dotación docente («Docentes y carga»), sin interfaz para poder probarla:
 * tabla 65/35, carga de cada docente por tipo de hora (SR, SEP, PIE), disponibilidad, jefaturas y orden.
 *
 * Reglas (planilla DOTACIÓN del colegio):
 * - Horas pedagógicas de aula = suma de las asignaciones del docente (SR + SEP + PIE).
 * - Req. SR = menor contrato cuyo máximo de aula (tabla 65/35) alcanza esas horas; si ninguno alcanza,
 *   se estima con «crono» = (aula × 45 ÷ 0,65) ÷ 60 y se marca como excedido.
 * - SR y PIE: disponibles = máximo de aula de su contrato (tabla 65/35) − horas asignadas de ese tipo.
 * - SEP: todas las horas de contrato SEP figuran como disponibles (no pasan por la tabla).
 * - Profesor/a jefe de un curso = quien tiene Orientación en ese curso.
 */
import type { Rec } from './sync';

export type HourType = 'SR' | 'SEP' | 'PIE';
export const HOUR_TYPES: HourType[] = ['SR', 'SEP', 'PIE'];
export const HOUR_KEYS = ['sr_tit', 'sr_cta', 'sep_tit', 'sep_cta', 'pie_tit', 'pie_cta'] as const;
export type HourKey = (typeof HOUR_KEYS)[number];

/** Tabla 65/35 por defecto (horas de contrato → máximo de horas pedagógicas de aula). Se puede ajustar por año. */
export const DEFAULT_6535: Record<string, number> = {
  1: 1, 2: 2, 3: 3, 4: 3, 5: 4, 6: 5, 7: 6, 8: 7, 9: 8, 10: 9, 11: 10, 12: 10, 13: 11, 14: 12, 15: 13, 16: 14, 17: 15, 18: 16, 19: 16, 20: 17, 21: 18, 22: 19,
  23: 20, 24: 21, 25: 22, 26: 23, 27: 23, 28: 24, 29: 25, 30: 26, 31: 27, 32: 28, 33: 29, 34: 30, 35: 30, 36: 31, 37: 32, 38: 33, 39: 34, 40: 35, 41: 35, 42: 36, 43: 37, 44: 38,
};

/** Asignaturas de la planificación de dotación (código corto → nombre). */
export const STAFF_SUBJECTS: { id: string; nombre: string; corto: string }[] = [
  { id: 'ori', nombre: 'Orientación', corto: 'Orientación' },
  { id: 'len', nombre: 'Lenguaje y Comunicación', corto: 'Lenguaje' },
  { id: 'ing', nombre: 'Inglés', corto: 'Inglés' },
  { id: 'mat', nombre: 'Matemática', corto: 'Matemática' },
  { id: 'geo', nombre: 'Geometría', corto: 'Geometría' },
  { id: 'cie', nombre: 'Ciencias Naturales', corto: 'Cs. Naturales' },
  { id: 'his', nombre: 'Historia, Geografía y Cs. Sociales', corto: 'Historia' },
  { id: 'tec', nombre: 'Tecnología', corto: 'Tecnología' },
  { id: 'rel', nombre: 'Religión', corto: 'Religión' },
  { id: 'art', nombre: 'Artes Visuales', corto: 'A. Visuales' },
  { id: 'mus', nombre: 'Música', corto: 'Música' },
  { id: 'efi', nombre: 'Educación Física y Salud', corto: 'Ed. Física' },
  { id: 'ta1', nombre: 'Taller 1', corto: 'Taller 1' },
  { id: 'ta2', nombre: 'Taller 2', corto: 'Taller 2' },
  { id: 'ta3', nombre: 'Taller 3', corto: 'Taller 3' },
  { id: 'fil', nombre: 'Filosofía', corto: 'Filosofía' },
  { id: 'bio', nombre: 'Biología', corto: 'Biología' },
  { id: 'fis', nombre: 'Física', corto: 'Física' },
  { id: 'qui', nombre: 'Química', corto: 'Química' },
  { id: 'eci', nombre: 'Educación Ciudadana', corto: 'E. Ciudadana' },
  { id: 'cci', nombre: 'Ciencias para la Ciudadanía', corto: 'Cs. Ciudadanía' },
  { id: 'ele', nombre: 'Electivo', corto: 'Electivo' },
  { id: 'dif', nombre: 'Formación diferenciada', corto: 'Dif.' },
  { id: 'nt', nombre: 'Educadora de párvulos (jornada completa)', corto: 'Educadora' },
  { id: 'pie', nombre: 'Apoyo PIE en aula (co-docencia)', corto: 'Apoyo PIE' },
];
const SUBJECT = new Map(STAFF_SUBJECTS.map((s) => [s.id, s]));
export const subjectShort = (id: string) => SUBJECT.get(id)?.corto ?? id;
export const subjectName = (id: string) => SUBJECT.get(id)?.nombre ?? id;

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Números como en la planilla: enteros sin decimales, el resto con coma (`2,5`). */
export function fmtN(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toLocaleString('es-CL', { maximumFractionDigits: 2 });
}

export function table6535(cfg: Rec | undefined | null): Record<string, number> {
  const t = cfg?.tabla6535;
  return t && typeof t === 'object' && Object.keys(t as object).length ? (t as Record<string, number>) : DEFAULT_6535;
}

/** Máximo de horas de aula para un contrato (sobre el tope de la tabla, el valor del tope). */
export function maxAula(contrato: number, t: Record<string, number> = DEFAULT_6535): number {
  const c = Math.round(contrato);
  if (c <= 0) return 0;
  const keys = Object.keys(t).map(Number);
  const top = Math.max(...keys);
  if (c >= top) return t[top]!;
  return t[c] ?? Math.round((c * 0.65 * 60) / 45);
}

/** Menor contrato que permite esas horas de aula, o `null` si ninguno de la tabla alcanza. */
export function contratoDeAula(aula: number, t: Record<string, number> = DEFAULT_6535): number | null {
  const a = Math.round(aula);
  if (a <= 0) return 0;
  const keys = Object.keys(t).map(Number);
  const exact = keys.filter((c) => t[c] === a);
  if (exact.length) return Math.min(...exact);
  const above = keys.filter((c) => t[c]! > a);
  return above.length ? Math.min(...above) : null;
}

/** Horas de contrato que requieren esas horas de aula: (aula × 45 ÷ 0,65) ÷ 60. */
export const cronoDeAula = (aula: number) => (aula * 45) / 0.65 / 60;

export function hoursOf(t: Rec): Record<HourKey, number> {
  const h = (t.horas ?? {}) as Record<string, unknown>;
  return Object.fromEntries(HOUR_KEYS.map((k) => [k, num(h[k])])) as Record<HourKey, number>;
}
export const contractByType = (t: Rec, type: HourType) => {
  const h = hoursOf(t);
  const k = type.toLowerCase() as 'sr' | 'sep' | 'pie';
  return h[`${k}_tit`] + h[`${k}_cta`];
};
export const contractTotal = (t: Rec) => HOUR_TYPES.reduce((s, ty) => s + contractByType(t, ty), 0);

export interface TeacherLoad {
  assignments: Rec[];
  porTipo: Record<HourType, number>;
  aula: number;
  crono: number;
  contrato: number;
  sr: number;
  sep: number;
  pie: number;
  maxSr: number;
  difSr: number;
  dispSep: number;
  maxPie: number;
  difPie: number;
}

export function teacherLoad(teacher: Rec, assignments: Rec[], t: Record<string, number> = DEFAULT_6535): TeacherLoad {
  const list = assignments.filter((a) => a.docente_id === teacher.id && num(a.horas) > 0);
  const porTipo: Record<HourType, number> = { SR: 0, SEP: 0, PIE: 0 };
  for (const a of list) porTipo[HOUR_TYPES.includes(a.tipo as HourType) ? (a.tipo as HourType) : 'SR'] += num(a.horas);
  const aula = porTipo.SR + porTipo.SEP + porTipo.PIE;
  const sr = contractByType(teacher, 'SR');
  const sep = contractByType(teacher, 'SEP');
  const pie = contractByType(teacher, 'PIE');
  const maxSr = maxAula(sr, t);
  const maxPie = maxAula(pie, t);
  return { assignments: list, porTipo, aula, crono: cronoDeAula(aula), contrato: sr + sep + pie, sr, sep, pie, maxSr, difSr: maxSr - porTipo.SR, dispSep: sep, maxPie, difPie: maxPie - porTipo.PIE };
}

const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'san', 'van', 'von']);
/** Mayúscula inicial en cada palabra, salvo partículas («de la Fuente»). */
const titleCase = (s: string) =>
  s
    .toLocaleLowerCase('es')
    .split(' ')
    .map((w) => (PARTICLES.has(w) ? w : w.replace(/(^|-)(\p{L})/gu, (_m, a: string, b: string) => a + b.toLocaleUpperCase('es'))))
    .join(' ');

/** Agrupa partículas con la palabra siguiente: «de la Fuente» es un solo apellido. */
function nameTokens(raw: string): string[] {
  const words = raw.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    let w = words[i]!;
    while (PARTICLES.has(w.toLocaleLowerCase('es').split(' ').pop()!) && i + 1 < words.length) w = `${w} ${words[++i]}`;
    out.push(w);
  }
  return out;
}

/**
 * Primer nombre y primer apellido. Con cuenta en la plataforma se usan sus campos `nombres`/`apellidos`.
 * Si no, se interpreta el nombre: en MAYÚSCULAS se asume «apellidos nombres» (formato de nóminas);
 * si no, «nombres apellidos». Las vacantes se muestran tal cual.
 */
export function nameParts(teacher: Rec, user?: Rec | null): { nombre: string; apellido: string; corto: string } {
  if (user && (str(user.nombres) || str(user.apellidos))) {
    const nombre = titleCase(nameTokens(str(user.nombres))[0] ?? '');
    const apellido = titleCase(nameTokens(str(user.apellidos))[0] ?? '');
    return { nombre, apellido, corto: `${nombre} ${apellido}`.trim() };
  }
  const raw = str(teacher.nombre).trim().replace(/\s+/g, ' ');
  if (!raw || teacher.vacante === true) return { nombre: raw, apellido: raw, corto: raw };
  const tk = nameTokens(raw);
  if (tk.length === 1) {
    const c = titleCase(raw);
    return { nombre: c, apellido: c, corto: c };
  }
  const upper = raw === raw.toLocaleUpperCase('es') && /\p{Lu}/u.test(raw);
  const [nombre, apellido] = upper ? [tk.length >= 3 ? tk[2]! : tk[1]!, tk[0]!] : [tk[0]!, tk.length >= 4 ? tk[2]! : tk[1]!];
  const n = titleCase(nombre);
  const a = titleCase(apellido);
  return { nombre: n, apellido: a, corto: `${n} ${a}` };
}

export interface StaffCourse {
  id: string;
  nombre: string;
  ciclo: string;
  orden: number;
}
export function staffCourses(cfg: Rec | undefined | null): StaffCourse[] {
  const list = Array.isArray(cfg?.cursos) ? (cfg!.cursos as Record<string, unknown>[]) : [];
  return list.map((c, i) => ({ id: str(c.id), nombre: str(c.nombre) || str(c.id), ciclo: str(c.ciclo), orden: Number.isInteger(c.orden) ? (c.orden as number) : i + 1 })).sort((a, b) => a.orden - b.orden);
}

/** Cursos de los que el docente es profesor/a jefe (según Orientación), en el orden del año. */
export function headships(teacherId: string, assignments: Rec[], courses: StaffCourse[]): string[] {
  const head = new Map<string, string>();
  for (const a of assignments) if (a.asignatura === 'ori' && a.docente_id) for (const c of arr(a.cursos)) if (!head.has(c)) head.set(c, str(a.docente_id));
  return courses.filter((c) => head.get(c.id) === teacherId).map((c) => c.nombre);
}

export type StatusTone = 'sr' | 'sep' | 'pie' | 'over' | 'ok' | 'warn';
export interface StatusChip {
  text: string;
  tone: StatusTone;
  type: HourType | null;
  title: string;
}

export interface BoardRow {
  teacher: Rec;
  load: TeacherLoad;
  name: { nombre: string; apellido: string; corto: string };
  req: number;
  excede: boolean;
  sobreSr: boolean;
  sobrePie: boolean;
  dispSr: number;
  dispSep: number;
  depto: string;
  jef: string;
  vacante: boolean;
}

export function boardRow(teacher: Rec, assignments: Rec[], courses: StaffCourse[], t: Record<string, number>, user?: Rec | null): BoardRow {
  const load = teacherLoad(teacher, assignments, t);
  const req = load.aula ? contratoDeAula(load.aula, t) : 0;
  const excede = load.aula > 0 && req === null;
  return {
    teacher,
    load,
    name: nameParts(teacher, user),
    req: excede ? Math.ceil(load.crono) : (req ?? 0),
    excede,
    sobreSr: (load.sr > 0 || load.porTipo.SR > 0) && load.difSr < 0,
    sobrePie: load.pie > 0 && load.difPie < 0,
    dispSr: load.sr > 0 && load.difSr > 0 ? load.difSr : 0,
    dispSep: load.dispSep,
    depto: [str(teacher.depto), str(teacher.ciclo)].filter(Boolean).join(' · '),
    jef: headships(teacher.id, assignments, courses).join(', '),
    vacante: teacher.vacante === true,
  };
}

/** Estado SR / SEP / PIE de un docente, como chips. */
export function statusChips(r: BoardRow): StatusChip[] {
  if (r.vacante) return [{ text: 'Vacante', tone: 'warn', type: null, title: 'Cargo vacante' }];
  if (!r.load.contrato) return [{ text: 'Sin contrato', tone: 'warn', type: null, title: 'Sin horas de contrato' }];
  const { load: c } = r;
  const out: StatusChip[] = [];
  if (c.contrato > 44) out.push({ text: `Contrato ${fmtN(c.contrato)} h`, tone: 'over', type: null, title: 'El contrato total supera las 44 horas semanales' });
  const hasSr = c.sr > 0 || c.porTipo.SR > 0;
  if (hasSr) {
    if (c.difSr < 0) out.push({ text: `+${fmtN(-c.difSr)} SR sobre`, tone: 'over', type: 'SR', title: `SR: ${fmtN(c.porTipo.SR)} asignadas; máximo ${c.maxSr} según la tabla 65/35 (${fmtN(c.sr)} h SR)` });
    else if (c.difSr > 0) out.push({ text: `${fmtN(c.difSr)} SR disp.`, tone: 'sr', type: 'SR', title: `SR disponibles según la tabla 65/35: ${fmtN(c.porTipo.SR)} de ${c.maxSr} para ${fmtN(c.sr)} h SR` });
    else out.push({ text: 'SR OK', tone: 'ok', type: 'SR', title: `SR completo según la tabla 65/35 (${fmtN(c.porTipo.SR)} de ${c.maxSr})` });
  }
  if (r.dispSep > 0) out.push({ text: `${fmtN(r.dispSep)} SEP disp.`, tone: 'sep', type: 'SEP', title: `Las ${fmtN(r.dispSep)} h SEP figuran como disponibles` });
  if (c.pie > 0 && ((!hasSr && !r.dispSep) || r.sobrePie)) {
    if (c.difPie < 0) out.push({ text: `+${fmtN(-c.difPie)} PIE sobre`, tone: 'over', type: 'PIE', title: `PIE: ${fmtN(c.porTipo.PIE)} asignadas; máximo ${c.maxPie}` });
    else if (c.difPie > 0) out.push({ text: `${fmtN(c.difPie)} PIE disp.`, tone: 'pie', type: 'PIE', title: `PIE disponibles según la tabla 65/35: ${fmtN(c.difPie)} h` });
    else out.push({ text: 'PIE OK', tone: 'ok', type: 'PIE', title: `PIE completo (${fmtN(c.porTipo.PIE)} de ${c.maxPie})` });
  }
  return out.length ? out : [{ text: 'OK', tone: 'ok', type: null, title: '' }];
}
export const statusText = (r: BoardRow) => statusChips(r).map((c) => c.text).join(' · ');

export type BoardSort = 'apellido' | 'nombre' | 'ped' | 'req' | 'sr' | 'sep' | 'pie' | 'total' | 'depto' | 'jef' | 'estado';
export type BoardFilter = '' | 'sobre' | 'dispSr' | 'dispSep' | 'sin' | 'vacante';
export const NUMERIC_SORTS: BoardSort[] = ['ped', 'req', 'sr', 'sep', 'pie', 'total'];

export const BOARD_FILTERS: { value: BoardFilter; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'sobre', label: 'Sobre máx. SR' },
  { value: 'dispSr', label: 'Con disp. SR' },
  { value: 'dispSep', label: 'Con disp. SEP' },
  { value: 'sin', label: 'Sin horas de aula' },
  { value: 'vacante', label: 'Vacantes' },
];

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Prioridad del estado al ordenar: primero quienes están sobre el máximo, al final vacantes. */
const statusWeight = (r: BoardRow) => (r.vacante ? 6 : !r.load.contrato ? 5 : r.sobreSr || r.sobrePie ? 0 : r.dispSr > 0 ? 1 : r.dispSep > 0 ? 2 : 3);

export function filterAndSort(rows: BoardRow[], opts: { q: string; filter: BoardFilter; sort: BoardSort; dir: 1 | -1 }): BoardRow[] {
  const q = norm(opts.q.trim());
  let list = rows;
  if (q) list = list.filter((r) => norm(`${str(r.teacher.nombre)} ${r.name.corto} ${r.depto}`).includes(q));
  const f = opts.filter;
  if (f === 'sobre') list = list.filter((r) => !r.vacante && r.load.contrato > 0 && (r.sobreSr || r.sobrePie));
  if (f === 'dispSr') list = list.filter((r) => !r.vacante && r.dispSr > 0);
  if (f === 'dispSep') list = list.filter((r) => !r.vacante && r.dispSep > 0);
  if (f === 'sin') list = list.filter((r) => !r.load.aula);
  if (f === 'vacante') list = list.filter((r) => r.vacante);
  const cmp = (a: string, b: string) => a.localeCompare(b, 'es');
  const tie = (a: BoardRow, b: BoardRow) => cmp(a.name.apellido, b.name.apellido) || cmp(a.name.corto, b.name.corto);
  const by: Record<BoardSort, (a: BoardRow, b: BoardRow) => number> = {
    apellido: (a, b) => cmp(a.name.apellido, b.name.apellido),
    nombre: (a, b) => cmp(a.name.corto, b.name.corto),
    ped: (a, b) => a.load.aula - b.load.aula,
    req: (a, b) => a.req - b.req,
    sr: (a, b) => a.load.sr - b.load.sr,
    sep: (a, b) => a.load.sep - b.load.sep,
    pie: (a, b) => a.load.pie - b.load.pie,
    total: (a, b) => a.load.contrato - b.load.contrato,
    depto: (a, b) => cmp(a.depto, b.depto),
    jef: (a, b) => cmp(a.jef || '\uffff', b.jef || '\uffff'),
    estado: (a, b) => statusWeight(a) - statusWeight(b) || a.load.difSr - b.load.difSr || b.dispSep - a.dispSep,
  };
  return list.slice().sort((a, b) => by[opts.sort](a, b) * opts.dir || tie(a, b));
}

export interface BoardTotals {
  aula: number;
  req: number;
  sr: number;
  sep: number;
  pie: number;
  contrato: number;
  dispSr: number;
  dispSep: number;
}
export function totals(rows: BoardRow[]): BoardTotals {
  const sum = (f: (r: BoardRow) => number) => rows.reduce((t, r) => t + f(r), 0);
  return {
    aula: sum((r) => r.load.aula),
    req: sum((r) => r.req),
    sr: sum((r) => r.load.sr),
    sep: sum((r) => r.load.sep),
    pie: sum((r) => r.load.pie),
    contrato: sum((r) => r.load.contrato),
    dispSr: sum((r) => (r.vacante ? 0 : r.dispSr)),
    dispSep: sum((r) => (r.vacante ? 0 : r.dispSep)),
  };
}

/** Texto de los cursos de una asignación: hasta dos por nombre; más, resumidos («6 cursos»). */
export function coursesLabel(ids: string[], courses: StaffCourse[]): string {
  const names = ids.map((id) => courses.find((c) => c.id === id)?.nombre ?? id);
  return names.length > 2 ? `${names.length} cursos` : names.join(', ');
}

/** Asignaciones del docente ordenadas por curso y asignatura (para la ventana de horas). */
export function teacherAssignments(load: TeacherLoad, courses: StaffCourse[]): Rec[] {
  const order = new Map(courses.map((c) => [c.id, c.orden]));
  const subj = new Map(STAFF_SUBJECTS.map((s, i) => [s.id, i]));
  const first = (a: Rec) => order.get(arr(a.cursos)[0] ?? '') ?? 999;
  return load.assignments.slice().sort((a, b) => first(a) - first(b) || (subj.get(str(a.asignatura)) ?? 99) - (subj.get(str(b.asignatura)) ?? 99));
}
