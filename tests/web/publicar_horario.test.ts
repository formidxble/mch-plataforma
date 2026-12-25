import { describe, expect, it } from 'vitest';
import { DEFAULT_FET, type Sesion } from '../../apps/web/src/lib/horarioDocente';
import type { HorarioCtx } from '../../apps/web/src/lib/horariosCurso';
import { planConfig, scheduleUnits } from '../../apps/web/src/lib/mantenimiento';
import { planPublicar, type EntradaPublicar, type PlanPublicar } from '../../apps/web/src/lib/publicarHorario';
import type { MutateOp, Rec } from '../../apps/web/src/lib/sync';

const rec = (id: string, data: Record<string, unknown>): Rec => ({ id, rev: 1, ...data });
const curso = (id: string, nombre: string) => ({ id, nombre, ciclo: 'Media', orden: 1, jornada: 'manana', sala: '' });
const asig = (id: string, asignatura: string, horas: number, cursos: string[], docente_id: string, extra: Record<string, unknown> = {}) => rec(id, { anio: 2027, asignatura, tipo: 'SR', horas, cursos, docente_id, ...extra });
const ses = (id: string, unidad: string, dia: number, p: number, len = 1): Sesion => ({ id, rev: 1, unidad, dia, p, len, fijo: false });

const plan = planConfig(rec('stc_2027', { anio: 2027, cursos: [curso('1MA', '1° Medio A'), curso('1MB', '1° Medio B')] }), 2027);
const COURSES = [rec('crs_a', { name: '1º medio  a', status: 'activo' }), rec('crs_b', { name: '1° Medio B', status: 'activo' })];
const USERS = [rec('usr_ana', { status: 'active' }), rec('usr_ex', { status: 'inactive' })];
const TEACHERS = [rec('stt_ana', { nombre: 'Ana Prueba', user_id: 'usr_ana' }), rec('stt_bruno', { nombre: 'Bruno Ejemplo' }), rec('stt_vac', { nombre: 'Vacante 1', vacante: true })];

function entrada(over: Partial<EntradaPublicar> = {}, ctx: Partial<HorarioCtx> & { asignaciones?: Rec[] } = {}): EntradaPublicar {
  const asignaciones = ctx.asignaciones ?? [asig('sta_len', 'len', 4, ['1MA'], 'stt_ana'), asig('sta_mat', 'mat', 2, ['1MB'], 'stt_bruno')];
  return {
    ctx: { plan, units: scheduleUnits(asignaciones, plan.asignaturas), sessions: [ses('sts_1', 'A:sta_len', 0, 0, 2), ses('sts_2', 'A:sta_mat', 1, 0)], teachers: TEACHERS, actividades: [], codes: new Map(), fet: DEFAULT_FET, ...ctx },
    courses: COURSES,
    spaces: [],
    users: USERS,
    actuales: [],
    cursoManual: {},
    noLectivos: false,
    pisarCambiados: false,
    quitarManuales: false,
    ...over,
  };
}
const ops = (p: PlanPublicar) => [...p.quitar, ...p.cambiar, ...p.crear];
const guardar = (list: MutateOp[], actuales: Rec[] = []): Rec[] => {
  const m = new Map(actuales.map((r) => [r.id, r]));
  for (const o of list) o.op === 'delete' ? m.delete(o.id) : m.set(o.id, { ...o.data, id: o.id, rev: (m.get(o.id)?.rev ?? 0) + 1 });
  return [...m.values()];
};

