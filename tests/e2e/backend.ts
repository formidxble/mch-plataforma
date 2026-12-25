/**
 * Backend simulado para E2E: los 3 routers reales (misma configuración que producción, vía `service.ts`)
 * sobre el simulador del motor headless. Datos 100 % ficticios (dominio example.cl).
 */
import { coreService } from '../../backends/api-core/src/service';
import { libroService } from '../../backends/api-libro/src/service';
import { materialService } from '../../backends/api-material/src/service';
import { createRouter, santiagoYear, type ApiResponse } from '../../backends/shared/router';
import type { ServiceName } from '../../backends/shared/schema';
import { HeadlessBook } from '../../backends/shared/sheets_engine';
import type { GoogleTokenInfo, HttpClient } from '../../backends/shared/types';
import { bootstrapService, createServiceEnvs, createSimEnv, FakeMail, SERVICES, TEST_SECRET } from '../unit/simulator';

export const CLIENT_ID = 'cliente-e2e.apps.googleusercontent.com';
export const DOMAIN = 'example.cl';
export const FOLDERS = {
  LIBRO_EVIDENCIAS_FOLDER_ID: 'carpeta_evidencias_e2e',
  MATERIAL_ENTRADA_FOLDER_ID: 'carpeta_entrada_e2e01',
  MATERIAL_BANCO_FOLDER_ID: 'carpeta_banco_e2e001',
  MATERIAL_ARCHIVO_FOLDER_ID: 'carpeta_archivo_e2e01',
  MATERIAL_CUARENTENA_FOLDER_ID: 'carpeta_cuarentena_e2e',
  BACKUP_FOLDER_ID: 'carpeta_respaldos_e2e',
};

/** "ID token" de prueba con forma de JWT: `e2e.<correo en base64url>.firma`. */
export const idTokenFor = (email: string) => `e2e.${Buffer.from(email).toString('base64url')}.firma`;

/**
 * `separate`: cada servicio con sus propias propiedades, caché y lock, como en producción (hace falta para el cierre de
 * año). `now` y `activeYear`: momento del servidor y año activo; sin ellos, la fecha real.
 */
export function createBackend({ now = Date.now(), activeYear, separate = false }: { now?: number; activeYear?: number; separate?: boolean } = {}) {
  const year = activeYear ?? santiagoYear(now);
  const shared = createSimEnv();
  const envs = separate ? createServiceEnvs(year, now) : { API_CORE: shared, API_LIBRO: shared, API_MATERIAL: shared };
  const env = envs.API_CORE;
  env.clock.t = now;
  const mail = new FakeMail();
  const tokenInfo: GoogleTokenInfo = {
    fetch(idToken: string) {
      const [head, body] = idToken.split('.');
      const email = head === 'e2e' && body ? Buffer.from(body, 'base64url').toString('utf8') : '';
      if (!email) throw Object.assign(new Error('rechazado'), { code: 'AUTH_INVALID' });
      return { aud: CLIENT_ID, iss: 'https://accounts.google.com', sub: `g-${email}`, email, email_verified: 'true', hd: email.split('@')[1], exp: String(Math.floor(env.clock.now() / 1000) + 3600) };
    },
  };
  const http: HttpClient = { request: () => ({ status: 200, body: JSON.stringify({ choices: [{ message: { content: 'Síntesis de prueba generada por el simulador.' } }] }) }) };

  for (const s of SERVICES) {
    const { props } = envs[s];
    props.set('JWT_SECRET', TEST_SECRET);
    props.set('GOOGLE_CLIENT_ID', CLIENT_ID);
    props.set('ALLOWED_DOMAIN', DOMAIN);
    props.set('ACTIVE_YEAR', String(year));
    props.set('GROQ_KEYS', 'clave-ficticia-e2e');
    for (const [k, v] of Object.entries(FOLDERS)) props.set(k, v);
    if (!separate) bootstrapService(env, s, year);
  }

  const logger = { error: () => {}, warn: () => {} };
  const routers = {
    API_CORE: createRouter({ service: 'API_CORE', version: 'e2e', schema: env.schema, deps: { ...envs.API_CORE }, logger, ...coreService({ tokenInfo: () => tokenInfo, drive: () => env.drive, mail: () => mail }) }),
    API_LIBRO: createRouter({ service: 'API_LIBRO', version: 'e2e', schema: env.schema, deps: { ...envs.API_LIBRO }, logger, ...libroService({ drive: () => env.drive, http: () => http, mail: () => mail }) }),
    API_MATERIAL: createRouter({ service: 'API_MATERIAL', version: 'e2e', schema: env.schema, deps: { ...envs.API_MATERIAL }, logger, ...materialService({ drive: () => env.drive, http: () => http }) }),
  };

  function book(key: string, y = year): HeadlessBook {
    const def = env.schema.books[key]!;
    const prop = def.sharding === 'yearly' ? `${key}_${y}_ID` : `${key}_ID`;
    return new HeadlessBook(def, envs[def.ownerService].props.get(prop)!, env, env.schema.engine);
  }
  /** `y`: libro anual de otro año (debe existir: ver `addYear`). */
  function seed(bookKey: string, table: string, records: Record<string, unknown>[], y = year) {
    book(bookKey, y).mutate(records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });
  }
  function rows(bookKey: string, table: string, y = year) {
    return book(bookKey, y).sync({ sinceRev: 0, tables: [table] }).changes[table]?.upserts ?? [];
  }
  /** Reemplaza un registro sembrado, sobre su revisión vigente. */
  function edit(bookKey: string, table: string, id: string, data: Record<string, unknown>, y = year) {
    const cur = rows(bookKey, table, y).find((r) => r.id === id);
    book(bookKey, y).mutate([{ table, op: 'upsert' as const, id, expectedRev: cur?.rev ?? 0, data }], { userId: 'usr_semilla' });
  }
  /** Crea los libros anuales de API_CORE de otro año, sin cambiar el año activo. */
  function addYear(y: number) {
    bootstrapService(env, 'API_CORE', y);
  }
  function handle(service: ServiceName, body: string | undefined): ApiResponse {
    return routers[service].handlePost(body);
  }
  return { env, envs, year, mail, seed, edit, rows, addYear, handle };
}

