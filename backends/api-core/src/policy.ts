/**
 * Política RBAC de API_CORE sobre `DB_CORE` y `DB_GESTION_<AAAA>` (docs/05 §2). Siempre en el servidor.
 *
 * Lectura (`sync`):
 * - Todo funcionario autenticado lee cursos, espacios, variables y la operación diaria de Gestión.
 * - `users`: directorio para todos, sin datos internos (horas, permisos, versión de sesión) salvo `core.users`.
 * - `students`: solo con `libro.view_fichas`, `libro.quick_only`, `libro.attendance_edit`, `core.imports` o admin, y dentro de sus cursos.
 *   Sin `libro.edit_fichas`/`core.imports` no se entregan RUT ni dirección.
 * - `pme_*`: `core.pme_view` o `core.pme_edit`.
 * - `staffing_*` (planificación de dotación: contratos y carga): solo `core.dotacion`.
 * - `libro_config` (plantillas, firmantes, metas y normativas del Libro; sin datos de estudiantes): quien usa el Libro.
 * - `leave_requests`: las propias, o todas con `core.gestion_edit`. En `absences`, la nota solo al afectado y a gestión.
 *
 * Escritura (`mutate`):
 * - `users` → `core.users`; `students` → `core.imports` o `libro.edit_fichas`; `courses`/`spaces`/`variables` → `core.admin`.
 * - Gestión → `core.gestion_edit`; `pme_*` → `core.pme_edit`; `staffing_*` → `core.dotacion` (validados en `corePrepareOps`).
 * - `class_suspensions` y los datos del personal (`cumpleanos`, `horas`) se validan en `corePrepareOps`.
 * - `leave_requests` y `space_bookings`: cada funcionario crea y edita solo las suyas; una solicitud propia
 *   solo puede quedar `pendiente` (la resuelve gestión con `leave.resolve`).
 */
import { validation } from '../../shared/errors';
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { AccessContext } from '../../shared/router';
import type { HeadlessRecord, MutateOp, RecordFilter } from '../../shared/sheets_engine';
import { prepareStaffingAssignment, prepareStaffingSession, prepareStaffingConfig, prepareStaffingTeacher } from './dotacion_rules';
import { normBirthday, normHours, prepareSuspension } from './gestion_rules';

const ALL_STAFF_READ = new Set([
  'users',
  'courses',
  'spaces',
  'variables',
  'school_weeks',
  'calendar_events',
  'weekly_matrix',
  'schedule_blocks',
  'absences',
  'leave_requests',
  'space_bookings',
  'class_suspensions',
]);

const WRITE_PERM: Record<string, string[]> = {
  users: ['core.users'],
  students: ['core.imports', 'libro.edit_fichas'],
  courses: ['core.admin'],
  spaces: ['core.admin'],
  variables: ['core.admin'],
  school_weeks: ['core.gestion_edit'],
  calendar_events: ['core.gestion_edit'],
  weekly_matrix: ['core.gestion_edit'],
  schedule_blocks: ['core.gestion_edit'],
  absences: ['core.gestion_edit'],
  class_suspensions: ['core.gestion_edit'],
  pme_projects: ['core.pme_edit'],
  pme_tasks: ['core.pme_edit'],
  staffing_config: ['core.dotacion'],
  staffing_teachers: ['core.dotacion'],
  staffing_assignments: ['core.dotacion'],
  staffing_sessions: ['core.dotacion'],
  libro_config: ['libro.edit_fichas'],
  leave_requests: ['core.gestion_edit'],
  space_bookings: ['core.gestion_edit'],
};

/** Tablas donde, sin el permiso de escritura, cada funcionario opera solo sobre sus filas (`user_id`). */
const OWN_ROWS = new Set(['leave_requests', 'space_bookings']);

