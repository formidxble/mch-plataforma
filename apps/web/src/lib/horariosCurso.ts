/**
 * Horarios por curso y ocupación de espacios (Mantenimiento), sin interfaz para poder probarla: grilla de cada curso,
 * disponibilidad de un bloque (con el motivo cuando no cabe), choques, generación automática, «bloques sin clases» y
 * uso de salas. Los bloques ubicados se guardan en `staffing_sessions` (API_CORE 0.9.0); `p` es el bloque en la
 * jornada del primer curso de la unidad y los choques se comparan por hora real, porque hay varias jornadas.
 */
import type { Rec } from './sync';
import { courseUnitHours, jornadaOf, toMin, type Curso, type Espacio, type Periodo, type PlanConfig, type Unit } from './mantenimiento';
import { actividadAplica, noDisponible, sessionInterval, type Actividad, type DocItem, type FetReglas, type Sesion } from './horarioDocente';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export interface Tramo {
  ini: number;
  fin: number;
}
export interface NuevoBloque {
  unidad: string;
  dia: number;
  p: number;
  len: number;
}
export type Bloque = NuevoBloque & Pick<Sesion, 'id' | 'rev' | 'fijo'>;

export interface HorarioCtx {
  plan: PlanConfig;
  units: Unit[];
  sessions: Bloque[];
  teachers: Rec[];
  actividades: Actividad[];
  codes: Map<string, string>;
  fet: FetReglas;
}

export const slotKey = (dia: number, p: number) => `${dia}-${p}`;
const overlap = (a: Tramo, b: Tramo) => a.ini < b.fin && b.ini < a.fin;
const tramo = (p: Periodo): Tramo => ({ ini: toMin(p[0]), fin: toMin(p[1]) });

export const periodsOf = (plan: PlanConfig, curso: Curso | undefined): Periodo[] => (curso ? (jornadaOf(plan, curso.jornada)?.periodos ?? []) : []);

/** Los bloques `p … p+len-1` existen y van seguidos (sin recreo entre ellos). */
export function contiguous(per: Periodo[], p: number, len: number): boolean {
  for (let k = p; k < p + len; k++) if (!per[k] || (k > p && per[k - 1]![1] !== per[k]![0])) return false;
  return true;
}
const maxRun = (per: Periodo[]) => {
  let best = 0;
  for (let p = 0; p < per.length; p++) for (let n = 1; contiguous(per, p, n); n++) best = Math.max(best, n);
  return best;
};

/* ───────────────────────── Índice de unidades y salas ───────────────────────── */

/**
 * Salas que usa una unidad: el `espacio` de sus asignaciones; si no tiene, un recinto del tipo que pide la asignatura
 * (gimnasio, laboratorio…), de preferencia en la sede del curso, y para clases en aula la sala de cada curso.
 */
export function unitRooms(unit: Unit, plan: PlanConfig): string[] {
  const own = [...new Set(unit.miembros.map((a) => str(a.espacio)).filter(Boolean))];
  if (own.length) return own;
  const tipo = plan.asignaturas.find((x) => x.id === str(unit.miembros[0]?.asignatura))?.sala || 'aula';
  const rooms = new Set<string>();
  for (const cid of unit.cursos) {
    const sala = plan.cursos.find((c) => c.id === cid)?.sala ?? '';
    const recintos = tipo === 'aula' ? [] : plan.espacios.filter((e) => e.tipo === tipo);
    const sede = plan.espacios.find((e) => e.id === sala)?.sede;
    const pick = (recintos.find((e) => e.sede === sede) ?? recintos[0])?.id ?? sala;
    if (pick) rooms.add(pick);
  }
  return [...rooms];
}

interface Indice {
  plan: PlanConfig;
  units: Map<string, Unit>;
  rooms: Map<string, string[]>;
}
const indices = new WeakMap<Unit[], Indice>();
/** Unidades y salas por clave (se calculan una vez por lista de unidades: la generación consulta miles de veces). */
function indice(units: Unit[], plan: PlanConfig): Indice {
  const hit = indices.get(units);
  if (hit?.plan === plan) return hit;
  const x: Indice = { plan, units: new Map(units.map((u) => [u.key, u])), rooms: new Map(units.map((u) => [u.key, unitRooms(u, plan)])) };
  indices.set(units, x);
  return x;
}

export function placedByUnit(sessions: Pick<Bloque, 'unidad' | 'len'>[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of sessions) m.set(s.unidad, (m.get(s.unidad) ?? 0) + s.len);
  return m;
}

