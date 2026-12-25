/** Plantillas y configuración del Libro: plantillas de cartas, firmantes, normativas y variables. */
import { expect, test } from './fixtures';

test.describe('plantillas y configuración', () => {
  test('firmante por curso, normativa y plantilla propia llegan a la carta', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('/#/libro/configuracion/firmantes');
    await page.getByRole('button', { name: 'Agregar firmante de Inspectoría' }).click();
    await page.getByLabel('Persona de Inspectoría 1').selectOption('usr_para');
    await page.getByText('Firma en todo el colegio (elegir cursos)').click();
    await page.getByRole('region', { name: 'Inspectoría' }).getByLabel('1° Básico A').check();
    await page.getByRole('button', { name: 'Guardar firmantes' }).click();
    await expect(page.getByText('Firmantes guardados.')).toBeVisible();

    await page.getByRole('tab', { name: 'Normativas' }).click();
    await page.getByRole('button', { name: 'Agregar normativa' }).click();
    await page.getByLabel('Título').fill('Reglamento interno');
    await page.getByLabel('Texto', { exact: true }).fill('La puntualidad se acuerda con la familia.');
    await page.getByRole('button', { name: 'Guardar normativa' }).click();
    await expect(page.getByText('Normativa guardada.')).toBeVisible();

    await page.getByRole('tab', { name: 'Plantillas de cartas' }).click();
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(3);
    await page.getByRole('button', { name: 'Nueva plantilla' }).click();
    const d = page.getByRole('dialog', { name: 'Nueva plantilla' });
    await d.getByLabel('Nombre').fill('Puntualidad');
    await d.getByLabel('Texto', { exact: true }).fill('Familia de {{estudiante}}: {{normativa:Reglamento interno}} {{malo}}');
    await expect(d.getByText(/Estos campos no existen.*malo/)).toBeVisible();
    await d.getByLabel('Texto', { exact: true }).fill('Familia de {{estudiante}}: {{normativa:Reglamento interno}}');
    await d.getByLabel('Inspector(a)').check();
    await d.getByRole('button', { name: 'Guardar plantilla' }).click();
    await expect(page.getByText('Plantilla guardada.')).toBeVisible();
    expect(backend.rows('DB_CORE', 'libro_config').map((r) => r.id).sort()).toEqual(['lcf_firmantes', 'lcf_normativas', 'lcf_plantillas_cartas']);

    await page.goto('/#/libro/cartas/generar');
    await page.getByLabel('Plantilla').selectOption({ label: 'Puntualidad' });
    await page.getByRole('checkbox', { name: /Ficticia Uno Ana/ }).check();
    await page.getByRole('button', { name: 'Revisar la carta' }).click();
    const previa = page.getByLabel('Vista previa');
    await expect(previa).toContainText('Familia de Ana Ficticia Uno: La puntualidad se acuerda con la familia.');
    await expect(previa).toContainText('Patricio Prueba');
  });

  test('variables con validación; un tipo de documento propio aparece al subir', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('/#/libro/configuracion/variables');
    await page.getByLabel('Asistencia mínima (%)').fill('200');
    await expect(page.getByRole('button', { name: 'Guardar variables' })).toBeDisabled();
    await page.getByLabel('Asistencia mínima (%)').fill('87,5');
    await page.getByRole('button', { name: 'Agregar tipo' }).click();
    await page.getByLabel('Tipo de documento 1').fill('Informe social');
    await page.getByRole('button', { name: 'Guardar variables' }).click();
    await expect(page.getByText('Variables guardadas.')).toBeVisible();
    expect(backend.rows('DB_CORE', 'libro_config')[0]).toMatchObject({ id: 'lcf_variables', asistencia_minima: 87.5, tipos_documento: [{ label: 'Informe social' }] });
    await page.goto('/#/estudiantes/stu_1');
    await page.getByRole('tab', { name: 'Documentos' }).click();
    await page.getByRole('button', { name: 'Subir documento' }).click();
    await expect(page.getByLabel('Tipo de documento').getByRole('option', { name: 'Informe social' })).toHaveCount(1);
  });

  test('solo UTP y administración', async ({ page, login }) => {
    await login('docente');
    await page.goto('/#/libro/configuracion');
    await expect(page.getByRole('heading', { name: 'Página no disponible' })).toBeVisible();
  });
});
