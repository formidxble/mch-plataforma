/** Reuniones de curso: programar, escribir entre varios, asistencia con PIN, acuerdos, cierre y acta. */
import type { Page } from '@playwright/test';
import type { Backend } from './backend';
import { expect, test, todayParts } from './fixtures';

const { today } = todayParts();
const sinDesborde = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

const reunion = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  course_id: 'crs_1a',
  date: today,
  area: 'docente',
  kind: 'reunion_lineal',
  status: 'registrado',
  title: 'Reunión de nivel 2',
  author_id: 'usr_docente',
  flags: { asistencia_pin: true },
  details: { bloques: { vision: 'Curso tranquilo.' } },
  participants: [
    { user_id: 'usr_docente', nombre: 'Daniela Prueba', cargo: 'Profesor jefe' },
    { user_id: 'usr_pie', nombre: 'Paula Prueba', cargo: 'PIE' },
  ],
  ...extra,
});
const vigente = (b: Backend, id = 'cev_r2') => b.rows('DB_LIBRO', 'course_events').find((e) => e.id === id)!;

test('el profesor jefe programa la reunión, usa los datos del curso, acuerda y cierra', async ({ page, login, backend }) => {
  backend.seed('DB_LIBRO', 'course_events', [reunion('cev_r1', { date: `${backend.year}-01-05`, title: 'Reunión de nivel 1' })]);
  backend.seed('DB_LIBRO', 'agreements', [{ id: 'agr_viejo', scope_type: 'course', scope_id: 'crs_1a', course_id: 'crs_1a', event_id: 'cev_r1', text: 'Citar a las familias', due_date: `${backend.year}-02-01`, status: 'pendiente', responsible_id: 'usr_pie', responsible_name: 'Paula Prueba' }]);
  await login('docente');
  await page.goto('/#/libro/reuniones');
  await page.getByRole('button', { name: 'Programar reunión' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Programar reunión' });
  await expect(dialogo.getByLabel('Curso')).toHaveValue('crs_1a');
  await expect(dialogo.getByLabel('Título')).toHaveValue('Reunión de nivel 2');
  await expect(dialogo.getByText('queda 1 acuerdo por cumplir')).toBeVisible();
  await expect(dialogo.getByRole('checkbox', { name: /Daniela Prueba/ })).toBeChecked();
  await dialogo.getByLabel('Agregar funcionario').selectOption({ label: 'Paula Prueba' });
  await dialogo.getByLabel('Lugar').fill('Sala 3');
  await sinDesborde(page);
  await dialogo.getByRole('button', { name: 'Programar', exact: true }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Reunión de nivel 2' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Acuerdos anteriores' })).toContainText('Citar a las familias');
  await page.getByLabel('Estado de «Citar a las familias»').selectOption('cumplido');
  await expect(page.getByRole('region', { name: 'Acuerdos anteriores' })).toHaveCount(0);

  const vision = page.getByRole('region', { name: 'a) Visión general del curso' });
  await vision.getByRole('button', { name: 'Insertar cifras' }).click();
  await expect(vision.getByRole('textbox')).toHaveValue(/Matrícula: 2 · Con PIE: 1/);
  await page.getByLabel('Agregar estudiante').selectOption({ label: 'Ficticio Dos Bruno' });
  await page.getByRole('region', { name: 'Estudiantes tratados' }).getByLabel('Situación').fill('Faltan apoyos en lectura.');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Todo guardado')).toBeVisible();
  await expect(vision).toContainText('Última edición: Daniela Prueba');

  const acuerdos = page.getByRole('region', { name: 'Acuerdos', exact: true });
  await acuerdos.getByLabel('Nuevo acuerdo').fill('Tutoría semanal');
  await acuerdos.getByLabel('Responsable').selectOption('usr_pie');
  await acuerdos.getByLabel('Plazo').fill(`${backend.year}-12-30`);
  await acuerdos.getByRole('button', { name: 'Agregar acuerdo' }).click();
  await expect(acuerdos.getByText('Tutoría semanal')).toBeVisible();
  await page.getByLabel('Asistencia de Paula Prueba').selectOption('justificado');
  await expect(page.getByLabel('Asistencia de Paula Prueba')).toHaveValue('justificado');
  await sinDesborde(page);

  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar reunión' }).click();
  await expect(page.getByText(/^Cerrada el/)).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reabrir' })).toHaveCount(0); // solo UTP o administración
  await page.getByLabel('Estado de «Tutoría semanal»').selectOption('en_proceso');
  await expect(page.getByText('Acuerdo actualizado.').last()).toBeVisible();

  await page.getByRole('link', { name: 'Acta', exact: true }).click();
  const acta = page.getByRole('article');
  await expect(acta).toContainText('Faltan apoyos en lectura.');
  await expect(acta).toContainText('Tutoría semanal');
  await expect(acta.getByRole('region', { name: 'Firmas' })).toContainText('Daniela Prueba');
  await sinDesborde(page);
});

