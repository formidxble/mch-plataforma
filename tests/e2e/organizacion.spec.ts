/**
 * Organización académica y perfil docente (paridad con la plataforma publicada): Horarios, Actividades
 * permanentes, Espacios por edificio y las vistas del docente (Mi día, Mi semana, Pedir espacio, Permisos).
 * Datos 100 % ficticios sembrados en cada prueba.
 */
import type { Page } from '@playwright/test';
import { expect, test, todayParts } from './fixtures';
import { seedOrganizacion } from './organizacion-datos';

/** Abre el menú en móvil (si corresponde) y elige una entrada del menú lateral. */
async function menu(page: Page, label: string) {
  const toggle = page.getByRole('button', { name: 'Menú' });
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: label, exact: true }).click();
}

async function verComoDocente(page: Page) {
  const toggle = page.getByRole('button', { name: 'Menú' });
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole('group', { name: 'Perfil de vista' }).getByRole('button', { name: 'Docente' }).click();
  if (await toggle.isVisible()) await toggle.click();
}

test.describe('organización académica', () => {
  test('horarios: por curso con ausencia marcada, por docente y sábana', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts().today);
    await login('utp');
    await menu(page, 'Horarios');
    await expect(page.getByRole('heading', { name: 'Horarios', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sin clases' })).toBeVisible();

    await page.getByRole('group', { name: 'Ciclo' }).getByRole('button', { name: /Educación parvularia/ }).click();
    const grid = page.getByRole('table', { name: 'Horario semanal' });
    await expect(grid.getByText('Lenguaje verbal').first()).toBeVisible();
    await expect(grid.getByText('Ausente · sin cubrir')).toHaveCount(4);
    await expect(grid.getByText(/↪ Pamela/)).toHaveCount(1);

    await page.getByRole('button', { name: 'Por docente / PIE' }).click();
    await page.getByLabel('Funcionario/a').selectOption('usr_educ');
    await expect(page.getByRole('table', { name: 'Horario semanal' }).getByText('Preparación').first()).toBeVisible();

    await page.getByRole('button', { name: 'Sábana', exact: true }).click();
    const sab = page.getByRole('table', { name: /Sábana del/ });
    await expect(sab.getByText('Pre Kínder A')).toBeVisible();
    await expect(sab.getByText('1° Medio A')).toBeVisible();
  });

  test('horarios editables: arrastrar para mover e intercambiar', async ({ page, login, backend }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'Arrastrar se prueba en escritorio; en móvil se mueve desde el editor.');
    seedOrganizacion(backend, todayParts().today);
    await login('utp');
    await menu(page, 'Horarios');
    await page.getByRole('group', { name: 'Ciclo' }).getByRole('button', { name: /Educación parvularia/ }).click();
    await expect(page.getByText('Arrastra una asignatura sobre otra para intercambiar los bloques. Toca un bloque para editarlo.')).toBeVisible();
    // Origen y destino a la vista: si `dragTo` tiene que desplazar la página entre presionar y soltar, el arrastre
    // empieza sobre otra celda (la que quedó bajo el puntero) y la prueba movería otro bloque.
    await page.setViewportSize({ width: 1280, height: 1200 });
    await page.locator('[data-cell="M6|1"]').scrollIntoViewIfNeeded();
    const block = (id: string) => backend.rows('DB_GESTION', 'schedule_blocks').find((b) => b.id === id)!;

    // A una celda vacía: el bloque se mueve con su duración.
    await page.locator('[data-cell="M1|1"]').getByRole('button', { name: /Lenguaje verbal/ }).dragTo(page.locator('[data-cell="M6|1"]'));
    await expect(page.getByText('Bloque movido.')).toBeVisible();
    expect(block('blk_pk10')).toMatchObject({ day: 1, start: '12:15', end: '13:00' });

    // Sobre otra asignatura: se intercambian (M2 del lunes con M4 del martes).
    await page.locator('[data-cell="M2|1"]').getByRole('button', { name: /Lenguaje verbal/ }).dragTo(page.locator('[data-cell="M4|2"]'));
    await expect(page.getByText('Bloques intercambiados.')).toBeVisible();
    expect(block('blk_pk11')).toMatchObject({ day: 2, start: '10:30', end: '11:15' });
    expect(block('blk_pk23')).toMatchObject({ day: 1, start: '08:45', end: '09:30' });
  });

  test('horarios editables: crear desde una celda vacía, editar y eliminar un bloque', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts().today);
    await login('utp');
    await menu(page, 'Horarios');
    await page.getByRole('group', { name: 'Ciclo' }).getByRole('button', { name: /Educación parvularia/ }).click();

    await page.getByRole('button', { name: 'Nuevo bloque M6 Miércoles' }).click();
    const dlg = page.getByRole('dialog', { name: 'Nuevo bloque' });
    await expect(dlg.getByLabel('Inicio')).toHaveValue('12:15');
    await dlg.getByLabel('Funcionario/a').selectOption('usr_educ');
    await dlg.getByLabel('Asignatura / detalle').fill('Artes visuales');
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Bloque creado.')).toBeVisible();
    const created = backend.rows('DB_GESTION', 'schedule_blocks').find((b) => b.subject === 'Artes visuales');
    expect(created).toMatchObject({ day: 3, start: '12:15', end: '13:00', course_id: 'crs_pk', space_id: 'spc_s1', user_id: 'usr_educ', type: 'clase' });

    await page.locator('[data-cell="M6|3"]').getByRole('button', { name: /Artes visuales/ }).click();
    const ed = page.getByRole('dialog', { name: 'Editar bloque' });
    await ed.getByLabel('Asignatura / detalle').fill('Artes visuales y música');
    await ed.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Bloque actualizado.')).toBeVisible();
    const edited = backend.rows('DB_GESTION', 'schedule_blocks').find((b) => b.id === created!.id)!;
    expect(edited.subject).toBe('Artes visuales y música');
    expect(Number(edited.rev)).toBeGreaterThan(Number(created!.rev));

    page.once('dialog', (d) => void d.accept());
    await page.locator('[data-cell="M6|3"]').getByRole('button', { name: /Artes visuales/ }).click();
    await ed.getByRole('button', { name: 'Eliminar' }).click();
    await expect(page.getByText('Bloque eliminado.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'schedule_blocks').find((b) => b.id === created!.id)).toBeUndefined();
  });

  test('actividades permanentes: categorías, vigencia y edición con revisión', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts().today);
    await login('utp');
    await menu(page, 'Actividades permanentes');
    await expect(page.getByRole('heading', { name: 'Actividades permanentes' })).toBeVisible();
    const cats = page.getByRole('group', { name: 'Categoría' });
    await expect(cats.getByRole('button', { name: /Talleres ACLE/ })).toContainText('2');
    await expect(page.getByText(/Terminó/)).toBeVisible();
    await page.getByRole('button', { name: 'Solo vigentes' }).click();
    await expect(page.getByText('Fútbol')).toHaveCount(0);
    await expect(page.getByText(/No se hace/)).toBeVisible();

    // Crear desde el «+» del jueves.
    await page.getByRole('button', { name: 'Agregar actividad el Jueves' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Actividad').fill('Taller de robótica');
    await dlg.getByLabel('Inicio').fill('15:30');
    await dlg.getByLabel('Fin').fill('17:00');
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Actividad creada.')).toBeVisible();
    const created = backend.rows('DB_GESTION', 'weekly_matrix').find((r) => r.title === 'Taller de robótica');
    expect(created).toMatchObject({ day: 4, start: '15:30', end: '17:00', category: 'TALLER_ACLE' });
    const rev0 = Number(created!.rev);

    // Editar con la revisión vigente.
    await page.getByRole('button', { name: /Taller de robótica/ }).click();
    await dlg.getByLabel('Actividad').fill('Taller de robótica avanzada');
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Actividad actualizada.')).toBeVisible();
    const edited = backend.rows('DB_GESTION', 'weekly_matrix').find((r) => r.id === created!.id);
    expect(edited).toMatchObject({ title: 'Taller de robótica avanzada' });
    expect(Number(edited!.rev)).toBeGreaterThan(rev0);

    // Eliminar: queda con deleted_at (borrado lógico).
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: /Taller de robótica avanzada/ }).click();
    await dlg.getByRole('button', { name: 'Eliminar' }).click();
    await expect(page.getByText('Actividad eliminada.')).toBeVisible();
    await expect(page.getByText('Taller de robótica avanzada')).toHaveCount(0);
    expect(backend.rows('DB_GESTION', 'weekly_matrix').find((r) => r.id === created!.id)).toBeUndefined();

    await page.getByRole('group', { name: 'Vista' }).getByRole('button', { name: 'Semanal' }).click();
    await expect(page.getByText('Ajedrez').first()).toBeVisible();
  });

  test('espacios: grupos por edificio con conteo, ficha con ocupación y reserva sin cruces', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts().today);
    await login('utp');
    await menu(page, 'Espacios');
    await expect(page.getByRole('heading', { name: 'Espacios', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Edificio Matriz/ })).toContainText('1');
    await page.getByRole('button', { name: /Edificio Matriz/ }).click();
    await page.getByRole('button', { name: /Biblioteca/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Biblioteca' });
    await expect(sheet.getByText('Ocupación fija semanal')).toBeVisible();
    await sheet.getByRole('button', { name: 'Reservar', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Reservar espacio' });
    await form.getByLabel('Inicio').fill('16:00');
    await form.getByLabel('Término').fill('17:00');
    await form.getByLabel('Actividad').fill('Experimento de germinación');
    await form.getByRole('button', { name: 'Reservar', exact: true }).click();
    await expect(page.getByText('Reserva registrada.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'space_bookings')).toHaveLength(1);
    await sheet.getByRole('button', { name: 'Reservar', exact: true }).click();
    await form.getByLabel('Inicio').fill('16:30');
    await form.getByLabel('Término').fill('17:30');
    await expect(form.getByText(/Se cruza con otra reserva/)).toBeVisible();
    await expect(form.getByRole('button', { name: 'Reservar', exact: true })).toBeDisabled();
  });
});

test.describe('perfil docente', () => {
  test('menú del docente y vistas Mi día, Mi semana e Inicio', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts().today);
    await login('docente');
    const toggle = page.getByRole('button', { name: 'Menú' });
    if (await toggle.isVisible()) await toggle.click();
    const nav = page.getByRole('navigation', { name: 'Navegación principal' });
    for (const label of ['Inicio y pendientes', 'Mi día', 'Mi semana', 'Pedir espacio', 'Permisos administrativos']) await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Horarios', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Espacios', exact: true })).toHaveCount(0);
    await nav.getByRole('link', { name: 'Mi semana', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mi semana' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Mi horario semanal' }).getByText('Lenguaje').first()).toBeVisible();
    await menu(page, 'Mi día');
    await expect(page.getByRole('heading', { name: 'Mi día' })).toBeVisible();
    await expect(page.getByText('Mi horario')).toBeVisible();
  });

  test('subtítulo del menú según el perfil y horario de solo lectura para el docente', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts().today);
    await login('docente');
    const toggle = page.getByRole('button', { name: 'Menú' });
    if (await toggle.isVisible()) await toggle.click();
    const nav = page.getByRole('navigation', { name: 'Navegación principal' });
    await expect(nav.locator('.side-title small')).toHaveText('Portal docente');
    await page.goto('/#/horarios');
    await page.getByRole('group', { name: 'Ciclo' }).getByRole('button', { name: /Educación parvularia/ }).click();
    await expect(page.getByText(/Arrastra una asignatura/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Nuevo bloque/ })).toHaveCount(0);
    await page.locator('[data-cell="M1|1"]').getByRole('button', { name: /Lenguaje verbal/ }).click();
    const info = page.getByRole('dialog', { name: 'Bloque' });
    await expect(info.getByText('Lenguaje verbal')).toBeVisible();
    await expect(info.getByRole('button', { name: 'Guardar' })).toHaveCount(0);
  });

  test('UTP en vista docente: ver como otra persona y volver a la gestión', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts().today);
    await login('utp');
    const toggle = page.getByRole('button', { name: 'Menú' });
    if (await toggle.isVisible()) await toggle.click();
    await expect(page.getByRole('navigation', { name: 'Navegación principal' }).locator('.side-title small')).toHaveText('Operación diaria');
    if (await toggle.isVisible()) await toggle.click();
    await verComoDocente(page);
    if (await toggle.isVisible()) await toggle.click();
    await expect(page.getByRole('navigation', { name: 'Navegación principal' }).locator('.side-title small')).toHaveText('Portal docente');
    if (await toggle.isVisible()) await toggle.click();
    await expect(page.getByRole('heading', { name: 'Mi día' })).toBeVisible();
    await page.getByLabel('Ver como').selectOption('usr_educ');
    await expect(page.getByText(/Elisa Prueba/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Volver a la gestión' }).click();
    await expect(page.getByRole('heading', { name: 'Mi día' })).toHaveCount(0);
  });

  test('pedir espacio: elige bloque libre y reserva', async ({ page, login, backend }) => {
    const { weekday } = todayParts();
    seedOrganizacion(backend, todayParts().today);
    await login('docente');
    await menu(page, 'Pedir espacio');
    await expect(page.getByRole('heading', { name: 'Pedir espacio' })).toBeVisible();
    for (let i = weekday; i > 5 && i <= 7; i++) await page.getByRole('button', { name: 'Día siguiente' }).click();
    await page.getByRole('group', { name: 'Espacio' }).getByRole('button', { name: 'Gimnasio' }).click();
    const t7 = page.locator('.pe-row').filter({ hasText: 'T7' });
    await t7.getByRole('button', { name: 'Libre · elegir' }).click();
    await page.getByLabel('Curso', { exact: true }).selectOption({ index: 1 });
    await page.getByLabel('¿Qué van a hacer?').fill('Circuito de habilidades motrices');
    await page.getByRole('button', { name: 'Reservar', exact: true }).click();
    await expect(page.getByText('Reserva guardada.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'space_bookings')).toMatchObject([{ space_id: 'spc_gim', start: '19:00', end: '19:45', user_id: 'usr_docente' }]);
    await expect(t7.getByRole('button', { name: 'Libre · elegir' })).toHaveCount(0);
  });
});
