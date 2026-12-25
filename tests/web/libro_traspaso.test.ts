import { describe, expect, it } from 'vitest';
import {
  asignables, avanceDe, avancePersonas, calzarEstudiantes, comoNuevo, composicion, conclusionDesdeSecciones, cursosDeOrigen, cursosNuevos, esCierre, estadoDe, estudiantesDe, faltaPara, filasCurso, filasDe, guiaDe, leerConfig, opBorrador,
  opGuardar, opsAsignar, opsConcluir, opsCursoNuevo, opsReiniciar, plazoDe, porRevisar, proponerAsignacion, SECCION, SECCIONES, seccionesDe, tareasDe, textoPlazo, traerDeOrigen,
} from '../../apps/web/src/lib/libroTraspaso';
import { borradorDatos, datosDelCurso, datosEnTexto, esRepitencia, nota } from '../../apps/web/src/lib/libroTraspasoDatos';
import { leerConclusion, leerSugerencias, nombresOcultos, pedidoConclusion, pedidoSeccion, seccionesEnTexto } from '../../apps/web/src/lib/libroTraspasoIa';
import type { Rec } from '../../apps/web/src/lib/sync';
import { piiFindings } from '../../backends/shared/ai_mail';

const HOY = '2026-12-10';
const FICHA = 'traspaso_2026';
const F = { hoy: HOY, por: 'Persona Prueba' };
let n = 0;
const rec = (id: string, d: Record<string, unknown> = {}): Rec => ({ id, rev: ++n, ...d }) as Rec;
const sec = (course: string, seccion: string, d: Record<string, unknown> = {}) => rec(`cse_${course}_${seccion}_${n}`, { course_id: course, ficha: FICHA, seccion, responsible_id: '', colaborador_ids: [], status: 'pendiente', texto: '', items: [], data: {}, ...d });
const c1 = rec('crs_1a', { name: '1° Básico A', orden: 1, profesor_jefe_id: 'usr_j', profesor_pie_id: 'usr_p' });
const c2 = rec('crs_2a', { name: '2° Básico A', orden: 2, profesor_jefe_id: 'usr_x' });
const c4 = rec('crs_4m', { name: '4° Medio A', orden: 30, profesor_jefe_id: 'usr_j' });
const users = [
  rec('usr_j', { role: 'docente', status: 'active', nombres: 'Julia', apellidos: 'Jefa', assigned_courses: ['crs_1a', 'crs_4m'] }),
  rec('usr_p', { role: 'pie', status: 'active', nombres: 'Pía', apellidos: 'Apoyo', assigned_courses: ['crs_1a'] }),
  rec('usr_x', { role: 'docente', status: 'active', nombres: 'Equis', apellidos: 'Otro', assigned_courses: ['crs_9'] }),
  rec('usr_c', { role: 'convivencia', status: 'active', nombres: 'Ceci', apellidos: 'Clima' }),
  rec('usr_e', { role: 'asistente_enfermeria', status: 'active', nombres: 'Eli', apellidos: 'Salud', assigned_courses: ['crs_1a'] }),
];
const config = leerConfig([]);
const libre = (rows: Rec[]) => filasDe(rows, FICHA);

describe('secciones y avance', () => {
  it('4° medio pide menos secciones, salvo que ya tengan contenido; como curso nuevo pide todas', () => {
    expect(esCierre(c4)).toBe(true);
    expect(seccionesDe(c4, new Map()).map((d) => d.key)).toEqual(['tray_ped', 'tray_conv', 'fort_ped', 'fort_conv', 'matricula', 'rendimiento', 'riesgo', 'asistencia', 'convivencia', 'otros', 'conclusion']);
    const con = filasCurso(libre([sec('crs_4m', 'pie', { texto: 'Migrado' })]), 'crs_4m');
    expect(seccionesDe(c4, con).some((d) => d.key === 'pie')).toBe(true);
    expect(seccionesDe(comoNuevo(c4, 'Nuevo'), new Map())).toHaveLength(SECCIONES.length);
  });

  it('cuenta listas, en proceso y sin asignar; con dos filas vale la última', () => {
    const rows = [sec('crs_1a', 'tray_ped', { texto: 'viejo' }), sec('crs_1a', 'tray_ped', { texto: 'ok', status: 'lista', responsible_id: 'usr_j' }), sec('crs_1a', 'fort_ped', { texto: 'avance' })];
    const f = filasCurso(libre(rows), 'crs_1a');
    const a = avanceDe(c1, f);
    expect([a.listas, a.enProceso, a.total]).toEqual([1, 1, 22]);
    expect(a.sinAsignar).toHaveLength(21);
    expect(estadoDe(sec('crs_1a', 'foco_ped', { data: { ninguno: true } }))).toBe('en_proceso');
  });

  it('exige contenido para dar por lista una sección', () => {
    expect(faltaPara(SECCION.otros!, { texto: ' ', items: [], data: {} })).not.toBe('');
    expect(faltaPara(SECCION.foco_ped!, { texto: '', items: [], data: { ninguno: true } })).toBe('');
    expect(faltaPara(SECCION.foco_ped!, { texto: '', items: [{ student_id: 'stu_1', texto: '' }], data: {} })).toContain('motivo');
    expect(faltaPara(SECCION.ritmo!, { texto: 'x', items: [], data: {} })).toContain('ritmo');
  });
});

