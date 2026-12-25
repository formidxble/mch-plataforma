/** Todas las cargas de la plataforma: para qué sirve cada una, qué archivo pide, dónde queda y quién puede hacerla. */
import { can, canAny } from '../../../../lib/nav';
import type { SessionUser } from '../../../../lib/session';

export interface Carga {
  id: string;
  grupo: string;
  titulo: string;
  sirve: string;
  archivo: string;
  queda: string;
  quien: string;
  puede: (u: SessionUser) => boolean;
  ruta: string;
  boton: string;
}

const fichas = (u: SessionUser) => canAny(u, ['core.imports', 'libro.edit_fichas']);
const resultados = (u: SessionUser) => can(u, 'libro.view_fichas') && can(u, 'libro.course_events');
const seguimiento = (u: SessionUser) => can(u, 'libro.view_fichas') && can(u, 'libro.student_events');
const ADMIN = 'Administración o quien tenga «Importar datos»';

export const CARGAS: Carga[] = [
  { id: 'nomina', grupo: 'Estudiantes', titulo: 'Nómina del SIGE', sirve: 'Agrega estudiantes nuevos, registra cambios de curso y muestra los retiros para que usted los confirme.', archivo: 'Nómina en CSV o Excel, o el texto copiado de la lista de curso en PDF. Se pueden subir varios cursos.', queda: 'Fichas de estudiantes y cursos', quien: `${ADMIN}, con acceso a todos los cursos`, puede: (u) => can(u, 'core.imports') && u.courses.includes('*'), ruta: '/libro/cargas/nomina', boton: 'Cargar nómina' },
  { id: 'matricula', grupo: 'Estudiantes', titulo: 'Datos de matrícula', sirve: 'Completa domicilio, apoderados, teléfonos y correos. Muestra campo por campo lo que cambiaría.', archivo: 'Excel o CSV de fichas de matrícula, con RUN o nombre.', queda: 'Ficha de cada estudiante', quien: 'UTP y Administración', puede: fichas, ruta: '/libro/cargas/matricula', boton: 'Cargar matrícula' },
  { id: 'sin-curso', grupo: 'Estudiantes', titulo: 'Fichas sin curso', sirve: 'Ubica en su curso, o retira, a quienes tienen ficha activa y ningún curso vigente.', archivo: 'Ninguno: se trabaja sobre las fichas guardadas.', queda: 'Ficha de cada estudiante', quien: 'UTP y Administración', puede: (u) => fichas(u) && u.courses.includes('*'), ruta: '/libro/cargas/sin-curso', boton: 'Ver fichas' },
  { id: 'inasistencias', grupo: 'Asistencia', titulo: 'Inasistencias del mes', sirve: 'Carga las inasistencias de un curso desde la planilla mensual.', archivo: 'Excel de inasistencias del curso.', queda: 'Asistencia', quien: 'Quien registra asistencia', puede: (u) => can(u, 'libro.attendance_edit'), ruta: '/libro/asistencia', boton: 'Ir a Asistencia' },
  { id: 'justificados', grupo: 'Asistencia', titulo: 'Días justificados', sirve: 'Marca las inasistencias que tienen respaldo.', archivo: 'Planilla de asistencia con los días justificados.', queda: 'Asistencia', quien: 'Quien registra asistencia', puede: (u) => can(u, 'libro.attendance_edit'), ruta: '/libro/asistencia', boton: 'Ir a Asistencia' },
  { id: 'notas', grupo: 'Aprendizajes', titulo: 'Notas por asignatura', sirve: 'Carga promedios o notas parciales. Solo cambia las asignaturas del archivo.', archivo: 'Excel o CSV con un estudiante por fila, o el texto copiado del informe de calificaciones en PDF.', queda: 'Notas de cada estudiante', quien: ADMIN, puede: (u) => can(u, 'core.imports'), ruta: '/libro/cargas/notas', boton: 'Cargar notas' },
  { id: 'dia', grupo: 'Aprendizajes', titulo: 'Resultados DIA', sirve: 'Guarda el logro por eje y quiénes requieren apoyo, por curso, asignatura y período.', archivo: 'Excel o CSV, o el texto copiado del informe en PDF.', queda: 'Resultados del curso', quien: 'Docentes, PIE, Convivencia y UTP en sus cursos', puede: resultados, ruta: '/libro/resultados/dia', boton: 'Ir a Resultados DIA' },
  { id: 'condiciones', grupo: 'Aprendizajes', titulo: 'Condiciones para la formación integral', sirve: 'Guarda las dimensiones del cuestionario, siempre como resultado del curso completo.', archivo: 'Excel, CSV o texto copiado del informe.', queda: 'Resultados del curso', quien: 'Docentes, PIE, Convivencia y UTP en sus cursos', puede: resultados, ruta: '/libro/resultados/condiciones', boton: 'Ir a Condiciones' },
  { id: 'lector', grupo: 'Aprendizajes', titulo: 'Dominio lector', sirve: 'Guarda calidad, velocidad, dificultad y palabras por minuto de 1° a 8° básico.', archivo: 'Excel de dominio lector, con una hoja por curso.', queda: 'Resultados del curso y del estudiante', quien: 'Docentes, PIE, Convivencia y UTP en sus cursos', puede: resultados, ruta: '/libro/resultados/lector', boton: 'Ir a Dominio lector' },
  { id: 'prebasica', grupo: 'Aprendizajes', titulo: 'Evaluación de Prebásica', sirve: 'Guarda los niveles por objetivo de Pre-Kínder y Kínder en cada semestre.', archivo: 'Excel de la pauta, con un niño o niña por columna.', queda: 'Resultados del curso y del estudiante', quien: 'Docentes y UTP; la primera pauta la carga UTP', puede: resultados, ruta: '/libro/resultados/prebasica', boton: 'Ir a Prebásica' },
  { id: 'firmadas', grupo: 'Documentos firmados', titulo: 'Entrevistas firmadas', sirve: 'Guarda la copia firmada junto al estudiante y su entrevista.', archivo: 'PDF o foto de cada entrevista.', queda: 'Archivos del estudiante', quien: 'Quienes registran entrevistas', puede: seguimiento, ruta: '/libro/entrevistas', boton: 'Ir a Entrevistas' },
  { id: 'actas', grupo: 'Documentos firmados', titulo: 'Cartas y actas firmadas', sirve: 'Guarda las actas y las asocia a uno o varios estudiantes y a sus cartas.', archivo: 'PDF o foto, uno o varios.', queda: 'Archivos del estudiante', quien: 'Quienes registran cartas', puede: seguimiento, ruta: '/libro/cartas', boton: 'Ir a Cartas y actas' },
  { id: 'pie', grupo: 'Documentos firmados', titulo: 'Documentos PIE', sirve: 'Guarda informes, PAI y PACI de cada estudiante.', archivo: 'PDF, Word o foto.', queda: 'PIE y planes', quien: 'PIE y UTP', puede: seguimiento, ruta: '/libro/pie', boton: 'Ir a PIE y planes' },
  { id: 'accidentes', grupo: 'Documentos firmados', titulo: 'Declaraciones de accidente escolar', sirve: 'Guarda la declaración firmada junto a la atención que le corresponde.', archivo: 'PDF o foto de cada declaración.', queda: 'Enfermería', quien: 'Quienes registran en Enfermería', puede: seguimiento, ruta: '/libro/enfermeria', boton: 'Ir a Enfermería' },
  { id: 'funcionarios', grupo: 'Colegio', titulo: 'Funcionarios', sirve: 'Corrige correos, nombres y cargos, y crea el acceso de quienes faltan. No cambia el perfil de nadie.', archivo: 'Excel o CSV con nombre y correo institucional.', queda: 'Usuarios y permisos', quien: 'Quien administra usuarios', puede: (u) => can(u, 'core.users'), ruta: '/libro/cargas/funcionarios', boton: 'Cargar funcionarios' },
  { id: 'exportar', grupo: 'Colegio', titulo: 'Exportar nómina y asistencia', sirve: 'Descarga los datos en CSV o Excel para trabajarlos o subirlos al SIGE.', archivo: 'Ninguno.', queda: 'En su computador', quien: 'UTP y Administración', puede: fichas, ruta: '/libro/cargas/exportar', boton: 'Exportar' },
  { id: 'respaldo', grupo: 'Colegio', titulo: 'Respaldo completo', sirve: 'Crea o descarga una copia de todos los datos.', archivo: 'Ninguno.', queda: 'Mantenimiento', quien: 'Administración', puede: (u) => u.role === 'admin', ruta: '/admin/sistema', boton: 'Ir a Mantenimiento' },
];

/** «Tengo este archivo»: del archivo a la carga que le corresponde. */
export const TENGO: [string, string][] = [
  ['nomina', 'Lista de curso o nómina del SIGE'],
  ['matricula', 'Planilla de fichas de matrícula'],
  ['inasistencias', 'Excel de inasistencias por mes'],
  ['justificados', 'Planilla con días justificados'],
  ['notas', 'Planilla de notas o informe de calificaciones'],
  ['dia', 'Informe o planilla del DIA'],
  ['condiciones', 'Cuestionario de condiciones para la formación integral'],
  ['lector', 'Excel de dominio lector'],
  ['prebasica', 'Pauta de evaluación de Pre-Kínder o Kínder'],
  ['firmadas', 'Entrevista firmada o escaneada'],
  ['actas', 'Carta o acta firmada'],
  ['pie', 'Informe, PAI o PACI'],
  ['accidentes', 'Declaración de accidente escolar firmada'],
  ['funcionarios', 'Lista de funcionarios con sus correos'],
];
