/**
 * Ensayo del cambio de año (domingo 27-12-2026) con los 3 servicios separados, como en producción: cierre con una falla
 * en API_LIBRO, reanudación, 2026 solo para consulta, paso de curso y plataforma funcionando en 2027.
 */
import type { Page } from '@playwright/test';
import { copyAudit } from '../unit/simulator';
import { FOLDERS, type Backend } from './backend';
import { expect, goTo, test } from './fixtures';

const DOMINGO = Date.UTC(2026, 11, 27, 14, 0, 0); // 11:00 en Chile
test.use({ simulador: { now: DOMINGO, separate: true } });

/** Colegio 2026: 1° A con repitente y retirado, 4° Medio que egresa, y registros del año en el Libro. */
function sembrar2026(b: Backend) {
  b.seed('DB_CORE', 'courses', [{ id: 'crs_4ma', name: '4° Medio A', ciclo: 'Media', orden: 13, status: 'activo', anio: 2026 }]);
  b.seed('DB_CORE', 'students', [
    { id: 'stu_4', course_id: 'crs_1a', status: 'activo', nombres: 'Diego', apellido_paterno: 'Ficticio', apellido_materno: 'Cuatro' },
    { id: 'stu_5', course_id: 'crs_4ma', status: 'activo', nombres: 'Elisa', apellido_paterno: 'Ficticia', apellido_materno: 'Cinco' },
  ]);
  b.edit('DB_CORE', 'courses', 'crs_2a', { id: 'crs_2a', name: '2° Básico A', ciclo: 'Primer ciclo', orden: 2, status: 'activo', anio: 2026, profesor_jefe_id: 'usr_dos' });
  b.seed('DB_CORE', 'users', [{ id: 'usr_dos', email: 'dos@example.cl', role: 'docente', status: 'active', nombres: 'Dora', apellidos: 'Prueba', assigned_courses: ['crs_2a'] }]);
  const ev = (id: string, student_id: string, course_id: string, summary: string) => ({ id, student_id, course_id, date: '2026-05-04', area: 'docente', kind: 'anotacion', author_id: 'usr_utp', confidentiality: 'normal', status: 'registrado', summary, details: { polaridad: 'positiva' } });
  b.seed('DB_LIBRO', 'student_events', [ev('sev_ana', 'stu_1', 'crs_1a', 'Ayudó a ordenar la biblioteca.'), ev('sev_carla', 'stu_3', 'crs_2a', 'Expuso muy bien su proyecto.')]);
  b.seed('DB_LIBRO', 'agreements', [{ id: 'agr_ana', scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', text: 'Leer en casa cada día', due_date: '2026-11-30', responsible_id: 'usr_docente', responsible_name: 'Daniela Prueba', status: 'pendiente', history: [] }]);
  b.seed('DB_LIBRO', 'attendance', [{ id: 'att_stu_1_202605', student_id: 'stu_1', course_id: 'crs_1a', month: '202605', days: { '04': { st: 'A' }, '05': { st: 'T' } }, totals: { ausentes: 1 } }]);
}
async function abrirAnio(page: Page) {
  await goTo(page, 'Año, respaldo y plataforma');
  await expect(page.getByRole('table', { name: 'Estado del cierre por servicio' })).toBeVisible();
}
const fila = (page: Page, servicio: string) => page.getByRole('table', { name: 'Estado del cierre por servicio' }).getByRole('row', { name: new RegExp(servicio) });
const cerrarTodo = (b: Backend, servicios: ('API_CORE' | 'API_LIBRO' | 'API_MATERIAL')[], token: string) => {
  for (const s of servicios) expect(b.handle(s, JSON.stringify({ action: 'admin.closeYear', token, payload: { year: 2026, confirm: 'CERRAR 2026' } }))).toMatchObject({ ok: true });
};
const tokenDe = (page: Page) => page.evaluate(() => Object.values(sessionStorage).map(String).join(' ').match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/)?.[0] ?? '');

test('ensayo completo: cierre con falla en API_LIBRO, reanudar, 2026 consultable, paso de curso y 2027 en marcha', async ({ page, login, backend }) => {
  test.setTimeout(120_000);
  sembrar2026(backend);
  await login('admin');
  await abrirAnio(page);
  await expect(fila(page, 'API_LIBRO')).toContainText('por cerrar');
  await expect(page.getByText('Se habilita después de cerrar el año 2026')).toBeVisible();

  // Falla en API_LIBRO: Drive no deja escribir el respaldo.
  const drive = backend.env.drive;
  const crear = drive.createFile;
  drive.createFile = () => {
    throw new Error('Drive no responde');
  };
  await page.getByRole('button', { name: 'Cerrar año 2026' }).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.getByLabel('Escriba «CERRAR 2026» para confirmar').fill('CERRAR 2026');
  await dialogo.getByRole('button', { name: 'Cerrar año', exact: true }).click();
  await expect(dialogo.getByRole('alert')).toContainText('El cierre se detuvo');
  expect(backend.envs.API_CORE.props.get('ACTIVE_YEAR')).toBe('2026');
  drive.createFile = crear;

  // Se recarga la página a medio camino: la pantalla sigue ofreciendo 2026, nunca 2027.
  await page.reload();
  await expect(page.getByRole('button', { name: /(Cerrar año|Completar cierre de) 2026/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: /Cerrar año 2027/ })).toHaveCount(0);
  await page.getByRole('button', { name: /(Cerrar año|Completar cierre de) 2026/ }).click();
  await dialogo.getByLabel('Escriba «CERRAR 2026» para confirmar').fill('CERRAR 2026');
  await dialogo.getByRole('button', { name: 'Cerrar año', exact: true }).click();
  await expect(dialogo.getByRole('status')).toContainText('Cierre completo');
  await expect(dialogo.getByTestId('pasos-manuales')).toContainText('En API_LIBRO, agregue la propiedad DB_AUDIT_2027_ID');
  for (const s of ['API_CORE', 'API_LIBRO', 'API_MATERIAL'] as const) expect(backend.envs[s].props.get('ACTIVE_YEAR')).toBe('2027');

  // Bitácora: se copia en Apps Script y la pantalla lo confirma.
  copyAudit(backend.envs, 'API_LIBRO', 2027);
  copyAudit(backend.envs, 'API_MATERIAL', 2027);
  await dialogo.getByRole('button', { name: 'Recargar la plataforma' }).click();
  await expect(fila(page, 'API_LIBRO')).toContainText('2027');
  await expect(page.getByTestId('pasos-manuales')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cerrar año 2027' })).toBeDisabled();

  // Paso de curso: Ana pasa, Bruno repite, Diego se retira, Elisa egresa; Carla queda para otro día.
  await expect(page.getByTestId('paso-avance')).toHaveText('0 con el paso hecho · 5 todavía en su curso de 2026');
  await expect(page.getByLabel('Curso siguiente de 1° Básico A')).toHaveValue('crs_2a');
  await expect(page.getByLabel('Curso siguiente de 4° Medio A')).toHaveValue('egresado');
  await page.getByRole('button', { name: 'Lista de 1° Básico A' }).click();
  await page.getByLabel(/^Situación de Ficticio Dos/).selectOption('repite:crs_1a');
  await page.getByLabel(/^Situación de Ficticio Cuatro/).selectOption('retira:');
  await page.getByRole('checkbox', { name: '1° Básico A listo para pasar' }).check();
  await page.getByRole('checkbox', { name: '4° Medio A listo para pasar' }).check();
  await page.getByRole('button', { name: 'Vista previa del paso (2 cursos)' }).click();
  const origen = dialogo.getByRole('table', { name: 'Por curso de origen' });
  await expect(origen).toContainText('pasan a 2° Básico A');
  await expect(origen).toContainText('repiten en 1° Básico A');
  await expect(origen).toContainText('se retiran');
  await expect(origen).toContainText('egresan');
  await expect(dialogo.getByRole('table', { name: 'Cómo quedan los cursos' }).getByRole('row', { name: /2° Básico A/ })).toContainText('1');
  expect(backend.rows('DB_CORE', 'students').every((s) => s.promoted_year === undefined)).toBe(true);
  await dialogo.getByLabel('Escriba «PASO 2027» para confirmar').fill('PASO 2027');
  await dialogo.getByRole('button', { name: 'Pasar de curso a 4' }).click();
  await expect(dialogo.getByRole('status')).toContainText('Paso de curso hecho');
  await dialogo.getByRole('button', { name: 'Listo' }).click();
  await expect(page.getByTestId('paso-avance')).toHaveText('4 con el paso hecho · 1 todavía en su curso de 2026');
  const est = (id: string) => backend.rows('DB_CORE', 'students').find((s) => s.id === id)!;
  const paso = (id: string) => [est(id).course_id, est(id).status, (est(id).historial_cursos as { situacion: string }[])[0]!.situacion];
  expect(['stu_1', 'stu_2', 'stu_4', 'stu_5'].map(paso)).toEqual([
    ['crs_2a', 'activo', 'promovido'],
    ['crs_1a', 'activo', 'repitente'],
    ['', 'retirado', 'retirado'],
    ['', 'egresado', 'egresado'],
  ]);

  // Corrección: Diego en realidad no se retira, pasa a 2° A.
  await page.getByRole('button', { name: /^Corregir a Ficticio Cuatro/ }).click();
  await page.getByLabel(/^Corrección de Ficticio Cuatro/).selectOption('cambia:crs_2a');
  await page.getByRole('button', { name: 'Guardar corrección' }).click();
  await expect(page.getByText(/Se corrigió el paso de Ficticio Cuatro/)).toBeVisible();
  expect(paso('stu_4')).toEqual(['crs_2a', 'activo', 'promovido']);

  // El Libro en 2027: curso nuevo, año vacío y 2026 con el curso que correspondía, solo para consulta.
  await page.goto('/#/estudiantes/stu_1');
  await expect(page.getByText('Sin registros este año.')).toBeVisible();
  await expect(page.getByText('2° Básico A').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Años anteriores' }).click();
  await page.getByRole('button', { name: '2026', exact: true }).click();
  await expect(page.getByText('1° Básico A · año 2026, solo para consulta')).toBeVisible();
  await expect(page.getByText('Ayudó a ordenar la biblioteca.')).toBeVisible();
  await expect(page.getByText('Leer en casa cada día')).toBeVisible();
  await expect(page.getByRole('row', { name: 'mayo 1 0 1' })).toBeVisible();
  await expect(page.getByLabel('Estado del acuerdo')).toHaveCount(0);

  // Egresados y retirados salen de las listas, pero se pueden consultar.
  await goTo(page, 'Estudiantes');
  await expect(page.getByRole('link', { name: /Cinco Elisa/ })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Egresados y retirados' }).check();
  await expect(page.getByRole('link', { name: /Cinco Elisa/ })).toContainText('Egresado');
});

test('en 2027 se registra en el libro nuevo y el docente solo ve 2026 de los cursos que tenía', async ({ page, login, backend }) => {
  sembrar2026(backend);
  await login('admin');
  const token = await tokenDe(page);
  cerrarTodo(backend, ['API_LIBRO', 'API_MATERIAL', 'API_CORE'], token);
  // 2027: Daniela pasa a hacer clases en 2° A, donde está Carla (que en 2026 no era su estudiante).
  const docente = backend.rows('DB_CORE', 'users').find((u) => u.id === 'usr_docente')!;
  backend.edit('DB_CORE', 'users', 'usr_docente', { ...docente, assigned_courses: ['crs_2a'] });
  await page.evaluate(() => sessionStorage.clear());

  await login('docente');
  await page.goto('/#/estudiantes/stu_3');
  await page.getByRole('tab', { name: 'Años anteriores' }).click();
  await page.getByRole('button', { name: '2026', exact: true }).click();
  await expect(page.getByText('Se muestra lo registrado en los cursos que usted tenía asignados en 2026.')).toBeVisible();
  await expect(page.getByText('Expuso muy bien su proyecto.')).toHaveCount(0);

  // Asistencia, notas y registros con el año vacío.
  for (const t of ['Asistencia', 'Notas', 'Documentos']) {
    await page.getByRole('tab', { name: t }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
  await page.getByRole('main').getByRole('button', { name: 'Nuevo registro' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Nuevo registro' });
  await dialogo.getByLabel('Tipo', { exact: true }).selectOption('anotacion_pos');
  await dialogo.getByLabel('Detalle').fill('Primer registro del año nuevo.');
  await dialogo.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Registro guardado.')).toBeVisible();
  // El registro quedó en el libro 2027: el de 2026 sigue con los dos de siempre.
  const de2026 = JSON.parse(JSON.stringify(backend.handle('API_LIBRO', JSON.stringify({ action: 'sync', token, payload: { bookKey: 'DB_LIBRO', year: 2026, sinceRev: 0, tables: ['student_events'] } })))) as { data?: { changes: { student_events: { upserts: unknown[] } } } };
  expect(de2026.data!.changes.student_events.upserts).toHaveLength(2);
});

test('abre con los servicios desfasados: avisa y completa solo lo que falta', async ({ page, login, backend }) => {
  await login('admin');
  cerrarTodo(backend, ['API_CORE'], await tokenDe(page));
  await page.reload();
  await abrirAnio(page);
  await expect(page.getByRole('alert').filter({ hasText: 'El cierre de 2026 quedó incompleto.' })).toContainText('Falta API_LIBRO y API_MATERIAL');
  await expect(fila(page, 'API_CORE')).toContainText('cerrado');
  await expect(page.getByText('Complete primero el cierre de 2026.')).toBeVisible();
  await page.getByRole('button', { name: 'Completar cierre de 2026' }).click();
  const dialogo = page.getByRole('dialog');
  await expect(dialogo.getByRole('listitem').filter({ hasText: 'API_CORE' })).toContainText('ya cerrado');
  await dialogo.getByLabel('Escriba «CERRAR 2026» para confirmar').fill('CERRAR 2026');
  await dialogo.getByRole('button', { name: 'Cerrar año', exact: true }).click();
  await expect(dialogo.getByRole('status')).toContainText('Cierre completo');
  for (const s of ['API_LIBRO', 'API_MATERIAL'] as const) expect(backend.envs[s].props.get('ACTIVE_YEAR')).toBe('2027');
});

test('avisa si ACTIVE_YEAR no está fijada y no deja cerrar sin carpeta de respaldos', async ({ page, login, backend }) => {
  const { props } = backend.envs.API_LIBRO;
  props.map.delete('ACTIVE_YEAR');
  props.map.delete('BACKUP_FOLDER_ID');
  await login('admin');
  await abrirAnio(page);
  await expect(page.getByText('ACTIVE_YEAR sin fijar')).toBeVisible();
  await expect(page.getByTestId('pasos-manuales')).toContainText('En API_LIBRO, agregue la propiedad ACTIVE_YEAR con el valor 2026');
  await expect(page.getByText('Falta la propiedad BACKUP_FOLDER_ID en API_LIBRO')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cerrar año 2026' })).toHaveCount(0);
  props.set('BACKUP_FOLDER_ID', FOLDERS.BACKUP_FOLDER_ID);
  await page.getByRole('button', { name: 'Revisar de nuevo' }).click();
  await expect(page.getByRole('button', { name: 'Cerrar año 2026' })).toBeEnabled();
});
