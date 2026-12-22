import { useEffect, useMemo, useState } from 'react';
import schema from '../../../../../schemas/oa-catalog.json' with { type: 'json' };
import { loadCatalog, type Catalog, type CatEstandar, type CatOa } from '../../lib/catalog';

export const CATALOG_VERSION = (schema as { catalog_version: string }).catalog_version;

export interface CatalogIndex {
  cat: Catalog;
  oa: Map<string, CatOa>;
  std: Map<string, CatEstandar>;
  cursoName: (id: string) => string;
  asigName: (id: string) => string;
  /** Asignaturas con OA en un curso del catálogo. */
  asignaturasDe: (curso: string) => { id: string; nombre: string }[];
  unidadesDe: (curso: string, asignatura: string) => { value: string; label: string }[];
  /** OA vinculados a un estándar SIMCE. */
  oasDeEstandar: (std: string) => CatOa[];
}

export function useCatalog(): { index: CatalogIndex | null; error: string | null } {
  const [cat, setCat] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadCatalog(CATALOG_VERSION).then(
      (c) => alive && setCat(c),
      (e: unknown) => alive && setError(e instanceof Error ? e.message : 'No se pudo cargar el catálogo curricular.'),
    );
    return () => {
      alive = false;
    };
  }, []);
  const index = useMemo<CatalogIndex | null>(() => {
    if (!cat) return null;
    const cursos = new Map(cat.cursos.map((c) => [c.id, c.nombre]));
    const asigs = new Map(cat.asignaturas.map((a) => [a.id, a.nombre]));
    const byStd = new Map<string, CatOa[]>();
    for (const o of cat.oas) for (const e of o.estandares_simce) byStd.set(e.id, [...(byStd.get(e.id) ?? []), o]);
    return {
      cat,
      oa: new Map(cat.oas.map((o) => [o.id, o])),
      std: new Map(cat.estandares_simce.map((s) => [s.id, s])),
      cursoName: (id) => cursos.get(id) ?? id,
      asigName: (id) => asigs.get(id) ?? id,
      asignaturasDe: (curso) =>
        [...new Set(cat.oas.filter((o) => o.curso === curso).map((o) => o.asignatura))]
          .map((id) => ({ id, nombre: asigs.get(id) ?? id }))
          .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
      unidadesDe: (curso, asignatura) =>
        cat.unidades
          .filter((u) => u.curso === curso && u.asignatura === asignatura)
          .map((u) => ({ value: u.unidad, label: u.nombre ? `${u.etiqueta}: ${u.nombre}` : u.etiqueta })),
      oasDeEstandar: (std) => byStd.get(std) ?? [],
    };
  }, [cat]);
  return { index, error };
}