describe('Simular y publicar · clases', () => {
  it('un registro por bloque con el curso, la hora y la cuenta del docente', () => {
    const p = planPublicar(entrada());
    expect(p.crear.map(({ expectedRev, data: d }) => [expectedRev, d!.day, d!.start, d!.end, d!.course_id, d!.user_id, d!.type])).toEqual([
      [0, 1, '08:00', '08:45', 'crs_a', 'usr_ana', 'clase'],
      [0, 1, '08:45', '09:30', 'crs_a', 'usr_ana', 'clase'],
      [0, 2, '08:00', '08:45', 'crs_b', '', 'clase'],
    ]);
    expect(p.crear.every((o) => /^blk_[A-Za-z0-9_-]{1,128}$/.test(o.id))).toBe(true);
    expect(p.avisos.sinCuenta).toEqual([{ nombre: 'Bruno Ejemplo', bloques: 1, motivo: 'sin cuenta vinculada' }]);
    expect(p.avisos.sinUbicar.map((x) => x.horas).sort()).toEqual([1, 2]);
  });

  it('publicar dos veces no duplica, y mover un bloque lo cambia en su lugar', () => {
    const saved = guardar(ops(planPublicar(entrada())));
    const again = planPublicar(entrada({ actuales: saved }));
    expect([ops(again).length, again.iguales]).toEqual([0, 3]);
    const movido = planPublicar(entrada({ actuales: saved }, { sessions: [ses('sts_1', 'A:sta_len', 3, 2, 2)] }));
    expect([movido.crear.length, movido.cambiar.length, movido.quitar.length]).toEqual([0, 2, 1]);
    expect(movido.cambiar[0]).toMatchObject({ expectedRev: 1, data: { day: 4 } });
    expect(guardar(ops(movido), saved)).toHaveLength(2);
  });

  it('si se cortó a medias, solo propone lo que falta', () => {
    const p = planPublicar(entrada());
    const mitad = guardar(p.crear.slice(0, 1));
    expect(planPublicar(entrada({ actuales: mitad })).crear.map((o) => o.id)).toEqual(p.crear.slice(1).map((o) => o.id));
  });

  it('al vincular la cuenta, la clase pasa a tener docente', () => {
    const saved = guardar(ops(planPublicar(entrada())));
    const p = planPublicar(entrada({ actuales: saved }, { teachers: [TEACHERS[0]!, rec('stt_bruno', { nombre: 'Bruno Ejemplo', user_id: 'usr_ana' })] }));
    expect(p.cambiar.map((o) => o.data!.user_id)).toEqual(['usr_ana']);
    expect(planPublicar(entrada({}, { teachers: [rec('stt_ana', { nombre: 'Ana Prueba', user_id: 'usr_ex' })] })).avisos.sinCuenta[0]!.motivo).toMatch(/inactiva/);
  });

  it('avisa vacantes, choques y cursos sin par, y acepta el curso elegido a mano', () => {
    const conVacante = planPublicar(entrada({}, { asignaciones: [asig('sta_len', 'len', 2, ['1MA'], 'stt_vac'), asig('sta_mat', 'mat', 1, ['1MA'], '')], sessions: [ses('sts_1', 'A:sta_len', 0, 0, 2), ses('sts_2', 'A:sta_mat', 0, 1)] }));
    expect(conVacante.avisos.vacantes.map((x) => x.bloques)).toEqual([2, 1]);
    expect(conVacante.avisos.sinCuenta).toEqual([]);
    expect(conVacante.avisos.choques).toHaveLength(2);
    expect(conVacante.avisos.cursosVacios).toEqual(['1° Medio B']);
    const sin = entrada({ courses: [COURSES[0]!, rec('crs_z', { name: 'Primero B', status: 'activo' })] });
    expect(planPublicar(sin)).toMatchObject({ clases: 2, avisos: { sinCurso: [{ id: '1MB', nombre: '1° Medio B' }] } });
    expect(planPublicar({ ...sin, cursoManual: { '1MB': 'crs_z' } })).toMatchObject({ clases: 3, avisos: { sinCurso: [] } });
  });

  it('una clase de varios cursos va una vez, con los cursos en el nombre', () => {
    const p = planPublicar(entrada({}, { asignaciones: [asig('sta_ele', 'fis', 2, ['1MA', '1MB'], 'stt_ana', { franja: 'Electivo 1' })], sessions: scheduleUnits([asig('sta_ele', 'fis', 2, ['1MA', '1MB'], 'stt_ana', { franja: 'Electivo 1' })], plan.asignaturas).map((u) => ses('sts_e', u.key, 0, 0, 2)) }));
    expect(p.crear).toHaveLength(2);
    expect(p.crear[0]!.data).toMatchObject({ course_id: '', user_id: 'usr_ana', subject: expect.stringMatching(/^1° Medio Electivo 1 · /) });
    expect(p.avisos.compartidas).toBe(2);
  });
});

describe('Simular y publicar · lo que no se toca sin avisar', () => {
  const saved = guardar(ops(planPublicar(entrada())));

  it('los bloques creados a mano se conservan y se avisa el cruce', () => {
    const mano = rec('blk_mano', { user_id: 'usr_ana', day: 1, start: '08:30', end: '09:00', type: 'coord', subject: 'Turno', course_id: '' });
    const p = planPublicar(entrada({ actuales: [...saved, mano] }));
    expect([ops(p).length, p.manuales, p.avisos.cruces]).toEqual([0, 1, ['lunes 08:30 · Turno']]);
    const q = planPublicar(entrada({ actuales: [...saved, mano], quitarManuales: true }));
    expect(q.quitar).toEqual([{ table: 'schedule_blocks', op: 'delete', id: 'blk_mano', expectedRev: 1 }]);
    expect(q.avisos.cruces).toEqual([]);
  });

  it('lo publicado y cambiado después en Horarios solo se reemplaza si se pide', () => {
    const editado = saved.map((b, i) => (i === 0 ? { ...b, rev: 5, space_id: 'spc_otra' } : b));
    const p = planPublicar(entrada({ actuales: editado }));
    expect([ops(p).length, p.cambiadosAMano]).toEqual([0, 1]);
    const q = planPublicar(entrada({ actuales: editado, pisarCambiados: true }));
    expect(q.cambiar).toMatchObject([{ expectedRev: 5, data: { space_id: '' } }]);
  });

  it('no lectivos y reuniones: solo con cuenta; apagarlos no borra los ya publicados', () => {
    const consejo = { id: 'act_1', titulo: 'Consejo de profesores', tipo: 'consejo' as const, dias: [2], ini: '16:00', fin: '17:30', destino: 'todos' as const, docentes: [] };
    const con = planPublicar(entrada({ noLectivos: true }, { actividades: [consejo] }));
    expect(con.noLectivos).toBe(1);
    expect(con.crear.find((o) => o.id.startsWith('blk_pln_'))!.data).toMatchObject({ user_id: 'usr_ana', day: 3, type: 'consejo', course_id: '' });
    const sin = planPublicar(entrada({ actuales: guardar(ops(con)) }));
    expect(ops(sin)).toEqual([]);
  });
});