/* ───────────────────────── Disponibilidad y choques ───────────────────────── */

export type Nivel = 'ok' | 'mismo' | 'no';
export interface Disponibilidad {
  nivel: Nivel;
  motivo: string;
}
const no = (motivo: string): Disponibilidad => ({ nivel: 'no', motivo });

/**
 * ¿Puede ir la unidad el día `dia` desde el bloque `p` por `len` bloques? Revisa jornada, recreos, bloques sin clases,
 * curso, docente, sala, «no disponible» y actividades no lectivas. `ignore` excluye un bloque (el que se mueve).
 */
export function disponibilidad(unit: Unit, dia: number, p: number, len: number, ctx: HorarioCtx, ignore?: string): Disponibilidad {
  const { plan } = ctx;
  const ix = indice(ctx.units, plan);
  const cursos = unit.cursos.map((id) => plan.cursos.find((c) => c.id === id)).filter((c): c is Curso => !!c);
  const base = cursos[0];
  if (!base) return no('La asignación no tiene un curso del año.');
  const per = periodsOf(plan, base);
  if (p < 0 || p + len > per.length) return no(`Queda fuera de la jornada de ${base.nombre}.`);
  if (!contiguous(per, p, len)) return no('El bloque cruzaría un recreo.');
  const mine: Tramo = { ini: toMin(per[p]![0]), fin: toMin(per[p + len - 1]![1]) };
  for (const c of cursos) {
    const suyos = periodsOf(plan, c).map((x, k) => ({ k, t: tramo(x) }));
    const usa = suyos.filter((x) => overlap(x.t, mine));
    if (!usa.length || usa[0]!.t.ini > mine.ini || usa[usa.length - 1]!.t.fin < mine.fin) return no(`Queda fuera de la jornada de ${c.nombre}.`);
    if (usa.some((x) => c.sin_clases.includes(slotKey(dia, x.k)))) return no(`${c.nombre} no tiene clases en ese bloque.`);
  }

  const mismaHora: Unit[] = [];
  let mismoDia = false;
  for (const s of ctx.sessions) {
    if (s.dia !== dia || s.id === ignore) continue;
    const u = ix.units.get(s.unidad);
    if (!u) continue;
    if (u.key === unit.key) mismoDia = true;
    const o = sessionInterval(s, u, plan);
    if (o && overlap(o, mine)) mismaHora.push(u);
  }
  for (const u of mismaHora) {
    const c = cursos.find((x) => u.cursos.includes(x.id));
    if (c) return no(`${c.nombre} ya tiene ${u.etiqueta} a esa hora.`);
  }
  for (const d of unit.docentes) {
    const t = ctx.teachers.find((x) => x.id === d);
    const quien = ctx.codes.get(d) || str(t?.nombre) || 'El docente';
    const u = mismaHora.find((x) => x.docentes.includes(d));
    if (u) return no(`${quien} ya tiene ${u.etiqueta} a esa hora (${u.cursos.map((id) => plan.cursos.find((c) => c.id === id)?.nombre ?? id).join(', ')}).`);
    if (!t) continue;
    const nd = noDisponible(t).find((x) => x.dia === dia && overlap({ ini: toMin(x.ini), fin: toMin(x.fin) }, mine));
    if (nd) return no(`${quien} no está disponible${nd.motivo ? `: ${nd.motivo}` : ''}.`);
    const a = ctx.actividades.find((x) => x.dias.includes(dia) && overlap({ ini: toMin(x.ini), fin: toMin(x.fin) }, mine) && actividadAplica(x, t));
    if (a) return no(`${quien} tiene «${a.titulo}» a esa hora.`);
  }
  if (ctx.fet.salas)
    for (const r of ix.rooms.get(unit.key) ?? unitRooms(unit, plan)) {
      const uso = mismaHora.filter((u) => ix.rooms.get(u.key)?.includes(r));
      const esp = plan.espacios.find((e) => e.id === r);
      if (uso.length >= Math.max(1, esp?.capacidad ?? 1)) return no(`${esp?.nombre ?? r} está ocupada a esa hora (${uso[0]!.etiqueta}).`);
    }
  return mismoDia ? { nivel: 'mismo', motivo: 'Disponible, pero ya hay un bloque de esa asignatura ese día.' } : { nivel: 'ok', motivo: 'Disponible.' };
}

