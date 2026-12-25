/** Actividades con dos años: qué libro se lee y cómo sigue lo que quedó en un libro cerrado. Datos ficticios. */
import { beforeEach, describe, expect, it } from 'vitest';
import { bookPlan, canContinue, isClosedDate, mergeYears, weekRows, yearsFor } from '../../apps/web/src/lib/anios';
import { ApiClient } from '../../apps/web/src/lib/api';
import { MemoryStore } from '../../apps/web/src/lib/store';
import { SyncClient, type MutateOp, type Rec } from '../../apps/web/src/lib/sync';

const r = (x: Record<string, unknown>): Rec => ({ rev: 1, ...x }) as Rec;

describe('qué libros hacen falta', () => {
  it('una semana que cruza de año pide los dos; un día, el suyo y el de su lunes', () => {
    expect(yearsFor(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'])).toEqual([2026, 2027]);
    expect(yearsFor(['2027-01-01'])).toEqual([2026, 2027]);
    expect(yearsFor(['2027-01-04'])).toEqual([2027]);
    expect(yearsFor(['', '0002-03-01'])).toEqual([]);
  });

  it('del año anterior solo se piden las tablas con fecha, y solo si su libro existe', () => {
    const tables = ['schedule_blocks', 'absences'];
    expect([...bookPlan(tables, [2027], 2027, [2026])]).toEqual([[2027, tables], [2026, ['absences']]]);
    expect([...bookPlan(tables, [2027], 2027, [])]).toEqual([[2027, tables]]);
    expect([...bookPlan(tables, [2026], 2027, [2026])]).toEqual([[2027, tables], [2026, tables]]);
  });

  it('un año menor que el activo está cerrado', () => {
    expect(isClosedDate('2026-12-31', 2027)).toBe(true);
    expect(isClosedDate('2027-01-01', 2027)).toBe(false);
    expect(isClosedDate('', 2027)).toBe(false);
  });
});

describe('unir libros', () => {
  it('manda el activo, luego el más reciente, y lo anulado no aparece', () => {
    const books = new Map([
      [2025, [r({ id: 'a', v: 25 }), r({ id: 'b', v: 25 })]],
      [2026, [r({ id: 'a', v: 26 }), r({ id: 'b', v: 26 }), r({ id: 'c', v: 26 })]],
      [2027, [r({ id: 'a', v: 27 }), r({ id: 'c', anulada: true })]],
    ]);
    expect(mergeYears(books, 2027).map((x) => [x.id, x.v])).toEqual([['a', 27], ['b', 26]]);
  });

  it('la semana que cruza toma cada día del horario de su año', () => {
    const book = (y: number) => [r({ id: `lu${y}`, day: 1 }), r({ id: `vi${y}`, day: 'viernes' })];
    const cruza = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'];
    expect(weekRows(book, cruza).map((x) => x.id)).toEqual(['lu2026', 'vi2027']);
    expect(weekRows(book, ['2027-01-04']).map((x) => x.id)).toEqual(['lu2027', 'vi2027']);
  });
});

describe('ausencia de un libro cerrado', () => {
  it('se puede cambiar mientras siga vigente o llegue al año activo', () => {
    const a = (date_from: string, date_to = '') => r({ id: 'x', date_from, date_to });
    expect(canContinue(a('2026-12-21', '2027-01-29'), 2026, 2027, '2027-03-01')).toBe(true);
    expect(canContinue(a('2026-12-28', '2026-12-30'), 2026, 2027, '2026-12-29')).toBe(true);
    expect(canContinue(a('2026-11-03', '2026-11-04'), 2026, 2027, '2026-12-28')).toBe(false);
    expect(canContinue(a('2026-11-03'), 2027, 2027, '2027-12-28')).toBe(true);
  });
});

describe('cambios sobre un libro cerrado', () => {
  let books: Record<number, Rec[]>;
  let sent: { year: unknown; ops: MutateOp[] }[];
  let sync: SyncClient;
  const licencia = r({ id: 'abs_1', user_id: 'usr_a', kind: 'licencia', date_from: '2026-12-21', date_to: '2027-01-29' });

  beforeEach(async () => {
    books = { 2026: [licencia], 2027: [] };
    sent = [];
    const api = new ApiClient(
      async (_service, raw) => {
        const { action, payload } = JSON.parse(raw) as { action: string; payload: { year: number; ops: MutateOp[] } };
        if (action === 'sync') return JSON.stringify({ ok: true, data: { unchanged: false, full: true, rev: 5, changes: { absences: { upserts: books[payload.year], deletes: [] } } } });
        sent.push(payload);
        const results = payload.ops.map((o) => {
          const rev = o.expectedRev + 1;
          return { id: o.id, table: o.table, op: o.op, status: 'applied', rev, ...(o.op === 'upsert' ? { record: { ...o.data, id: o.id, rev } } : {}) };
        });
        return JSON.stringify({ ok: true, data: { results } });
      },
      () => 'token-de-prueba',
    );
    sync = new SyncClient(api, new MemoryStore(), () => 2027);
    await sync.sync(['absences'], { year: 2026 });
    await sync.sync(['absences'], { year: 2027 });
  });

  it('prolongar la licencia crea la copia en el activo con el mismo id', async () => {
    expect(sync.originOf('absences', 'abs_1')).toBe(2026);
    await sync.mutate([{ table: 'absences', op: 'upsert', id: 'abs_1', expectedRev: 1, data: { ...licencia, date_to: '2027-02-12' } }]);
    expect(sent).toMatchObject([{ year: 2027, ops: [{ id: 'abs_1', op: 'upsert', expectedRev: 0, data: { date_to: '2027-02-12', libro_origen: 2026 } }] }]);
    expect(sync.originOf('absences', 'abs_1')).toBe(2027);
    const merged = mergeYears(new Map([[2026, sync.selectAll('absences', 2026)], [2027, sync.selectAll('absences', 2027)]]), 2027);
    expect(merged.map((a) => a.date_to)).toEqual(['2027-02-12']);
  });

  it('eliminarla la deja anulada, antes o después de copiarla', async () => {
    await sync.mutate([{ table: 'absences', op: 'delete', id: 'abs_1', expectedRev: 1 }]);
    expect(sent[0]).toMatchObject({ year: 2027, ops: [{ op: 'upsert', expectedRev: 0, data: { anulada: true, user_id: 'usr_a' } }] });
    expect(sync.select('absences', 2027)).toEqual([]);
    await sync.mutate([{ table: 'absences', op: 'upsert', id: 'abs_1', expectedRev: 1, data: { ...licencia, libro_origen: 2026 } }]);
    await sync.mutate([{ table: 'absences', op: 'delete', id: 'abs_1', expectedRev: 2 }]);
    expect(sent[2]).toMatchObject({ ops: [{ op: 'upsert', expectedRev: 2, data: { anulada: true } }] });
  });

  it('lo nuevo y lo propio del activo se guardan como siempre', async () => {
    await sync.mutate([{ table: 'absences', op: 'upsert', id: 'abs_2', expectedRev: 0, data: { user_id: 'usr_b' } }]);
    await sync.mutate([{ table: 'absences', op: 'delete', id: 'abs_2', expectedRev: 1 }]);
    expect(sent.map((x) => x.ops[0])).toEqual([
      { table: 'absences', op: 'upsert', id: 'abs_2', expectedRev: 0, data: { user_id: 'usr_b' } },
      { table: 'absences', op: 'delete', id: 'abs_2', expectedRev: 1 },
    ]);
  });
});