const USER_INTERNAL_FIELDS = ['cursos_por_anio', 'horas', 'perms', 'revoked_perms', 'session_ver', 'password_hash', 'salt', 'last_invite_at'];
/** `ficha_matricula`: datos completos de la matrícula (salud, familia, previsión). Solo admin, UTP y quien importa. */
const STUDENT_SENSITIVE_FIELDS = ['rut', 'rut_norm', 'rutes_anteriores', 'direccion', 'ficha_matricula'];

function anyPerm(u: SessionClaims, perms: string[]): boolean {
  return isAdmin(u) || perms.some((p) => hasPerm(u, p));
}

function inScope(u: SessionClaims, courseId: unknown): boolean {
  return u.courses.includes('*') || (typeof courseId === 'string' && u.courses.includes(courseId));
}

function canReadStudents(u: SessionClaims): boolean {
  return anyPerm(u, ['libro.view_fichas', 'libro.quick_only', 'libro.attendance_edit', 'core.imports']);
}

function canReadTable(u: SessionClaims, table: string): boolean {
  if (ALL_STAFF_READ.has(table)) return true;
  if (table === 'students') return canReadStudents(u);
  if (table === 'pme_projects' || table === 'pme_tasks') return anyPerm(u, ['core.pme_view', 'core.pme_edit']);
  if (table.startsWith('staffing_')) return anyPerm(u, ['core.dotacion']);
  if (table === 'libro_config') return anyPerm(u, ['libro.view_fichas', 'libro.course_events', 'libro.create_events', 'libro.attendance_edit']);
  return isAdmin(u);
}

function omit(r: HeadlessRecord, fields: string[]): HeadlessRecord {
  const out = { ...r };
  for (const f of fields) delete out[f];
  return out;
}

export function coreRecordFilter(u: SessionClaims): RecordFilter {
  const admin = isAdmin(u);
  const gestion = anyPerm(u, ['core.gestion_edit']);
  const userAdmin = anyPerm(u, ['core.users']);
  const fullStudents = anyPerm(u, ['libro.edit_fichas', 'core.imports']);
  return (table, r) => {
    switch (table) {
      case 'users':
        return userAdmin || r.id === u.sub ? r : omit(r, USER_INTERNAL_FIELDS);
      case 'students':
        if (!admin && !inScope(u, r.course_id)) return null;
        return fullStudents ? r : omit(r, STUDENT_SENSITIVE_FIELDS);
      case 'leave_requests':
        return gestion || r.user_id === u.sub ? r : null;
      case 'absences':
        return gestion || r.user_id === u.sub ? r : omit(r, ['note']);
      default:
        return r;
    }
  };
}

function ownRowOpAllowed(u: SessionClaims, table: string, op: MutateOp, current: Map<string, HeadlessRecord>): boolean {
  const cur = current.get(op.id);
  if (op.expectedRev === 0) {
    if (cur) return false;
  } else if (!cur || cur.user_id !== u.sub || cur.rev !== op.expectedRev) {
    // Fila ajena, eliminada o desactualizada: sin permiso (el cliente debe sincronizar).
    return false;
  }
  if (op.op === 'delete') return table === 'space_bookings' || cur?.status === 'pendiente';
  const data = op.data ?? {};
  if (data.user_id !== u.sub) return false;
  if (table === 'leave_requests') {
    if (data.status !== 'pendiente') return false;
    if (cur && cur.status !== 'pendiente') return false;
  }
  return true;
}

export function coreAuthorize(u: SessionClaims, ctx: AccessContext): boolean {
  if (ctx.action === 'sync') return ctx.tables.every((t) => canReadTable(u, t));
  for (const op of ctx.ops ?? []) {
    const perms = WRITE_PERM[op.table];
    if (perms && anyPerm(u, perms)) {
      if (op.table === 'students' && !isAdmin(u) && !hasPerm(u, 'core.imports')) {
        // `libro.edit_fichas` sin importación: solo estudiantes de sus cursos.
        const cur = ctx.current('students').get(op.id);
        if (!inScope(u, op.op === 'delete' ? cur?.course_id : op.data?.course_id) || (cur && !inScope(u, cur.course_id))) return false;
      }
      continue;
    }
    if (OWN_ROWS.has(op.table) && ownRowOpAllowed(u, op.table, op, ctx.current(op.table))) continue;
    return false;
  }
  return true;
}

