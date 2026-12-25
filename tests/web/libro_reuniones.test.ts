import { describe, expect, it } from 'vitest';
import { situaciones } from '../../apps/web/src/lib/libroConsejo';
import { anteriorDe, aplanar, areaParaCrear, armar, asistentes, datosDeBloque, pendientesAnteriores, permisosDe, quitarCaso, reunionesDeEstudiante, sugeridos, textoDatos, unir } from '../../apps/web/src/lib/libroReuniones';
import { periodos, resumenCursos, sinReportes } from '../../apps/web/src/lib/libroSinReportes';
import type { Rec } from '../../apps/web/src/lib/sync';

const rec = (id: string, d: Record<string, unknown>): Rec => ({ id, rev: 1, ...d });
const reu = (id: string, date: string, d: Record<string, unknown> = {}) => rec(id, { kind: 'reunion_lineal', course_id: 'crs_1', date, author_id: 'usr_a', ...d });

describe('dos personas escribiendo', () => {
  const base = aplanar({ bloques: { a: '1', b: '1' }, bloques_por: { a: {} }, casos: [{ student_id: 's1', texto: 'x' }] });

  it('ida y vuelta de los campos', () => {
    expect(armar(base)).toEqual({ bloques: { a: '1', b: '1' }, casos: [{ student_id: 's1', texto: 'x' }] });
  });
  it('bloques distintos se unen solos', () => {
    expect(unir(base, { 'bloques/a': 'mío' }, { ...base, 'bloques/b': 'suyo' })).toEqual({ campos: { ...base, 'bloques/a': 'mío', 'bloques/b': 'suyo' }, choques: [] });
  });
  it('el mismo bloque: queda lo guardado y se informa lo mío', () => {
    expect(unir(base, { 'bloques/a': 'mío' }, { ...base, 'bloques/a': 'suyo' })).toMatchObject({ campos: { 'bloques/a': 'suyo' }, choques: [{ campo: 'bloques/a', mio: 'mío', suyo: 'suyo' }] });
    expect(unir(base, { 'bloques/a': 'igual' }, { ...base, 'bloques/a': 'igual' }).choques).toEqual([]);
  });
  it('quitar un caso, y escribir en uno que otra persona quitó', () => {
    const sin = unir(base, quitarCaso(base, 's1'), base).campos;
    expect(armar(sin)).toEqual({ bloques: { a: '1', b: '1' } });
    expect(unir(base, { 'casos/s1/texto': 'mío' }, sin).choques).toHaveLength(1);
  });
});

describe('serie, permisos y participantes', () => {
  const events = [reu('r1', '2026-04-01'), reu('r2', '2026-06-01'), reu('r3', '2026-08-01'), reu('ap', '2026-05-01', { kind: 'reunion_apoderados' }), reu('x', '2026-07-01', { course_id: 'crs_2' })];

  it('muestra la anterior del mismo tipo y sus acuerdos abiertos', () => {
    expect(anteriorDe(events, events[2]!)!.id).toBe('r2');
    expect(anteriorDe(events, events[0]!)).toBeUndefined();
    const agr = [rec('a1', { event_id: 'r1', status: 'pendiente', due_date: '2026-05-01' }), rec('a2', { event_id: 'r2', status: 'cumplido' }), rec('a3', { event_id: 'r3', status: 'pendiente' }), rec('a4', { event_id: 'x', status: 'pendiente' })];
    expect(pendientesAnteriores(events, agr, events[2]!).map((a) => a.id)).toEqual(['a1']);
  });

  it('dirige el autor; escribe el participante; cerrada, nadie', () => {
    const u = (id: string, role = 'docente', perms = ['libro.course_events']) => ({ id, role, perms });
    const e = reu('r', '2026-04-01', { participants: [{ user_id: 'usr_b' }] });
    expect(permisosDe(u('usr_a'), e)).toEqual({ dirige: true, escribe: true, reabre: false });
    expect(permisosDe(u('usr_b'), e)).toEqual({ dirige: false, escribe: true, reabre: false });
    expect(permisosDe(u('usr_c'), e).escribe).toBe(false);
    const c = { ...e, closed_at: 5 };
    expect(permisosDe(u('usr_a'), c)).toEqual({ dirige: false, escribe: false, reabre: false });
    expect(permisosDe(u('usr_z', 'directivo_utp', ['libro.course_events', 'libro.edit_fichas']), c).reabre).toBe(true);
    expect(areaParaCrear(u('x'), 'consejo_evaluacion')).toBe('');
    expect(areaParaCrear(u('x'), 'reunion_lineal')).toBe('docente');
  });

  it('sugiere al jefe, a PIE y a quienes registran', () => {
    const users = [rec('usr_j', { nombres: 'Jefa', role: 'docente' }), rec('usr_p', { nombres: 'Pía', role: 'pie' }), rec('usr_r', { nombres: 'Rosa', role: 'docente' }), rec('usr_n', { nombres: 'Nadie', role: 'docente' }), rec('usr_u', { nombres: 'Uri', role: 'directivo_utp' })];
    const course = rec('crs_1', { profesor_jefe_id: 'usr_j', profesor_pie_id: 'usr_p' });
    const ev = [rec('e1', { course_id: 'crs_1', author_id: 'usr_r' })];
    const l = sugeridos(course, users, ev, 'consejo_evaluacion');
    expect(l.map((x) => [x.user_id, x.marcado])).toEqual([['usr_j', true], ['usr_r', true], ['usr_p', true], ['usr_u', false]]);
    expect(sugeridos(course, users, ev, 'reunion_lineal').find((x) => x.user_id === 'usr_r')!.marcado).toBe(false);
  });

  it('asistencia: el PIN manda; se ve quien marcó sin estar invitado', () => {
    const e = reu('r', '2026-04-01', { participants: [{ user_id: 'usr_a', nombre: 'A' }, { nombre: 'Externa', externo: true }], attendees: [{ user_id: 'usr_a', at: 9 }, { user_id: 'usr_x', at: 10 }], attendance_manual: { usr_a: 'ausente', 'nombre:externa': 'justificado' } });
    expect(asistentes(e, new Map([['usr_x', rec('usr_x', { nombres: 'Equis' })]])).map((x) => [x.nombre, x.estado, x.invitado])).toEqual([['A', 'presente', true], ['Externa', 'justificado', true], ['Equis', 'presente', false]]);
  });

  it('historial de un estudiante', () => {
    expect(reunionesDeEstudiante([reu('r', '2026-04-01', { details: { casos: [{ student_id: 's1', texto: 't' }] } }), reu('q', '2026-05-01')], 's1')).toMatchObject([{ e: { id: 'r' }, caso: { texto: 't' } }]);
  });
});

