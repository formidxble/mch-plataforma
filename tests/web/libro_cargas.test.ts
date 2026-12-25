import { describe, expect, it } from 'vitest';
import { aCsv, compararMatricula, compararNomina, exportarAsistencia, exportarNomina, leerFuncionarios, leerMatricula, leerNotas, nota, opsDeshacer, opsFuncionarios, opsNomina, pendientesNotas, registrosNotas, sinCurso } from '../../apps/web/src/lib/libroCargas';
import { digitoVerificador, filasDeTexto, runFormato } from '../../apps/web/src/lib/libroPlanillas';
import type { Rec } from '../../apps/web/src/lib/sync';

const courses = ['1° Básico A', '1° Básico B', '2° Básico A'].map((name, i) => ({ id: `crs_${i}`, rev: 1, name, orden: i, status: 'activo' })) as Rec[];
/** RUN ficticio con dígito válido. */
const cuerpo = (n: number) => String(5_000_000 + n);
const run = (n: number) => `${cuerpo(n)}${digitoVerificador(cuerpo(n))}`;
const st = (n: number, course_id: string, extra: Record<string, unknown> = {}) => ({ id: `stu_${n}`, rev: 3, course_id, status: 'activo', rut: runFormato(run(n)), rut_norm: run(n), nombres: `Nombre${'abcdefgh'[n]}`, apellido_paterno: 'Prueba', apellido_materno: `Caso${'abcdefgh'[n]}`, ...extra }) as Rec;
const CAB = ['Año', 'RBD', 'Desc Grado', 'Letra Curso', 'Run', 'Dígito Ver.', 'Genero', 'Nombres', 'Apellido Paterno', 'Apellido Materno', 'Dirección', 'Comuna Residencia', 'Email', 'Telefono', 'Celular', 'Fecha Nacimiento', 'Fecha Incorporación Curso', 'Fecha Retiro'];
const sige = (n: number, letra: string, x: { grado?: string; retiro?: string; dir?: string; dv?: string } = {}) => ['2026', '1', x.grado ?? '1° básico', letra, cuerpo(n), x.dv ?? digitoVerificador(cuerpo(n)), 'F', `NOMBRE${'ABCDEFGH'[n]}`, 'PRUEBA', `CASO${'ABCDEFGH'[n]}`, x.dir ?? '', 'PENCO', '', '', '', '05/03/2019', '04/03/2026', x.retiro ?? ''];

