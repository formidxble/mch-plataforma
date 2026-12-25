/**
 * Mantenimiento (planificación del año siguiente), sin interfaz para poder probarla:
 * configuración del año (cursos, jornadas y bloques, sedes, espacios, asignaturas), unidades de horario,
 * resumen, diagnóstico, asignación por ciclo, franjas y electivos, y PIE (decreto 170).
 *
 * Todo se guarda en `staffing_config` (un registro por año, `stc_<AAAA>`), junto a la tabla 65/35.
 * Las asignaciones (`staffing_assignments`) y los docentes (`staffing_teachers`) son los de «Docentes y carga».
 */
import { contratoDeAula, contractByType, contractTotal, cronoDeAula, DEFAULT_6535, fmtN, hoursOf, maxAula, nameParts, STAFF_SUBJECTS, teacherLoad } from './dotacion';
import type { Rec } from './sync';

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/* ───────────────────────── Configuración del año ───────────────────────── */

export const ROOM_TYPES: { value: string; label: string }[] = [
  { value: 'aula', label: 'Sala de clases' },
  { value: 'gimnasio', label: 'Gimnasio / multicancha' },
  { value: 'laboratorio', label: 'Laboratorio de ciencias' },
  { value: 'computacion', label: 'Sala de computación' },
  { value: 'musica', label: 'Sala de música' },
  { value: 'artes', label: 'Sala de artes' },
  { value: 'cra', label: 'CRA / biblioteca' },
  { value: 'otro', label: 'Otro recinto' },
];
export const roomTypeLabel = (t: string) => ROOM_TYPES.find((r) => r.value === t)?.label ?? t;

/** Largo de bloque preferido de una asignatura (0: jornada completa, no va en la grilla). */
export const BLOCK_OPTIONS: { value: string; label: string }[] = [
  { value: '1', label: '1 hora' },
  { value: '2', label: '2 horas' },
  { value: '3', label: '3 horas' },
  { value: '0', label: 'No va en la grilla (jornada completa)' },
];

export type Periodo = [string, string];
export interface Jornada {
  id: string;
  nombre: string;
  orden: number;
  periodos: Periodo[];
}
export interface Sede {
  id: string;
  nombre: string;
  direccion: string;
  traslado: number;
}
export interface Espacio {
  id: string;
  nombre: string;
  sede: string;
  tipo: string;
  ubicacion: string;
  capacidad: number;
  reservable: boolean;
}
export interface Asignatura {
  id: string;
  nombre: string;
  corto: string;
  sala: string;
  bloque: number;
}
export interface Curso {
  id: string;
  nombre: string;
  ciclo: string;
  orden: number;
  jornada: string;
  horas_plan: number;
  sala: string;
  jefe: string;
  /** Bloques sin clases del curso («día-bloque», p. ej. `4-6`). */
  sin_clases: string[];
}
export interface PieCurso {
  activo?: boolean;
  jec?: boolean | null;
  neet?: number;
  neep?: number;
  /** Valores distintos de la regla que vienen de la planilla importada. */
  base?: number | null;
  h_neet?: number | null;
}
export interface PieReglas {
  base_jec: number;
  base_sin_jec: number;
  por_neep: number;
  neet_jec: number;
  neet_sin_jec: number;
}
export interface PieData {
  cursos: Record<string, PieCurso>;
  coord: { docente: string; horas: number };
}
export interface PlanConfig {
  anio: number;
  tabla6535: Record<string, number>;
  cursos: Curso[];
  jornadas: Jornada[];
  sedes: Sede[];
  espacios: Espacio[];
  asignaturas: Asignatura[];
  pie: PieData;
  pie_reglas: PieReglas;
}

export const SEDE_MATRIZ = 'matriz';
export const DEFAULT_PIE_REGLAS: PieReglas = { base_jec: 10, base_sin_jec: 7, por_neep: 3, neet_jec: 8, neet_sin_jec: 6 };
export const DEFAULT_COORD_HORAS = 44;

/** Jornadas del colegio: bloques de 45 min (parvularia de 40) con recreos y colación entre medio. */
export const DEFAULT_JORNADAS: Jornada[] = [
  { id: 'jec', nombre: 'JEC 1° a 4° básico (8:00 a 15:00)', orden: 1, periodos: [['08:00', '08:45'], ['08:45', '09:30'], ['09:45', '10:30'], ['10:30', '11:15'], ['11:30', '12:15'], ['12:15', '13:00'], ['13:30', '14:15'], ['14:15', '15:00']] },
  { id: 'manana', nombre: 'Jornada mañana (8:00 a 14:30)', orden: 2, periodos: [['08:00', '08:45'], ['08:45', '09:30'], ['09:45', '10:30'], ['10:30', '11:15'], ['11:30', '12:15'], ['12:15', '13:00'], ['13:00', '13:45'], ['13:45', '14:30']] },
  { id: 'tarde', nombre: 'Jornada tarde (14:00 a 19:45)', orden: 3, periodos: [['14:00', '14:45'], ['14:45', '15:30'], ['15:45', '16:30'], ['16:30', '17:15'], ['17:30', '18:15'], ['18:15', '19:00'], ['19:00', '19:45']] },
  { id: 'parv', nombre: 'Educación parvularia (8:00 a 12:30)', orden: 4, periodos: [['08:00', '08:40'], ['09:00', '09:40'], ['10:00', '10:40'], ['10:40', '11:20'], ['12:00', '12:30']] },
];

export const DEFAULT_SEDES: Sede[] = [{ id: SEDE_MATRIZ, nombre: 'Sede Matriz', direccion: '', traslado: 15 }];

