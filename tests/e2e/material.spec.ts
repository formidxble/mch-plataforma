import { expect, goTo, test } from './fixtures';

/** Clases y Material con la misma estructura de la plataforma anterior (menú, banco por ciclo, tarjeta y reubicaciones). */
test.describe('clases y material: paridad', () => {
  test('el menú tiene las 15 secciones de la plataforma anterior, con sus conteos', async ({ page, login }) => {
    await login('utp');
    await goTo(page, 'Todos los ciclos');
    const nav = page.getByRole('navigation', { name: 'Navegación principal' });
    const labels = await nav.locator('.nav-group a > span:not(.nav-badge)').allTextContents();
    expect(labels).toEqual([
      'Mi planificación',
      'Calendario Evaluaciones',
      'Enviar material a copiar',
      'Todos los ciclos',
      '1° Ciclo',
      '2° Ciclo',
      'Enseñanza Media',
      'Profesores',
      'Buscador global',
      'Estándares SIMCE',
      'Trayectorias SIMCE',
      'Resultados DIA',
      'Cobertura OA y privacidad',
      'Revisión docente',
      'Reubicaciones',
    ]);
    const badge = (label: string) => nav.getByRole('link', { name: label, exact: true }).locator('.nav-badge');
    await expect(badge('Todos los ciclos')).toHaveText('2');
    await expect(badge('1° Ciclo')).toHaveText('2');
    await expect(badge('Buscador global')).toHaveText('2');
    await expect(badge('Resultados DIA')).toHaveText('Pronto');
    await expect(badge('Enseñanza Media')).toHaveCount(0);
    await expect(nav.getByText('2 recursos · 0 PII')).toBeAttached();
  });

  test('el docente no ve Reubicar ni las secciones de gestión UTP', async ({ page, login }) => {
    await login('docente');
    await goTo(page, '1° Ciclo');
    const nav = page.getByRole('navigation', { name: 'Navegación principal' });
    await expect(nav.getByRole('link', { name: 'Reubicaciones', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Revisión docente', exact: true })).toHaveCount(0);
    await page.getByLabel('Elegir curso').selectOption('1b');
    await page.getByLabel('Elegir asignatura').selectOption('matematica');
    await page.getByRole('group', { name: 'Unidades' }).getByRole('button', { name: /^Todas/ }).click();
    const guia = page.getByRole('article', { name: 'Guía de fracciones' });
    await expect(guia.getByRole('button', { name: 'Vista previa' })).toBeVisible();
    await expect(guia.getByRole('link', { name: 'Drive' })).toHaveAttribute('href', 'https://drive.google.com/file/d/archivo_banco_0001/view');
    await expect(guia.getByRole('button', { name: 'Reubicar' })).toHaveCount(0);
    await page.goto('./#/reubicaciones');
    await expect(page.getByRole('heading', { name: 'Página no disponible' })).toBeVisible();
  });

  test('banco por ciclo: unidades con conteo, selector visual, filtros y OA', async ({ page, login }) => {
    await login('docente');
    await goTo(page, '1° Ciclo');
    await page.getByLabel('Elegir curso').selectOption('1b');
    await page.getByLabel('Elegir asignatura').selectOption('matematica');
    const unidades = page.getByRole('group', { name: 'Unidades' });
    const guia = page.getByRole('article', { name: 'Guía de fracciones' });
    await unidades.getByRole('button', { name: /^Unidad 1/ }).click();
    await expect(guia).toHaveCount(0);
    await expect(page.getByText(/No hay materiales con estos filtros/)).toBeVisible();
    await unidades.getByRole('button', { name: /^Unidad 2/ }).click();
    await expect(guia).toBeVisible();

    await page.getByRole('button', { name: 'Selector visual' }).click();
    await page.getByRole('button', { name: /^2° Básico/ }).click();
    await expect(page.getByRole('heading', { name: '2° Básico · Lenguaje y Comunicación' })).toBeVisible();
    await expect(page.getByRole('article', { name: '2023-05-02_Lectura_comprensiva.pdf' })).toBeVisible();

    await page.getByRole('button', { name: /^Filtros/ }).click();
    await page.getByLabel('Filtrar por año o versiones').selectOption({ index: 1 });
    await expect(page.getByRole('button', { name: /^Filtros/ }).locator('.mt-dot')).toHaveText('1');
    await page.getByRole('button', { name: 'Limpiar todo' }).click();
    await expect(page.getByRole('button', { name: /^Filtros/ }).locator('.mt-dot')).toHaveCount(0);
    await expect(page.getByRole('article', { name: '2023-05-02_Lectura_comprensiva.pdf' })).toBeVisible();
  });

  test('UTP reubica un material desde la tarjeta, anota quién lo reportó y lo deshace en Reubicaciones', async ({ page, login, backend }) => {
    await login('utp');
    await goTo(page, '1° Ciclo');
    await page.getByLabel('Elegir curso').selectOption('1b');
    await page.getByLabel('Elegir asignatura').selectOption('matematica');
    await page.getByRole('group', { name: 'Unidades' }).getByRole('button', { name: /^Todas/ }).click();
    await page.getByRole('article', { name: 'Guía de fracciones' }).getByRole('button', { name: 'Reubicar' }).click();
    const modal = page.getByRole('dialog', { name: 'Reubicar o marcar material' });
    await expect(modal.locator('.mt-current')).toContainText('1° Básico → Matemática → Unidad 2');
    await modal.getByLabel('Unidad destino').selectOption('1');
    await modal.getByLabel('Motivo / observación').fill('El encabezado corresponde a la unidad 1');
    await modal.getByLabel('Reportado por (opcional)').fill('Docente de 1° Básico');
    await modal.getByRole('button', { name: 'Reubicar material' }).click();
    await expect(page.getByText(/^Reubicado a 1° Ciclo → 1° Básico → Matemática → /)).toBeVisible();
    const moved = backend.rows('DB_MATERIAL', 'materials').find((m) => m.id === 'mat_guia')!;
    expect(moved).toMatchObject({ unidad: '1', curso: '1b', asignatura: 'matematica' });
    expect((moved.relocation_log as { action: string; by: string; reason: string }[])[0]).toMatchObject({ action: 'reubicar', by: 'usr_utp', reason: 'El encabezado corresponde a la unidad 1', reported_by: 'Docente de 1° Básico' });

    await goTo(page, 'Reubicaciones');
    await expect(page.getByRole('heading', { name: 'Reubicaciones y Correcciones Curriculares (1)' })).toBeVisible();
    const fila = page.getByRole('row', { name: /Guía de fracciones/ });
    await expect(fila.getByText('El encabezado corresponde a la unidad 1')).toBeVisible();
    await expect(fila.getByText('Reportado por: Docente de 1° Básico')).toBeVisible();
    await fila.getByRole('button', { name: 'Deshacer' }).click();
    await expect(page.getByText('Reubicación deshecha.')).toBeVisible();
    expect(backend.rows('DB_MATERIAL', 'materials').find((m) => m.id === 'mat_guia')).toMatchObject({ unidad: '2' });
  });

  test('vista previa con OA vinculados y Mi planificación con su ficha', async ({ page, login }) => {
    await login('docente');
    await goTo(page, 'Mi planificación');
    await expect(page.getByRole('heading', { name: 'Mi Planificación de Clase' })).toBeVisible();
    await expect(page.getByText('Tu bandeja de planificación está vacía')).toBeVisible();
    await page.getByRole('button', { name: 'Explorar Banco Docente' }).click();
    await expect(page.getByRole('heading', { name: /·/ })).toBeVisible();

    await goTo(page, 'Buscador global');
    const guia = page.getByRole('article', { name: 'Guía de fracciones' });
    await guia.getByRole('button', { name: 'Planificar' }).click();
    await expect(page.getByText('Agregado a Mi planificación (Guía)')).toBeVisible();
    await expect(guia.getByRole('button', { name: 'En mi clase' })).toBeVisible();

    await goTo(page, 'Mi planificación');
    await expect(page.getByLabel('Curso y asignatura')).toHaveValue('1° Básico · Matemática');
    await page.getByLabel('Título de la clase o secuencia').fill('Repartir en partes iguales');
    await expect(page.getByText('Estimar cantidades hasta 20').first()).toBeVisible();
    await page.getByRole('combobox', { name: 'Cambiar momento de clase' }).selectOption('evaluacion');
    await page.reload();
    await expect(page.getByLabel('Título de la clase o secuencia')).toHaveValue('Repartir en partes iguales');
    await expect(page.getByRole('combobox', { name: 'Cambiar momento de clase' })).toHaveValue('evaluacion');
  });

  test('Profesores, Resultados DIA y Buscador en tabla', async ({ page, login }) => {
    await login('docente');
    await goTo(page, 'Profesores');
    // Sin material de formación docente en los datos de prueba: estado vacío del tablero.
    await expect(page.getByRole('heading', { name: 'Banco docente', level: 1 })).toBeVisible();
    await goTo(page, 'Resultados DIA');
    await expect(page.getByRole('heading', { name: /Resultados DIA/ })).toBeVisible();
    await expect(page.getByText('Aún no hay resultados DIA cargados en la plataforma.')).toBeVisible();
    await goTo(page, 'Buscador global');
    await expect(page.getByRole('heading', { name: 'Buscador Rápido (2 recursos)' })).toBeVisible();
    await page.getByRole('group', { name: 'Vista' }).getByRole('button', { name: 'Tabla' }).click();
    await expect(page.getByRole('row', { name: /Guía de fracciones/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Lectura_comprensiva/ })).toBeVisible();
  });

  test('Enseñanza Media separa Ciencias Naturales en Biología, Física y Química', async ({ page, login, backend }) => {
    backend.seed('DB_MATERIAL', 'materials', [
      { id: 'mat_bio_e2e', name: 'Guía célula.docx', curso: '1m', asignatura: 'ciencias-naturales', unidad: 'biologia-1', kind: 'guia', status: 'activo', drive_id: 'archivo_bio_e2e01', folder_id: 'carpeta_banco_e2e001', oas: ['oa_1m_ciencias-naturales_1'], anio: 2026, file_kind: 'docx' },
      { id: 'mat_qui_e2e', name: 'Guía átomo.pdf', curso: '1m', asignatura: 'ciencias-naturales', unidad: 'quimica-1', kind: 'guia', status: 'activo', drive_id: 'archivo_qui_e2e01', folder_id: 'carpeta_banco_e2e001', oas: [], anio: 2026, file_kind: 'pdf' },
    ]);
    await login('docente');
    await goTo(page, 'Enseñanza Media');
    await expect(page.getByRole('heading', { name: '1° Medio · Biología', level: 1 })).toBeVisible();
    const unidades = page.getByRole('group', { name: 'Unidades' });
    await expect(unidades.getByRole('button', { name: /^Unidad 1/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('article', { name: 'Guía célula.docx' })).toBeVisible();
    await page.getByLabel('Elegir asignatura').selectOption('ciencias-naturales:quimica');
    await expect(page.getByRole('heading', { name: '1° Medio · Química', level: 1 })).toBeVisible();
    await unidades.getByRole('button', { name: /^Todas/ }).click();
    await expect(page.getByRole('article', { name: 'Guía átomo.pdf' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Guía célula.docx' })).toHaveCount(0);
  });
});