describe('plazos y guías', () => {
  const c = leerConfig([rec('lcf_traspaso', { fecha_tope: '2026-12-08', excepciones: [{ tipo: 'curso', id: 'crs_1a', fecha: '2026-12-15' }, { tipo: 'usuario', id: 'usr_j', fecha: '2026-12-18', motivo: 'Licencia' }, { tipo: 'usuario', id: 'usr_j', fecha: 'mala' }], guias: { otros: { preguntas: ['¿Algo más?'], ejemplo: '' } } })]);
  it('manda la fecha de la sección, luego la excepción más amplia y después la común', () => {
    const r = sec('crs_1a', 'tray_ped', { responsible_id: 'usr_j' });
    expect(plazoDe(c, 'crs_1a', r)).toBe('2026-12-18');
    expect(plazoDe(c, 'crs_1a', { ...r, due_date: '2026-12-11' })).toBe('2026-12-11');
    expect(plazoDe(c, 'crs_1a', undefined)).toBe('2026-12-15');
    expect(plazoDe(c, 'crs_2a', undefined)).toBe('2026-12-08');
    expect(c.excepciones).toHaveLength(2);
  });
  it('describe los días que quedan', () => {
    expect(textoPlazo('2026-12-08', HOY)).toMatchObject({ vencido: true, texto: 'Venció hace 2 días' });
    expect(textoPlazo(HOY, HOY)).toMatchObject({ vencido: false, texto: 'Vence hoy' });
    expect(textoPlazo('', HOY)).toBeNull();
  });
  it('la guía del colegio reemplaza a la original', () => {
    expect(guiaDe('otros', c).preguntas).toEqual(['¿Algo más?']);
    expect(guiaDe('tray_ped', c).preguntas.length).toBeGreaterThan(1);
  });
});

describe('asignación y tareas', () => {
  it('solo se asigna a quien tiene el curso a su cargo y registra en el Libro', () => {
    expect(asignables(users, 'crs_1a').map((u) => u.id)).toEqual(['usr_p', 'usr_c', 'usr_j']);
  });
  it('asigna al profesor jefe y a PIE lo que está libre, y avisa lo que no puede', () => {
    const rows = [sec('crs_1a', 'tray_ped', { responsible_id: 'usr_c' }), sec('crs_1a', 'pie', { colaborador_ids: ['usr_p'] })];
    const p = proponerAsignacion([c1, c2, c4], users, libre(rows));
    const de = (id: string) => p.asignar.filter((a) => a.course.id === id).map((a) => `${a.def.key}:${a.userId}`);
    expect(de('crs_1a')).toEqual(['tray_conv:usr_j', 'fort_ped:usr_j', 'fort_conv:usr_j', 'des_ped:usr_j', 'des_conv:usr_j', 'foco_ped:usr_j', 'foco_disc:usr_j', 'aprendizaje:usr_p']);
    expect(de('crs_4m')).toHaveLength(4);
    expect(p.avisos).toEqual([{ course: c2, falta: 'jefe', motivo: 'no tiene este curso a su cargo' }]);
    const ops = opsAsignar(FICHA, p.asignar, libre(rows), HOY, true);
    expect(new Set(ops.map((o) => o.id)).size).toBe(ops.length);
    expect(ops[0]).toMatchObject({ id: 'cse_traspaso_2026_crs_1a_tray_conv', expectedRev: 0, data: { responsible_id: 'usr_j', data: { asignado: { fecha: HOY, auto: true } } } });
  });
  it('reúne las tareas de una persona en todos sus cursos, con sus vencidas', () => {
    const rows = [sec('crs_1a', 'tray_ped', { responsible_id: 'usr_j', status: 'lista', texto: 'x' }), sec('crs_1a', 'otros', { colaborador_ids: ['usr_j'] }), sec('crs_4m', 'tray_ped', { responsible_id: 'usr_j' }), sec('crs_4m', 'des_ped', { responsible_id: 'usr_j' })];
    const c = { ...config, fecha_tope: '2026-12-08' };
    const t = tareasDe('usr_j', [c4, c1], libre(rows), c, HOY);
    expect(t.map((x) => `${x.course.id}:${x.def.key}:${x.vencida}`)).toEqual(['crs_1a:tray_ped:false', 'crs_1a:otros:true', 'crs_4m:tray_ped:true']);
    expect(avancePersonas([c1, c4], libre(rows), c, HOY)[0]).toMatchObject({ userId: 'usr_j', total: 3, listas: 1, vencidas: 2, pct: 33, cursos: ['crs_1a', 'crs_4m'] });
  });
});

