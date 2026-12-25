import type { Page } from '@playwright/test';
import { bootstrapService } from '../unit/simulator';
import type { Backend } from './backend';
import { expect, test } from './fixtures';

const ir = (page: Page, ruta: string) => page.evaluate((r) => void (window.location.hash = r), ruta);
const ficha = (b: Backend) => `traspaso_${b.year}`;
const fila = (b: Backend, seccion: string, d: Record<string, unknown> = {}, curso = 'crs_1a') => ({ id: `cse_${curso}_${seccion}`, course_id: curso, ficha: ficha(b), seccion, responsible_id: '', colaborador_ids: [], status: 'pendiente', due_date: '', texto: '', items: [], data: {}, ...d });
const secciones = (b: Backend) => b.rows('DB_LIBRO', 'course_sections');
const de = (b: Backend, seccion: string, curso = 'crs_1a') => secciones(b).find((r) => r.seccion === seccion && r.course_id === curso && r.ficha === ficha(b))!;
const caja = (page: Page, nombre: string) => page.getByRole('region', { name: nombre, exact: true });

test('UTP fija el plazo, asigna todo y ve el avance de cursos y personas', async ({ page, backend, login }) => {
  await login('utp');
  await ir(page, '/libro/traspaso/plazo');
  await page.getByLabel('Fecha tope para todos').fill(`${backend.year}-12-31`);
  await page.getByRole('button', { name: 'Guardar plazo' }).click();
  await expect(page.getByText('Plazo guardado.')).toBeVisible();
  await page.getByLabel('Curso o persona').selectOption({ label: '2° Básico A' });
  await page.getByLabel('Nueva fecha').fill(`${backend.year + 1}-01-08`);
  await page.getByRole('button', { name: 'Agregar excepción' }).click();
  await expect(page.getByText(/hasta el 8 ene/)).toBeVisible();

  await page.getByRole('button', { name: 'Cursos', exact: true }).click();
  await page.getByRole('button', { name: 'Asignar automáticamente' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByText('2° Básico A, profesor jefe: el curso no tiene profesor jefe registrado')).toBeVisible();
  await modal.getByLabel('Avisar por correo a cada persona').check();
  await modal.getByRole('button', { name: 'Asignar', exact: true }).click();
  await expect(page.getByText('8 secciones asignadas.')).toBeVisible();
  await expect.poll(() => backend.mail.sent.length).toBe(1);
  expect(de(backend, 'tray_ped').responsible_id).toBe('usr_docente');

  await page.getByRole('button', { name: 'Personas', exact: true }).click();
  await expect(page.getByText('0 de 8 listas · 1 curso')).toBeVisible();

  // Asignación manual de una sección, con colaborador.
  await ir(page, `/libro/traspaso/curso/crs_1a/${backend.year}`);
  await page.getByRole('button', { name: 'Antecedentes del curso' }).click();
  await caja(page, 'Programa de Integración (PIE)').getByRole('button', { name: 'Asignar' }).click();
  await page.getByRole('dialog').getByLabel('Responsable').selectOption({ label: 'Paula Prueba' });
  await page.getByRole('dialog').getByLabel('Daniela Prueba').check();
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(caja(page, 'Programa de Integración (PIE)').getByText('A cargo: Paula Prueba, Daniela Prueba')).toBeVisible();
  expect(de(backend, 'pie')).toMatchObject({ responsible_id: 'usr_pie', colaborador_ids: ['usr_docente'] });
});

test('el docente ve al entrar lo que le falta y lo completa en una sola página (390 px)', async ({ page, backend, login }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  backend.edit('DB_CORE', 'users', 'usr_docente', { ...backend.rows('DB_CORE', 'users').find((u) => u.id === 'usr_docente'), assigned_courses: ['crs_1a', 'crs_2a'] });
  backend.seed('DB_LIBRO', 'course_sections', [fila(backend, 'tray_ped', { responsible_id: 'usr_docente' }), fila(backend, 'foco_ped', { responsible_id: 'usr_docente' }), fila(backend, 'otros', { colaborador_ids: ['usr_docente'] }, 'crs_2a'), fila(backend, 'pie', { responsible_id: 'usr_pie' })]);
  await login('docente');
  await ir(page, '/libro');
  await expect(page.getByText('le faltan 3 secciones de 2 cursos')).toBeVisible();
  await page.getByRole('link', { name: 'Completar ahora' }).click();

  const tray = caja(page, 'Trayectoria pedagógica');
  await tray.getByRole('button', { name: 'Marcar como lista' }).click();
  await expect(tray.getByRole('alert')).toHaveText('Escriba el contenido de la sección.');
  await tray.getByRole('button', { name: '¿Qué considerar?' }).click();
  await expect(tray.getByText(/Ejemplo:/)).toBeVisible();
  await tray.getByLabel('Trayectoria pedagógica').fill('El curso avanzó en lectura.');
  await tray.getByRole('button', { name: 'Guardar avance' }).click();
  await expect(page.getByText('Avance guardado.')).toBeVisible();
  await tray.getByLabel('Trayectoria pedagógica').fill('El curso avanzó en lectura y cálculo.');
  await tray.getByRole('button', { name: 'Marcar como lista' }).click();
  await expect(tray.getByText('Lista', { exact: true })).toBeVisible();

  const foco = caja(page, 'Ámbito pedagógico');
  await foco.getByLabel('Agregar estudiante').selectOption({ label: 'Ficticia Uno Ana' });
  await foco.getByRole('button', { name: 'Marcar como lista' }).click();
  await expect(foco.getByRole('alert')).toHaveText('Indique el motivo de cada estudiante.');
  await foco.getByLabel('Motivo: Ficticia Uno Ana').fill('Apoyo en lectura');
  await foco.getByRole('button', { name: 'Marcar como lista' }).click();
  await expect(foco.getByText('Apoyo en lectura')).toBeVisible();
  await expect(page.getByText('Le falta 1 sección')).toBeVisible();
  await expect(page.getByRole('link', { name: '2° Básico A' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(de(backend, 'tray_ped')).toMatchObject({ status: 'lista', texto: 'El curso avanzó en lectura y cálculo.', responsible_id: 'usr_docente' });

  // En la ficha del curso solo puede escribir lo suyo.
  await ir(page, `/libro/traspaso/curso/crs_1a/${backend.year}`);
  await page.getByRole('button', { name: 'Antecedentes del curso' }).click();
  await expect(caja(page, 'Programa de Integración (PIE)')).toBeVisible();
  await expect(caja(page, 'Programa de Integración (PIE)').getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reiniciar' })).toHaveCount(0);
});

test('completar con datos, sugerencias, conclusión sin IA, impresión y reinicio', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'grades', [{ id: 'grd_1', student_id: 'stu_1', course_id: 'crs_1a', period: 'S1', promedio_general: '3,8', asignaturas: [{ nombre: 'Lenguaje', final: '3,8' }] }, { id: 'grd_2', student_id: 'stu_2', course_id: 'crs_1a', period: 'S1', promedio_general: '6,0', asignaturas: [{ nombre: 'Lenguaje', final: '6,0' }] }]);
  backend.seed('DB_LIBRO', 'student_events', [{ id: 'sev_r', student_id: 'stu_1', course_id: 'crs_1a', date: `${backend.year}-05-04`, area: 'convivencia', kind: 'protocolo', author_id: 'usr_conv', confidentiality: 'restricted', summary: 'Contenido reservado' }]);
  backend.seed('DB_LIBRO', 'course_sections', [fila(backend, 'fort_ped', { texto: 'Leen a diario.', status: 'lista' }), fila(backend, 'des_ped', { texto: 'Reforzar cálculo.', status: 'lista' }), fila(backend, 'tray_ped', { texto: 'Año de avances.', status: 'lista' })]);
  await login('utp');
  await ir(page, `/libro/traspaso/curso/crs_1a/${backend.year}`);
  await page.getByRole('button', { name: /Completar con los datos/ }).click();
  await expect(page.getByText(/secciones con borrador/)).toBeVisible();
  await page.getByRole('button', { name: 'Antecedentes del curso' }).click();
  const rend = caja(page, 'Rendimiento por asignatura');
  await expect(rend.getByText('Borrador por revisar')).toBeVisible();
  await expect(rend.getByText(/El promedio general del curso es 4,9/)).toBeVisible();
  await expect(caja(page, 'Convivencia escolar').getByText(/1 registro reservado/)).toBeVisible();
  await expect(page.getByText('Contenido reservado')).toHaveCount(0);

  await page.getByRole('button', { name: 'Conclusión y próximo año' }).click();
  const sug = caja(page, 'Sugerencias para el año siguiente');
  await sug.getByRole('button', { name: 'Agregar una propia' }).click();
  await sug.getByLabel('Sugerencia', { exact: true }).fill('Tutorías de lectura');
  await sug.getByRole('button', { name: 'Proponer con IA' }).click();
  await expect(sug.getByText('Propuesta de IA')).toBeVisible();
  await sug.getByRole('button', { name: 'Guardar sugerencias' }).click();
  await expect(page.getByText('Sugerencias guardadas.')).toBeVisible();

  const fin = caja(page, 'Conclusión final');
  await fin.getByRole('button', { name: 'Traer lo escrito en la ficha' }).click();
  await expect(fin.getByLabel('Recomendaciones (una por línea)')).toHaveValue('Tutorías de lectura');
  await fin.getByLabel('Conclusión', { exact: true }).fill('Curso con avances.');
  await fin.getByRole('button', { name: 'Concluir traspaso' }).click();
  await expect(page.getByText('Traspaso concluido.')).toBeVisible();
  const ev = backend.rows('DB_LIBRO', 'course_events');
  expect(ev).toHaveLength(1);
  expect(ev[0]).toMatchObject({ kind: 'cierre_traspaso', course_id: 'crs_1a', summary: 'Curso con avances.', author_id: 'usr_utp', details: { fortalezas: 'Leen a diario.', recomendaciones: 'Tutorías de lectura' } });

  await page.getByRole('link', { name: 'Imprimir', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ficha de traspaso · 1° Básico A' })).toBeVisible();
  await expect(page.getByText('Curso con avances.')).toBeVisible();
  await page.getByRole('link', { name: 'Volver' }).click();

  await page.getByRole('button', { name: 'Reiniciar' }).click();
  const m = page.getByRole('dialog');
  await m.getByLabel('Motivo').fill('Se escribió en otro curso');
  await expect(m.getByRole('button', { name: 'Reiniciar', exact: true })).toBeDisabled();
  await m.getByLabel('Para confirmar, escriba REINICIAR').fill('REINICIAR');
  await m.getByRole('button', { name: 'Reiniciar', exact: true }).click();
  await expect(page.getByText('Ficha reiniciada.')).toBeVisible();
  expect(secciones(backend).every((r) => r.texto === '' && r.status === 'pendiente')).toBe(true);
  expect(backend.rows('DB_LIBRO', 'course_events')).toHaveLength(0);
});

test('curso nuevo: se arma con estudiantes de dos cursos y proyecta su ficha', async ({ page, backend, login }) => {
  backend.seed('DB_LIBRO', 'course_sections', [fila(backend, 'fort_ped', { texto: 'Leen a diario.' }), fila(backend, 'fort_ped', { texto: 'Trabajan en equipo.' }, 'crs_2a'), fila(backend, 'foco_ped', { items: [{ student_id: 'stu_1', texto: 'Lectura' }, { student_id: 'stu_2', texto: 'No pasa' }] })]);
  await login('utp');
  await ir(page, '/libro/traspaso/nuevos');
  await page.getByRole('button', { name: 'Preparar curso nuevo' }).click();
  const m = page.getByRole('dialog');
  await m.getByLabel('Curso de destino').selectOption({ label: `2° Básico A ${backend.year + 1}` });
  await m.getByLabel(`Profesor jefe ${backend.year + 1}`).selectOption({ label: 'Daniela Prueba' });
  await m.getByLabel('Curso de origen').selectOption({ label: '1° Básico A' });
  await m.getByLabel('Ficticia Uno Ana').check();
  await m.getByText('Desde una lista (SIGE, Excel o pegada)').click();
  await m.getByLabel(/Pegue un estudiante por línea/).fill('Carla Ficticia Tres\nAlguien Desconocido');
  await m.getByRole('button', { name: 'Buscar en la matrícula' }).click();
  await expect(m.getByText('1 encontrados, 1 líneas sin coincidencia.')).toBeVisible();
  await m.getByRole('button', { name: 'Guardar curso' }).click();
  await expect(page.getByText('2 estudiantes', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Traer de las fichas de origen' }).click();
  await expect(page.getByText(/2 de 2 secciones con borrador/)).toBeVisible();
  const nuevo = secciones(backend).filter((r) => r.ficha === `nuevo_${backend.year + 1}`);
  expect(nuevo.map((r) => r.seccion).sort()).toEqual(['curso_nuevo', 'foco_ped', 'fort_ped']);
  expect(nuevo.every((r) => (r.lector_ids as string[])[0] === 'usr_docente')).toBe(true);
  expect(nuevo.find((r) => r.seccion === 'foco_ped')!.items).toEqual([{ student_id: 'stu_1', texto: 'Lectura' }]);
  expect(String(nuevo.find((r) => r.seccion === 'fort_ped')!.texto)).toContain('Desde 2° Básico A (1 estudiante): Trabajan en equipo.');

  // Se elimina y se vuelve a preparar.
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Eliminar', exact: true }).click();
  await expect(page.getByText('No hay cursos nuevos en preparación.')).toBeVisible();
  await page.getByRole('button', { name: 'Preparar curso nuevo' }).click();
  await m.getByLabel('Curso de destino').selectOption({ label: `2° Básico A ${backend.year + 1}` });
  await m.getByLabel('Curso de origen').selectOption({ label: '1° Básico A' });
  await m.getByLabel('Ficticia Uno Ana').check();
  await m.getByRole('button', { name: 'Guardar curso' }).click();
  await page.getByRole('button', { name: 'Traer de las fichas de origen' }).click();
  await expect(page.getByText(/2 de 2 secciones con borrador/).last()).toBeVisible();
  await expect.poll(() => secciones(backend).filter((r) => r.ficha === `nuevo_${backend.year + 1}`).length).toBe(3);
});

test('quien recibe el curso sabe dónde está la ficha del año cerrado y UTP la consulta sin escribir', async ({ page, backend, login }) => {
  const antes = backend.year - 1;
  backend.addYear(antes);
  bootstrapService(backend.env, 'API_LIBRO', antes);
  backend.seed('DB_LIBRO', 'course_sections', [{ ...fila(backend, 'tray_ped', { texto: 'Texto del año cerrado.', status: 'lista' }, 'crs_2a'), ficha: `traspaso_${antes}` }], antes);
  backend.edit('DB_CORE', 'students', 'stu_1', { ...backend.rows('DB_CORE', 'students').find((s) => s.id === 'stu_1'), promoted_year: backend.year, paso_curso: { desde: 'crs_2a' }, historial_cursos: [{ anio: antes, curso: 'crs_2a', situacion: 'promovido' }] });
  await login('docente');
  await ir(page, '/libro/traspaso');
  await expect(page.getByText(new RegExp(`Su ficha ${antes} está en el libro cerrado`))).toBeVisible();
  await ir(page, `/libro/traspaso/curso/crs_2a/${antes}`);
  await expect(page.getByText('el año está cerrado y solo se consulta')).toBeVisible();
  await expect(page.getByText('Texto del año cerrado.')).toHaveCount(0);

  await page.evaluate(() => sessionStorage.clear());
  await login('utp');
  await ir(page, `/libro/traspaso/curso/crs_2a/${antes}`);
  await expect(page.getByText('Texto del año cerrado.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Editar|Reabrir|Completar|Reiniciar|Asignar/ })).toHaveCount(0);
});
