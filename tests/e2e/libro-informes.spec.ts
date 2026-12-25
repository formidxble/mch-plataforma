import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { sembrar } from './libro-informes.datos';

const cabe = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test('La ficha para la familia deja fuera lo sensible y lo reservado, y lo advierte', async ({ page, login, backend }) => {
  sembrar(backend);
  await login('utp');
  await page.goto('/#/estudiantes/stu_1');
  await page.getByRole('link', { name: 'Imprimir ficha' }).click();
  await expect(page.locator('.print-doc')).toContainText('Ficticia Uno Ana');
  await expect(page.locator('.print-doc')).toContainText('Participa con entusiasmo');
  await expect(page.locator('.print-doc')).not.toContainText('Texto sensible de prueba');
  await expect(page.locator('.print-doc')).not.toContainText(/reservad/i);
  await expect(page.getByTestId('inf-avisos')).toBeVisible();
  await cabe(page);
  await page.getByLabel('Para quién').selectOption('interno');
  await expect(page.locator('.print-doc')).not.toContainText('Texto sensible de prueba');
  await page.getByLabel('Incluir registros sensibles que puedo ver').check();
  await expect(page.locator('.print-doc')).toContainText('Texto sensible de prueba');
  // Volver a «familia» quita lo sensible.
  await page.getByLabel('Para quién').selectOption('familia');
  await expect(page.locator('.print-doc')).not.toContainText('Texto sensible de prueba');
  // Al imprimir quedan solo la hoja y su encabezado.
  await page.getByLabel('Para quién').selectOption('interno');
  await expect(page.getByTestId('inf-avisos')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-doc')).toBeVisible();
  await expect(page.locator('.inf-opciones')).toBeHidden();
  await expect(page.getByTestId('inf-avisos')).toBeHidden();
});

test('El informe del curso no nombra a nadie y baja a Excel', async ({ page, login, backend }) => {
  sembrar(backend);
  await login('conv');
  await page.goto('/#/libro/informes/curso');
  await expect(page.locator('.print-doc').first()).toContainText('Colegio Marina de Chile');
  await expect(page.locator('.print-doc').first()).not.toContainText('Ficticia');
  await cabe(page);
  const bajada = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect((await bajada).suggestedFilename()).toMatch(/\.xlsx$/);
});

test('Las presentaciones se recorren con el teclado', async ({ page, login, backend }) => {
  sembrar(backend);
  await login('utp');
  await page.goto('/#/libro/informes/presentaciones');
  await expect(page.locator('.pre-lam').first()).toContainText('Panorama de los cursos');
  await cabe(page);
  const bajada = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PowerPoint' }).click();
  expect((await bajada).suggestedFilename()).toMatch(/\.pptx$/);
  await page.getByRole('button', { name: 'Presentar' }).click();
  const p = page.getByRole('dialog', { name: 'Presentación' });
  await expect(p).toContainText('1 / ');
  await page.keyboard.press('ArrowRight');
  await expect(p).toContainText('2 / ');
  await page.keyboard.press('Home');
  await expect(p).toContainText('1 / ');
  await p.getByRole('button', { name: 'Cerrar la presentación' }).click();
  await expect(p).toBeHidden();
});

test('Mis acciones: lo que falta, lo registrado, y abrir, editar e imprimir', async ({ page, login, backend }) => {
  sembrar(backend);
  await login('docente');
  await page.goto('/#/libro/mis-acciones');
  await expect(page.getByRole('region', { name: 'Acuerdos a mi cargo' })).toContainText('Enviar guía de lectura');
  await expect(page.getByRole('region', { name: 'Firmas' })).toContainText('Compromiso de prueba: por firmar');
  const item = page.getByRole('listitem').filter({ hasText: 'Participa con entusiasmo' }).first();
  await expect(item).toContainText('Ficticia Uno Ana');
  await expect(page.getByText('Texto sensible de prueba')).toHaveCount(0);
  await cabe(page);
  await item.getByRole('button', { name: 'Abrir' }).click();
  await expect(item.getByRole('article')).toContainText('Enviar guía de lectura');
  await item.getByRole('button', { name: 'Editar' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('Observación');
  await page.keyboard.press('Escape');
  await page.getByLabel('Buscar').fill('nadie');
  await expect(page.getByText('Ningún registro coincide con los filtros.')).toBeVisible();
  await page.getByLabel('Buscar').fill('entusiasmo');
  await item.getByRole('button', { name: 'Imprimir' }).click();
  await expect(page.locator('.print-doc')).toContainText('Participa con entusiasmo');
  await cabe(page);
  await page.getByRole('button', { name: 'Volver' }).click();
  await page.getByRole('button', { name: 'Imprimir mi historial' }).click();
  await expect(page.locator('.print-doc')).toContainText('Historial del funcionario');
  await expect(page.locator('.print-doc')).toContainText('Daniela Prueba');
});

test('Sin permiso de informes, la pantalla lo dice y ofrece Mis acciones; enfermería la usa sin errores', async ({ page, login, backend }) => {
  sembrar(backend);
  await login('enf');
  await page.goto('/#/libro/mis-acciones');
  await expect(page.getByText('Aún no ha registrado nada en este año.')).toBeVisible();
  await expect(page.locator('.print-doc, [role=alert]')).toHaveCount(0);
  await page.goto('/#/libro/informes');
  await expect(page.locator('.print-doc')).toHaveCount(0);
});
