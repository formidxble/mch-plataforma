/**
 * Datos de ejemplo (100 % ficticios) para Organización académica: horarios de la semana, una ausencia, cursos sin
 * clases, actividades permanentes y espacios por edificio. Se siembran dentro de cada prueba.
 */
import { addDays, isoWeekday } from '../../apps/web/src/lib/dates';
import { DOMAIN, type Backend } from './backend';

export function seedOrganizacion(b: Backend, today: string) {
  const monday = addDays(today, 1 - isoWeekday(today));
  const wd = Math.min(isoWeekday(today), 5);
  const user = (id: string, role: string, nombres: string, extra: Record<string, unknown> = {}) => ({ id, email: `${id.slice(4)}@${DOMAIN}`, role, status: 'active', nombres, apellidos: 'Prueba', assigned_courses: [], ...extra });
  b.seed('DB_CORE', 'users', [user('usr_educ', 'docente', 'Elisa', { estamento: 'Docente', departamento: 'Párvulos', cargo: 'Educadora de párvulos' }), user('usr_pie2', 'pie', 'Pamela', { departamento: 'PIE' })]);
  b.seed('DB_CORE', 'spaces', [
    { id: 'spc_s1', name: 'Sala 1', edificio: 'ED_CICLO_MENOR', tipo: 'sala', capacidad: 30, reservable: false, orden: 1 },
    { id: 'spc_bib', name: 'Biblioteca', edificio: 'ED_MATRIZ', tipo: 'biblioteca', capacidad: 40, reservable: true, orden: 1, ubicacion: 'Primer piso' },
    { id: 'spc_gim', name: 'Gimnasio', edificio: 'ED_COMUNES', tipo: 'gimnasio', capacidad: 80, reservable: true, orden: 1, encargado_id: 'usr_para' },
  ]);
  b.seed('DB_CORE', 'courses', [
    { id: 'crs_pk', name: 'Pre Kínder A', ciclo: 'Educación parvularia', orden: 0, status: 'activo', anio: b.year, jornada: 'manana', sala_id: 'spc_s1', profesor_jefe_id: 'usr_educ', profesor_pie_id: 'usr_pie', equipo_pie_ids: ['usr_pie2'] },
    { id: 'crs_1ma', name: '1° Medio A', ciclo: 'Enseñanza media', orden: 10, status: 'activo', anio: b.year, jornada: 'manana' },
  ]);
  const blocks: Record<string, unknown>[] = [];
  const slots = [
    ['08:00', '08:45'],
    ['08:45', '09:30'],
    ['09:45', '10:30'],
    ['10:30', '11:15'],
    ['11:30', '12:15'],
  ];
  for (let d = 1; d <= 5; d++) {
    slots.forEach(([start, end], i) => {
      blocks.push({ id: `blk_pk${d}${i}`, user_id: 'usr_educ', day: d, course_id: 'crs_pk', start, end, type: 'clase', subject: i < 2 ? 'Lenguaje verbal' : 'Pensamiento matemático' });
      blocks.push({ id: `blk_ma${d}${i}`, user_id: 'usr_conv', day: d, course_id: 'crs_1ma', start, end, type: 'clase', subject: i % 2 ? 'Historia' : 'Inglés' });
    });
    blocks.push({ id: `blk_pp${d}`, user_id: 'usr_pie', day: d, course_id: 'crs_pk', start: '09:45', end: '10:30', type: 'codocencia', subject: '' });
    blocks.push({ id: `blk_nl${d}`, user_id: 'usr_educ', day: d, start: '14:00', end: '15:30', type: 'no_lectivo', subject: 'Preparación' });
  }
  blocks.push({ id: 'blk_bib', user_id: 'usr_conv', day: wd, course_id: 'crs_1ma', start: '12:15', end: '13:00', type: 'clase', subject: 'Lectura', space_id: 'spc_bib' });
  b.seed('DB_GESTION', 'schedule_blocks', blocks);
  b.seed('DB_GESTION', 'school_weeks', [{ id: 'wk_e2e', inicio: monday, fin: addDays(monday, 4), tipo: 'lectiva', semestre: 2 }]);
  b.seed('DB_GESTION', 'absences', [
    { id: 'abs_educ', user_id: 'usr_educ', date_from: addDays(monday, wd - 1), date_to: addDays(monday, wd - 1), kind: 'administrativo', jornada: 'completa', replacement_mode: 'blocks', block_coverages: [{ date: addDays(monday, wd - 1), block_id: `blk_pk${wd}0`, start: '08:00', end: '08:45', user_id: 'usr_pie2' }] },
  ]);
  b.seed('DB_GESTION', 'class_suspensions', [{ id: 'sus_e2e', date_from: addDays(monday, 4), date_to: addDays(monday, 4), courses: ['crs_1ma'], jornada: 'ambas', reason: 'Salida pedagógica' }]);
  b.seed('DB_GESTION', 'weekly_matrix', [
    { id: 'mtx_ajedrez', category: 'TALLER_ACLE', day: 1, start: '15:30', end: '17:00', title: 'Ajedrez', group: 'Segundo ciclo', space_id: 'spc_bib', valid_from: '', valid_to: '', excluded_dates: [addDays(monday, 7)], participant_ids: [] },
    { id: 'mtx_futbol', category: 'TALLER_ACLE', day: 3, start: '15:30', end: '17:00', title: 'Fútbol', group: '', space_id: 'spc_gim', valid_from: '', valid_to: addDays(today, -3), excluded_dates: [], participant_ids: [] },
    { id: 'mtx_refuerzo', category: 'REFORZAMIENTO', day: 2, start: '10:00', end: '11:30', title: 'Reforzamiento de lectura', group: 'Primer ciclo', space_id: 'spc_bib', valid_from: '', valid_to: addDays(today, 30), excluded_dates: [], participant_ids: [] },
    { id: 'mtx_consejo', category: 'REUNION_FIJA', day: 1, start: '14:30', end: '15:45', title: 'Consejo de profesores', group: 'Todos', space_id: '', valid_from: '', valid_to: '', excluded_dates: [], participant_ids: [] },
    { id: 'mtx_gim', category: 'USO_ESPACIO', day: 4, start: '08:00', end: '09:30', title: 'Ed. Física 1° Básico A', group: '', space_id: 'spc_gim', valid_from: '', valid_to: '', excluded_dates: [], participant_ids: [] },
  ]);
}
