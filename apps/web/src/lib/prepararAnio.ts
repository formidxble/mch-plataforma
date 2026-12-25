/**
 * Preparar el año nuevo (Datos y nóminas → «Preparar año»), sin interfaz para poder probarla: semanas lectivas desde
 * las fechas que ingresa el colegio, y copia de actividades permanentes y tareas PME desde el libro anterior.
 * Los ids son estables (el del original o el del lunes de la semana): repetirlo no duplica nada.
 */
import { addDays, isoWeekday, mondayOf } from './dates';
import { ownFields } from './horarios';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/* ───────────────────────── Semanas lectivas ───────────────────────── */

export interface Receso {
  desde: string;
  hasta: string;
  nombre: string;
}
export interface FechasAnio {
  inicio: string;
  termino: string;
  /** Primer día del segundo semestre. */
  semestre2: string;
  recesos: Receso[];
}
export interface Semana {
  inicio: string;
  fin: string;
  tipo: 'lectiva' | 'receso';
  semestre: 1 | 2;
  etiqueta: string;
}

/** `wk_<AAAA>_<NN>` con el número de semana del lunes dentro del año: no cambia si se corrigen las fechas. */
export function semanaId(monday: string): string {
  const day = Math.round((Date.parse(`${monday}T12:00:00Z`) - Date.parse(`${monday.slice(0, 4)}-01-01T12:00:00Z`)) / 86_400_000);
  return `wk_${monday.slice(0, 4)}_${String(Math.floor(day / 7) + 1).padStart(2, '0')}`;
}

/** Problemas de las fechas ingresadas (vacío: se pueden usar). */
export function erroresFechas(f: FechasAnio, anio: number): string[] {
  const out: string[] = [];
  const en = (d: string) => DATE.test(d) && d.startsWith(`${anio}-`);
  if (!en(f.inicio)) out.push(`Indique el primer día de clases de ${anio}.`);
  if (!en(f.termino)) out.push(`Indique el último día de clases de ${anio}.`);
  if (out.length) return out;
  if (f.termino <= f.inicio) out.push('El último día de clases debe ser posterior al primero.');
  if (!en(f.semestre2)) out.push('Indique el primer día del segundo semestre.');
  else if (f.semestre2 <= f.inicio || f.semestre2 >= f.termino) out.push('El segundo semestre debe empezar dentro del año lectivo.');
  for (const [i, r] of f.recesos.entries()) {
    const name = r.nombre.trim() || `Receso ${i + 1}`;
    if (!DATE.test(r.desde) || !DATE.test(r.hasta)) out.push(`${name}: indique desde y hasta.`);
    else if (r.hasta < r.desde) out.push(`${name}: «hasta» debe ser igual o posterior a «desde».`);
    else if (r.hasta < f.inicio || r.desde > f.termino) out.push(`${name}: queda fuera del año lectivo.`);
  }
  return out;
}

/** Una semana es receso si todos sus días de clases (dentro del año lectivo) caen en uno; si no, es lectiva. */
export function semanasDe(f: FechasAnio): Semana[] {
  const out: Semana[] = [];
  for (let monday = mondayOf(f.inicio); monday <= f.termino; monday = addDays(monday, 7)) {
    const days = [0, 1, 2, 3, 4].map((i) => addDays(monday, i)).filter((d) => d >= f.inicio && d <= f.termino);
    if (!days.length) continue;
    const receso = f.recesos.find((r) => days.some((d) => r.desde <= d && d <= r.hasta));
    const todo = days.every((d) => f.recesos.some((r) => r.desde <= d && d <= r.hasta));
    out.push({ inicio: monday, fin: addDays(monday, 4), tipo: todo ? 'receso' : 'lectiva', semestre: addDays(monday, 4) >= f.semestre2 ? 2 : 1, etiqueta: todo ? receso?.nombre.trim() || 'Receso' : '' });
  }
  return out;
}

/** Fechas que ya están guardadas, para corregirlas sin volver a escribirlas. */
export function fechasDe(weeks: Rec[]): FechasAnio {
  const list = weeks.filter((w) => DATE.test(s(w.inicio))).sort((a, b) => s(a.inicio).localeCompare(s(b.inicio)));
  const recesos: Receso[] = [];
  for (const w of list) {
    if (s(w.tipo).toLowerCase() === 'lectiva') continue;
    const last = recesos[recesos.length - 1];
    if (last && last.nombre === s(w.etiqueta) && addDays(last.hasta, 3) === s(w.inicio)) last.hasta = s(w.fin);
    else recesos.push({ desde: s(w.inicio), hasta: s(w.fin), nombre: s(w.etiqueta) });
  }
  return { inicio: s(list[0]?.inicio), termino: s(list[list.length - 1]?.fin), semestre2: s(list.find((w) => Number(w.semestre) === 2)?.inicio), recesos };
}