export function defaultEspacios(): Espacio[] {
  const out: Espacio[] = [];
  for (let i = 1; i <= 15; i++) out.push({ id: `s${i}`, nombre: `Sala ${i}`, sede: SEDE_MATRIZ, tipo: 'aula', ubicacion: '', capacidad: 1, reservable: false });
  const esp = (id: string, nombre: string, tipo: string, capacidad = 1): Espacio => ({ id, nombre, sede: SEDE_MATRIZ, tipo, ubicacion: '', capacidad, reservable: true });
  out.push(esp('gim', 'Gimnasio', 'gimnasio', 2), esp('lab', 'Laboratorio de ciencias', 'laboratorio'), esp('mus', 'Sala de música', 'musica'), esp('cra', 'CRA / biblioteca', 'cra'), esp('comp', 'Sala de computación', 'computacion'));
  return out;
}

const SUBJECT_ROOM: Record<string, string> = { art: 'artes', mus: 'musica', efi: 'gimnasio', bio: 'laboratorio', fis: 'laboratorio', qui: 'laboratorio' };
const SUBJECT_BLOCK: Record<string, number> = { ori: 1, nt: 0, pie: 0 };
export function defaultAsignaturas(): Asignatura[] {
  return STAFF_SUBJECTS.map((s) => ({ id: s.id, nombre: s.nombre, corto: s.corto, sala: SUBJECT_ROOM[s.id] ?? 'aula', bloque: SUBJECT_BLOCK[s.id] ?? 2 }));
}

const periodos = (v: unknown): Periodo[] => (Array.isArray(v) ? v.filter((p): p is Periodo => Array.isArray(p) && typeof p[0] === 'string' && typeof p[1] === 'string').map((p) => [p[0], p[1]]) : []);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** Configuración del año con valores por defecto donde falten (sin tocar lo guardado). */
export function planConfig(cfg: Rec | undefined | null, anio: number): PlanConfig {
  const c: Record<string, unknown> = cfg ?? {};
  const jornadas = list(c.jornadas).map((j, i) => ({ id: str(j.id), nombre: str(j.nombre), orden: Number.isInteger(j.orden) ? (j.orden as number) : i + 1, periodos: periodos(j.periodos) }));
  const sedes = list(c.sedes).map((s) => ({ id: str(s.id), nombre: str(s.nombre), direccion: str(s.direccion), traslado: num(s.traslado ?? 15) }));
  const espacios = list(c.espacios).map((e) => ({ id: str(e.id), nombre: str(e.nombre), sede: str(e.sede) || SEDE_MATRIZ, tipo: str(e.tipo) || 'aula', ubicacion: str(e.ubicacion), capacidad: Math.max(1, num(e.capacidad) || 1), reservable: e.reservable === true }));
  const asignaturas = list(c.asignaturas).map((a) => ({ id: str(a.id), nombre: str(a.nombre), corto: str(a.corto), sala: str(a.sala) || 'aula', bloque: a.bloque === undefined || a.bloque === null ? 2 : num(a.bloque) }));
  const cursos = list(c.cursos)
    .map((x, i) => ({ id: str(x.id), nombre: str(x.nombre) || str(x.id), ciclo: str(x.ciclo), orden: Number.isInteger(x.orden) ? (x.orden as number) : i + 1, jornada: str(x.jornada), horas_plan: num(x.horas_plan), sala: str(x.sala), jefe: str(x.jefe), sin_clases: arr(x.sin_clases) }))
    .sort((a, b) => a.orden - b.orden);
  const pieRaw = isObj(c.pie) ? c.pie : {};
  const pieCursos: Record<string, PieCurso> = {};
  if (isObj(pieRaw.cursos)) for (const [k, v] of Object.entries(pieRaw.cursos)) if (isObj(v)) pieCursos[k] = v as PieCurso;
  const coord = isObj(pieRaw.coord) ? pieRaw.coord : {};
  const reglas = isObj(c.pie_reglas) ? c.pie_reglas : {};
  const tabla = isObj(c.tabla6535) && Object.keys(c.tabla6535).length ? (c.tabla6535 as Record<string, number>) : {};
  return {
    anio,
    tabla6535: tabla,
    cursos,
    jornadas: jornadas.length ? jornadas.sort((a, b) => a.orden - b.orden) : DEFAULT_JORNADAS.map((j) => ({ ...j, periodos: j.periodos.map((p) => [...p] as Periodo) })),
    sedes: sedes.length ? sedes : DEFAULT_SEDES.map((s) => ({ ...s })),
    espacios: espacios.length ? espacios : defaultEspacios(),
    asignaturas: asignaturas.length ? asignaturas : defaultAsignaturas(),
    pie: { cursos: pieCursos, coord: { docente: str(coord.docente), horas: coord.horas === undefined || coord.horas === null || coord.horas === '' ? DEFAULT_COORD_HORAS : num(coord.horas) } },
    pie_reglas: Object.fromEntries(Object.entries(DEFAULT_PIE_REGLAS).map(([k, d]) => [k, reglas[k] === undefined || reglas[k] === null || reglas[k] === '' ? d : num(reglas[k])])) as unknown as PieReglas,
  };
}

/** Tabla 65/35 efectiva del año (la por defecto si no se ha editado). */
export const tablaOf = (p: PlanConfig) => (Object.keys(p.tabla6535).length ? p.tabla6535 : DEFAULT_6535);

