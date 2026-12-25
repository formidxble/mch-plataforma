import type { Page } from '@playwright/test';
import { expect, goTo, test, todayParts } from './fixtures';

const shift = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const year = () => todayParts().today.slice(0, 4);
/** Avanza o retrocede hasta el mes pedido («Enero 2027»), según el subtítulo de la página. */
async function goToMonth(page: Page, button: 'Mes siguiente' | 'Mes anterior', title: string) {
  const sub = page.locator('.page-head p').first();
  for (let i = 0; i < 24 && !(await sub.innerText()).startsWith(title); i++) await page.getByRole('button', { name: button }).click();
  await expect(sub).toContainText(title);
}

test.describe('actividades: Gantt, trámites, datos y revisión', () => {
  test('menú de Actividades en el orden de la plataforma publicada', async ({ page, login }) => {
    await login('utp');
    const toggle = page.getByRole('button', { name: 'Menú' });
    if (await toggle.isVisible()) await toggle.click();
    const nav = page.getByRole('navigation', { name: 'Navegación principal' });
    const labels = await nav.locator('.nav-group a').allInnerTexts();
    const expected = ['Hoy', 'Semana', 'Calendario', 'Horarios', 'Actividades permanentes', 'Carta Gantt (PME)', 'Permisos administrativos', 'Licencias médicas', 'Espacios', 'Datos y nóminas', 'Revisión de datos'];
    expect(labels.map((l) => l.trim())).toEqual(expected);
    expect(labels).not.toContain('Cursos sin clases');
    expect(labels).not.toContain('Personal');
    await expect(nav.locator('.nav-group h3')).toContainText(['Operación diaria', 'Organización académica', 'Trámites y espacios', 'Administración']);
  });

  test('Carta Gantt: UTP crea un proyecto y una tarea con su barra semanal', async ({ page, login, backend }) => {
    const { today } = todayParts();
    backend.seed('DB_GESTION', 'school_weeks', [{ id: 'wk_1', inicio: shift(today, -7), fin: shift(today, -3), tipo: 'lectiva', semestre: 2, etiqueta: '' }]);
    backend.seed('DB_GESTION', 'calendar_events', [{ id: 'cal_hito', date: today, title: 'Entrega de notas', time: '', section: 'INFO', web: false }]);
    await login('utp');
    await goTo(page, 'Carta Gantt (PME)');
    await expect(page.getByRole('heading', { name: 'Carta Gantt' })).toBeVisible();
    await expect(page.getByText('Hitos del calendario', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Proyecto', exact: true }).click();
    const prj = page.getByRole('dialog', { name: 'Nuevo proyecto' });
    await prj.getByLabel('Proyecto', { exact: true }).fill('Evaluación auténtica');
    await prj.getByLabel('Responsable').selectOption({ label: 'Paula Prueba' });
    await prj.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Proyecto guardado.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'pme_projects')[0]).toMatchObject({ name: 'Evaluación auténtica', responsible_id: 'usr_pie' });

    await page.getByRole('button', { name: 'Agregar tarea a Evaluación auténtica' }).click();
    const tsk = page.getByRole('dialog', { name: 'Nueva tarea' });
    await tsk.getByLabel('Tarea', { exact: true }).fill('Revisar rúbricas');
    await tsk.getByLabel('Desde').fill(shift(today, -7));
    await tsk.getByLabel('Hasta (fecha límite)').fill(shift(today, -3));
    await tsk.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.locator('tr.gt')).toContainText('Revisar rúbricas');
    await expect(page.locator('tr.gt .gb').first()).toBeVisible();
    expect(backend.rows('DB_GESTION', 'pme_tasks')[0]).toMatchObject({ title: 'Revisar rúbricas', date_start: shift(today, -7), responsible_id: 'usr_pie' });
  });

  test('Licencias médicas: registra una licencia y fija el reemplazo para todo el período', async ({ page, login, backend }) => {
    const { today } = todayParts();
    await login('utp');
    await goTo(page, 'Licencias médicas');
    await expect(page.getByRole('heading', { name: 'Licencias médicas', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Registrar licencia' }).click();
    const form = page.getByRole('dialog', { name: 'Registrar ausencia' });
    await expect(form.getByLabel('Motivo')).toHaveValue('licencia');
    await form.getByLabel('Docente o funcionario/a').fill('Daniela Prueba');
    await form.getByLabel('Desde').fill(today);
    await form.getByLabel('Días corridos').fill('3');
    await expect(form.getByLabel('Hasta (vacío = un día)')).toHaveValue(shift(today, 2));
    await form.getByRole('button', { name: 'Guardar' }).click();

    const ficha = page.getByRole('dialog', { name: 'Licencia médica · Daniela Prueba' });
    await expect(ficha).toContainText('Registrada.');
    await ficha.getByText('Una persona todo el período').click();
    await ficha.getByLabel('Nombre de quien reemplaza').fill('Paula Prueba');
    await ficha.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Reemplazo guardado.')).toBeVisible();
    const [abs] = backend.rows('DB_GESTION', 'absences');
    expect(abs).toMatchObject({ user_id: 'usr_docente', kind: 'licencia', date_from: today, date_to: shift(today, 2), replacement_mode: 'full_period', replacement_user_id: 'usr_pie' });
    await expect(page.locator('.lic-tbl')).toContainText('Contratado: Paula Prueba');
    await expect(page.locator('.lic-chip.lic').first()).toHaveText('Daniela Prueba');
    await expect(page.locator('.adm-tbl tfoot')).toContainText('Total colegio');
    await expect(page.locator('.lic-tbl')).toContainText('En curso');
    await expect(page.locator('.lic-row').first()).toContainText('en curso');
    // La fila completa abre la ficha, y quien no tiene licencias aparece con 0.
    await page.locator('.lic-tbl tbody tr').first().getByRole('cell').first().click();
    await expect(ficha).toBeVisible();
    await ficha.getByRole('button', { name: 'Cerrar' }).first().click();
    await expect(page.locator('.adm-tbl tr.cero').first()).toBeVisible();
    await expect(page.locator('.tbl-note')).toContainText('1 con licencia médica');

    // Un nombre fuera de la nómina queda en `name`, sin `user_id`.
    await page.getByRole('button', { name: 'Registrar ausencia' }).click();
    const other = page.getByRole('dialog', { name: 'Registrar ausencia' });
    await other.getByLabel('Docente o funcionario/a').fill('Rosa Reemplazo');
    await expect(other).toContainText('Nombre libre');
    await other.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Ausencia registrada.').last()).toBeVisible();
    expect(backend.rows('DB_GESTION', 'absences').find((a) => a.name === 'Rosa Reemplazo')).toMatchObject({ user_id: '', kind: 'administrativo' });
  });

  test('Permisos administrativos: calendario, vigentes y días por funcionario', async ({ page, login, backend }) => {
    const { today } = todayParts();
    const y = year();
    backend.seed('DB_GESTION', 'absences', [
      { id: 'abs_a1', user_id: 'usr_docente', date_from: `${y}-03-04`, date_to: `${y}-03-04`, kind: 'administrativo', jornada: 'completa', replacement_mode: 'blocks', block_coverages: [] },
      { id: 'abs_a2', user_id: 'usr_docente', date_from: `${y}-04-08`, date_to: `${y}-04-08`, kind: 'admin_medio', jornada: 'mañana', replacement_mode: 'blocks', block_coverages: [] },
      { id: 'abs_a3', user_id: 'usr_pie', date_from: shift(today, 3), date_to: shift(today, 3), kind: 'administrativo', jornada: 'completa', replacement_mode: 'sin_reemplazo', block_coverages: [] },
    ]);
    await login('utp');
    await goTo(page, 'Permisos administrativos');
    await expect(page.getByRole('heading', { name: 'Permisos administrativos', exact: true })).toBeVisible();
    const upcoming = page.locator('.g-card').filter({ hasText: 'Permisos vigentes y próximos' });
    await expect(upcoming).toContainText('Paula Prueba');
    await expect(upcoming).toContainText('No requiere reemplazo');
    const table = page.locator('.adm-tbl');
    await expect(table.getByRole('row', { name: /Daniela Prueba/ })).toContainText('1,5');
    await expect(table.getByRole('row', { name: /Daniela Prueba/ })).toContainText('(½)');
    await expect(table.locator('tfoot')).toContainText('Total colegio');

    // También quienes no han usado días, y la nota con el total de personas.
    await expect(table.locator('tr.cero').first()).toBeVisible();
    await expect(page.locator('.tbl-note')).toContainText('sin días administrativos');

    // Mes siguiente dos veces; el nombre del mes vuelve al actual.
    const month = page.locator('.mnav-l');
    const current = await month.innerText();
    await page.getByRole('button', { name: 'Mes siguiente' }).click();
    await page.getByRole('button', { name: 'Mes siguiente' }).click();
    await expect(month).not.toHaveText(current);
    await month.click();
    await expect(month).toHaveText(current);
    await page.getByRole('button', { name: 'Registrar permiso' }).click();
    const form = page.getByRole('dialog', { name: 'Registrar ausencia' });
    await expect(form.getByLabel('Motivo')).toHaveValue('administrativo');
    await form.getByRole('button', { name: 'Cerrar' }).click();
  });

  test('Licencias de un año sin libro: avisa que no hay datos y no muestra ceros', async ({ page, login, backend }) => {
    const y = Number(year());
    backend.seed('DB_GESTION', 'absences', [{ id: 'abs_cruza', user_id: 'usr_docente', date_from: `${y}-12-28`, date_to: `${y + 1}-01-08`, kind: 'licencia', jornada: 'completa', replacement_mode: 'blocks', block_coverages: [] }]);
    await login('utp');
    await goTo(page, 'Licencias médicas');
    await expect(page.locator('.tbl-note')).toContainText(`en ${y}`);
    await goToMonth(page, 'Mes siguiente', `Enero ${y + 1}`);
    await expect(page.getByText(`No hay datos de ${y + 1}.`)).toBeVisible();
    await expect(page.locator('.tbl-note')).toHaveCount(0);
    await expect(page.locator('.adm-tbl tfoot')).toHaveCount(0);
    // La licencia registrada en el año activo que cruza a enero se sigue viendo.
    await expect(page.locator('.cal5-d:not(.out) .lic-chip.lic').first()).toHaveText('Daniela Prueba');
    await page.locator('.mnav-l').click();
    await expect(page.locator('.tbl-note')).toContainText(`en ${y}`);
  });

  test('Permisos de otro año: carga su libro, suma lo registrado en el activo y no lo modifica', async ({ page, login, backend }) => {
    const y = Number(year());
    const base = { user_id: 'usr_docente', jornada: 'completa', replacement_mode: 'blocks', block_coverages: [] };
    backend.addYear(y - 1);
    // Siete días seguidos tienen siempre cinco hábiles.
    backend.seed('DB_GESTION', 'absences', [{ ...base, id: 'abs_antes', date_from: `${y - 1}-11-03`, date_to: `${y - 1}-11-09`, kind: 'administrativo' }], y - 1);
    backend.seed('DB_GESTION', 'absences', [{ ...base, id: 'abs_tarde', date_from: `${y - 1}-11-10`, date_to: `${y - 1}-11-16`, kind: 'admin_medio', jornada: 'mañana' }]);
    // El libro del año anterior queda en espera para revisar la pantalla mientras carga.
    let release = () => {};
    const gate = new Promise<void>((ok) => (release = ok));
    await page.route(/^https:\/\/e2e\.invalid\/core$/, async (route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as { payload?: { year?: number } };
      if (body.payload?.year === y - 1) await gate;
      await route.fallback();
    });
    await login('utp');
    await goTo(page, 'Permisos administrativos');
    await goToMonth(page, 'Mes anterior', `Noviembre ${y - 1}`);
    await expect(page.getByText(`Cargando datos de ${y - 1}…`)).toBeVisible();
    await expect(page.locator('.adm-tbl')).toHaveCount(0);
    await expect(page.locator('.tbl-note')).toHaveCount(0);
    release();
    await expect(page.locator('.adm-tbl').getByRole('row', { name: /Daniela Prueba/ })).toContainText('7,5');

    await page.locator('.cal5-d:not(.out) .lic-chip').filter({ hasNotText: '½' }).first().click();
    const ficha = page.getByRole('dialog', { name: /Daniela Prueba/ });
    // Terminó en un año cerrado: solo se consulta.
    await expect(ficha).toContainText(`Se registró en ${y - 1}, que ya está cerrado`);
    await expect(ficha.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    await expect(ficha.getByRole('button', { name: 'Editar fechas y datos' })).toHaveCount(0);
    expect(backend.rows('DB_GESTION', 'absences', y - 1)).toMatchObject([{ id: 'abs_antes', rev: 1, replacement_mode: 'blocks' }]);
    expect(backend.rows('DB_GESTION', 'absences').map((a) => a.id)).toEqual(['abs_tarde']);
  });

  test('Datos y nóminas: pestañas con conteos y una semana lectiva nueva', async ({ page, login, backend }) => {
    const y = year();
    await login('utp');
    await goTo(page, 'Datos y nóminas');
    await expect(page.getByRole('heading', { name: 'Configuración' })).toBeVisible();
    // Abre en «Datos y conexión», como la plataforma publicada.
    await expect(page.getByRole('tab', { name: 'Datos y conexión' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Descargar base unificada (.xlsx)' })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Funcionarios/ })).toContainText('7');
    await page.getByRole('tab', { name: /Funcionarios/ }).click();
    await expect(page.getByRole('columnheader', { name: 'Cumpleaños' })).toBeVisible();
    await page.getByRole('searchbox', { name: 'Buscar en Funcionarios' }).fill('paula');
    await expect(page.locator('.adm-tbl tbody tr')).toHaveCount(1);
    await page.getByRole('tab', { name: /Cursos/ }).click();
    await expect(page.getByRole('row', { name: /1° Básico A/ })).toContainText('Daniela Prueba');
    await page.getByRole('tab', { name: /Semanas lectivas/ }).click();
    await page.getByRole('button', { name: 'Agregar' }).click();
    const dlg = page.getByRole('dialog', { name: 'Agregar semana' });
    await dlg.getByLabel('Inicio (lunes)').fill(`${y}-03-02`);
    await dlg.getByLabel('Término').fill(`${y}-03-06`);
    await dlg.getByLabel('Semestre').fill('1');
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Guardado.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'school_weeks')[0]).toMatchObject({ inicio: `${y}-03-02`, fin: `${y}-03-06`, semestre: 1 });
    await expect(page.getByRole('tab', { name: /Semanas lectivas/ })).toContainText('1');
    await page.getByRole('tab', { name: 'Datos y conexión' }).click();
    await expect(page.getByText('Conectado a Google Sheets (nube)')).toBeVisible();
  });

  test('Revisión de datos y acciones pendientes del pie del menú', async ({ page, login, backend }) => {
    const { today } = todayParts();
    backend.seed('DB_GESTION', 'leave_requests', [{ id: 'req_1', user_id: 'usr_docente', status: 'pendiente', date_from: shift(today, 5), date_to: shift(today, 5), jornada: 'completa', kind: 'administrativo', reason: '', block_materials: [] }]);
    await login('utp');
    await expect(page.locator('.side-sync')).toContainText('Sincronizado');
    const toggle = page.getByRole('button', { name: 'Menú' });
    if (await toggle.isVisible()) await toggle.click();
    await page.getByRole('button', { name: /Acciones pendientes/ }).click();
    const panel = page.getByRole('dialog', { name: 'Acciones pendientes' });
    await expect(panel).toContainText('Solicitudes por responder');
    await expect(panel).toContainText('Daniela Prueba: Día administrativo');
    await expect(panel).toContainText('Datos por revisar');
    await panel.getByRole('button', { name: /Funcionarios:/ }).click();

    await expect(page.getByRole('heading', { name: 'Revisión de datos' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Funcionarios/, pressed: true })).toBeVisible();
    const items = page.locator('.rev-l li');
    const before = await items.count();
    expect(before).toBeGreaterThan(0);
    await items.first().getByRole('button', { name: 'Ignorar' }).click();
    await expect(items).toHaveCount(before - 1);
    await page.getByRole('button', { name: 'Ver ignoradas' }).click();
    await expect(items).toHaveCount(1);
    await items.first().getByRole('button', { name: 'Restaurar' }).click();
    await expect(items).toHaveCount(0);
    await expect(page.getByText('✓ Nada pendiente en esta selección.')).toBeVisible();

    // Con un indicador elegido, las pestañas por tipo de dato siguen mostrando el total.
    await page.getByRole('button', { name: 'Ver pendientes' }).click();
    const todo = page.getByRole('button', { name: /^Todo/ });
    const total = await todo.innerText();
    await page.getByRole('button', { name: /Errores\s+de datos/ }).click();
    await expect(todo).toHaveText(total);
  });

  test('Datos y conexión: base unificada en .xlsx e historial de guardado', async ({ page, login }) => {
    await login('utp');
    await goTo(page, 'Datos y nóminas');
    await expect(page.getByLabel('Ver como')).toHaveValue('');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar base unificada (.xlsx)' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^base-unificada-\d{4}-\d{2}-\d{2}\.xlsx$/);
    await expect(page.getByText(/Base descargada \(\d+ hojas\)/)).toBeVisible();
    await page.getByRole('button', { name: 'Estado e historial de guardado' }).click();
    const dlg = page.getByRole('dialog', { name: 'Estado e historial de guardado' });
    await expect(dlg).toContainText('Todo guardado');
    await expect(dlg.locator('tbody tr').first()).toContainText('Sincronización');
  });

  test('Datos y conexión: últimos ingresos en la misma tarjeta y calendario sin repetidos', async ({ page, login }) => {
    await login('admin');
    await goTo(page, 'Datos y nóminas');
    await expect(page.getByText('La semana no repite ningún hito del mensual.')).toBeVisible();
    await page.getByRole('button', { name: 'Ver últimos ingresos' }).click();
    const row = page.locator('.ing-tbl tbody tr');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('admin@example.cl');
    await expect(page.getByRole('button', { name: 'Actualizar', exact: true })).toBeVisible();
  });
});