describe('nómina SIGE', () => {
  const students = [
    st(1, 'crs_0', { promoted_year: 2026, paso_curso: { anio: 2026 }, historial_cursos: [{ anio: 2025 }], contacto: { titular: { nombre: 'Persona Uno' } }, comuna: 'Penco', sexo: 'Femenino', fecha_nacimiento: '2019-03-05', matricula: { fecha_ingreso: '2026-03-04' } }),
    st(2, 'crs_0'),
    st(3, 'crs_0'),
    st(4, 'crs_1'),
    st(5, '', { status: 'retirado', matricula: { fecha_retiro: '2025-10-01' } }),
    st(6, 'crs_2'),
  ];
  const rows = [CAB, sige(1, 'A'), sige(2, 'A', { retiro: '01/04/2026' }), sige(2, 'B', { dir: 'CALLE UNO 1' }), sige(4, 'B', { retiro: '02/05/2026' }), sige(5, 'A'), sige(7, 'A'), sige(3, 'A', { dv: digitoVerificador(cuerpo(3)) === '1' ? '2' : '1' })];
  const l = leerMatricula([{ name: 'nomina', rows }], courses);
  const c = compararNomina(l.filas, students);
  const de = (t: string) => c.novedades.filter((n) => n.tipo === t).map((n) => n.s?.id ?? n.f!.run);

  it('separa altas, cambios, retiros, reingresos y ausentes, sin decidir retiros', () => {
    expect(l.anio).toBe(2026);
    expect(de('nuevo')).toEqual([run(7)]);
    expect(c.novedades.find((n) => n.tipo === 'curso')).toMatchObject({ s: { id: 'stu_2' }, courseId: 'crs_1' });
    expect(de('retiro')).toEqual(['stu_4']);
    expect(de('reingreso')).toEqual(['stu_5']);
    expect(c.iguales).toBe(1);
    // Con el dígito malo se avisa y no se da por ausente; 2° Básico no viene en el archivo.
    expect(c.revisar.map((r) => r.motivo)).toEqual(['El dígito verificador del RUN no calza']);
    expect(de('ausente')).toEqual([]);
    expect(compararNomina(l.filas.filter((f) => f.run === run(1)), students).novedades.map((n) => [n.tipo, n.s!.id])).toEqual([['ausente', 'stu_2'], ['ausente', 'stu_3']]);
  });

  it('aplica sobre la ficha completa (conserva paso de curso) y se puede deshacer', () => {
    const cambia = { ...students[0]!, course_id: 'crs_2' } as Rec;
    const n = compararNomina(l.filas.filter((f) => f.run === run(1)), [cambia]).novedades;
    const ops = opsNomina(n, '2026-06-01', (p) => `${p}n`);
    expect(ops[0]).toMatchObject({ id: 'stu_1', expectedRev: 3, data: { course_id: 'crs_0', promoted_year: 2026, paso_curso: { anio: 2026 }, historial_cursos: [{ anio: 2025 }], contacto: { titular: { nombre: 'Persona Uno' } } } });
    const todo = opsNomina(c.novedades, '2026-06-01', (p) => `${p}n`);
    expect(todo.find((o) => o.id === 'stu_4')!.data).toMatchObject({ status: 'retirado', course_id: 'crs_1', matricula: { estado: 'Retirado', fecha_retiro: '2026-05-02' } });
    expect(todo.find((o) => o.id === 'stu_5')!.data).toMatchObject({ status: 'activo', course_id: 'crs_0', matricula: { estado: 'Matriculado', fecha_ingreso: '2026-03-04' } });
    expect(todo.find((o) => o.id === 'stu_5')!.data!.matricula).not.toHaveProperty('fecha_retiro');
    expect(todo.find((o) => o.id === 'stu_n')).toMatchObject({ expectedRev: 0, data: { rut: runFormato(run(7)), rut_norm: run(7), nombres: 'Nombreh', status: 'activo', sexo: 'Femenino', fecha_nacimiento: '2019-03-05' } });
    const res = todo.map((o) => ({ table: 'students', id: o.id, op: 'upsert' as const, status: 'applied' as const, rev: 9 }));
    const undo = opsDeshacer(todo, new Map(students.map((s) => [s.id, s])), res);
    expect(undo.find((o) => o.id === 'stu_4')).toMatchObject({ op: 'upsert', expectedRev: 9, data: { status: 'activo', course_id: 'crs_1' } });
    expect(undo.find((o) => o.id === 'stu_n')).toMatchObject({ op: 'delete', expectedRev: 9 });
  });

  it('lee la lista copiada de un PDF y propone el cambio de RUN', () => {
    const texto = `Año 2026\nCurso: 1° Básico A\n1 ${runFormato(run(1))} PRUEBA CASOA NOMBREA 7 04/03/2026 PENCO\n2 ${runFormato(run(8))} PRUEBA CASOC NOMBREC 7 04/03/2026 PENCO RET. 02/06/2026\n3 ${runFormato(run(0))} PRUEBA CASOD NOMBRED 7 04/03/2026 PENCO`;
    const p = leerMatricula([{ name: 'Texto pegado', rows: filasDeTexto(texto) }], courses);
    expect(p.filas.map((f) => [f.courseId, f.retiro, f.datos.comuna])).toEqual([['crs_0', '', 'Penco'], ['crs_0', '2026-06-02', 'Penco'], ['crs_0', '', 'Penco']]);
    const r = compararNomina([p.filas[2]!], [st(3, 'crs_0')]).novedades[0]!;
    expect(r).toMatchObject({ tipo: 'run', s: { id: 'stu_3' } });
    expect(opsNomina([r], '2026-06-01', String)[0]!.data).toMatchObject({ rut_norm: run(0), rutes_anteriores: [runFormato(run(3))] });
  });
});

