/** Resultados: DIA, condiciones, dominio lector y Prebásica (carga, revisión, conclusiones y fichas). */
import { buildXlsx } from '../../apps/web/src/lib/xlsx';
import { expect, test } from './fixtures';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const archivo = (name: string, sheets: Parameters<typeof buildXlsx>[0]) => ({ name, mimeType: XLSX, buffer: Buffer.from(buildXlsx(sheets)) });
const sinDesborde = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test.describe('resultados del curso', () => {
  test('DIA: planilla con revisión, reemplazo sin duplicar, conclusiones con IA e indicación de apoyo', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('/#/libro/resultados');
    await expect(page.getByRole('heading', { name: 'Resultados DIA' })).toBeVisible();
    await expect(page.getByText(/Aún no hay resultados cargados/)).toBeVisible();
    const planilla = (marca: string) =>
      archivo('DIA Lectura diagnóstico.xlsx', [
        { name: '1° Básico A', rows: [['DIA Lectura', '', '', '', ''], ['', '', 'Localizar', '', 'Reflexionar'], ['N°', 'Estudiante', 'P1', 'P2', 'P3'], [1, 'FICTICIA UNO ANA', 'L', 'L', 'L'], [2, 'FICTICIO DOS BRUNO', 'NL', 'NL', marca], [3, 'PERSONA QUE NO ESTA', 'NL', 'NL', 'L']] },
        { name: 'Notas sueltas', rows: [['Recordatorio']] },
      ]);
    const cargar = async (marca: string) => {
      await page.getByRole('button', { name: 'Cargar planilla' }).click();
      await page.getByLabel(/Archivos Excel o CSV/).setInputFiles(planilla(marca));
    };
    await cargar('NL');
    const modal = page.getByRole('dialog');
    await expect(modal.getByText('Resultado nuevo')).toBeVisible();
    await expect(modal.getByLabel('Curso', { exact: true })).toHaveValue('crs_1a');
    await expect(modal.getByLabel('Asignatura')).toHaveValue('Lectura');
    await expect(modal.getByText('3 estudiantes · 1 sin ficha')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'results')).toHaveLength(0);
    await modal.getByRole('button', { name: 'Guardar resultado' }).click();
    await expect(page.getByText('Resultado guardado.')).toBeVisible();
    let [r] = backend.rows('DB_LIBRO', 'results');
    expect(r).toMatchObject({ kind: 'dia', course_id: 'crs_1a', asignatura: 'Lectura', periodo: 'inicial', author_id: 'usr_utp', ejes: [{ nombre: 'Localizar', logro: 33.3 }, { nombre: 'Reflexionar', logro: 66.7 }] });

    await page.getByRole('link', { name: '1° Básico A' }).click();
    await expect(page.getByRole('heading', { name: 'Requieren apoyo (2)' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Requieren apoyo' })).toContainText('Bruno Ficticio Dos');
    await expect(page.getByRole('region', { name: 'Requieren apoyo' })).toContainText('Sin ficha');
    await page.getByRole('button', { name: 'Proponer con IA' }).click();
    await expect(page.getByText(/Revísela y corríjala antes de guardar/)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Reforzar' })).toHaveValue(/Síntesis de prueba/);
    await page.getByRole('textbox', { name: 'Acuerdos' }).fill('Lectura guiada tres veces por semana');
    await page.getByRole('button', { name: 'Guardar conclusiones' }).click();
    await expect(page.getByText('Conclusiones guardadas.')).toBeVisible();
    await page.getByRole('button', { name: 'Pegar enlace' }).click();
    await page.getByLabel('Enlace del informe').fill('https://example.cl/informe');
    await page.getByRole('button', { name: 'Guardar enlace' }).click();
    await expect(page.getByRole('link', { name: 'Abrir informe enlazado' })).toBeVisible();
    await page.getByLabel('Adjuntar informe').setInputFiles({ name: 'informe.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') });
    await expect(page.getByRole('button', { name: 'informe.pdf' })).toBeVisible();

    await cargar('L');
    await expect(modal.getByText(/Reemplaza lo guardado/)).toBeVisible();
    await modal.getByRole('button', { name: 'Guardar resultado' }).click();
    await expect(modal).toHaveCount(0);
    expect(backend.rows('DB_LIBRO', 'results')).toHaveLength(1);
    [r] = backend.rows('DB_LIBRO', 'results');
    expect(r).toMatchObject({ ejes: [{ logro: 33.3 }, { nombre: 'Reflexionar', logro: 100 }], conclusiones_detalle: { acuerdos: 'Lectura guiada tres veces por semana' }, conclusiones_por: 'usr_utp', external_url: 'https://example.cl/informe' });
    expect((r!.evidence_ids as string[]).length).toBe(1);
    expect(await sinDesborde(page)).toBe(true);

    await page.goto('/#/estudiantes/stu_2');
    await page.getByRole('tab', { name: 'Resultados' }).click();
    await expect(page.getByRole('region', { name: 'DIA' })).toContainText('1 de 3');
  });

  test('condiciones a mano, solo del curso; el docente no reemplaza lo ajeno pero escribe conclusiones', async ({ page, login, backend }) => {
    backend.seed('DB_LIBRO', 'results', [{ id: 'res_dia', kind: 'dia', course_id: 'crs_1a', asignatura: 'Matemática', periodo: 'inicial', author_id: 'usr_utp', ejes: [{ nombre: 'Números', logro: 40 }], filas: [] }]);
    await login('docente');
    await page.goto('/#/libro/resultados/condiciones/crs_1a');
    await page.getByRole('button', { name: 'Ingresar a mano' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Nombre 1').fill('Bienestar');
    await modal.getByLabel('Porcentaje 1').fill('62.5');
    await modal.getByRole('button', { name: 'Agregar pregunta' }).click();
    await modal.getByLabel('Pregunta 1', { exact: true }).fill('Puedo pedir ayuda a un adulto');
    await modal.getByLabel('Favorable 1').fill('30');
    await modal.getByRole('button', { name: 'Guardar resultado' }).click();
    await expect(page.getByText('Resultado guardado.')).toBeVisible();
    const cond = backend.rows('DB_LIBRO', 'results').find((r) => r.kind === 'condiciones')!;
    expect(cond).toMatchObject({ ejes: [{ nombre: 'Bienestar', logro: 62.5 }], preguntas: [{ n: 1, favorable: 30 }], author_id: 'usr_docente' });
    expect(cond).not.toHaveProperty('filas');
    await expect(page.getByText('62,5 %').first()).toBeVisible();

    await page.goto('/#/libro/resultados/dia/crs_1a');
    await expect(page.getByText('Números')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Corregir datos' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Eliminar' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Escribir conclusiones' }).click();
    await page.getByRole('textbox', { name: 'Reforzar' }).fill('Practicar números hasta 100');
    await page.getByRole('button', { name: 'Guardar conclusiones' }).click();
    await expect(page.getByText('Practicar números hasta 100')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'results').find((r) => r.id === 'res_dia')).toMatchObject({ author_id: 'usr_utp', conclusiones_por: 'usr_docente' });
  });

  test('dominio lector desde texto pegado, atención indicada por el equipo y corrección', async ({ page, login, backend }) => {
    await login('docente');
    await page.goto('/#/libro/resultados/lector/crs_1a');
    await page.getByRole('button', { name: 'Cargar planilla' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Pegar texto').fill('NOMBRE\tVELOCIDAD\tCALIDAD\tDIFICULTAD\tPPM\nFicticia Uno Ana\tBaja\tLectura silábica\t\t21\nFicticio Dos Bruno\tAlta\tLectura fluida\t\t90');
    await modal.getByRole('button', { name: 'Leer texto' }).click();
    await modal.getByRole('button', { name: 'Guardar resultado' }).click();
    await expect(page.getByRole('heading', { name: 'Requieren atención (1)' })).toBeVisible();
    await page.getByLabel('Estudiante que requiere atención').selectOption('stu_2');
    await page.getByLabel('Motivo').fill('Lee rápido y no comprende');
    await page.getByRole('button', { name: 'Agregar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Requieren atención (2)' })).toBeVisible();
    await page.getByRole('button', { name: 'Corregir datos' }).click();
    await modal.getByLabel('Palabras por minuto de Ficticia Uno Ana').fill('35');
    await modal.getByRole('button', { name: 'Guardar resultado' }).click();
    await expect(page.getByText('Resultado corregido.')).toBeVisible();
    const [r] = backend.rows('DB_LIBRO', 'results');
    expect(r).toMatchObject({ kind: 'lector', atencion: [{ student_id: 'stu_2', motivo: 'Lee rápido y no comprende', por: 'usr_docente' }] });
    expect(r!.filas).toEqual(expect.arrayContaining([expect.objectContaining({ student_id: 'stu_1', valores: expect.objectContaining({ ppm: 35, calidad: 'Lectura silábica' }) })]));
    expect(await sinDesborde(page)).toBe(true);
    await page.goto('/#/cursos/crs_1a');
    await page.getByRole('tab', { name: 'Resultados' }).click();
    await page.getByRole('tab', { name: 'Dominio lector' }).click();
    await expect(page.getByRole('heading', { name: 'Requieren atención (2)' })).toBeVisible();
  });

  test('Prebásica: dos semestres, catálogo guardado una vez, edición por niño e informe para imprimir', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'courses', [{ id: 'crs_k', name: 'Kínder', orden: 0, status: 'activo', anio: backend.year }]);
    backend.seed('DB_CORE', 'students', [
      { id: 'stu_k1', course_id: 'crs_k', status: 'activo', nombres: 'Elisa', apellido_paterno: 'Inventada', apellido_materno: 'Seis' },
      { id: 'stu_k2', course_id: 'crs_k', status: 'activo', nombres: 'Fabio', apellido_paterno: 'Inventado', apellido_materno: 'Siete' },
    ]);
    await page.addInitScript(() => (window.print = () => (window as unknown as { impresiones: string[] }).impresiones?.push(document.querySelector('.res-print')?.textContent ?? '')));
    const pauta = (sem: string, v: string) => ({ name: sem, rows: [['NIVEL: Kínder'], [`PERIODO: ${sem} SEMESTRE`], ['ÁMBITO: Comunicación integral'], ['NÚCLEO', 'OA', 'INDICADOR', 'Elisa Inventada', 'Fabio Inventado'], ['Lenguaje verbal', 'OA 1', 'Expresa ideas', v, 'L'], ['', 'OA 2', 'Comprende relatos', 'ML', 'NE']] });
    await login('utp');
    await page.goto('/#/libro/resultados/prebasica');
    await page.getByRole('button', { name: 'Cargar planilla' }).click();
    const modal = page.getByRole('dialog');
    await page.getByLabel(/Archivos Excel o CSV/).setInputFiles(archivo('Pauta.xlsx', [pauta('PRIMER', 'PL'), pauta('SEGUNDO', 'L')]));
    await modal.getByRole('button', { name: 'Guardar 2 resultados' }).click();
    await expect(page.getByText('2 resultados guardados.')).toBeVisible();
    const [config] = backend.rows('DB_CORE', 'libro_config');
    expect(Object.values(config!.catalogos as object)).toEqual([[{ ambito: 'Comunicación integral', nucleo: 'Lenguaje verbal', oa: 'OA 1', indicador: 'Expresa ideas' }, expect.objectContaining({ oa: 'OA 2' })]]);

    await page.getByRole('link', { name: 'Kínder' }).click();
    await expect(page.getByRole('row', { name: /Elisa/ })).toContainText('1 avanzan');
    await page.getByRole('row', { name: /Elisa/ }).getByRole('button', { name: 'Ver objetivos' }).click();
    await modal.getByRole('button', { name: 'Editar 2° semestre' }).click();
    await modal.getByRole('group', { name: 'Nivel de OA 2' }).getByRole('button', { name: 'L', exact: true }).click();
    await modal.getByLabel(/Comentario para la familia/).fill('Participa con entusiasmo');
    await modal.getByRole('button', { name: 'Guardar evaluación' }).click();
    await expect(page.getByText('Evaluación guardada.')).toBeVisible();
    const s2 = backend.rows('DB_LIBRO', 'results').find((r) => r.periodo === 's2')!;
    expect(s2.filas).toEqual(expect.arrayContaining([expect.objectContaining({ student_id: 'stu_k1', valores: ['L', 'L'], comentario: 'Participa con entusiasmo' })]));
    await page.evaluate(() => ((window as unknown as { impresiones: string[] }).impresiones = []));
    await modal.getByRole('button', { name: 'Imprimir informe' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { impresiones: string[] }).impresiones.join())).toContain('Elisa Inventada Seis');
    expect(await sinDesborde(page)).toBe(true);

    await page.goto('/#/estudiantes/stu_k1');
    await page.getByRole('tab', { name: 'Resultados' }).click();
    await expect(page.getByRole('region', { name: 'Prebásica' })).toContainText('Comprende relatos');
  });

  test('lo migrado del sistema anterior se lee, se reemplaza sin duplicar y conserva sus datos', async ({ page, login, backend }) => {
    const base = { course_id: 'crs_1a', periodo: 'intermedia', author_id: 'usr_admin', anio: String(backend.year) };
    backend.seed('DB_LIBRO', 'results', [
      { ...base, id: 'res_m1', kind: 'dia', asignatura: 'Lectura', n_estudiantes: 3, sin_vincular: 1, ejes: [{ nombre: 'Localizar', logro: 41, indicadores: [{ nombre: 'Ubica información', logro: 41 }] }], preguntas: [{ n: 1, eje: 'Localizar', logro: 80 }, { n: 2, eje: 'Localizar', logro: 22 }], columnas: ['Ubica información'], filas: [{ student_id: 'stu_1', valores: { 'Ubica información': 'L' } }, { student_id: 'stu_2', valores: { 'Ubica información': 'NL' } }], conclusiones: 'Reforzar: vocabulario', conclusiones_detalle: { reforzar: 'vocabulario' }, conclusiones_fecha: `${backend.year}-08-01` },
      { ...base, id: 'res_m2', kind: 'lector', periodo: 'final', filas: [{ student_id: 'stu_1', nivel: 'Lectura silábica', valores: { calidad: 'Lectura silábica', ppm: 20, pie: true } }, { student_id: 'stu_2' }] },
    ]);
    await login('utp');
    await page.goto('/#/libro/resultados/dia/crs_1a');
    await expect(page.getByText('vocabulario')).toBeVisible();
    await expect(page.getByText(/1 estudiante del archivo original no tiene ficha/)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Requieren apoyo' })).toContainText('Bruno Ficticio Dos');
    await expect(page.getByRole('region', { name: 'Preguntas con menor logro' }).getByRole('listitem').first()).toContainText('Pregunta 2');

    await page.goto('/#/libro/resultados/lector/crs_1a');
    await page.getByRole('button', { name: 'Cargar planilla' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Pegar texto').fill('EVALUACIÓN FINAL\nNOMBRE\tVELOCIDAD\tCALIDAD\tDIFICULTAD\tPPM\nFicticia Uno Ana\tMedia\tLectura fluida\t\t70');
    await modal.getByRole('button', { name: 'Leer texto' }).click();
    await expect(modal.getByText(/Reemplaza lo guardado/)).toBeVisible();
    await modal.getByRole('button', { name: 'Guardar resultado' }).click();
    await expect(modal).toHaveCount(0);
    const lector = backend.rows('DB_LIBRO', 'results').filter((r) => r.kind === 'lector');
    expect(lector).toHaveLength(1);
    expect(lector[0]).toMatchObject({ id: 'res_m2', anio: String(backend.year) });
  });
});