/** Tablas que admite `admin.importBatch` en API_CORE y el permiso que lo habilita (además de admin). */
export const CORE_IMPORT_TABLES: Record<string, string[]> = {
  users: ['core.users'],
  students: ['core.imports'],
  courses: ['core.imports'],
  spaces: ['core.imports'],
  school_weeks: ['core.imports'],
  calendar_events: ['core.imports'],
  weekly_matrix: ['core.imports'],
  schedule_blocks: ['core.imports'],
  absences: ['core.imports'],
  leave_requests: ['core.imports'],
  space_bookings: ['core.imports'],
  class_suspensions: ['core.imports'],
  pme_projects: ['core.imports'],
  pme_tasks: ['core.imports'],
  staffing_config: ['core.dotacion'],
  staffing_teachers: ['core.dotacion'],
  staffing_assignments: ['core.dotacion'],
  staffing_sessions: ['core.dotacion'],
  libro_config: ['core.imports'],
};

/** Campos que una importación no borra si no los trae: una nómina nueva no debe hacer pasar de curso dos veces. */
export const CORE_PRESERVE_FIELDS: Record<string, string[]> = {
  students: ['promoted_year', 'paso_curso', 'historial_cursos', 'ficha_matricula'],
  users: ['cursos_por_anio'],
};

/** Tablas en que `admin.importBatch` acepta `revive: true` (restaurar un respaldo de la dotación borrada). */
export const CORE_REVIVE_TABLES = ['staffing_config', 'staffing_teachers', 'staffing_assignments', 'staffing_sessions'];

/** Normaliza y valida cursos sin clases, los datos del personal (cumpleaños `MM-DD`, horas) y la dotación. */
export function corePrepareOps(_u: SessionClaims, ctx: AccessContext): MutateOp[] {
  const ops = ctx.ops ?? [];
  // Docentes vigentes más los que se crean o modifican en el mismo lote (para validar `docente_id`).
  let teachers: Map<string, HeadlessRecord> | null = null;
  const teacherMap = () => {
    if (!teachers) {
      teachers = new Map(ctx.current('staffing_teachers'));
      for (const o of ops) {
        if (o.table !== 'staffing_teachers') continue;
        if (o.op === 'delete') teachers.delete(o.id);
        else if (o.data) teachers.set(o.id, { ...(o.data as HeadlessRecord), id: o.id, deleted_at: '' });
      }
    }
    return teachers;
  };
  return ops.map((op) => {
    // Id fijo por año (`stc_<AAAA>`): si se eliminara, el año no podría volver a crearse con `expectedRev: 0`.
    if (op.table === 'staffing_config' && op.op === 'delete') throw validation('La configuración del año no se elimina: guárdela vacía para reiniciarla', { id: op.id });
    if (op.op === 'delete' || !op.data) return op;
    if (op.table === 'class_suspensions') return { ...op, data: prepareSuspension(op.data) };
    if (op.table === 'staffing_config') return { ...op, data: prepareStaffingConfig(op.id, op.data) };
    if (op.table === 'staffing_teachers') return { ...op, data: prepareStaffingTeacher(op.data) };
    if (op.table === 'staffing_assignments') return { ...op, data: prepareStaffingAssignment(op.data, teacherMap()) };
    if (op.table === 'staffing_sessions') return { ...op, data: prepareStaffingSession(op.data) };
    if (op.table === 'users') {
      const data: Record<string, unknown> = { ...op.data };
      if ('cumpleanos' in data) data.cumpleanos = normBirthday(data.cumpleanos);
      if ('horas' in data) data.horas = normHours(data.horas);
      return { ...op, data };
    }
    return op;
  });
}
