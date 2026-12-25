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

  test('actividades no lectivas: se agregan y aparecen en el horario del docente', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('./#/mantenimiento/no-lectivas');
    await expect(page.getByText('Todavía no hay actividades. Agregue, por ejemplo, el consejo de profesores.')).toBeVisible();
    await page.getByRole('button', { name: 'Nueva actividad' }).click();
    const dlg = page.getByRole('dialog', { name: 'Nueva actividad' });
    await dlg.getByLabel('Nombre').fill('Consejo de profesores');
    await dlg.getByLabel('Miércoles').check();
    await dlg.getByLabel('Desde').fill('15:15');
    await dlg.getByLabel('Hasta').fill('16:45');
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Actividad agregada.')).toBeVisible();
    await expect(page.getByRole('row', { name: /Consejo de profesores.*Miércoles.*15:15–16:45.*Todos los docentes/ })).toBeVisible();
    await expect.poll(() => (config(backend) as unknown as { actividades: Record<string, unknown>[] }).actividades).toEqual([expect.objectContaining({ titulo: 'Consejo de profesores', dias: [2], ini: '15:15', fin: '16:45', destino: 'todos' })]);

    await goTo(page, 'Horario del docente');
    await expect(page.getByRole('heading', { name: 'HORARIO DOCENTE 2027' })).toBeVisible();
    const hoja = page.getByRole('article', { name: /Horario de Ana María Prueba Ejemplo/ });
    await expect(hoja.getByText('Consejo de profesores')).toBeVisible();
    await expect(hoja.getByRole('row', { name: /Entrada.*15:15/ })).toBeVisible();
  });

  test('horario del docente: clases ubicadas, colación, autocompletar y Excel', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'staffing_sessions', [{ id: 'sts_len1', anio: 2027, unidad: 'A:sta_len_a', dia: 0, p: 0, len: 2, fijo: false }]);
    await login('utp');
    await page.goto('./#/mantenimiento/horario-docente');
    await expect(page.getByLabel('Docente')).toHaveValue('stt_ana');
    const hoja = page.getByRole('article', { name: /Horario de Ana María Prueba Ejemplo/ });
    await expect(hoja.getByRole('row', { name: /08:00–09:30.*1° Medio A.*Lenguaje/ })).toBeVisible();
    // 30 h SR, 7 h de aula: 30 × 60 − 315 − 33 = 1452 min → 9:41 de preparación (40 %).
    await expect(hoja.getByRole('row', { name: /Preparación de la enseñanza \(40 %\) 9:41/ })).toBeVisible();
    await expect(hoja.getByText('Horas de clase en el horario: 2 de 7 pedagógicas asignadas.', { exact: false })).toBeVisible();

    await page.getByRole('button', { name: 'Bloque no lectivo / colación' }).click();
    const dlg = page.getByRole('dialog', { name: 'Bloque no lectivo / colación' });
    await dlg.getByLabel('Tipo').selectOption('COLACION');
    await expect(dlg.getByLabel('Desde')).toHaveValue('13:30');
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Bloque agregado.')).toBeVisible();
    await expect.poll(() => backend.rows('DB_CORE', 'staffing_teachers').find((t) => t.id === 'stt_ana')?.bloques).toEqual([expect.objectContaining({ dia: 0, ini: '13:30', fin: '14:00', tipo: 'COLACION' })]);
    await expect(hoja.getByRole('row', { name: /Colación.*0:30/ })).toBeVisible();

    await page.getByRole('button', { name: 'Autocompletar no lectivas' }).click();
    await expect(page.getByText(/bloques no lectivos agregados/)).toBeVisible();
    await expect.poll(() => ((backend.rows('DB_CORE', 'staffing_teachers').find((t) => t.id === 'stt_ana')?.bloques as unknown[]) ?? []).length).toBeGreaterThan(1);

    await page.getByRole('button', { name: 'Siguiente' }).click();
    await expect(page.getByLabel('Docente')).toHaveValue('stt_bruno');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar Excel (1 hoja/docente)' }).click();
    expect((await download).suggestedFilename()).toBe('Horarios docentes 2027.xlsx');
  });

  test('entrega de carga: documento por docente, planilla consolidada y Excel', async ({ page, login }) => {
    await login('utp');
    await page.goto('./#/mantenimiento/entrega');
    await expect(page.getByRole('heading', { name: 'Entrega de carga horaria 2027' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Documento por docente' })).toHaveAttribute('aria-selected', 'true');
    const doc = page.getByRole('article', { name: /Entrega de carga de Ana María Prueba Ejemplo/ });
    await expect(doc.getByRole('heading', { name: 'Propuesta 2027' })).toBeVisible();
    await expect(doc.getByRole('row', { name: /1° Medio A Lenguaje y Comunicación 6/ })).toBeVisible();
    await expect(doc.getByRole('row', { name: 'Total 7' })).toBeVisible();
    await expect(doc.getByText(/Fecha de entrega: \d{2}\/\d{2}\/\d{4} · Esta es información propuesta/)).toBeVisible();

    await page.getByRole('tab', { name: 'Planilla consolidada' }).click();
    const fila = page.getByRole('row', { name: /Bruno Ejemplo Soto/ });
    await expect(fila.getByRole('cell', { name: '-3', exact: true })).toBeVisible();
    await expect(fila.getByText('1° Medio A, 1° Medio B · Matemática (20 h)')).toBeVisible();
    await fila.getByRole('button', { name: 'Bruno Ejemplo Soto' }).click();
    await expect(page.getByRole('tab', { name: 'Documento por docente' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Docente')).toHaveValue('stt_bruno');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Excel consolidado' }).click();
    expect((await download).suggestedFilename()).toBe('Entrega de carga 2027 consolidada.xlsx');
  });

  test('importar planillas: DOTACIÓN exportada y vuelta a cargar con la carga masiva', async ({ page, login, backend }) => {
    await login('admin');
    await page.goto('./#/admin/importar');
    await expect(page.getByRole('heading', { name: 'DOTACIÓN 2027' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Trabajar con otro programa de horarios' })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar DOTACIÓN 2027' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('DOTACION 2027.json');
    const json = JSON.parse(await (await import('node:fs/promises')).readFile((await file.path())!, 'utf8')) as Record<string, Record<string, unknown>[]>;
    expect(json.staffing_teachers!.map((t) => t.id).sort()).toEqual(['stt_ana', 'stt_bruno']);
    json.staffing_teachers!.push({ id: 'stt_nuevo', anio: 2027, nombre: 'Nora Nueva Prueba', horas: { sr_tit: 10 } });

    await page.getByLabel('Elegir DOTACIÓN (JSON o CSV)').setInputFiles({ name: 'DOTACION 2027.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(json)) });
    const dlg = page.getByRole('dialog', { name: 'Importar DOTACIÓN 2027' });
    await expect(dlg.getByRole('listitem').filter({ hasText: 'DOTACIÓN · docentes' })).toHaveText('DOTACIÓN · docentes: 3 registros leídos');
    await dlg.getByRole('button', { name: /Importar \d+ registros/ }).click();
    await expect(dlg.getByText('DOTACIÓN · docentes: 1 aplicados, 2 sin cambios.')).toBeVisible();
    expect(backend.rows('DB_CORE', 'staffing_teachers').map((t) => t.id)).toContain('stt_nuevo');
    await dlg.getByRole('button', { name: 'Cerrar', exact: true }).last().click();

    // Un Excel no se lee (ni colores ni negritas): se pide CSV o el JSON exportado.
    await page.getByLabel('Elegir archivo de horarios').setInputFiles({ name: 'Horarios.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK') });
    await expect(page.getByText('La plataforma no lee archivos de Excel', { exact: false })).toBeVisible();
  });

  test('año, respaldo y plataforma: tabla 65/35, datos del establecimiento y respaldo', async ({ page, login, backend }) => {
    await login('admin');
    await page.goto('./#/admin/sistema');
    await expect(page.getByRole('heading', { name: 'Año, respaldo y plataforma' })).toBeVisible();
    await expect(page.getByText('Conectado como admin@example.cl', { exact: false })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Año', exact: true })).toHaveValue('2027');

    const tabla = page.getByLabel('Horas de contrato = máximo de horas pedagógicas de aula (una por línea)');
    await expect(tabla).toHaveValue(/^44 = 38\n43 = 37/);
    await tabla.fill('44 = 37\n30 = 26');
    await page.getByRole('button', { name: 'Guardar tabla' }).click();
    await expect.poll(() => config(backend) as unknown as { tabla6535: Record<string, number> }).toMatchObject({ tabla6535: { 44: 37, 30: 26 } });

    await page.getByLabel('Firma 2 (entrega de carga)').fill('Dirección');
    await page.getByLabel('Firma 2 (entrega de carga)').blur();
    await expect.poll(() => (config(backend) as unknown as { establecimiento?: Record<string, unknown> }).establecimiento?.firma2).toBe('Dirección');
    await page.getByLabel('Base sin JEC').fill('8');
    await page.getByLabel('Base sin JEC').blur();
    await expect.poll(() => (config(backend) as unknown as { pie_reglas: Record<string, number> }).pie_reglas.base_sin_jec).toBe(8);

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descargar respaldo' }).click();
    expect((await download).suggestedFilename()).toMatch(/^Respaldo Mantenimiento 2027 \d{4}-\d{2}-\d{2}\.json$/);
  });

  /** Hace fallar (una vez armado) el envío a API_CORE cuyo cuerpo cumpla `match`, sin que llegue al backend. */
  const cortar = async (page: import('@playwright/test').Page, match: (body: string) => boolean) => {
    const corte = { activo: true };
    await page.route(/^https:\/\/e2e\.invalid\/core$/, (route) => {
      const body = route.request().postData() ?? '';
      return corte.activo && match(body) ? route.abort() : route.fallback();
    });
    return corte;
  };
  const TABLAS = ['staffing_config', 'staffing_teachers', 'staffing_assignments', 'staffing_sessions'];
  const contenido = (backend: import('./backend').Backend) =>
    Object.fromEntries(TABLAS.map((t) => [t, backend.rows('DB_CORE', t).map(({ rev: _r, updated_at: _u, updated_by: _b, ...x }) => x)]));

  test('año: respaldar, borrar (con un corte a la mitad), volver a configurar y restaurar', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'staffing_sessions', [{ id: 'sts_len1', anio: 2027, unidad: 'A:sta_len_a', dia: 0, p: 0, len: 2, fijo: false }]);
    const antes = contenido(backend);
    await login('admin');
    await page.goto('./#/admin/sistema');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descargar respaldo' }).click();
    const respaldo = await (await import('node:fs/promises')).readFile((await (await download).path())!);

    // Se corta al borrar docentes: lo dice, no cierra y «Reintentar» borra lo que queda.
    const corte = await cortar(page, (b) => b.includes('"delete"') && b.includes('staffing_teachers'));
    await page.getByRole('button', { name: 'Borrar todo' }).click();
    const dlg = page.getByRole('dialog', { name: 'Borrar el año 2027' });
    await dlg.getByLabel('Confirmación').fill('BORRAR 2027');
    await dlg.getByRole('button', { name: 'Borrar todo' }).click();
    await expect(dlg.getByRole('alert')).toContainText('El borrado de 2027 quedó incompleto: se confirmaron 4 de 7 registros.');
    expect(backend.rows('DB_CORE', 'staffing_teachers')).toHaveLength(2);
    corte.activo = false;
    await dlg.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Año 2027 borrado.')).toBeVisible();
    await expect(dlg).toBeHidden();
    for (const t of TABLAS.slice(1)) expect(backend.rows('DB_CORE', t)).toEqual([]);
    expect(config(backend)).toMatchObject({ cursos: [] });

    // El año se puede volver a configurar desde cero.
    await page.getByLabel('Firma 2 (entrega de carga)').fill('Dirección');
    await page.getByLabel('Firma 2 (entrega de carga)').blur();
    await expect.poll(() => (config(backend) as unknown as { establecimiento?: Record<string, unknown> }).establecimiento?.firma2).toBe('Dirección');

    await page.getByLabel('Restaurar respaldo').setInputFiles({ name: 'respaldo.json', mimeType: 'application/json', buffer: respaldo });
    const imp = page.getByRole('dialog', { name: 'Restaurar respaldo de Mantenimiento' });
    await imp.getByRole('button', { name: 'Importar 7 registros' }).click();
    await expect(imp.getByText('DOTACIÓN · docentes: 2 aplicados, 0 sin cambios.')).toBeVisible();
    await expect(imp.getByText('Horarios por curso (año planificado): 1 aplicados, 0 sin cambios.')).toBeVisible();
    expect(contenido(backend)).toEqual(antes);
  });

  test('año: copiar exige un destino sin datos y, si se corta, reintenta sin duplicar', async ({ page, login, backend }) => {
    // Un año borrado (configuración reiniciada) sí sirve de destino.
    backend.seed('DB_CORE', 'staffing_config', [{ id: 'stc_2028', anio: 2028, cursos: [] }]);
    backend.seed('DB_CORE', 'staffing_teachers', [{ id: 'stt_2029', anio: 2029, nombre: 'Nora Nueva Prueba', horas: { sr_tit: 10 } }]);
    await login('admin');
    await page.goto('./#/admin/sistema');
    await page.getByRole('combobox', { name: 'Año', exact: true }).selectOption('2027');
    await page.getByRole('button', { name: 'Cambiar de año' }).click();
    await page.getByRole('button', { name: 'Copiar 2027 como punto de partida de otro año…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Copiar 2027 como punto de partida' });
    await dlg.getByLabel('Año nuevo').fill('2029');
    await expect(dlg.getByText('El año 2029 ya tiene datos.', { exact: false })).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Copiar' })).toBeDisabled();
    await dlg.getByLabel('Año nuevo').fill('2028');

    const corte = await cortar(page, (b) => b.includes('"mutate"') && b.includes('staffing_assignments'));
    await dlg.getByRole('button', { name: 'Copiar' }).click();
    await expect(dlg.getByRole('alert')).toContainText('La copia a 2028 quedó incompleta: se confirmaron 3 de 6 registros.');
    corte.activo = false;
    await dlg.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Año 2028 creado a partir de 2027.')).toBeVisible();
    const del = (t: string, y: number) => backend.rows('DB_CORE', t).filter((r) => r.anio === y);
    expect([del('staffing_teachers', 2028).length, del('staffing_assignments', 2028).length]).toEqual([2, 3]);
    expect([del('staffing_teachers', 2027).length, del('staffing_assignments', 2027).length]).toEqual([2, 3]);
    const ids = new Set(del('staffing_teachers', 2028).map((t) => t.id));
    expect(del('staffing_assignments', 2028).every((a) => ids.has(a.docente_id as string))).toBe(true);
    await expect(page.getByRole('combobox', { name: 'Año', exact: true })).toHaveValue('2028');
  });

  const sesiones = (backend: import('./backend').Backend) => backend.rows('DB_CORE', 'staffing_sessions').map((x) => ({ unidad: x.unidad, dia: x.dia, p: x.p, len: x.len, fijo: x.fijo === true }));

  test('horarios por curso: ubicar, ver por qué no cabe, fijar, mover y quitar', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'staffing_sessions', [{ id: 'sts_mat', anio: 2027, unidad: 'A:sta_mat', dia: 1, p: 0, len: 2, fijo: false }]);
    await login('utp');
    await page.goto('./#/mantenimiento/horarios');
    await expect(page.getByLabel('Curso', { exact: true })).toHaveValue('1MA');
    await expect(page.getByText('2 de 27 h ubicadas')).toBeVisible();
    const lado = page.getByRole('complementary', { name: 'Por ubicar' });
    const len = lado.getByRole('button', { name: /^Lenguaje.*faltan 6 h/ });
    await len.click();
    await expect(lado.getByRole('button', { name: '2 h', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Martes, bloque 1: 1° Medio A ya tiene Matemática a esa hora.' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Lunes, bloque 2: El bloque cruzaría un recreo.' })).toBeDisabled();
    await page.getByRole('button', { name: 'Lunes, bloque 1: Disponible.' }).click();
    await expect(page.getByText('Bloque ubicado.')).toBeVisible();
    await expect.poll(() => sesiones(backend)).toContainEqual({ unidad: 'A:sta_len_a', dia: 0, p: 0, len: 2, fijo: false });
    // Sigue elegida mientras falten horas y advierte el mismo día.
    await expect(lado.getByRole('button', { name: /^Lenguaje.*faltan 4 h/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: /^Lunes, bloque 3: Disponible, pero ya hay un bloque/ })).toBeEnabled();
    await lado.getByRole('button', { name: /^Lenguaje/ }).click();

    const tabla = page.getByRole('table', { name: 'Horario de 1° Medio A' });
    await tabla.getByRole('button', { name: /^Lenguaje/ }).first().click();
    const dlg = page.getByRole('dialog', { name: 'Lenguaje' });
    await expect(dlg.getByText('Lunes, bloque 1 al 2', { exact: false })).toBeVisible();
    await dlg.getByRole('button', { name: 'Fijar' }).click();
    await expect.poll(() => sesiones(backend).find((x) => x.unidad === 'A:sta_len_a')?.fijo).toBe(true);
    await tabla.getByRole('button', { name: /^Lenguaje/ }).first().click();
    await dlg.getByRole('button', { name: 'Mover' }).click();
    await page.getByRole('button', { name: 'Viernes, bloque 5: Disponible.' }).click();
    await expect.poll(() => sesiones(backend).filter((x) => x.unidad === 'A:sta_len_a')).toEqual([{ unidad: 'A:sta_len_a', dia: 4, p: 4, len: 2, fijo: true }]);
    await tabla.getByRole('button', { name: /^Lenguaje/ }).first().click();
    await dlg.getByRole('button', { name: 'Quitar' }).click();
    await expect.poll(() => sesiones(backend).filter((x) => x.unidad === 'A:sta_len_a')).toEqual([]);
  });

  test('horarios por curso: sin clases, generar todo, Resumen, vaciar y Excel', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('./#/mantenimiento/horarios');
    await page.getByRole('button', { name: 'Bloques sin clases' }).click();
    await page.getByRole('button', { name: 'Miércoles, bloque 1: sin clases' }).click();
    await expect.poll(() => (config(backend) as unknown as { cursos: { sin_clases: string[] }[] }).cursos[0]!.sin_clases).toEqual(['2-0']);
    await page.getByRole('button', { name: 'Bloques sin clases' }).click();

    await page.getByRole('button', { name: 'Generar automáticamente' }).click();
    const dlg = page.getByRole('dialog', { name: 'Generar automáticamente' });
    await dlg.getByRole('button', { name: 'Generar', exact: true }).click();
    await expect(dlg.getByText('(27 h)', { exact: false })).toBeVisible();
    await dlg.getByRole('button', { name: 'Cerrar', exact: true }).last().click();
    await expect(page.getByText('27 de 27 h ubicadas')).toBeVisible();
    expect(sesiones(backend).some((x) => x.dia === 2 && x.p === 0)).toBe(false);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Excel Oficial' }).click();
    expect((await download).suggestedFilename()).toBe('Horarios 2027 oficial.xlsx');

    await page.goto('./#/mantenimiento/resumen');
    await expect(page.locator('.m-stat', { hasText: 'horas ubicadas en horarios' })).toContainText('27/27');
    await expect(page.locator('.m-stat', { hasText: 'choques de horario' })).toContainText('0');

    await goTo(page, 'Horarios por curso');
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Vaciar' }).click();
    await expect(page.getByText('0 de 27 h ubicadas')).toBeVisible();
    expect(sesiones(backend)).toEqual([]);
  });

  test('ocupación de espacios: uso del espacio elegido y resumen', async ({ page, login, backend }) => {
    const cfg = backend.rows('DB_CORE', 'staffing_config')[0]!;
    const cursos = (cfg.cursos as Record<string, unknown>[]).map((c, i) => ({ ...c, sala: `s${i + 1}` }));
    const { rev, id, ...data } = cfg;
    void rev;
    backend.edit('DB_CORE', 'staffing_config', id, { ...data, cursos });
    backend.seed('DB_CORE', 'staffing_sessions', [{ id: 'sts_len1', anio: 2027, unidad: 'A:sta_len_a', dia: 0, p: 0, len: 2, fijo: false }]);
    await login('utp');
    await page.goto('./#/mantenimiento/ocupacion');
    await expect(page.getByLabel('Espacio')).toHaveValue('s1');
    const panel = page.getByRole('region', { name: 'Ocupación de Sala 1' });
    await expect(panel.getByText('Uso: 2 h pedagógicas por semana')).toBeVisible();
    await expect(panel.getByRole('row', { name: /08:00–09:30.*1° Medio A.*Lenguaje/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /^Sala 1 Sede Matriz Sala de clases 1° Medio A 2 +2$/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Gimnasio' }).click();
    await expect(page.getByText('Capacidad: 2 curso(s) a la vez')).toBeVisible();
    await expect(page.getByText('No hay bloques en este horario todavía.')).toBeVisible();
  });

  test('parámetros y FET: reglas, condiciones por docente, exportar y traer el resultado (con un corte)', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('./#/mantenimiento/fet');
    const ventanas = page.getByLabel('Horas libres (ventanas) por semana, máximo por docente');
    await expect(ventanas).toHaveValue('6');
    await ventanas.fill('4');
    await ventanas.blur();
    await expect.poll(() => (config(backend) as unknown as { fet?: Record<string, unknown> }).fet?.ventanas).toBe(4);
    // Vaciar «Repartir…» vuelve a su valor por defecto, también a la vista.
    const repartir = page.getByLabel('Repartir una asignatura en días distintos (importancia %)');
    await repartir.fill('');
    await repartir.blur();
    await expect(repartir).toHaveValue('95');
    const dias = page.getByLabel('Días máx. por semana de Ana María Prueba Ejemplo');
    await dias.fill('4');
    await dias.blur();
    const ana = () => backend.rows('DB_CORE', 'staffing_teachers').find((t) => t.id === 'stt_ana')!;
    await expect.poll(() => (ana().fet as Record<string, unknown> | undefined)?.dias_max).toBe(4);

    // «No disponible» se edita en la ficha y no pierde lo demás.
    await page.getByRole('button', { name: 'Editar a Ana María Prueba Ejemplo' }).click();
    const ficha = page.getByRole('dialog', { name: 'Editar docente' });
    await ficha.getByRole('button', { name: 'Agregar horario no disponible' }).click();
    await ficha.getByRole('group', { name: 'No disponible 1' }).getByLabel('Día').selectOption('4');
    await ficha.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByRole('row', { name: /Ana María Prueba Ejemplo/ })).toContainText('Vi 08:00–13:00');
    expect(ana()).toMatchObject({ fet: { dias_max: 4 }, no_disponible: [{ dia: 4, ini: '08:00', fin: '13:00' }] });

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar a FET (.fet)' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('Horarios 2027.fet');
    await expect(page.getByText('Última exportación a FET en esta sesión', { exact: false })).toBeVisible();
    const xml = await (await import('node:fs/promises')).readFile((await file.path())!, 'utf8');
    // Resultado simulado: FET agrega la hora de cada actividad.
    const inicio = (id: number) => {
      const c = [...xml.matchAll(/<ConstraintActivityPreferredStartingTimes>[\s\S]*?<\/ConstraintActivityPreferredStartingTimes>/g)].map((m) => m[0]).find((x) => x.includes(`<Activity_Id>${id}</Activity_Id>`))!;
      const ops = [...c.matchAll(/<Preferred_Starting_Day>(.*?)<\/Preferred_Starting_Day><Preferred_Starting_Hour>(.*?)</g)];
      const [, d, h] = ops[id % ops.length]!;
      return `<ConstraintActivityPreferredStartingTime><Activity_Id>${id}</Activity_Id><Preferred_Day>${d}</Preferred_Day><Preferred_Hour>${h}</Preferred_Hour></ConstraintActivityPreferredStartingTime>`;
    };
    const n = xml.match(/<Activity>/g)!.length;
    const res = xml.replace('</Time_Constraints_List>', `${Array.from({ length: n }, (_, i) => inicio(i + 1)).join('')}</Time_Constraints_List>`);
    const corte = await cortar(page, (b) => b.includes('"mutate"') && b.includes('staffing_sessions'));
    await page.getByLabel('Importar resultado de FET').setInputFiles({ name: 'x_data_and_timetable.fet', mimeType: 'application/xml', buffer: Buffer.from(res) });
    const dlg = page.getByRole('dialog', { name: 'Importar resultado de FET' });
    await dlg.getByRole('button', { name: `Aplicar ${n} bloques` }).click();
    await expect(dlg.getByRole('alert')).toContainText(`se confirmaron 0 de ${n} cambios`);
    corte.activo = false;
    await dlg.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText(`${n} bloques de FET en los horarios por curso.`)).toBeVisible();
    expect(sesiones(backend)).toHaveLength(n);
    expect(sesiones(backend).reduce((t, x) => t + (x.len as number), 0)).toBe(27);

    // Orientación (1 h) se fija en otro lugar después de exportar: se avisa antes de aplicar y no queda con horas de más.
    const ori = backend.rows('DB_CORE', 'staffing_sessions').find((x) => x.unidad === 'A:sta_ori_a')!;
    const { rev: _rev, id: oriId, ...datos } = ori;
    const p = ori.p === 0 ? 1 : 0;
    backend.edit('DB_CORE', 'staffing_sessions', oriId, { ...datos, p, fijo: true });
    await page.getByLabel('Importar resultado de FET').setInputFiles({ name: 'x_data_and_timetable.fet', mimeType: 'application/xml', buffer: Buffer.from(res) });
    await expect(dlg.getByText('Una asignación queda con diferencias por bloques fijados u horas cambiadas después de exportar')).toBeVisible();
    await expect(dlg.getByRole('listitem').filter({ hasText: /^Orientación \(1° Medio A\): no se aplica/ })).toBeVisible();
    await dlg.getByRole('button', { name: `Aplicar ${n - 1} bloques` }).click();
    await expect(page.getByText('Una asignación quedó con diferencias: revise Horarios por curso.', { exact: false })).toBeVisible();
    expect(sesiones(backend).filter((x) => x.unidad === 'A:sta_ori_a')).toEqual([{ unidad: 'A:sta_ori_a', dia: ori.dia, p, len: 1, fijo: true }]);
    expect(sesiones(backend).reduce((t, x) => t + (x.len as number), 0)).toBe(27);
  });
});
