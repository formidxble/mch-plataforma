import { describe, expect, it } from 'vitest';
import { aplicaDecreto, asistenciaAnual, brechas, casoNuevo, decimal, diasDeClases, estudiantesDelCurso, incide, nota, opPlanDec67, opRepitencia, pendientesDeCierre, propuestaRepite, rendimiento, repitenciasAcordadas, repitenYaPasaron, situacion, situaciones, textoBrecha } from '../../apps/web/src/lib/libroConsejo';
import type { Rec } from '../../apps/web/src/lib/sync';

const rec = (id: string, d: Record<string, unknown>): Rec => ({ id, rev: 1, ...d });
/** Como llegan de la planilla: la última celda de `notas` es el promedio de la asignatura. */
const grade = (student: string, period: string, notas: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  rec(`grd_${student}_${period}`, { student_id: student, period, asignaturas: Object.entries(notas).map(([nombre, n]) => ({ nombre, notas: ['2.0', '--', n], final: '' })), promedio_general: '', ...extra });
const att = (student: string, ausentes: number, month = '2026-05') => rec(`att_${student}_${month}`, { student_id: student, month, totals: { ausentes } });
const sit = (notas: Record<string, unknown>, ausentes = 0) => situacion([grade('a', 'FINAL', notas)], [att('a', ausentes)], { n: 180 });

describe('notas', () => {
  it('lee punto, coma y vacíos; descarta lo que está fuera de escala', () => {
    expect(['5,8', '5.8', 6, '--', '', '58', '0', null].map(nota)).toEqual([5.8, 5.8, 6, null, null, null, null, null]);
    expect([4.45, 4.95, 5.44, 3.94].map(decimal)).toEqual([4.5, 5, 5.4, 3.9]);
  });

  it('Religión, Orientación y Consejo de Curso no inciden', () => {
    expect(['Religión', 'Orientación.', 'CONSEJO DE CURSO', 'Matemática'].map(incide)).toEqual([false, false, false, true]);
    const r = rendimiento([grade('a', 'FINAL', { Matemática: '5,0', Religión: '2,0' })]);
    expect(r).toMatchObject({ promedio: 5, reprobadas: [], base: 'final' });
  });

  it('usa el final del año; si no está, promedia los semestres y dice cuál falta', () => {
    const s1 = grade('a', 'S1', { Matemática: '3.4', Historia: '5.0' });
    const s2 = grade('a', 'S2', { Matemática: '4.5' });
    expect(rendimiento([s1]).base).toBe('primer_semestre');
    expect(rendimiento([s1, s2])).toMatchObject({ base: 'semestres', asignaturas: [{ nombre: 'Matemática', final: 4 }, { nombre: 'Historia', final: 5 }] });
    expect(rendimiento([s1, s2, grade('a', 'FINAL', { Matemática: '3,9' }, { promedio_general: '4,6' })])).toMatchObject({ base: 'final', promedio: 4.6, reprobadas: [{ nombre: 'Matemática' }] });
    expect(rendimiento([])).toMatchObject({ base: 'sin_notas', promedio: null });
  });
});

describe('requisitos del art. 10', () => {
  it('todo aprobado cumple', () => {
    expect(sit({ A: '4,0', B: '4,0' }).estado).toBe('cumple');
  });
  it('una reprobada: exige 4,5 de promedio, incluida', () => {
    expect(sit({ A: '3,9', B: '5,1' })).toMatchObject({ promedio: 4.5, porNotas: false, estado: 'atencion' });
    expect(sit({ A: '3,9', B: '4,9' })).toMatchObject({ promedio: 4.4, porNotas: true, estado: 'requiere' });
  });
  it('dos reprobadas: exige 5,0', () => {
    expect(sit({ A: '3,9', B: '3,9', C: '7,0', D: '5,2' })).toMatchObject({ promedio: 5, porNotas: false });
    expect(sit({ A: '3,9', B: '3,9', C: '6,8', D: '5,0' })).toMatchObject({ promedio: 4.9, porNotas: true });
  });
  it('tres reprobadas no cumple con ningún promedio', () => {
    expect(sit({ A: '3,9', B: '3,9', C: '3,9', D: '7,0', E: '7,0', F: '7,0', G: '7,0' }).porNotas).toBe(true);
  });
  it('asistencia: 85 % justo cumple; un día más, no', () => {
    expect(sit({ A: '5,0' }, 27)).toMatchObject({ asistencia: { pct: 85 }, porAsistencia: false });
    expect(sit({ A: '5,0' }, 28)).toMatchObject({ porAsistencia: true, estado: 'requiere' });
    // 84,96 % no se aproxima a 85 %.
    expect(asistenciaAnual([att('a', 30)], [], { n: 199.5 })!.pct).toBeLessThan(85);
  });
  it('la planilla del estudiante manda, con sus días y la más reciente; los días escritos a mano mandan sobre ella', () => {
    const g = [rec('g1', { asistencia: { planilla: { fecha: '2026-07-01', dias_clases: 80, inasistencias: 0 } } }), rec('g2', { asistencia: { promedio: '99,0', planilla: { fecha: '2026-11-27', dias_clases: 148, inasistencias: 25 } } })];
    expect(asistenciaAnual([att('a', 24)], g, { n: 180 })).toEqual({ ausentes: 25, dias: 148, pct: 83.1, fecha: '2026-11-27' });
    expect(asistenciaAnual([att('a', 24)], g, { n: 180, forzar: true })).toEqual({ ausentes: 24, dias: 180, pct: 86.6 });
    expect(situacion(g, [], { n: 180 }).motivos).toEqual(['Asistencia 83,1 % (requiere 85 %): 25 inasistencias en 148 días, al 27-11-2026']);
  });
  it('sin registros no supone nada', () => {
    expect(situacion([], [], { n: 180 })).toMatchObject({ estado: 'sin_datos', asistencia: null });
    expect(asistenciaAnual([att('a', 3), att('a', 2, '2026-06')], [], { n: 100 })).toEqual({ ausentes: 5, dias: 100, pct: 95 });
  });
  it('días de clases: la variable del colegio o 180', () => {
    expect(diasDeClases([])).toBe(180);
    expect(diasDeClases([rec('var_dias_totales_clases', { value: '175' })])).toBe(175);
    expect(diasDeClases([rec('var_dias_totales_clases', { value: 'x' })])).toBe(180);
    // El calendario del Libro (Asistencia → Control) manda sobre las variables.
    expect(diasDeClases([rec('var_dias_totales_clases', { value: '175' })], [rec('lcf_calendario', { dias_totales_clases: 182 })])).toBe(182);
  });
  it('en prebásica no se repite', () => {
    expect(['Pre-Kínder', 'Kínder', '1° Básico A', '4° Medio C'].map((name) => aplicaDecreto(rec('c', { name })))).toEqual([false, false, true, true]);
  });
});

describe('informe y resolución', () => {
  const students = ['a', 'b'].map((id) => rec(id, { course_id: 'crs_1', status: 'activo' }));
  const map = situaciones(students, [grade('a', 'FINAL', { Matemática: '3,0', Historia: '5,0' }), grade('b', 'FINAL', { Matemática: '6,0', Historia: '5,0' })], [], { n: 180 });

  it('brecha con el curso', () => {
    const b = brechas('a', map);
    expect(b[0]).toMatchObject({ nombre: 'Promedio general', estudiante: 4, curso: 4.8, diferencia: -0.8 });
    expect(b[1]).toMatchObject({ nombre: 'Matemática', curso: 4.5, diferencia: -1.5, bajoCuatro: 50 });
    expect(textoBrecha(b)).toContain('Matemática: 3,0 (curso 4,5, diferencia -1,5)');
    expect(textoBrecha(b)).not.toContain('Historia');
  });

  it('pendientes para cerrar', () => {
    expect(pendientesDeCierre([casoNuevo('a', map.get('a')), { student_id: 'b', resolucion: 'promueve' }, { student_id: 'c', resolucion: 'repite', texto: 'Fundado' }])).toEqual({ sinResolucion: ['a'], sinFundamento: ['b'] });
  });

  const consejo = (id: string, closed_at: number | undefined, casos: unknown[]) => rec(id, { kind: 'consejo_evaluacion', course_id: 'crs_1', date: '2026-12-10', ...(closed_at ? { closed_at } : {}), details: { casos } });

  it('solo cuentan los consejos cerrados y manda la última resolución', () => {
    const l = repitenciasAcordadas([
      consejo('cev_2', 20, [{ student_id: 'b', resolucion: 'promueve' }]),
      consejo('cev_1', 10, [{ student_id: 'a', resolucion: 'repite' }, { student_id: 'b', resolucion: 'repite' }]),
      consejo('cev_3', undefined, [{ student_id: 'c', resolucion: 'repite' }]),
      { ...consejo('cev_4', 40, [{ student_id: 'z', resolucion: 'repite' }]), anio: 2025 },
    ], 2026);
    expect([...l.keys()]).toEqual(['a']);
  });

  it('marca directa: cuenta sin cierre y manda la decisión más reciente', () => {
    const directa = (at: number, resolucion: string) => rec('cev_d', { kind: 'repitencia', anio: 2026, course_id: 'crs_1', details: { casos: [{ student_id: 'a', resolucion, at, by: 'usr_utp', texto: 'F' }] } });
    const cerrado = (at: number, resolucion: string) => consejo('cev_1', at, [{ student_id: 'a', resolucion }]);
    expect(repitenciasAcordadas([directa(5, 'repite')], 2026).get('a')).toMatchObject({ directa: true, by: 'usr_utp', texto: 'F' });
    expect(repitenciasAcordadas([directa(20, 'promueve'), cerrado(10, 'repite')], 2026).size).toBe(0);
    expect(repitenciasAcordadas([directa(5, 'repite'), cerrado(10, 'promueve')], 2026).size).toBe(0);
    const op = opRepitencia(directa(5, 'repite'), { studentId: 'b', courseId: 'crs_1', year: 2026, hoy: '2026-12-26', area: 'utp', resolucion: 'repite', texto: '' }, 'cev_n');
    expect(op).toMatchObject({ id: 'cev_d', expectedRev: 1, data: { details: { casos: [{ student_id: 'a' }, { student_id: 'b', resolucion: 'repite' }] } } });
  });

  it('avisa de quienes repiten y ya pasaron de otra forma', () => {
    const a = repitenciasAcordadas([consejo('cev_1', 10, ['a', 'b'].map((student_id) => ({ student_id, resolucion: 'repite' })))], 2026);
    const paso = (accion: string) => ({ course_id: 'crs_2', promoted_year: 2027, status: 'activo', paso_curso: { accion } });
    expect(repitenYaPasaron(a, [rec('a', paso('promueve')), rec('b', paso('repite'))], 2027).map((x) => x.id)).toEqual(['a']);
  });

  it('propone «repite» en el curso de origen, sin pisar decisiones ni a quien ya pasó', () => {
    const acordadas = repitenciasAcordadas([consejo('cev_1', 10, ['a', 'b', 'c', 'd'].map((student_id) => ({ student_id, resolucion: 'repite' })))], 2026);
    const l = [...students, rec('c', { course_id: 'crs_9', status: 'activo', promoted_year: 2027 }), rec('d', { course_id: 'crs_1', status: 'retirado' })];
    expect(propuestaRepite(acordadas, l, 2027, { b: { accion: 'cambia', destino: 'crs_2' } })).toEqual({ a: { accion: 'repite', destino: 'crs_1' } });
    expect(propuestaRepite(acordadas, l, 2027, { b: null })).toHaveProperty('b');
  });

  it('plan dec67 con las medidas', () => {
    const op = opPlanDec67(consejo('cev_1', 10, []), { student_id: 'a', resolucion: 'promueve', texto: 'F', medidas: ['tutoria'], medidas_texto: 'Otra\n' }, { courseId: 'crs_1', userId: 'usr_1', plazo: '2027-06-30' }, 'pln_1');
    expect(op.data).toMatchObject({ type: 'dec67', area: 'utp', status: 'borrador', scope_id: 'a', strategies: ['Tutoría de un docente o par', 'Otra'], actions: [{ estado: 'pendiente', plazo: '2027-06-30' }, { texto: 'Otra' }], details: { event_id: 'cev_1' } });
  });

  it('tras el paso de curso, el año cerrado conserva su lista', () => {
    const l = [rec('a', { course_id: 'crs_2', promoted_year: 2027, paso_curso: { desde: 'crs_1', accion: 'promueve' } }), rec('b', { course_id: 'crs_1' }), rec('c', { course_id: 'crs_1', status: 'retirado' })];
    expect(estudiantesDelCurso(l, 'crs_1', 2026, 2027).map((x) => x.id)).toEqual(['a', 'b']);
    expect(estudiantesDelCurso(l, 'crs_1', 2027, 2027).map((x) => x.id)).toEqual(['b']);
  });
});
