import { describe, expect, it } from 'vitest';
import {
  boardRow,
  contratoDeAula,
  coursesLabel,
  cronoDeAula,
  DEFAULT_6535,
  filterAndSort,
  fmtN,
  headships,
  maxAula,
  nameParts,
  staffCourses,
  statusChips,
  statusText,
  teacherLoad,
  totals,
  type BoardRow,
} from '../../apps/web/src/lib/dotacion';
import type { Rec } from '../../apps/web/src/lib/sync';

const r = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 1, ...extra });
const cfg = r('stc_2027', {
  anio: 2027,
  cursos: [
    { id: '1MA', nombre: '1° Medio A', ciclo: 'Media', orden: 17 },
    { id: '1BA', nombre: '1° Básico A', ciclo: 'Primer ciclo', orden: 1 },
    { id: '1MB', nombre: '1° Medio B', ciclo: 'Media', orden: 18 },
  ],
});
const courses = staffCourses(cfg);

const tA = r('stt_a', { anio: 2027, nombre: 'Ana María Prueba Ejemplo', depto: 'Lenguaje', ciclo: 'Media', horas: { sr_tit: 30, sep_cta: 6 } });
const tB = r('stt_b', { anio: 2027, nombre: 'EJEMPLO SOTO BRUNO ANDRÉS', depto: 'Matemática', horas: { sr_tit: 20 } });
const tC = r('stt_c', { anio: 2027, nombre: 'Profesor PIE vacante', vacante: true, horas: { pie_tit: 10 } });
const tD = r('stt_d', { anio: 2027, nombre: 'Carla de la Fuente Rojas', horas: { pie_cta: 10 } });
const asg = [
  r('sta_1', { docente_id: 'stt_a', asignatura: 'len', tipo: 'SR', horas: 6, cursos: ['1MA'] }),
  r('sta_2', { docente_id: 'stt_a', asignatura: 'len', tipo: 'SR', horas: 6, cursos: ['1MB'] }),
  r('sta_3', { docente_id: 'stt_a', asignatura: 'ori', tipo: 'SR', horas: 1, cursos: ['1MA'] }),
  r('sta_4', { docente_id: 'stt_b', asignatura: 'mat', tipo: 'SR', horas: 20, cursos: ['1MA', '1MB'] }),
  r('sta_5', { docente_id: 'stt_d', asignatura: 'pie', tipo: 'PIE', horas: 9, cursos: ['1BA'] }),
  r('sta_6', { docente_id: '', asignatura: 'tec', tipo: 'SR', horas: 2, cursos: ['1BA'] }),
];
const rows = [tA, tB, tC, tD].map((t) => boardRow(t, asg, courses, DEFAULT_6535));
const row = (id: string) => rows.find((x) => x.teacher.id === id)!;

describe('dotación: tabla 65/35', () => {
  it('máximo de aula por contrato y contrato requerido por horas de aula', () => {
    expect(maxAula(44)).toBe(38);
    expect(maxAula(50)).toBe(38);
    expect(maxAula(30)).toBe(26);
    expect(maxAula(0)).toBe(0);
    expect(maxAula(30.4)).toBe(26);
    expect(contratoDeAula(26)).toBe(30);
    expect(contratoDeAula(23)).toBe(26); // 26 y 27 dan 23: el menor
    expect(contratoDeAula(0)).toBe(0);
    expect(contratoDeAula(39)).toBeNull();
    expect(cronoDeAula(26)).toBeCloseTo(30, 0);
    // Una tabla propia del año reemplaza a la de referencia.
    expect(maxAula(30, { 30: 25, 44: 38 })).toBe(25);
  });

  it('formatea como la planilla', () => {
    expect(fmtN(6)).toBe('6');
    expect(fmtN(2.5)).toBe('2,5');
  });
});

