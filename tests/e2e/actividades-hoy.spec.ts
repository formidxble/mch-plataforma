import { expect, goTo, test, todayParts } from './fixtures';

test.describe('actividades: Hoy', () => {
  test('«Generar» abre el parte diario con las actividades del día y permite registrar una ausencia', async ({ page, login, backend }) => {
    const { today } = todayParts();
    backend.seed('DB_GESTION', 'calendar_events', [{ id: 'cal_parte', date: today, title: 'Acto de prueba', section: 'ESTUDIANTES', time: '10:00-11:00', detail_lines: ['10:00-10:30 | 1° Básico A | Ensayo |'] }]);
    await login('utp');
    await goTo(page, 'Hoy');
    await page.getByRole('button', { name: /Generar/ }).click();
    const parte = page.getByRole('dialog', { name: 'Parte diario' });
    const row = parte.getByRole('row').filter({ hasText: 'Acto de prueba' });
    await expect(row).toContainText('10:00–11:00');
    await expect(row).toContainText('10:00–10:30 1° Básico A · Ensayo');
    for (const name of ['Copiar tabla', 'Copiar imagen', 'Descargar imagen', 'WhatsApp', 'Abrir Gmail']) await expect(parte.getByRole('button', { name })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await parte.getByRole('button', { name: 'Registrar ausencia de último momento' }).click();
    // El foco queda en el primer campo, no en «Cerrar».
    await expect(page.getByRole('dialog', { name: 'Registrar ausencia' }).getByLabel('Docente o funcionario/a')).toBeFocused();
  });
});
