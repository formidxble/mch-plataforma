import { describe, expect, it } from 'vitest';
import { parseDetail } from '../../apps/web/src/lib/detalle';
import {
  bulletin,
  meetingKind,
  meetingShortTitle,
  monthCounts,
  monthDayEvents,
  monthGrid,
  possibleDuplicates,
  routineOn,
  serializeDetail,
  shortName,
  staffBlocks,
  weekModel,
  weekTag,
} from '../../apps/web/src/lib/semana';
import type { Rec } from '../../apps/web/src/lib/sync';

const r = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 1, ...extra });

// Semana del lunes 12 al viernes 16 de octubre de 2026 (datos inventados).
const MON = '2026-10-12';
const weeks = [
  r('wk_1', { inicio: '2026-09-28', fin: '2026-10-02', tipo: 'lectiva', semestre: 2 }),
  r('wk_2', { inicio: '2026-10-05', fin: '2026-10-09', tipo: 'lectiva', semestre: 2 }),
  r('wk_3', { inicio: '2026-10-12', fin: '2026-10-16', tipo: 'lectiva', semestre: 2 }),
  r('wk_4', { inicio: '2026-10-19', fin: '2026-10-23', tipo: 'receso', semestre: 2, etiqueta: 'Receso de primavera' }),
];
const users = [
  r('usr_a', { nombres: 'Paula Andrea', apellidos: 'Prueba Ficticia', status: 'active', cumpleanos: '10-13' }),
  r('usr_b', { nombres: 'Tomás', apellidos: 'Ejemplo', status: 'active', cumpleanos: '10-17' }),
];
const events = [
  r('cal_fer', { date: MON, title: 'Feriado de prueba', section: 'INFO', monthly: true }),
  r('cal_e1', { date: '2026-10-13', title: 'Muestra de danza', section: 'ESTUDIANTES', time: '10:00-13:00', monthly: true }),
  r('cal_e2', { date: '2026-10-13', title: 'Aniversario', section: 'ESTUDIANTES', monthly: true, detail_lines: ['08:00 | | Bienvenida | Sala', '## E. Media', '09:00 Juegos'] }),
  r('cal_u1', { date: '2026-10-14', title: 'Calendario evaluaciones', section: 'UTP', monthly: false }),
  r('cal_c1', { date: '2026-10-14', title: 'Consejo de profesores', section: 'COLEGIO', monthly: true }),
  r('cal_x1', { date: '2026-10-14', title: 'Red UTP comunal', section: 'EXTERNA', time: '09:00-12:30', monthly: false }),
];
const matrix = [
  r('mtx_c', { category: 'REUNION_FIJA', day: 3, start: '16:00', end: '17:30', title: 'Consejo de Profesores Básica' }),
  r('mtx_d1', { category: 'REUNION_FIJA', day: 3, start: '15:00', end: '16:00', title: 'Reunión de Departamento Historia', space_id: 'spc_1' }),
  r('mtx_d2', { category: 'REUNION_FIJA', day: 3, start: '14:45', end: '15:45', title: 'Reunión de Departamento Lenguaje' }),
  r('mtx_p', { category: 'REUNION_FIJA', day: 2, start: '12:30', end: '13:30', title: 'Trabajo colaborativo PIE 2° ciclo' }),
  r('mtx_t', { category: 'TALLER_ACLE', day: 2, start: '15:00', end: '16:30', title: 'Taller de Ajedrez' }),
  r('mtx_r', { category: 'REFORZAMIENTO', day: 2, start: '10:00', end: '11:00', title: 'Reforzamiento Lenguaje 5°' }),
  r('mtx_v', { category: 'TALLER_ACLE', day: 1, start: '15:00', end: '16:00', title: 'Taller en feriado' }),
];
const absences = [r('abs_1', { user_id: 'usr_a', date_from: MON, date_to: '2026-10-13' }), r('abs_2', { user_id: 'usr_b', date_from: '2026-10-13', date_to: '2026-10-13' })];
const model = weekModel({ monday: MON, events, matrix, users, absences, weeks });
const names = { person: shortName, space: (id: string) => (id === 'spc_1' ? 'Sala 1' : ''), course: (id: string) => id };

