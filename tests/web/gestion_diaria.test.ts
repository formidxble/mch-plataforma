import { describe, expect, it } from 'vitest';
import {
  absenceLabel,
  birthdayLabel,
  birthdaysBetween,
  dailyReport,
  declaredHours,
  fmtHours,
  jornadaLabel,
  reportText,
  scheduleHours,
  splitSuspensions,
  weekSheet,
} from '../../apps/web/src/lib/gestionDiaria';
import type { Rec } from '../../apps/web/src/lib/sync';

const r = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 1, ...extra });
const users = [
  r('usr_a', { nombres: 'Ana', apellidos: 'Prueba', status: 'active', cumpleanos: '05-06' }),
  r('usr_b', { nombres: 'Beto', apellidos: 'Prueba', status: 'active', cumpleanos: '05-09' }),
  r('usr_c', { nombres: 'Ceci', apellidos: 'Prueba', status: 'inactive', cumpleanos: '05-06' }),
  r('usr_d', { nombres: 'Dani', apellidos: 'Prueba', status: 'active', cumpleanos: '12-31' }),
];
const courses = [r('crs_1a', { name: '1° Básico A', orden: 1 }), r('crs_2a', { name: '2° Básico A', orden: 2 })];

describe('cumpleaños', () => {
  it('solo funcionarios activos, por fecha y cruzando el fin de año', () => {
    expect(birthdaysBetween(users, '2026-05-04', '2026-05-10').map((b) => [b.date, b.user.id])).toEqual([
      ['2026-05-06', 'usr_a'],
      ['2026-05-09', 'usr_b'],
    ]);
    expect(birthdaysBetween(users, '2026-12-28', '2027-01-03').map((b) => b.user.id)).toEqual(['usr_d']);
    expect(birthdayLabel('03-14')).toBe('14 de marzo');
  });
});

describe('cursos sin clases y parte diario', () => {
  const date = '2026-05-06'; // miércoles
  const input = {
    date,
    users,
    courses,
    spaces: [r('spc_lab', { name: 'Laboratorio' })],
    absences: [r('abs_1', { user_id: 'usr_b', date_from: '2026-05-05', date_to: '2026-05-07', kind: 'licencia', jornada: 'completa', block_coverages: [{ date, start: '08:00', end: '09:30', user_id: 'usr_a' }, { date: '2026-05-07', start: '10:00', end: '11:00', user_id: 'usr_a' }] })],
    suspensions: [r('sus_1', { date_from: date, date_to: date, courses: ['crs_2a', 'crs_1a'], jornada: 'tarde', reason: 'Jornada de reflexión' })],
    events: [r('cal_2', { date, time: '15:00', section: 'UTP', title: 'Consejo' }), r('cal_1', { date, time: '', section: 'INFO', title: 'Aviso general' }), r('cal_3', { date, time: '10:00', section: 'ESTUDIANTES', title: 'Feria', courses: ['crs_1a'], space_id: 'spc_lab' })],
    matrix: [r('mtx_1', { category: 'TALLER_ACLE', day: 3, start: '15:30', end: '17:00', title: 'Ajedrez' }), r('mtx_2', { category: 'TALLER_ACLE', day: 3, start: '15:30', end: '17:00', title: 'Fútbol', excluded_dates: [date] })],
  };

  it('arma los grupos en orden, con coberturas del día y talleres vigentes', () => {
    const g = dailyReport(input);
    expect(g.map((x) => x.title)).toEqual(['Ausencias y coberturas', 'Cursos sin clases', 'Actividades del día', 'Talleres', 'Cumpleaños']);
    expect(g[0]!.rows[0]).toEqual({ when: 'Jornada completa', lines: ['Beto Prueba — Licencia médica', '08:00–09:30 cubre Ana Prueba'] });
    expect(g[1]!.rows[0]).toMatchObject({ when: 'Tarde', lines: ['1° Básico A, 2° Básico A', 'Jornada de reflexión'], warn: true });
    expect(g[2]!.rows.map((x) => x.lines[0])).toEqual(['Aviso general', 'Feria', 'Consejo']);
    expect(g[2]!.rows[1]!.lines[1]).toBe('1° Básico A · Laboratorio');
    expect(g[3]!.rows.map((x) => x.lines[0])).toEqual(['Ajedrez']);
    expect(g[4]!.rows[0]!.lines[0]).toBe('Ana Prueba');
    const text = reportText('Parte diario', g);
    expect(text).toContain('CURSOS SIN CLASES');
    expect(text).toContain('- Tarde · 1° Básico A, 2° Básico A');
    expect(reportText('Parte', [])).toContain('Sin novedades');
  });

  it('separa vigentes de pasados y entiende las jornadas del sistema anterior', () => {
    const { current, past } = splitSuspensions([r('a', { date_from: '2026-04-01', date_to: '2026-04-02' }), r('b', { date_from: '2026-05-10' }), r('c', { date_from: '2026-05-01', date_to: '2026-05-08' })], '2026-05-06');
    expect(current.map((x) => x.id)).toEqual(['c', 'b']);
    expect(past.map((x) => x.id)).toEqual(['a']);
    expect(jornadaLabel('mañana')).toBe('Mañana');
    expect(jornadaLabel('11:00-14:00')).toBe('11:00–14:00');
    expect(absenceLabel('admin_medio')).toBe('Medio día administrativo');
    expect(absenceLabel('salida_x')).toBe('Salida x');
  });

  it('hoja semanal: estudiantes y funcionarios por día; cumpleaños del fin de semana el viernes', () => {
    const days = weekSheet({ monday: '2026-05-04', users, courses, events: input.events, suspensions: input.suspensions });
    expect(days).toHaveLength(5);
    const wed = days[2]!;
    expect(wed.students.map((b) => b.kind)).toEqual(['SIN_CLASES', 'ESTUDIANTES']);
    expect(wed.staff.map((b) => b.title)).toEqual(['Aviso general', 'Consejo', 'Cumpleaños: Ana Prueba']);
    expect(days[4]!.staff.map((b) => [b.title, b.sub])).toEqual([['Cumpleaños: Beto Prueba', 'fin de semana']]);
  });
});

describe('horas del personal', () => {
  it('suma el horario por tipo (sin colación) y lee horas declaradas en ambos formatos', () => {
    const blocks = [r('b1', { user_id: 'usr_a', start: '08:00', end: '09:30', type: 'clase' }), r('b2', { user_id: 'usr_a', start: '13:00', end: '13:45', type: 'colacion' }), r('b3', { user_id: 'usr_a', start: '14:00', end: '15:00', type: 'clase' }), r('b4', { user_id: 'usr_b', start: '08:00', end: '09:00', type: 'clase' })];
    const h = scheduleHours(blocks, 'usr_a');
    expect(h.byType.map((x) => [x.type, x.hours])).toEqual([
      ['clase', 2.5],
      ['colacion', 0.75],
    ]);
    expect(h.total).toBe(2.5);
    expect(fmtHours(28.5)).toBe('28:30');
    expect(declaredHours(r('u', { horas: { contrato: '44', lectivas: '28:30', no_lectivas: 15.5 } }))).toEqual({ contrato: 44, lectivas: 28.5, no_lectivas: 15.5 });
    expect(declaredHours(r('u', {}))).toBeNull();
  });
});