/** Bloques ya ubicados que no podrían ir donde están (id → motivo). */
export function choques(ctx: HorarioCtx): Map<string, string> {
  const ix = indice(ctx.units, ctx.plan);
  const out = new Map<string, string>();
  for (const s of ctx.sessions) {
    const u = ix.units.get(s.unidad);
    if (!u) continue;
    const d = disponibilidad(u, s.dia, s.p, s.len, ctx, s.id);
    if (d.nivel === 'no') out.set(s.id, d.motivo);
  }
  return out;
}

/* ───────────────────────── Generación ───────────────────────── */

/** Bloques en que se reparten `horas` de una unidad: el bloque preferido de la asignatura, si cabe entre recreos. */
export function piecesOf(unit: Unit, plan: PlanConfig, horas: number): number[] {
  const per = periodsOf(plan, plan.cursos.find((c) => c.id === unit.cursos[0]));
  const pref = plan.asignaturas.find((x) => x.id === str(unit.miembros[0]?.asignatura))?.bloque || 2;
  const n = Math.max(1, Math.min(pref, maxRun(per)));
  const out: number[] = [];
  for (let h = Math.round(horas); h > 0; h -= n) out.push(Math.min(n, h));
  return out;
}

export interface Generado {
  nuevos: NuevoBloque[];
  sinUbicar: { unidad: string; horas: number }[];
}

/**
 * Generación automática (voraz): ubica lo que falta de cada unidad sin mover lo ya ubicado, primero lo más difícil (más
 * cursos y docentes, más horas), en días distintos cuando se puede y respetando el máximo de bloques y días por
 * docente. Si un bloque doble no cabe, lo parte. `cursos` limita a las unidades de esos cursos.
 */
export function generarHorario(ctx: HorarioCtx, cursos?: string[]): Generado {
  const sessions = [...ctx.sessions];
  const work: HorarioCtx = { ...ctx, sessions };
  const ix = indice(ctx.units, ctx.plan);
  const placed = placedByUnit(sessions);
  const limites = new Map(ctx.teachers.map((t) => [t.id, reglasDocente(t)]));
  const units = ctx.units
    .filter((u) => (!cursos || u.cursos.some((c) => cursos.includes(c))) && u.horas > (placed.get(u.key) ?? 0))
    .sort((a, b) => b.cursos.length + b.docentes.length - a.cursos.length - a.docentes.length || b.horas - a.horas || a.key.localeCompare(b.key));
  const nuevos: NuevoBloque[] = [];
  const sinUbicar: Generado['sinUbicar'] = [];

  const docenteOk = (u: Unit, dia: number, len: number) =>
    u.docentes.every((d) => {
      const suyos = sessions.filter((s) => ix.units.get(s.unidad)?.docentes.includes(d));
      const max = limites.get(d)?.bloques_dia ?? ctx.fet.bloques_dia;
      if (max !== null && suyos.filter((s) => s.dia === dia).reduce((n, s) => n + s.len, 0) + len > max) return false;
      const dias = new Set(suyos.map((s) => s.dia));
      return dias.has(dia) || dias.size < (limites.get(d)?.dias_max ?? 5);
    });
  const ubicar = (u: Unit, len: number): boolean => {
    const n = periodsOf(ctx.plan, ctx.plan.cursos.find((c) => c.id === u.cursos[0])).length;
    const carga = [0, 0, 0, 0, 0];
    const propios = new Set<number>();
    for (const s of sessions) {
      if (s.unidad === u.key) propios.add(s.dia);
      if (ix.units.get(s.unidad)?.cursos.some((c) => u.cursos.includes(c))) carga[s.dia]! += s.len;
    }
    const dias = [0, 1, 2, 3, 4].filter((d) => docenteOk(u, d, len)).sort((a, b) => Number(propios.has(a)) - Number(propios.has(b)) || carga[a]! - carga[b]! || a - b);
    for (const dia of dias)
      for (let p = 0; p + len <= n; p++) {
        if (disponibilidad(u, dia, p, len, work).nivel === 'no') continue;
        const b = { unidad: u.key, dia, p, len };
        nuevos.push(b);
        sessions.push({ id: `nuevo-${nuevos.length}`, rev: 0, ...b, fijo: false });
        return true;
      }
    return false;
  };
  for (const u of units) {
    let faltan = 0;
    for (const len of piecesOf(u, ctx.plan, u.horas - (placed.get(u.key) ?? 0))) {
      if (ubicar(u, len)) continue;
      if (len === 1) faltan++;
      else for (let k = 0; k < len; k++) if (!ubicar(u, 1)) faltan++;
    }
    if (faltan) sinUbicar.push({ unidad: u.key, horas: faltan });
  }
  return { nuevos, sinUbicar };
}

