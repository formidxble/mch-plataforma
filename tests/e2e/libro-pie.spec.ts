/** PIE y planes: editor, aprobación, avance de un responsable, vista por curso, reserva por área y documentos con versiones. */
import { expect, test, todayParts } from './fixtures';

const PDF = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') });

test.describe('PIE y planes', () => {
  test('PIE crea un PAI con acciones y UTP lo aprueba', async ({ page, login, backend }) => {
    await page.addInitScript(() => (window.print = () => void ((window as unknown as { __impreso: string }).__impreso = document.querySelector('.ca-hojas')?.textContent ?? '')));
    await login('pie');
    await page.goto('/#/libro/pie');
    await expect(page.getByText('PAI o PACI vigente')).toBeVisible();
    await page.getByRole('button', { name: 'Nuevo plan para Ficticia Uno Ana' }).click();
    const d = page.getByRole('dialog', { name: 'Nuevo plan' });
    await expect(d.getByLabel('Tipo de plan')).toHaveValue('pai');
    await expect(d.getByLabel('Tipo de plan').locator('option')).toHaveCount(3);
    await d.getByLabel('Objetivo', { exact: true }).fill('Leer en voz alta un texto breve con fluidez.');
    await d.getByLabel('Fortalezas y preferencias').fill('Participa con entusiasmo.');
    await d.getByRole('button', { name: 'Agregar asignatura' }).click();
    await d.getByLabel('Asignatura 1', { exact: true }).fill('Lenguaje');
    await d.getByLabel('Apoyo en la asignatura 1').fill('Lectura guiada');
    await d.getByRole('tab', { name: /Acciones/ }).click();
    await d.getByRole('button', { name: 'Agregar acción' }).click();
    await d.getByLabel('Qué se hará').fill('Lectura compartida tres veces por semana');
    await d.getByLabel('Responsable', { exact: true }).selectOption('usr_docente');
    await d.getByLabel('Plazo').fill(`${backend.year}-01-10`);
    await d.getByRole('button', { name: 'Imprimir' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __impreso?: string }).__impreso ?? '')).toContain('Lectura compartida');
    await d.getByRole('button', { name: 'Guardar plan' }).click();
    await expect(page.getByText('Plan guardado.')).toBeVisible();
    const plan = () => backend.rows('DB_LIBRO', 'plans')[0]!;
    expect(plan()).toMatchObject({ type: 'pai', area: 'pie', status: 'borrador', author_id: 'usr_pie', confidentiality: 'area', shared_with: ['usr_docente'], scope_id: 'stu_1', details: { asignaturas: [{ nombre: 'Lenguaje', apoyo: 'Lectura guiada' }] } });
    await expect(page.getByText('PAI: 1 acción fuera de plazo')).toBeVisible();

    // Un plan PIE siempre es reservado: PIE suma a UTP al equipo para que lo apruebe.
    await page.getByRole('button', { name: 'PAI (borrador)' }).click();
    await page.getByLabel('Agregar al equipo').selectOption('usr_utp');
    await page.getByRole('button', { name: 'Guardar plan' }).click();
    await expect.poll(() => plan().shared_with).toEqual(['usr_utp', 'usr_docente']);

    await page.getByRole('button', { name: 'Salir' }).click();
    await login('utp');
    await page.goto('/#/libro/pie/planes');
    await page.getByLabel('Estado del plan').selectOption('aprobar');
    await page.getByRole('button', { name: 'Imprimir estos planes' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __impreso?: string }).__impreso ?? '')).toContain('Leer en voz alta');
    await page.getByRole('button', { name: 'Abrir' }).click();
    await page.getByRole('tab', { name: 'Firmas y familia' }).click();
    await page.getByRole('button', { name: 'Aprobar' }).click();
    await page.getByRole('button', { name: 'Guardar plan' }).click();
    await expect.poll(() => plan()).toMatchObject({ status: 'vigente', approval: { estado: 'aprobado', by: 'usr_utp' } });
  });

  test('un responsable solo actualiza su acción; lo reservado de PIE no se muestra a otras áreas', async ({ page, login, backend }) => {
    const { today } = todayParts();
    const base = { scope_type: 'student', student_id: 'stu_1', scope_id: 'stu_1', course_id: 'crs_1a', area: 'pie', status: 'vigente', type: 'pai', author_id: 'usr_pie', confidentiality: 'area', details: {}, strategies: [], signatures: [] };
    backend.seed('DB_LIBRO', 'plans', [
      { ...base, id: 'pln_mio', objective: 'Objetivo compartido', shared_with: ['usr_docente'], actions: [{ texto: 'Apoyo en aula', responsable_id: 'usr_docente', responsable: 'Daniela Prueba', estado: 'pendiente', bitacora: [] }], evaluation: [{ criterio: 'Avanzó', valores: {} }] },
      { ...base, id: 'pln_otro', confidentiality: 'restricted', objective: 'Objetivo oculto', actions: [], evaluation: [] },
    ]);
    backend.seed('DB_LIBRO', 'evidences', [{ id: 'ev_pie', scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', course_id: 'crs_1a', area: 'pie', confidentiality: 'area', kind: 'informe', title: 'Informe oculto', uploaded_by: 'usr_pie', drive_id: 'x', date: today }]);
    await login('docente');
    await page.goto('/#/estudiantes/stu_1');
    await page.getByRole('tab', { name: 'Apoyos' }).click();
    await expect(page.getByText('Plan reservado · Equipo PIE')).toBeVisible();
    await expect(page.getByText(/oculto/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Abrir' }).click();
    await expect(page.getByLabel('Objetivo', { exact: true })).toBeDisabled();
    await page.getByRole('tab', { name: /Acciones/ }).click();
    await page.getByLabel('Avance de la acción').fill('Se inició la lectura guiada.');
    await page.getByRole('button', { name: 'Anotar avance' }).click();
    await page.getByLabel('Estado de la acción').selectOption('en_proceso');
    await page.getByRole('tab', { name: 'Seguimiento y evaluación' }).click();
    await page.getByRole('radio', { name: '4 Bastante' }).check();
    await page.getByRole('button', { name: 'Guardar plan' }).click();
    await expect(page.getByText('Plan guardado.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'plans').find((p) => p.id === 'pln_mio')).toMatchObject({ actions: [{ estado: 'en_proceso', bitacora: [{ texto: 'Se inició la lectura guiada.' }] }], evaluation: [{ valores: { usr_docente: 4 } }], author_id: 'usr_pie' });

    await page.getByRole('tab', { name: 'Documentos' }).click();
    await expect(page.getByText(/Hay 1 documento reservado de Equipo PIE/)).toBeVisible();
    await expect(page.getByText(/oculto/)).toHaveCount(0);
  });

  test('plan del Decreto 67 con las notas del estudiante y propuesta de IA sin nombres', async ({ page, login, backend }) => {
    backend.seed('DB_LIBRO', 'grades', [{ id: 'grd_1', student_id: 'stu_2', course_id: 'crs_1a', period: 'S1', asignaturas: [{ nombre: 'Lenguaje', final: '3,6' }], promedio_general: '4,3' }]);
    let prompt = '';
    page.on('request', (r) => {
      const b = r.postData() ?? '';
      if (b.includes('ai.complete')) prompt = b;
    });
    await login('utp');
    await page.goto('/#/estudiantes/stu_2');
    await page.getByRole('tab', { name: 'Apoyos' }).click();
    await page.getByRole('button', { name: 'Nuevo plan' }).click();
    await page.getByLabel('Tipo de plan').selectOption('dec67');
    await page.getByRole('button', { name: 'Traer notas y asistencia del estudiante' }).click();
    await expect(page.getByLabel('Asignatura 1', { exact: true })).toHaveValue('Lenguaje');
    await expect(page.getByLabel('Situación académica y de asistencia')).toHaveValue(/Promedio general: 4,3/);
    await page.getByLabel('Objetivo', { exact: true }).fill('Bruno sube su promedio en Lenguaje.');
    await page.getByRole('button', { name: 'Proponer con IA' }).click();
    await expect(page.getByLabel('Estrategia 1', { exact: true })).toHaveValue(/Síntesis de prueba/);
    expect(prompt).toContain('[ESTUDIANTE] sube su promedio');
    expect(prompt).not.toContain('Bruno');
    await page.getByRole('button', { name: 'Guardar plan' }).click();
    await expect.poll(() => backend.rows('DB_LIBRO', 'plans')[0]).toMatchObject({ type: 'dec67', area: 'utp', confidentiality: 'normal' });
  });

  test('documentos: subir con tipo y vencimiento, vista previa, versión nueva y eliminar', async ({ page, login, backend }) => {
    await login('pie');
    await page.goto('/#/estudiantes/stu_1');
    await page.getByRole('tab', { name: 'Documentos' }).click();
    await page.getByRole('button', { name: 'Subir documento' }).click();
    const d = page.getByRole('dialog', { name: 'Subir documento' });
    await d.getByLabel(/Archivo/).setInputFiles(PDF('informe.pdf'));
    await d.getByLabel('Título').fill('Informe inicial');
    await d.getByLabel('Tipo de documento').selectOption('informe_psicopedagogico');
    await expect(d.getByLabel('Quién puede verlo')).toHaveValue('area');
    await d.getByLabel(/Vence el/).fill(`${backend.year}-01-05`);
    await d.getByRole('button', { name: 'Subir', exact: true }).click();
    await expect(page.getByText('Archivo subido.')).toBeVisible();
    await expect(page.getByText(/Informe psicopedagógico · Equipo PIE/)).toBeVisible();
    await expect(page.getByText(`Venció el 05-01-${backend.year}`)).toBeVisible();

    await page.getByRole('button', { name: 'Ver', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Informe inicial' }).locator('iframe')).toHaveAttribute('src', /^blob:/);
    await page.getByRole('button', { name: 'Cerrar' }).click();

    const eleccion = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Reemplazar' }).click();
    await (await eleccion).setFiles(PDF('informe-2.pdf'));
    await expect(page.getByText('Versión nueva guardada. La anterior se conserva.')).toBeVisible();
    await expect(page.getByText('1 documento', { exact: true })).toBeVisible();
    await expect(page.getByText('Versiones anteriores (1)')).toBeVisible();
    const evs = backend.rows('DB_LIBRO', 'evidences');
    expect(evs).toHaveLength(2);
    const nueva = evs.find((e) => e.reemplaza_a)!;
    expect(nueva).toMatchObject({ version: 2, area: 'pie', confidentiality: 'area', kind: 'informe_psicopedagogico', title: 'Informe inicial' });
    expect(evs.find((e) => e.id === nueva.reemplaza_a)).toMatchObject({ reemplazado_por: nueva.id });
  });

  test('UTP marca a un estudiante como PIE desde la vista por curso', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('/#/libro/pie');
    await page.getByLabel('Estudiante que ingresa al PIE').fill('bruno');
    await page.getByRole('button', { name: /Ficticio Dos Bruno/ }).click();
    await expect(page.getByRole('link', { name: 'Ficticio Dos Bruno' })).toBeVisible();
    await expect.poll(() => backend.rows('DB_CORE', 'students').find((s) => s.id === 'stu_2')?.flags).toEqual({ pie: true });
  });
});