describe('matrícula, notas y funcionarios', () => {
  it('matrícula campo por campo, con el apoderado que la ficha indica; lo vacío no borra', () => {
    const rows = [['est_run', 'est_nombres', 'est_apellido_pat', 'est_apellido_mat', 'est_direccion', 'apo_es', 'mad_nombre', 'mad_celular', 'mad_email', 'pad_nombre', 'sup_nombre'], [runFormato(run(1)), 'Nombreb', 'Prueba', 'Casob', '', 'Madre', 'PERSONA DOS', '+56 9 1111 2222', 'DOS@example.cl', 'Persona Tres', ''], [runFormato(run(7)), 'Nombreh', 'Prueba', 'Casoh', '', '', '', '', '', '', '']];
    const s = st(1, 'crs_0', { direccion: 'Calle 1', contacto: { titular: { nombre: 'Persona Uno', telefono: '911112222' } } });
    const c = compararMatricula(leerMatricula([{ name: 'Fichas', rows }], courses).filas, [s]);
    expect(c.cambios[0]!.cambios).toEqual([
      { ruta: 'contacto.titular.nombre', antes: 'Persona Uno', despues: 'Persona Dos' },
      { ruta: 'contacto.titular.parentesco', antes: '', despues: 'Madre' },
      { ruta: 'contacto.titular.email', antes: '', despues: 'dos@example.cl' },
    ]);
    expect(c.sinFicha.map((f) => f.run)).toEqual([run(7)]);
  });

  it('notas: asignaturas en columnas y parciales de una asignatura, sin perder lo guardado', () => {
    expect(['6,5', 65, 'MB', '8', '', 7].map(nota)).toEqual(['6.5', '6.5', 'MB', '', '', '7.0']);
    const students = [st(1, 'crs_0'), st(2, 'crs_0')];
    const a = leerNotas({ name: '1° Básico A', rows: [['Segundo semestre'], ['N°', 'Estudiante', 'Lenguaje', 'Matemática', 'Promedio'], [1, 'Prueba Casob Nombreb', '6,1', 55, '5,8'], [2, 'Prueba Casoc Nombrec', '', '4,0', '4,0']] }, courses, students)!;
    expect(a).toMatchObject({ courseId: 'crs_0', periodo: 'S2' });
    const previo = { id: 'grd_viejo', rev: 4, student_id: 'stu_1', course_id: 'crs_0', period: 'S2', promedio_general: '6,0', asignaturas: [{ nombre: 'Lenguaje', notas: ['7.0'], final: '7.0' }, { nombre: 'Música', notas: [], final: '6.0' }] } as Rec;
    const r = registrosNotas([a], [previo], 'planilla');
    expect([r.nuevos, r.cambian]).toEqual([1, 1]);
    expect(r.records[0]).toMatchObject({ id: 'grd_viejo', promedio_general: '5,8', asignaturas: [{ nombre: 'Lenguaje', notas: ['7.0'], final: '6.1' }, { nombre: 'Música', final: '6.0' }, { nombre: 'Matemática', final: '5.5' }] });
    expect(r.records[1]).toMatchObject({ id: 'grd_stu_2_S2', student_id: 'stu_2', asignaturas: [{ nombre: 'Matemática', final: '4.0' }] });
    const b = leerNotas({ name: '1A', rows: [['Curso: 1° Básico A | Asignatura: Ciencias'], ['Nombre', 'N1', 'N2', 'Promedio'], ['Prueba Casob Nombreb', 6, '5,0', 6]] }, courses, students)!;
    expect(b.columnas.map((c) => c.rol)).toEqual(['parcial', 'parcial', 'final']);
    expect(pendientesNotas(b)).toEqual([]);
    expect(registrosNotas([b], [], 'planilla').records[0]).toMatchObject({ asignaturas: [{ nombre: 'Ciencias', notas: ['6.0', '5.0'], final: '6.0' }] });
  });

  it('informe de calificaciones copiado de un PDF', () => {
    const t = `Informe de calificaciones\nCurso: 1° Básico A\nNombre: Prueba Casob\nR.U.N.: ${runFormato(run(1))}\nLenguaje y Comunicación 6,0 5,5 5,8\nReligión MB\nPromedio General 5,9\nAsistencia 95\nR.U.N.: ${runFormato(run(2))}\nMatemática -- 4,5`;
    const b = leerNotas({ name: 'Texto pegado', rows: filasDeTexto(t) }, courses, [st(1, 'crs_0'), st(2, 'crs_0')])!;
    expect(b.filas.map((f) => f.student_id)).toEqual(['stu_1', 'stu_2']);
    const { records } = registrosNotas([b], [], 'planilla');
    expect(records[0]).toMatchObject({ course_id: 'crs_0', promedio_general: '5,9', asignaturas: [{ nombre: 'Lenguaje y Comunicación', final: '5.8' }, { nombre: 'Religión', final: 'MB' }] });
    expect(records[1]).toMatchObject({ asignaturas: [{ nombre: 'Matemática', final: '4.5' }] });
  });

  it('funcionarios: busca por correo y nombre, no toca perfiles y solo crea con correo del colegio', () => {
    const users = [{ id: 'usr_1', rev: 2, email: 'uno@example.cl', nombres: 'Ana', apellidos: 'Prueba Uno', role: 'admin', status: 'active', cursos_por_anio: { 2026: [] } }, { id: 'usr_2', rev: 1, email: 'viejo@example.cl', nombres: 'Bruno', apellidos: 'Prueba Dos', role: 'docente', status: 'active' }] as unknown as Rec[];
    const l = leerFuncionarios([{ name: 'h', rows: [['Funcionario', 'Correo', 'Cargo'], ['Prueba Uno Ana', 'uno@example.cl', 'Directora'], ['Prueba Dos Bruno', 'nuevo@example.cl', ''], ['Prueba Tres Carla', 'tres@example.cl', 'Profesora'], ['Prueba Cuatro Dina', 'x@otro.example', 'Técnico']] }], users, 'example.cl');
    expect(l.map((f) => [f.u?.id ?? '', f.role, f.problema, f.cambios.map((c) => c.ruta).join()])).toEqual([['usr_1', 'directivo_utp', '', 'cargo'], ['usr_2', '', '', 'email'], ['', 'docente', '', ''], ['', '', 'El correo no es @example.cl', '']]);
    expect(opsFuncionarios([l[0]!, l[2]!], (p) => `${p}n`)).toMatchObject([{ id: 'usr_1', data: { role: 'admin', cargo: 'Directora', cursos_por_anio: { 2026: [] } } }, { id: 'usr_n', data: { role: 'docente', nombres: 'Carla', apellidos: 'Prueba Tres', assigned_courses: [] } }]);
  });

  it('sin curso y exportación de nómina y asistencia', () => {
    const students = [st(1, 'crs_0', { direccion: '=1+1', fecha_nacimiento: '2019-03-05' }), st(2, ''), st(3, 'crs_9'), st(4, '', { status: 'egresado' })];
    expect(sinCurso(students, courses).map((s) => s.id)).toEqual(['stu_2', 'stu_3']);
    const n = exportarNomina(students, courses, ['crs_0'], 2026);
    expect(n).toHaveLength(2);
    expect(n[1]).toEqual(expect.arrayContaining([2026, '1° Básico A', cuerpo(1), digitoVerificador(cuerpo(1)), '05/03/2019']));
    expect(aCsv(n)).toContain(";'=1+1;");
    const att = [{ id: 'att_1', rev: 1, student_id: 'stu_1', course_id: 'crs_0', month: '2026-06', days: { '03': { st: 'A' }, '04': { st: 'J' }, '05': { st: 'P' } }, totals: { ausentes: 2, justificados: 1, atrasos: 0 } }] as unknown as Rec[];
    const a = exportarAsistencia(students, courses, ['crs_0'], att, '2026-06');
    expect(a.matriz[0]).toHaveLength(4 + 30 + 3);
    expect(a.matriz[1]!.slice(-3)).toEqual([2, 1, 0]);
    expect(a.detalle.slice(1).map((r) => r.slice(-2))).toEqual([['03/06/2026', 'Ausente'], ['04/06/2026', 'Ausente justificado']]);
  });
});
