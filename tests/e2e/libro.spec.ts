/**
 * Libro de Clases con la estructura de la plataforma anterior: menú lateral con «Nuevo registro», Inicio y
 * pendientes, fichas de curso y estudiante, modal de registro, anulación y acuerdos cumplidos.
 */
import { expect, goTo, test, todayParts } from './fixtures';

test.describe('libro de clases', () => {
  test('menú lateral con «Nuevo registro»; registro rápido desde Inicio y pendientes', async ({ page, login, backend, isMobile }) => {
    await login('utp');
    await goTo(page, 'Inicio y pendientes');
    await expect(page.getByRole('heading', { name: 'Hola, Ulises' })).toBeVisible();
    if (!isMobile) {
      const nav = page.getByRole('navigation', { name: 'Navegación principal' });
      await expect(nav).toContainText('Principal');
      await expect(nav).toContainText('Más herramientas');
      await expect(page.locator('.libro-foot')).toContainText('Libro de Clases · v2');
      // El botón del menú abre el mismo modal.
      await page.locator('.side-primary').click();
      await expect(page.getByRole('dialog', { name: 'Nuevo registro' })).toBeVisible();
      await page.getByRole('button', { name: 'Cancelar' }).click();
    }

    await page.getByRole('main').getByRole('button', { name: 'Anotación negativa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo registro' });
    await expect(dialog.getByLabel('Tipo', { exact: true })).toHaveValue('anotacion_neg');
    await dialog.getByLabel('Buscar estudiante').fill('bruno');
    await dialog.getByRole('button', { name: /Ficticio Dos Bruno/ }).click();
    await dialog.getByLabel('Detalle').fill('Interrumpe reiteradamente la clase.');
    await dialog.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Registro guardado.')).toBeVisible();
    const [ev] = backend.rows('DB_LIBRO', 'student_events');
    expect(ev).toMatchObject({ student_id: 'stu_2', kind: 'anotacion', author_id: 'usr_utp', confidentiality: 'normal', details: { polaridad: 'negativa' } });
    await expect(page.getByText('1 anotación negativa')).toBeVisible();
    await expect(page.getByText('Interrumpe reiteradamente la clase.')).toBeVisible();
  });

  test('curso: «Pasar inasistencias» guarda el día; el docente solo consulta', async ({ page, login, backend }) => {
    const { today } = todayParts();
    await login('utp');
    await goTo(page, 'Cursos');
    await page.getByRole('link', { name: /1° Básico A/ }).click();
    await expect(page.getByRole('columnheader', { name: 'Atr.' })).toBeVisible();
    await page.getByRole('button', { name: 'Pasar inasistencias' }).click();
    await page.getByRole('checkbox', { name: 'Ficticia Uno Ana' }).check();
    await page.getByRole('button', { name: 'Guardar (1)' }).click();
    await expect(page.getByText('1 inasistencia registrada.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'attendance')).toEqual([expect.objectContaining({ student_id: 'stu_1', days: { [today.slice(8, 10)]: { st: 'A' } }, totals: expect.objectContaining({ ausentes: 1 }) })]);

    await page.getByRole('button', { name: 'Salir' }).click();
    await login('docente');
    await page.goto('/#/cursos/crs_1a');
    await expect(page.getByRole('columnheader', { name: 'Ina.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pasar inasistencias' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Registrar atrasos' })).toHaveCount(0);
  });

  test('acuerdo cumplido desde Pendientes y registro anulado con motivo', async ({ page, login, backend }) => {
    const { today } = todayParts();
    backend.seed('DB_LIBRO', 'student_events', [
      { id: 'sev_doc', student_id: 'stu_1', course_id: 'crs_1a', date: today, area: 'docente', kind: 'entrevista', author_id: 'usr_docente', confidentiality: 'normal', status: 'registrado', summary: 'Conversación con el apoderado sobre la lectura.', details: { participantes: 'Apoderado', motivo: 'Lectura' }, flags: { tiene_acuerdos: true } },
    ]);
    backend.seed('DB_LIBRO', 'agreements', [
      { id: 'agr_doc', scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', event_id: 'sev_doc', text: 'Leer quince minutos diarios', due_date: today, responsible_id: 'usr_docente', responsible_name: 'Daniela Prueba', status: 'pendiente', history: [] },
    ]);
    await login('docente');
    await goTo(page, 'Inicio y pendientes');
    const pendientes = page.locator('.lib-pend');
    await expect(pendientes).toContainText('Leer quince minutos diarios');
    await pendientes.getByRole('button', { name: 'Marcar como cumplido' }).click();
    await expect(page.getByText('Acuerdo cumplido.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'agreements')[0]).toMatchObject({ status: 'cumplido', history: [expect.objectContaining({ by: 'usr_docente', to: 'cumplido' })] });

    await page.goto('/#/estudiantes/stu_1');
    await page.getByRole('tab', { name: /Registros/ }).click();
    await page.getByRole('button', { name: 'Anular' }).click();
    await page.getByLabel('Motivo de la anulación').fill('Registrado en el estudiante equivocado');
    await page.getByRole('button', { name: 'Anular', exact: true }).click();
    await expect(page.getByText('Registro anulado.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'student_events')[0]).toMatchObject({ status: 'anulado', anulacion: { motivo: 'Registrado en el estudiante equivocado', by: 'usr_docente' } });
    await expect(page.getByText('Conversación con el apoderado sobre la lectura.')).toHaveCount(0);
    await page.getByLabel('Ver anulados').check();
    await expect(page.getByText('Conversación con el apoderado sobre la lectura.')).toBeVisible();
  });

  test('estudiantes: búsqueda por nombre y filtro por curso', async ({ page, login }) => {
    await login('utp');
    await goTo(page, 'Estudiantes');
    await expect(page.getByText('3 resultados')).toBeVisible();
    await page.getByLabel('Buscar estudiante').fill('carla');
    await expect(page.getByText('1 resultado', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /Ficticia Tres Carla/ })).toBeVisible();
    await page.getByLabel('Buscar estudiante').fill('');
    await page.getByLabel('Curso').selectOption('crs_1a');
    await expect(page.getByText('2 resultados')).toBeVisible();
    await page.getByRole('link', { name: /Ficticia Uno Ana/ }).click();
    await expect(page.getByRole('heading', { name: 'Ficticia Uno Ana' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Resumen' })).toBeVisible();
  });

  test('«Nuevo registro» con archivo adjunto a Drive y marca de seguimiento', async ({ page, login, backend, isMobile }) => {
    await login('docente');
    await goTo(page, 'Inicio y pendientes');
    await page.getByRole('main').getByRole('button', { name: 'Observación' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo registro' });
    await dialog.getByLabel('Buscar estudiante').fill('ana');
    await dialog.getByRole('button', { name: /Ficticia Uno Ana/ }).click();
    await dialog.getByLabel('Observación', { exact: true }).fill('Trabaja concentrada en la guía.');
    await dialog.getByLabel('Adjuntar archivo').setInputFiles({ name: 'respaldo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') });
    await expect(dialog.getByText('respaldo.pdf')).toBeVisible();
    await dialog.getByLabel('Marcar para seguimiento').check();
    await dialog.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Registro guardado.')).toBeVisible();
    await expect(dialog).toHaveCount(0);

    const [ev] = backend.rows('DB_LIBRO', 'student_events');
    expect(ev).toMatchObject({ student_id: 'stu_1', kind: 'observacion', flags: { requiere_seguimiento: true, adjuntar_archivo: true } });
    const [evi] = backend.rows('DB_LIBRO', 'evidences');
    // En la planilla solo queda el id del archivo en Drive, nunca el contenido.
    expect(evi).toMatchObject({ event_id: ev!.id, student_id: 'stu_1', course_id: 'crs_1a', kind: 'respaldo', confidentiality: 'normal', area: 'docente', file_name: 'respaldo.pdf' });
    expect(typeof evi!.drive_id).toBe('string');
    expect(JSON.stringify(evi)).not.toContain(Buffer.from('%PDF-1.4 prueba').toString('base64'));

    const card = page.locator('.reg', { hasText: 'Trabaja concentrada en la guía.' });
    await expect(card.getByText('Seguimiento')).toBeVisible();
    await expect(card.getByRole('button', { name: 'respaldo.pdf' })).toBeVisible();
    if (!isMobile) {
      await goTo(page, 'Alertas y agenda');
      await expect(page.getByText('Marcados para seguimiento')).toBeVisible();
    }
  });
});
