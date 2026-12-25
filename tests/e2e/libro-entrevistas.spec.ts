/** Área «Entrevistas» del Libro: agenda, registro, firmadas, profesores jefes, metas, acuerdos, correos y reservadas. */
import { buildXlsx } from '../../apps/web/src/lib/xlsx';
import { expect, test, todayParts } from './fixtures';
import type { Backend } from './backend';

const mas = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
// Miércoles 12 de mayo de 2027, 10:00 en Chile: con fecha fija, el mes y los días hábiles no dependen de cuándo se corre.
const AHORA = Date.UTC(2027, 4, 12, 14);
const { today: HOY } = todayParts(new Date(AHORA));
test.use({ simulador: { now: AHORA } });

const cita = (id: string, d: Record<string, unknown> = {}) => ({ id, scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', event_id: null, kind: 'entrevista', text: 'Entrevista: Avance lector', motivo: 'Avance lector', with: 'Apoderado(a)', due_date: HOY, time: '15:30', responsible_id: 'usr_docente', responsible_name: 'Daniela Prueba', participantes: [], status: 'pendiente', history: [], ...d });
const entrevista = (id: string, d: Record<string, unknown> = {}) => ({ id, student_id: 'stu_1', course_id: 'crs_1a', date: '2027-04-05', area: 'docente', kind: 'entrevista', author_id: 'usr_docente', confidentiality: 'normal', status: 'registrado', summary: 'Se conversa sobre la lectura diaria.', details: { participantes: 'Apoderado', motivo: 'Lectura' }, flags: {}, ...d });
const acuerdo = (id: string, d: Record<string, unknown> = {}) => ({ id, scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', event_id: '', text: 'Leer quince minutos diarios', due_date: mas(HOY, -2), responsible_id: 'usr_docente', responsible_name: 'Daniela Prueba', status: 'pendiente', history: [], ...d });
const fila = (b: Backend, t: string, id: string) => b.rows('DB_LIBRO', t).find((r) => r.id === id);
const apoderado = (b: Backend) => {
  const st = b.rows('DB_CORE', 'students').find((s) => s.id === 'stu_1')!;
  b.edit('DB_CORE', 'students', 'stu_1', { ...st, contacto: { titular: { nombre: 'Marta Ficticia', email: 'marta@example.cl' } } });
};

test('agenda: citar con aviso de feriado, no asistió con nueva fecha y correo en borrador', async ({ page, login, backend }) => {
  apoderado(backend);
  backend.seed('DB_GESTION', 'calendar_events', [{ id: 'cal_f', date: '2027-05-21', title: 'Feriado: Glorias Navales', section: 'INFO' }]);
  backend.seed('DB_GESTION', 'class_suspensions', [{ id: 'sus_1', date_from: '2027-05-18', date_to: '2027-05-18', courses: ['crs_1a'], reason: 'Salida pedagógica', jornada: 'ambas' }]);
  backend.seed('DB_LIBRO', 'agreements', [cita('agr_ayer', { due_date: mas(HOY, -1), motivo: 'Convivencia' })]);
  await login('docente');
  await page.goto('/#/libro/entrevistas');
  await expect(page.getByRole('heading', { name: 'Mayo 2027' })).toBeVisible();
  await expect(page.getByRole('button', { name: /21 de mayo de 2027, Feriado: Glorias Navales/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /18 de mayo de 2027, cursos sin clases/ })).toBeVisible();

  await page.getByRole('button', { name: 'Agendar entrevista' }).click();
  const m = page.getByRole('dialog', { name: 'Agendar entrevista' });
  await m.getByLabel('Curso').selectOption('crs_1a');
  await m.getByLabel('Estudiante').selectOption('stu_2');
  await m.getByLabel('Fecha').fill('2027-05-21');
  await expect(m.getByText('Ese día no hay clases: Feriado: Glorias Navales.')).toBeVisible();
  await m.getByLabel('Fecha').fill(HOY);
  await m.getByLabel('Hora').fill('16:00');
  await m.getByLabel('Motivo').fill('Avance del semestre');
  await m.getByLabel('Funcionarios que también participan').selectOption('usr_utp');
  await m.getByRole('button', { name: 'Agendar', exact: true }).click();
  await expect(page.getByText('Entrevista agendada.')).toBeVisible();
  const dia = page.getByRole('region', { name: 'Entrevistas del día' });
  await expect(dia).toContainText('Avance del semestre');
  expect(backend.rows('DB_LIBRO', 'agreements').find((a) => a.motivo === 'Avance del semestre')).toMatchObject({ kind: 'entrevista', due_date: HOY, time: '16:00', participantes: ['usr_utp'], status: 'pendiente' });

  // La de ayer quedó sin cerrar: no asistió y se reagenda.
  await page.getByRole('button', { name: 'No asistió' }).last().click();
  const n = page.getByRole('dialog', { name: 'No asistió a la entrevista' });
  await n.getByLabel('Motivo u observación').fill('Avisó tarde');
  await n.getByLabel('Reagendar ahora').check();
  await n.getByLabel('Nueva fecha').fill(mas(HOY, 1));
  await n.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Inasistencia registrada y entrevista reagendada.')).toBeVisible();
  const vieja = fila(backend, 'agreements', 'agr_ayer')!;
  expect(vieja).toMatchObject({ status: 'no_cumplido', outcome: { asistio: false, motivo: 'Avisó tarde' } });
  const nueva = fila(backend, 'agreements', (vieja.outcome as { reagendada_a: string }).reagendada_a);
  expect(nueva).toMatchObject({ status: 'pendiente', due_date: mas(HOY, 1), time: '15:30', reagenda_de: 'agr_ayer' });

  await page.getByRole('button', { name: /^Jueves 13 de mayo de 2027/ }).click();
  await dia.getByRole('button', { name: 'Correo' }).click();
  const c = page.getByRole('dialog', { name: 'Correo al apoderado' });
  await expect(c.getByLabel('Plantilla')).toHaveValue('reagendamiento');
  await expect(c.getByLabel('Para')).toHaveValue('marta@example.cl');
  await expect(c.getByLabel('Mensaje')).toHaveValue(/Marta Ficticia[\s\S]*martes 11 de mayo[\s\S]*jueves 13 de mayo/);
  const url = new URL((await c.getByRole('link', { name: 'Abrir en Gmail' }).getAttribute('href'))!);
  expect([url.host, url.searchParams.get('to')]).toEqual(['mail.google.com', 'marta@example.cl']);
  expect(backend.mail.sent).toHaveLength(0);
});

test('desde la cita: resumen del estudiante, registro con acuerdos y ficha para firmar', async ({ page, login, backend }) => {
  apoderado(backend);
  backend.seed('DB_LIBRO', 'agreements', [cita('agr_c'), acuerdo('agr_v')]);
  backend.seed('DB_LIBRO', 'student_events', [entrevista('sev_a'), entrevista('sev_r', { author_id: 'usr_conv', area: 'convivencia', confidentiality: 'restricted', summary: 'Relato muy delicado', details: { motivo: 'Tema delicado' } })]);
  await login('docente');
  await page.goto('/#/libro/entrevistas');
  await page.getByRole('region', { name: 'Entrevistas del día' }).getByRole('link', { name: 'Registrar entrevista' }).click();
  const apoyo = page.getByRole('complementary', { name: 'Resumen del estudiante' });
  await expect(apoyo).toContainText('Leer quince minutos diarios');
  await expect(apoyo).toContainText('Se conversa sobre la lectura diaria.');
  await expect(apoyo).toContainText('1 registro reservado');
  await expect(page.getByText(/delicado/)).toHaveCount(0);

  const f = page.getByRole('region', { name: 'Datos de la entrevista' });
  await expect(f.getByLabel('Motivo')).toHaveValue('Avance lector');
  await expect(f.getByLabel('Nombre de quienes asistieron')).toHaveValue('Marta Ficticia');
  await f.getByRole('button', { name: 'Guardar entrevista' }).click();
  await expect(f.getByRole('alert')).toHaveText('Escriba lo conversado.');
  await f.getByLabel('Desarrollo').fill('La familia comenta avances en casa.');
  await f.getByRole('button', { name: 'Agregar acuerdo' }).click();
  await f.getByLabel('Acuerdo 1', { exact: true }).fill('Traer la libreta firmada');
  await f.getByLabel('Responsable 1').selectOption('apoderado');
  await f.getByLabel('Plazo 1').fill(mas(HOY, 7));
  await f.getByLabel('Agendar la próxima entrevista').check();
  await f.getByLabel('Próxima fecha').fill(mas(HOY, 30));
  await f.getByLabel('Próxima hora').fill('09:00');
  await f.getByRole('button', { name: 'Guardar entrevista' }).click();
  await expect(page.getByText('Entrevista registrada.')).toBeVisible();

  const hoja = page.locator('.print-doc');
  await expect(hoja).toContainText('La familia comenta avances en casa.');
  await expect(hoja).toContainText('Traer la libreta firmada');
  await expect(hoja.locator('.signatures')).toContainText('Marta Ficticia');
  const ev = backend.rows('DB_LIBRO', 'student_events').find((e) => e.summary === 'La familia comenta avances en casa.')!;
  expect(ev).toMatchObject({ kind: 'entrevista', author_id: 'usr_docente', date: HOY, entrevista: { cita_id: 'agr_c' }, details: { hora: '15:30', presentes: 'Marta Ficticia' } });
  expect(fila(backend, 'agreements', 'agr_c')).toMatchObject({ status: 'cumplido', event_id: ev.id });
  const otros = backend.rows('DB_LIBRO', 'agreements').filter((a) => !['agr_c', 'agr_v'].includes(a.id));
  expect(otros).toEqual(expect.arrayContaining([expect.objectContaining({ event_id: ev.id, external_party: 'apoderado', text: 'Traer la libreta firmada' }), expect.objectContaining({ kind: 'entrevista', due_date: mas(HOY, 30), status: 'pendiente' })]));

  await page.goto('/#/libro/entrevistas/ficha-en-blanco/stu_1');
  await expect(page.locator('.print-doc')).toContainText('Ficticia Uno Ana');
  await expect(page.locator('.ent-lineas').first()).toBeAttached();
});

test('copias firmadas: varias a la vez, asociadas a una entrevista existente y a una nueva', async ({ page, login, backend }) => {
  backend.seed('DB_LIBRO', 'student_events', [entrevista('sev_a', { confidentiality: 'area' })]);
  await login('docente');
  await page.goto('/#/libro/entrevistas/firmadas');
  const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') });
  await page.getByLabel(/Archivos \(PDF/).setInputFiles([pdf('uno.pdf'), pdf('dos.pdf')]);
  const uno = page.getByRole('group', { name: 'uno.pdf' });
  await uno.getByLabel('Curso').selectOption('crs_1a');
  await uno.getByLabel('Estudiante').selectOption('stu_1');
  await uno.getByLabel('Entrevista', { exact: true }).selectOption('sev_a');
  const dos = page.getByRole('group', { name: 'dos.pdf' });
  await dos.getByLabel('Curso').selectOption('crs_1a');
  await dos.getByLabel('Estudiante').selectOption('stu_2');
  await dos.getByLabel('Entrevista', { exact: true }).selectOption('nueva');
  await dos.getByLabel('Fecha de la entrevista').fill('2027-03-10');
  await dos.getByLabel('Quién entrevistó').selectOption('usr_utp');
  await dos.getByLabel('Motivo de la entrevista').fill('Inicio de año');
  await page.getByRole('button', { name: 'Guardar 2 de 2' }).click();
  await expect(page.getByText('2 copias firmadas guardadas.')).toBeVisible();
  const evid = backend.rows('DB_LIBRO', 'evidences');
  expect(evid).toHaveLength(2);
  expect(evid.find((e) => e.event_id === 'sev_a')).toMatchObject({ kind: 'entrevista_firmada', confidentiality: 'area', student_id: 'stu_1' });
  const nueva = backend.rows('DB_LIBRO', 'student_events').find((e) => e.student_id === 'stu_2')!;
  expect(nueva).toMatchObject({ date: '2027-03-10', entrevista: { realizada_por: 'usr_utp' }, details: { motivo: 'Inicio de año' } });
  expect(evid.some((e) => e.event_id === nueva.id)).toBe(true);
});

test('registro, metas y profesores jefes: suma plataforma y papel cargado desde Excel', async ({ page, login, backend }) => {
  backend.seed('DB_LIBRO', 'student_events', [entrevista('sev_a'), entrevista('sev_b', { author_id: 'usr_conv', area: 'convivencia', date: '2027-05-03' })]);
  await login('utp');
  await page.goto('/#/libro/entrevistas/metas');
  await page.getByRole('button', { name: 'Aplicar a los profesores jefes' }).click();
  await page.getByRole('button', { name: 'Guardar metas' }).click();
  await expect(page.getByText('Metas guardadas.')).toBeVisible();
  expect(backend.rows('DB_CORE', 'libro_config')[0]).toMatchObject({ id: 'lcf_metas_entrevistas', personas: { usr_docente: { por_estudiante: 1, alcance: 'jefatura' } } });

  await page.getByRole('tab', { name: 'Registro' }).click();
  await page.getByLabel('Periodo').selectOption('s1');
  await expect(page.getByRole('row', { name: /Daniela Prueba.*50 %.*1 de 2/ })).toBeVisible();
  await page.getByLabel('Perfil').selectOption('convivencia');
  await expect(page.getByRole('row', { name: /Camilo Prueba/ }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Detalle (1)' })).toBeVisible();

  await page.getByRole('tab', { name: 'Profesores jefes' }).click();
  await expect(page.getByRole('row', { name: /1° Básico A.*Daniela Prueba.*50 %/ })).toBeVisible();
  await page.getByRole('button', { name: 'Cargar conteo en papel' }).click();
  const m = page.getByRole('dialog', { name: 'Cargar conteo en papel' });
  const xlsx = buildXlsx([{ name: '1° Básico A', rows: [['Nombre', 'Entrevistas Realizadas', 'Observaciones'], ['FICTICIO DOS BRUNO', 3, '2=p.jefe, 1=i.general'], ['BRUNITO', 1, '1=p.jefe']] }]);
  await m.getByLabel('Archivo Excel (.xlsx)').setInputFiles({ name: 'papel.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(xlsx) });
  await expect(m.getByRole('row', { name: /FICTICIO DOS BRUNO/ })).toContainText('Profesor jefe 2, Inspectoría 1');
  await expect(m.getByText('1 fila con entrevistas no tiene estudiante y no se cargará.')).toBeVisible();
  await m.getByRole('button', { name: 'Guardar 1 curso' }).click();
  await expect(page.getByText('Conteo de 1 curso guardado.')).toBeVisible();
  expect(fila(backend, 'results', 'res_entprev_2027_crs_1a')).toMatchObject({ kind: 'entrevistas_previas', periodo: '2027', filas: [{ student_id: 'stu_2', conteos: { profesor_jefe: 2, inspectoria: 1 } }] });

  await page.getByRole('link', { name: '1° Básico A' }).click();
  await expect(page.getByText('2 de 2 con entrevista del profesor(a) jefe · faltan 0')).toBeVisible();
  await page.getByRole('button', { name: 'Editar conteo en papel' }).click();
  await page.getByLabel('Profesor jefe, Ficticio Dos Bruno').fill('0');
  await page.getByRole('button', { name: 'Guardar conteo' }).click();
  await expect(page.getByText('1 de 2 con entrevista del profesor(a) jefe · faltan 1')).toBeVisible();
});

test('aviso al entrar y acuerdos: no reaparece al cerrarlo; plazo, historial y cumplido', async ({ page, login, backend }) => {
  backend.seed('DB_LIBRO', 'agreements', [acuerdo('agr_v'), acuerdo('agr_s', { text: 'Enviar guías', due_date: mas(HOY, 3) }), acuerdo('agr_x', { text: 'De otra persona', responsible_id: 'usr_utp' })]);
  await login('docente');
  await page.goto('/#/libro');
  const aviso = page.getByRole('complementary', { name: 'Por atender' });
  await expect(aviso).toContainText('1 acuerdo vencido');
  await expect(aviso).toContainText('1 acuerdo vence en 7 días');
  await aviso.getByRole('button', { name: 'Cerrar aviso' }).click();
  await expect(aviso).toHaveCount(0);
  await page.goto('/#/cursos');
  await expect(page.getByRole('heading', { name: 'Cursos', level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Cursos', level: 1 })).toBeVisible();
  await expect(aviso).toHaveCount(0);

  await page.goto('/#/acuerdos');
  const vencidos = page.getByRole('region', { name: 'Vencidos' });
  await expect(vencidos).toContainText('Leer quince minutos diarios');
  await expect(page.getByText('De otra persona')).toHaveCount(0);
  await vencidos.getByRole('button', { name: 'Cambiar plazo' }).click();
  await vencidos.getByLabel('Nuevo plazo').fill(mas(HOY, 20));
  await vencidos.getByLabel('Motivo (opcional)').fill('Falta el informe');
  await vencidos.getByRole('button', { name: 'Guardar plazo' }).click();
  const despues = page.getByRole('region', { name: 'Más adelante' });
  await despues.getByText('Historial (1)').click();
  await expect(despues).toContainText('10-05-2027 → 01-06-2027 (Falta el informe)');
  await despues.getByRole('button', { name: 'Marcar como cumplido' }).click();
  await expect(page.getByText('Acuerdo cumplido.')).toBeVisible();
  expect(fila(backend, 'agreements', 'agr_v')).toMatchObject({ status: 'cumplido', due_date: mas(HOY, 20), cerrado_el: HOY });
});

test('entrevista reservada: se pide acceso y quien la registró lo concede', async ({ page, login, backend }) => {
  backend.seed('DB_LIBRO', 'student_events', [entrevista('sev_r', { confidentiality: 'restricted', summary: 'Relato privado de la familia' })]);
  await login('utp');
  await page.goto('/#/estudiantes/stu_1');
  await page.getByRole('tab', { name: 'Entrevistas' }).click();
  await expect(page.getByText('Entrevista reservada')).toBeVisible();
  await expect(page.getByText('Relato privado')).toHaveCount(0);
  await page.getByRole('button', { name: 'Pedir acceso' }).click();
  await page.getByLabel('Por qué necesita leerla').fill('Preparo la reunión con la familia');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText(/Quien registró la verá/)).toBeVisible();

  await page.getByRole('button', { name: 'Salir' }).click();
  await login('docente');
  await page.goto('/#/libro');
  await page.getByRole('link', { name: '1 solicitud para leer una entrevista reservada' }).click();
  await expect(page.getByText('Motivo: Preparo la reunión con la familia')).toBeVisible();
  await page.getByRole('button', { name: 'Dar acceso' }).click();
  await expect(page.getByText('Acceso concedido.')).toBeVisible();
  expect(fila(backend, 'student_events', 'sev_r')).toMatchObject({ shared_with: ['usr_utp'], access_requests: [{ user_id: 'usr_utp', estado: 'compartida' }] });

  await page.getByRole('button', { name: 'Salir' }).click();
  await login('utp');
  await page.goto('/#/libro/entrevistas/ficha/sev_r');
  await expect(page.locator('.print-doc')).toContainText('Relato privado de la familia');
});

test('plantillas de correo con vista previa; las pantallas caben en su ancho', async ({ page, login, backend }) => {
  backend.seed('DB_LIBRO', 'agreements', [cita('agr_c'), acuerdo('agr_v')]);
  backend.seed('DB_LIBRO', 'student_events', [entrevista('sev_a')]);
  await login('utp');
  await page.goto('/#/libro/entrevistas/correos');
  await page.getByLabel('Texto').fill('Hola {APODERADO}: le esperamos por {ESTUDIANTE}. {TELEFONO}');
  await expect(page.getByRole('region', { name: 'Vista previa' })).toContainText('Hola Marta Ejemplo: le esperamos por Pedro Ejemplo Prueba.');
  await expect(page.getByText('No existe: {TELEFONO}.')).toBeVisible();
  await page.getByLabel('Texto').fill('Hola {APODERADO}: le esperamos por {ESTUDIANTE}.');
  await page.getByRole('button', { name: 'Guardar plantillas' }).click();
  await expect(page.getByText('Plantillas guardadas.')).toBeVisible();
  expect(backend.rows('DB_CORE', 'libro_config')[0]).toMatchObject({ clave: 'plantillas_correos', plantillas: { citacion: { texto: 'Hola {APODERADO}: le esperamos por {ESTUDIANTE}.' } } });

  for (const r of ['', '/registro', '/jefes', '/jefes/crs_1a', '/firmadas', '/acuerdos', '/solicitudes', '/metas', '/correos', '/registrar/stu_1', '/ficha/sev_a', '/historial/stu_1']) {
    await page.goto(`/#/libro/entrevistas${r}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Actualizando…')).toHaveCount(0);
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sobra, `desborde en ${r || 'agenda'}`).toBeLessThanOrEqual(1);
  }
});
