/**
 * Quién puede ver y hacer qué (docs/05). Funciones puras: no tocan la base ni la red.
 * Regla general: si algo no está permitido aquí de forma explícita, se niega.
 */
import catalogo from '../../../schemas/event-catalog.json';

export type Perfil = 'admin' | 'directivo_utp' | 'convivencia' | 'pie' | 'docente' | 'asistente_enfermeria';
export type Confidencialidad = 'normal' | 'area' | 'restricted';

export interface Usuario {
  id: string;
  correo: string;
  nombre: string;
  perfil: Perfil;
  area: string;
  /** Cursos asignados. Solo cuentan para los perfiles con alcance por curso. */
  cursos: string[];
  /** Permisos adicionales, p. ej. `libro.protocolos`. */
  permisos: string[];
  activo: boolean;
  sesionVer: number;
}

export interface Evento {
  id: string;
  rev: number;
  student_id: string;
  course_id: string;
  date: string;
  area: string;
  kind: string;
  confidentiality: Confidencialidad;
  author_id: string;
  author_name: string;
  shared_with: string[];
  details: Record<string, string>;
  created_at: string;
  updated_at: string;
  deleted_at: string;
  delete_reason: string;
}

interface TipoEvento {
  label: string;
  areas: string[];
  defaultConfidentiality: string;
  lockConfidentiality?: boolean;
  requiredFields: string[];
}
const TIPOS = catalogo.studentEvents.kinds as Record<string, TipoEvento>;

const TODO_EL_COLEGIO: Perfil[] = ['admin', 'directivo_utp', 'convivencia'];

export const tipoEvento = (kind: string): TipoEvento | undefined => (Object.hasOwn(TIPOS, kind) ? TIPOS[kind] : undefined);

export function tienePermiso(u: Usuario, permiso: string): boolean {
  if (u.permisos.includes(permiso)) return true;
  // Ser administrador NO da acceso a protocolos: requiere el permiso explícito (docs/05 §2).
  if (permiso === 'libro.protocolos') return u.perfil === 'convivencia';
  return u.perfil === 'admin';
}

export const veTodosLosCursos = (u: Usuario): boolean => TODO_EL_COLEGIO.includes(u.perfil);

export const enSuAlcance = (u: Usuario, curso: string): boolean => veTodosLosCursos(u) || u.cursos.includes(curso);

/** Enfermería y registro rápido: ven la nómina para registrar, pero no abren fichas completas. */
export const soloRegistroRapido = (u: Usuario): boolean => u.perfil === 'asistente_enfermeria';

export interface SeccionesFicha {
  rut: boolean;
  contacto: boolean;
  diagnosticoPie: boolean;
  /** Indicaciones para la sala, sin el diagnóstico. */
  apoyosEnAula: boolean;
  salud: boolean;
}

export function seccionesFicha(u: Usuario, curso: string): SeccionesFicha {
  const alcance = enSuAlcance(u, curso);
  const p = u.perfil;
  return {
    rut: alcance && veTodosLosCursos(u),
    contacto: alcance,
    diagnosticoPie: alcance && (p === 'pie' || p === 'directivo_utp'),
    apoyosEnAula: alcance && !soloRegistroRapido(u),
    salud: alcance && (p === 'asistente_enfermeria' || p === 'convivencia'),
  };
}

/** Lo que no se puede ver se omite por completo: tampoco se informa que existe. */
export function puedeVerEvento(u: Usuario, e: Evento): boolean {
  if (!enSuAlcance(u, e.course_id)) return false;
  if (e.author_id === u.id || e.shared_with.includes(u.id)) return true;
  if (e.confidentiality === 'restricted') return tienePermiso(u, 'libro.protocolos');
  if (soloRegistroRapido(u) || e.confidentiality === 'area') return e.area === u.area;
  return e.confidentiality === 'normal';
}

export function puedeCrearEvento(u: Usuario, kind: string, curso: string): boolean {
  return enSuAlcance(u, curso) && !!tipoEvento(kind)?.areas.includes(u.area);
}

export const tiposQuePuedeCrear = (u: Usuario, curso: string) =>
  Object.entries(TIPOS)
    .filter(([k]) => puedeCrearEvento(u, k, curso))
    .map(([id, t]) => ({ id, nombre: t.label, campos: t.requiredFields, bloqueado: !!t.lockConfidentiality, porDefecto: t.defaultConfidentiality }));

/** Corrige o anula solo quien lo escribió, o UTP/administración si además puede verlo. */
export function puedeModificarEvento(u: Usuario, e: Evento): boolean {
  return puedeVerEvento(u, e) && (e.author_id === u.id || u.perfil === 'admin' || u.perfil === 'directivo_utp');
}

/** El servidor fija el mínimo: se puede pedir más reserva que la del tipo, nunca menos. */
export function confidencialidadFinal(kind: string, pedida: unknown): Confidencialidad {
  const orden: Confidencialidad[] = ['normal', 'area', 'restricted'];
  const base = (tipoEvento(kind)?.defaultConfidentiality ?? 'restricted') as Confidencialidad;
  const p = orden.indexOf(pedida as Confidencialidad);
  return p > orden.indexOf(base) ? (pedida as Confidencialidad) : base;
}
