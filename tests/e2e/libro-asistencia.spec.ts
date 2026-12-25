/** Área Asistencia del Libro: planilla, choques, panel, certificados, suspensiones, control y cargas (datos ficticios). */
import { buildXlsx } from '../../apps/web/src/lib/xlsx';
import { expect, test } from './fixtures';

// Miércoles 20 de mayo de 2026, 11:00 en Chile.
test.use({ simulador: { now: Date.parse('2026-05-20T15:00:00Z') } });

const abrir = (page: import('@playwright/test').Page, seg = '') => page.goto(`/#/libro/asistencia${seg}`);
const PDF = { name: 'certificado.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') };
const SIN_DESBORDE = () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;

test('la planilla se marca con un clic, guarda en lote y descuenta lo que no tenía fecha', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'attendance', [{ id: 'att_migrado_202605', course_id: 'crs_1a', student_id: 'stu_1', month: '2026-05', days: {}, totals: { ausentes: 3 } }]);
  backend.seed('DB_CORE', 'variables', [{ id: 'var_dias_sin_clases', value: { '2026-05-21': 'Feriado de prueba' } }]);
  await login('para');
  await abrir(page);
  await page.getByLabel('Curso').selectOption({ label: '1° Básico A' });
  await expect(page.getByText('3 inasistencias sin fecha')).toBeVisible();
  await page.getByRole('gridcell', { name: 'Ficticia Uno Ana, 18: sin marca' }).click();
  await page.getByRole('radio', { name: 'Atraso' }).click();
  await page.getByRole('gridcell', { name: 'Ficticio Dos Bruno, 18: sin marca' }).click();
  await expect(page.getByRole('gridcell', { name: 'Ficticia Uno Ana, 21: Feriado de prueba' })).toBeVisible();
  // Teclado: flecha y letra.
  await page.getByRole('gridcell', { name: 'Ficticio Dos Bruno, 18: atraso' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('p');
  await expect(page.getByText('3 cambios sin guardar')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Asistencia guardada (3 cambios).')).toBeVisible();
  const rows = backend.rows('DB_LIBRO', 'attendance');
  expect(rows.find((r) => r.student_id === 'stu_1')).toMatchObject({ days: { '18': { st: 'A' } }, totals: { ausentes: 3 }, totals_base: { ausentes: 2 } });
  expect(rows.find((r) => r.student_id === 'stu_2')).toMatchObject({ days: { '18': { st: 'T' }, '19': { st: 'P' } } });
  expect(await page.evaluate(SIN_DESBORDE)).toBe(true);
});

test('si otra persona cambia la misma celda, no se pisa y se decide qué dejar', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'attendance', [{ id: 'att_stu_1_202605', course_id: 'crs_1a', student_id: 'stu_1', month: '2026-05', days: { '04': { st: 'P' } }, totals: { presentes: 1, registrados: 1 } }]);
  await login('conv');
  await abrir(page, '/planilla');
  await page.getByLabel('Curso').selectOption({ label: '1° Básico A' });
  await page.getByRole('gridcell', { name: 'Ficticia Uno Ana, 18: sin marca' }).click();
  backend.edit('DB_LIBRO', 'attendance', 'att_stu_1_202605', { course_id: 'crs_1a', student_id: 'stu_1', month: '2026-05', days: { '04': { st: 'P' }, '18': { st: 'J' } }, totals: { ausentes: 1, justificados: 1, presentes: 1, registrados: 2 } });
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Otra persona cambió una celda que usted también marcó:')).toBeVisible();
  expect(backend.rows('DB_LIBRO', 'attendance')[0]).toMatchObject({ days: { '18': { st: 'J' } } });
  await page.getByRole('button', { name: 'Dejar lo guardado' }).click();
  await expect(page.getByRole('gridcell', { name: 'Ficticia Uno Ana, 18: inasistencia justificada' })).toBeVisible();
  await expect(page.getByText('Sin cambios')).toBeVisible();
});

test('panel del docente: solo sus cursos, solo lectura y situación frente al 85 %', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'attendance', [
    { id: 'att_m1', course_id: 'crs_1a', student_id: 'stu_1', month: '2026-03', days: {}, totals: { ausentes: 20 } },
    { id: 'att_m2', course_id: 'crs_1a', student_id: 'stu_1', month: '2026-04', days: { '06': { st: 'J' } }, totals: { ausentes: 9, justificados: 4 } , totals_base: { ausentes: 8, justificados: 3 } },
  ]);
  await login('docente');
  await abrir(page);
  await expect(page.getByRole('row', { name: /Ficticia Uno Ana/ })).toContainText('Llega con justificados');
  await expect(page.getByRole('row', { name: /Ficticio Dos Bruno/ })).toContainText('Cumple');
  await page.getByRole('link', { name: 'Ficticia Uno Ana' }).click();
  await expect(page.getByText('Excede el máximo en 2 días')).toBeVisible();
  await expect(page.getByText('Justificados: 6 de abril')).toBeVisible();
  expect(await page.evaluate(SIN_DESBORDE)).toBe(true);
  await page.goto('/#/estudiantes/stu_1');
  await page.getByRole('tab', { name: '% de asistencia' }).or(page.getByRole('button', { name: '% de asistencia' })).click();
  await expect(page.getByText('Excede el máximo en 2 días')).toBeVisible();
  await abrir(page, '/planilla');
  await expect(page.getByText('Su perfil puede ver la asistencia, pero no marcarla.')).toBeVisible();
});