/** Datos a guardar en `staffing_config` (conserva campos de otras pantallas). */
export function configData(cfg: Rec | undefined | null, p: PlanConfig): Record<string, unknown> {
  const { id: _id, rev: _rev, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...rest } = (cfg ?? {}) as Record<string, unknown>;
  return { ...rest, anio: p.anio, tabla6535: p.tabla6535, cursos: p.cursos, jornadas: p.jornadas, sedes: p.sedes, espacios: p.espacios, asignaturas: p.asignaturas, pie: p.pie, pie_reglas: p.pie_reglas };
}

const CONFIG_LISTS = ['cursos', 'jornadas', 'sedes', 'espacios', 'asignaturas', 'actividades'];

/** Configuración reiniciada («Borrar todo»): cualquier guardado posterior escribe al menos las jornadas. */
export const configVacia = (cfg: Rec | undefined | null) => !cfg || (CONFIG_LISTS.every((k) => list(cfg[k]).length === 0) && !(isObj(cfg.tabla6535) && Object.keys(cfg.tabla6535).length));

/** Años con dotación o configuración (una configuración reiniciada no cuenta), del más reciente al más antiguo. */
export function aniosConDatos(configs: Rec[], ...tablas: Rec[][]): number[] {
  const rows = [...configs.filter((c) => !configVacia(c)), ...tablas.flat()];
  return [...new Set(rows.map((r) => Number(r.anio)).filter(Number.isInteger))].sort((a, b) => b - a);
}

/** Id corto y válido para el servidor (`[a-z0-9]`), sin repetir los existentes. */
export function shortId(prefix: string, existing: string[], rand: () => number = Math.random): string {
  for (;;) {
    const id = `${prefix}${Math.floor(rand() * 36 ** 5).toString(36).padStart(5, '0')}`.slice(0, 8);
    if (!existing.includes(id)) return id;
  }
}

/* ───────────────────────── Nombres y cursos ───────────────────────── */

/** Código del docente como en la dotación («ULLOA-P»); se distingue con una segunda letra si se repite. */
export function teacherCodes(teachers: Rec[]): Map<string, string> {
  const base = new Map<string, { code: string; nombre: string }>();
  for (const t of teachers) {
    const own = str(t.codigo).trim();
    if (own) {
      base.set(t.id, { code: own, nombre: '' });
      continue;
    }
    if (t.vacante === true || !str(t.nombre).trim()) {
      base.set(t.id, { code: str(t.nombre).trim(), nombre: '' });
      continue;
    }
    const p = nameParts(t);
    if (p.nombre === p.apellido) {
      base.set(t.id, { code: str(t.nombre).trim(), nombre: '' });
      continue;
    }
    base.set(t.id, { code: `${p.apellido.split(' ').pop()!.toLocaleUpperCase('es')}-${p.nombre.charAt(0).toLocaleUpperCase('es')}`, nombre: p.nombre });
  }
  const count = new Map<string, number>();
  for (const v of base.values()) count.set(v.code, (count.get(v.code) ?? 0) + 1);
  const out = new Map<string, string>();
  for (const [id, v] of base) out.set(id, (count.get(v.code) ?? 0) > 1 && v.nombre.length > 1 ? `${v.code}${v.nombre.charAt(1).toLocaleUpperCase('es')}` : v.code);
  return out;
}

/** «3° Medio ABC · 4° Medio ABC» en vez de la lista completa. */
export function summarizeCourses(ids: string[], cursos: Pick<Curso, 'id' | 'nombre' | 'orden'>[]): string {
  const order = new Map(cursos.map((c) => [c.id, c.orden]));
  const named = ids
    .map((id) => cursos.find((c) => c.id === id) ?? { id, nombre: id, orden: 999 })
    .sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
  const groups = new Map<string, string[]>();
  for (const c of named) {
    const m = /^(.*\S)\s+([A-Z])$/.exec(c.nombre);
    const k = m ? m[1]! : c.nombre;
    groups.set(k, [...(groups.get(k) ?? []), m ? m[2]! : '']);
  }
  return [...groups.entries()].map(([k, ls]) => (ls.some(Boolean) ? `${k} ${ls.join('')}` : k)).join(' · ');
}

/** Profesor/a jefe de un curso: quien hace Orientación en él; si nadie, el indicado a mano. */
export function jefeCurso(curso: Pick<Curso, 'id' | 'jefe'>, assignments: Rec[]): string {
  const ori = assignments.find((a) => a.asignatura === 'ori' && str(a.docente_id) && arr(a.cursos).includes(curso.id));
  return ori ? str(ori.docente_id) : curso.jefe;
}

/** Texto de una asignación para listas: «1° Básico A · Lenguaje y Comunicación (8 h)». */
export function assignmentText(a: Rec, cursos: Curso[], asignaturas: Asignatura[]): string {
  const ids = arr(a.cursos);
  const names = ids.map((id) => cursos.find((c) => c.id === id)?.nombre ?? id);
  const cur = names.length > 3 ? `${names.length} cursos (${str(a.franja) || 'grupo'})` : names.join(', ');
  const asig = asignaturas.find((s) => s.id === a.asignatura)?.nombre ?? str(a.asignatura);
  const tipo = str(a.tipo) && a.tipo !== 'SR' ? ` ${str(a.tipo)}` : '';
  return `${cur} · ${asig}${str(a.nombre) ? `: ${str(a.nombre)}` : ''} (${fmtN(num(a.horas))} h${tipo})`;
}

/* ───────────────────────── Jornadas y bloques ───────────────────────── */

export const toMin = (t: string) => {
  const m = /(\d{1,2}):(\d{2})/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};
export const fmtMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;

export type JornadaRow = { kind: 'bloque'; idx: number; ini: string; fin: string; dur: number } | { kind: 'pausa'; label: string; min: number; desde: string; hasta: string };

