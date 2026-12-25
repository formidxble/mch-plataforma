/**
 * Reubicaciones y correcciones curriculares del banco (sin interfaz, para poder probarlas).
 * UTP (`material.relocate`) corrige el ciclo, curso, asignatura, unidad u OA de un material, o lo saca del
 * banco («No corresponde» → archivo; «Privacidad PII» → cuarentena). Cada corrección queda en
 * `relocation_log` del propio material, para revisarla y deshacerla desde «Reubicaciones».
 */
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export type RelocationAction = 'reubicar' | 'eliminar' | 'pii';

export const ACTION_LABEL: Record<RelocationAction | 'deshacer' | 'publicar', string> = {
  reubicar: 'Reubicado',
  eliminar: 'No corresponde',
  pii: 'Privacidad PII',
  deshacer: 'Reubicación deshecha',
  publicar: 'Publicado de nuevo',
};

/** Ubicación curricular de un material (lo que cambia al reubicar). */
export interface Place {
  ciclo: string;
  curso: string;
  curso_label: string;
  asignatura: string;
  asignatura_label: string;
  unidad: string;
  unidad_label: string;
  es_electivo: boolean;
  oas: string[];
}

export interface LogEntry {
  at: string;
  by: string;
  action: RelocationAction | 'deshacer' | 'publicar';
  reason: string;
  /** Quién avisó del error (texto libre, opcional; sin datos de estudiantes). */
  reported_by?: string;
  from?: Place;
  to?: Place;
}

export function placeOf(m: Rec): Place {
  return {
    ciclo: s(m.ciclo),
    curso: s(m.curso),
    curso_label: s(m.curso_label),
    asignatura: s(m.asignatura),
    asignatura_label: s(m.asignatura_label),
    unidad: s(m.unidad),
    unidad_label: s(m.unidad_label),
    es_electivo: m.es_electivo === true,
    oas: arr(m.oas),
  };
}

export const samePlace = (a: Place, b: Place) =>
  a.ciclo === b.ciclo && a.curso === b.curso && a.curso_label === b.curso_label && a.asignatura === b.asignatura && a.asignatura_label === b.asignatura_label && a.unidad === b.unidad && a.unidad_label === b.unidad_label && a.oas.join() === b.oas.join();

export function logOf(m: Rec): LogEntry[] {
  return (Array.isArray(m.relocation_log) ? m.relocation_log : []).filter((e): e is LogEntry => Boolean(e) && typeof e === 'object' && typeof (e as LogEntry).at === 'string');
}

const MAX_LOG = 20;

/** Registro del material con una entrada más en su historial (el más reciente primero). */
export function withLog(m: Rec, entry: LogEntry): Rec {
  return { ...m, relocation_log: [entry, ...logOf(m)].slice(0, MAX_LOG) };
}

/** Datos del material reubicado (conserva todo lo demás). */
export function relocated(m: Rec, to: Place, entry: Omit<LogEntry, 'action' | 'from' | 'to'>): Rec {
  const from = placeOf(m);
  return withLog({ ...m, ...to }, { ...entry, action: 'reubicar', from, to });
}

/** Deshace la última reubicación: vuelve a la ubicación anterior. */
export function undone(m: Rec, entry: Omit<LogEntry, 'action' | 'from' | 'to'>): Rec | null {
  const last = logOf(m).find((e) => e.action === 'reubicar' || e.action === 'deshacer');
  if (!last || last.action !== 'reubicar' || !last.from) return null;
  return withLog({ ...m, ...last.from }, { ...entry, action: 'deshacer', from: placeOf(m), to: last.from });
}

export interface RelocationRow {
  material: Rec;
  entry: LogEntry;
}

/** Correcciones registradas en el banco, de la más reciente a la más antigua. */
export function relocationRows(materials: Rec[]): RelocationRow[] {
  const rows: RelocationRow[] = [];
  for (const m of materials) for (const entry of logOf(m)) rows.push({ material: m, entry });
  return rows.sort((a, b) => b.entry.at.localeCompare(a.entry.at));
}

/** Aportes de docentes que esperan la revisión de UTP (conteo del menú). */
export const pendingRelocations = (materials: Rec[]): number => materials.filter((m) => m.status === 'pendiente').length;

/** Texto de la ubicación: «Enseñanza Media → 1° Medio → Biología → Unidad 1». */
export function placeText(p: Place, names: { curso: (k: string) => string; asig: (k: string) => string; unidad: (curso: string, asig: string, u: string) => string }): string {
  const curso = p.curso ? names.curso(p.curso) : p.curso_label;
  const asig = p.asignatura ? names.asig(p.asignatura) : p.asignatura_label;
  const unidad = p.unidad ? names.unidad(p.curso, p.asignatura, p.unidad) : p.unidad_label;
  return [p.ciclo, curso, asig, unidad].filter(Boolean).join(' → ') || 'Sin ubicación';
}
