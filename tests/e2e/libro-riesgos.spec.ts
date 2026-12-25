import { expect, test } from './fixtures';

test('riesgos: propone con los datos, crea el acuerdo de la medida y resume los cursos', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'grades', [{ id: 'grd_1', student_id: 'stu_1', course_id: 'crs_1a', period: 'S1', promedio_general: '3,2', asignaturas: [{ nombre: 'Lenguaje', final: '3,2' }] }]);
  await login('docente');
  await page.evaluate((y) => void (window.location.hash = `/libro/riesgos/curso/crs_1a/${y}`), backend.year);
  await page.getByRole('button', { name: 'Proponer con los datos' }).click();
  const m = page.getByRole('dialog');
  await m.getByLabel(/Aprendizajes descendidos/).uncheck();
  await m.getByRole('button', { name: 'Usar lo elegido' }).click();
  const r = page.getByRole('group', { name: 'Riesgo de repitencia' });
  await r.getByLabel('Responsable').first().selectOption({ label: 'Daniela Prueba' });
  await r.getByLabel('Plazo').first().fill(`${backend.year + 1}-03-31`);
  await page.getByLabel('Síntesis de los riesgos').fill('Curso con apoyo en lectura.');
  await page.getByRole('button', { name: 'Guardar y marcar como revisado' }).click();
  await expect(page.getByText('Riesgos guardados y revisados.')).toBeVisible();
  await expect(page.getByText(/Acuerdo: pendiente/)).toBeVisible();
  expect(backend.rows('DB_LIBRO', 'agreements')).toMatchObject([{ scope_type: 'course', scope_id: 'crs_1a', origen: `riesgos_${backend.year}`, responsible_id: 'usr_docente', status: 'pendiente' }]);

  // La misma información está en la ficha del curso.
  await page.evaluate(() => void (window.location.hash = '/cursos/crs_1a'));
  await page.getByRole('tab', { name: 'Riesgos' }).click();
  await expect(page.getByText('Curso con apoyo en lectura.')).toBeVisible();
  await page.getByRole('tab', { name: 'Traspaso' }).click();
  await expect(page.getByText('0 de 22 secciones listas')).toBeVisible();

  await page.evaluate(() => void (window.location.hash = '/libro/riesgos'));
  await expect(page.getByText('Académicos: 1 · Convivencia: 0 · Medidas: 2 (1 con acuerdo pendiente)')).toBeVisible();
  await page.getByRole('link', { name: 'Imprimir todos' }).click();
  await expect(page.getByRole('heading', { name: 'Riesgos del curso · 1° Básico A' })).toBeVisible();
});

test('riesgos con IA en 390 px: el texto libre queda como síntesis para corregir', async ({ page, backend, login }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login('pie');
  await page.evaluate((y) => void (window.location.hash = `/libro/riesgos/curso/crs_1a/${y}`), backend.year);
  await page.getByRole('button', { name: 'Proponer con IA' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Usar lo elegido' }).click();
  await expect(page.getByLabel('Síntesis de los riesgos')).toHaveValue(/Síntesis de prueba/);
  await page.getByRole('button', { name: 'Agregar riesgo' }).first().click();
  await page.getByRole('button', { name: 'Agregar medida' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Descartar' }).click();
  expect(backend.rows('DB_LIBRO', 'course_sections')).toHaveLength(0);
});
