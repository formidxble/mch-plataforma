/**
 * Dejar listo el año nuevo: «Preparar año» (Datos y nóminas) y «Simular y publicar…» (Horarios por curso).
 * 2026 está cerrado y 2027 es el año activo. Datos y fechas ficticios.
 */
import type { Page } from '@playwright/test';
import type { Backend } from './backend';
import { expect, test } from './fixtures';

const rows = (b: Backend, table: string, y = 2027) => b.rows('DB_GESTION', table, y);

function seedOrigen(b: Backend) {
  b.addYear(2026);
  const base = { category: 'TALLER_ACLE', start: '15:00', end: '16:00', group: '', space_id: '', valid_from: '', valid_to: '', participant_ids: [], excluded_dates: [] };
  b.seed('DB_GESTION', 'weekly_matrix', [
    { ...base, id: 'mtx_ajedrez', title: 'Ajedrez', day: 1, valid_from: '2026-04-01', valid_to: '2026-12-18', excluded_dates: ['2026-09-14'] },
    { ...base, id: 'mtx_coro', title: 'Coro', day: 3, valid_to: '2026-07-01' },
    { ...base, id: 'mtx_consejo', title: 'Consejo', day: 5, category: 'REUNION_FIJA' },
  ], 2026);
  b.seed('DB_GESTION', 'school_weeks', [{ id: 'wk_2026_10', inicio: '2026-03-09', fin: '2026-03-13', tipo: 'lectiva', semestre: 1, etiqueta: '' }], 2026);
}
async function fechas(page: Page) {
  await page.getByLabel('Primer día de clases').fill('2027-03-03');
  await page.getByLabel('Inicio del segundo semestre').fill('2027-07-26');
  await page.getByLabel('Último día de clases').fill('2027-12-10');
  await page.getByRole('button', { name: 'Receso', exact: true }).click();
  const receso = page.getByRole('group', { name: 'Receso 1' });
  await receso.getByLabel('Receso', { exact: true }).fill('Receso de invierno');
  await receso.getByLabel('Desde').fill('2027-07-12');
  await receso.getByLabel('Hasta').fill('2027-07-23');
}