/** Filas de la tabla de bloques: los recreos y la colación se deducen de los espacios entre bloques. */
export function jornadaRows(per: Periodo[]): JornadaRow[] {
  const out: JornadaRow[] = [];
  per.forEach(([ini, fin], idx) => {
    if (idx > 0) {
      const prev = per[idx - 1]![1];
      const pausa = toMin(ini) - toMin(prev);
      if (pausa > 0) out.push({ kind: 'pausa', label: pausa >= 25 ? 'Colación / almuerzo' : 'Recreo', min: pausa, desde: prev, hasta: ini });
    }
    out.push({ kind: 'bloque', idx, ini, fin, dur: Math.max(0, toMin(fin) - toMin(ini)) });
  });
  return out;
}

/** Agrega un bloque al final: seguido (pausa 0) o tras un recreo, con la misma duración del último. */
export function addPeriod(per: Periodo[], pausa = 0): Periodo[] {
  const last = per[per.length - 1];
  const ini = last ? toMin(last[1]) + pausa : 8 * 60;
  const dur = last ? Math.max(30, toMin(last[1]) - toMin(last[0])) : 45;
  return [...per.map((p) => [...p] as Periodo), [fmtMin(ini), fmtMin(ini + dur)]];
}

/** Cambia el inicio (0) o el término (1) de un bloque; `null` si el término no queda después del inicio. */
export function editPeriod(per: Periodo[], idx: number, pos: 0 | 1, value: string): Periodo[] | null {
  if (!per[idx] || !/^\d{1,2}:\d{2}$/.test(value)) return null;
  const next = per.map((p) => [...p] as Periodo);
  next[idx]![pos] = fmtMin(toMin(value));
  if (toMin(next[idx]![1]) <= toMin(next[idx]![0])) return null;
  return next.sort((a, b) => toMin(a[0]) - toMin(b[0]));
}

/** Bloques escritos como texto, uno por línea («08:00-08:45»). */
export function parsePeriods(txt: string): Periodo[] {
  return txt
    .split(/\n+/)
    .map((l) => /(\d{1,2}:\d{2})\s*(?:-|–|a)+\s*(\d{1,2}:\d{2})/.exec(l))
    .filter((m): m is RegExpExecArray => !!m && toMin(m[2]!) > toMin(m[1]!))
    .map((m) => [fmtMin(toMin(m[1]!)), fmtMin(toMin(m[2]!))] as Periodo)
    .sort((a, b) => toMin(a[0]) - toMin(b[0]));
}

export const jornadaOf = (p: PlanConfig, id: string) => p.jornadas.find((j) => j.id === id) ?? p.jornadas[0];

/** Bloques semanales disponibles para un curso (bloques de su jornada × 5 días). */
export const courseCapacity = (p: PlanConfig, curso: Curso) => (jornadaOf(p, curso.jornada)?.periodos.length ?? 0) * 5;

/* ───────────────────────── Unidades de horario ───────────────────────── */

/**
 * Lo que se ubica en la grilla: cada asignación es una unidad, salvo las de una misma franja (electivos,
 * Artes/Música), que forman una sola unidad para todos sus cursos y docentes. La educadora de párvulos y el
 * apoyo PIE (bloque 0, co-docencia) no ocupan bloques.
 */
export interface Unit {
  key: string;
  franja: string;
  miembros: Rec[];
  cursos: string[];
  docentes: string[];
  horas: number;
  etiqueta: string;
}

export function scheduleUnits(assignments: Rec[], asignaturas: Asignatura[]): Unit[] {
  const subj = new Map(asignaturas.map((s) => [s.id, s]));
  const map = new Map<string, { franja: string; miembros: Rec[]; cursos: Set<string>; docentes: Set<string>; horas: number }>();
  for (const a of assignments) {
    const h = num(a.horas);
    const s = subj.get(str(a.asignatura));
    const franja = str(a.franja);
    if (h <= 0 || !s || (s.bloque === 0 && !franja)) continue;
    const key = franja ? `F:${franja}` : `A:${a.id}`;
    let u = map.get(key);
    if (!u) {
      u = { franja, miembros: [], cursos: new Set(), docentes: new Set(), horas: 0 };
      map.set(key, u);
    }
    u.miembros.push(a);
    for (const c of arr(a.cursos)) u.cursos.add(c);
    if (str(a.docente_id)) u.docentes.add(str(a.docente_id));
    u.horas = Math.max(u.horas, franja && num(a.horas_franja) > 0 ? num(a.horas_franja) : h);
  }
  return [...map.entries()].map(([key, u]) => {
    const a0 = u.miembros[0]!;
    const corto = subj.get(str(a0.asignatura))?.corto || str(a0.asignatura);
    return { key, franja: u.franja, miembros: u.miembros, cursos: [...u.cursos], docentes: [...u.docentes], horas: Math.round(u.horas), etiqueta: u.franja || (str(a0.nombre) ? `${corto}: ${str(a0.nombre)}` : corto) };
  });
}

/** Horas de un curso que van a la grilla. */
export const courseUnitHours = (units: Unit[], cursoId: string) => units.filter((u) => u.cursos.includes(cursoId)).reduce((s, u) => s + u.horas, 0);

/** Unidades con horas por ubicar (`placed`: horas ya ubicadas en el horario por unidad). */
export function pendingUnits(units: Unit[], placed: Map<string, number> = new Map()): { unit: Unit; ubicadas: number }[] {
  return units.map((unit) => ({ unit, ubicadas: placed.get(unit.key) ?? 0 })).filter((x) => x.ubicadas !== x.unit.horas);
}

/* ───────────────────────── Resumen ───────────────────────── */