describe('guardar, borradores y reinicio', () => {
  it('un borrador queda por revisar hasta que alguien lo guarda', () => {
    const fila = sec('crs_1a', 'asistencia', { responsible_id: 'usr_j' });
    const b = opBorrador(FICHA, 'crs_1a', 'asistencia', fila, { texto: 'Con datos' }, 'datos', HOY);
    const conB = rec(fila.id, b.data);
    expect([porRevisar(conB), estadoDe(conB)]).toEqual([true, 'en_proceso']);
    const g = opGuardar(FICHA, 'crs_1a', 'asistencia', conB, { texto: ' Revisado ' }, 'lista', F);
    expect(g).toMatchObject({ expectedRev: conB.rev, data: { texto: 'Revisado', status: 'lista', responsible_id: 'usr_j', data: { firma: { fecha: HOY, por: F.por } } } });
    expect(porRevisar(rec(fila.id, g.data))).toBe(false);
  });
  it('reiniciar elimina las filas y crea otras vacías con otro id', () => {
    const f = sec('crs_1a', 'tray_ped', { texto: 'algo', status: 'lista', responsible_id: 'usr_j', due_date: '2026-12-20' });
    let i = 0;
    const o = { conservarAsignacion: true, motivo: 'Se escribió en otro curso', hoy: HOY, por: 'UTP' };
    const ops = opsReiniciar([f], o, (p) => `${p}${++i}`);
    expect(ops[0]).toEqual({ table: 'course_sections', op: 'delete', id: f.id, expectedRev: f.rev });
    expect(ops[1]).toMatchObject({ id: 'cse_1', expectedRev: 0, data: { texto: '', status: 'pendiente', responsible_id: 'usr_j', due_date: '2026-12-20', data: { reinicio: { motivo: o.motivo } } } });
    expect(opsReiniciar([f], { ...o, conservarAsignacion: false }, (p) => p)[1]!.data!.responsible_id).toBe('');
  });
  it('la conclusión guarda el registro del curso y lo actualiza si se corrige', () => {
    const filas = filasCurso(libre([sec('crs_1a', 'fort_ped', { texto: 'Leen a diario' }), sec('crs_1a', 'sugerencias', { items: [{ texto: 'Tutorías', detalle: 'en marzo', elegida: true }, { texto: 'No va', elegida: false }] })]), 'crs_1a');
    const c = conclusionDesdeSecciones(filas);
    expect(c).toMatchObject({ fortalezas: 'Leen a diario', recomendaciones: 'Tutorías: en marzo' });
    const x = { texto: 'Fin', fortalezas: '- Una\n- Dos', desafios: 'Tres', recomendaciones: 'Cuatro' };
    const ops = opsConcluir(FICHA, c1, filas, x, undefined, { ...F, area: 'utp', ia: false, idEvento: 'cev_1' });
    expect(ops[0]).toMatchObject({ table: 'course_events', id: 'cev_1', expectedRev: 0, data: { kind: 'cierre_traspaso', area: 'utp', summary: 'Fin', details: { ficha: FICHA, sugerencias: 'Tutorías: en marzo' } } });
    expect(ops[1]!.data).toMatchObject({ status: 'lista', data: { fortalezas: ['Una', 'Dos'], evento_id: 'cev_1' } });
    const ev = rec('cev_1', ops[0]!.data);
    expect(opsConcluir(FICHA, c1, filas, x, ev, { ...F, hoy: '2026-12-20', area: 'docente', ia: false, idEvento: 'cev_2' })[0]).toMatchObject({ id: 'cev_1', expectedRev: ev.rev, data: { area: 'utp', date: HOY } });
  });
});