describe('datos de los bloques', () => {
  const students = [rec('s1', { course_id: 'crs_1', flags: { pie: true } }), rec('s2', { course_id: 'crs_1' })];
  const neg = (i: number, d: Record<string, unknown> = {}) => rec(`n${i}`, { student_id: 's1', kind: 'anotacion', date: '2026-05-10', details: { polaridad: 'negativa' }, ...d });
  const events = [neg(1), neg(2), neg(3), neg(4, { date: '2026-01-10' }), rec('p', { student_id: 's2', kind: 'protocolo', date: '2026-05-11', restricted: true, confidentiality: 'restricted' })];
  const attendance = [rec('a', { student_id: 's1', month: '2026-05', totals: { ausentes: 40, atrasos: 6 } })];
  const f = { students, events, attendance, plans: [rec('pl', { scope_id: 's1', status: 'activo' })], sit: situaciones(students, [], attendance, { n: 180 }), desde: '2026-05-01', hasta: '2026-05-31' };

  it('cuenta en el período y no nombra lo reservado', () => {
    const d = datosDeBloque('casos', f);
    expect(d.lista).toEqual([{ studentId: 's1', texto: '3 anotaciones negativas' }]);
    expect(d.reservados).toBe(1);
    expect(textoDatos(d, (id) => id, true)).not.toContain('s2');
  });
  it('asistencia y apoyos', () => {
    expect(datosDeBloque('asistencia', f).lista.map((x) => x.texto)).toEqual(['asistencia 77,7 %', '6 atrasos']);
    expect(datosDeBloque('academica', f).datos).toContainEqual({ label: 'Con plan de apoyo vigente', valor: '1' });
    expect(datosDeBloque('vision', f).datos.slice(0, 2).map((x) => x.valor)).toEqual(['2', '1']);
  });

  it('sin reportes: por período; lo reservado cuenta como registro', () => {
    const courses = [rec('crs_1', { name: '1° Básico A' })];
    const ent = rec('e', { student_id: 's2', kind: 'entrevista', date: '2026-09-01' });
    const [r] = sinReportes(courses, students, [...events, ent], { desde: '2026-05-01', hasta: '2026-05-31' });
    expect(r).toMatchObject({ matricula: 2, sinRegistros: [] });
    expect(r!.sinEntrevistas.map((x) => x.id)).toEqual(['s1', 's2']);
    expect(r!.ultimo.get('s2')).toBe('2026-09-01');
    const s2 = periodos(2026, '2026-12-25').find((x) => x.id === 's2')!.p;
    expect(sinReportes(courses, students, [...events, ent], s2)[0]!.sinRegistros.map((x) => x.id)).toEqual(['s1']);
  });

  it('resumen comparado', () => {
    const [r] = resumenCursos([rec('crs_1', {})], { students, events, attendance, plans: f.plans, courseEvents: [reu('r', '2026-05-02')] }, { desde: '2026-05-01', hasta: '2026-05-31' });
    expect(r).toMatchObject({ matricula: 2, registros: 4, porEstudiante: 2, negativas: 3, protocolos: 1, inasistencias: 40, atrasos: 6, planes: 1, reuniones: 1 });
  });
});
