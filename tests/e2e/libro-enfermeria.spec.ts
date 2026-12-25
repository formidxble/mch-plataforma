/** Área Enfermería del Libro: atención, accidente escolar, declaración y estadísticas protegidas (datos ficticios). */
import { expect, test } from './fixtures';

test.use({ simulador: { now: Date.parse('2026-05-20T15:00:00Z') } });
const SIN_DESBORDE = () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;
const at = (n: number, student: string, course: string, extra: Record<string, unknown> = {}) => ({ id: `sev_e${n}`, student_id: student, course_id: course, date: '2026-05-18', area: 'enfermeria', kind: 'atencion', status: 'registrado', summary: '', confidentiality: 'normal', flags: {}, author_id: 'usr_enf', details: { motivo: 'Dolor de cabeza', intervencion: 'Reposo breve', hora: '10:10' }, ...extra });
const ACCIDENTE = at(9, 'stu_1', 'crs_1a', { flags: { seguro_escolar: true }, details: { motivo: 'Caída', intervencion: 'Frío local', hora_accidente: '10:15', lugar_accidente: 'Patio central', tipo_accidente: 'escolar', circunstancias: 'Tropieza al correr', seguro: { activado: true, testigos: [{ nombre: 'Persona Testigo' }] } } });

test('la enfermera registra un accidente, imprime la declaración y sube la firmada', async ({ page, backend, login }) => {
  await login('enf');
  await page.goto('/#/libro/enfermeria');
  await page.getByRole('searchbox', { name: 'Estudiante' }).first().fill('ana');
  await page.getByRole('button', { name: /Ficticia Uno Ana/ }).click();
  await page.getByRole('button', { name: 'Golpe o caída' }).click();
  await page.getByLabel('Atención realizada').fill('Frío local y observación');
  await page.getByLabel('Es un accidente escolar').check();
  await page.getByRole('button', { name: 'Registrar accidente' }).click();
  await expect(page.getByText('Falta: hora del accidente, lugar, circunstancias.')).toBeVisible();
  await page.getByLabel('Hora del accidente').fill('10:30');
  await page.getByLabel('Lugar').fill('Gimnasio');
  await page.getByLabel('Circunstancias').fill('Choca jugando');
  await page.getByLabel(/Testigos/).fill('Persona Testigo');
  await page.getByRole('button', { name: 'Registrar accidente' }).click();
  await expect(page.getByText('Accidente guardado.')).toBeVisible();
  const e = backend.rows('DB_LIBRO', 'student_events').find((r) => r.kind === 'atencion')!;
  expect(e).toMatchObject({ area: 'enfermeria', confidentiality: 'normal', flags: { seguro_escolar: true }, details: { lugar_accidente: 'Gimnasio', seguro: { activado: true, testigos: [{ nombre: 'Persona Testigo' }] } } });

  await page.getByRole('tab', { name: 'Accidentes' }).click();
  await expect(page.getByText('1 accidente espera la declaración firmada.')).toBeVisible();
  await page.getByRole('link', { name: 'Declaración', exact: true }).click();
  const hoja = page.getByRole('article', { name: 'Declaración de accidente escolar' });
  await expect(hoja).toContainText('Gimnasio');
  await page.getByLabel('Documento de Persona Testigo').fill('Documento de prueba');
  await page.getByLabel('Domicilio').fill('Calle Ficticia 1');
  await expect(hoja).toContainText('Calle Ficticia 1');
  await expect(hoja).toContainText('Documento de prueba');
  await expect(hoja.locator('img')).toHaveCount(0);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Imprimir' })).toBeHidden();
  await expect(hoja).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  // Los datos de identificación escritos para la hoja no quedan guardados.
  expect(JSON.stringify(backend.rows('DB_LIBRO', 'student_events'))).not.toContain('Calle Ficticia');

  await page.getByRole('button', { name: 'Subir firmada' }).click();
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'firmada.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') });
  await page.getByRole('dialog').getByRole('button', { name: 'Subir', exact: true }).click();
  await expect(page.getByText('Declaración firmada', { exact: true })).toBeVisible();
  expect(backend.rows('DB_LIBRO', 'evidences')[0]).toMatchObject({ kind: 'declaracion_accidente', event_id: e.id, area: 'enfermeria', confidentiality: 'normal' });
  expect(await page.evaluate(SIN_DESBORDE)).toBe(true);
});

