/** Cartas y actas: generar desde plantilla con sugeridos, imprimir, subir el acta firmada, reasignarla y anular. */
import type { Page } from '@playwright/test';
import type { Backend } from './backend';
import { expect, test, todayParts } from './fixtures';

const PDF = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') });
const cartas = (b: Backend) => b.rows('DB_LIBRO', 'student_events').filter((e) => e.kind === 'carta');

async function preparar(page: Page, backend: Backend) {
  await page.addInitScript(() => {
    const w = window as unknown as { __impreso: string[] };
    w.__impreso = [];
    window.print = () => void w.__impreso.push(document.querySelector('.ca-hojas')?.textContent ?? '');
  });
  const mes = todayParts().today.slice(0, 7);
  backend.edit('DB_CORE', 'students', 'stu_1', { ...backend.rows('DB_CORE', 'students').find((s) => s.id === 'stu_1'), contacto: { titular: { nombre: 'Rosa Ficticia', telefono: '+56 9 0000 0000' } } });
  backend.seed('DB_LIBRO', 'attendance', [{ id: `att_stu_1_${mes.replace('-', '')}`, student_id: 'stu_1', course_id: 'crs_1a', month: mes, days: {}, totals: { registrados: 60, presentes: 0, ausentes: 60, atrasos: 3, justificados: 4 } }]);
  backend.seed('DB_LIBRO', 'grades', [{ id: 'grd_1', student_id: 'stu_2', course_id: 'crs_1a', period: 'S1', asignaturas: [{ nombre: 'Lenguaje', final: '3,6' }, { nombre: 'Matemática', final: '5,9' }], promedio_general: '4,3' }]);
}
const impreso = (page: Page) => page.evaluate(() => (window as unknown as { __impreso: string[] }).__impreso);