test.describe('preparar el año nuevo', () => {
  test.use({ momento: { today: '2026-12-28', activeYear: 2027 } });

  test('semanas y actividades permanentes: repetirlo no duplica y 2026 no cambia', async ({ page, login, backend }) => {
    seedOrigen(backend);
    const before = [rows(backend, 'weekly_matrix', 2026), rows(backend, 'school_weeks', 2026)];
    const seeded = rows(backend, 'school_weeks').length;
    await login('utp');
    await page.goto('./#/preparar-anio');
    await expect(page.getByRole('tab', { name: 'Preparar año' }).or(page.getByRole('button', { name: 'Preparar año' }))).toBeVisible();
    const semanas = page.getByRole('region', { name: 'Semanas lectivas' });
    await fechas(page);
    const quitar = semanas.getByRole('checkbox', { name: /fuera de estas fechas/ });
    if (seeded) await quitar.check();
    await expect(semanas.getByText('39 semanas de clases')).toBeVisible();
    await semanas.getByRole('button', { name: /^Guardar/ }).click();
    await expect(semanas.getByText('Semanas guardadas.')).toBeVisible();
    const weeks = rows(backend, 'school_weeks');
    expect(weeks).toHaveLength(41);
    expect(weeks.filter((w) => w.tipo === 'receso')).toHaveLength(2);

    const perm = page.getByRole('group', { name: 'Actividades permanentes' });
    await perm.getByText(/^Talleres ACLE/).click();
    // El taller que había terminado en julio viene sin marcar.
    await expect(perm.getByRole('checkbox', { name: /^Coro/ })).not.toBeChecked();
    await perm.getByRole('button', { name: 'Copiar 2 actividades' }).click();
    await expect(perm.getByText('Actividades copiadas a 2027.')).toBeVisible();
    const copied = rows(backend, 'weekly_matrix');
    expect(copied.map((m) => m.id).sort()).toEqual(['mtx_ajedrez', 'mtx_consejo']);
    expect(copied.find((m) => m.id === 'mtx_ajedrez')).toMatchObject({ valid_from: '', valid_to: '', excluded_dates: [], libro_origen: 2026 });

    // Segunda vez: las fechas ya vienen puestas, no hay nada que guardar y solo queda la actividad no copiada.
    await page.reload();
    await expect(page.getByLabel('Inicio del segundo semestre')).toHaveValue('2027-07-26');
    await expect(semanas.getByRole('button', { name: 'Semanas al día' })).toBeDisabled();
    await expect(perm).toContainText('3 actividades en 2026; 2 ya están en 2027.');
    await perm.getByText(/^Talleres ACLE/).click();
    await perm.getByRole('checkbox', { name: /^Coro/ }).check();
    await perm.getByRole('button', { name: 'Copiar 1 actividad' }).click();
    await expect(perm).toContainText('3 ya están en 2027.');
    expect(rows(backend, 'weekly_matrix')).toHaveLength(3);
    expect(rows(backend, 'school_weeks')).toHaveLength(41);
    expect([rows(backend, 'weekly_matrix', 2026), rows(backend, 'school_weeks', 2026)]).toEqual(before);
  });

  test('corregir una fecha cambia solo esas semanas', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('./#/preparar-anio');
    const semanas = page.getByRole('region', { name: 'Semanas lectivas' });
    await fechas(page);
    await semanas.getByRole('button', { name: /^Guardar/ }).click();
    await expect(semanas.getByText('Semanas guardadas.')).toBeVisible();
    const n = rows(backend, 'school_weeks').length;
    await page.getByLabel('Último día de clases').fill('2027-12-17');
    await semanas.getByRole('button', { name: 'Guardar 1 semana' }).click();
    await expect(semanas.getByRole('button', { name: 'Semanas al día' })).toBeVisible();
    expect(rows(backend, 'school_weeks')).toHaveLength(n + 1);
  });

  test('publicar el horario dos veces no duplica, respeta lo hecho a mano y se ve en Horarios', async ({ page, login, backend }) => {
    backend.edit('DB_CORE', 'staffing_teachers', 'stt_ana', { anio: 2027, user_id: 'usr_docente', nombre: 'Ana María Prueba Ejemplo', depto: 'Lenguaje', ciclo: 'Media', vacante: false, horas: { sr_tit: 30, sr_cta: 0, sep_tit: 0, sep_cta: 6, pie_tit: 0, pie_cta: 0 } });
    backend.seed('DB_CORE', 'courses', [{ id: 'crs_1ma', name: '1º MEDIO A', ciclo: 'Media', orden: 20, status: 'activo', anio: 2027 }]);
    backend.seed('DB_CORE', 'staffing_sessions', [
      { id: 'sts_len', anio: 2027, unidad: 'A:sta_len_a', dia: 1, p: 0, len: 2, fijo: false },
      { id: 'sts_mat', anio: 2027, unidad: 'A:sta_mat', dia: 2, p: 0, len: 2, fijo: false },
    ]);
    const manual = rows(backend, 'schedule_blocks');
    const nuestros = () => rows(backend, 'schedule_blocks').filter((x) => x.origen === 'mantenimiento');
    await login('utp');
    await page.goto('./#/mantenimiento/horarios');
    await page.getByRole('button', { name: 'Simular y publicar…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Simular y publicar el horario 2027' });
    await expect(dlg.getByRole('group', { name: 'Resultado de la simulación' })).toContainText('Bloques nuevos');
    await expect(dlg.getByText(/docente sin cuenta vinculada/)).toBeVisible();
    await expect(dlg.getByText(/horas sin ubicar/)).toBeVisible();
    expect(rows(backend, 'schedule_blocks')).toEqual(manual);
    await dlg.getByRole('button', { name: /^Publicar/ }).click();
    await expect(dlg.getByText(/^Horario 2027 publicado/)).toBeVisible();
    const first = nuestros();
    expect(first.filter((x) => x.course_id === 'crs_1ma' && x.user_id === 'usr_docente').map((x) => [x.day, x.start])).toEqual([[2, '08:00'], [2, '08:45']]);
    expect(rows(backend, 'schedule_blocks').filter((x) => x.origen !== 'mantenimiento')).toEqual(manual);
    await expect(dlg.getByRole('button', { name: 'Publicar', exact: true })).toBeDisabled();

    // Se mueve un bloque en la planificación y se publica otra vez: cambia en su lugar.
    backend.edit('DB_CORE', 'staffing_sessions', 'sts_len', { anio: 2027, unidad: 'A:sta_len_a', dia: 3, p: 0, len: 2, fijo: false });
    await page.reload();
    await page.getByRole('button', { name: 'Simular y publicar…' }).click();
    await dlg.getByRole('button', { name: 'Publicar 2 cambios' }).click();
    await expect(dlg.getByText('Horario 2027 publicado: 2 cambios guardados.')).toBeVisible();
    expect(nuestros().map((x) => x.id).sort()).toEqual(first.map((x) => x.id).sort());
    expect(nuestros().filter((x) => x.course_id === 'crs_1ma' && x.user_id === 'usr_docente').every((x) => x.day === 4)).toBe(true);

    // El 28 de diciembre se mira la semana de 2026; el horario publicado se ve desde enero.
    await page.goto('./#/horarios');
    await page.getByRole('button', { name: 'Semana siguiente' }).first().click();
    await page.getByRole('button', { name: 'Media', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Horario semanal' })).toContainText('Lenguaje');
  });
});

test.describe('antes del cierre', () => {
  test.use({ momento: { today: '2026-12-26', activeYear: 2026 } });

  test('el horario 2027 se puede simular, pero no publicar', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'staffing_sessions', [{ id: 'sts_len', anio: 2027, unidad: 'A:sta_len_a', dia: 1, p: 0, len: 2, fijo: false }]);
    await login('utp');
    await page.goto('./#/mantenimiento/horarios');
    await page.getByRole('button', { name: 'Simular y publicar…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Simular y publicar el horario 2027' });
    await expect(dlg.getByText('El libro de 2027 se crea al cerrar 2026.', { exact: false })).toBeVisible();
    // «1° Medio A» no existe en la plataforma: se elige a mano a qué curso corresponde.
    await dlg.getByLabel('1° Medio A').selectOption({ label: '1° Básico A' });
    await expect(dlg.getByText('1° Medio A se publica como 1° Básico A.', { exact: false })).toBeVisible();
    await expect(dlg.getByRole('group', { name: 'Resultado de la simulación' })).toContainText('2');
    await expect(dlg.getByRole('button', { name: /^Publicar/ })).toBeDisabled();
  });
});
