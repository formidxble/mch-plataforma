/**
 * Navegación por rol (solo presentación: el servidor vuelve a verificar cada permiso).
 * `admin` tiene todos los permisos salvo `libro.protocolos`, igual que `hasPerm` en el servidor.
 */
import type { SessionUser } from './session';

export function can(u: Pick<SessionUser, 'role' | 'perms'>, perm: string): boolean {
  return u.role === 'admin' || u.perms.includes(perm);
}

export function canAny(u: Pick<SessionUser, 'role' | 'perms'>, perms: string[]): boolean {
  return perms.some((p) => can(u, p));
}

export interface NavItem {
  path: string;
  label: string;
  group: 'Gestión' | 'Libro' | 'Material' | 'Administración';
  /** Palabras extra para la búsqueda rápida (Ctrl+K). */
  keywords?: string;
  visible: (u: SessionUser) => boolean;
}

const all = () => true;

export const NAV: NavItem[] = [
  { path: '/hoy', label: 'Mi día', group: 'Gestión', keywords: 'inicio hoy horario bloques', visible: all },
  { path: '/semana', label: 'Semana', group: 'Gestión', keywords: 'calendario semanal agenda', visible: all },
  { path: '/permisos', label: 'Permisos y licencias', group: 'Gestión', keywords: 'ausencia solicitud administrativo licencia material', visible: all },
  { path: '/coberturas', label: 'Coberturas', group: 'Gestión', keywords: 'reemplazos ausencias', visible: (u) => can(u, 'core.gestion_edit') },
  { path: '/espacios', label: 'Espacios', group: 'Gestión', keywords: 'salas reservas laboratorio', visible: all },
  { path: '/pme', label: 'PME', group: 'Gestión', keywords: 'proyectos gantt tareas', visible: (u) => canAny(u, ['core.pme_view', 'core.pme_edit']) },
  { path: '/cursos', label: 'Cursos', group: 'Libro', keywords: 'estudiantes fichas paneo reuniones', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events', 'libro.quick_only']) },
  { path: '/acuerdos', label: 'Acuerdos', group: 'Libro', keywords: 'compromisos seguimiento fechas', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/banco', label: 'Banco de material', group: 'Material', keywords: 'guías recursos drive archivos', visible: (u) => can(u, 'material.view') },
  { path: '/planificador', label: 'Planificador', group: 'Material', keywords: 'unidades clases oa planificación', visible: (u) => canAny(u, ['material.plan_edit', 'material.relocate']) },
  { path: '/admin/usuarios', label: 'Usuarios y permisos', group: 'Administración', keywords: 'rbac roles reemplazos', visible: (u) => can(u, 'core.users') },
  { path: '/admin/importar', label: 'Cargas masivas', group: 'Administración', keywords: 'sige importar csv notas horarios', visible: (u) => can(u, 'core.imports') },
  { path: '/admin/bitacora', label: 'Bitácora', group: 'Administración', keywords: 'auditoría accesos', visible: (u) => can(u, 'core.audit') },
  { path: '/admin/sistema', label: 'Sistema y respaldos', group: 'Administración', keywords: 'cuota drive diagnóstico respaldo cierre año', visible: (u) => u.role === 'admin' },
];

export function navFor(u: SessionUser): NavItem[] {
  return NAV.filter((i) => i.visible(u));
}

function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Búsqueda rápida: todas las palabras deben aparecer (sin tildes ni mayúsculas). */
export function searchNav(items: NavItem[], query: string): NavItem[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((i) => {
    const hay = norm(`${i.label} ${i.group} ${i.keywords ?? ''}`);
    return words.every((w) => hay.includes(w));
  });
}