describe('curso nuevo', () => {
  const run = ['21', '345', '678'].join('.');
  const students = [
    rec('stu_1', { nombres: 'Ana María', apellido_paterno: 'Ficticia', apellido_materno: 'Uno', course_id: 'crs_1a', rut: `${run}-5` }),
    rec('stu_2', { nombres: 'Bruno', apellido_paterno: 'Ficticio', apellido_materno: 'Dos', course_id: 'crs_1a' }),
    rec('stu_3', { nombres: 'Bruno', apellido_paterno: 'Ficticio', apellido_materno: 'Tres', course_id: 'crs_2a' }),
    rec('stu_4', { nombres: 'Carla', apellido_paterno: 'Retirada', apellido_materno: 'Cuatro', course_id: 'crs_2a', status: 'retirado' }),
  ];
  it('encuentra estudiantes por RUN o nombre y separa lo dudoso', () => {
    const r = calzarEstudiantes(['RUN Nombre', `1 ${run.replace(/\./g, '')}5 Otra Persona`, 'FICTICIO DOS BRUNO', 'Bruno Ficticio', 'Carla Retirada', 'Nadie Conocido', ''], students);
    expect(r.ids).toEqual(['stu_1', 'stu_2']);
    expect(r.dudosas).toEqual([{ linea: 'Bruno Ficticio', ids: ['stu_2', 'stu_3'] }]);
    expect(r.sinCalce).toEqual(['RUN Nombre', 'Carla Retirada', 'Nadie Conocido']);
  });
  it('trae lo escrito por cada origen y solo los focos de quienes pasan', () => {
    const comp = composicion(['stu_1', 'stu_3'], new Map(students.map((x) => [x.id, x])), new Map([c1, c2].map((x) => [x.id, x])));
    const f = libre([sec('crs_1a', 'fort_ped', { texto: 'Leen' }), sec('crs_2a', 'fort_ped', { texto: 'Calculan' }), sec('crs_1a', 'rendimiento', { texto: 'No va' }), sec('crs_1a', 'foco_ped', { items: [{ student_id: 'stu_1', texto: 'Lectura' }, { student_id: 'stu_2', texto: 'Se queda' }] })]);
    const x = traerDeOrigen(['stu_1', 'stu_3'], comp, f);
    expect(x.fort_ped!.texto).toBe('Desde 1° Básico A (1 estudiante): Leen\n\nDesde 2° Básico A (1 estudiante): Calculan');
    expect(x.foco_ped!.items).toEqual([{ student_id: 'stu_1', texto: 'Lectura' }]);
    expect(x.rendimiento).toBeUndefined();
  });
  it('quien lo recibirá queda como lector de todas las secciones', () => {
    const otra = rec('cse_9', { course_id: 'crs_4m', ficha: 'nuevo_2027', seccion: 'fort_ped', texto: 'x' });
    const ops = opsCursoNuevo('nuevo_2027', 'crs_4m', new Map([['fort_ped', otra]]), { nombre: 'Nuevo', studentIds: ['stu_1'], jefeId: 'usr_j' });
    expect(ops.map((o) => [o.data!.seccion, o.expectedRev > 0, o.data!.lector_ids])).toEqual([['curso_nuevo', false, ['usr_j']], ['fort_ped', true, ['usr_j']]]);
    // Si se elimina y se vuelve a preparar, las filas usan otro id.
    const crear = () => opBorrador('nuevo_2027', 'crs_4m', 'fort_ped', undefined, { texto: 'x' }, 'origen', HOY).id;
    expect(crear()).not.toBe(crear());
    expect(cursosNuevos([rec('cse_n', ops[0]!.data)], 'nuevo_2027', [c4])).toMatchObject([{ nombre: 'Nuevo', studentIds: ['stu_1'], jefeId: 'usr_j' }]);
  });
  it('después del paso de curso se sabe quién estaba en cada curso y de dónde viene', () => {
    const paso = [rec('stu_1', { course_id: 'crs_2a', promoted_year: 2027, paso_curso: { desde: 'crs_1a' }, historial_cursos: [{ anio: 2026, curso: 'crs_1a' }] }), rec('stu_2', { course_id: 'crs_1a' })];
    expect(estudiantesDe(paso, 'crs_1a', 2026, 2027).map((x) => x.id)).toEqual(['stu_1', 'stu_2']);
    expect(estudiantesDe(paso, 'crs_2a', 2026, 2027)).toEqual([]);
    expect(cursosDeOrigen(paso, 'crs_2a', 2026, new Map([[c1.id, c1]]))).toEqual([{ courseId: 'crs_1a', course: c1, n: 1 }]);
  });
});