test('dos personas a la vez: lo de otro bloque se une solo; en el mismo, se elige y nada se pierde', async ({ page, login, backend }) => {
  backend.seed('DB_LIBRO', 'course_events', [reunion('cev_r2')]);
  const otra = (bloques: Record<string, string>) => backend.edit('DB_LIBRO', 'course_events', 'cev_r2', { ...vigente(backend), details: { bloques: { ...(vigente(backend).details as { bloques: object }).bloques, ...bloques } } });
  await login('pie');
  await page.goto('/#/libro/reuniones/cev_r2');
  const apoyos = page.getByRole('region', { name: 'd) Situación académica y apoyos' }).getByRole('textbox');
  const vision = page.getByRole('region', { name: 'a) Visión general del curso' });
  await expect(page.getByRole('button', { name: 'Cerrar', exact: true })).toHaveCount(0); // participa, no dirige

  await apoyos.fill('Dos estudiantes con PACI.');
  otra({ vision: 'Texto de la jefatura.' });
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Todo guardado')).toBeVisible();
  expect((vigente(backend).details as { bloques: object }).bloques).toMatchObject({ vision: 'Texto de la jefatura.', academica: 'Dos estudiantes con PACI.' });

  await vision.getByRole('textbox').fill('Lo que escribió PIE.');
  otra({ vision: 'Otra vez la jefatura.' });
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(vision.getByRole('alert')).toContainText('Lo que escribió PIE.');
  await expect(vision.getByRole('textbox')).toHaveValue('Otra vez la jefatura.');
  await vision.getByRole('button', { name: 'Dejar ambos textos' }).click();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Todo guardado')).toBeVisible();
  expect((vigente(backend).details as { bloques: { vision: string } }).bloques.vision).toBe('Otra vez la jefatura.\nLo que escribió PIE.');

  // Se cierra mientras escribe: no se guarda, y el texto queda para copiarlo.
  await vision.getByRole('textbox').fill('Última idea.');
  backend.edit('DB_LIBRO', 'course_events', 'cev_r2', { ...vigente(backend), closed_at: 1, closed_by: 'usr_utp' });
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Última idea.' })).toBeVisible();
});

test('PIN: quien dirige lo muestra y el participante marca desde su celular', async ({ page, login, backend }) => {
  backend.seed('DB_LIBRO', 'course_events', [reunion('cev_r2')]);
  await login('docente');
  await page.goto('/#/libro/reuniones/cev_r2');
  await page.getByRole('button', { name: 'Generar PIN de asistencia' }).click();
  const pin = (await page.getByTestId('pin').textContent())!;
  expect(pin).toMatch(/^\d{6}$/);
  await page.evaluate(() => sessionStorage.clear());

  await login('pie');
  await page.goto('/#/libro/reuniones');
  await page.getByRole('link', { name: 'Marcar asistencia: Reunión de nivel 2' }).click();
  await page.getByLabel('PIN de 6 dígitos').fill(pin === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Marcar mi asistencia' }).click();
  await expect(page.getByRole('alert')).toContainText('PIN incorrecto');
  await page.getByLabel('PIN de 6 dígitos').fill(pin);
  await page.getByRole('button', { name: 'Marcar mi asistencia' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Asistencia registrada' })).toBeVisible();
  await sinDesborde(page);
  await page.getByRole('link', { name: 'Volver' }).click();
  await expect(page.getByRole('region', { name: 'Participantes y asistencia' })).toContainText('Presente · PIN');
});

test('UTP reabre con motivo; desde la ficha del curso se abre la reunión', async ({ page, login, backend }) => {
  backend.seed('DB_LIBRO', 'course_events', [reunion('cev_r2', { closed_at: Date.now(), closed_by: 'usr_docente' })]);
  await login('utp');
  await page.goto('/#/cursos/crs_1a');
  await page.getByRole('tab', { name: 'Paneo y reuniones' }).click();
  await expect(page.getByText('[object Object]')).toHaveCount(0);
  await page.getByRole('link', { name: 'Abrir reunión' }).click();
  await page.getByRole('button', { name: 'Reabrir' }).click();
  await page.getByRole('dialog').getByLabel('Motivo').fill('Faltó un acuerdo');
  await page.getByRole('dialog').getByRole('button', { name: 'Reabrir' }).click();
  await expect(page.getByText(/^Reabierta el .*Ulises Prueba: Faltó un acuerdo/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'a) Visión general del curso' }).getByRole('textbox')).toHaveValue('Curso tranquilo.');
});