describe('semana', () => {
  it('encabezado con la semana de clases, el rango y el semestre', () => {
    expect(model.title).toBe('Semana 3 de clases');
    expect(model.subtitle).toBe('12 Oct al 16 Oct 2026 · Semestre 2');
    expect(weekModel({ monday: '2026-10-19', events: [], matrix: [], users: [], absences: [], weeks }).title).toBe('Receso de primavera');
    expect(weekModel({ monday: '2027-01-04', events: [], matrix: [], users: [], absences: [], weeks }).subtitle).toContain('fuera del año lectivo');
  });

  it('ausencias por día, información y cumpleaños (los del fin de semana van el viernes)', () => {
    expect(model.days.map((d) => d.absences)).toEqual([1, 2, 0, 0, 0]);
    expect(model.days[0]!.info.map((e) => e.id)).toEqual(['cal_fer']);
    expect(model.days[1]!.birthdays.map((b) => b.user.id)).toEqual(['usr_a']);
    expect(model.days[4]!.birthdays.map((b) => [b.date, b.user.id])).toEqual([['2026-10-17', 'usr_b']]);
    expect(model.count).toBe(6);
  });

  it('estudiantes por hora (sin hora primero, el detalle cuenta como hora)', () => {
    expect(model.days[1]!.students.map((e) => e.id)).toEqual(['cal_e2', 'cal_e1']);
  });

  it('el consejo del calendario reemplaza al consejo fijo; los departamentos se agrupan y las externas van al final', () => {
    const staff = model.days[2]!.staff;
    expect(staff.map((b) => (b.kind === 'event' ? b.e.id : b.kind === 'group' ? `${b.label}:${b.items.map((m) => m.id).join(',')}` : b.kind))).toEqual([
      'cal_u1',
      'Reuniones de departamento:mtx_d2,mtx_d1',
      'cal_c1',
      'cal_x1',
    ]);
    const consejo = staff.find((b) => b.kind === 'event' && b.e.id === 'cal_c1');
    expect(consejo && consejo.kind === 'event' ? consejo.fixed?.id : null).toBe('mtx_c');
  });

  it('un evento con fixed_override_id cambia solo esa reunión fija', () => {
    const fixed = routineOn({ matrix, events, weeks }, '2026-10-14', ['REUNION_FIJA']);
    const blocks = staffBlocks([r('cal_o', { date: '2026-10-14', title: 'Departamento de Historia: cambio de sala', section: 'UTP', fixed_override_id: 'mtx_d1' })], fixed);
    const group = blocks.find((b) => b.kind === 'group' && b.meeting === 'DEPTO');
    expect(group && group.kind === 'group' ? group.items.map((m) => m.id) : []).toEqual(['mtx_d2']);
  });

  it('talleres y reforzamientos de weekly_matrix, pero no en un feriado ni en receso', () => {
    expect(model.days[1]!.tal.map((m) => m.id)).toEqual(['mtx_t']);
    expect(model.days[1]!.ref.map((m) => m.id)).toEqual(['mtx_r']);
    expect(model.days[0]!.tal).toEqual([]);
    expect(routineOn({ matrix, events: [], weeks }, '2026-10-19', ['TALLER_ACLE'])).toEqual([]);
  });

  it('orden cronológico: todo el día por hora con los grupos y talleres', () => {
    expect(model.days[1]!.chrono.map((b) => (b.kind === 'event' ? b.e.id : b.kind === 'group' ? b.meeting : b.kind))).toEqual(['cal_e2', 'cal_e1', 'ref', 'PIE', 'tal']);
  });

  it('posibles duplicados del mismo día', () => {
    const d = possibleDuplicates([r('a', { title: 'SIMCE II° Medio' }), r('b', { title: 'Simce 2° medio' }), r('c', { title: 'Acto' }), r('d', { title: 'Acto' })]);
    expect([...d]).toEqual(['b', 'd']);
    expect([...possibleDuplicates([r('a', { title: 'Ensayo general SIMCE' }), r('b', { title: 'Ensayo general SIMCE 4° básico' })])]).toEqual(['b']);
  });

  it('tipo de reunión y título dentro del grupo', () => {
    expect(meetingKind('Trabajo Colaborativo PIE')).toBe('PIE');
    expect(meetingKind('Reunión coordinadores de departamento')).toBe('GEN');
    expect(meetingKind('Consejo escolar')).toBe('GEN');
    expect(meetingShortTitle(r('m', { title: 'Reunión de Departamento Historia' }))).toBe('Historia');
  });
});