export interface SubjectRow {
  asignatura: string;
  nombre: string;
  horas: number;
  sinDocente: number;
  porCiclo: Record<string, number>;
}

/** Horas por asignatura y ciclo (cada asignación cuenta una vez, en el ciclo de su primer curso). */
export function subjectSummary(assignments: Rec[], p: PlanConfig, teachers: Map<string, Rec>): { ciclos: string[]; rows: SubjectRow[] } {
  const out = new Map<string, SubjectRow>();
  const subjOrder = new Map(p.asignaturas.map((s, i) => [s.id, i]));
  for (const a of assignments) {
    const h = num(a.horas);
    if (h <= 0) continue;
    const k = str(a.asignatura);
    let r = out.get(k);
    if (!r) {
      r = { asignatura: k, nombre: p.asignaturas.find((s) => s.id === k)?.nombre ?? k, horas: 0, sinDocente: 0, porCiclo: {} };
      out.set(k, r);
    }
    r.horas += h;
    const doc = str(a.docente_id);
    if (!doc || teachers.get(doc)?.vacante === true) r.sinDocente += h;
    const ciclo = p.cursos.find((c) => c.id === arr(a.cursos)[0])?.ciclo || '—';
    r.porCiclo[ciclo] = (r.porCiclo[ciclo] ?? 0) + h;
  }
  const ciclos = [...new Set(p.cursos.map((c) => c.ciclo))];
  return { ciclos, rows: [...out.values()].sort((a, b) => (subjOrder.get(a.asignatura) ?? 99) - (subjOrder.get(b.asignatura) ?? 99)) };
}

export interface LoadRow {
  teacher: Rec;
  contrato: number;
  max: number;
  aula: number;
  dif: number;
}

/** Docentes sobre el máximo de aula de su contrato (tabla 65/35) y con más de 2 h de aula disponibles. */
export function loadLists(teachers: Rec[], assignments: Rec[], tbl: Record<string, number>): { sobre: LoadRow[]; bajo: LoadRow[] } {
  const rows = teachers.map((t) => {
    const l = teacherLoad(t, assignments, tbl);
    const max = maxAula(l.contrato, tbl);
    return { teacher: t, contrato: l.contrato, max, aula: l.aula, dif: max - l.aula };
  });
  return {
    sobre: rows.filter((r) => r.contrato > 0 && r.aula > r.max),
    bajo: rows.filter((r) => r.contrato > 0 && r.aula < r.max - 2 && r.teacher.vacante !== true),
  };
}

/** Horas de aula asignadas: las franjas compartidas entre varios cursos no se suman por asignación. */
export const assignedHours = (assignments: Rec[]) => assignments.reduce((t, a) => t + (str(a.franja) && arr(a.cursos).length > 1 ? 0 : num(a.horas)), 0);

export type DiagLevel = 'proto' | 'warn' | 'neutral';
export interface Diag {
  nivel: DiagLevel;
  txt: string;
}
export const DIAG_LABEL: Record<DiagLevel, string> = { proto: 'Importante', warn: 'Revisar', neutral: 'Dato' };

/** Problemas de datos para revisar, en el orden de la plataforma anterior. */
export function diagnostics(p: PlanConfig, teachers: Rec[], assignments: Rec[], units: Unit[]): Diag[] {
  const out: Diag[] = [];
  const tbl = tablaOf(p);
  const byId = new Map(teachers.map((t) => [t.id, t]));
  const tname = (t: Rec) => str(t.nombre) || str(t.codigo) || t.id;
  for (const c of p.cursos) {
    const req = courseUnitHours(units, c.id);
    const cap = courseCapacity(p, c);
    if (req > cap) out.push({ nivel: 'proto', txt: `${c.nombre}: ${req} h por ubicar y su jornada (${jornadaOf(p, c.jornada)?.nombre || c.jornada}) tiene ${cap} bloques. Cambie la jornada del curso (por ejemplo, a JEC) o ajuste las horas.` });
  }
  for (const a of assignments) {
    const h = num(a.horas);
    const doc = str(a.docente_id);
    if (h > 0 && !doc) out.push({ nivel: 'warn', txt: `Sin docente: ${assignmentText(a, p.cursos, p.asignaturas)}` });
    if (doc && !byId.has(doc)) out.push({ nivel: 'proto', txt: `Docente inexistente en ${assignmentText(a, p.cursos, p.asignaturas)}` });
    if (doc && !(h > 0)) {
      const t = byId.get(doc);
      const cursos = arr(a.cursos).map((id) => p.cursos.find((c) => c.id === id)?.nombre ?? id).join(', ');
      out.push({ nivel: 'proto', txt: `Asignación sin horas: ${t ? tname(t) : 'docente'} en ${cursos} · ${p.asignaturas.find((s) => s.id === a.asignatura)?.nombre ?? str(a.asignatura)}` });
    }
  }
  for (const t of teachers) {
    const l = teacherLoad(t, assignments, tbl);
    const max = maxAula(l.contrato, tbl);
    if (t.vacante === true && l.aula) out.push({ nivel: 'warn', txt: `${tname(t)}: ${fmtN(l.aula)} h de aula sin docente contratado (vacante)` });
    else if (l.contrato && l.aula > max) out.push({ nivel: 'proto', txt: `${tname(t)}: ${fmtN(l.aula)} h de aula superan el máximo de ${max} h para ${fmtN(l.contrato)} h de contrato (65/35)` });
    else if (!l.contrato && l.aula) out.push({ nivel: 'warn', txt: `${tname(t)}: tiene ${fmtN(l.aula)} h de aula pero no tiene horas de contrato registradas` });
  }
  for (const c of p.cursos) {
    const own = assignments.filter((a) => arr(a.cursos).includes(c.id)).reduce((s, a) => s + (str(a.franja) ? 0 : num(a.horas)), 0);
    if (!jefeCurso(c, assignments)) out.push({ nivel: 'neutral', txt: `${c.nombre}: sin profesor/a jefe ${p.anio}` });
    if (!c.sala) out.push({ nivel: 'neutral', txt: `${c.nombre}: sin sala asignada` });
    if (own === 0) out.push({ nivel: 'neutral', txt: `${c.nombre}: no tiene asignaciones` });
  }
  return out;
}

