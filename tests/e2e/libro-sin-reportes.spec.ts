/** Cursos sin reportes: quién falta por registrar o entrevistar, y resumen comparado. */
import { expect, test } from './fixtures';

test('UTP ve quién no tiene registros ni entrevistas y compara los cursos', async ({ page, login, backend }) => {
  const ev = (id: string, student_id: string, course_id: string, extra: Record<string, unknown> = {}) => ({ id, student_id, course_id, date: `${backend.year}-05-04`, area: 'docente', kind: 'anotacion', author_id: 'usr_docente', confidentiality: 'normal', status: 'registrado', summary: 'x', details: { polaridad: 'positiva' }, ...extra });
  // El protocolo es reservado para UTP: cuenta como registro, sin mostrar su contenido.
  backend.seed('DB_LIBRO', 'student_events', [ev('sev_1', 'stu_1', 'crs_1a'), ev('sev_2', 'stu_1', 'crs_1a', { kind: 'entrevista', details: {} }), ev('sev_3', 'stu_3', 'crs_2a', { kind: 'protocolo', area: 'convivencia', author_id: 'usr_conv', confidentiality: 'restricted', summary: 'Contenido reservado' })]);
  await login('utp');
  await page.goto('/#/libro/sin-reportes');
  await expect(page.getByTestId('sin-total')).toContainText('1 de 3 estudiantes no tienen registros');
  await page.getByText('1° Básico A', { exact: true }).click();
  await expect(page.getByRole('link', { name: 'Ficticio Dos Bruno' })).toBeVisible();
  await page.getByRole('tab', { name: 'Sin entrevista' }).click();
  await expect(page.getByTestId('sin-total')).toContainText('2 de 3 estudiantes no tienen entrevistas');
  await page.getByRole('tab', { name: 'Resumen por curso' }).click();
  await expect(page.getByRole('table', { name: 'Resumen por curso' }).getByRole('row', { name: /2° Básico A/ })).toContainText('1');
  await expect(page.getByText('Contenido reservado')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const [descarga] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar Excel' }).click()]);
  expect(descarga.suggestedFilename()).toBe(`cursos-sin-reportes-${backend.year}.xlsx`);
});
