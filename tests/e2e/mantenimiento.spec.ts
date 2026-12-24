import { expect, goTo, test } from './fixtures';

/** Mantenimiento (planificación del año siguiente). Los datos base vienen de `seedSchool` (nombres ficticios). */
const config = (backend: { rows: (b: string, t: string) => Record<string, unknown>[] }) => backend.rows('DB_CORE', 'staffing_config').find((c) => c.id === 'stc_2027') as Record<string, unknown> & {
  cursos: Record<string, unknown>[];
  jornadas: { id: string; periodos: string[][] }[];
  sedes: Record<string, unknown>[];
  pie: { cursos: Record<string, Record<string, unknown>>; coord: Record<string, unknown> };
};

test.describe('mantenimiento', () => {
  test('menú plano como la plataforma anterior y resumen del año', async ({ page, login }) => {
    await login('admin');
    await page.goto('./#/mantenimiento/resumen');
    await expect(page.getByRole('heading', { name: 'Mantenimiento 2027' })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Navegación principal' });
    const labels = await nav.getByRole('link').allInnerTexts();
    const own = labels.map((l) => l.trim()).filter((l) => ['Resumen', 'Importar planillas', 'Docentes y carga', 'Asignación (SR)', 'PIE (decreto 170)', 'Cursos, sedes y bloques', 'Año, respaldo y plataforma', 'Usuarios y permisos', 'Bitácora'].includes(l));
    expect(own).toEqual(['Resumen', 'Importar planillas', 'Docentes y carga', 'Asignación (SR)', 'PIE (decreto 170)', 'Cursos, sedes y bloques', 'Año, respaldo y plataforma', 'Usuarios y permisos', 'Bitácora']);
    await expect(nav.getByRole('heading', { name: 'Plataforma' })).toBeVisible();
    await expect(page.getByText('Guardado en la plataforma · 2027')).toBeVisible();

    await expect(page.getByText('Pasos sugeridos')).toBeVisible();
    await expect(page.getByText('1° Medio B: sin profesor/a jefe 2027')).toBeVisible();
    await expect(page.getByRole('row', { name: /Lenguaje y Comunicación/ }).first()).toBeVisible();

    await goTo(page, 'Importar planillas');
    await expect(page.getByRole('heading', { name: 'Importar planillas' })).toBeVisible();
    await goTo(page, 'Año, respaldo y plataforma');
    await expect(page.getByRole('heading', { name: 'Año, respaldo y plataforma' })).toBeVisible();
  });

  test('asignación: hoja del ciclo y franjas de electivos', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'staffing_assignments', [
      { id: 'sta_ele1', anio: 2027, docente_id: 'stt_ana', asignatura: 'ele', tipo: 'SR', horas: 6, cursos: ['1MA', '1MB'], franja: 'Electivo 1', nombre: 'Teatro' },
      { id: 'sta_ele2', anio: 2027, docente_id: 'stt_bruno', asignatura: 'ele', tipo: 'SR', horas: 6, cursos: ['1MA', '1MB'], franja: 'Electivo 1', nombre: 'Robótica' },
    ]);
    await login('utp');
    await page.goto('./#/mantenimiento/asignacion');
    await expect(page.getByRole('heading', { name: 'Asignación de profesores' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Media' })).toHaveAttribute('aria-selected', 'true');
    const filaA = page.getByRole('row', { name: /1° Medio A/ });
    await expect(filaA.getByRole('button', { name: /PRUEBA-A|Prueba/i }).first()).toBeVisible();
    await expect(filaA.getByText('Electivo 1')).toBeVisible();

    await page.getByRole('tab', { name: 'Franjas y electivos' }).click();
    const franja = page.getByRole('region', { name: 'Electivo 1' });
    await expect(franja.getByText('Teatro')).toBeVisible();
    await franja.getByLabel('Mover Robótica a otra franja').selectOption({ label: 'Sin franja' });
    await expect(page.getByText('Asignación movida.')).toBeVisible();
    expect(backend.rows('DB_CORE', 'staffing_assignments').find((a) => a.id === 'sta_ele2')!.franja).toBe('');
    await expect(page.getByRole('heading', { name: 'Asignaciones de varios cursos sin franja' })).toBeVisible();
  });

  test('PIE: horas del decreto 170 por curso', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('./#/mantenimiento/pie');
    await expect(page.getByRole('tab', { name: 'Horas por curso (decreto 170)' })).toHaveAttribute('aria-selected', 'true');
    await page.getByLabel('1° Medio A: NEET').fill('4');
    await page.getByLabel('1° Medio A: NEET').blur();
    await expect.poll(() => config(backend).pie?.cursos?.['1MA']?.neet).toBe(4);
    await page.getByLabel('1° Medio A: NEEP').fill('5');
    await page.getByLabel('1° Medio A: NEEP').blur();
    await expect.poll(() => config(backend).pie?.cursos?.['1MA']).toMatchObject({ neet: 4, neep: 5 });
    // Sin JEC: 7 + 5 × 3 = 22 h requeridas; 6 + 15 = 21 h pedagógicas → 24 h de contrato (65/35).
    const fila = page.getByRole('row', { name: /1° Medio A/ });
    await expect(fila.getByRole('cell', { name: '22', exact: true })).toBeVisible();
    await expect(fila.getByRole('cell', { name: '24', exact: true })).toBeVisible();

    await page.getByRole('tab', { name: 'Carga de docentes PIE' }).click();
    await expect(page.getByRole('tab', { name: 'Carga de docentes PIE' })).toHaveAttribute('aria-selected', 'true');
  });

  test('cursos, sedes y bloques', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('./#/mantenimiento/cursos');
    await expect(page.getByRole('heading', { name: 'Cursos, sedes, espacios y bloques' })).toBeVisible();

    await page.getByLabel('Sala de 1° Medio A').selectOption({ label: 'Sala 3' });
    await expect.poll(() => config(backend).cursos.find((c) => c.id === '1MA')?.sala).toBe('s3');
    await page.getByLabel('Profesor/a jefe de 1° Medio B').selectOption({ label: 'Bruno Ejemplo Soto' });
    await expect.poll(() => config(backend).cursos.find((c) => c.id === '1MB')?.jefe).toBe('stt_bruno');
    // 1° Medio A: Orientación con Ana, así que su jefatura se cambia en la asignación de Orientación.
    await expect(page.getByLabel('Profesor/a jefe de 1° Medio A')).toHaveValue('stt_ana');

    await page.getByRole('tab', { name: 'Sedes' }).click();
    await page.getByRole('button', { name: 'Agregar sede' }).click();
    const dlg = page.getByRole('dialog', { name: 'Nueva sede' });
    await dlg.getByLabel('Nombre').fill('Sede Anexo');
    await dlg.getByRole('button', { name: 'Crear sede' }).click();
    await expect(page.getByText('Sede creada.')).toBeVisible();
    expect(config(backend).sedes.map((s) => s.nombre)).toEqual(['Sede Matriz', 'Sede Anexo']);

    await page.getByRole('tab', { name: 'Bloques de horas' }).click();
    const manana = page.getByRole('region', { name: 'Jornada mañana (8:00 a 14:30)' });
    await expect(manana.getByText('Recreo · 15 min (09:30–09:45)')).toBeVisible();
    await manana.getByRole('button', { name: 'Agregar bloque seguido (+45 min)' }).click();
    await expect.poll(() => config(backend).jornadas.find((j) => j.id === 'manana')?.periodos.at(-1)).toEqual(['14:30', '15:15']);
    await expect(manana.getByText('9 bloques')).toBeVisible();
  });
});
