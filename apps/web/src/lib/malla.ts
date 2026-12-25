/**
 * Malla interactiva de progresión (sin interfaz, para poder probarlo): los OA de una asignatura SIMCE curso a curso,
 * su línea de progresión (la del estándar al que aportan) y qué OA se construyen antes o se proyectan después
 * (los de otros cursos que aportan a los mismos estándares).
 */
import type { Catalog, CatEstandar, CatOa } from './catalog';
import { courseRank, lineOf, type Prueba } from './trayectorias';

export interface MallaColumn {
  curso: string;
  nombre: string;
  oas: CatOa[];
  prueba: Prueba | null;
}

/** Asignaturas del catálogo cuyos OA aportan a los estándares de una asignatura SIMCE (Lectura → Lenguaje…, Lengua…). */
export function catalogSubjects(cat: Catalog, simce: string): Set<string> {
  const ids = new Set(cat.estandares_simce.filter((s) => s.asignatura === simce).map((s) => s.id));
  return new Set(cat.oas.filter((o) => o.estandares_simce.some((e) => ids.has(e.id))).map((o) => o.asignatura));
}

/** Columnas de la malla: cursos con OA vinculados a la asignatura SIMCE (todos sus OA de esas asignaturas). */
export function mallaColumns(cat: Catalog, simce: string, all: Prueba[]): MallaColumn[] {
  const subjects = catalogSubjects(cat, simce);
  const ids = new Set(cat.estandares_simce.filter((s) => s.asignatura === simce).map((s) => s.id));
  const linked = new Set(cat.oas.filter((o) => subjects.has(o.asignatura) && o.estandares_simce.some((e) => ids.has(e.id))).map((o) => o.curso));
  const rank = courseRank(cat);
  return cat.cursos
    .filter((c) => linked.has(c.id))
    .sort((a, b) => rank(a.id) - rank(b.id))
    .map((c) => ({
      curso: c.id,
      nombre: c.nombre,
      oas: cat.oas.filter((o) => o.curso === c.id && subjects.has(o.asignatura)).sort((a, b) => a.numero - b.numero),
      prueba: all.find((p) => p.asignatura === simce && p.curso === c.id) ?? null,
    }));
}

/** Estándares de la asignatura SIMCE a los que aporta un OA. */
export function oaStandards(oa: CatOa, stds: Map<string, CatEstandar>, simce: string): CatEstandar[] {
  return oa.estandares_simce.map((e) => stds.get(e.id)).filter((s): s is CatEstandar => Boolean(s) && s!.asignatura === simce);
}

/** Línea de progresión del OA: la del primer estándar al que aporta (o vacía si no aporta a ninguno). */
export function oaLine(oa: CatOa, stds: Map<string, CatEstandar>, simce: string): string {
  const s = oaStandards(oa, stds, simce)[0];
  return s ? lineOf(s) : '';
}

/** OA de cursos anteriores (base previa) y posteriores (progresión) que comparten estándar con el OA en foco. */
export function relations(columns: MallaColumn[], focus: CatOa, stds: Map<string, CatEstandar>, simce: string): { before: Set<string>; after: Set<string> } {
  const mine = new Set(oaStandards(focus, stds, simce).map((s) => s.id));
  const pos = new Map(columns.map((c, i) => [c.curso, i]));
  const at = pos.get(focus.curso) ?? 0;
  const before = new Set<string>();
  const after = new Set<string>();
  if (!mine.size) return { before, after };
  for (const c of columns)
    for (const o of c.oas) {
      if (o.id === focus.id || !o.estandares_simce.some((e) => mine.has(e.id))) continue;
      const i = pos.get(o.curso) ?? 0;
      if (i < at) before.add(o.id);
      else if (i > at) after.add(o.id);
    }
  return { before, after };
}

/** Cursos de la malla según el alcance: completa, o solo los que aportan a los estándares de una prueba. */
export function scopeColumns(columns: MallaColumn[], prueba: Prueba | null): MallaColumn[] {
  if (!prueba) return columns;
  const ids = new Set(prueba.standards.map((s) => s.id));
  return columns.filter((c) => c.oas.some((o) => o.estandares_simce.some((e) => ids.has(e.id))));
}