export interface ReglasDocente {
  dias_max: number | null;
  bloques_dia: number | null;
  ventanas: number | null;
}
/** Condiciones propias del docente para el horario (vacío = regla general). */
export function reglasDocente(t: Rec | undefined): ReglasDocente {
  const f = (t?.fet && typeof t.fet === 'object' ? t.fet : {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' ? v : null);
  return { dias_max: n(f.dias_max), bloques_dia: n(f.bloques_dia), ventanas: n(f.ventanas) };
}

export interface CambioSesiones {
  borrar: Bloque[];
  /** Bloques vigentes que cambian de lugar (conservan su id). */
  mover: { de: Bloque; a: NuevoBloque }[];
  crear: NuevoBloque[];
}
/**
 * Diferencia mínima para que lo vigente (`actual`) quede como `meta`. Repetirla tras un corte solo devuelve lo que falta.
 */
export function diffSesiones(actual: Bloque[], meta: NuevoBloque[]): CambioSesiones {
  const k = (b: NuevoBloque) => `${b.unidad}|${b.dia}|${b.p}|${b.len}`;
  const libres = [...actual];
  const faltan = meta.filter((m) => {
    const i = libres.findIndex((s) => k(s) === k(m));
    if (i >= 0) libres.splice(i, 1);
    return i < 0;
  });
  const mover: CambioSesiones['mover'] = [];
  const crear = faltan.filter((m) => {
    const i = libres.findIndex((s) => s.unidad === m.unidad);
    if (i >= 0) mover.push({ de: libres.splice(i, 1)[0]!, a: m });
    return i < 0;
  });
  return { borrar: libres, mover, crear };
}

/** Asignación cuyo resultado externo no se aplica completo por sus bloques fijados. */
export interface DiferenciaResultado {
  unit: Unit;
  omitidos: NuevoBloque[];
  /** Horas de la asignación que quedan sin ubicar. */
  faltan: number;
}
export interface PlanResultado {
  /** Bloques vigentes no fijados que se reemplazan. */
  actual: Bloque[];
  meta: NuevoBloque[];
  /** Bloques del resultado que quedan en el horario (los de `meta` y los que ya estaban fijados igual). */
  quedan: number;
  diferencias: DiferenciaResultado[];
}
/**
 * Cómo aplicar un resultado externo (FET) sobre lo vigente. Los bloques fijados mandan, aunque se hayan fijado después de
 * exportar: no se aplica un bloque que se cruce con uno fijado de su asignación, y lo fijado más lo aplicado no supera sus
 * horas (redondeadas, como al exportar). Depende solo del resultado y de lo fijado: repetirlo tras un corte da lo mismo.
 */
export function planResultado(vigentes: Bloque[], bloques: NuevoBloque[], units: Unit[]): PlanResultado {
  const por = new Map(units.map((u) => [u.key, u]));
  const out: PlanResultado = { actual: [], meta: [], quedan: 0, diferencias: [] };
  for (const key of new Set(bloques.map((b) => b.unidad))) {
    const unit = por.get(key);
    if (!unit) continue;
    const suyos = vigentes.filter((s) => s.unidad === key);
    const fijos = suyos.filter((s) => s.fijo);
    out.actual.push(...suyos.filter((s) => !s.fijo));
    const cruza = (b: NuevoBloque) => fijos.some((f) => f.dia === b.dia && f.p < b.p + b.len && b.p < f.p + f.len);
    const cubierto = (b: NuevoBloque) => Array.from({ length: b.len }, (_, k) => b.p + k).every((p) => fijos.some((f) => f.dia === b.dia && f.p <= p && p < f.p + f.len));
    const propios = bloques.filter((b) => b.unidad === key);
    const iguales = propios.filter(cubierto);
    const libres = propios.filter((b) => !cruza(b));
    const horasFijas = fijos.reduce((n, f) => n + f.len, 0);
    const cupo = Math.max(0, Math.round(unit.horas) - horasFijas);
    // La combinación que más horas completa sin pasarse; a igualdad, deja fuera los del mismo día que un bloque fijado.
    const enDiaFijo = (b: NuevoBloque) => Number(fijos.some((f) => f.dia === b.dia));
    const suma = new Map<number, NuevoBloque[]>([[0, []]]);
    for (const b of [...libres].sort((x, y) => enDiaFijo(x) - enDiaFijo(y)))
      for (const [h, xs] of [...suma]) if (h + b.len <= cupo && !suma.has(h + b.len)) suma.set(h + b.len, [...xs, b]);
    const horas = Math.max(...suma.keys());
    const van = new Set(suma.get(horas));
    out.meta.push(...libres.filter((b) => van.has(b)));
    out.quedan += van.size + iguales.length;
    const omitidos = propios.filter((b) => !van.has(b) && !iguales.includes(b));
    if (omitidos.length) out.diferencias.push({ unit, omitidos, faltan: cupo - horas });
  }
  return out;
}

/* ───────────────────────── Grilla del curso ───────────────────────── */

export interface CeldaCurso {
  s: Bloque;
  unit: Unit;
  first: boolean;
}
/** Bloques ubicados del curso por celda `día-bloque` de su jornada (varios si hay un choque). */
export function courseCells(curso: Curso, ctx: Pick<HorarioCtx, 'plan' | 'units' | 'sessions'>): Map<string, CeldaCurso[]> {
  const ix = indice(ctx.units, ctx.plan);
  const per = periodsOf(ctx.plan, curso).map(tramo);
  const m = new Map<string, CeldaCurso[]>();
  for (const s of ctx.sessions) {
    const unit = ix.units.get(s.unidad);
    const o = unit?.cursos.includes(curso.id) ? sessionInterval(s, unit, ctx.plan) : null;
    if (!unit || !o) continue;
    let first = true;
    per.forEach((t, p) => {
      if (!overlap(t, o)) return;
      const key = slotKey(s.dia, p);
      m.set(key, [...(m.get(key) ?? []), { s, unit, first }]);
      first = false;
    });
  }
  return m;
}

/**
 * «Calcular sin clases»: si la jornada tiene más bloques que horas de clase, marca los últimos de la semana, desde el
 * viernes hacia atrás. No toca los bloques `ocupados`.
 */
export function calcularSinClases(curso: Curso, plan: PlanConfig, units: Unit[], ocupados: Set<string> = new Set()): string[] {
  const n = periodsOf(plan, curso).length;
  let libres = n * 5 - courseUnitHours(units, curso.id);
  const out: string[] = [];
  for (let p = n - 1; p >= 0; p--)
    for (let d = 4; d >= 0 && libres > 0; d--) {
      if (ocupados.has(slotKey(d, p))) continue;
      out.push(slotKey(d, p));
      libres--;
    }
  return out.sort();
}

/* ───────────────────────── Ocupación de espacios ───────────────────────── */

type OcupacionCtx = Pick<HorarioCtx, 'plan' | 'units' | 'sessions' | 'codes'>;

/** Bloques de un espacio en la semana (para la grilla por franjas). */
export function ocupacion(espacio: string, ctx: OcupacionCtx): DocItem[] {
  const ix = indice(ctx.units, ctx.plan);
  return ctx.sessions.flatMap((s): DocItem[] => {
    const u = ix.units.get(s.unidad);
    const iv = u && ix.rooms.get(u.key)?.includes(espacio) ? sessionInterval(s, u, ctx.plan) : null;
    if (!u || !iv) return [];
    const docentes = u.docentes.map((d) => ctx.codes.get(d) ?? '').filter(Boolean).join(', ');
    return [{ dia: s.dia, ...iv, titulo: u.cursos.map((c) => ctx.plan.cursos.find((x) => x.id === c)?.nombre ?? c).join(', '), detalle: [u.etiqueta, docentes].filter(Boolean).join(' · '), sala: '', tipo: 'clase' }];
  });
}

export interface FilaEspacio {
  espacio: Espacio;
  sede: string;
  cursos: string[];
  porDia: number[];
  total: number;
}
/** Cursos que tienen cada espacio como sala y horas pedagógicas de uso por día. */
export function resumenEspacios(ctx: OcupacionCtx): FilaEspacio[] {
  const ix = indice(ctx.units, ctx.plan);
  const uso = new Map(ctx.plan.espacios.map((e) => [e.id, [0, 0, 0, 0, 0]]));
  for (const s of ctx.sessions) for (const r of ix.rooms.get(s.unidad) ?? []) if (uso.has(r)) uso.get(r)![s.dia]! += s.len;
  return ctx.plan.espacios.map((espacio) => {
    const porDia = uso.get(espacio.id)!;
    return { espacio, sede: ctx.plan.sedes.find((x) => x.id === espacio.sede)?.nombre ?? espacio.sede, cursos: ctx.plan.cursos.filter((c) => c.sala === espacio.id).map((c) => c.nombre), porDia, total: porDia.reduce((a, b) => a + b, 0) };
  });
}