export type Backend = ReturnType<typeof createBackend>;

/** Colegio ficticio mínimo: 2 cursos, 7 funcionarios, 3 estudiantes, horario, espacio y material. */
export function seedSchool(b: Backend, today: string, weekday: number) {
  const user = (id: string, role: string, nombres: string, extra: Record<string, unknown> = {}) => ({ id, email: `${id.slice(4)}@${DOMAIN}`, role, status: 'active', nombres, apellidos: 'Prueba', assigned_courses: [], ...extra });
  b.seed('DB_CORE', 'courses', [
    { id: 'crs_1a', name: '1° Básico A', ciclo: 'Primer ciclo', orden: 1, status: 'activo', anio: b.year, profesor_jefe_id: 'usr_docente' },
    { id: 'crs_2a', name: '2° Básico A', ciclo: 'Primer ciclo', orden: 2, status: 'activo', anio: b.year },
  ]);
  b.seed('DB_CORE', 'users', [
    user('usr_admin', 'admin', 'Adela'),
    user('usr_utp', 'directivo_utp', 'Ulises', { cumpleanos: today.slice(5) }),
    user('usr_docente', 'docente', 'Daniela', { assigned_courses: ['crs_1a'] }),
    user('usr_conv', 'convivencia', 'Camilo'),
    user('usr_pie', 'pie', 'Paula', { assigned_courses: ['crs_1a'] }),
    user('usr_enf', 'asistente_enfermeria', 'Elena', { assigned_courses: ['crs_1a', 'crs_2a'] }),
    user('usr_para', 'paradocente', 'Patricio'),
  ]);
  b.seed('DB_CORE', 'students', [
    { id: 'stu_1', course_id: 'crs_1a', status: 'activo', nombres: 'Ana', apellido_paterno: 'Ficticia', apellido_materno: 'Uno', flags: { pie: true } },
    { id: 'stu_2', course_id: 'crs_1a', status: 'activo', nombres: 'Bruno', apellido_paterno: 'Ficticio', apellido_materno: 'Dos' },
    { id: 'stu_3', course_id: 'crs_2a', status: 'activo', nombres: 'Carla', apellido_paterno: 'Ficticia', apellido_materno: 'Tres' },
  ]);
  // Dotación del año siguiente (nombres ficticios): Ana con SR y SEP disponibles; Bruno sobre el máximo SR.
  b.seed('DB_CORE', 'staffing_config', [{ id: 'stc_2027', anio: 2027, tabla6535: {}, cursos: [{ id: '1MA', nombre: '1° Medio A', ciclo: 'Media', orden: 1, jornada: 'manana', horas_plan: 42 }, { id: '1MB', nombre: '1° Medio B', ciclo: 'Media', orden: 2, jornada: 'manana', horas_plan: 42 }] }]);
  b.seed('DB_CORE', 'staffing_teachers', [
    { id: 'stt_ana', anio: 2027, user_id: '', nombre: 'Ana María Prueba Ejemplo', depto: 'Lenguaje', ciclo: 'Media', vacante: false, horas: { sr_tit: 30, sr_cta: 0, sep_tit: 0, sep_cta: 6, pie_tit: 0, pie_cta: 0 } },
    { id: 'stt_bruno', anio: 2027, user_id: '', nombre: 'Bruno Ejemplo Soto', depto: 'Matemática', ciclo: 'Media', vacante: false, horas: { sr_tit: 20, sr_cta: 0, sep_tit: 0, sep_cta: 0, pie_tit: 0, pie_cta: 0 } },
  ]);
  b.seed('DB_CORE', 'staffing_assignments', [
    { id: 'sta_len_a', anio: 2027, docente_id: 'stt_ana', asignatura: 'len', tipo: 'SR', horas: 6, cursos: ['1MA'] },
    { id: 'sta_ori_a', anio: 2027, docente_id: 'stt_ana', asignatura: 'ori', tipo: 'SR', horas: 1, cursos: ['1MA'] },
    { id: 'sta_mat', anio: 2027, docente_id: 'stt_bruno', asignatura: 'mat', tipo: 'SR', horas: 20, cursos: ['1MA', '1MB'] },
  ]);
  b.seed('DB_CORE', 'spaces', [{ id: 'spc_lab', name: 'Laboratorio de ciencias', tipo: 'laboratorio', capacidad: 30, reservable: true, orden: 1 }]);
  b.seed('DB_GESTION', 'schedule_blocks', [
    { id: 'blk_d1', user_id: 'usr_docente', day: weekday, course_id: 'crs_1a', start: '08:00', end: '09:30', type: 'clase', subject: 'Lenguaje' },
    { id: 'blk_d2', user_id: 'usr_docente', day: weekday, course_id: 'crs_1a', start: '10:00', end: '11:30', type: 'clase', subject: 'Matemática' },
  ]);
  b.seed('DB_GESTION', 'calendar_events', [{ id: 'cal_hoy', date: today, title: 'Consejo de profesores', time: '16:00', section: 'COLEGIO', web: false }]);
  const file = b.env.drive.seed({ id: 'archivo_banco_0001', name: 'guia-fracciones.pdf', parents: [FOLDERS.MATERIAL_BANCO_FOLDER_ID] });
  b.seed('DB_MATERIAL', 'materials', [
    { id: 'mat_guia', name: 'Guía de fracciones', curso: '1b', asignatura: 'matematica', unidad: '2', kind: 'guia', status: 'activo', drive_id: file.id, folder_id: FOLDERS.MATERIAL_BANCO_FOLDER_ID, author_id: 'usr_utp', oas: ['oa_1b_matematica_5'], anio: 2026, file_kind: 'pdf' },
    // Material traído del banco anterior: se abre en Drive (no se descarga por la API).
    { id: 'mat_legado', name: '2023-05-02_Lectura_comprensiva.pdf', curso: '2b', asignatura: 'lenguaje-y-comunicacion', unidad: '1', kind: 'lectura', status: 'activo', drive_id: 'archivo_legado_0001', folder_id: 'carpeta_anterior_01', oas: [], oas_legacy: ['OA 4'], anio: 2023, file_kind: 'pdf', source: 'banco_anterior', origen: 'Banco anterior' },
  ]);
  b.seed('DB_MATERIAL', 'unit_plannings', [{ id: 'upl_fracciones', title: 'Fracciones', curso: '1b', asignatura: 'matematica', unidad: '2', anio: 2026, oas: ['oa_1b_matematica_5'], status: 'borrador', author_id: 'usr_docente', lessons: [{ numero: 1, fecha_estimada: '', objetivo: 'Repartir en partes iguales', actividades: '', evaluacion: '', material_ids: [] }], observations: '' }]);
}
