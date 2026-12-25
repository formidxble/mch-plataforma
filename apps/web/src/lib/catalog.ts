/**
 * Catálogo curricular oficial (Bases Curriculares MINEDUC + Estándares de Aprendizaje SIMCE).
 * Es de solo lectura: se genera con `scripts/catalogo/importar-catalogo.ts` y se sirve como JSON
 * estático versionado (`public/catalogo/oa-catalog.json`), que se descarga solo al abrir Material.
 */

export type Vinculo = 'directo' | 'progresion' | 'indirecto';

export interface CatCurso {
  /** `1b`…`8b`, `1m`, `2m`, `3m`, `4m`, `3m4m` (Formación General común) o `hc` (electivos HC). */
  id: string;
  nombre: string;
  /** Niveles del colegio a los que aplica (p. ej. `3m4m` → `3m` y `4m`). */
  niveles: string[];
}

export interface CatAsignatura {
  id: string;
  nombre: string;
}

export interface CatUnidad {
  curso: string;
  asignatura: string;
  /** `1`…`7`, `<eje>-<n>` (p. ej. `fisica-2` en Ciencias de 1° y 2° medio), `transversal` o `general`. */
  unidad: string;
  /** «Unidad 2», «Física · Unidad 2», «Transversal (todas las unidades)», «General». */
  etiqueta: string;
  /** Título de la unidad en el programa de estudio, si existe. */
  nombre?: string;
}

export interface CatOa {
  id: string;
  codigo: string;
  numero: number;
  curso: string;
  asignatura: string;
  eje: string;
  descripcion: string;
  unidades: string[];
  estandares_simce: { id: string; vinculo: Vinculo }[];
}

export interface CatEstandar {
  id: string;
  codigo: string;
  documento: string;
  asignatura: string;
  curso: string;
  tramo: string;
  eje: string;
  tema: string;
  nivel_minimo: string;
  puntaje_elemental: string;
  puntaje_adecuado: string;
  descriptor_elemental: string;
  descriptor_adecuado: string;
  descriptor_sobre_adecuado: string;
}

export interface Catalog {
  catalog_version: string;
  fuente: string;
  actualizado: string;
  cursos: CatCurso[];
  asignaturas: CatAsignatura[];
  unidades: CatUnidad[];
  oas: CatOa[];
  estandares_simce: CatEstandar[];
}

export const VINCULO_LABEL: Record<Vinculo, string> = {
  directo: 'Directo',
  progresion: 'Progresión a Directo',
  indirecto: 'Indirecto',
};

/** Nivel curricular de un curso del colegio: `crs_1ba` / «1° Básico A» → `1b`; `crs_pk` → `pk`. */
export function nivelDeCurso(idOrName: string): string {
  const s = idOrName.trim().toLowerCase();
  const byId = /^crs_(pk|k|[1-8]b|[1-4]m)[a-z]?$/.exec(s);
  if (byId) return byId[1]!;
  const n = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (n.startsWith('pre')) return 'pk';
  if (n.startsWith('kinder')) return 'k';
  const m = /^([1-8])\s*°?\s*(basico|medio)/.exec(n);
  if (!m) return '';
  return `${m[1]}${m[2] === 'basico' ? 'b' : 'm'}`;
}

/** Cursos del catálogo que aplican a un nivel del colegio (`3m` → `3m`, `3m4m`, `hc`). */
export function cursosDeNivel(cat: Catalog, nivel: string): CatCurso[] {
  return cat.cursos.filter((c) => c.id === nivel || c.niveles.includes(nivel));
}

export function oasDe(cat: Catalog, curso: string, asignatura: string, unidad = ''): CatOa[] {
  return cat.oas.filter((o) => o.curso === curso && o.asignatura === asignatura && (!unidad || o.unidades.includes(unidad)));
}

let pending: Promise<Catalog> | null = null;

/** Descarga única por sesión; el navegador la guarda en caché por la versión en la URL. */
export function loadCatalog(version: string, fetcher: typeof fetch = fetch): Promise<Catalog> {
  pending ??= fetcher(`./catalogo/oa-catalog.json?v=${encodeURIComponent(version)}`).then((r) => {
    if (!r.ok) throw new Error(`No se pudo cargar el catálogo curricular (${r.status}).`);
    return r.json() as Promise<Catalog>;
  });
  pending.catch(() => (pending = null));
  return pending;
}
