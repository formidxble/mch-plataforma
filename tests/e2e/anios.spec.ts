/**
 * Actividades con dos años: 2026 ya está cerrado y 2027 es el año activo. Los datos son ficticios.
 * El colegio sembrado por `seedSchool` queda en el libro 2027 (Daniela hace Lenguaje y Matemática los lunes).
 */
import type { Page } from '@playwright/test';
import type { Backend } from './backend';
import { expect, goTo, test } from './fixtures';

const LUNES = '2026-12-28';

/** Libro 2026: otro horario, otra actividad permanente, una licencia que sigue en enero y una que ya terminó. */
function seed2026(b: Backend) {
  b.addYear(2026);
  b.seed('DB_GESTION', 'schedule_blocks', [{ id: 'blk_26', user_id: 'usr_docente', day: 1, course_id: 'crs_2a', start: '08:00', end: '09:30', type: 'clase', subject: 'Historia' }], 2026);
  b.seed('DB_GESTION', 'weekly_matrix', [1, 5].map((day) => ({ id: `mtx_26_${day}`, title: 'Ajedrez antiguo', category: 'TALLER_ACLE', day, start: '15:00', end: '16:00', group: '', space_id: '', valid_from: '', valid_to: '', participant_ids: [], excluded_dates: [] })), 2026);
  b.seed('DB_GESTION', 'school_weeks', [{ id: 'wk_26', inicio: LUNES, fin: '2026-12-31', tipo: 'lectiva', semestre: 2, etiqueta: '' }], 2026);
  b.seed('DB_GESTION', 'calendar_events', [{ id: 'cal_26', date: '2026-12-29', title: 'Cierre de libros', time: '09:00', section: 'UTP', monthly: true, web: false }], 2026);
  const base = { jornada: 'completa', replacement_mode: 'blocks', block_coverages: [], note: '' };
  b.seed('DB_GESTION', 'absences', [
    { ...base, id: 'abs_lic', user_id: 'usr_docente', kind: 'licencia', date_from: '2026-12-21', date_to: '2027-01-08' },
    { ...base, id: 'abs_fin', user_id: 'usr_pie', kind: 'administrativo', date_from: '2026-12-02', date_to: '2026-12-02' },
  ], 2026);
  b.seed('DB_GESTION', 'weekly_matrix', [1, 5].map((day) => ({ id: `mtx_27_${day}`, title: 'Coro nuevo', category: 'TALLER_ACLE', day, start: '15:00', end: '16:00', group: '', space_id: '', valid_from: '', valid_to: '', participant_ids: [], excluded_dates: [] })));
}
const abs = (b: Backend, y: number) => b.rows('DB_GESTION', 'absences', y);
const nextDays = async (page: Page, n: number) => {
  for (let i = 0; i < n; i++) await page.getByRole('button', { name: 'Día siguiente' }).first().click();
};

