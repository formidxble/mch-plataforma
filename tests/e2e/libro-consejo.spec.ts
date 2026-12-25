/** Consejo de promoción (Decreto 67): cálculo, informe, resolución, cierre, acta y propuesta al paso de curso. */
import type { Page } from '@playwright/test';
import type { Backend } from './backend';
import { expect, goTo, test } from './fixtures';

const sinDesborde = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

function sembrar(b: Backend) {
  const g = (student_id: string, notas: Record<string, string>) => ({ id: `grd_${student_id}`, student_id, course_id: 'crs_1a', period: 'FINAL', promedio_general: '', asignaturas: Object.entries(notas).map(([nombre, n]) => ({ nombre, notas: [n], final: '' })) });
  b.seed('DB_LIBRO', 'grades', [g('stu_1', { Lenguaje: '6,0', Matemática: '5,8', Religión: '2,0' }), g('stu_2', { Lenguaje: '3,5', Matemática: '3,8', Religión: '7,0' })]);
  b.seed('DB_LIBRO', 'attendance', [{ id: 'att_1', student_id: 'stu_1', course_id: 'crs_1a', month: `${b.year}-05`, days: {}, totals: { ausentes: 5 } }]);
  b.seed('DB_LIBRO', 'student_events', [{ id: 'sev_1', student_id: 'stu_2', course_id: 'crs_1a', date: `${b.year}-05-04`, area: 'docente', kind: 'entrevista', author_id: 'usr_docente', confidentiality: 'normal', status: 'registrado', summary: 'x', details: {} }]);
}

