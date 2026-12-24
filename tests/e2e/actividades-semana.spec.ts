import { expect, goTo, test, todayParts } from './fixtures';

const shift = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test.describe('actividades: semana, calendario y formulario', () => {
  test('UTP agrega una actividad desde la Semana, la mueve y la elimina con deshacer', async ({ page, login, backend }) => {
    const { today, weekday } = todayParts();
    const monday = shift(today, 1 - weekday);
    backend.seed('DB_GESTION', 'weekly_matrix', [
      { id: 'mtx_t', category: 'TALLER_ACLE', day: 2, start: '15:00', end: '16:30', title: 'Taller de Ajedrez', group: '', space_id: '', participant_ids: [], excluded_dates: [], valid_from: '', valid_to: '' },
      { id: 'mtx_d', category: 'REUNION_FIJA', day: 3, start: '15:00', end: '16:00', title: 'Reunión de Departamento Historia', group: '', space_id: '', participant_ids: [], excluded_dates: [], valid_from: '', valid_to: '' },
    ]);
    await login('utp');
    await goTo(page, 'Semana');
    await expect(page.getByRole('heading', { name: 'Semana', exact: true })).toBeVisible();
    await expect(page.locator('.secbar')).toHaveText(['Actividades estudiantes', 'Actividades funcionarios', 'Talleres y reforzamientos']);
    await expect(page.locator('.k-tal').filter({ hasText: 'Talleres extraescolares' })).toContainText('Ajedrez');
    await expect(page.locator('.k-func').filter({ hasText: 'Reuniones de departamento' })).toContainText('15:00 Historia');

    // «+» del lunes en la banda de estudiantes (la 1.ª celda con ese botón tras el encabezado de la banda).
    await page.getByRole('button', { name: 'Agregar actividad' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo evento' });
    await expect(dialog.getByRole('radio', { name: 'Estudiantes' })).toBeChecked();
    await expect(dialog.getByRole('radio', { name: 'No, solo en la semana' })).toBeChecked();
    await dialog.getByLabel('Actividad', { exact: true }).fill('Feria científica');
    await dialog.getByLabel('Horario').fill('10:00-12:00');
    await dialog.getByRole('button', { name: 'Línea' }).click();
    await dialog.getByLabel('Hora', { exact: true }).fill('10:30');
    await dialog.getByLabel('Curso o ciclo').fill('1° Básico A');
    await dialog.getByLabel('Actividad del detalle').fill('Presentación');
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Actividad agregada.')).toBeVisible();
    const [ev] = backend.rows('DB_GESTION', 'calendar_events').filter((r) => r.title === 'Feria científica');
    expect(ev).toMatchObject({ date: monday, section: 'ESTUDIANTES', monthly: false, time: '10:00-12:00', detail_lines: ['10:30 | 1° Básico A | Presentación |'] });
    const card = page.locator('.ev.evs').filter({ hasText: 'Feria científica' });
    await expect(card).toContainText('10:00–12:00');
    await expect(card).toContainText('1° Básico A · Presentación');

    await page.getByRole('button', { name: 'Modo edición' }).click();
    await expect(page.locator('.editbar')).toContainText(/\d+ actividades esta semana/);
    await card.getByRole('button', { name: 'Mover al día siguiente' }).click();
    await expect(page.getByText('Actividad movida.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'calendar_events').find((r) => r.id === ev!.id)).toMatchObject({ date: shift(monday, 1) });
    await card.getByLabel('Sección').selectOption('UTP');
    await expect(page.getByText('Movida a utp.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'calendar_events').find((r) => r.id === ev!.id)).toMatchObject({ section: 'UTP' });
    await card.getByRole('button', { name: 'Eliminar' }).click();
    await expect(card).toHaveCount(0);
    expect(backend.rows('DB_GESTION', 'calendar_events').find((r) => r.id === ev!.id)).toBeUndefined();
    await page.getByRole('button', { name: 'Deshacer' }).click();
    await expect(page.getByText('Actividad restaurada.')).toBeVisible();
    await expect(card).toHaveCount(1);
    expect(backend.rows('DB_GESTION', 'calendar_events').find((r) => r.id === ev!.id)).toMatchObject({ title: 'Feria científica', section: 'UTP' });
  });

  test('boletín del viernes y cumpleaños desde la Semana', async ({ page, login, backend }) => {
    const { today, weekday } = todayParts();
    const monday = shift(today, 1 - weekday);
    backend.seed('DB_GESTION', 'calendar_events', [{ id: 'cal_info', date: monday, title: 'Plazo de notas', section: 'INFO', time: '', monthly: true, detail_lines: [] }]);
    await login('admin');
    await goTo(page, 'Semana');
    await page.getByRole('button', { name: 'Boletín del viernes' }).click();
    const text = page.getByRole('textbox', { name: 'Texto del boletín' });
    await expect(text).toHaveValue(/^BOLETÍN SEMANAL — Semana/);
    await expect(text).toHaveValue(/INFORMACIÓN\n {2}LUNES \d+ \w+\n {3}\[!\] Plazo de notas/);
    await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=/);
    await page.getByRole('button', { name: 'Cerrar' }).click();

    await page.getByRole('button', { name: '🎂 Cumpleaños' }).click();
    const dialog = page.getByRole('dialog', { name: 'Agregar cumpleaños' });
    await dialog.getByLabel('Funcionario/a').selectOption({ label: 'Camilo Prueba' });
    await dialog.getByLabel('Día').fill(String(Number(monday.slice(8, 10))));
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Cumpleaños guardado.')).toBeVisible();
    expect(backend.rows('DB_CORE', 'users').find((u) => u.id === 'usr_conv')).toMatchObject({ cumpleanos: monday.slice(5) });
    await expect(page.locator('.k-cum').filter({ hasText: 'Camilo Prueba' })).toHaveCount(1);
  });

  test('calendario: hitos del mes, filtro por sección y arrastrar para cambiar de día', async ({ page, login, backend }, testInfo) => {
    const { today } = todayParts();
    const ym = today.slice(0, 7);
    const target = `${ym}-${today.slice(8, 10) === '10' ? '11' : '10'}`;
    backend.seed('DB_GESTION', 'calendar_events', [
      { id: 'cal_m1', date: today, title: 'Ensayo general de prueba', section: 'ESTUDIANTES', time: '09:00-10:30', monthly: true, detail_lines: [] },
      { id: 'cal_m2', date: today, title: 'Revisión de libros', section: 'UTP', time: '', monthly: true, detail_lines: [] },
      { id: 'cal_s1', date: today, title: 'Solo de la semana', section: 'UTP', time: '', monthly: false, detail_lines: [] },
    ]);
    await login('utp');
    await goTo(page, 'Calendario');
    await expect(page.getByText(/^2 eventos este mes/)).toBeVisible();
    const day = page.locator(`.cal-d[data-date="${today}"]`);
    await expect(day.locator('.ev')).toHaveText(['Revisión de libros', '09:00–10:30Ensayo general de prueba']);
    await page.locator('.pills').getByRole('button', { name: 'UTP', exact: true }).click();
    await expect(day.locator('.ev')).toHaveText(['Revisión de libros']);
    await page.locator('.pills').getByRole('button', { name: 'Todas', exact: true }).click();

    await day.getByRole('button', { name: /Revisión de libros/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Editar evento' });
    await expect(dialog.getByRole('radio', { name: 'Sí, es un hito del mes' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Cerrar' }).click();

    test.skip(testInfo.project.name !== 'escritorio', 'Arrastrar se prueba en escritorio.');
    await day.getByRole('button', { name: /Ensayo general de prueba/ }).dragTo(page.locator(`.cal-d[data-date="${target}"]`));
    await expect(page.getByText(/^Movido al /)).toBeVisible();
    const moved = backend.rows('DB_GESTION', 'calendar_events').find((r) => r.id === 'cal_m1')!;
    expect(moved.date).toBe(target);
    expect(moved.rev).toBeGreaterThan(1);
  });

  test('Hoy: «+ Actividad» abre el mismo formulario y guarda solo en la semana', async ({ page, login, backend }) => {
    const { today } = todayParts();
    await login('utp');
    await page.getByRole('button', { name: 'Actividad', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo evento' });
    await expect(dialog.getByRole('radio', { name: 'No, solo en la semana' })).toBeChecked();
    await dialog.getByLabel('Actividad', { exact: true }).fill('Visita de apoderados');
    await dialog.getByText('Colegio', { exact: true }).click();
    await expect(dialog.getByRole('radio', { name: 'Colegio' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Actividad agregada.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'calendar_events').find((r) => r.title === 'Visita de apoderados')).toMatchObject({ date: today, section: 'COLEGIO', monthly: false });
    await expect(page.locator('.ev.k-col').filter({ hasText: 'Visita de apoderados' })).toBeVisible();
  });
});