test('certificado sin estudiante: queda por asignar y al asignarlo marca los días hábiles', async ({ page, backend, login }) => {
  await login('conv');
  await abrir(page, '/justificaciones');
  await page.getByRole('button', { name: 'Subir certificados' }).click();
  const modal = page.getByRole('dialog');
  await modal.locator('input[type=file]').setInputFiles(PDF);
  await modal.getByRole('button', { name: 'Guardar certificado' }).click();
  await expect(page.getByText('1 certificado espera estudiante')).toBeVisible();
  expect(backend.rows('DB_LIBRO', 'evidences')[0]).toMatchObject({ scope_type: 'por_asignar', confidentiality: 'area' });
  await page.getByRole('button', { name: 'Abrir' }).click();
  await modal.getByLabel('Desde').fill('2026-05-08');
  await modal.getByLabel('Hasta').fill('2026-05-11');
  await modal.getByRole('searchbox').fill('ana fict');
  await modal.getByRole('button', { name: /Ficticia Uno Ana/ }).click();
  await expect(modal.getByText('2 días hábiles')).toBeVisible();
  await modal.getByRole('button', { name: 'Guardar y marcar los días' }).click();
  await expect(page.getByRole('row', { name: /Ficticia Uno Ana/ })).toContainText('Aplicado');
  const ev = backend.rows('DB_LIBRO', 'evidences')[0]!;
  expect(ev).toMatchObject({ student_id: 'stu_1', cert_dates: { inicio: '2026-05-08', termino: '2026-05-11', dias_habiles: 2 } });
  expect(backend.rows('DB_LIBRO', 'attendance')[0]).toMatchObject({ days: { '08': { st: 'J', just_ev: ev.id }, '11': { st: 'J', just_ev: ev.id } }, totals: { justificados: 2 } });
});