describe('boletín del viernes', () => {
  it('por bandas, con el detalle, los grupos y los talleres', () => {
    const { text, subject } = bulletin(model, names);
    expect(subject).toBe('Boletín semanal · Semana 3 de clases');
    const lines = text.split('\n');
    expect(lines[0]).toBe('BOLETÍN SEMANAL — Semana 3 de clases (12 Oct al 16 Oct)');
    expect(text).toContain('INFORMACIÓN\n  LUNES 12 Oct\n   [!] Feriado de prueba\n  MARTES 13 Oct\n   ¡FELIZ CUMPLEAÑOS! Paula Prueba');
    expect(text).toContain('   • Aniversario\n       08:00 Bienvenida (Sala)\n       -- E. Media --\n       09:00 Juegos');
    expect(text).toContain('   • Reuniones de departamento:\n       14:45–15:45 Lenguaje\n       15:00–16:00 Historia (Sala 1)');
    expect(text).toContain('   • 16:00-17:30 Consejo de profesores');
    expect(text).toContain('TALLERES Y REFORZAMIENTOS\n  MARTES 13 Oct\n   • Reforzamiento:\n       10:00–11:00 Reforzamiento Lenguaje 5°\n   • Talleres extraescolares:');
  });

  it('en orden cronológico, por día', () => {
    const { text } = bulletin(model, names, true);
    expect(text).not.toContain('ACTIVIDADES ESTUDIANTES');
    expect(text).toContain('MARTES 13 Oct\n   ¡FELIZ CUMPLEAÑOS! Paula Prueba\n   • Aniversario');
  });
});

describe('calendario', () => {
  it('grilla de lunes a domingo con los meses vecinos', () => {
    const g = monthGrid('2026-10');
    expect(g[0]).toBe('2026-09-28');
    expect(g.at(-1)).toBe('2026-11-01');
    expect(g.length % 7).toBe(0);
  });

  it('solo los hitos del mes, filtrables por sección, información primero', () => {
    expect(monthCounts(events).get('2026-10')).toBe(4);
    expect(monthDayEvents(events, '2026-10-14').map((e) => e.id)).toEqual(['cal_c1']);
    expect(monthDayEvents(events, '2026-10-13', 'ESTUDIANTES').map((e) => e.id)).toEqual(['cal_e2', 'cal_e1']);
    expect(monthDayEvents([...events, r('cal_i', { date: '2026-10-14', title: 'Plazo notas', section: 'INFO', monthly: true, time: '18:00' })], '2026-10-14').map((e) => e.id)).toEqual(['cal_i', 'cal_c1']);
  });

  it('etiqueta de semana lectiva en el lunes', () => {
    expect(weekTag(weeks, '2026-09-28')).toBe('S1');
    expect(weekTag(weeks, '2026-10-12')).toBe('S3');
    expect(weekTag(weeks, '2026-10-19')).toBe('Receso');
    expect(weekTag(weeks, '2026-10-13')).toBe('');
  });
});

describe('detalle del formulario', () => {
  it('ida y vuelta con parseDetail', () => {
    const rows = [{ hora: '08:00', curso: '', act: 'Ingreso', lugar: '' }, { sub: 'E. Media' }, { hora: '09:00', curso: '2° Medio', act: 'Acto', lugar: 'Gimnasio' }, { hora: '', curso: '', act: 'Básica', lugar: '' }, { hora: '', curso: '', act: '', lugar: '' }];
    const lines = serializeDetail(rows);
    expect(lines).toEqual(['08:00 Ingreso', '## E. Media', '09:00 | 2° Medio | Acto | Gimnasio', '|  | Básica |']);
    expect(parseDetail(lines)).toEqual(rows.slice(0, 4));
  });
});
