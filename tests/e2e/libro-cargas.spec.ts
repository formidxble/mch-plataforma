/** Cargas masivas: catálogo, nómina SIGE, matrícula, notas, funcionarios, fichas sin curso y exportación. */
import { readFile } from 'node:fs/promises';
import { digitoVerificador, runFormato } from '../../apps/web/src/lib/libroPlanillas';
import { leerXlsx } from '../../apps/web/src/lib/xlsxLeer';
import { expect, test } from './fixtures';

/** RUN ficticio con dígito válido. */
const cuerpo = (n: number) => String(5_000_000 + n);
const run = (n: number) => `${cuerpo(n)}${digitoVerificador(cuerpo(n))}`;
const csv = (rows: string[][]) => ({ name: 'archivo.csv', mimeType: 'text/csv', buffer: Buffer.from(`\uFEFF${rows.map((r) => r.join(';')).join('\r\n')}`) });
const sinDesborde = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const ficha = (n: number, course_id: string, nombres: string, extra: Record<string, unknown> = {}) => ({ id: `stu_c${n}`, course_id, status: 'activo', nombres, apellido_paterno: 'Inventada', apellido_materno: 'Prueba', rut: runFormato(run(n)), rut_norm: run(n), ...extra });

test.describe('cargas masivas', () => {
  test('el catálogo orienta según el archivo y respeta el perfil', async ({ page, login }) => {
    await login('utp');
    await page.goto('/#/libro/cargas');
    await page.getByLabel('Tengo este archivo').selectOption({ label: 'Excel de inasistencias por mes' });
    const tarjeta = page.getByRole('article', { name: 'Inasistencias del mes' });
    await expect(tarjeta).toHaveClass(/elegida/);
    await expect(tarjeta.getByRole('link')).toHaveAttribute('href', '#/libro/asistencia');
    await expect(page.getByRole('article', { name: 'Notas por asignatura' })).toContainText('Su perfil no hace esta carga');
    await page.goto('/#/libro/cargas/notas');
    await expect(page.getByText(/Esta carga la hace/)).toBeVisible();
    expect(await sinDesborde(page)).toBe(true);
  });

  test('nómina SIGE: revisa, no retira sola, conserva el paso de curso y se deshace', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'students', [ficha(1, 'crs_1a', 'Elena', { promoted_year: backend.year, paso_curso: { anio: backend.year, desde: 'crs_x' } }), ficha(2, 'crs_1a', 'Fidel'), ficha(3, 'crs_1a', 'Gala')]);
    const CAB = ['Año', 'Desc Grado', 'Letra Curso', 'Run', 'Dígito Ver.', 'Nombres', 'Apellido Paterno', 'Apellido Materno', 'Comuna Residencia', 'Fecha Retiro'];
    const fila = (n: number, grado: string, nombre: string, retiro = '', anio = backend.year) => [String(anio), grado, 'A', cuerpo(n), digitoVerificador(cuerpo(n)), nombre, 'INVENTADA', 'PRUEBA', 'PENCO', retiro];
    await login('admin');
    await page.goto('/#/libro/cargas/nomina');
    const archivo = page.getByLabel(/Archivos Excel o CSV/);
    await archivo.setInputFiles(csv([CAB, fila(1, '2° básico', 'ELENA', '', backend.year - 1)]));
    await expect(page.getByText(/No se puede aplicar una nómina de otro año/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Aplicar/ })).toBeDisabled();
    await page.getByRole('button', { name: 'Elegir otro archivo' }).click();

    await archivo.setInputFiles(csv([CAB, fila(1, '2° básico', 'ELENA'), fila(2, '1° básico', 'FIDEL', `01/06/${backend.year}`), fila(4, '1° básico', 'HUGO')]));
    await expect(page.getByRole('region', { name: 'Estudiantes nuevos' })).toContainText('Hugo');
    await expect(page.getByRole('region', { name: 'Cambios de curso' })).toContainText('1° Básico A → 2° Básico A');
    const retiros = page.getByRole('region', { name: 'Retiros por confirmar' });
    await expect(retiros.getByRole('checkbox')).not.toBeChecked();
    await expect(page.getByRole('region', { name: 'No figuran en el archivo' })).toContainText('Gala');
    expect(await sinDesborde(page)).toBe(true);
    await retiros.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Aplicar 3 cambios' }).click();
    await expect(page.getByText('Listo: 1 ficha nueva, 1 cambio de curso, 1 retiro.')).toBeVisible();
    const de = (id: string) => backend.rows('DB_CORE', 'students').find((s) => s.id === id);
    expect(de('stu_c1')).toMatchObject({ course_id: 'crs_2a', promoted_year: backend.year, paso_curso: { desde: 'crs_x' }, comuna: 'Penco' });
    expect(de('stu_c2')).toMatchObject({ status: 'retirado', matricula: { fecha_retiro: `${backend.year}-06-01` } });
    expect(de('stu_c3')).toMatchObject({ status: 'activo' });
    expect(backend.rows('DB_CORE', 'students').some((s) => s.rut_norm === run(4) && s.course_id === 'crs_1a')).toBe(true);

    await page.getByRole('button', { name: 'Deshacer esta carga' }).click();
    await expect(page.getByText('Se deshizo la carga.')).toBeVisible();
    expect(de('stu_c1')).toMatchObject({ course_id: 'crs_1a' });
    expect(de('stu_c2')).toMatchObject({ status: 'activo' });
    expect(backend.rows('DB_CORE', 'students').some((s) => s.rut_norm === run(4))).toBe(false);
  });

  test('matrícula campo por campo y fichas sin curso', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'students', [ficha(1, 'crs_1a', 'Elena', { direccion: 'Calle Vieja 1', contacto: { titular: { nombre: 'Persona Uno', telefono: '911112222' } } }), ficha(2, '', 'Fidel'), ficha(3, 'crs_que_no_existe', 'Gala')]);
    await login('utp');
    await page.goto('/#/libro/cargas/matricula');
    await page.getByLabel(/Archivos Excel o CSV/).setInputFiles(csv([['RUN', 'Nombre estudiante', 'Dirección', 'Nombre apoderado', 'Correo apoderado'], [runFormato(run(1)), 'Inventada Prueba Elena', 'CALLE NUEVA 2', '', 'elena.apoderada@example.cl']]));
    const cambios = page.getByRole('region', { name: 'Cambios por estudiante' });
    await expect(cambios).toContainText('Dirección: Calle Vieja 1 → Calle Nueva 2');
    await page.getByRole('checkbox', { name: 'Dirección (1)' }).uncheck();
    await page.getByRole('button', { name: 'Actualizar 1 ficha' }).click();
    await expect(page.getByText('1 ficha actualizada.')).toBeVisible();
    expect(backend.rows('DB_CORE', 'students').find((s) => s.id === 'stu_c1')).toMatchObject({ direccion: 'Calle Vieja 1', contacto: { titular: { nombre: 'Persona Uno', telefono: '911112222', email: 'elena.apoderada@example.cl' } } });

    await page.goto('/#/libro/cargas/sin-curso');
    await page.getByLabel('Destino de Inventada Prueba Fidel').selectOption({ label: '2° Básico A' });
    await page.getByLabel('Destino de Inventada Prueba Gala').selectOption({ label: 'Se retiró del colegio' });
    await expect(page.getByRole('button', { name: 'Guardar 2' })).toBeDisabled();
    await page.getByLabel('Motivo del retiro').fill('Cambio de ciudad');
    await page.getByRole('button', { name: 'Guardar 2' }).click();
    await expect(page.getByText('Todas las fichas activas tienen curso.')).toBeVisible();
    const de = (id: string) => backend.rows('DB_CORE', 'students').find((s) => s.id === id);
    expect(de('stu_c2')).toMatchObject({ course_id: 'crs_2a' });
    expect(de('stu_c3')).toMatchObject({ status: 'retirado', matricula: { motivo_retiro: 'Cambio de ciudad' } });
  });

  test('notas: une con lo guardado y no duplica', async ({ page, login, backend }) => {
    backend.seed('DB_LIBRO', 'grades', [{ id: 'grd_previo', student_id: 'stu_1', course_id: 'crs_1a', period: 'S1', promedio_general: '6,0', asignaturas: [{ nombre: 'Música', notas: [], final: '6.0' }] }]);
    await login('admin');
    await page.goto('/#/libro/cargas/notas');
    const rows = csv([['Curso: 1° Básico A'], ['Estudiante', 'Lenguaje', 'Matemática'], ['Ficticia Uno Ana', '6,1', '9'], ['Ficticio Dos Bruno', '55', '4,0']]);
    for (let i = 0; i < 2; i++) {
      await page.getByLabel(/Archivos Excel o CSV/).setInputFiles(rows);
      await expect(page.getByText(/1 celda no es una nota/)).toBeVisible();
      await page.getByRole('button', { name: 'Guardar notas de 2' }).click();
      await expect(page.getByLabel(/Archivos Excel o CSV/)).toBeVisible();
    }
    const g = backend.rows('DB_LIBRO', 'grades');
    expect(g).toHaveLength(2);
    expect(g.find((x) => x.id === 'grd_previo')).toMatchObject({ promedio_general: '6,0', asignaturas: [{ nombre: 'Música' }, { nombre: 'Lenguaje', final: '6.1' }] });
    expect(g.find((x) => x.student_id === 'stu_2')).toMatchObject({ period: 'S1', asignaturas: [{ final: '5.5' }, { final: '4.0' }] });
    expect(await sinDesborde(page)).toBe(true);
  });

  test('funcionarios y exportación', async ({ page, login, backend }) => {
    await login('admin');
    await page.goto('/#/libro/cargas/funcionarios');
    const [doc] = backend.rows('DB_CORE', 'users').filter((u) => u.id === 'usr_docente');
    await page.getByLabel(/Archivos Excel o CSV/).setInputFiles(csv([['Nombres', 'Apellidos', 'Correo', 'Cargo'], [String(doc!.nombres), String(doc!.apellidos), String(doc!.email), 'Profesora jefa'], ['Irene', 'Inventada', 'irene.inventada@example.cl', 'Técnico']]));
    await expect(page.getByRole('region', { name: 'Con cambios' })).toContainText('Profesora jefa');
    await expect(page.getByRole('button', { name: 'Aplicar a 1 persona' })).toBeVisible();
    await page.getByLabel('Perfil de irene.inventada@example.cl').selectOption('paradocente');
    await page.getByRole('button', { name: 'Aplicar a 2 personas' }).click();
    await expect(page.getByText('2 funcionarios actualizados.')).toBeVisible();
    const users = backend.rows('DB_CORE', 'users');
    expect(users.find((u) => u.id === 'usr_docente')).toMatchObject({ role: 'docente', cargo: 'Profesora jefa', assigned_courses: ['crs_1a'] });
    expect(users.find((u) => u.email === 'irene.inventada@example.cl')).toMatchObject({ role: 'paradocente', status: 'active' });

    await page.goto('/#/libro/cargas/exportar');
    await expect(page.getByText(/formato oficial de carga del SIGE está por confirmar/)).toBeVisible();
    const baja = async (zona: string, boton: string) => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('region', { name: zona }).getByRole('button', { name: boton }).click()]);
      return readFile(await d.path());
    };
    expect((await baja('Nómina', 'Descargar CSV')).toString('utf8')).toContain('1° Básico A;;;');
    const hojas = await leerXlsx(new Uint8Array(await baja('Asistencia', 'Descargar Excel')));
    expect(hojas.map((h) => h.name)).toEqual(['Asistencia', 'Inasistencias']);
  });
});