test.describe('cambio de año: 2026 cerrado y 2027 activo', () => {
  test.use({ momento: { today: LUNES, activeYear: 2027 } });

  test('Hoy, lunes 28 de diciembre: horario de 2026, solo lectura y con aviso', async ({ page, login, backend }) => {
    seed2026(backend);
    await login('utp');
    await expect(page.getByText('2026 está cerrado:')).toBeVisible();
    const card = page.locator('.aus').filter({ hasText: 'Daniela Prueba' });
    await expect(card).toContainText('Historia');
    await expect(card).not.toContainText('Lenguaje');
    await expect(card).toContainText('Sin reemplazo registrado');
    await expect(page.getByRole('button', { name: 'Ausencia', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Actividad', exact: true })).toHaveCount(0);
    await expect(card.getByRole('button', { name: '+ Nota' })).toHaveCount(0);
  });

  test('la licencia de 2026 sigue el lunes 4 de enero: se cubre con el horario 2027 y se guarda en 2027', async ({ page, login, backend }) => {
    seed2026(backend);
    const before = abs(backend, 2026);
    await login('utp');
    await nextDays(page, 5);
    await expect(page.locator('.daybar-line')).toContainText('4 de enero');
    const card = page.locator('.aus').filter({ hasText: 'Daniela Prueba' });
    await expect(card).toContainText('Lenguaje');
    await expect(card).not.toContainText('Historia');
    await card.locator('.chips .chip').first().click();
    await expect(page.getByText('Reemplazo asignado.')).toBeVisible();
    expect(abs(backend, 2027)).toMatchObject([{ id: 'abs_lic', libro_origen: 2026, date_to: '2027-01-08' }]);
    expect(abs(backend, 2027)[0]!.block_coverages).not.toEqual([]);
    expect(abs(backend, 2026)).toEqual(before);
    // Un segundo cambio ya va sobre la copia y no la duplica.
    await card.getByRole('button', { name: 'Quitar reemplazo' }).first().click();
    await expect(page.getByText('Reemplazo quitado.')).toBeVisible();
    expect(abs(backend, 2027)).toHaveLength(1);
  });

  test('Licencias: se cuenta en 2027, se prolonga sin tocar 2026 y se puede eliminar', async ({ page, login, backend }) => {
    seed2026(backend);
    const before = abs(backend, 2026);
    await login('utp');
    await goTo(page, 'Licencias médicas');
    await page.getByRole('button', { name: 'Mes siguiente' }).click();
    // Del 1 al 8 de enero: 1 licencia, 8 días corridos y 6 hábiles.
    await expect(page.getByRole('row', { name: /^Daniela Prueba 1 8 6/ })).toBeVisible();
    await page.locator('.cal5-d:not(.out) .lic-chip').first().click();
    const ficha = page.getByRole('dialog', { name: /Daniela Prueba/ });
    await expect(ficha).toContainText('Se registró en 2026, que ya está cerrado');
    await ficha.getByRole('button', { name: 'Editar fechas y datos' }).click();
    const form = page.getByRole('dialog', { name: 'Editar ausencia' });
    await form.getByLabel('Hasta (vacío = un día)').fill('2027-01-15');
    await form.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Ausencia guardada.')).toBeVisible();
    await expect(page.getByRole('row', { name: /^Daniela Prueba 1 15 11/ })).toBeVisible();
    expect(abs(backend, 2027)).toMatchObject([{ id: 'abs_lic', date_to: '2027-01-15', libro_origen: 2026 }]);

    await page.locator('.cal5-d:not(.out) .lic-chip').first().click();
    await ficha.getByRole('button', { name: 'Editar fechas y datos' }).click();
    page.once('dialog', (d) => void d.accept());
    await form.getByRole('button', { name: 'Eliminar' }).click();
    await expect(page.getByText('Ausencia eliminada.')).toBeVisible();
    await expect(page.locator('.lic-chip')).toHaveCount(0);
    expect(abs(backend, 2027)).toMatchObject([{ id: 'abs_lic', anulada: true }]);
    expect(abs(backend, 2026)).toEqual(before);
  });

  test('Semana que cruza de año: cada día con su libro y edición solo desde el 1 de enero', async ({ page, login, backend }) => {
    seed2026(backend);
    await login('utp');
    await goTo(page, 'Semana');
    const row = page.locator('.fila-tal');
    await expect(row).toHaveCount(5);
    await expect(row.nth(0)).toContainText('Ajedrez antiguo');
    await expect(row.nth(4)).toContainText('Coro nuevo');
    await expect(row.nth(4)).not.toContainText('Ajedrez antiguo');
    await expect(page.getByText('Semana 1 de clases').first()).toBeVisible();
    await expect(page.getByText('Cierre de libros')).toBeVisible();
    await expect(row.nth(0).getByRole('button', { name: 'Agregar taller o reforzamiento' })).toHaveCount(0);
    await expect(row.nth(4).getByRole('button', { name: 'Agregar taller o reforzamiento' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Agregar actividad' })).toHaveCount(2);
  });

  test('Calendario y Horarios de un año cerrado: se ven y no se editan', async ({ page, login, backend }) => {
    seed2026(backend);
    await login('utp');
    await goTo(page, 'Calendario');
    await expect(page.getByRole('heading', { name: 'Diciembre 2026' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Evento', exact: true })).toHaveCount(0);
    await page.locator('.cal').getByText('Cierre de libros').click();
    await expect(page.getByRole('dialog')).toContainText('Cierre de libros');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Guardar' })).toHaveCount(0);
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
    await page.getByRole('group', { name: 'Año' }).getByRole('button', { name: '2027' }).click();
    await expect(page.getByRole('heading', { name: 'Diciembre 2027' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Evento', exact: true })).toBeVisible();

    await goTo(page, 'Horarios');
    await page.getByRole('button', { name: '2° Básico A' }).click();
    await expect(page.locator('.hg')).toContainText('Historia');
    await expect(page.locator('.hg-add')).toHaveCount(0);
    await expect(page.getByText('Esta semana cruza de año')).toBeVisible();
    await page.getByRole('button', { name: 'Semana siguiente' }).click();
    await expect(page.locator('.hg')).not.toContainText('Historia');
    await expect(page.locator('.hg-add').first()).toBeAttached();
  });

  test('una solicitud que quedó pendiente en 2026 se resuelve en 2027', async ({ page, login, backend }) => {
    seed2026(backend);
    backend.seed('DB_GESTION', 'leave_requests', [{ id: 'req_26', user_id: 'usr_pie', status: 'pendiente', kind: 'administrativo', date_from: '2027-03-08', date_to: '2027-03-08', jornada: 'completa', reason: '', block_materials: [] }], 2026);
    const before = backend.rows('DB_GESTION', 'leave_requests', 2026);
    await login('utp');
    await goTo(page, 'Permisos administrativos');
    await page.getByRole('button', { name: 'Resolver' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('Solicitud aprobada.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Resolver' })).toHaveCount(0);
    expect(backend.rows('DB_GESTION', 'leave_requests', 2027)).toMatchObject([{ id: 'req_26', status: 'aprobada' }]);
    expect(backend.rows('DB_GESTION', 'leave_requests', 2026)).toEqual(before);
    expect(abs(backend, 2027)).toMatchObject([{ id: 'abs_26', user_id: 'usr_pie', date_from: '2027-03-08' }]);
  });

  test('si el libro cerrado no responde, avisa y no muestra el día vacío', async ({ page, login, backend }) => {
    seed2026(backend);
    await page.route(/^https:\/\/e2e\.invalid\/core$/, async (route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as { payload?: { year?: number } };
      if (body.payload?.year === 2026) await route.abort();
      else await route.fallback();
    });
    await login('utp');
    await expect(page.getByText('No se pudieron consultar los datos de 2026.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Ausencias y reemplazos')).toHaveCount(0);
  });

  test('perfil docente: Mi día y Mi semana usan el horario del año de cada fecha', async ({ page, login, backend }) => {
    seed2026(backend);
    await login('docente');
    await expect(page.getByText('Historia').first()).toBeVisible();
    await expect(page.getByText('Lenguaje')).toHaveCount(0);
    await goTo(page, 'Mi semana');
    await expect(page.locator('.hg')).toContainText('Historia');
    await page.getByRole('button', { name: 'Semana siguiente' }).click();
    await expect(page.locator('.hg')).toContainText('Lenguaje');
    await expect(page.locator('.hg')).not.toContainText('Historia');
  });
});