export interface Step {
  label: string;
  ok: boolean;
  path: string;
}

/** Pasos sugeridos del Resumen, con su estado y la pantalla donde se hacen. */
export function suggestedSteps(p: PlanConfig, teachers: Rec[], assignments: Rec[], units: Unit[], extra: { ubicadas?: number; choques?: number; actividades?: number } = {}): Step[] {
  const tbl = tablaOf(p);
  const req = units.reduce((t, u) => t + u.horas, 0);
  return [
    { label: `Importar DOTACIÓN ${p.anio} (hojas SR y Carga ${p.anio})`, ok: assignments.length > 0, path: '/admin/importar' },
    { label: 'Revisar docentes, horas de contrato y vacantes', ok: teachers.length > 0 && !teachers.some((t) => t.vacante === true && teacherLoad(t, assignments, tbl).aula > 0), path: '/dotacion' },
    { label: 'Asignar sala, jornada y jefatura a cada curso', ok: p.cursos.length > 0 && p.cursos.every((c) => c.sala && jefeCurso(c, assignments)), path: '/mantenimiento/cursos' },
    { label: 'Ordenar electivos y franjas (3° y 4° medio, artes/música)', ok: assignments.some((a) => str(a.franja)), path: '/mantenimiento/asignacion' },
    { label: 'Registrar actividades no lectivas fijas (consejo, reuniones, colaborativo)', ok: (extra.actividades ?? 0) > 0, path: '/mantenimiento/no-lectivas' },
    { label: 'Generar y ajustar los horarios por curso', ok: req > 0 && (extra.ubicadas ?? 0) >= req && !(extra.choques ?? 0), path: '/mantenimiento/horarios' },
    { label: 'Revisar el horario de cada docente', ok: false, path: '/mantenimiento/horario-docente' },
    { label: 'Imprimir o exportar la entrega de carga', ok: false, path: '/mantenimiento/entrega' },
  ];
}

/* ───────────────────────── Asignación por ciclo ───────────────────────── */

export const FRANJAS_TAB = 'Franjas y electivos';

export interface CicloGrid {
  cursos: Curso[];
  cols: Asignatura[];
  extra: Asignatura[];
  cell: (cursoId: string, asig: string) => Rec[];
  franjas: (cursoId: string) => string[];
  total: (cursoId: string) => number;
  colTotal: (asig: string) => number;
  grandTotal: number;
}

/** Hoja SR de un ciclo: cursos × asignaturas usadas (sin franjas ni apoyo PIE, que se ven aparte). */
export function cicloGrid(ciclo: string, p: PlanConfig, assignments: Rec[], units: Unit[]): CicloGrid {
  const cursos = p.cursos.filter((c) => c.ciclo === ciclo);
  const ids = new Set(cursos.map((c) => c.id));
  const del = assignments.filter((a) => a.asignatura !== 'pie' && !str(a.franja) && arr(a.cursos).some((c) => ids.has(c)));
  const used = new Set(del.map((a) => str(a.asignatura)));
  const unitHours = new Map(units.filter((u) => u.franja).map((u) => [u.franja, u.horas]));
  const franjas = (cid: string) => [...new Set(assignments.filter((a) => str(a.franja) && arr(a.cursos).includes(cid)).map((a) => str(a.franja)))];
  return {
    cursos,
    cols: p.asignaturas.filter((s) => used.has(s.id)),
    extra: p.asignaturas.filter((s) => !used.has(s.id)),
    cell: (cid, asig) => del.filter((a) => a.asignatura === asig && arr(a.cursos).includes(cid)),
    franjas,
    total: (cid) => del.filter((a) => arr(a.cursos).includes(cid)).reduce((s, a) => s + num(a.horas), 0) + franjas(cid).reduce((s, f) => s + (unitHours.get(f) ?? 0), 0),
    colTotal: (asig) => del.filter((a) => a.asignatura === asig).reduce((s, a) => s + num(a.horas), 0),
    grandTotal: del.reduce((s, a) => s + num(a.horas), 0),
  };
}

/** Pestañas de Asignación: los ciclos de los cursos y «Franjas y electivos». Parte en el segundo ciclo. */
export function asignacionTabs(p: PlanConfig): { tabs: string[]; initial: string } {
  const ciclos = [...new Set(p.cursos.map((c) => c.ciclo))].filter(Boolean);
  return { tabs: [...ciclos, FRANJAS_TAB], initial: ciclos[1] ?? ciclos[0] ?? FRANJAS_TAB };
}

/* ───────────────────────── Franjas y electivos ───────────────────────── */

export interface FranjaGroup {
  nombre: string;
  miembros: Rec[];
  cursos: string[];
  horas: number[];
  horasHorario: number;
  repetidos: string[];
}