describe('datos del curso', () => {
  const students = [rec('stu_1', { flags: { pie: true } }), rec('stu_2', { matricula: { fecha_ingreso: '2026-06-01' } }), rec('stu_3', { status: 'retirado' })];
  const vacio = { students, attendance: [], grades: [], events: [], agreements: [], plans: [], results: [] };
  it('lee notas con coma o punto y prefiere el promedio final', () => {
    expect([nota('5,4'), nota('6.1'), nota(''), nota('72')]).toEqual([5.4, 6.1, null, null]);
    const grades = [
      rec('grd_1', { student_id: 'stu_1', period: 'S1', promedio_general: '3,5', asignaturas: [] }),
      rec('grd_2', { student_id: 'stu_1', period: 'FINAL', promedio_general: '5,5', situacion_final: 'Retirado', asignaturas: [{ nombre: 'Lenguaje', final: '5,5' }] }),
      rec('grd_3', { student_id: 'stu_2', period: 'FINAL', promedio_general: '3,9', situacion_final: 'Repitente', asignaturas: [{ nombre: 'Lenguaje', notas: ['3,0', '4,0'] }, { nombre: 'Matemática', final: 3.2 }] }),
    ];
    const d = datosDelCurso('crs_1a', { ...vacio, grades }, 2026, HOY).notas;
    expect(d).toMatchObject({ con: 2, final: true, enRiesgo: ['stu_2'], repiten: ['stu_2'] });
    expect(d.asignaturas.map((a) => [a.nombre, a.promedio, a.bajo4])).toEqual([['Matemática', 3.2, 1], ['Lenguaje', 4.5, 1]]);
    expect(d.distribucion.map((x) => x.valor)).toEqual([1, 0, 1, 0]);
  });
  it('reconoce la repitencia en la situación final y en el paso de curso', () => {
    expect(['R', 'Repitente', 'El estudiante repite 1° medio', 'La estudiante reprueba el curso', 'No es promovido', 'El estudiante no aprueba 2° medio'].every(esRepitencia)).toBe(true);
    expect(['', 'P', 'Retirado', 'Promovida', 'La estudiante aprueba 4° medio', 'No repite'].some(esRepitencia)).toBe(false);
    const pasados = [rec('stu_1', { promoted_year: 2027, paso_curso: { anio: 2027, accion: 'repite' } }), rec('stu_2', { promoted_year: 2027, paso_curso: { anio: 2027, accion: 'promueve' } })];
    const d = datosDelCurso('crs_1a', { ...vacio, students: pasados }, 2026, HOY);
    expect(d.notas.repiten).toEqual(['stu_1']);
    expect(borradorDatos('riesgo', d)).toContain('1 estudiante figura con situación final de repitencia');
  });
  it('no inventa un porcentaje de asistencia si solo hay totales de ausencias', () => {
    const att = (id: string, month: string, totals: object) => rec(`att_${id}_${month}`, { student_id: id, month, totals });
    const solo = datosDelCurso('crs_1a', { ...vacio, attendance: [att('stu_1', '2026-05', { ausentes: 4 })] }, 2026, HOY).asistencia;
    expect([solo.ausencias, solo.pct, solo.meses]).toEqual([4, null, [{ label: 'May', valor: 4 }]]);
    const con = datosDelCurso('crs_1a', { ...vacio, attendance: [att('stu_1', '2026-05', { ausentes: 4, registrados: 20 }), att('stu_2', '2026-05', { ausentes: 0, registrados: 20 })] }, 2026, HOY).asistencia;
    expect([con.pct, con.bajo85]).toEqual([90, ['stu_1']]);
  });
  it('cuenta los reservados sin leerlos y no los lleva al texto para la IA', () => {
    const ev = (id: string, d: object) => rec(id, { student_id: 'stu_1', date: '2026-05-02', area: 'docente', kind: 'anotacion', ...d });
    const events = [ev('sev_1', { details: { polaridad: 'negativa' }, summary: 'Texto privado' }), ev('sev_2', { kind: 'protocolo', restricted: true }), ev('sev_3', { status: 'anulado' }), ev('sev_4', { area: 'enfermeria', kind: 'atencion' })];
    const plan = (id: string, d: object) => rec(id, { scope_type: 'student', scope_id: 'stu_1', type: 'paci', ...d });
    const d = datosDelCurso('crs_1a', { ...vacio, events, plans: [plan('pln_1', {}), plan('pln_2', { restricted: true, type: undefined })] }, 2026, HOY);
    expect([d.planes, d.planesReservados]).toEqual([[{ label: 'PACI', valor: 1 }], 1]);
    expect(d.registros).toMatchObject({ negativas: 1, reservados: 1, enfermeria: 1, total: 3 });
    expect(d.estudiantes).toEqual({ activos: 2, retirados: 1, ingresos: 1, pie: 1 });
    expect(datosEnTexto(d)).not.toMatch(/privado|reservad|protocolo/i);
    expect(borradorDatos('matricula', d)).toContain('2 estudiantes activos');
    expect(borradorDatos('rendimiento', d)).toBe('');
  });
});