test('declaración en blanco y filtros de la lista', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'student_events', [at(1, 'stu_1', 'crs_1a'), at(2, 'stu_3', 'crs_2a', { details: { motivo: 'Tos', intervencion: 'Control' } }), ACCIDENTE]);
  await login('enf');
  await page.goto('/#/libro/enfermeria');
  await expect(page.getByRole('heading', { name: 'Atenciones (3)' })).toBeVisible();
  await page.getByLabel('Motivo', { exact: true }).selectOption('Fiebre o síntomas respiratorios');
  await expect(page.getByRole('heading', { name: 'Atenciones (1)' })).toBeVisible();
  await page.goto('/#/libro/enfermeria/seguro/blanco');
  const hoja = page.getByRole('article', { name: 'Declaración de accidente escolar' });
  await expect(hoja).toContainText('Instituto de Seguridad Laboral');
  await expect(hoja).not.toContainText('Ficticia');
});

test('estadísticas: completas para enfermería, protegidas para el resto', async ({ page, backend, login }) => {
  const nuevos = Array.from({ length: 7 }, (_, i) => ({ id: `stu_x${i}`, course_id: 'crs_1a', status: 'activo', nombres: `Persona ${i}`, apellido_paterno: 'Inventada', apellido_materno: '' }));
  backend.seed('DB_CORE', 'students', nuevos);
  backend.seed('DB_LIBRO', 'student_events', [...nuevos.map((x, i) => at(20 + i, x.id, 'crs_1a')), at(40, 'stu_3', 'crs_2a', { details: { motivo: 'Crisis de angustia', intervencion: 'Contención', hora: '12:00' } })]);
  await login('utp');
  await page.goto('/#/libro/enfermeria/estadisticas');
  await expect(page.getByRole('heading', { name: 'Enfermería · Todo el colegio · Año 2026' })).toBeVisible();
  await expect(page.getByRole('row', { name: /2° Básico A/ })).toContainText('Pocos casos');
  await expect(page.getByLabel('Periodo')).toHaveCount(0);
  await expect(page.getByText('Estudiantes con 3 o más atenciones')).toHaveCount(0);
  expect(await page.evaluate(SIN_DESBORDE)).toBe(true);
});

test('el docente no ve la lista de atenciones ni la declaración', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'student_events', [ACCIDENTE]);
  await login('docente');
  await page.goto('/#/libro/enfermeria/seguro/sev_e9');
  await expect(page.getByText('Hay menos de 5 estudiantes atendidos: no se muestra el detalle.')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Atenciones' })).toHaveCount(0);
  await expect(page.getByText('Patio central')).toHaveCount(0);
});

test('convivencia ve las estadísticas por curso y el informe en Excel', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'student_events', [at(1, 'stu_1', 'crs_1a'), at(2, 'stu_1', 'crs_1a'), at(3, 'stu_1', 'crs_1a', { confidentiality: 'area' }), ACCIDENTE]);
  await login('conv');
  await page.goto('/#/libro/enfermeria/estadisticas');
  await page.getByLabel('Ver', { exact: true }).selectOption('curso');
  await expect(page.getByRole('heading', { name: 'Enfermería · 1° Básico A · Año 2026' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Ficticia Uno Ana/ })).toContainText('4');
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect((await descarga).suggestedFilename()).toBe('enfermeria-anio-2026.xlsx');
});

test('accidentes completados del sistema anterior: sin hora ni lugar, pendientes de firma', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'student_events', [at(1, 'stu_1', 'crs_1a', { confidentiality: 'area', author_id: 'usr_otro', flags: { seguro_escolar: true }, details: { motivo: 'Caída', atencion: 'Frío local', seguro: { activado: true, declaracion: { calle: 'Calle Ficticia', numero: '12', comuna_residencia: 'Comuna Ficticia' } } } })]);
  await login('conv');
  await page.goto('/#/libro/enfermeria/accidentes');
  await expect(page.getByRole('row', { name: /Ficticia Uno Ana/ })).toContainText('Declaración firmada pendiente');
  await expect(page.getByRole('row', { name: /Ficticia Uno Ana/ })).toContainText('Sin indicar');
  await page.getByRole('link', { name: 'Declaración', exact: true }).click();
  const hoja = page.getByRole('article', { name: 'Declaración de accidente escolar' });
  await expect(hoja).toContainText('Calle Ficticia 12');
  await expect(hoja).toContainText('Frío local');
});