export function franjaGroups(assignments: Rec[], units: Unit[]): FranjaGroup[] {
  const map = new Map<string, Rec[]>();
  for (const a of assignments) if (str(a.franja)) map.set(str(a.franja), [...(map.get(str(a.franja)) ?? []), a]);
  const uh = new Map(units.map((u) => [u.key, u.horas]));
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'es', { numeric: true }))
    .map(([nombre, miembros]) => {
      const docs = miembros.map((a) => str(a.docente_id)).filter(Boolean);
      return {
        nombre,
        miembros,
        cursos: [...new Set(miembros.flatMap((a) => arr(a.cursos)))],
        horas: [...new Set(miembros.map((a) => num(a.horas)))],
        horasHorario: uh.get(`F:${nombre}`) ?? 0,
        repetidos: [...new Set(docs.filter((d, i) => docs.indexOf(d) !== i))],
      };
    });
}

/** Asignaciones de varios cursos que no están en una franja. */
export const multiWithoutFranja = (assignments: Rec[]) => assignments.filter((a) => !str(a.franja) && arr(a.cursos).length > 1);

/**
 * Reparte electivos en `n` franjas simultáneas sin repetir docente en una misma franja: de más a menos horas,
 * cada electivo va a la franja con menos opciones donde su docente no esté; si no cabe, se abre otra franja.
 * Devuelve el nombre de franja de cada asignación («Electivo 1», «Electivo 2»…).
 */
export function distributeElectives(items: { id: string; docente_id?: unknown; horas?: unknown }[], n = 3): Map<string, string> {
  const slots = Array.from({ length: Math.max(1, n) }, () => ({ docs: new Set<string>(), count: 0 }));
  const out = new Map<string, string>();
  const sorted = [...items].sort((a, b) => num(b.horas) - num(a.horas) || String(a.id).localeCompare(String(b.id)));
  for (const e of sorted) {
    const doc = str(e.docente_id);
    let best = -1;
    slots.forEach((s, i) => {
      if (doc && s.docs.has(doc)) return;
      if (best === -1 || s.count < slots[best]!.count) best = i;
    });
    if (best === -1) {
      slots.push({ docs: new Set(), count: 0 });
      best = slots.length - 1;
    }
    if (doc) slots[best]!.docs.add(doc);
    slots[best]!.count++;
    out.set(String(e.id), `Electivo ${best + 1}`);
  }
  return out;
}

/** Electivos de 6 h (Electivo 1, 2, 3…) que reorganiza «7 + 7 + 7». */
export const longElectives = (assignments: Rec[]) => assignments.filter((a) => a.asignatura === 'ele' && num(a.horas) >= 4);

/* ───────────────────────── PIE (decreto 170) ───────────────────────── */

export interface PieRow {
  curso: Curso;
  data: PieCurso;
  activo: boolean;
  jec: boolean;
  neet: number;
  neep: number;
  base: number;
  baseRegla: number;
  hNeet: number;
  hNeetRegla: number;
  /** Horas requeridas (cronológicas): base + NEEP × horas por NEEP. */
  req: number;
  hN: number;
  hP: number;
  /** Horas pedagógicas del docente diferencial. */
  ped: number;
  crono: number;
  /** Contrato según la tabla 65/35 (`null` si ninguno alcanza). */
  contrato: number | null;
  /** Horas cronológicas de otros profesionales. */
  prof: number;
  asigs: Rec[];
  asignadas: number;
}

const has = (v: unknown) => v !== undefined && v !== null && v !== '';

/** Una fila de la hoja «PIE»: el curso con JEC usa la base y las horas por NEET de JEC. */
export function pieRow(curso: Curso, p: PlanConfig, assignments: Rec[]): PieRow {
  const d = p.pie.cursos[curso.id] ?? {};
  const r = p.pie_reglas;
  const tbl = tablaOf(p);
  const jec = typeof d.jec === 'boolean' ? d.jec : curso.jornada === 'jec' || curso.jornada === 'parv';
  const activo = d.activo !== false;
  const neet = num(d.neet);
  const neep = num(d.neep);
  const baseRegla = jec ? r.base_jec : r.base_sin_jec;
  const hNeetRegla = jec ? r.neet_jec : r.neet_sin_jec;
  const base = has(d.base) ? num(d.base) : baseRegla;
  const hNeet = has(d.h_neet) ? num(d.h_neet) : hNeetRegla;
  const req = activo ? base + neep * r.por_neep : 0;
  const hN = activo ? hNeet : 0;
  const hP = activo ? neep * r.por_neep : 0;
  const ped = hN + hP;
  const crono = (ped * 45) / 60;
  const asigs = assignments.filter((a) => a.asignatura === 'pie' && arr(a.cursos).includes(curso.id));
  return { curso, data: d, activo, jec, neet, neep, base, baseRegla, hNeet, hNeetRegla, req, hN, hP, ped, crono, contrato: ped ? contratoDeAula(ped, tbl) : 0, prof: activo ? req - crono : 0, asigs, asignadas: asigs.reduce((s, a) => s + num(a.horas), 0) };
}

export interface PieTotals {
  rows: PieRow[];
  neet: number;
  neep: number;
  req: number;
  ped: number;
  crono: number;
  contrato: number;
  /** Contrato más las horas de coordinación. */
  contratoTotal: number;
  prof: number;
  asignadas: number;
  overrides: boolean;
}

