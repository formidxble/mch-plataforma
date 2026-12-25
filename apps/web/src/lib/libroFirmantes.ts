/**
 * Firmantes por función (`libro_config` `lcf_firmantes`): quién firma cartas, actas, planes e informes.
 * Formato: `funciones: { [funcion]: [{ user_id?, nombre, cargo?, course_ids[] }] }`. Sin `course_ids`, firma para todo el
 * colegio; con cursos, solo para esos (y tiene prioridad sobre quien firma para todo el colegio).
 */
import type { Rec } from './sync';

export interface FuncionFirma {
  id: string;
  label: string;
  /** Rótulo bajo la firma cuando la persona no tiene un cargo propio. */
  cargo: string;
  /** Lo habitual: una persona para todo el colegio, o varias según el curso. */
  ambito: 'colegio' | 'cursos';
}

export const FUNCIONES_FIRMA: FuncionFirma[] = [
  { id: 'direccion', label: 'Dirección', cargo: 'Director(a)', ambito: 'colegio' },
  { id: 'utp', label: 'Jefatura técnico-pedagógica (UTP)', cargo: 'Jefe(a) de UTP', ambito: 'colegio' },
  { id: 'convivencia', label: 'Coordinación de convivencia educativa', cargo: 'Coordinador(a) de convivencia educativa', ambito: 'colegio' },
  { id: 'orientacion', label: 'Orientación', cargo: 'Orientador(a)', ambito: 'colegio' },
  { id: 'pie', label: 'Coordinación PIE', cargo: 'Coordinador(a) PIE', ambito: 'colegio' },
  { id: 'inspectoria', label: 'Inspectoría', cargo: 'Inspector(a)', ambito: 'cursos' },
  { id: 'coordinacion_ciclo', label: 'Coordinación de ciclo', cargo: 'Coordinador(a) de ciclo', ambito: 'cursos' },
  { id: 'psicologia', label: 'Psicología', cargo: 'Psicólogo(a)', ambito: 'cursos' },
  { id: 'trabajo_social', label: 'Trabajo social', cargo: 'Trabajador(a) social', ambito: 'cursos' },
];

export interface Firmante {
  user_id: string;
  nombre: string;
  cargo: string;
}
export interface FirmanteAsignado extends Firmante {
  course_ids: string[];
}

const s = (v: unknown) => (typeof v === 'string' ? v : '');
/** Nombres de función de la plataforma anterior. */
const ANTERIORES: Record<string, string> = { directora: 'direccion', inspector: 'inspectoria', coordinador: 'coordinacion_ciclo' };

/** Todo lo asignado, por función. `config` es el registro `lcf_firmantes` o la lista completa de `libro_config`. */
export function firmantesPorFuncion(config: Rec | Rec[] | undefined): Record<string, FirmanteAsignado[]> {
  const rec = Array.isArray(config) ? config.find((r) => r.id === 'lcf_firmantes') : config;
  const raw = rec?.funciones && typeof rec.funciones === 'object' ? (rec.funciones as Record<string, unknown>) : {};
  const out: Record<string, FirmanteAsignado[]> = {};
  for (const [f, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const id = ANTERIORES[f] ?? f;
    out[id] = [...(out[id] ?? []), ...(list as Record<string, unknown>[])
      .filter((x) => x && typeof x === 'object')
      .map((x) => ({ user_id: s(x.user_id), nombre: s(x.nombre), cargo: s(x.cargo), course_ids: Array.isArray(x.course_ids) ? x.course_ids.filter((c): c is string => typeof c === 'string') : [] }))
      // Con cursos pero sin persona: grupo ya definido que falta completar en Configuración.
      .filter((x) => x.nombre || x.user_id || x.course_ids.length)];
  }
  return out;
}

/**
 * Personas que firman por una función en un curso: las asignadas a ese curso o, si no hay, las de todo el colegio.
 * Vacío si nadie está asignado (la línea de firma queda en blanco para completarla a mano).
 */
export function firmantesDe(config: Rec | Rec[] | undefined, courseId: string, funcion: string): Firmante[] {
  const list = (firmantesPorFuncion(config)[funcion] ?? []).filter((x) => x.nombre || x.user_id);
  const delCurso = courseId ? list.filter((x) => x.course_ids.includes(courseId)) : [];
  const elegidos = delCurso.length ? delCurso : list.filter((x) => x.course_ids.length === 0);
  const cargo = FUNCIONES_FIRMA.find((f) => f.id === funcion)?.cargo ?? '';
  return elegidos.map((x) => ({ user_id: x.user_id, nombre: x.nombre, cargo: x.cargo || cargo }));
}
