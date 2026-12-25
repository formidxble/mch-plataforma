import { describe, expect, it } from 'vitest';
import { coursesFromText, evaluationClashes, eventCourses, mergePair, placeClashes, repeatedPairs, sameTitle, shortList, spaceUses, timeRange, type ClashInput } from '../../apps/web/src/lib/choques';
import { endFrom, overrideOf, routineOn, skipDate } from '../../apps/web/src/lib/semana';
import type { Rec } from '../../apps/web/src/lib/sync';

const r = (id: string, extra: Record<string, unknown>): Rec => ({
  id,
  rev: 1,
  ...extra,
});

// Martes 13 de octubre de 2026 (datos inventados).
const DAY = '2026-10-13';
const spaces = [r('spc_gim', { name: 'Gimnasio' }), r('spc_lab', { name: 'Laboratorio de ciencias' }), r('spc_s1', { name: 'Sala 1' })];
const courses = [
  r('crs_1a', {
    name: '1° Básico A',
    ciclo: 'Primer ciclo',
    sala_id: 'spc_s1',
  }),
  r('crs_1b', { name: '1° Básico B', ciclo: 'Primer ciclo' }),
  r('crs_4a', { name: '4° Básico A', ciclo: 'Segundo ciclo' }),
  r('crs_m2', { name: '2° Medio A', ciclo: 'E. Media' }),
];
const base = (extra: Partial<ClashInput> = {}): ClashInput => ({
  events: [],
  matrix: [],
  blocks: [],
  bookings: [],
  suspensions: [],
  weeks: [],
  evaluations: [],
  spaces,
  courses,
  ...extra,
});

describe('horarios y lugares', () => {
  it('lee rangos, solo inicio o día completo', () => {
    expect(timeRange('09:00-10:30')).toEqual([540, 630]);
    expect(timeRange('9.15 a 10.00')).toEqual([555, 600]);
    expect(timeRange('11:00')).toEqual([660, 720]);
    expect(timeRange('')).toEqual([480, 1140]);
  });
  it('toma el lugar propio y el de cada línea con su hora', () => {
    const e = r('cal_1', {
      date: DAY,
      time: '10:00-12:00',
      space_id: 'spc_gim',
      detail_lines: ['08:00-09:00 | 1° Básico A | Ensayo | Laboratorio de ciencias', '| | Cierre | gimnasio'],
    });
    expect(spaceUses(e, spaces)).toEqual([
      { id: 'spc_gim', a: 600, b: 720 },
      { id: 'spc_lab', a: 480, b: 540 },
    ]);
  });
});

describe('cursos que nombra un texto', () => {
  it('reconoce nombre, nivel, ciclo, romanos y «todos»', () => {
    expect(coursesFromText('1° Básico A', courses)).toEqual(['crs_1a']);
    expect(coursesFromText('1° básicos', courses)).toEqual(['crs_1a', 'crs_1b']);
    expect(coursesFromText('Ensayo SIMCE 4° básicos', courses)).toEqual(['crs_4a']);
    expect(coursesFromText('SIMCE II° Medio', courses)).toEqual(['crs_m2']);
    expect(coursesFromText('Primer ciclo', courses)).toEqual(['crs_1a', 'crs_1b']);
    expect(coursesFromText('Todos los cursos', courses)).toHaveLength(4);
    expect(coursesFromText('Reunión con todos los profesores', courses)).toEqual([]);
    expect(coursesFromText('Taller', courses)).toEqual([]);
  });
  it('junta los cursos de la ficha y del detalle; el título solo si se pide', () => {
    const e = r('cal_1', {
      title: 'Prueba 2° Medio A',
      courses: ['crs_4a'],
      detail_lines: ['## Primer ciclo', '10:00 | | Ensayo |'],
    });
    expect([...eventCourses(e, courses)].sort()).toEqual(['crs_1a', 'crs_1b', 'crs_4a']);
    expect(eventCourses(e, courses, true).has('crs_m2')).toBe(true);
  });
});