describe('dotación: carga y estado de cada docente', () => {
  it('suma las horas por tipo y calcula disponibles SR, SEP y PIE', () => {
    const c = teacherLoad(tA, asg);
    expect(c).toMatchObject({ aula: 13, contrato: 36, sr: 30, sep: 6, pie: 0, maxSr: 26, difSr: 13, dispSep: 6 });
    expect(row('stt_a')).toMatchObject({ req: 15, excede: false, dispSr: 13, dispSep: 6, jef: '1° Medio A', depto: 'Lenguaje · Media' });
    expect(statusText(row('stt_a'))).toBe('13 SR disp. · 6 SEP disp.');
  });

  it('marca sobre el máximo, vacantes y PIE', () => {
    expect(row('stt_b')).toMatchObject({ sobreSr: true, dispSr: 0 });
    expect(statusChips(row('stt_b'))[0]).toMatchObject({ text: '+3 SR sobre', tone: 'over', type: 'SR' });
    expect(statusText(row('stt_c'))).toBe('Vacante');
    expect(statusText(row('stt_d'))).toBe('PIE OK');
    expect(statusText(boardRow(r('stt_e', { horas: {} }), asg, courses, DEFAULT_6535))).toBe('Sin contrato');
    expect(statusText(boardRow(r('stt_f', { horas: { sr_tit: 25, sr_cta: 13, sep_tit: 10 } }), [], courses, DEFAULT_6535))).toBe('Contrato 48 h · 33 SR disp. · 10 SEP disp.');
  });

  it('excedido: ningún contrato alcanza, se estima con crono', () => {
    const many = [r('sta_x', { docente_id: 'stt_a', asignatura: 'len', tipo: 'SR', horas: 40, cursos: ['1MA'] })];
    expect(boardRow(tA, many, courses, DEFAULT_6535)).toMatchObject({ excede: true, req: 47 });
  });

  it('jefatura según Orientación, en el orden de los cursos', () => {
    expect(headships('stt_a', asg, courses)).toEqual(['1° Medio A']);
    expect(headships('stt_b', asg, courses)).toEqual([]);
  });
});

describe('dotación: nombres', () => {
  it('primer nombre y primer apellido, con partículas y formato de nómina en mayúsculas', () => {
    expect(nameParts(tA)).toEqual({ nombre: 'Ana', apellido: 'Prueba', corto: 'Ana Prueba' });
    expect(nameParts(tB)).toEqual({ nombre: 'Bruno', apellido: 'Ejemplo', corto: 'Bruno Ejemplo' });
    expect(nameParts(tD).corto).toBe('Carla de la Fuente');
    expect(nameParts(tC).corto).toBe('Profesor PIE vacante');
    expect(nameParts(tA, r('usr_1', { nombres: 'Ana María', apellidos: 'Prueba Ejemplo' })).corto).toBe('Ana Prueba');
  });
});

describe('dotación: filtros, orden y totales', () => {
  const ids = (list: BoardRow[]) => list.map((x) => x.teacher.id);
  it('filtra por estado y busca sin tildes', () => {
    const go = (filter: Parameters<typeof filterAndSort>[1]['filter'], q = '') => ids(filterAndSort(rows, { q, filter, sort: 'apellido', dir: 1 }));
    expect(go('sobre')).toEqual(['stt_b']);
    expect(go('dispSr')).toEqual(['stt_a']);
    expect(go('dispSep')).toEqual(['stt_a']);
    expect(go('vacante')).toEqual(['stt_c']);
    expect(go('sin')).toEqual(['stt_c']);
    expect(go('', 'matematica')).toEqual(['stt_b']);
  });

  it('ordena por apellido, por número y por estado (primero quienes están sobre el máximo)', () => {
    expect(ids(filterAndSort(rows, { q: '', filter: '', sort: 'apellido', dir: 1 }))).toEqual(['stt_d', 'stt_b', 'stt_c', 'stt_a']);
    expect(ids(filterAndSort(rows, { q: '', filter: '', sort: 'ped', dir: -1 }))).toEqual(['stt_b', 'stt_a', 'stt_d', 'stt_c']);
    expect(ids(filterAndSort(rows, { q: '', filter: '', sort: 'estado', dir: 1 }))[0]).toBe('stt_b');
    expect(ids(filterAndSort(rows, { q: '', filter: '', sort: 'jef', dir: 1 }))[0]).toBe('stt_a');
  });

  it('totales sin contar disponibles de vacantes; cursos resumidos', () => {
    expect(totals(rows)).toMatchObject({ aula: 42, sr: 50, sep: 6, pie: 20, contrato: 76, dispSr: 13, dispSep: 6 });
    expect(coursesLabel(['1MA', '1MB'], courses)).toBe('1° Medio A, 1° Medio B');
    expect(coursesLabel(['1MA', '1MB', '1BA'], courses)).toBe('3 cursos');
    expect(courses.map((c) => c.id)).toEqual(['1BA', '1MA', '1MB']);
  });
});
