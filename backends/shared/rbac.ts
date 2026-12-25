/**
 * Perfiles base y permisos atómicos (docs/05 §2). Se resuelven en `auth.loginGoogle` / `auth.refresh`
 * y viajan en el JWT; cada backend los verifica siempre en el servidor.
 *
 * Los permisos por defecto de cada perfil son una traducción de la tabla de docs/05 y deben
 * validarse con el colegio. Se ajustan por usuario con `perms[]` (agrega) y `revoked_perms[]` (quita).
 */

export const ALL_PERMS = [
  'core.admin',
  'core.users',
  'core.imports',
  'core.year_close',
  'core.audit',
  'core.gestion_edit',
  'core.pme_view',
  'core.pme_edit',
  'core.dotacion',
  'libro.view_fichas',
  'libro.edit_fichas',
  'libro.create_events',
  'libro.quick_only',
  'libro.protocolos',
  'libro.course_events',
  'libro.attendance_edit',
  'libro.reports',
  'material.view',
  'material.plan_edit',
  'material.relocate',
  'material.quarantine_admin',
  'material.copies',
] as const;

export type Perm = (typeof ALL_PERMS)[number];

export const ROLES = ['admin', 'directivo_utp', 'convivencia', 'pie', 'docente', 'asistente_enfermeria', 'paradocente'] as const;
export type Role = (typeof ROLES)[number];

/** `libro.protocolos` no es parte del perfil admin: se otorga explícitamente (docs/05 §2). */
export const ROLE_PERMS: Record<Role, readonly Perm[]> = {
  admin: ALL_PERMS.filter((p) => p !== 'libro.protocolos' && p !== 'libro.quick_only'),
  directivo_utp: [
    'core.gestion_edit',
    'core.pme_view',
    'core.pme_edit',
    'core.dotacion',
    'libro.view_fichas',
    'libro.edit_fichas',
    'libro.create_events',
    'libro.course_events',
    'libro.attendance_edit',
    'libro.reports',
    'material.view',
    'material.plan_edit',
    'material.relocate',
    'material.copies',
  ],
  convivencia: ['libro.view_fichas', 'libro.create_events', 'libro.course_events', 'libro.protocolos', 'libro.attendance_edit', 'libro.reports', 'material.view'],
  pie: ['libro.view_fichas', 'libro.create_events', 'libro.course_events', 'material.view', 'material.plan_edit'],
  docente: ['libro.view_fichas', 'libro.create_events', 'libro.course_events', 'material.view', 'material.plan_edit'],
  asistente_enfermeria: ['libro.create_events', 'libro.quick_only'],
  /** Paradocentes (inspectoría): toman y corrigen la asistencia; no ven fichas ni registros. */
  paradocente: ['libro.attendance_edit'],
};

/** Perfiles para los que `assigned_courses` vacío significa todo el establecimiento. */
const SCHOOL_WIDE: ReadonlySet<Role> = new Set<Role>(['admin', 'directivo_utp', 'convivencia', 'paradocente', 'asistente_enfermeria']);

export function isRole(v: unknown): v is Role {
  return typeof v === 'string' && (ROLES as readonly string[]).includes(v);
}

const PERM_SET: ReadonlySet<string> = new Set(ALL_PERMS);

function permList(v: unknown): Perm[] {
  return Array.isArray(v) ? (v.filter((p) => typeof p === 'string' && PERM_SET.has(p)) as Perm[]) : [];
}

/** Permisos efectivos: los del perfil + `perms[]` − `revoked_perms[]`. Ignora permisos desconocidos. */
export function effectivePerms(role: Role, granted: unknown, revoked: unknown): Perm[] {
  const out = new Set<Perm>([...ROLE_PERMS[role], ...permList(granted)]);
  for (const p of permList(revoked)) out.delete(p);
  return ALL_PERMS.filter((p) => out.has(p));
}

/** Alcance de cursos para el JWT: lista explícita, o `['*']` si el perfil es de todo el establecimiento. */
export function courseScope(role: Role, assigned: unknown): string[] {
  const list = Array.isArray(assigned) ? [...new Set(assigned.filter((c): c is string => typeof c === 'string' && c !== ''))] : [];
  if (list.includes('*')) return SCHOOL_WIDE.has(role) ? ['*'] : list.filter((c) => c !== '*');
  if (list.length === 0 && SCHOOL_WIDE.has(role)) return ['*'];
  return list;
}

/**
 * Áreas del registro único (schemas/event-catalog.json) en que cada perfil puede registrar y que comparten
 * la confidencialidad `area`. Se pueden ampliar por usuario en el futuro (`users.areas[]`).
 */
export const ROLE_AREAS: Record<Role, readonly string[]> = {
  admin: ['direccion', 'utp', 'inspectoria', 'convivencia', 'orientacion', 'docente'],
  directivo_utp: ['utp', 'docente'],
  convivencia: ['convivencia', 'orientacion', 'inspectoria'],
  pie: ['pie'],
  docente: ['docente'],
  asistente_enfermeria: ['enfermeria'],
  paradocente: ['inspectoria'],
};

export function roleAreas(role: string): readonly string[] {
  return isRole(role) ? ROLE_AREAS[role] : [];
}