describe('Cosas por resolver', () => {
  const mine = r('cal_new', {
    date: DAY,
    title: 'Feria científica',
    time: '10:00-11:30',
    space_id: 'spc_lab',
    courses: ['crs_1a'],
  });

  it('avisa el lugar ocupado por otra actividad, una fija, una clase o una reserva', () => {
    const input = base({
      events: [
        r('cal_o', {
          date: DAY,
          title: 'Charla de prueba',
          time: '11:00-12:00',
          space_id: 'spc_lab',
        }),
        r('cal_p', {
          date: DAY,
          title: 'Otra cosa',
          time: '08:00-09:00',
          space_id: 'spc_lab',
        }),
      ],
      matrix: [
        r('mtx_1', {
          category: 'TALLER_ACLE',
          day: 2,
          start: '09:30',
          end: '10:30',
          title: 'Taller de robótica',
          space_id: 'spc_lab',
        }),
      ],
      blocks: [
        r('blk_1', {
          day: 2,
          course_id: 'crs_4a',
          start: '10:00',
          end: '10:45',
          type: 'clase',
          subject: 'Ciencias',
          space_id: 'spc_lab',
        }),
      ],
      bookings: [
        r('res_1', {
          date: DAY,
          space_id: 'spc_lab',
          start: '11:00',
          end: '11:45',
          course_id: 'crs_1b',
          activity: 'Experimento',
        }),
      ],
    });
    expect(placeClashes(mine, input)).toEqual([
      'Laboratorio de ciencias: Charla de prueba (11:00-12:00)',
      'Laboratorio de ciencias: Taller de robótica (actividad fija 09:30–10:30)',
      'Laboratorio de ciencias: clase 4° Básico A Ciencias (10:00–10:45)',
      'Laboratorio de ciencias: reservado 1° Básico B Experimento (11:00–11:45)',
    ]);
  });
  it('usa la sala del curso y no cuenta clases de cursos sin clases, feriados ni la propia actividad', () => {
    const inSala = r('cal_new', {
      date: DAY,
      title: 'Visita',
      time: '08:30',
      detail_lines: ['| | Recorrido | Sala 1'],
    });
    const blocks = [
      r('blk_1', {
        day: 2,
        course_id: 'crs_1a',
        start: '08:00',
        end: '09:30',
        type: 'clase',
        subject: 'Lenguaje',
      }),
    ];
    expect(placeClashes(inSala, base({ blocks }))).toEqual(['Sala 1: clase 1° Básico A Lenguaje (08:00–09:30)']);
    expect(
      placeClashes(
        inSala,
        base({
          blocks,
          suspensions: [
            r('sus_1', {
              date_from: DAY,
              courses: ['crs_1a'],
              jornada: 'manana',
            }),
          ],
        }),
      ),
    ).toEqual([]);
    expect(
      placeClashes(
        inSala,
        base({
          blocks,
          events: [r('cal_f', { date: DAY, title: 'Feriado de prueba' })],
        }),
      ),
    ).toEqual([]);
    expect(placeClashes(inSala, base({ events: [inSala] }))).toEqual([]);
  });
  it('avisa cursos con evaluación ese día', () => {
    const input = base({
      evaluations: [
        r('evl_1', {
          date: DAY,
          course_id: 'crs_1a',
          titulo: 'Prueba unidad 2',
          asignatura: 'Lenguaje',
        }),
        r('evl_2', { date: DAY, course_id: 'crs_4a', titulo: 'Otra' }),
      ],
      events: [
        r('cal_s', {
          date: DAY,
          title: 'Ensayo SIMCE 1° básicos',
          time: '08:00-09:30',
        }),
        r('cal_d', {
          date: DAY,
          title: 'Evaluación docente',
          courses: ['crs_1a'],
        }),
      ],
    });
    expect(evaluationClashes(mine, input)).toEqual(['1° Básico A tiene Prueba unidad 2 (Lenguaje)', '1° Básico A tiene Ensayo SIMCE 1° básicos (08:00-09:30)']);
    expect(evaluationClashes({ ...mine, courses: [] }, input)).toEqual([]);
  });
  it('acorta la lista a cinco', () => {
    expect(shortList(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toEqual(['a', 'b', 'c', 'd', 'e', '…y 2 más']);
  });
});

describe('hitos del mensual repetidos en la semana', () => {
  it('compara nombres sin unir fragmentos cortos', () => {
    expect(sameTitle('SIMCE II° Medio', 'Simce 2° medio')).toBe(true);
    expect(sameTitle('Día del libro', 'Celebración Día del libro')).toBe(true);
    expect(sameTitle('1° Ciclo', 'Autocuidado HPV1 - 1° Ciclo')).toBe(false);
    expect(sameTitle('Acto', 'Acto cívico de prueba')).toBe(false);
  });
  it('empareja el hito con la actividad semanal del mismo día y los une', () => {
    const a = r('cal_m', {
      date: DAY,
      title: 'Día del libro',
      section: 'ESTUDIANTES',
      monthly: true,
      detail_lines: ['## Básica'],
    });
    const b = r('cal_w', {
      date: DAY,
      title: 'Celebración Día del libro',
      section: 'INFO',
      monthly: false,
      time: '10:00-12:00',
      space_id: 'spc_gim',
      detail_lines: ['## Básica', '10:00 Lectura'],
    });
    const other = r('cal_x', {
      date: '2026-10-14',
      title: 'Día del libro',
      monthly: false,
    });
    expect(repeatedPairs([a, b, other]).map(([x, y]) => [x.id, y.id])).toEqual([['cal_m', 'cal_w']]);
    expect(mergePair(a, b)).toMatchObject({
      id: 'cal_m',
      title: 'Día del libro',
      monthly: true,
      time: '10:00-12:00',
      space_id: 'spc_gim',
      section: 'INFO',
      detail_lines: ['## Básica', '10:00 Lectura'],
      origin: 'Calendario anual + semanal',
    });
  });
});

describe('cambiar una actividad fija en una fecha', () => {
  const m = r('mtx_1', {
    category: 'REUNION_FIJA',
    day: 2,
    start: '15:30',
    end: '17:00',
    title: 'Reunión de Departamento Ciencias',
    space_id: 'spc_lab',
    valid_from: '2026-03-01',
    excluded_dates: ['2026-11-10', '2026-09-08'],
  });
  it('quita solo una fecha', () => {
    const q = skipDate(m, DAY);
    expect(q.excluded_dates).toEqual(['2026-09-08', '2026-10-13', '2026-11-10']);
    expect(routineOn({ matrix: [q], events: [], weeks: [] }, DAY, ['REUNION_FIJA'])).toEqual([]);
    expect(routineOn({ matrix: [q], events: [], weeks: [] }, '2026-10-20', ['REUNION_FIJA'])).toHaveLength(1);
  });
  it('la termina desde una fecha o pide eliminarla si no empezó', () => {
    const f = endFrom(m, DAY)!;
    expect(f).toMatchObject({
      valid_to: '2026-10-12',
      excluded_dates: ['2026-09-08'],
    });
    expect(routineOn({ matrix: [f], events: [], weeks: [] }, '2026-10-06', ['REUNION_FIJA'])).toHaveLength(1);
    expect(routineOn({ matrix: [f], events: [], weeks: [] }, DAY, ['REUNION_FIJA'])).toEqual([]);
    expect(endFrom(m, '2026-03-01')).toBeNull();
  });
  it('prepara la actividad que la reemplaza ese día', () => {
    expect(overrideOf(m, DAY)).toMatchObject({
      date: DAY,
      title: 'Reunión de Departamento Ciencias',
      time: '15:30-17:00',
      section: 'UTP',
      monthly: false,
      space_id: 'spc_lab',
      fixed_override_id: 'mtx_1',
    });
  });
});
