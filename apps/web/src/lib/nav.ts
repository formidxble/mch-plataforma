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

/** Aplicaciones de la barra superior (cada una con su menú lateral). */
export type AppId = 'actividades' | 'libro' | 'material' | 'admin';

export interface AppDef {
  id: AppId;
  label: string;
  subtitle: string;
  /**
   * Acción principal del menú lateral (botón destacado sobre las secciones). El Shell solo emite la
   * petición (`lib/primaryAction.ts`); el módulo de la aplicación la atiende.
   */
  primaryAction?: { label: string; icon: string; visible: (u: Pick<SessionUser, 'role' | 'perms'>) => boolean };
}

export const APPS: AppDef[] = [
  { id: 'actividades', label: 'Actividades', subtitle: 'Operación diaria' },
  { id: 'material', label: 'Clases y Material', subtitle: 'Planificación · Banco' },
  { id: 'libro', label: 'Libro de Clases', subtitle: 'Cursos · Estudiantes', primaryAction: { label: 'Nuevo registro', icon: 'nuevo-registro', visible: (u) => canAny(u, ['libro.create_events', 'libro.attendance_edit']) } },
  { id: 'admin', label: 'Mantenimiento', subtitle: 'Dotación · sedes · horarios' },
];

export interface NavItem {
  path: string;
  label: string;
  app: AppId;
  /** Título de sección dentro del menú lateral de la aplicación (vacío: sin título, como en Mantenimiento). */
  section: string;
  /** Nombre del ícono (ver `ui/icons.tsx`). */
  icon: string;
  /** Palabras extra para la búsqueda rápida (Ctrl+K). */
  keywords?: string;
  /** Ruta accesible (búsqueda y enlaces) pero fuera del menú lateral, como en la plataforma publicada. */
  hidden?: boolean;
  /** Perfil de vista de Actividades en que aparece en el menú (sin valor: en ambos). Ver `effectiveProfile`. */
  profile?: 'utp' | 'docente';
  /** Conteo o aviso junto al ítem del menú (lo calcula la aplicación; ver `modules/material/navBadges.ts`). */
  badge?: string;
  visible: (u: SessionUser) => boolean;
}

const all = () => true;

