import { describe, expect, it } from 'vitest';
import { ownFields, swapPlan } from '../../apps/web/src/lib/horarios';
import type { Rec } from '../../apps/web/src/lib/sync';

const blk = (id: string, day: number, start: string, end: string): Rec => ({ id, rev: 3, day, start, end, type: 'clase', course_id: 'crs_a', subject: id });

describe('swapPlan (arrastrar en Horarios)', () => {
  it('mueve a una celda vacía conservando la duración', () => {
    const plan = swapPlan([blk('a', 1, '08:00', '08:45')], 'M1|1', 'M3|2');
    expect(plan.error).toBeUndefined();
    expect(plan.swapped).toBe(false);
    expect(plan.moves.map((m) => [m.block.id, m.day, m.start, m.end])).toEqual([['a', 2, '09:45', '10:30']]);
  });

  it('intercambia con lo que hay en el destino', () => {
    const plan = swapPlan([blk('a', 1, '08:00', '08:45'), blk('b', 3, '10:30', '11:15')], 'M1|1', 'M4|3');
    expect(plan.swapped).toBe(true);
    expect(plan.moves.map((m) => [m.block.id, m.day, m.start, m.end])).toEqual([
      ['a', 3, '10:30', '11:15'],
      ['b', 1, '08:00', '08:45'],
    ]);
  });

  it('un bloque largo se corre entero (no se recorta a la franja)', () => {
    const plan = swapPlan([blk('a', 1, '08:00', '09:30')], 'M1|1', 'T1|1');
    expect(plan.moves.map((m) => [m.start, m.end])).toEqual([['14:00', '15:30']]);
  });

  it('no hace nada en la misma celda, una celda vacía o una celda inválida', () => {
    const base = [blk('a', 1, '08:00', '08:45')];
    expect(swapPlan(base, 'M1|1', 'M1|1').moves).toEqual([]);
    expect(swapPlan(base, 'M2|1', 'M3|1').moves).toEqual([]);
    expect(swapPlan(base, 'M1|1', 'X9|8').error).toBeTruthy();
  });

  it('rechaza soltar un bloque sobre otra franja que él mismo ocupa', () => {
    expect(swapPlan([blk('a', 1, '08:00', '09:30')], 'M1|1', 'M2|1').error).toMatch(/ya ocupa/);
  });
});

describe('ownFields', () => {
  it('quita los metadatos del motor y deja los campos propios', () => {
    expect(ownFields({ id: 'blk_1', rev: 4, updated_at: 'x', updated_by: 'y', deleted_at: '', schema_v: 1, day: 2, start: '08:00' })).toEqual({ day: 2, start: '08:00' });
  });
});