test.describe('cartas y actas', () => {
  test('genera la carta sugerida, la corrige, la imprime y queda pendiente de firma', async ({ page, login, backend }) => {
    await preparar(page, backend);
    await login('conv');
    await page.goto('/#/libro/cartas/generar');
    await expect(page.getByRole('checkbox', { name: /Ficticia Uno Ana/ })).toBeVisible();
    await expect(page.getByText(/^Asistencia \d+,\d %$/)).toHaveCount(1);
    await page.getByRole('button', { name: 'Marcar sugeridos (1)' }).click();
    await page.getByLabel(/Revisar el compromiso/).fill(`${backend.year}-12-30`);
    await page.getByRole('button', { name: 'Revisar la carta' }).click();

    const texto = page.getByLabel('Texto de la carta');
    await expect(texto).toHaveValue(/Estimada familia de Ana Ficticia Uno, 1° Básico A/);
    await expect(texto).toHaveValue(/Yo, Rosa Ficticia/);
    await texto.fill(`${await texto.inputValue()}\n\nSe acuerda entrevista de seguimiento.`);
    await expect(page.getByLabel('Vista previa')).toContainText('Se acuerda entrevista de seguimiento.');
    await page.getByRole('button', { name: 'Guardar e imprimir' }).click();
    await expect(page.getByText('Carta guardada.')).toBeVisible();
    await expect.poll(async () => (await impreso(page)).join()).toContain('Se acuerda entrevista de seguimiento.');

    const [c] = cartas(backend);
    expect(c).toMatchObject({ student_id: 'stu_1', status: 'impresa', area: 'convivencia', author_id: 'usr_conv', details: { formato: 'Compromiso de asistencia' } });
    expect(backend.rows('DB_LIBRO', 'agreements')).toEqual([expect.objectContaining({ event_id: c!.id, due_date: `${backend.year}-12-30`, responsible_id: 'usr_conv' })]);
    await expect(page.getByRole('button', { name: '1 Pendientes de firma' })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'Ficticia Uno Ana' })).toContainText('Por firmar');
  });

  test('varias cartas como borrador; completa al apoderado y lo guarda en la ficha', async ({ page, login, backend }) => {
    await preparar(page, backend);
    await login('utp');
    await page.goto('/#/libro/cartas/generar');
    await page.getByLabel('Plantilla').selectOption('compromiso_academico');
    await expect(page.getByText('Lenguaje 3,6 · Una asignatura reprobada y promedio bajo 4,5')).toBeVisible();
    await page.getByRole('button', { name: 'Marcar todo el curso' }).click();
    await page.getByRole('button', { name: 'Revisar las cartas' }).click();
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByLabel('Apoderado(a)', { exact: true }).fill('Pedro Ficticio');
    await expect(page.getByLabel('Texto de la carta')).toHaveValue(/Yo, Pedro Ficticio/);
    await page.getByLabel(/Guardar también en la ficha/).check();
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page.getByText('2 cartas guardadas como borrador.')).toBeVisible();
    expect(cartas(backend).map((c) => c.status)).toEqual(['borrador', 'borrador']);
    await expect.poll(() => backend.rows('DB_CORE', 'students').find((s) => s.id === 'stu_2')?.contacto).toEqual({ titular: { nombre: 'Pedro Ficticio' } });

    // Imprimir un borrador lo deja por firmar.
    await page.getByRole('listitem').filter({ hasText: 'Ficticio Dos Bruno' }).getByRole('button', { name: 'Imprimir' }).click();
    await expect.poll(() => cartas(backend).find((c) => c.student_id === 'stu_2')?.status).toBe('impresa');
    await expect.poll(async () => (await impreso(page)).join()).toContain('Lenguaje (3,6)');

    await page.getByRole('listitem').filter({ hasText: 'Ficticia Uno Ana' }).getByRole('button', { name: 'Anular' }).click();
    await page.getByLabel('Motivo').fill('Se generó por error.');
    await page.getByRole('button', { name: 'Anular carta' }).click();
    await expect(page.getByText('Carta anulada.')).toBeVisible();
    expect(cartas(backend).find((c) => c.student_id === 'stu_1')).toMatchObject({ status: 'anulado', anulacion: { motivo: 'Se generó por error.' } });
  });

  test('acta firmada de dos estudiantes; se corrige la asignación y queda el historial', async ({ page, login, backend }) => {
    const { today } = todayParts();
    const carta = (id: string, student_id: string, extra = {}) => ({ id, student_id, course_id: 'crs_1a', date: today, area: 'utp', kind: 'carta', status: 'impresa', confidentiality: 'normal', author_id: 'usr_utp', summary: 'Compromiso', details: { formato: 'Compromiso académico' }, flags: {}, carta: { titulo: 'Compromiso académico', cuerpo: 'Texto', firmas: [] }, ...extra });
    backend.seed('DB_LIBRO', 'student_events', [carta('sev_c1', 'stu_1'), carta('sev_c2', 'stu_2')]);
    await login('utp');
    await page.goto('/#/libro/cartas');
    await page.getByLabel('Marcar carta de Ficticia Uno Ana').check();
    await page.getByLabel('Marcar carta de Ficticio Dos Bruno').check();
    await page.getByRole('button', { name: 'Subir acta para todas' }).click();
    const dialog = page.getByRole('dialog', { name: 'Subir actas firmadas' });
    await dialog.getByLabel(/Archivos escaneados/).setInputFiles(PDF('acta-grupo.pdf'));
    await expect(dialog.getByRole('checkbox', { name: /Compromiso académico/ })).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Guardar acta' }).click();
    await expect(page.getByText('Acta guardada.')).toBeVisible();
    const acta = () => backend.rows('DB_LIBRO', 'evidences')[0]!;
    expect(acta()).toMatchObject({ kind: 'acta_firmada', scope_type: 'course', student_ids: ['stu_1', 'stu_2'], carta_ids: ['sev_c1', 'sev_c2'], uploaded_by: 'usr_utp' });
    expect(acta().drive_id).toBeTruthy();
    await expect(page.getByRole('button', { name: '2 Firmadas' })).toBeVisible();

    await page.getByRole('tab', { name: 'Actas firmadas' }).click();
    await page.getByRole('button', { name: 'Cambiar estudiante' }).click();
    const cambio = page.getByRole('dialog', { name: 'Cambiar estudiante del acta' });
    await cambio.getByRole('button', { name: 'Quitar a Ficticio Dos Bruno' }).click();
    await cambio.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Asignación actualizada.')).toBeVisible();
    expect(acta()).toMatchObject({ student_id: 'stu_1', carta_ids: ['sev_c1'], historial_asignacion: [{ by: 'usr_utp', student_ids: ['stu_1', 'stu_2'] }] });
    await page.getByText('Asignaciones anteriores (1)').click();
    await expect(page.getByText(/Ficticia Uno Ana; Ficticio Dos Bruno · cambiada el/)).toBeVisible();
    // La carta de Bruno vuelve a estar por firmar.
    await page.getByRole('tab', { name: 'Cartas', exact: true }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'Ficticio Dos Bruno' })).toContainText('Por firmar');
  });

  test('docente: ve las cartas de su curso sin emitirlas y lo reservado sin su contenido', async ({ page, login, backend }) => {
    const { today } = todayParts();
    backend.seed('DB_LIBRO', 'student_events', [
      { id: 'sev_r', student_id: 'stu_1', course_id: 'crs_1a', date: today, area: 'convivencia', kind: 'carta', status: 'impresa', confidentiality: 'restricted', author_id: 'usr_conv', summary: 'Secreto', details: {}, flags: {}, carta: { titulo: 'Título secreto', cuerpo: 'Secreto' } },
      { id: 'sev_o', student_id: 'stu_3', course_id: 'crs_2a', date: today, area: 'utp', kind: 'carta', status: 'impresa', confidentiality: 'normal', author_id: 'usr_utp', summary: 'Otro curso', details: {}, flags: {} },
    ]);
    await login('docente');
    await page.goto('/#/libro/cartas');
    await expect(page.getByText('Carta reservada')).toBeVisible();
    await expect(page.getByText(/ecreto/)).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('tab', { name: 'Generar cartas' })).toHaveCount(0);
  });
});
