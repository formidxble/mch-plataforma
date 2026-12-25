/**
 * Flujos E2E por perfil (docs/07 Fase 5) en escritorio y móvil 390 px, contra los routers reales
 * sobre el simulador del motor headless.
 */
import { idTokenFor } from './backend';
import { expect, goTo, test, todayParts } from './fixtures';

test.describe('ingreso y sesión', () => {
  test('el menú y Gestión se descargan después de ingresar', async ({ page, backend }) => {
    void backend;
    const recursos: string[] = [];
    page.on('request', req => recursos.push(new URL(req.url()).pathname));
    await page.addInitScript(t => ((window as unknown as { __e2eToken: string }).__e2eToken = t), idTokenFor('docente@example.cl'));
    await page.goto('/');
    const boton = page.getByRole('button', { name: 'Ingresar con Google (prueba)' });
    await expect(boton).toBeVisible();
    expect(recursos.some(r => r.includes('/ui/Shell.') || r.includes('/modules/gestion/'))).toBe(false);
    await boton.click();
    await expect(page.getByRole('heading', { name: 'Hoy', exact: true })).toBeVisible();
    expect(recursos.some(r => r.includes('/ui/Shell.'))).toBe(true);
  });

  test('docente: Hoy con horario y actividades; sin administración', async ({ page, login }) => {
    await login('docente');
    await expect(page.getByText('Lenguaje')).toBeVisible();
    await expect(page.getByText('Consejo de profesores')).toBeVisible();
    const toggle = page.getByRole('button', { name: 'Menú' });
    const mobile = await toggle.isVisible();
    if (mobile) await toggle.click();
    const nav = page.getByRole('navigation', { name: 'Navegación principal' });
    const apps = mobile ? nav.getByRole('button') : page.getByRole('navigation', { name: 'Aplicaciones' }).getByRole('link');
    await expect(apps.filter({ hasText: 'Libro de Clases' })).toHaveCount(1);
    await expect(apps.filter({ hasText: 'Mantenimiento' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Mi día', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Coberturas' })).toHaveCount(0);
  });

  test('cuenta fuera de la nómina: acceso denegado con mensaje claro', async ({ page, backend }) => {
    void backend;
    await page.addInitScript((t) => ((window as unknown as { __e2eToken: string }).__e2eToken = t), idTokenFor('desconocido@example.cl'));
    await page.goto('/');
    await page.getByRole('button', { name: 'Ingresar con Google (prueba)' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Hoy', exact: true })).toHaveCount(0);
  });

  test('salir borra token, sessionStorage e IndexedDB', async ({ page, login }) => {
    await login('docente');
    await expect.poll(() => page.evaluate(() => sessionStorage.length)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Salir' }).click();
    await expect(page.getByRole('button', { name: 'Ingresar con Google (prueba)' })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
    const keys = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const req = indexedDB.open('mch-plataforma', 1);
          req.onsuccess = () => {
            const tx = req.result.transaction('kv', 'readonly').objectStore('kv').count();
            tx.onsuccess = () => resolve(tx.result);
          };
        }),
    );
    expect(keys).toBe(0);
  });

  test('cierre automático tras 20 minutos sin actividad', async ({ page, login }) => {
    await page.clock.install();
    await login('docente');
    await page.clock.fastForward('19:05');
    await expect(page.getByRole('dialog', { name: '¿Sigue ahí?' })).toBeVisible();
    await page.clock.fastForward('01:00');
    await expect(page.getByText('Sesión cerrada por inactividad.')).toBeVisible();
  });

  test('búsqueda rápida Ctrl+K y carga diferida de Mantenimiento', async ({ page, login, isMobile }) => {
    test.skip(isMobile, 'Atajo de teclado solo en escritorio');
    await login('admin');
    await page.keyboard.press('Control+k');
    await page.getByRole('textbox', { name: 'Buscar sección' }).fill('usuarios');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Usuarios y permisos' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Daniela Prueba' })).toBeVisible();
  });
});

test.describe('libro', () => {
  test('docente registra una anotación en la ficha y queda en el servidor', async ({ page, login, backend }) => {
    await login('docente');
    await goTo(page, 'Cursos');
    await page.getByRole('link', { name: /1° Básico A/ }).click();
    await page.getByRole('link', { name: /Ficticia Uno Ana/ }).click();
    await page.getByRole('main').getByRole('button', { name: 'Nuevo registro' }).click();
    await page.getByLabel('Tipo', { exact: true }).selectOption('anotacion_pos');
    await page.getByLabel('Detalle').fill('Participa activamente en la lectura compartida.');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Registro guardado.')).toBeVisible();
    await expect(page.getByText('Participa activamente en la lectura compartida.')).toBeVisible();
    const saved = backend.rows('DB_LIBRO', 'student_events');
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ student_id: 'stu_1', author_id: 'usr_docente', kind: 'anotacion', confidentiality: 'normal' });
  });

  test('protocolo de convivencia: reservado para el docente', async ({ page, login, backend }) => {
    backend.seed('DB_LIBRO', 'student_events', [
      { id: 'sev_prot', student_id: 'stu_1', course_id: 'crs_1a', date: '2026-04-01', area: 'convivencia', kind: 'protocolo', author_id: 'usr_conv', confidentiality: 'restricted', summary: 'Hechos reservados del protocolo' },
    ]);
    await login('docente');
    await page.goto('/#/estudiantes/stu_1');
    await expect(page.getByText('Registro reservado', { exact: true })).toBeVisible();
    await expect(page.getByText('Hechos reservados del protocolo')).toHaveCount(0);
  });

  test('enfermería: registro rápido de atención con seguro escolar', async ({ page, login, backend }) => {
    await login('enf');
    await page.goto('/#/estudiantes/stu_3');
    await page.getByRole('main').getByRole('button', { name: 'Nuevo registro' }).click();
    await page.getByLabel('Tipo', { exact: true }).selectOption('accidente');
    await page.getByLabel('Motivo de consulta').fill('Caída en el patio');
    await page.getByLabel('Atención realizada').fill('Curación y aviso al apoderado');
    await page.getByLabel('Hora del accidente').fill('10:15');
    await page.getByLabel('Lugar del accidente').fill('Patio central');
    await page.getByLabel('Tipo de accidente').selectOption('escolar');
    await page.getByLabel('Circunstancias').fill('Tropezó jugando');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Registro guardado.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'student_events')[0]).toMatchObject({ area: 'enfermeria', kind: 'atencion', flags: { seguro_escolar: true } });
  });
});