test('UTP: de la lista al consejo cerrado, con acta, plan y resolución en la ficha', async ({ page, login, backend }) => {
  test.setTimeout(60_000);
  sembrar(backend);
  await login('utp');
  await page.goto('/#/libro/consejo');
  await expect(page.getByTestId('consejo-total')).toContainText('1 estudiante requiere análisis: 1 por notas y 0 por asistencia');
  await page.getByText('1° Básico A', { exact: true }).click();
  await expect(page.getByText('2 asignaturas reprobadas y promedio 3,7 (requiere 5,0): Lenguaje 3,5, Matemática 3,8')).toBeVisible();
  await sinDesborde(page);
  // Con menos días de clases, Ana (5 inasistencias) baja del 85 %.
  await page.getByLabel('Días de clases del año').fill('30');
  await expect(page.getByTestId('consejo-total')).toContainText('1 por asistencia');
  await page.getByLabel('Días de clases del año').fill('');

  await page.getByRole('button', { name: 'Iniciar consejo' }).first().click();
  const dialogo = page.getByRole('dialog');
  await expect(dialogo.getByText('1 estudiante que requiere análisis')).toBeVisible();
  await expect(dialogo.getByRole('checkbox', { name: /Daniela Prueba/ })).toBeChecked();
  await dialogo.getByRole('button', { name: 'Iniciar consejo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Consejo de promoción ${backend.year}` })).toBeVisible();

  // Sin resolución no se cierra.
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Falta la resolución de: Ficticio Dos Bruno');
  await page.getByRole('dialog').getByRole('button', { name: 'Volver' }).click();

  await page.getByRole('button', { name: 'Insertar comparación' }).click();
  await expect(page.getByLabel('b) Brecha con los aprendizajes de su curso y sus consecuencias')).toHaveValue(/Lenguaje: 3,5 \(curso 4,8, diferencia -1,3\)/);
  await page.getByRole('button', { name: 'Proponer con IA' }).nth(1).click();
  await expect(page.getByRole('dialog').getByRole('textbox')).not.toHaveValue(/Bruno|Ficticio/);
  await page.getByRole('dialog').getByRole('button', { name: 'Pedir borrador' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Usar este texto' }).click();
  await expect(page.getByLabel('a) Progreso en el aprendizaje durante el año')).toHaveValue('Síntesis de prueba generada por el simulador.');
  await page.getByRole('radio', { name: 'Repite curso' }).check();
  await page.getByLabel('Fundamento de la decisión').fill('Los aprendizajes base no están logrados.');
  await page.getByRole('checkbox', { name: 'Tutoría de un docente o par' }).check();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Todo guardado')).toBeVisible();
  await page.getByRole('button', { name: 'Crear plan de acompañamiento con estas medidas' }).click();
  await expect(page.getByText('Plan de acompañamiento creado. Verlo en la ficha')).toBeVisible();
  expect(backend.rows('DB_LIBRO', 'plans')).toMatchObject([{ type: 'dec67', scope_id: 'stu_2', strategies: ['Tutoría de un docente o par'] }]);
  await sinDesborde(page);

  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar reunión' }).click();
  await expect(page.getByText(/^Cerrada el/)).toBeVisible();
  await page.getByLabel(/Subir acta firmada/).setInputFiles({ name: 'acta.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') });
  await expect(page.getByRole('region', { name: 'Acta firmada' }).getByRole('button', { name: 'Descargar' })).toBeVisible();

  await page.getByRole('link', { name: 'Acta', exact: true }).click();
  const acta = page.getByRole('article');
  await expect(acta).toContainText('Decreto 67 de 2018');
  await expect(acta).toContainText('Los aprendizajes base no están logrados.');
  await sinDesborde(page);

  await page.goto('/#/estudiantes/stu_2');
  await page.getByRole('tab', { name: 'Reuniones y consejo' }).click();
  await expect(page.getByText('Repite curso')).toBeVisible();
});

test('UTP marca directamente quién repite, sin consejo, y puede quitarlo', async ({ page, login, backend }) => {
  sembrar(backend);
  await login('utp');
  await page.goto('/#/libro/consejo');
  await page.getByLabel('Agregar estudiante que repite').fill('bruno');
  await page.getByRole('button', { name: 'Marcar que repite Ficticio Dos Bruno' }).click();
  const lista = page.getByRole('list', { name: 'Estudiantes que repiten' });
  await expect(lista).toContainText('Marcado directamente por Ulises Prueba');
  await page.getByLabel('Fundamento de Ficticio Dos Bruno').fill('Acordado con la familia.');
  await lista.getByRole('button', { name: 'Guardar' }).click();
  await expect(lista.getByRole('button', { name: 'Guardar' })).toHaveCount(0);
  expect(backend.rows('DB_LIBRO', 'course_events')).toMatchObject([{ kind: 'repitencia', course_id: 'crs_1a', anio: backend.year, details: { casos: [{ student_id: 'stu_2', resolucion: 'repite', texto: 'Acordado con la familia.', by: 'usr_utp' }] } }]);
  await sinDesborde(page);

  await page.goto('/#/estudiantes/stu_2');
  await page.getByRole('tab', { name: 'Reuniones y consejo' }).click();
  await expect(page.getByText('Repite curso')).toBeVisible();

  await page.goto('/#/libro/consejo');
  await page.getByRole('button', { name: 'Quitar de la lista a Ficticio Dos Bruno' }).click();
  await expect(page.getByText('Todavía no hay estudiantes en la lista.')).toBeVisible();
});

test('el docente ve solo sus cursos y no inicia el consejo', async ({ page, login, backend }) => {
  sembrar(backend);
  await login('docente');
  await page.goto('/#/libro/consejo');
  await expect(page.getByTestId('consejo-total')).toContainText('1 estudiante requiere análisis');
  await expect(page.getByText('2° Básico A', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Iniciar consejo' })).toHaveCount(0);
  await expect(page.getByText('El consejo lo inicia UTP')).toBeVisible();
  await expect(page.getByLabel('Agregar estudiante que repite')).toHaveCount(0);
});

test('el acta trae solo lo escrito por el consejo', async ({ page, login, backend }) => {
  sembrar(backend);
  backend.seed('DB_LIBRO', 'course_events', [
    { id: 'cev_a', kind: 'consejo_evaluacion', course_id: 'crs_1a', area: 'utp', date: `${backend.year}-12-18`, anio: backend.year, title: 'Consejo de promoción', author_id: 'usr_utp', participants: [], details: { casos: [{ student_id: 'stu_2', resolucion: 'repite', texto: 'Fundado' }] } },
  ]);
  await login('utp');
  await page.goto('/#/libro/consejo/cev_a/acta');
  const acta = page.getByRole('article');
  await expect(acta).toContainText('Fundamento: Fundado');
  await expect(acta).not.toContainText('Brecha');
});

test.describe('después del cambio de año', () => {
  test.use({ simulador: { now: Date.UTC(2026, 11, 27, 14, 0, 0), separate: true } });

  test('el paso de curso propone las repitencias y la persona las confirma', async ({ page, login, backend }) => {
    backend.seed('DB_LIBRO', 'course_events', [
      { id: 'cev_c', kind: 'consejo_evaluacion', course_id: 'crs_1a', area: 'utp', date: '2026-12-18', anio: 2026, title: 'Consejo de promoción 2026', author_id: 'usr_utp', closed_at: 1, closed_by: 'usr_utp', participants: [], details: { casos: [{ student_id: 'stu_2', resolucion: 'repite', texto: 'Fundado' }] } },
    ]);
    await login('admin');
    const token = await page.evaluate(() => Object.values(sessionStorage).map(String).join(' ').match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/)?.[0] ?? '');
    for (const s of ['API_LIBRO', 'API_MATERIAL', 'API_CORE'] as const) expect(backend.handle(s, JSON.stringify({ action: 'admin.closeYear', token, payload: { year: 2026, confirm: 'CERRAR 2026' } }))).toMatchObject({ ok: true });
    await page.reload();
    await goTo(page, 'Año, respaldo y plataforma');
    await expect(page.getByRole('status').filter({ hasText: 'hay 1 estudiante por marcar' })).toContainText('Ficticio Dos Bruno (1° Básico A)');
    await page.getByRole('button', { name: 'Lista de 1° Básico A' }).click();
    const situacion = page.getByLabel(/^Situación de Ficticio Dos/);
    await expect(situacion).toHaveValue(''); // nada se marca solo
    await page.getByRole('button', { name: 'Marcar como «repite»' }).click();
    await expect(situacion).toHaveValue('repite:crs_1a');

    // Con el libro 2027 abierto todavía se puede marcar a quien repitió en 2026.
    await page.goto('/#/libro/consejo');
    await expect(page.getByRole('heading', { name: 'Repiten en 2026' })).toBeVisible(); // parte en el año que terminó
    await page.getByLabel('Agregar estudiante que repite').fill('ana');
    await page.getByRole('button', { name: /^Marcar que repite .*Ana/ }).click();
    await expect(page.getByRole('list', { name: 'Estudiantes que repiten' })).toContainText('Ana');
    await goTo(page, 'Año, respaldo y plataforma');
    await expect(page.getByRole('status').filter({ hasText: 'lista de repitentes' })).toContainText('Ana');

    // El consejo de 2026 se consulta y se imprime, sin cambios.
    await page.goto('/#/libro/consejo/cev_c');
    await expect(page.getByText('Es de un año ya cerrado: solo consulta.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reabrir' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Acta', exact: true })).toBeVisible();
  });
});
