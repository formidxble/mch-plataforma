/** Lógica del área de entrevistas (apps/web/src/lib/libroEntrevistas.ts). Datos inventados. */
import { describe, expect, it } from 'vitest';
import * as L from '../../apps/web/src/lib/libroEntrevistas';
import { opsEditarEvento, TIPO } from '../../apps/web/src/lib/libroRegistro';
import type { MutateOp, Rec } from '../../apps/web/src/lib/sync';
import { buildXlsx } from '../../apps/web/src/lib/xlsx';
import { leerXlsx } from '../../apps/web/src/lib/xlsxLeer';

const HOY = '2026-05-12';
let n = 0;
const makeId = (p: string) => `${p}${++n}`;
const rec = (id: string, d: Record<string, unknown> = {}, rev = 1): Rec => ({ id, rev, ...d });
const de = (op: MutateOp, rev = 2) => rec(op.id, op.data, rev);
const map = (l: Rec[]) => new Map(l.map((x) => [x.id, x]));

const courses = [rec('crs_1a', { name: '1° Básico A', profesor_jefe_id: 'usr_jefe' }), rec('crs_2m', { name: '2° Medio B', profesor_jefe_id: 'usr_x' })];
const users = [rec('usr_jefe', { nombres: 'Julia', apellidos: 'Prueba', role: 'docente', assigned_courses: ['crs_1a', 'crs_2m'] }), rec('usr_psi', { nombres: 'Pía', apellidos: 'Prueba', role: 'pie', cargo: 'Psicóloga' }), rec('usr_utp', { role: 'directivo_utp' })];
const students = [
  rec('stu_1', { nombres: 'Ana María', apellido_paterno: 'Ficticia', apellido_materno: 'Uno', course_id: 'crs_1a', contacto: { titular: { nombre: 'Marta Ficticia', email: 'marta@example.cl' } } }),
  rec('stu_2', { nombres: 'Bruno', apellido_paterno: 'Ficticio', apellido_materno: 'Dos', course_id: 'crs_1a' }),
  rec('stu_3', { nombres: 'Carla', apellido_paterno: 'Ficticia', apellido_materno: 'Tres', course_id: 'crs_2m' }),
];
const dir = { users: map(users), courses: map(courses) };
const ent = (id: string, d: Record<string, unknown> = {}) => rec(id, { kind: 'entrevista', student_id: 'stu_1', course_id: 'crs_1a', date: '2026-04-10', area: 'docente', author_id: 'usr_jefe', confidentiality: 'normal', status: 'registrado', details: { motivo: 'Avance' }, ...d });
const cita = (id: string, d: Record<string, unknown> = {}) => rec(id, { kind: 'entrevista', scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', due_date: HOY, time: '10:00', motivo: 'Avance', with: 'Apoderado(a)', responsible_id: 'usr_jefe', participantes: [], status: 'pendiente', history: [], ...d });

describe('agenda', () => {
  it('no asistió y se reagenda: cierra la cita y crea la nueva enlazada', () => {
    const ops = L.opsNoAsistio(cita('agr_a', { due_date: '2026-05-11' }), { motivo: 'No avisó', nueva: { date: '2026-05-20', time: '09:30' } }, 'usr_jefe', 5, makeId);
    const [vieja, nueva] = ops.map((o) => de(o));
    expect(vieja).toMatchObject({ status: 'no_cumplido', outcome: { asistio: false, motivo: 'No avisó', reagendada_a: nueva!.id }, history: [{ by: 'usr_jefe', from: 'pendiente', to: 'no_cumplido' }] });
    expect(nueva).toMatchObject({ status: 'pendiente', due_date: '2026-05-20', time: '09:30', reagenda_de: 'agr_a', history: [] });
    expect(nueva).not.toHaveProperty('outcome');
    expect(ops[1]!.data).not.toHaveProperty('rev');
    expect(L.estadoCita(vieja!, HOY)).toBe('no_asistio');
    expect(L.puedeReabrirCita(vieja!)).toBe(false);
    expect(L.plantillaPara(vieja!, [], HOY)).toBe('no_asistencia');
    expect(L.plantillaPara(nueva!, [vieja!, nueva!], HOY)).toBe('reagendamiento');
    expect(L.fechaAnterior(nueva!, [vieja!])).toBe('2026-05-11');
  });

  it('estados: agendada, por cerrar, cancelada; cambiar la fecha deja historial', () => {
    expect(L.estadoCita(cita('a'), HOY)).toBe('agendada');
    expect(L.estadoCita(cita('a', { due_date: '2026-05-01' }), HOY)).toBe('por_cerrar');
    const cancelada = de(L.opCancelarCita(cita('a'), 'Se resolvió por teléfono', 'usr_jefe', 1));
    expect(L.estadoCita(cancelada, HOY)).toBe('cancelada');
    expect(de(L.opReabrirCita(cancelada, 'usr_jefe', 2))).toMatchObject({ status: 'pendiente', outcome: null });
    const base = { time: '10:00', motivo: 'Avance', with: 'Apoderado(a)', participantes: ['usr_utp', 'usr_jefe'] };
    expect(de(L.opEditarCita(cita('a'), { ...base, date: HOY }, 'usr_jefe', 1))).toMatchObject({ participantes: ['usr_utp'], history: [] });
    const movida = de(L.opEditarCita(cita('a'), { ...base, date: '2026-05-14' }, 'usr_jefe', 1));
    expect(L.fechaAnterior(movida, [])).toBe(HOY);
    expect(L.historialAcuerdo(movida, dir.users)[0]).toMatchObject({ quien: 'Julia Prueba', texto: 'Cambió la fecha: 12-05-2026 10:00 → 14-05-2026 10:00' });
  });

  it('avisa feriados, cursos sin clases y citas muy cercanas', () => {
    const cal = { events: [rec('c1', { date: '2026-05-21', title: 'Feriado: Glorias Navales' })], suspensions: [rec('s1', { date_from: '2026-05-13', date_to: '2026-05-14', courses: ['crs_1a'], reason: 'Salida pedagógica' })] };
    expect(L.avisosDia('2026-05-21', cal)).toEqual([{ tipo: 'feriado', label: 'Feriado: Glorias Navales', courseIds: [] }]);
    expect(L.avisosDia('2026-05-14', cal)).toEqual([{ tipo: 'suspension', label: 'Salida pedagógica', courseIds: ['crs_1a'] }]);
    expect(L.avisosDia('2026-05-16', cal)[0]!.tipo).toBe('fin_de_semana');
    expect(L.avisosDia(HOY, cal)).toEqual([]);
    const otras = [cita('a'), cita('b', { time: '12:00' }), cita('c', { status: 'cumplido' }), cita('d', { scope_id: 'stu_2', responsible_id: 'usr_utp' })];
    expect(L.citasCercanas(otras, { date: HOY, time: '10:20', studentId: 'stu_3', personas: ['usr_jefe'] }).map((x) => x.id)).toEqual(['a']);
    expect(L.citasCercanas(otras, { id: 'a', date: HOY, time: '10:20', studentId: 'stu_1', personas: ['usr_jefe'] })).toEqual([]);
  });
});

const input = (d: Partial<L.EntrevistaInput> = {}): L.EntrevistaInput => ({ student: { id: 'stu_1', courseId: 'crs_1a' }, area: 'docente', date: HOY, hora: '10:05', lugar: 'Sala 3', con: 'Apoderado', presentes: 'Marta Ficticia', apoyo: ['usr_utp'], motivo: 'Avance', desarrollo: 'Se revisa el semestre.', nivel: 'normal', sharedWith: [], seguimiento: false, acuerdos: [], proxima: null, ...d });
const ctx = { responsables: new Map([['usr_jefe', 'Julia Prueba'], ['usr_utp', 'Ulises Prueba']]), userId: 'usr_jefe', userName: 'Julia Prueba', now: 9 };

describe('registrar la entrevista', () => {
  it('desde la cita: un solo envío con registro, acuerdos, cita cumplida y próxima entrevista', () => {
    const ops = L.opsEntrevista(
      input({
        acuerdos: [
          { texto: 'Revisar agenda', quien: 'apoderado', responsableId: 'usr_jefe', plazo: '2026-05-20' },
          { texto: ' ', quien: 'funcionario', responsableId: '', plazo: '' },
          { texto: 'Enviar guías', quien: 'funcionario', responsableId: 'usr_utp', plazo: '' },
        ],
        proxima: { date: '2026-06-10', time: '10:00', motivo: 'Revisar acuerdos' },
      }),
      { ...ctx, cita: cita('agr_a') },
      makeId,
    );
    expect(ops.map((o) => o.table)).toEqual(['student_events', 'agreements', 'agreements', 'agreements', 'agreements']);
    const [ev, a1, a2, c, prox] = ops;
    expect(ev!.data).toMatchObject({ kind: 'entrevista', summary: 'Se revisa el semestre.', details: { participantes: 'Apoderado', motivo: 'Avance', hora: '10:05', lugar: 'Sala 3', presentes: 'Marta Ficticia', acompanan: 'Ulises Prueba' }, entrevista: { apoyo: ['usr_utp'], cita_id: 'agr_a' }, flags: { tiene_acuerdos: true } });
    expect(ev!.data).not.toHaveProperty('shared_with');
    expect(a1!.data).toMatchObject({ event_id: ev!.id, responsible_id: '', responsible_name: 'Apoderado(a)', external_party: 'apoderado' });
    expect(a2!.data).toMatchObject({ responsible_id: 'usr_utp', responsible_name: 'Ulises Prueba' });
    expect(c).toMatchObject({ id: 'agr_a', expectedRev: 1, data: { status: 'cumplido', event_id: ev!.id } });
    expect(prox!.data).toMatchObject({ kind: 'entrevista', due_date: '2026-06-10', status: 'pendiente', responsible_id: 'usr_jefe', participantes: ['usr_utp'] });
  });

  it('reservada: quien acompañó la ve; editarla en nivel «Área» no quita los accesos dados', () => {
    expect(L.opsEntrevista(input({ nivel: 'restricted', sharedWith: ['usr_psi'] }), ctx, makeId)[0]!.data).toMatchObject({ confidentiality: 'restricted', shared_with: ['usr_psi', 'usr_utp'] });
    const ev = de(L.opsEntrevista(input({ nivel: 'area' }), ctx, makeId)[0]!);
    expect(ev.shared_with).toEqual(['usr_utp']);
    const editar = (nivel: 'area' | 'normal') => opsEditarEvento(ev, { tipo: TIPO.entrevista, date: HOY, values: { participantes: 'Apoderado', motivo: 'Avance', desarrollo: 'Corregido' }, nivel, sharedWith: [], acuerdos: [], responsables: new Map(), userId: 'usr_jefe', userName: '' }, makeId)[0]!.data!;
    expect(editar('area')).toMatchObject({ shared_with: ['usr_utp'], entrevista: { apoyo: ['usr_utp'] }, details: { hora: '10:05' } });
    expect(editar('normal')).not.toHaveProperty('shared_with');
  });

  it('el panel de apoyo cuenta lo reservado sin mostrarlo, tampoco sus acuerdos', () => {
    const a = L.apoyoEntrevista('stu_1', {
      events: [ent('e1'), rec('e2', { kind: 'entrevista', student_id: 'stu_1', date: HOY, restricted: true, confidentiality: 'restricted' }), ent('e3', { kind: 'anotacion', summary: 'Ayuda' }), ent('e4', { status: 'anulado' }), ent('e5', { student_id: 'stu_2' })],
      agreements: [rec('a1', { scope_id: 'stu_1', status: 'pendiente', event_id: 'e1', due_date: HOY }), rec('a2', { scope_id: 'stu_1', status: 'pendiente', event_id: 'e2', text: 'secreto' }), rec('a3', { scope_id: 'stu_1', status: 'cumplido' }), cita('a4')],
      plans: [rec('p1', { scope_id: 'stu_1', status: 'activo' }), rec('p2', { scope_id: 'stu_2' })],
      grades: [rec('g1', { student_id: 'stu_1', period: '2026-1', promedio_general: '5,1', asignaturas: [{ nombre: 'Lenguaje', final: '3,8' }, { nombre: 'Artes', final: 6.5 }] })],
      attendance: [],
    });
    expect(a.entrevistas.map((x) => x.id)).toEqual(['e1']);
    expect(a.anotaciones.map((x) => x.id)).toEqual(['e3']);
    expect(a.acuerdos.map((x) => x.id)).toEqual(['a1']);
    expect(a).toMatchObject({ reservados: 1, promedio: '5,1', notas: [{ asignatura: 'Lenguaje', final: '3,8', baja: true }, { asignatura: 'Artes', final: '6.5', baja: false }] });
    expect(a.planes).toHaveLength(1);
  });
});

describe('registro, profesores jefes y papel', () => {
  const events = [
    ent('e1'),
    ent('e2', { date: '2026-08-03' }),
    ent('e3', { student_id: 'stu_2', author_id: 'usr_psi', area: 'pie' }),
    rec('e4', { kind: 'entrevista', student_id: 'stu_2', course_id: 'crs_1a', date: '2026-04-02', area: 'docente', restricted: true, confidentiality: 'restricted' }),
    ent('e5', { student_id: 'stu_2', author_id: 'usr_utp', area: 'utp', entrevista: { realizada_por: 'usr_jefe' }, date: '2026-09-01' }),
    ent('e6', { status: 'anulado' }),
  ];
  const agreements = [cita('a1', { status: 'no_cumplido', due_date: '2026-04-20', outcome: { asistio: false } }), cita('a2', { status: 'no_cumplido', due_date: '2026-04-21', outcome: { cancelada: true } })];
  const filas = (p = 'anio') => L.filasRegistro(events, agreements, dir, L.rangoPeriodo(2026, p));

  it('atribuye cada entrevista y separa por periodo, sin inventar autor en lo reservado', () => {
    const f = new Map(filas().map((x) => [x.id, x]));
    expect([...f.keys()].sort()).toEqual(['a1', 'e1', 'e2', 'e3', 'e4', 'e5']);
    expect(f.get('e1')!.estamento).toBe('profesor_jefe');
    expect(f.get('e3')!.estamento).toBe('psicologia');
    expect(f.get('e4')).toMatchObject({ estamento: 'otro', userId: '', reservada: true, motivo: '' });
    expect(f.get('e5')).toMatchObject({ userId: 'usr_jefe', estamento: 'profesor_jefe' });
    expect(filas('s2').map((x) => x.id)).toEqual(['e5', 'e2']);
    expect(filas('04').map((x) => x.id)).toEqual(['a1', 'e1', 'e3', 'e4']);
    expect(L.resumenPersonas(filas())).toEqual([
      { userId: 'usr_jefe', realizadas: 3, noAsistio: 1, estudiantes: 2, ultima: '2026-09-01' },
      { userId: 'usr_psi', realizadas: 1, noAsistio: 0, estudiantes: 1, ultima: '2026-04-10' },
      { userId: '', realizadas: 1, noAsistio: 0, estudiantes: 1, ultima: '2026-04-02' },
    ]);
  });

  it('profesores jefes: suma plataforma y papel, y dice a quién falta', () => {
    const recs = L.papelPorCurso([rec('r1', { kind: 'entrevistas_previas', course_id: 'crs_1a', periodo: '2026', filas: [{ student_id: 'stu_1', conteos: { profesor_jefe: 9 } }] }, 1), rec('r2', { kind: 'entrevistas_previas', course_id: 'crs_1a', periodo: '2026', filas: [{ student_id: 'stu_1', conteos: { profesor_jefe: 2, inspectoria: 1 } }] }, 5), rec('r3', { kind: 'entrevistas_previas', course_id: 'crs_1a', periodo: '2025', filas: [] }, 9)], 2026);
    expect(recs.get('crs_1a')!.id).toBe('r2');
    const papel = L.conteosPapel(recs.values());
    const nueva = rec('stu_9', { course_id: 'crs_1a', nombres: 'Dina' });
    const i = L.informeJefe([students[0]!, students[1]!, nueva], filas(), papel);
    expect(i).toMatchObject({ entrevistados: 2, total: 5 });
    expect(i.faltan.map((x) => x.id)).toEqual(['stu_9']);
    expect(i.filas[0]).toMatchObject({ jefe: 4, otros: 1, noAsistio: 1, ultima: '2026-08-03' });
    expect(i.filas[1]).toMatchObject({ jefe: 1, otros: 2, porConfirmar: 1 });
  });

  it('datos migrados: quién entrevistó, su cargo, la planilla y la copia firmada', () => {
    const migrada = (id: string, extra: Record<string, unknown>) => ent(id, { area: 'convivencia', author_id: 'usr_x', origen: 'v1', ...extra });
    const l = L.filasRegistro(
      [
        migrada('m1', { details: { profesional: 'Psicólogo/a / Dupla: Nombre Inventado' } }),
        migrada('m2', { details: { profesional: 'Encargado/a Convivencia' } }),
        migrada('m3', { professional_id: 'usr_jefe', details: { profesional: 'Trabajador/a Social' } }),
        migrada('m4', { details: { estado_agenda: 'agendada' } }),
      ],
      [],
      dir,
      L.rangoPeriodo(2026, 'anio'),
    );
    expect(Object.fromEntries(l.map((x) => [x.id, x.estamento]))).toEqual({ m1: 'psicologia', m2: 'convivencia', m3: 'profesor_jefe' });
    const prev = rec('res_1', { filas: [{ student_id: 'stu_1', conteos: { pie: 1 }, total: 1, obs: '1=pie' }, { student_id: 'stu_2', total: 0, obs: 'No asiste' }] });
    expect(L.conteosPapel([prev]).get('stu_2')).toEqual({});
    expect(L.opPapel(prev, 'crs_1a', 2026, [{ student_id: 'stu_1', conteos: { pie: 2 } }, { student_id: 'stu_2', conteos: {} }], 'manual').data!.filas).toEqual([
      { student_id: 'stu_1', conteos: { pie: 2 }, total: 2, obs: '1=pie' },
      { student_id: 'stu_2', conteos: {}, total: 0, obs: 'No asiste' },
    ]);
    expect(L.firmadasPorEntrevista([rec('ev_1', { kind: 'Ficha de entrevista firmada', event_id: 'm1' })]).has('m1')).toBe(true);
    const config = [rec(L.METAS_ID, { por_semestre: 2, personas: { usr_jefe: { alcance: 'jefatura' } } })];
    expect(L.metaGeneral(config)).toBe(2);
    expect(L.metasDe(config).usr_jefe!.por_estudiante).toBe(2);
  });

  it('metas: el año exige el doble y cada estudiante aporta hasta su meta', () => {
    const metas = L.metasDe([rec(L.METAS_ID, { personas: { usr_jefe: { por_estudiante: 1, alcance: 'jefatura' }, usr_utp: { por_estudiante: 0 } } })]);
    expect(metas).toEqual({ usr_jefe: { por_estudiante: 1, alcance: 'jefatura' } });
    const papel = new Map<string, L.Conteos>([['stu_2', { profesor_jefe: 5 }]]);
    const base = { papel, students, courses, users: dir.users };
    expect(L.avanceMeta('usr_jefe', metas.usr_jefe!, { ...base, periodo: 's1', filas: filas('s1') })).toEqual({ estudiantes: 2, meta: 2, hechas: 1, completos: 1, pct: 50 });
    expect(L.avanceMeta('usr_jefe', metas.usr_jefe!, { ...base, periodo: 'anio', filas: filas() })).toEqual({ estudiantes: 2, meta: 4, hechas: 4, completos: 2, pct: 100 });
    expect(L.avanceMeta('usr_jefe', { por_estudiante: 1, alcance: 'asignados' }, { ...base, periodo: 's1', filas: [] }).estudiantes).toBe(3);
  });

  it('Excel: plantilla propia de ida y vuelta, y planilla anterior con observaciones', async () => {
    const conteos = new Map<string, L.Conteos>([['stu_1', { profesor_jefe: 2, pie: 1 }]]);
    const bytes = buildXlsx([
      { name: '1° Básico A', rows: L.hojaPapel(students.slice(0, 2), conteos) },
      { name: 'Hoja2', rows: [['Curso', '2 medio B'], ['N°', 'Nombre', 'Entrevistas Realizadas', '%', 'Observaciones'], [1, 'FICTICIA TRES CARLA', 4, 50, '2=p.jefe,1=i.general'], [2, 'NADIE CONOCIDO', 1, 0, ''], ['', 'Total', 5]] },
    ]);
    const [a, b] = L.importarPapel(await leerXlsx(bytes), courses, students);
    expect(a).toMatchObject({ courseId: 'crs_1a', filas: [{ studentId: 'stu_1', conteos: { profesor_jefe: 2, pie: 1 }, aviso: '' }, { studentId: 'stu_2', conteos: {} }] });
    expect(b!.courseId).toBe('crs_2m');
    expect(b!.filas).toEqual([
      { nombre: 'FICTICIA TRES CARLA', studentId: 'stu_3', conteos: { profesor_jefe: 2, inspectoria: 1, otro: 1 }, aviso: '1 sin indicar con quién: quedó en «Otro».' },
      { nombre: 'NADIE CONOCIDO', studentId: '', conteos: { otro: 1 }, aviso: '1 sin indicar con quién: quedó en «Otro».' },
    ]);
    expect(L.buscarPorNombre('Ficticia Ana', students)).toBe('stu_1');
    expect(L.buscarPorNombre('Ficticia', students)).toBe('');
    expect(L.opPapel(undefined, 'crs_1a', 2026, [{ student_id: 'stu_1', conteos: { pie: 1 } }, { student_id: 'stu_2', conteos: {} }], 'manual')).toMatchObject({ id: 'res_entprev_2026_crs_1a', expectedRev: 0, data: { filas: [{ student_id: 'stu_1' }] } });
  });
});

describe('correos', () => {
  it('usa la plantilla del colegio, rellena los marcadores y arma el borrador sin enviar', () => {
    const p = L.plantillasDe([rec(L.PLANTILLAS_ID, { plantillas: { citacion: { asunto: 'Cita {ESTUDIANTE}', texto: 'Hola {APODERADO}, {FECHA} {HORA} & {NADA}' } } })]);
    expect(p.no_asistencia).toMatchObject({ asunto: L.PLANTILLAS.no_asistencia.asunto });
    expect(L.marcadoresDesconocidos(p.citacion)).toEqual(['NADA']);
    const m = L.rellenar(p.citacion, L.valoresCorreo({ student: students[0], curso: '1° Básico A', cita: cita('a'), funcionario: 'Julia Prueba' }));
    expect(m).toEqual({ asunto: 'Cita Ana María Ficticia Uno', texto: 'Hola Marta Ficticia, martes 12 de mayo de 2026 10:00 & {NADA}' });
    const url = new URL(L.enlaceGmail(L.apoderadoDe(students[0]).correo, m));
    expect([url.searchParams.get('to'), url.searchParams.get('su'), url.searchParams.get('body')]).toEqual(['marta@example.cl', m.asunto, m.texto]);
    expect(L.apoderadoDe(rec('x', { contacto: { titular: { email: 'a@example.cl?bcc=b@example.cl' } } })).correo).toBe('');
  });

  it('ninguna plantilla original usa marcadores inexistentes', () => {
    for (const id of L.PLANTILLA_IDS) expect(L.marcadoresDesconocidos(L.PLANTILLAS[id])).toEqual([]);
  });
});

describe('acuerdos, solicitudes y aviso', () => {
  const acu = (id: string, d: Record<string, unknown>) => rec(id, { scope_id: 'stu_1', status: 'pendiente', responsible_id: 'usr_jefe', text: 'x', ...d });
  it('agrupa por plazo, deja historial y oculta el texto nacido de un registro reservado', () => {
    expect(['2026-05-11', HOY, '2026-05-19', '2026-05-20', ''].map((d) => L.grupoAcuerdo(acu('a', { due_date: d }), HOY))).toEqual(['vencidos', 'semana', 'semana', 'proximos', 'sin_plazo']);
    const c = de(L.opEstadoAcuerdo(acu('a', {}), 'cumplido', 'usr_jefe', 1, HOY));
    expect(c).toMatchObject({ status: 'cumplido', cerrado_el: HOY });
    expect(L.grupoAcuerdo(c, HOY)).toBe('cerrados');
    const r = de(L.opReprogramar(acu('a', { due_date: HOY }), '2026-06-01', 'Falta el informe', 'usr_jefe', 2));
    expect(L.historialAcuerdo(r, dir.users)[0]!.texto).toBe('Cambió la fecha: 12-05-2026 → 01-06-2026 (Falta el informe)');
    const res = L.eventosReservados([rec('e1', { restricted: true }), rec('e2', {})]);
    expect(L.acuerdoReservado(acu('a', { event_id: 'e1' }), res, 'usr_utp')).toBe(true);
    expect(L.acuerdoReservado(acu('a', { event_id: 'e1' }), res, 'usr_jefe')).toBe(false);
  });

  it('el aviso junta solo lo propio', () => {
    const events = [ent('e1', { access_requests: [{ user_id: 'usr_utp', motivo: 'm', at: 3, estado: 'pendiente' }, { user_id: 'usr_psi', motivo: 'm', at: 5, estado: 'rechazada' }] }), ent('e2', { author_id: 'usr_x', access_requests: [{ user_id: 'usr_psi', estado: 'pendiente' }] })];
    const list = [acu('a', { due_date: '2026-05-01' }), acu('b', { due_date: '2026-05-15' }), acu('c', { due_date: '2026-05-01', responsible_id: 'usr_utp' }), cita('d'), cita('e', { due_date: '2026-05-02', responsible_id: 'usr_utp', participantes: ['usr_jefe'] })];
    const a = L.avisoEntrada(list, events, 'usr_jefe', HOY);
    expect([a.vencidos, a.porVencer, a.citasHoy, a.citasPorCerrar].map((x) => x.map((y) => y.id))).toEqual([['a'], ['b'], ['d'], ['e']]);
    expect(a.solicitudes).toBe(1);
    expect(L.solicitudesDe(events).map((x) => x.userId)).toEqual(['usr_utp', 'usr_psi', 'usr_psi']);
    expect(L.hayAviso(L.avisoEntrada([], [], 'usr_jefe', HOY))).toBe(false);
  });

  it('la copia firmada hereda curso, área y reserva', () => {
    const d = L.firmadaData({ id: 'e1', data: ent('e1', { confidentiality: 'area', shared_with: ['usr_utp'] }) }, { name: 'a.pdf', type: '' }, 'ev_1');
    expect(d).toMatchObject({ event_id: 'e1', course_id: 'crs_1a', area: 'docente', confidentiality: 'area', shared_with: ['usr_utp'], mimeType: 'application/pdf', kind: L.FIRMADA });
    expect(L.firmadasPorEntrevista([rec('ev_1', d)]).get('e1')).toHaveLength(1);
  });
});