export interface PlanSemanas {
  semanas: Semana[];
  crear: MutateOp[];
  cambiar: MutateOp[];
  /** Semanas guardadas que quedan fuera de las fechas nuevas. */
  quitar: MutateOp[];
  iguales: number;
}
/** Diferencia con lo guardado: la semana se reconoce por su lunes, así que una creada a mano se corrige, no se repite. */
export function planSemanas(f: FechasAnio, actuales: Rec[]): PlanSemanas {
  const semanas = semanasDe(f);
  const byMonday = new Map(actuales.filter((w) => DATE.test(s(w.inicio))).map((w) => [mondayOf(s(w.inicio)), w]));
  const plan: PlanSemanas = { semanas, crear: [], cambiar: [], quitar: [], iguales: 0 };
  for (const w of semanas) {
    const cur = byMonday.get(w.inicio);
    byMonday.delete(w.inicio);
    if (!cur) {
      plan.crear.push({ table: 'school_weeks', op: 'upsert', id: semanaId(w.inicio), expectedRev: 0, data: { ...w } });
      continue;
    }
    // Se respeta la etiqueta escrita a mano mientras la semana siga siendo del mismo tipo.
    const etiqueta = s(cur.tipo).toLowerCase() === w.tipo && s(cur.etiqueta) ? s(cur.etiqueta) : w.etiqueta;
    if (s(cur.tipo).toLowerCase() === w.tipo && Number(cur.semestre) === w.semestre && s(cur.etiqueta) === etiqueta) plan.iguales++;
    else plan.cambiar.push({ table: 'school_weeks', op: 'upsert', id: cur.id, expectedRev: cur.rev, data: { ...ownFields(cur), tipo: w.tipo, semestre: w.semestre, etiqueta } });
  }
  plan.quitar = [...byMonday.values()].map((w) => ({ table: 'school_weeks', op: 'delete', id: w.id, expectedRev: w.rev }));
  return plan;
}

/* ───────────────────────── Actividades permanentes ───────────────────────── */

/** Seguía haciéndose al terminar el año (sin término, o con término en diciembre): se propone copiarla. */
export const vigenteAlCierre = (m: Rec, origen: number): boolean => !s(m.valid_to) || s(m.valid_to) >= `${origen}-12-01`;

export interface OpcionesCopia {
  origen: number;
  /** Vigencia en el año nuevo; vacío: todas las semanas lectivas. */
  desde: string;
  hasta: string;
  /** Espacios que existen hoy: si el de la actividad ya no está, se copia sin lugar. */
  espacios: Set<string>;
}
/** Las fechas de vigencia y las semanas suspendidas son del año anterior: no se copian. */
export function copiarPermanente(m: Rec, o: OpcionesCopia): MutateOp {
  const space = s(m.space_id);
  return {
    table: 'weekly_matrix',
    op: 'upsert',
    id: m.id,
    expectedRev: 0,
    data: { ...ownFields(m), space_id: o.espacios.has(space) ? space : '', valid_from: o.desde, valid_to: o.hasta, excluded_dates: [], libro_origen: o.origen },
  };
}

/* ───────────────────────── PME ───────────────────────── */

/** Tareas del año nuevo que se planificaron en el libro anterior, con sus proyectos, que todavía no están en el activo. */
export function pmePendiente(origen: { projects: Rec[]; tasks: Rec[] }, activo: { projects: Rec[]; tasks: Rec[] }, anio: number, libroOrigen: number): { tareas: number; ops: MutateOp[] } {
  const has = (list: Rec[], id: string) => list.some((x) => x.id === id);
  const tasks = origen.tasks.filter((t) => s(t.date_start).startsWith(`${anio}-`) && !has(activo.tasks, t.id));
  const ids = new Set(tasks.map((t) => s(t.project_id)));
  const projects = origen.projects.filter((p) => ids.has(p.id) && !has(activo.projects, p.id));
  const copy = (table: string) => (r: Rec): MutateOp => ({ table, op: 'upsert', id: r.id, expectedRev: 0, data: { ...ownFields(r), libro_origen: libroOrigen } });
  return { tareas: tasks.length, ops: [...projects.map(copy('pme_projects')), ...tasks.map(copy('pme_tasks'))] };
}

/** Día de la semana de la fecha, para avisar si el primer día de clases no es hábil. */
export const esFinDeSemana = (d: string): boolean => DATE.test(d) && isoWeekday(d) > 5;
