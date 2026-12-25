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
});