test.describe('libro de uso diario', () => {
  test('UTP toma asistencia del día; suma a las inasistencias migradas y alerta en el panel', async ({ page, login, backend }) => {
    const { today } = todayParts();
    const month = today.slice(0, 7);
    backend.seed('DB_LIBRO', 'attendance', [{ id: `att_${'f'.repeat(32)}_${month.replace('-', '')}`, student_id: 'stu_1', course_id: 'crs_1a', month, days: {}, totals: { ausentes: 3 } }]);
    await login('utp');
    await goTo(page, 'Registrar');
    await page.getByRole('tab', { name: 'Asistencia', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Asistencia del día' })).toBeVisible();
    await page.getByLabel('Curso').selectOption('crs_1a');
    await page.getByRole('radiogroup', { name: 'Asistencia de Ana Ficticia Uno' }).getByRole('radio', { name: 'Ausente', exact: true }).click();
    await page.getByRole('button', { name: 'Marcar el resto presente' }).click();
    await page.getByRole('button', { name: 'Guardar asistencia' }).click();
    await expect(page.getByText('Asistencia guardada.')).toBeVisible();
    const rows = backend.rows('DB_LIBRO', 'attendance');
    const day = today.slice(8, 10);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.student_id === 'stu_1')).toMatchObject({ month, days: { [day]: { st: 'A' } }, totals: { ausentes: 4, registrados: 1 } });
    expect(rows.find((r) => r.student_id === 'stu_2')).toMatchObject({ month, days: { [day]: { st: 'P' } }, totals: { ausentes: 0, presentes: 1 } });
    await goTo(page, 'Alertas y agenda');
    const group = page.locator('.alert-group', { hasText: 'Inasistencias reiteradas este mes' });
    await expect(group).toContainText('Ana Ficticia Uno');
    await expect(group.locator('.badge')).toHaveText('4');
  });

  test('paradocente marca la asistencia de cualquier curso; el docente solo la consulta', async ({ page, login, backend }) => {
    const { today } = todayParts();
    await login('para');
    await goTo(page, 'Registrar');
    await expect(page.getByRole('heading', { name: 'Asistencia del día' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Cursos', exact: true })).toHaveCount(0);
    await page.getByLabel('Curso').selectOption('crs_2a');
    await page.getByRole('radiogroup', { name: 'Asistencia de Carla Ficticia Tres' }).getByRole('radio', { name: 'Atraso', exact: true }).click();
    await page.getByRole('button', { name: 'Guardar asistencia' }).click();
    await expect(page.getByText('Asistencia guardada.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'attendance')[0]).toMatchObject({ student_id: 'stu_3', days: { [today.slice(8, 10)]: { st: 'T' } }, totals: { atrasos: 1 } });

    await page.getByRole('button', { name: 'Salir' }).click();
    await login('docente');
    await goTo(page, 'Registrar');
    await page.getByRole('tab', { name: 'Asistencia', exact: true }).click();
    await expect(page.getByText('Su perfil puede ver la asistencia, pero no marcarla.')).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: 'Asistencia de Ana Ficticia Uno' }).getByRole('radio', { name: 'Ausente', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Guardar asistencia' })).toHaveCount(0);
  });

  test('docente: registro rápido para todo el curso y entrevista agendada en la agenda', async ({ page, login, backend }) => {
    await login('docente');
    await goTo(page, 'Registrar');
    await expect(page.getByRole('heading', { name: 'Registro rápido' })).toBeVisible();
    await page.getByRole('button', { name: 'Seleccionar todos' }).click();
    await page.getByLabel('Resumen').fill('Trabajo colaborativo destacado en la feria científica.');
    await page.getByRole('button', { name: 'Registrar para 2 estudiantes' }).click();
    await expect(page.getByText('2 registros guardados.')).toBeVisible();
    const saved = backend.rows('DB_LIBRO', 'student_events');
    expect(saved.map((r) => r.student_id).sort()).toEqual(['stu_1', 'stu_2']);
    expect(saved[0]).toMatchObject({ kind: 'anotacion', area: 'docente', author_id: 'usr_docente', details: { polaridad: 'positiva', origen: 'registro_rapido' } });

    await page.goto('/#/estudiantes/stu_2');
    await page.getByRole('button', { name: 'Agendar entrevista' }).click();
    await page.getByLabel('Hora').fill('15:30');
    await page.getByLabel('Motivo').fill('Revisar compromisos de lectura');
    await page.getByRole('button', { name: 'Agendar', exact: true }).click();
    await expect(page.getByText('Entrevista agendada.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'agreements')[0]).toMatchObject({ scope_id: 'stu_2', kind: 'entrevista', time: '15:30', status: 'pendiente', responsible_id: 'usr_docente' });
    await goTo(page, 'Alertas y agenda');
    await page.getByRole('tab', { name: 'Agenda de entrevistas (1)' }).click();
    await expect(page.getByText('Revisar compromisos de lectura')).toBeVisible();
  });

  test('enfermería: panel del día, atención desde la búsqueda y hoja del seguro escolar', async ({ page, login, backend }) => {
    const { today } = todayParts();
    backend.seed('DB_LIBRO', 'student_events', [
      { id: 'sev_isl', student_id: 'stu_3', course_id: 'crs_2a', date: today, area: 'enfermeria', kind: 'atencion', author_id: 'usr_enf', confidentiality: 'normal', status: 'registrado', flags: { seguro_escolar: true }, details: { motivo: 'Golpe en la rodilla', intervencion: 'Hielo y reposo', hora_accidente: '10:15', lugar_accidente: 'Patio central', tipo_accidente: 'escolar', circunstancias: 'Tropezó jugando' } },
    ]);
    await login('enf');
    await goTo(page, 'Inicio y pendientes');
    await expect(page.getByRole('heading', { name: 'Enfermería' })).toBeVisible();
    await expect(page.getByText('Golpe en la rodilla')).toBeVisible();
    await page.getByLabel('Buscar estudiante para la atención').fill('bruno');
    await page.getByRole('button', { name: /Bruno Ficticio Dos/ }).click();
    await page.getByLabel('Motivo').fill('Dolor de cabeza');
    await page.getByLabel('Intervención realizada').fill('Reposo y control');
    await page.getByRole('button', { name: 'Guardar registro' }).click();
    await expect(page.getByText('Registro guardado.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'student_events').find((r) => r.student_id === 'stu_2')).toMatchObject({ area: 'enfermeria', kind: 'atencion' });

    await page.getByRole('link', { name: 'Seguro escolar' }).click();
    await expect(page.getByRole('heading', { name: 'Seguro escolar' })).toBeVisible();
    await expect(page.getByText('Patio central')).toBeVisible();
    await expect(page.getByText('En el establecimiento')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Imprimir' })).toBeVisible();
  });
});

test.describe('gestión', () => {
  test('cursos sin clases en el parte diario y la hoja semanal; cumpleaños en Hoy', async ({ page, login, backend }) => {
    const { today, weekday } = todayParts();
    const shift = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const monday = shift(today, 1 - weekday);
    await login('utp');
    await expect(page.locator('.chip.cum')).toHaveText('Ulises Prueba');
    // «Cursos sin clases» salió del menú (como en la plataforma publicada): se abre por su dirección.
    await page.evaluate(() => (location.hash = '#/sin-clases'));
    await page.getByRole('button', { name: 'Agregar' }).click();
    await page.getByLabel('Desde').fill(monday);
    await page.getByLabel('Hasta').fill(shift(monday, 6));
    await page.getByLabel('Jornada').selectOption('tarde');
    await page.getByLabel('Motivo').fill('Jornada de reflexión');
    await page.getByLabel('1° Básico A').check();
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Guardado.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'class_suspensions')[0]).toMatchObject({ date_from: monday, courses: ['crs_1a'], jornada: 'tarde', reason: 'Jornada de reflexión' });

    await goTo(page, 'Hoy');
    await page.getByRole('button', { name: 'Generar 08:00' }).click();
    const report = page.getByRole('dialog', { name: 'Parte diario' }).getByRole('table');
    await expect(report).toContainText('Cursos sin clases');
    await expect(report).toContainText('1° Básico A');
    await expect(report).toContainText('Jornada de reflexión');
    await expect(report).toContainText('Ulises Prueba');
    await page.keyboard.press('Escape');
    await expect(report).toHaveCount(0);

    await goTo(page, 'Semana');
    await page.getByRole('button', { name: 'PDF carta' }).click();
    await expect(page.getByRole('heading', { name: 'PDF carta' })).toBeVisible();
    const sinClases = page.locator('.hoja .k-nota').filter({ hasText: 'Sin clases (tarde)' });
    await expect(sinClases.first()).toContainText('1° Básico A');
    await expect(sinClases).toHaveCount(5);
  });

  test('UTP cubre una ausencia desde Hoy con las propuestas por color y deja una nota', async ({ page, login, backend }) => {
    const { today, weekday } = todayParts();
    test.skip(weekday > 5, 'Las coberturas se gestionan de lunes a viernes.');
    backend.seed('DB_GESTION', 'schedule_blocks', [{ id: 'blk_p1', user_id: 'usr_pie', day: weekday, course_id: 'crs_1a', start: '08:00', end: '09:30', type: 'codocencia', subject: '' }]);
    backend.seed('DB_GESTION', 'absences', [{ id: 'abs_hoy', user_id: 'usr_docente', date_from: today, date_to: today, kind: 'administrativo', jornada: 'completa', replacement_mode: 'none', block_coverages: [] }]);
    await login('utp');
    const card = page.locator('.aus').filter({ hasText: 'Daniela Prueba' });
    await expect(card).toContainText('Día administrativo');
    await expect(page.getByRole('heading', { name: /Ausencias y cobertura/ })).toContainText('0/2 cubiertos');
    const first = card.locator('.afe').first();
    await expect(first).toContainText('1° Básico A · Lenguaje');
    await expect(first.locator('.chip.g-verde')).toContainText('Paula Prueba');
    await first.locator('.chip.g-verde').click();
    await expect(page.getByText('Reemplazo asignado.')).toBeVisible();
    await expect(first.locator('.tag.green')).toContainText('Paula Prueba');
    expect(backend.rows('DB_GESTION', 'absences')[0]!.block_coverages).toEqual([expect.objectContaining({ date: today, block_id: 'blk_d1', user_id: 'usr_pie' })]);

    const second = card.locator('.afe').nth(1);
    await second.getByRole('button', { name: 'No requiere' }).click();
    await expect(page.getByRole('heading', { name: /Ausencias y cobertura/ })).toContainText('2/2 cubiertos');
    await first.getByRole('button', { name: '+ Nota' }).click();
    await page.getByLabel('Nota', { exact: true }).fill('Deja guía en UTP');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(first.locator('.nota-t')).toContainText('Deja guía en UTP');
    await first.getByRole('button', { name: 'Quitar reemplazo' }).click();
    await expect(page.getByText('Reemplazo quitado.')).toBeVisible();
    await expect(first.locator('.nota-t')).toContainText('Deja guía en UTP');
    const saved = backend.rows('DB_GESTION', 'absences')[0]!.block_coverages as Record<string, unknown>[];
    expect(saved.find((c) => c.block_id === 'blk_d1')).toMatchObject({ note: 'Deja guía en UTP' });
    expect(saved.find((c) => c.block_id === 'blk_d1')!.user_id).toBeUndefined();
    expect(saved.find((c) => c.block_id === 'blk_d2')).toMatchObject({ special: 'no_requiere' });

    // El perfil docente vuelve a «mi día».
    const toggle = page.getByRole('button', { name: 'Menú' });
    if (await toggle.isVisible()) await toggle.click();
    await page.getByRole('group', { name: 'Perfil de vista' }).getByRole('button', { name: 'Docente' }).click();
    await expect(page.getByRole('heading', { name: 'Mi horario' })).toBeVisible();
  });

  test('personal: ficha con horario cargado; admin registra horas y cumpleaños', async ({ page, login, backend }) => {
    await login('utp');
    await goTo(page, 'Datos y nóminas');
    await page.getByRole('tab', { name: /Funcionarios/ }).click();
    await expect(page.getByRole('columnheader', { name: 'Contrato' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Daniela Prueba' }).click();
    const ficha = page.getByRole('dialog', { name: 'Daniela Prueba' });
    await expect(ficha.getByText('Horario cargado: 3:00 h semanales')).toBeVisible();
    await expect(ficha.getByText('Profesor(a) jefe')).toBeVisible();
    await ficha.getByRole('button', { name: 'Cerrar' }).click();
    await page.getByRole('button', { name: 'Salir' }).click();

    await login('admin');
    await goTo(page, 'Usuarios y permisos');
    await page.getByRole('row', { name: /Daniela Prueba/ }).getByRole('button', { name: 'Editar' }).click();
    await page.getByLabel('Cumpleaños (MM-DD)').fill('3-14');
    await page.getByLabel('Horas de contrato').fill('44');
    await page.getByLabel('Horas lectivas').fill('28:30');
    await page.getByLabel('Horas no lectivas').fill('15,5');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Usuario guardado.')).toBeVisible();
    expect(backend.rows('DB_CORE', 'users').find((u) => u.id === 'usr_docente')).toMatchObject({ cumpleanos: '03-14', horas: { contrato: 44, lectivas: 28.5, no_lectivas: 15.5 } });
    await goTo(page, 'Datos y nóminas');
    await page.getByRole('tab', { name: /Funcionarios/ }).click();
    await page.getByRole('button', { name: 'Daniela Prueba' }).click();
    await expect(page.getByRole('dialog', { name: 'Daniela Prueba' })).toContainText('44:00');
  });

  test('permiso con material por bloque, aprobado con cobertura', async ({ page, login, backend }) => {
    await login('docente');
    await goTo(page, 'Permisos administrativos');
    // Hoy: el docente tiene sus dos bloques y las tablas del año ya existen.
    await page.getByLabel('Fecha', { exact: true }).fill(todayParts().today);
    await page.getByLabel('Motivo (opcional)').fill('Trámite personal');
    const instr = page.getByLabel(/^Indicaciones para/);
    await expect(instr).toHaveCount(2);
    await instr.nth(0).fill('Lectura páginas 10 a 12');
    await instr.nth(1).fill('Guía de fracciones del banco');
    await page.getByRole('button', { name: 'Enviar solicitud a UTP' }).click();
    await expect(page.getByText('Solicitud enviada a UTP.')).toBeVisible();
    const [req] = backend.rows('DB_GESTION', 'leave_requests');
    expect(req).toMatchObject({ user_id: 'usr_docente', status: 'pendiente' });
    expect(req!.block_materials).toHaveLength(2);

    // UTP resuelve (misma pestaña, nueva sesión).
    await page.getByRole('button', { name: 'Salir' }).click();
    await page.evaluate((t) => ((window as unknown as { __e2eToken: string }).__e2eToken = t), idTokenFor('utp@example.cl'));
    await page.getByRole('button', { name: 'Ingresar con Google (prueba)' }).click();
    await expect(page.getByRole('heading', { name: 'Hoy', exact: true })).toBeVisible();
    await goTo(page, 'Permisos administrativos');
    await page.getByRole('button', { name: 'Resolver' }).click();
    const selects = page.getByRole('combobox', { name: /Cobertura/ });
    await expect(selects).toHaveCount(2);
    await selects.nth(0).selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('Solicitud aprobada.')).toBeVisible();
    const [abs] = backend.rows('DB_GESTION', 'absences');
    expect(abs).toMatchObject({ user_id: 'usr_docente', replacement_mode: 'blocks' });
    expect((abs!.block_coverages as unknown[]).length).toBe(1);
    expect(backend.rows('DB_GESTION', 'leave_requests')[0]!.status).toBe('aprobada');
  });

  test('reserva de espacio sin cruces', async ({ page, login, backend }) => {
    await login('docente');
    await goTo(page, 'Pedir espacio');
    for (let i = todayParts().weekday; i > 5 && i <= 7; i++) await page.getByRole('button', { name: 'Día siguiente' }).click();
    const row = page.locator('.pe-row').filter({ hasText: 'T7' });
    await row.getByRole('button', { name: 'Libre · elegir' }).click();
    await page.getByLabel('Curso', { exact: true }).selectOption({ index: 1 });
    await page.getByLabel('¿Qué van a hacer?').fill('Experimento de germinación');
    await page.getByRole('button', { name: 'Reservar', exact: true }).click();
    await expect(page.getByText('Reserva guardada.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'space_bookings')).toHaveLength(1);
    await expect(row.getByRole('button', { name: 'Libre · elegir' })).toHaveCount(0);
  });
});

test.describe('material', () => {
  test('docente aporta material; UTP lo publica en el banco', async ({ page, login, backend }) => {
    await login('docente');
    await goTo(page, 'Buscador global');
    await expect(page.getByRole('article', { name: 'Guía de fracciones' })).toBeVisible();
    await page.getByRole('button', { name: 'Aportar material' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('combobox', { name: 'Curso', exact: true })).toBeVisible();
    await dialog.getByLabel(/Archivo \(PDF/).setInputFiles({ name: 'evaluacion.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') });
    await dialog.getByLabel('Curso', { exact: true }).selectOption({ label: '1° Básico' });
    await dialog.getByLabel('Asignatura', { exact: true }).selectOption({ label: 'Lenguaje y Comunicación' });
    await dialog.getByLabel('Unidad', { exact: true }).selectOption('1');
    await dialog.getByLabel('Tipo', { exact: true }).selectOption('evaluacion');
    await dialog.getByRole('checkbox', { name: /^OA 1: Reconocer que los textos/ }).check();
    await dialog.getByRole('button', { name: 'Enviar' }).click();
    await expect(page.getByText('Material enviado a revisión.')).toBeVisible();
    const pending = backend.rows('DB_MATERIAL', 'materials').find((m) => m.status === 'pendiente');
    expect(pending).toMatchObject({ author_id: 'usr_docente', name: 'evaluacion.pdf', curso: '1b', asignatura: 'lenguaje-y-comunicacion', unidad: '1', kind: 'evaluacion', oas: ['oa_1b_lenguaje-y-comunicacion_1'] });

    await page.getByRole('button', { name: 'Salir' }).click();
    await page.evaluate((t) => ((window as unknown as { __e2eToken: string }).__e2eToken = t), idTokenFor('utp@example.cl'));
    await page.getByRole('button', { name: 'Ingresar con Google (prueba)' }).click();
    await expect(page.getByRole('heading', { name: 'Hoy', exact: true })).toBeVisible();
    await goTo(page, 'Reubicaciones');
    await page.getByRole('tab', { name: /Por revisar/ }).click();
    await page.getByRole('button', { name: 'Mover' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('Material actualizado.')).toBeVisible();
    expect(backend.rows('DB_MATERIAL', 'materials').find((m) => m.id === pending!.id)!.status).toBe('activo');
  });

  test('estándares SIMCE: plan anual, por curso y unidad, y por documento oficial', async ({ page, login }) => {
    await login('docente');
    await goTo(page, 'Estándares SIMCE');
    await expect(page.getByRole('heading', { name: 'Estándares de Aprendizaje SIMCE × Objetivos de Aprendizaje' })).toBeVisible();
    await page.getByRole('button', { name: /^2° Básico/ }).click();
    await page.getByRole('button', { name: /^Lenguaje y Comunicación/ }).click();
    await expect(page.getByRole('heading', { name: /Plan Anual por Estándares — 2° Básico · Lenguaje y Comunicación/ })).toBeVisible();
    const std = page.getByRole('article', { name: /^L2-INT-01 / });
    await expect(std.getByText('Nivel adecuado · Meta de guía / prueba')).toBeVisible();
    await expect(std.locator('.mt-std-oa').first()).toBeVisible();
    await page.getByRole('group', { name: 'Nivel mínimo del estándar' }).getByRole('button', { name: 'Desde Adecuado' }).click();
    await expect(std).toHaveCount(0);

    await page.getByRole('tab', { name: 'Por Curso y Unidad' }).click();
    await page.getByRole('group', { name: 'Unidades' }).getByRole('button', { name: /^Unidad 1/ }).click();
    await expect(page.getByRole('article', { name: /^OA \d+ de Unidad 1$/ }).first()).toBeVisible();

    await page.getByRole('tab', { name: /^Por Documento/ }).click();
    await page.getByRole('button', { name: /^2° Lectura/ }).click();
    await expect(page.getByRole('heading', { name: 'Estándares de Aprendizaje — Lectura 2° Básico' })).toBeVisible();
    const loc = page.getByRole('article', { name: /^L2-LOC-01 / });
    await loc.getByRole('button', { name: /^1° Básico · OA/ }).first().click();
    await expect(page.getByRole('heading', { name: /Plan Anual por Estándares — 1° Básico · Lenguaje y Comunicación/ })).toBeVisible();
  });

  test('planificador: OA del catálogo y estándares SIMCE quedan en la unidad', async ({ page, login, backend }) => {
    await login('docente');
    // El Planificador de unidades no está en el menú (como en la plataforma anterior): se llega desde Mi planificación.
    await page.goto('./#/planificador');
    await page.getByRole('button', { name: 'Nueva unidad' }).click();
    await page.getByLabel('Título de la unidad').fill('Leer para comprender');
    await expect(page.getByRole('combobox', { name: 'Curso', exact: true })).toBeVisible();
    await page.getByLabel('Curso', { exact: true }).selectOption({ label: '1° Básico' });
    await page.getByLabel('Asignatura', { exact: true }).selectOption({ label: 'Lenguaje y Comunicación' });
    await page.getByLabel('Unidad', { exact: true }).selectOption('1');
    await page.getByRole('checkbox', { name: /^OA 1: Reconocer que los textos/ }).check();
    await expect(page.getByText('Estándares SIMCE vinculados:')).toBeVisible();
    await page.getByRole('button', { name: 'Guardar planificación' }).click();
    await expect(page.getByText('Planificación guardada.')).toBeVisible();
    const plan = backend.rows('DB_MATERIAL', 'unit_plannings').find((p) => p.title === 'Leer para comprender');
    expect(plan).toMatchObject({ author_id: 'usr_docente', curso: '1b', asignatura: 'lenguaje-y-comunicacion', unidad: '1', oas: ['oa_1b_lenguaje-y-comunicacion_1'] });
    expect(plan!.standards_simce).toEqual(expect.arrayContaining(['sim_l2-int-01']));
  });

  test('banco visual: filtros, vista previa en Drive y Mi planificación hacia una clase del planificador', async ({ page, login, backend }) => {
    await login('docente');
    await goTo(page, 'Buscador global');
    const guia = page.getByRole('article', { name: 'Guía de fracciones' });
    const legado = page.getByRole('article', { name: '2023-05-02_Lectura_comprensiva.pdf' });
    await expect(guia).toBeVisible();
    await expect(legado).toBeVisible();
    await expect(legado.getByText('OA 4')).toBeVisible();
    await page.getByLabel('Curso', { exact: true }).selectOption('2b');
    await expect(guia).toHaveCount(0);
    await expect(legado).toBeVisible();
    await page.getByLabel('Curso', { exact: true }).selectOption('');
    await page.getByLabel('Buscar material').fill('OA 5');
    await expect(page.getByText(/^1\s*materiales? únicos? encontrados?/)).toBeVisible();
    await expect(legado).toHaveCount(0);

    await goTo(page, '1° Ciclo');
    await page.getByLabel('Elegir curso').selectOption('1b');
    await page.getByLabel('Elegir asignatura').selectOption('matematica');
    await expect(page.getByRole('heading', { name: '1° Básico · Matemática' })).toBeVisible();
    await page.getByRole('group', { name: 'Unidades' }).getByRole('button', { name: /^Todas/ }).click();
    await guia.getByRole('button', { name: 'Vista previa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Vista previa del material' });
    await expect(dialog.getByRole('heading', { name: 'Guía de fracciones' })).toBeVisible();
    await expect(dialog.getByText('Estimar cantidades hasta 20')).toBeVisible();
    await expect(dialog.locator('iframe')).toHaveAttribute('src', 'https://drive.google.com/file/d/archivo_banco_0001/preview');
    await expect(dialog.getByRole('link', { name: 'Abrir en Drive' })).toHaveAttribute('href', 'https://drive.google.com/file/d/archivo_banco_0001/view');
    await expect(dialog.getByRole('button', { name: 'Descargar' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Agregar a mi clase' }).click();
    await expect(dialog.getByRole('button', { name: 'En mi planificación' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cerrar' }).click();
    await expect(guia.getByRole('button', { name: 'En mi clase' })).toBeVisible();

    await goTo(page, 'Mi planificación');
    await expect(page.getByText('Guía de fracciones').first()).toBeVisible();
    await page.getByRole('button', { name: 'Llevar al Planificador' }).click();
    const llevar = page.getByRole('dialog', { name: 'Llevar al Planificador (1)' });
    await llevar.getByLabel('Planificación').selectOption({ label: 'Fracciones · 1° Básico' });
    await llevar.getByLabel('Clase', { exact: true }).selectOption({ label: 'Clase 1: Repartir en partes iguales' });
    await llevar.getByRole('button', { name: 'Agregar a la clase' }).click();
    await expect(page.getByText('Material agregado a la clase.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Editar unidad' })).toBeVisible();
    await expect(page.locator('.lesson-materials').getByRole('button', { name: 'Guía de fracciones' })).toBeVisible();
    const plan = backend.rows('DB_MATERIAL', 'unit_plannings').find((p) => p.id === 'upl_fracciones');
    expect((plan!.lessons as { material_ids: string[] }[])[0]!.material_ids).toEqual(['mat_guia']);
  });

  test('cobertura de OA: unidades con y sin material, verificador de privacidad y acceso al banco', async ({ page, login }) => {
    await login('docente');
    await goTo(page, 'Cobertura OA y privacidad');
    await expect(page.getByRole('heading', { name: 'Cobertura Curricular OA y Preparación de Material' })).toBeVisible();
    await expect(page.getByRole('meter', { name: 'Cobertura de 1° Ciclo' })).toBeVisible();
    await page.getByLabel('Curso', { exact: true }).selectOption({ label: '1° Básico' });
    const conMaterial = page.getByRole('button', { name: /^Copiar OA 5 de 1° Básico · Matemática Unidad \d+$/ });
    await expect(conMaterial).toHaveText('OA 5 (1)');
    await expect(page.getByRole('button', { name: /^Copiar OA 1 de 1° Básico · Matemática .*\(sin material\)$/ }).first()).toBeVisible();

    await page.getByRole('button', { name: /Verificador de Privacidad/ }).click();
    const run = `${['12', '345', '678'].join('.')}-5`;
    await page.getByLabel('Texto a verificar').fill(`Guía para Paula Prueba, RUN ${run}, con diagnóstico TEA.`);
    await page.getByRole('button', { name: 'Verificar texto' }).click();
    await expect(page.getByText('No lo suba todavía: se detectaron posibles datos personales.')).toBeVisible();
    await expect(page.getByText('RUN o RUT: 1 coincidencia')).toBeVisible();

    await page.locator('tr', { has: conMaterial }).getByRole('button', { name: /^Explorar/ }).click();
    await expect(page.getByRole('heading', { name: '1° Básico · Matemática' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Guía de fracciones' })).toBeVisible();
  });
});

test.describe('impresión y copias', () => {
  test('el docente pide copias desde el banco y UTP las atiende en la cola', async ({ page, login, backend }) => {
    await login('docente');
    await goTo(page, 'Buscador global');
    await page.getByRole('article', { name: 'Guía de fracciones' }).getByRole('button', { name: 'Vista previa' }).click();
    await page.getByRole('dialog', { name: 'Vista previa del material' }).getByRole('button', { name: 'Solicitar copias' }).click();
    const form = page.getByRole('region', { name: 'Datos de la solicitud' });
    await expect(form.getByText('Material del banco (1)')).toBeVisible();
    await form.getByLabel('Curso').selectOption('1° Básico A');
    await form.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(form.getByText('Entre 1 y 2000.')).toBeVisible();
    await form.getByLabel('Cantidad de copias').fill('32');
    await form.getByLabel('Caras').selectOption('una');
    await form.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.getByText('Solicitud enviada.')).toBeVisible();
    const fila = page.getByRole('row', { name: /Guía de fracciones/ });
    await expect(fila.getByText('Pendiente')).toBeVisible();
    await expect(page.getByRole('heading', { name: /Historial de solicitudes \(1\)/ })).toBeVisible();
    expect(backend.rows('DB_MATERIAL', 'copy_requests')[0]).toMatchObject({ material_id: 'mat_guia', recurso: 'Guía de fracciones', copias: 32, caras: 'una', curso: '1° Básico A', status: 'pendiente', author_id: 'usr_docente' });

    await page.getByRole('button', { name: 'Salir' }).click();
    await login('utp');
    await goTo(page, 'Enviar material a copiar');
    await expect(page.getByRole('tab', { name: /^Cola de impresión/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('status').filter({ hasText: '1 solicitud · 32 copias' })).toBeVisible();
    const cola = page.getByRole('row', { name: /Guía de fracciones/ });
    await expect(cola.getByText('Daniela Prueba')).toBeVisible();
    await cola.getByRole('button', { name: 'Tomar' }).click();
    await expect(cola.getByText('En proceso')).toBeVisible();
    await cola.getByRole('button', { name: 'Marcar lista' }).click();
    await expect(page.getByText('No hay solicitudes en esta lista.')).toBeVisible();
    await page.getByRole('button', { name: 'Listas' }).click();
    await expect(page.getByRole('row', { name: /Guía de fracciones/ }).getByText('Lista para retirar')).toBeVisible();
    expect(backend.rows('DB_MATERIAL', 'copy_requests')[0]).toMatchObject({ status: 'lista', handled_by: 'usr_utp', copias: 32 });
  });
});

test.describe('revisión de material por docente', () => {
  test('UTP revisa el material por docente, copia la pauta y registra el seguimiento; el docente no la ve', async ({ page, login, backend }) => {
    backend.seed('DB_MATERIAL', 'material_reviews', [
      { id: 'mrv_a', material_id: 'mat_guia', drive_id: 'archivo_banco_0001', name: 'Guía de fracciones', anio: 2026, ciclo: '1° Ciclo', curso: '1° Básico', asignatura: 'Matemática', tipo: 'Guía', teacher_ids: ['usr_docente'], teacher_names: [], severity: 'critico', categories: ['oa_numero_erroneo'], findings: [{ categoria: 'oa_numero_erroneo', severidad: 'critico', titulo: 'Declara el OA 5 pero trabaja el OA 9', evidencia: 'Encabezado de la guía' }], recomendacion: 'Ajustar el OA declarado', highlighted: [{ teacher_id: 'usr_docente', drive_id: 'copia_destacada_0001' }], source: 'auditoria', follow_up: 'pendiente' },
      { id: 'mrv_b', material_id: 'mat_legado', drive_id: 'archivo_legado_0001', name: 'Lectura comprensiva', anio: 2025, ciclo: '1° Ciclo', curso: '2° Básico', asignatura: 'Lenguaje y Comunicación', tipo: 'Lectura', teacher_ids: ['usr_docente'], teacher_names: [], severity: 'limpio', categories: [], findings: [], source: 'auditoria', follow_up: 'pendiente' },
    ]);
    await login('utp');
    await goTo(page, 'Revisión docente');
    await expect(page.getByRole('heading', { name: 'Revisión Exhaustiva de Material Docente — Coherencia OA y Calidad Técnica' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Resumen' }).getByText('1 (50%)')).toBeVisible();
    await page.getByRole('group', { name: 'Docentes' }).getByRole('button', { name: /^Daniela Prueba/ }).click();
    const detalle = page.getByRole('region', { name: 'Material de Daniela Prueba' });
    const guia = detalle.getByRole('article', { name: 'Guía de fracciones' });
    await expect(guia.getByText('Declara el OA 5 pero trabaja el OA 9')).toBeVisible();
    await expect(guia.getByText('N° de OA erróneo (MINEDUC)')).toBeVisible();
    await expect(guia.getByRole('link', { name: 'Destacado en Drive' })).toHaveAttribute('href', 'https://drive.google.com/file/d/copia_destacada_0001/view');
    // Por defecto solo los documentos con errores; «Todos los documentos» muestra también los limpios.
    await expect(detalle.getByRole('article', { name: 'Lectura comprensiva' })).toHaveCount(0);
    await page.getByLabel('Severidad').selectOption('');
    await expect(detalle.getByRole('article', { name: 'Lectura comprensiva' })).toBeVisible();
    await page.getByRole('button', { name: 'Copiar pauta de retroalimentación de Daniela Prueba' }).click();
    await expect(page.getByText(/Pauta de retroalimentación copiada|No se pudo copiar/)).toBeVisible();
    await guia.getByRole('combobox', { name: 'Seguimiento de Guía de fracciones' }).selectOption('conversado');
    await expect(page.getByText('Seguimiento guardado.')).toBeVisible();
    expect(backend.rows('DB_MATERIAL', 'material_reviews').find((r) => r.id === 'mrv_a')).toMatchObject({ follow_up: 'conversado', follow_by: 'usr_utp', severity: 'critico' });

    await page.getByRole('button', { name: 'Salir' }).click();
    await login('docente');
    await page.goto('./#/revision-material');
    await expect(page.getByRole('heading', { name: 'Página no disponible' })).toBeVisible();
  });
});

test.describe('trayectorias SIMCE', () => {
  test('malla interactiva, mapa de trayectorias con material del banco, escalera y subir de nivel', async ({ page, login }) => {
    await login('docente');
    await goTo(page, 'Trayectorias SIMCE');
    await expect(page.getByRole('heading', { name: 'Malla Interactiva de Progresión Curricular' })).toBeVisible();
    const malla = page.getByRole('list', { name: 'Malla curricular' });
    await expect(malla.getByRole('listitem', { name: '4° Básico' }).getByText('SIMCE 4° Básico')).toBeVisible();
    await malla.getByRole('listitem', { name: '3° Básico' }).getByRole('button').first().click();
    await expect(malla.locator('.mt-malla-oa.before').first()).toBeVisible();
    await expect(malla.locator('.mt-malla-oa.after').first()).toBeVisible();

    await page.getByRole('tab', { name: 'Mapa de Trayectorias' }).click();
    await page.getByRole('button', { name: /^M4-NUM-01 / }).click();
    const detalle = page.getByRole('region', { name: 'Estándar M4-NUM-01' });
    await expect(detalle.getByRole('heading', { name: 'Representación, comparación, orden y valor posicional' })).toBeVisible();
    const primero = detalle.locator('.mt-timeline-step', { hasText: '1° Básico' });
    const oa5 = primero.locator('.mt-route-oa').filter({ has: page.getByText('OA 5', { exact: true }) });
    await expect(oa5.getByText('1 rec.')).toBeVisible();
    await page.getByRole('tab', { name: /^Tramo inmediato/ }).click();
    await expect(primero).toHaveCount(0);
    await expect(detalle.locator('.mt-timeline-step', { hasText: '4° Básico' })).toBeVisible();
    await page.getByRole('tab', { name: /^Cobertura completa/ }).click();

    await page.getByRole('tab', { name: 'Escalera 2°B → 2°M' }).click();
    await page.getByRole('tab', { name: 'Lectura', exact: true }).click();
    await expect(page.getByRole('article', { name: /^Peldaño 1: SIMCE/ })).toBeVisible();
    await page.getByRole('article', { name: /^Peldaño 1: SIMCE/ }).getByRole('button', { name: /Mapa/ }).click();
    await expect(page.getByRole('heading', { name: 'Mapa de Trayectorias hacia cada SIMCE' })).toBeVisible();

    await page.getByRole('tab', { name: 'Subir de Nivel' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'estándares describen este salto' })).toBeVisible();
    await page.getByRole('button', { name: /Salto 1 · Nivelación/ }).click();
    await expect(page.getByRole('article').first()).toBeVisible();

    await page.getByRole('tab', { name: 'Mapa de Trayectorias' }).click();
    await page.getByRole('tab', { name: 'Matemática', exact: true }).click();
    await page.getByRole('button', { name: /^SIMCE 4° Básico/ }).click();
    await page.getByRole('button', { name: /^M4-NUM-01 / }).click();
    await oa5.getByRole('button', { name: 'Ver en el banco' }).click();
    await expect(page.getByRole('heading', { name: '1° Básico · Matemática' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Guía de fracciones' })).toBeVisible();
  });
});

test.describe('calendario de evaluaciones', () => {
  test('el docente agenda una evaluación con OA y se advierte la carga del día', async ({ page, login, backend }) => {
    const { today } = todayParts();
    // Primer día hábil del mes en curso (la cuadrícula es de lunes a viernes).
    const day = [...Array(7).keys()].map((i) => i + 1).find((d) => {
      const wd = new Date(`${today.slice(0, 8)}${String(d).padStart(2, '0')}T12:00:00Z`).getUTCDay();
      return wd >= 1 && wd <= 5;
    })!;
    const date = `${today.slice(0, 8)}${String(day).padStart(2, '0')}`;
    backend.seed('DB_LIBRO', 'evaluations', [
      { id: 'evl_lenguaje', date, course_id: 'crs_1a', asignatura: 'lenguaje-y-comunicacion', tipo: 'prueba', titulo: 'Comprensión lectora', author_id: 'usr_utp' },
      { id: 'evl_ciencias', date, course_id: 'crs_1a', asignatura: 'ciencias-naturales', tipo: 'trabajo', titulo: 'Maqueta de animales', author_id: 'usr_utp' },
    ]);
    await login('docente');
    await goTo(page, 'Calendario Evaluaciones');
    await page.getByRole('tab', { name: 'Calendario' }).click();
    await expect(page.getByRole('cell', { name: `${day}: 2 evaluaciones` })).toBeVisible();
    await expect(page.getByText(/Hay días con más de 2 evaluaciones sumativas/)).toHaveCount(0);

    await page.getByLabel('Fecha', { exact: true }).fill(date);
    await expect(page.getByText('Ese día el curso ya tiene 2 evaluaciones sumativas. Considere otra fecha.')).toBeVisible();
    await page.getByRole('combobox', { name: 'Asignatura', exact: true }).selectOption({ label: 'Matemática' });
    await page.getByLabel('Título / OA evaluado').fill('Prueba de números');
    await page.getByText(/^Vincular Objetivos de Aprendizaje/).click();
    await page.locator('.mt-eva-oas').getByRole('checkbox').first().check();
    await page.getByRole('button', { name: 'Agendar' }).click();
    await expect(page.getByText('Evaluación guardada.')).toBeVisible();
    await expect(page.getByRole('cell', { name: `${day}: 3 evaluaciones` })).toBeVisible();
    await expect(page.getByText(/Hay días con más de 2 evaluaciones sumativas/)).toBeVisible();
    const saved = backend.rows('DB_LIBRO', 'evaluations').find((e) => e.titulo === 'Prueba de números');
    expect(saved).toMatchObject({ date, course_id: 'crs_1a', asignatura: 'matematica', tipo: 'prueba', author_id: 'usr_docente' });
    expect(saved!.oas).toHaveLength(1);
    await page.getByRole('tab', { name: 'Lista' }).click();

    // La evaluación de otra persona se ve sin poder editarla.
    await page.getByRole('button', { name: 'Maqueta de animales', exact: true }).click();
    const ajena = page.getByRole('dialog', { name: 'Maqueta de animales' });
    await expect(ajena.getByText('Trabajo / proyecto')).toBeVisible();
    await expect(ajena.getByRole('button', { name: 'Guardar' })).toHaveCount(0);
  });
});

test.describe('dotación', () => {
  test('docentes y carga: estado SR/SEP, filtro, horas por docente y edición', async ({ page, login, backend }) => {
    await login('utp');
    await goTo(page, 'Docentes y carga');
    await expect(page.getByRole('heading', { name: 'Docentes y carga', exact: true })).toBeVisible();
    const ana = page.getByRole('row', { name: /Ana Prueba/ });
    await expect(ana.getByText('19 SR disp.')).toBeVisible();
    await expect(ana.getByText('6 SEP disp.')).toBeVisible();
    await expect(ana.getByRole('cell', { name: '1° Medio A' })).toBeVisible();
    await expect(page.getByRole('row', { name: /Bruno Ejemplo/ }).getByText('+3 SR sobre')).toBeVisible();

    await page.getByRole('button', { name: 'Sobre máx. SR' }).click();
    await expect(ana).toHaveCount(0);
    await page.getByRole('button', { name: 'Todos', exact: true }).click();

    await ana.getByRole('button', { name: /Asignaturas de Ana Prueba: 7 horas/ }).click();
    const pop = page.getByRole('dialog', { name: 'Asignaturas de Ana Prueba' });
    await expect(pop.getByText('Lenguaje')).toBeVisible();
    await pop.getByRole('button', { name: '+ Asignatura' }).click();
    const dlg = page.getByRole('dialog', { name: 'Nueva asignación' });
    await dlg.getByLabel('Asignatura').selectOption({ label: 'Inglés' });
    await dlg.getByLabel('Horas').fill('4');
    await dlg.getByRole('button', { name: '1° Medio B' }).click();
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Asignación guardada.')).toBeVisible();
    await expect(ana.getByRole('button', { name: /Asignaturas de Ana Prueba: 11 horas/ })).toBeVisible();
    expect(backend.rows('DB_CORE', 'staffing_assignments').find((a) => a.asignatura === 'ing')).toMatchObject({ anio: 2027, docente_id: 'stt_ana', tipo: 'SR', horas: 4, cursos: ['1MB'] });

    await ana.getByRole('button', { name: 'Ana Prueba', exact: true }).click();
    const ficha = page.getByRole('dialog', { name: 'Ficha del docente' });
    await ficha.getByLabel('SEP contrata').fill('8');
    await ficha.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Docente guardado.')).toBeVisible();
    await expect(ana.getByText('8 SEP disp.')).toBeVisible();
    expect(backend.rows('DB_CORE', 'staffing_teachers').find((t) => t.id === 'stt_ana')!.horas).toMatchObject({ sr_tit: 30, sep_cta: 8 });
  });

  test('el docente no ve la dotación', async ({ page, login }) => {
    await login('docente');
    await page.goto('./#/dotacion');
    await expect(page.getByRole('heading', { name: 'Página no disponible' })).toBeVisible();
  });
});

