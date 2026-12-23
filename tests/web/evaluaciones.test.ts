import { describe, expect, it } from 'vitest';
import type { Catalog } from '../../apps/web/src/lib/catalog';
import { byDate, calendarText, catalogCourseFor, monthGrid, monthLabel, overloadedDays, shiftMonth, subjectsForCourse, summativeCount, typeLabel } from '../../apps/web/src/lib/evaluaciones';
import type { Rec } from '../../apps/web/src/lib/sync';

const e = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 1, course_id: 'crs_1ba', asignatura: 'matematica', tipo: 'prueba', titulo: `Evaluación ${id}`, ...extra });

describe('calendario de evaluaciones', () => {
  it('cuadrícula de lunes a viernes que cubre el mes', () => {
    const g = monthGrid('2026-05');
    expect(g[0]!.map((c) => c.date)).toEqual(['2026-04-27', '2026-04-28', '2026-04-29', '2026-04-30', '2026-05-01']);
    expect(g[0]![4]).toMatchObject({ day: 1, inMonth: true });
    expect(g.at(-1)!.map((c) => c.date)).toEqual(['2026-05-25', '2026-05-26', '2026-05-27', '2026-05-28', '2026-05-29']);
    // Un mes que termina en sábado no agrega una semana vacía.
    expect(monthGrid('2026-02').flat().filter((c) => c.inMonth)).toHaveLength(20);
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(monthLabel('2026-09')).toBe('Septiembre 2026');
  });

  it('cuenta las sumativas del curso por día y marca los días sobrecargados', () => {
    const list = [e('a', { date: '2026-05-12' }), e('b', { date: '2026-05-12', tipo: 'trabajo' }), e('c', { date: '2026-05-12', tipo: 'formativa' }), e('d', { date: '2026-05-12', course_id: 'crs_2ba' })];
    expect(summativeCount(list, 'crs_1ba', '2026-05-12')).toBe(2);
    expect(summativeCount(list, 'crs_1ba', '2026-05-12', 'a')).toBe(1);
    expect(overloadedDays(list).size).toBe(0);
    expect([...overloadedDays([...list, e('f', { date: '2026-05-12', tipo: 'control' })])]).toEqual(['2026-05-12']);
    expect(byDate(list).get('2026-05-12')).toHaveLength(4);
  });

  it('asignaturas y curso del catálogo según el nivel del curso del colegio', () => {
    const cat = {
      cursos: [
        { id: '1b', nombre: '1° Básico', niveles: ['1b'] },
        { id: '3m', nombre: '3° Medio', niveles: ['3m'] },
        { id: '3m4m', nombre: '3° y 4° Medio', niveles: ['3m', '4m'] },
      ],
      asignaturas: [
        { id: 'matematica', nombre: 'Matemática' },
        { id: 'filosofia', nombre: 'Filosofía' },
        { id: 'artes-visuales', nombre: 'Artes Visuales' },
      ],
      oas: [
        { id: 'o1', curso: '1b', asignatura: 'matematica' },
        { id: 'o2', curso: '1b', asignatura: 'artes-visuales' },
        { id: 'o3', curso: '3m4m', asignatura: 'filosofia' },
        { id: 'o4', curso: '3m', asignatura: 'matematica' },
      ],
    } as unknown as Catalog;
    expect(subjectsForCourse(cat, e('crs_1ba', { name: '1° Básico A' }) as Rec).map((a) => a.id)).toEqual(['artes-visuales', 'matematica']);
    expect(subjectsForCourse(cat, { id: 'crs_3mb', rev: 1, name: '3° Medio B' }).map((a) => a.id)).toEqual(['filosofia', 'matematica']);
    expect(subjectsForCourse(cat, { id: 'crs_x', rev: 1, name: 'Taller' })).toHaveLength(3);
    expect(catalogCourseFor(cat, { id: 'crs_3mb', rev: 1 }, 'filosofia')).toBe('3m4m');
    expect(catalogCourseFor(cat, { id: 'crs_3mb', rev: 1 }, 'matematica')).toBe('3m');
  });

  it('texto para copiar, ordenado por fecha', () => {
    const txt = calendarText([e('b', { date: '2026-05-14', tipo: 'trabajo', titulo: 'Maqueta' }), e('a', { date: '2026-05-12', titulo: 'Fracciones' })], { month: '2026-05', courseName: () => '1° Básico A', subjectName: () => 'Matemática' });
    expect(txt.split('\n')).toEqual(['Calendario de evaluaciones · Mayo 2026', 'Todos los cursos', '', '12/05 · 1° Básico A · Matemática · Prueba escrita: Fracciones', '14/05 · 1° Básico A · Matemática · Trabajo / proyecto: Maqueta']);
    expect(typeLabel('nada')).toBe('Evaluación');
  });
});
