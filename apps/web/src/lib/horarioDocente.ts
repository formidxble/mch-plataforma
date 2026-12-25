/**
 * Mantenimiento (segunda entrega), sin interfaz para poder probarla: actividades no lectivas, bloques ubicados en
 * los horarios por curso (`staffing_sessions`), horario del docente (clases, actividades, bloques no lectivos y
 * colación), distribución de las no lectivas, entrada y salida por día, y entrega de carga horaria.
 *
 * Todo lo del año vive en `staffing_config` (`actividades`, `establecimiento`, `fet`) y en `staffing_teachers`
 * (`bloques`, `no_disponible`, `fet`), validado por API_CORE 0.9.0.
 */
import { contractByType, contractTotal, fmtN, maxAula, teacherLoad, type HourType } from './dotacion';
import { assignmentText, jornadaOf, summarizeCourses, toMin, fmtMin, type Curso, type PlanConfig, type Unit } from './mantenimiento';
import type { Rec } from './sync';

const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : []);
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const optNum = (v: unknown): number | null => (v === undefined || v === null || v === '' ? null : num(v));

export const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'] as const;
export const DIAS_CORTOS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi'] as const;

/** Minutos como «17:36» (las horas pueden pasar de 24). */
export function fmtHM(min: number): string {
  const m = Math.max(0, Math.round(min));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/* ───────────────────────── Actividades no lectivas ───────────────────────── */

export type ActividadTipo = 'consejo' | 'depto' | 'colab' | 'apoderados' | 'otro';
export const ACTIVIDAD_TIPOS: { value: ActividadTipo; label: string }[] = [
  { value: 'consejo', label: 'Consejo de profesores' },
  { value: 'depto', label: 'Reunión de departamento o ciclo' },
  { value: 'colab', label: 'Trabajo colaborativo PIE' },
  { value: 'apoderados', label: 'Atención de apoderados' },
  { value: 'otro', label: 'Otra actividad' },
];
export const actividadTipoLabel = (t: string) => ACTIVIDAD_TIPOS.find((x) => x.value === t)?.label ?? t;

export interface Actividad {
  id: string;
  titulo: string;
  tipo: ActividadTipo;
  dias: number[];
  ini: string;
  fin: string;
  /** `todos`, `lista` (solo `docentes`), `depto:<nombre>` o `ciclo:<nombre>`. */
  destino: string;
  docentes: string[];
}

export function actividadesOf(cfg: Rec | undefined | null): Actividad[] {
  return list(cfg?.actividades).map((a) => ({
    id: str(a.id),
    titulo: str(a.titulo),
    tipo: (ACTIVIDAD_TIPOS.some((t) => t.value === a.tipo) ? a.tipo : 'otro') as ActividadTipo,
    dias: (Array.isArray(a.dias) ? a.dias : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 4),
    ini: str(a.ini),
    fin: str(a.fin),
    destino: str(a.destino) || 'todos',
    docentes: arr(a.docentes),
  }));
}

/** ¿La actividad le corresponde al docente? (las vacantes solo si se las nombra). */
export function actividadAplica(a: Pick<Actividad, 'destino' | 'docentes'>, t: Rec): boolean {
  if (a.destino === 'todos') return t.vacante !== true;
  if (a.destino === 'lista') return a.docentes.includes(t.id);
  const [kind, ...rest] = a.destino.split(':');
  const value = norm(rest.join(':'));
  if (kind === 'depto') return !!value && norm(str(t.depto)) === value;
  if (kind === 'ciclo') return !!value && norm(str(t.ciclo)) === value;
  return false;
}

export function destinoLabel(a: Pick<Actividad, 'destino' | 'docentes'>): string {
  if (a.destino === 'todos') return 'Todos los docentes';
  if (a.destino === 'lista') return `${a.docentes.length} docente${a.docentes.length === 1 ? '' : 's'}`;
  const [kind, ...rest] = a.destino.split(':');
  return `${kind === 'depto' ? 'Departamento' : 'Ciclo'}: ${rest.join(':')}`;
}

export const diasLabel = (dias: number[]) => (dias.length === 5 ? 'Lunes a viernes' : dias.map((d) => DIAS[d]).join(', '));

/* ───────────────────────── Datos del establecimiento ───────────────────────── */

export interface Establecimiento {
  nombre: string;
  rbd: string;
  comuna: string;
  base_no_lectivas: 'sr' | 'total';
  recreo_min: number;
  prep_pct: number;
  firma1: string;
  firma2: string;
  texto_entrega: string;
}

export const DEFAULT_ESTABLECIMIENTO: Establecimiento = {
  nombre: 'Colegio Marina de Chile',
  rbd: '4531',
  comuna: 'Concepción',
  base_no_lectivas: 'sr',
  recreo_min: 4.737,
  prep_pct: 40,
  firma1: 'Jefe/a de UTP',
  firma2: 'Director/a',
  texto_entrega:
    'Se informa la distribución de su carga horaria para el año escolar {anio}, conforme a la dotación docente aprobada. Ante cualquier observación, comuníquese con la Unidad Técnico Pedagógica dentro de los 5 días hábiles siguientes a esta entrega.',
};

export function establecimientoOf(cfg: Rec | undefined | null): Establecimiento {
  const e = isObj(cfg?.establecimiento) ? (cfg!.establecimiento as Record<string, unknown>) : {};
  const d = DEFAULT_ESTABLECIMIENTO;
  const s = (k: keyof Establecimiento) => (str(e[k]).trim() ? str(e[k]) : (d[k] as string));
  return {
    nombre: s('nombre'),
    rbd: s('rbd'),
    comuna: s('comuna'),
    base_no_lectivas: e.base_no_lectivas === 'total' ? 'total' : 'sr',
    recreo_min: optNum(e.recreo_min) ?? d.recreo_min,
    prep_pct: optNum(e.prep_pct) ?? d.prep_pct,
    firma1: s('firma1'),
    firma2: s('firma2'),
    texto_entrega: s('texto_entrega'),
  };
}

/* ───────────────────────── Parámetros para FET ───────────────────────── */

export interface FetReglas {
  ventanas: number | null;
  bloques_dia: number | null;
  repartir: number;
  cambios_sede: number | null;
  cursos_sin_ventanas: boolean;
  salas: boolean;
}
export const DEFAULT_FET: FetReglas = {
  ventanas: 6,
  bloques_dia: 8,
  repartir: 95,
  cambios_sede: 1,
  cursos_sin_ventanas: true,
  salas: true,
};

export function fetOf(cfg: Rec | undefined | null): FetReglas {
  if (!isObj(cfg?.fet)) return { ...DEFAULT_FET };
  const f = cfg!.fet as Record<string, unknown>;
  return {
    ventanas: optNum(f.ventanas),
    bloques_dia: optNum(f.bloques_dia),
    repartir: optNum(f.repartir) ?? 95,
    cambios_sede: optNum(f.cambios_sede),
    cursos_sin_ventanas: f.cursos_sin_ventanas !== false,
    salas: f.salas !== false,
  };
}

/* ───────────────────────── Bloques del docente ───────────────────────── */

export type BloqueTipo = 'NOLECT' | 'COLAB' | 'COLACION' | 'OTRO';
export const BLOQUE_TIPOS: { value: BloqueTipo; label: string }[] = [
  { value: 'NOLECT', label: 'Preparación de la enseñanza' },
  { value: 'COLAB', label: 'Trabajo colaborativo' },
  { value: 'COLACION', label: 'Colación' },
  { value: 'OTRO', label: 'Otra actividad no lectiva' },
];
export const bloqueTipoLabel = (t: string) => BLOQUE_TIPOS.find((x) => x.value === t)?.label ?? t;

export interface TeacherBlock {
  id: string;
  dia: number;
  ini: string;
  fin: string;
  tipo: BloqueTipo;
  titulo: string;
  sala: string;
}
export interface NoDisponible {
  dia: number;
  ini: string;
  fin: string;
  motivo: string;
}

export function teacherBlocks(t: Rec | undefined): TeacherBlock[] {
  return list(t?.bloques).map((b) => ({
    id: str(b.id),
    dia: num(b.dia),
    ini: str(b.ini),
    fin: str(b.fin),
    tipo: (BLOQUE_TIPOS.some((x) => x.value === b.tipo) ? b.tipo : 'NOLECT') as BloqueTipo,
    titulo: str(b.titulo),
    sala: str(b.sala),
  }));
}
export function noDisponible(t: Rec | undefined): NoDisponible[] {
  return list(t?.no_disponible).map((b) => ({
    dia: num(b.dia),
    ini: str(b.ini),
    fin: str(b.fin),
    motivo: str(b.motivo),
  }));
}

/* ───────────────────────── Bloques ubicados (horarios por curso) ───────────────────────── */

export interface Sesion {
  id: string;
  rev: number;
  unidad: string;
  dia: number;
  p: number;
  len: number;
  fijo: boolean;
}

export function sessionsOf(rows: Rec[], anio: number): Sesion[] {
  return rows
    .filter((r) => Number(r.anio) === anio)
    .map((r) => ({
      id: r.id,
      rev: r.rev,
      unidad: str(r.unidad),
      dia: num(r.dia),
      p: num(r.p),
      len: Math.max(1, num(r.len) || 1),
      fijo: r.fijo === true,
    }));
}

/** Inicio y término (minutos) de un bloque ubicado, según la jornada del primer curso de su unidad. */
export function sessionInterval(s: Pick<Sesion, 'p' | 'len'>, unit: Pick<Unit, 'cursos'> | undefined, plan: PlanConfig): { ini: number; fin: number } | null {
  const curso = plan.cursos.find((c) => c.id === unit?.cursos[0]);
  if (!curso) return null;
  const per = jornadaOf(plan, curso.jornada)?.periodos ?? [];
  const a = per[s.p];
  const b = per[s.p + s.len - 1] ?? a;
  return a && b ? { ini: toMin(a[0]), fin: toMin(b[1]) } : null;
}

/* ───────────────────────── Horario del docente ───────────────────────── */

export interface DocItem {
  dia: number;
  ini: number;
  fin: number;
  /** Primera línea (cursos o actividad) y segunda (asignatura o tramo). */
  titulo: string;
  detalle: string;
  sala: string;
  tipo: 'clase' | 'actividad' | 'bloqueo' | BloqueTipo;
  bloqueId?: string;
  actividadId?: string;
}

export interface ScheduleCtx {
  plan: PlanConfig;
  units: Unit[];
  sessions: Sesion[];
  actividades: Actividad[];
}

export function horarioDocente(t: Rec, ctx: ScheduleCtx): DocItem[] {
  const out: DocItem[] = [];
  const unitByKey = new Map(ctx.units.map((u) => [u.key, u]));
  const subj = new Map(ctx.plan.asignaturas.map((a) => [a.id, a]));
  const room = (id: string) => ctx.plan.espacios.find((e) => e.id === id)?.nombre ?? '';
  for (const s of ctx.sessions) {
    const u = unitByKey.get(s.unidad);
    if (!u || !u.docentes.includes(t.id)) continue;
    const iv = sessionInterval(s, u, ctx.plan);
    if (!iv) continue;
    const mine = u.miembros.filter((m) => m.docente_id === t.id);
    const cursos = [...new Set(mine.flatMap((m) => arr(m.cursos)))];
    const asig = [...new Set(mine.map((m) => str(m.nombre) || subj.get(str(m.asignatura))?.corto || str(m.asignatura)))].join(' / ');
    const sala =
      mine
        .map((m) => room(str(m.espacio)))
        .filter(Boolean)
        .join(', ') || (cursos.length === 1 ? room(ctx.plan.cursos.find((c) => c.id === cursos[0])?.sala ?? '') : '');
    out.push({
      dia: s.dia,
      ...iv,
      titulo: summarizeCourses(cursos, ctx.plan.cursos),
      detalle: u.franja ? `${u.franja}${asig ? `: ${asig}` : ''}` : asig,
      sala,
      tipo: 'clase',
    });
  }
  for (const a of ctx.actividades) {
    if (!actividadAplica(a, t)) continue;
    for (const dia of a.dias)
      out.push({
        dia,
        ini: toMin(a.ini),
        fin: toMin(a.fin),
        titulo: a.titulo,
        detalle: `${a.ini} – ${a.fin}`,
        sala: '',
        tipo: 'actividad',
        actividadId: a.id,
      });
  }
  for (const b of teacherBlocks(t))
    out.push({
      dia: b.dia,
      ini: toMin(b.ini),
      fin: toMin(b.fin),
      titulo: b.titulo || bloqueTipoLabel(b.tipo),
      detalle: `${b.ini} – ${b.fin}`,
      sala: room(b.sala),
      tipo: b.tipo,
      bloqueId: b.id,
    });
  for (const n of noDisponible(t))
    out.push({
      dia: n.dia,
      ini: toMin(n.ini),
      fin: toMin(n.fin),
      titulo: n.motivo || 'No disponible',
      detalle: `${n.ini} – ${n.fin}`,
      sala: '',
      tipo: 'bloqueo',
    });
  return out.sort((a, b) => a.dia - b.dia || a.ini - b.ini || a.fin - b.fin);
}

/** Filas de la grilla semanal: cada tramo distinto (inicio–término) es una fila. */
export interface WeekCell {
  items: DocItem[];
  span: number;
}

/**
 * Grilla semanal por franjas: corta el día en cada inicio y término de bloque; cada bloque (o grupo de bloques que
 * se topan el mismo día) ocupa una celda que abarca sus franjas (`span`). `null` marca una franja ya cubierta por la
 * celda de arriba. Las franjas en que no hay nada ningún día se omiten.
 */
export function weekRows(items: DocItem[]): { ini: number; fin: number; cells: (WeekCell | null)[] }[] {
  const clusters = DIAS.map((_, d) => {
    const out: { ini: number; fin: number; items: DocItem[] }[] = [];
    for (const i of items.filter((x) => x.dia === d).sort((a, b) => a.ini - b.ini || a.fin - b.fin)) {
      const last = out[out.length - 1];
      if (last && i.ini < last.fin) {
        last.items.push(i);
        last.fin = Math.max(last.fin, i.fin);
      } else out.push({ ini: i.ini, fin: i.fin, items: [i] });
    }
    return out;
  });
  const all = clusters.flat();
  const cuts = [...new Set(all.flatMap((c) => [c.ini, c.fin]))].sort((a, b) => a - b);
  const bands = cuts
    .slice(0, -1)
    .map((ini, k) => ({ ini, fin: cuts[k + 1]! }))
    .filter((b) => all.some((c) => c.ini <= b.ini && c.fin >= b.fin));
  return bands.map((b) => ({
    ...b,
    cells: clusters.map((cs) => {
      const c = cs.find((x) => x.ini <= b.ini && x.fin >= b.fin);
      if (!c) return { items: [], span: 1 };
      if (c.ini !== b.ini) return null;
      return {
        items: c.items,
        span: bands.filter((x) => x.ini >= c.ini && x.fin <= c.fin).length,
      };
    }),
  }));
}

export interface NoLectivas {
  base: number;
  aulaPed: number;
  clasesMin: number;
  recreoMin: number;
  prepMin: number;
  colabMin: number;
}

/** Formato «Horarios de docentes»: de la base se descuentan clases (× 45 min) y recreos; el resto se reparte. */
export function noLectivas(t: Rec, assignments: Rec[], est: Establecimiento, tbl?: Record<string, number>): NoLectivas {
  const load = teacherLoad(t, assignments, tbl);
  const base = est.base_no_lectivas === 'total' ? contractTotal(t) : contractByType(t, 'SR');
  const clasesMin = load.aula * 45;
  const recreoMin = load.aula * est.recreo_min;
  const resto = Math.max(0, base * 60 - clasesMin - recreoMin);
  const prepMin = (resto * est.prep_pct) / 100;
  return {
    base,
    aulaPed: load.aula,
    clasesMin,
    recreoMin,
    prepMin,
    colabMin: resto - prepMin,
  };
}

export interface DiaJornada {
  entrada: number;
  salida: number;
  colacion: number;
  trabajadas: number;
}

/** Entrada, salida, colación y horas trabajadas por día (sin contar los «no disponible»). */
export function resumenJornada(items: DocItem[]): {
  dias: (DiaJornada | null)[];
  colacion: number;
  trabajadas: number;
} {
  const dias = DIAS.map((_, d) => {
    const xs = items.filter((i) => i.dia === d && i.tipo !== 'bloqueo');
    if (!xs.length) return null;
    const entrada = Math.min(...xs.map((i) => i.ini));
    const salida = Math.max(...xs.map((i) => i.fin));
    const colacion = xs.filter((i) => i.tipo === 'COLACION').reduce((t, i) => t + (i.fin - i.ini), 0);
    return {
      entrada,
      salida,
      colacion,
      trabajadas: Math.max(0, salida - entrada - colacion),
    };
  });
  return {
    dias,
    colacion: dias.reduce((t, x) => t + (x?.colacion ?? 0), 0),
    trabajadas: dias.reduce((t, x) => t + (x?.trabajadas ?? 0), 0),
  };
}

/** Bloques pedagógicos de clase ubicados en el horario del docente. */
export const placedClassHours = (items: DocItem[], plan: PlanConfig) => {
  const dur = new Map(plan.jornadas.flatMap((j) => j.periodos.map((p) => [toMin(p[0]), toMin(p[1]) - toMin(p[0])] as const)));
  return items.filter((i) => i.tipo === 'clase').reduce((t, i) => t + Math.max(1, Math.round((i.fin - i.ini) / (dur.get(i.ini) || 45))), 0);
};

/**
 * Propone colación y bloques no lectivos: 30 min de colación (13:30–14:00) los días con actividad antes y después,
 * y luego bloques de la jornada libres para preparación y colaboración hasta cubrir lo que falta, partiendo por los
 * huecos entre clases. Solo usa los días en que el docente ya viene.
 */
export function autocompletarNoLectivas(items: DocItem[], nl: NoLectivas, existing: TeacherBlock[], plan: PlanConfig, newId: () => string): TeacherBlock[] {
  const added: TeacherBlock[] = [];
  const busy = (dia: number, ini: number, fin: number) =>
    items.some((x) => x.dia === dia && x.ini < fin && ini < x.fin) || added.some((x) => x.dia === dia && toMin(x.ini) < fin && ini < toMin(x.fin));
  const COL_INI = 13 * 60 + 30;
  const COL_FIN = 14 * 60;
  for (let dia = 0; dia < 5; dia++) {
    const xs = items.filter((x) => x.dia === dia && x.tipo !== 'bloqueo');
    if (xs.some((x) => x.ini < COL_INI) && xs.some((x) => x.fin > COL_FIN) && !xs.some((x) => x.tipo === 'COLACION') && !busy(dia, COL_INI, COL_FIN)) {
      added.push({
        id: newId(),
        dia,
        ini: fmtMin(COL_INI),
        fin: fmtMin(COL_FIN),
        tipo: 'COLACION',
        titulo: 'Colación',
        sala: '',
      });
    }
  }
  const dur = (b: TeacherBlock) => toMin(b.fin) - toMin(b.ini);
  const meetings = items.filter((x) => x.tipo === 'actividad').reduce((t, x) => t + (x.fin - x.ini), 0);
  let prep = Math.round(nl.prepMin - existing.filter((b) => b.tipo === 'NOLECT').reduce((t, b) => t + dur(b), 0));
  let colab = Math.round(nl.colabMin - meetings - existing.filter((b) => b.tipo === 'COLAB').reduce((t, b) => t + dur(b), 0));
  const slots = [...new Map(plan.jornadas.flatMap((j) => j.periodos).map((p) => [`${p[0]}-${p[1]}`, { ini: toMin(p[0]), fin: toMin(p[1]) }])).values()].sort((a, b) => a.ini - b.ini);
  for (let dia = 0; dia < 5 && (prep >= 30 || colab >= 30); dia++) {
    const xs = items.filter((x) => x.dia === dia && x.tipo !== 'bloqueo');
    if (!xs.length) continue;
    const first = Math.min(...xs.map((x) => x.ini));
    const last = Math.max(...xs.map((x) => x.fin));
    const inside = (s: { ini: number; fin: number }) => (s.ini >= first && s.fin <= last ? 0 : 1);
    const cand = slots
      .filter((s) => !busy(dia, s.ini, s.fin))
      .sort((a, b) => inside(a) - inside(b) || Math.min(Math.abs(a.ini - last), Math.abs(a.fin - first)) - Math.min(Math.abs(b.ini - last), Math.abs(b.fin - first)));
    for (const s of cand) {
      if (busy(dia, s.ini, s.fin)) continue;
      const tipo: BloqueTipo | null = prep >= 30 ? 'NOLECT' : colab >= 30 ? 'COLAB' : null;
      if (!tipo) break;
      added.push({
        id: newId(),
        dia,
        ini: fmtMin(s.ini),
        fin: fmtMin(s.fin),
        tipo,
        titulo: tipo === 'NOLECT' ? 'Preparación' : 'Colaboración',
        sala: '',
      });
      if (tipo === 'NOLECT') prep -= s.fin - s.ini;
      else colab -= s.fin - s.ini;
    }
  }
  return added;
}

/* ───────────────────────── Entrega de carga ───────────────────────── */

const TALLERES = new Set(['ta1', 'ta2', 'ta3']);

/** Asignación sin el nombre del taller («Taller 1» en vez de «Taller 1: Robótica»). */
export const sinNombreTaller = (a: Rec, ocultar: boolean): Rec => (ocultar && TALLERES.has(str(a.asignatura)) ? { ...a, nombre: '' } : a);

export interface LineaLectiva {
  curso: string;
  asignatura: string;
  horas: number;
  tipo: HourType;
}

/** Horas lectivas del docente para la entrega: curso, asignatura (con el nombre del taller si corresponde) y horas. */
export function lineasLectivas(t: Rec, assignments: Rec[], plan: PlanConfig, ocultarTalleres: boolean): LineaLectiva[] {
  const order = new Map(plan.cursos.map((c) => [c.id, c.orden]));
  const subjOrder = new Map(plan.asignaturas.map((s, i) => [s.id, i]));
  const first = (a: Rec) => order.get(arr(a.cursos)[0] ?? '') ?? 999;
  return assignments
    .filter((a) => a.docente_id === t.id && num(a.horas) > 0)
    .sort((a, b) => first(a) - first(b) || (subjOrder.get(str(a.asignatura)) ?? 99) - (subjOrder.get(str(b.asignatura)) ?? 99))
    .map((a0) => {
      const a = sinNombreTaller(a0, ocultarTalleres);
      const ids = arr(a.cursos);
      const names = ids.map((id) => plan.cursos.find((c) => c.id === id)?.nombre ?? id);
      const asig = plan.asignaturas.find((s) => s.id === a.asignatura)?.nombre ?? str(a.asignatura);
      return {
        curso: names.length > 3 ? `${names.length} cursos (${str(a.franja) || 'grupo'})` : names.join(', '),
        asignatura: `${asig}${str(a.nombre) ? `: ${str(a.nombre)}` : ''}`,
        horas: num(a.horas),
        tipo: (['SR', 'SEP', 'PIE'].includes(str(a.tipo)) ? a.tipo : 'SR') as HourType,
      };
    });
}

export interface FilaConsolidada {
  teacher: Rec;
  jefatura: string[];
  contrato: number;
  max: number;
  aula: number;
  crono: number;
  dif: number;
  asignacion: string[];
  otras: string;
}

/** Planilla consolidada: una fila por docente con contrato, máximo de aula (65/35), horas y asignaciones. */
export function planillaConsolidada(
  teachers: Rec[],
  assignments: Rec[],
  plan: PlanConfig,
  tbl: Record<string, number>,
  jefaturas: (id: string) => string[],
  ocultarTalleres: boolean,
): FilaConsolidada[] {
  const order = new Map(plan.cursos.map((c) => [c.id, c.orden]));
  const first = (a: Rec) => order.get(arr(a.cursos)[0] ?? '') ?? 999;
  return teachers.map((t) => {
    const l = teacherLoad(t, assignments, tbl);
    const max = maxAula(l.contrato, tbl);
    return {
      teacher: t,
      jefatura: jefaturas(t.id),
      contrato: l.contrato,
      max,
      aula: l.aula,
      crono: Math.round(l.crono * 10) / 10,
      dif: max - l.aula,
      asignacion: l.assignments
        .slice()
        .sort((a, b) => first(a) - first(b))
        .map((a) => assignmentText(sinNombreTaller(a, ocultarTalleres), plan.cursos, plan.asignaturas)),
      otras: str(t.otras),
    };
  });
}

/** Texto de entrega con el año en lugar de `{anio}`. */
export const textoEntrega = (est: Establecimiento, anio: number) => est.texto_entrega.replace(/\{anio\}/g, String(anio));

/** Jefaturas del docente: cursos donde hace Orientación o figura como jefe a mano. */
export function jefaturasDe(teacherId: string, cursos: Curso[], assignments: Rec[]): string[] {
  return cursos
    .filter((c) => {
      const ori = assignments.find((a) => a.asignatura === 'ori' && str(a.docente_id) && arr(a.cursos).includes(c.id));
      return ori ? ori.docente_id === teacherId : c.jefe === teacherId;
    })
    .map((c) => c.nombre);
}

export { fmtN };