test('suspensión: marca los días aparte y al anular dejan de contar como suspensión', async ({ page, backend, login }) => {
  await login('conv');
  await abrir(page, '/suspensiones');
  await page.getByRole('button', { name: 'Registrar suspensión' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByRole('searchbox').fill('bruno');
  await modal.getByRole('button', { name: /Ficticio Dos Bruno/ }).click();
  await modal.getByLabel('Desde').fill('2026-05-19');
  await modal.getByLabel('Hasta').fill('2026-05-20');
  await modal.getByLabel('Motivo').fill('Motivo de prueba');
  await modal.getByRole('button', { name: 'Registrar' }).click();
  await expect(page.getByRole('row', { name: /Ficticio Dos Bruno/ })).toContainText('Al día');
  expect(backend.rows('DB_LIBRO', 'attendance')[0]).toMatchObject({ days: { '19': { st: 'A', note: 'Suspensión' } }, totals: { ausentes: 2 } });
  await abrir(page, '/planilla');
  await page.getByLabel('Curso').selectOption({ label: '1° Básico A' });
  await expect(page.getByRole('gridcell', { name: 'Ficticio Dos Bruno, 19: suspensión' })).toBeVisible();
  await abrir(page, '/suspensiones');
  await page.getByRole('button', { name: 'Abrir' }).click();
  await modal.getByRole('button', { name: 'Anular' }).click();
  await modal.getByLabel('Motivo de la anulación').fill('Se revoca la medida');
  await modal.getByRole('button', { name: 'Anular suspensión' }).click();
  await expect(page.getByText('Sin suspensiones registradas.')).toBeVisible();
  expect(backend.rows('DB_LIBRO', 'attendance')[0]).toMatchObject({ days: { '19': { st: 'A' } } });
});

test('control: días sin tomar y carga desde Excel con contradicciones a la vista', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'attendance', [
    { id: 'att_a', course_id: 'crs_1a', student_id: 'stu_1', month: '2026-03', days: {}, totals: { ausentes: 5 } },
    { id: 'att_b', course_id: 'crs_1a', student_id: 'stu_2', month: '2026-04', days: { '06': { st: 'A' }, '07': { st: 'A' } }, totals: { ausentes: 2 } },
  ]);
  await login('utp');
  await abrir(page, '/control');
  await expect(page.getByRole('row', { name: /1° Básico A/ })).toContainText('días');
  await page.getByRole('row', { name: /1° Básico A/ }).getByRole('button', { name: 'Revisar' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel(/20-05-2026/).check();
  await modal.getByRole('button', { name: 'Nadie faltó: todos presentes' }).click();
  await expect(page.getByText('Todos presentes en los días elegidos.')).toBeVisible();
  await modal.getByLabel(/19-05-2026/).check();
  await modal.getByLabel('O el curso no tuvo clases por').fill('Salida de prueba');
  await modal.getByRole('button', { name: 'Guardar como día sin clases' }).click();
  await expect(modal.getByLabel(/19-05-2026/)).toHaveCount(0);
  await modal.getByRole('button', { name: 'Cerrar' }).click();

  const xlsx = buildXlsx([{ name: '1BA', rows: [['Estudiante', 'Marzo', 'Abril'], ['Ana Ficticia Uno', 4, 2], ['Bruno Ficticio Dos', '', 1], ['Persona Inexistente', 1, '']] }]);
  await page.getByLabel('Archivo de inasistencias').setInputFiles({ name: 'inasistencias.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(xlsx) });
  await expect(page.getByText('2 cambios por aplicar')).toBeVisible();
  await expect(page.getByText('Baja de 5 a 4 inasistencias')).toBeVisible();
  await expect(page.getByText('Ya hay 2 inasistencias con fecha y el archivo dice 1')).toBeVisible();
  await expect(page.getByText(/Persona Inexistente\. No está en la nómina/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Aplicar 2 cambios' })).toBeDisabled();
  await page.getByLabel(/Revisé los 1 cambios con aviso/).check();
  await page.getByRole('button', { name: 'Aplicar 2 cambios' }).click();
  await expect(page.getByText('2 registros mensuales actualizados.')).toBeVisible();
  const rows = backend.rows('DB_LIBRO', 'attendance');
  expect(rows.find((r) => r.id === 'att_a')).toMatchObject({ totals: { ausentes: 4 } });
  expect(rows.find((r) => r.id === 'att_b')).toMatchObject({ totals: { ausentes: 2 } });
  expect(await page.evaluate(SIN_DESBORDE)).toBe(true);
});

test('la planilla se imprime sin controles y se descarga en Excel', async ({ page, login }) => {
  await login('para');
  await abrir(page);
  await page.getByLabel('Curso').selectOption({ label: '1° Básico A' });
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect((await descarga).suggestedFilename()).toBe('asistencia-1-Básico-A-2026-05.xlsx');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('heading', { name: 'Asistencia · 1° Básico A · Mayo 2026' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Atraso' })).toBeHidden();
  await expect(page.getByRole('row', { name: /Ficticia Uno Ana/ })).toBeVisible();
});

test('meses completados del sistema anterior: días, resto sin fecha y excedente de la planilla', async ({ page, backend, login }) => {
  backend.seed('DB_CORE', 'libro_config', [{ id: 'lcf_calendario', clave: 'calendario', dias_totales_clases: 180, dias_sin_clases: [{ fecha: '2026-05-08', motivo: 'Interferiado' }] }]);
  backend.seed('DB_LIBRO', 'attendance', [
    { id: 'att_c1', course_id: 'crs_1a', student_id: 'stu_1', month: '2026-04', days: { '06': { st: 'A' }, '07': { st: 'J' } }, totals: { ausentes: 5, justificados: 1, atrasos: 0, presentes: 0, registrados: 2 }, totals_base: { ausentes: 3, justificados: 0, atrasos: 0, presentes: 0, registrados: 0 }, source: 'migracion_prototipo' },
    { id: 'att_c2', course_id: 'crs_1a', student_id: 'stu_2', month: '2026-04', days: { '09': { st: 'A' } }, totals: { ausentes: 1, justificados: 0, atrasos: 0, presentes: 0, registrados: 1 }, planilla_excedente: { ausentes: [29] }, source: 'planilla_asistencia' },
  ]);
  await login('utp');
  await abrir(page);
  await page.getByLabel('Curso').selectOption({ label: '1° Básico A' });
  // Sin asistencia en el mes en curso, abre el último mes con datos.
  await expect(page.getByLabel('Mes')).toHaveValue('2026-04');
  await expect(page.getByText('3 inasistencias sin fecha')).toBeVisible();
  await expect(page.getByText('La planilla anterior marcaba 1 día que no cabe en el total del mes')).toBeVisible();
  await page.getByRole('link', { name: 'Ficticia Uno Ana' }).click();
  await expect(page.getByText('3 inasistencias sin fecha')).toBeVisible();
  await expect(page.getByText('Justificados: 7 de abril')).toBeVisible();
  await abrir(page, '/control');
  await expect(page.getByRole('row', { name: /1° Básico A/ })).toContainText('Abr');
  await page.getByLabel('Fecha').fill('2026-05-21');
  await page.getByLabel('Motivo').fill('Feriado de prueba');
  await page.getByRole('button', { name: 'Agregar' }).click();
  await expect(page.getByRole('cell', { name: 'Feriado de prueba' })).toBeVisible();
  expect(backend.rows('DB_CORE', 'libro_config')[0]).toMatchObject({ dias_totales_clases: 180, dias_sin_clases: [{ fecha: '2026-05-08', motivo: 'Interferiado' }, { fecha: '2026-05-21', motivo: 'Feriado de prueba' }] });
});