export function pieTotals(p: PlanConfig, assignments: Rec[]): PieTotals {
  const rows = p.cursos.map((c) => pieRow(c, p, assignments));
  const t = (f: (r: PieRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  const contrato = t((r) => r.contrato ?? 0);
  return {
    rows,
    neet: t((r) => r.neet),
    neep: t((r) => r.neep),
    req: t((r) => r.req),
    ped: t((r) => r.ped),
    crono: t((r) => r.crono),
    contrato,
    contratoTotal: contrato + p.pie.coord.horas,
    prof: t((r) => r.prof),
    asignadas: t((r) => r.asignadas),
    overrides: Object.values(p.pie.cursos).some((d) => has(d.base) || has(d.h_neet)),
  };
}

/** Lo que mostraba la hoja «PIE sin JEC»: cuántas horas bajan si los cursos con JEC quedaran sin JEC. */
export function pieWithoutJec(p: PlanConfig, totals: PieTotals): { cursos: number; req: number; ped: number; contrato: number } | null {
  const conJec = totals.rows.filter((r) => r.activo && r.jec);
  if (!conJec.length) return null;
  const tbl = tablaOf(p);
  const r = p.pie_reglas;
  const sin = conJec.map((f) => {
    const ped = r.neet_sin_jec + f.hP;
    return { ped, contrato: contratoDeAula(ped, tbl) ?? 0 };
  });
  return {
    cursos: conJec.length,
    req: conJec.length * (r.base_jec - r.base_sin_jec),
    ped: conJec.reduce((s, f) => s + f.ped, 0) - sin.reduce((s, x) => s + x.ped, 0),
    contrato: conJec.reduce((s, f) => s + (f.contrato ?? 0), 0) - sin.reduce((s, x) => s + x.contrato, 0),
  };
}

export interface PieLoad {
  teacher: Rec;
  asigs: Rec[];
  aula: number;
  coordH: number;
  /** Contrato necesario (aula según la tabla 65/35 + coordinación); `null` si excede. */
  necesario: number | null;
  excede: boolean;
  tit: number;
  cta: number;
  otras: number;
  dif: number | null;
}

const isPieTeacher = (t: Rec) => norm(str(t.depto)) === 'pie';

/** Carga de cada docente PIE (hoja «Carga PIE»): cursos atendidos, horas de aula y contrato necesario. */
export function pieLoads(p: PlanConfig, teachers: Rec[], assignments: Rec[]): PieLoad[] {
  const tbl = tablaOf(p);
  const by = new Map<string, Rec[]>();
  for (const a of assignments) if (a.asignatura === 'pie' && str(a.docente_id) && num(a.horas) > 0) by.set(str(a.docente_id), [...(by.get(str(a.docente_id)) ?? []), a]);
  for (const t of teachers) if (isPieTeacher(t) && !by.has(t.id)) by.set(t.id, []);
  const order = new Map(p.cursos.map((c) => [c.id, c.orden]));
  const first = (a: Rec) => order.get(arr(a.cursos)[0] ?? '') ?? 999;
  return [...by.entries()]
    .map(([id, asigs]) => {
      const teacher = teachers.find((t) => t.id === id) ?? ({ id, rev: 0, nombre: '' } as Rec);
      const aula = asigs.reduce((s, a) => s + num(a.horas), 0);
      const coordH = p.pie.coord.docente === id ? p.pie.coord.horas : 0;
      const cAula = aula ? contratoDeAula(aula, tbl) : 0;
      const excede = cAula === null;
      const h = hoursOf(teacher);
      const necesario = excede ? null : (cAula ?? 0) + coordH;
      return { teacher, asigs: asigs.slice().sort((a, b) => first(a) - first(b)), aula, coordH, necesario, excede, tit: h.pie_tit, cta: h.pie_cta, otras: contractTotal(teacher) - h.pie_tit - h.pie_cta, dif: necesario === null ? null : h.pie_tit + h.pie_cta - necesario };
    })
    .sort((a, b) => str(a.teacher.nombre).localeCompare(str(b.teacher.nombre), 'es'));
}

/** Docentes de otras asignaturas con horas PIE en su contrato (no figuran en la carga PIE). */
export function otherPieTeachers(loads: PieLoad[], teachers: Rec[]): Rec[] {
  const ids = new Set(loads.map((l) => l.teacher.id));
  return teachers.filter((t) => !ids.has(t.id) && contractByType(t, 'PIE') > 0).sort((a, b) => str(a.nombre).localeCompare(str(b.nombre), 'es'));
}

/* ───────────────────────── Vincular con la plataforma ───────────────────────── */

/**
 * Propone la cuenta de la plataforma de cada docente sin vincular: su primer nombre y su primer apellido deben
 * aparecer en el nombre del docente, y la cuenta no puede calzar con otro docente ni estar ya vinculada.
 */
export function proposeUserLinks(teachers: Rec[], users: Rec[]): { teacherId: string; userId: string }[] {
  const tokens = (s: string) => new Set(norm(s).split(/[\s-]+/).filter(Boolean));
  const taken = new Set(teachers.map((t) => str(t.user_id)).filter(Boolean));
  const cands = new Map<string, string[]>();
  const free = teachers.filter((t) => !str(t.user_id) && t.vacante !== true);
  for (const t of free) {
    const tk = tokens(str(t.nombre));
    const matches = users.filter((u) => {
      if (taken.has(u.id) || u.status === 'inactive') return false;
      const n = norm(str(u.nombres)).split(/\s+/)[0];
      const a = norm(str(u.apellidos)).split(/\s+/)[0];
      return !!n && !!a && tk.has(n) && tk.has(a);
    });
    cands.set(t.id, matches.map((u) => u.id));
  }
  const userCount = new Map<string, number>();
  for (const ids of cands.values()) for (const u of ids) userCount.set(u, (userCount.get(u) ?? 0) + 1);
  return [...cands.entries()].filter(([, ids]) => ids.length === 1 && userCount.get(ids[0]!) === 1).map(([teacherId, ids]) => ({ teacherId, userId: ids[0]! }));
}

export { cronoDeAula, maxAula };