export const NAV: NavItem[] = [
  { path: '/hoy', label: 'Hoy', app: 'actividades', section: 'Operación diaria', icon: 'hoy', keywords: 'inicio mi día horario bloques', profile: 'utp', visible: all },
  { path: '/semana', label: 'Semana', app: 'actividades', section: 'Operación diaria', icon: 'semana', keywords: 'calendario semanal agenda', profile: 'utp', visible: all },
  { path: '/calendario', label: 'Calendario', app: 'actividades', section: 'Operación diaria', icon: 'calendario', keywords: 'mensual mes hitos eventos fechas', profile: 'utp', visible: all },
  { path: '/parte-diario', label: 'Parte diario', app: 'actividades', section: 'Operación diaria', icon: 'parte', keywords: 'ausencias coberturas resumen del día imprimir pdf correo', hidden: true, visible: (u) => can(u, 'core.gestion_edit') },
  { path: '/coberturas', label: 'Coberturas', app: 'actividades', section: 'Operación diaria', icon: 'coberturas', keywords: 'reemplazos ausencias', hidden: true, visible: (u) => can(u, 'core.gestion_edit') },
  { path: '/horarios', label: 'Horarios', app: 'actividades', section: 'Organización académica', icon: 'horarios', keywords: 'horario bloques curso docente pie sábana grilla', profile: 'utp', visible: all },
  { path: '/permanentes', label: 'Actividades permanentes', app: 'actividades', section: 'Organización académica', icon: 'permanentes', keywords: 'matriz semanal talleres acle reforzamientos reuniones fijas', profile: 'utp', visible: all },
  { path: '/pme', label: 'Carta Gantt (PME)', app: 'actividades', section: 'Organización académica', icon: 'pme', keywords: 'pme proyectos gantt tareas', profile: 'utp', visible: (u) => canAny(u, ['core.pme_view', 'core.pme_edit']) },
  { path: '/sin-clases', label: 'Cursos sin clases', app: 'actividades', section: 'Organización académica', icon: 'sinclases', keywords: 'suspensión salida pedagógica jornada cierre', hidden: true, profile: 'utp', visible: (u) => can(u, 'core.gestion_edit') },
  { path: '/permisos-adm', label: 'Permisos administrativos', app: 'actividades', section: 'Trámites y espacios', icon: 'permisos', keywords: 'ausencia solicitud días administrativos permiso material', profile: 'utp', visible: all },
  { path: '/licencias', label: 'Licencias médicas', app: 'actividades', section: 'Trámites y espacios', icon: 'licencias', keywords: 'ausencia licencia médica reemplazo contratado días corridos', profile: 'utp', visible: (u) => can(u, 'core.gestion_edit') },
  { path: '/espacios', label: 'Espacios', app: 'actividades', section: 'Trámites y espacios', icon: 'espacios', keywords: 'salas reservas laboratorio', profile: 'utp', visible: all },
  { path: '/datos', label: 'Datos y nóminas', app: 'actividades', section: 'Administración', icon: 'datos', keywords: 'personal funcionarios cursos espacios matriz fija semanas lectivas configuración conexión cumpleaños horario', profile: 'utp', visible: (u) => canAny(u, ['core.gestion_edit', 'core.users']) },
  { path: '/revision-datos', label: 'Revisión de datos', app: 'actividades', section: 'Administración', icon: 'revdatos', keywords: 'errores datos por completar revisar calidad modo secreto', profile: 'utp', visible: (u) => can(u, 'core.gestion_edit') },
  // Perfil docente (portal docente de la plataforma publicada).
  { path: '/inicio-docente', label: 'Inicio y pendientes', app: 'actividades', section: 'Mi trabajo', icon: 'pendientes', keywords: 'pendientes acuerdos libro de clases', profile: 'docente', visible: all },
  { path: '/hoy', label: 'Mi día', app: 'actividades', section: 'Mi trabajo', icon: 'hoy', keywords: 'mi horario hoy', profile: 'docente', visible: all },
  { path: '/mi-semana', label: 'Mi semana', app: 'actividades', section: 'Mi trabajo', icon: 'semana', keywords: 'mi horario semanal actividades', profile: 'docente', visible: all },
  { path: '/pedir-espacio', label: 'Pedir espacio', app: 'actividades', section: 'Trámites', icon: 'pedir', keywords: 'reservar sala laboratorio gimnasio biblioteca', profile: 'docente', visible: all },
  { path: '/permisos', label: 'Permisos administrativos', app: 'actividades', section: 'Trámites', icon: 'permisos-docente', keywords: 'día administrativo solicitar permiso material reemplazo', profile: 'docente', visible: all },
  { path: '/libro', label: 'Inicio y pendientes', app: 'libro', section: 'Principal', icon: 'inicio', keywords: 'inicio pendientes acuerdos registro rápido últimos registros enfermería', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.quick_only']) },
  { path: '/cursos', label: 'Cursos', app: 'libro', section: 'Principal', icon: 'cursos', keywords: 'curso ficha estudiantes inasistencias atrasos paneo reuniones', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events', 'libro.quick_only']) },
  { path: '/estudiantes', label: 'Estudiantes', app: 'libro', section: 'Principal', icon: 'estudiantes', keywords: 'estudiante ficha buscar run matrícula apoderado', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.quick_only']) },
  { path: '/registro', label: 'Registrar', app: 'libro', section: 'Más herramientas', icon: 'registrar', keywords: 'registro rápido anotación positiva negativa asistencia del día lista enfermería atención seguro escolar', visible: (u) => canAny(u, ['libro.create_events', 'libro.attendance_edit', 'libro.quick_only']) },
  { path: '/libro/panel', label: 'Alertas y agenda', app: 'libro', section: 'Más herramientas', icon: 'alertas', keywords: 'panel alertas indicadores agenda entrevistas acuerdos vencidos inasistencias reiteradas', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/acuerdos', label: 'Acuerdos', app: 'libro', section: 'Más herramientas', icon: 'acuerdos', keywords: 'compromisos seguimiento fechas', visible: (u) => can(u, 'libro.view_fichas') },
  // Funciones de la Trayectoria anterior (v1): cada área vive en `modules/libro/areas/<area>`.
  { path: '/libro/entrevistas', label: 'Entrevistas', app: 'libro', section: 'Seguimiento', icon: 'entrevistas', keywords: 'entrevistas agenda calendario apoderado citación firmadas profesores jefes metas informe', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/asistencia', label: 'Asistencia', app: 'libro', section: 'Seguimiento', icon: 'asistencia', keywords: 'asistencia mensual planilla justificada certificado médico control inasistencias atrasos', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.attendance_edit']) },
  { path: '/libro/enfermeria', label: 'Enfermería', app: 'libro', section: 'Seguimiento', icon: 'enfermeria', keywords: 'enfermería atenciones accidente escolar seguro isl estadísticas declaración', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.quick_only']) },
  { path: '/libro/cartas', label: 'Cartas y actas', app: 'libro', section: 'Seguimiento', icon: 'cartas', keywords: 'cartas compromiso actas firmadas formatos plantillas citación', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/pie', label: 'PIE y planes', app: 'libro', section: 'Seguimiento', icon: 'pie', keywords: 'pie paci pai plan individual apoyo decreto 67 repitencia', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/traspaso', label: 'Ficha de traspaso', app: 'libro', section: 'Cursos', icon: 'traspaso', keywords: 'ficha traspaso curso nuevo cierre de ciclo cuarto medio observaciones secciones', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events']) },
  { path: '/libro/riesgos', label: 'Riesgos del curso', app: 'libro', section: 'Cursos', icon: 'riesgos', keywords: 'riesgos prevención académicos convivencia curso', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/resultados', label: 'Resultados DIA y otros', app: 'libro', section: 'Cursos', icon: 'resultados', keywords: 'dia diagnóstico integral condiciones dominio lector prebásica niveles de logro simce', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/reuniones', label: 'Reuniones', app: 'libro', section: 'Cursos', icon: 'reuniones', keywords: 'reunión de nivel lineal pin asistencia acta casos derivaciones', visible: (u) => canAny(u, ['libro.view_fichas', 'libro.course_events']) },
  { path: '/libro/consejo', label: 'Consejo de promoción', app: 'libro', section: 'Cursos', icon: 'consejo', keywords: 'consejo promoción repitencia decreto 67 acta riesgo de repetir', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/sin-reportes', label: 'Cursos sin reportes', app: 'libro', section: 'Cursos', icon: 'sinreportes', keywords: 'estudiantes sin registros entrevistas reportes resumen de curso', visible: (u) => can(u, 'libro.view_fichas') },
  { path: '/libro/informes', label: 'Imprimir y reportes', app: 'libro', section: 'Informes', icon: 'informes', keywords: 'informes reportes imprimir pdf excel presentación estadísticas', visible: (u) => can(u, 'libro.reports') },
  { path: '/libro/mis-acciones', label: 'Mis acciones', app: 'libro', section: 'Informes', icon: 'misacciones', keywords: 'mis registros historial funcionario lo que he realizado', visible: (u) => canAny(u, ['libro.create_events', 'libro.course_events']) },
  { path: '/libro/cargas', label: 'Cargas masivas', app: 'libro', section: 'Administración del Libro', icon: 'importar', keywords: 'sige nómina notas inasistencias excel csv importar carga masiva', visible: (u) => canAny(u, ['core.imports', 'libro.edit_fichas']) },
  { path: '/libro/configuracion', label: 'Plantillas y configuración', app: 'libro', section: 'Administración del Libro', icon: 'sistema', keywords: 'plantillas correos firmantes metas normativas configuración libro', visible: (u) => can(u, 'libro.edit_fichas') },
  // Clases y Material: mismas secciones, orden y nombres que la plataforma publicada.
  { path: '/mi-planificacion', label: 'Mi planificación', app: 'material', section: 'Planificación de clases', icon: 'miplan', badge: 'plan', keywords: 'clase secuencia momentos inicio desarrollo cierre classroom imprimir cesta', visible: (u) => canAny(u, ['material.view', 'material.plan_edit']) },
  { path: '/evaluaciones', label: 'Calendario Evaluaciones', app: 'material', section: 'Planificación de clases', icon: 'mevaluaciones', keywords: 'pruebas evaluaciones calendario fechas controles trabajos', visible: (u) => canAny(u, ['libro.course_events', 'libro.view_fichas']) },
  { path: '/copias', label: 'Enviar material a copiar', app: 'material', section: 'Planificación de clases', icon: 'copias', keywords: 'fotocopias copias imprimir impresión multicopiado solicitud', visible: (u) => canAny(u, ['material.plan_edit', 'material.copies']) },
  { path: '/banco', label: 'Todos los ciclos', app: 'material', section: 'Banco docente', icon: 'ciclos', badge: 'ciclo:', keywords: 'banco material guías recursos drive archivos', visible: (u) => can(u, 'material.view') },
  { path: '/banco-1-ciclo', label: '1° Ciclo', app: 'material', section: 'Banco docente', icon: 'ciclo', badge: 'ciclo:1° Ciclo', keywords: 'banco kínder primero segundo tercero cuarto básico', visible: (u) => can(u, 'material.view') },
  { path: '/banco-2-ciclo', label: '2° Ciclo', app: 'material', section: 'Banco docente', icon: 'ciclo', badge: 'ciclo:2° Ciclo', keywords: 'banco quinto sexto séptimo octavo básico', visible: (u) => can(u, 'material.view') },
  { path: '/banco-media', label: 'Enseñanza Media', app: 'material', section: 'Banco docente', icon: 'media', badge: 'ciclo:Enseñanza Media', keywords: 'banco medio electivos', visible: (u) => can(u, 'material.view') },
  { path: '/banco-profesores', label: 'Profesores', app: 'material', section: 'Banco docente', icon: 'profesores', badge: 'ciclo:Profesores', keywords: 'banco evaluación docente portafolio formación', visible: (u) => can(u, 'material.view') },
  { path: '/buscador', label: 'Buscador global', app: 'material', section: 'Banco docente', icon: 'buscador', badge: 'ciclo:', keywords: 'buscar material oa rúbrica guía prueba aportar', visible: (u) => can(u, 'material.view') },
  { path: '/curriculo', label: 'Estándares SIMCE', app: 'material', section: 'Currículo y SIMCE', icon: 'estandares', keywords: 'oa objetivos aprendizaje bases curriculares estándares simce unidades ejes currículo', visible: (u) => can(u, 'material.view') },
  { path: '/trayectorias', label: 'Trayectorias SIMCE', app: 'material', section: 'Currículo y SIMCE', icon: 'mtrayectorias', keywords: 'simce estándares trayectoria ruta escalera niveles subir de nivel progresión oa', visible: (u) => can(u, 'material.view') },
  { path: '/resultados-dia', label: 'Resultados DIA', app: 'material', section: 'Currículo y SIMCE', icon: 'dia', badge: 'pronto', keywords: 'dia diagnóstico integral aprendizajes resultados agencia', visible: (u) => can(u, 'material.view') },
  { path: '/cobertura', label: 'Cobertura OA y privacidad', app: 'material', section: 'Currículo y SIMCE', icon: 'privacidad', keywords: 'cobertura oa objetivos material unidades preparación privacidad pii', visible: (u) => can(u, 'material.view') },
  { path: '/revision-material', label: 'Revisión docente', app: 'material', section: 'Gestión UTP', icon: 'privacidad', badge: 'revision', keywords: 'auditoría revisión calidad material docentes errores hallazgos retroalimentación', visible: (u) => can(u, 'material.relocate') },
  { path: '/reubicaciones', label: 'Reubicaciones', app: 'material', section: 'Gestión UTP', icon: 'reubicar', badge: 'reubicaciones', keywords: 'reubicar mover corregir curso asignatura unidad no corresponde cuarentena archivo por revisar aportes', visible: (u) => can(u, 'material.relocate') },
  { path: '/planificador', label: 'Planificador de unidades', app: 'material', section: 'Planificación de clases', icon: 'planificador', keywords: 'unidades clases oa planificación', hidden: true, visible: (u) => canAny(u, ['material.plan_edit', 'material.relocate']) },
  // Mantenimiento: mismo orden y nombres que la plataforma anterior (menú sin títulos de sección); al final, «Plataforma».
  { path: '/mantenimiento/resumen', label: 'Resumen', app: 'admin', section: '', icon: 'resumen', keywords: 'mantenimiento planificación año siguiente pasos revisar horas asignatura ciclo', visible: (u) => can(u, 'core.dotacion') },
  { path: '/admin/importar', label: 'Importar planillas', app: 'admin', section: '', icon: 'importar', keywords: 'cargas masivas sige importar csv notas horarios dotación', visible: (u) => can(u, 'core.imports') },
  { path: '/dotacion', label: 'Docentes y carga', app: 'admin', section: '', icon: 'dotacion', keywords: 'dotación carga horaria contrato sr sep pie 65/35 jefaturas planificación', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/asignacion', label: 'Asignación (SR)', app: 'admin', section: '', icon: 'asignacion', keywords: 'asignación profesores hoja sr ciclo franjas electivos', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/pie', label: 'PIE (decreto 170)', app: 'admin', section: '', icon: 'pie', keywords: 'pie decreto 170 neet neep docente diferencial apoyo coordinación', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/cursos', label: 'Cursos, sedes y bloques', app: 'admin', section: '', icon: 'cursossedes', keywords: 'cursos jornada sala jefatura sedes espacios físicos asignaturas bloques horas recreo', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/no-lectivas', label: 'Actividades no lectivas', app: 'admin', section: '', icon: 'nolectivas', keywords: 'consejo de profesores reuniones departamento ciclo colaborativo pie apoderados no lectivas', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/fet', label: 'Parámetros y FET', app: 'admin', section: '', icon: 'fet', keywords: 'fet reglas ventanas bloques por día no disponible exportar importar generador horario', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/horarios', label: 'Horarios por curso', app: 'admin', section: '', icon: 'horarioscurso', keywords: 'horarios por curso grilla generar automáticamente ubicar bloques sin clases excel', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/horario-docente', label: 'Horario del docente', app: 'admin', section: '', icon: 'horariodocente', keywords: 'horario docente 65/35 no lectivas colación entrada salida horas trabajadas imprimir excel', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/ocupacion', label: 'Ocupación de espacios', app: 'admin', section: '', icon: 'ocupacion', keywords: 'ocupación espacios salas gimnasio laboratorio uso capacidad', visible: (u) => can(u, 'core.dotacion') },
  { path: '/mantenimiento/entrega', label: 'Entrega de carga', app: 'admin', section: '', icon: 'entrega', keywords: 'entrega carga horaria propuesta documento por docente planilla consolidada firma excel', visible: (u) => can(u, 'core.dotacion') },
  { path: '/admin/sistema', label: 'Año, respaldo y plataforma', app: 'admin', section: '', icon: 'sistema', keywords: 'sistema respaldos cuota drive diagnóstico cierre año tabla 65/35', visible: (u) => u.role === 'admin' },
  { path: '/admin/usuarios', label: 'Usuarios y permisos', app: 'admin', section: 'Plataforma', icon: 'usuarios', keywords: 'rbac roles reemplazos', visible: (u) => can(u, 'core.users') },
  { path: '/admin/bitacora', label: 'Bitácora', app: 'admin', section: 'Plataforma', icon: 'bitacora', keywords: 'auditoría accesos', visible: (u) => can(u, 'core.audit') },
];

export function navFor(u: SessionUser): NavItem[] {
  return NAV.filter((i) => i.visible(u));
}

/** Perfil de vista con que se arma el menú de Actividades: quien no gestiona el día siempre ve el perfil docente. */
export function effectiveProfile(u: Pick<SessionUser, 'role' | 'perms'>, chosen: 'utp' | 'docente'): 'utp' | 'docente' {
  return can(u, 'core.gestion_edit') ? chosen : 'docente';
}

/** Entradas del menú para el perfil de vista (las rutas siguen accesibles por enlace). */
export function forProfile(items: NavItem[], profile: 'utp' | 'docente'): NavItem[] {
  return items.filter((i) => !i.profile || i.profile === profile);
}

/** Aplicaciones con al menos una sección visible para el usuario. */
export function appsFor(items: NavItem[]): AppDef[] {
  return APPS.filter((a) => items.some((i) => i.app === a.id));
}

/** Aplicación a la que pertenece una ruta (por la sección del menú más larga que la contiene). */
export function appOf(path: string): AppId {
  let best: NavItem | undefined;
  for (const i of NAV) {
    if ((path === i.path || path.startsWith(`${i.path}/`)) && (!best || i.path.length > best.path.length)) best = i;
  }
  return best?.app ?? 'actividades';
}

function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Búsqueda rápida: todas las palabras deben aparecer (sin tildes ni mayúsculas). */
export function searchNav(items: NavItem[], query: string): NavItem[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((i) => {
    const app = APPS.find((a) => a.id === i.app)?.label ?? '';
    const hay = norm(`${i.label} ${app} ${i.section} ${i.keywords ?? ''}`);
    return words.every((w) => hay.includes(w));
  });
}