describe('pedidos a la IA', () => {
  const students = [rec('stu_1', { nombres: 'Violeta', apellido_paterno: 'Ficticia', apellido_materno: 'Quinteros' })];
  const nombres = nombresOcultos(students, users);
  it('van sin nombres, contactos ni RUN y dentro del límite', () => {
    const run = ['21', '345', '678'].join('.');
    const p = pedidoConclusion(`Violeta avanzó con Julia Jefa. RUN ${run}-5, ${['ana', 'example.cl'].join('@')}. ${'Texto largo. '.repeat(900)}`, false, nombres);
    expect(p).not.toMatch(/Violeta|Julia|Jefa/);
    expect(piiFindings(p)).toEqual([]);
    expect(p.length).toBeLessThanOrEqual(8000);
    expect(pedidoSeccion('Otros', 'ayuda', '', nombres)).toContain('Otros');
  });
  it('de los estudiantes a focalizar solo salen los motivos', () => {
    const f = filasCurso(libre([sec('crs_1a', 'foco_ped', { items: [{ student_id: 'stu_1', texto: 'Lectura' }] }), sec('crs_1a', 'sugerencias', { items: [{ texto: 'x' }] })]), 'crs_1a');
    expect(seccionesEnTexto(f)).toBe('Ámbito pedagógico: 1 estudiantes. Motivos: Lectura');
  });
  it('lee la respuesta aunque venga envuelta, y si no es JSON la deja como texto', () => {
    expect(leerConclusion('Claro:\n```json\n{"conclusion":"Bien","fortalezas":["a","b"],"desafios":"c","recomendaciones":[{"texto":"d"}]}\n```')).toEqual({ texto: 'Bien', fortalezas: 'a\nb', desafios: 'c', recomendaciones: 'd' });
    expect(leerConclusion('Texto libre').texto).toBe('Texto libre');
    expect(leerSugerencias('{"sugerencias":[{"titulo":"Tutorías","detalle":"x","ambito":"Pedagógico"},{"titulo":""}]}')).toEqual([{ texto: 'Tutorías', detalle: 'x', ambito: 'Pedagógico', elegida: false, origen: 'ia' }]);
    expect(leerSugerencias('1. Tutorías en marzo\n- Reunión con familias').map((x) => x.texto)).toEqual(['Tutorías en marzo', 'Reunión con familias']);
  });
});
