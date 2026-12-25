import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../apps/web/src/lib/api';
import { aplicarLotes, LOTE } from '../../apps/web/src/lib/lotes';
import { copiarPermanente, erroresFechas, fechasDe, planSemanas, pmePendiente, semanaId, semanasDe, vigenteAlCierre, type FechasAnio } from '../../apps/web/src/lib/prepararAnio';
import type { MutateOp, Rec, SyncClient } from '../../apps/web/src/lib/sync';

const rec = (id: string, data: Record<string, unknown> = {}): Rec => ({ id, rev: 7, ...data });
/** Fechas inventadas para la prueba: no son las del colegio. */
const F: FechasAnio = { inicio: '2027-03-03', termino: '2027-12-10', semestre2: '2027-07-26', recesos: [{ nombre: 'Receso de invierno', desde: '2027-07-12', hasta: '2027-07-23' }] };
/** Aplica un plan como lo haría el servidor. */
const guardar = (ops: MutateOp[], actuales: Rec[] = []): Rec[] => {
  const m = new Map(actuales.map((r) => [r.id, r]));
  for (const o of ops) o.op === 'delete' ? m.delete(o.id) : m.set(o.id, { ...o.data, id: o.id, rev: (m.get(o.id)?.rev ?? 0) + 1 });
  return [...m.values()];
};

describe('Preparar año · semanas lectivas', () => {
  it('va de lunes a viernes, marca el receso y cambia de semestre', () => {
    const w = semanasDe(F);
    expect(w[0]).toEqual({ inicio: '2027-03-01', fin: '2027-03-05', tipo: 'lectiva', semestre: 1, etiqueta: '' });
    expect(w[w.length - 1]).toMatchObject({ inicio: '2027-12-06', fin: '2027-12-10', semestre: 2 });
    expect(w.filter((x) => x.tipo === 'receso').map((x) => [x.inicio, x.etiqueta])).toEqual([['2027-07-12', 'Receso de invierno'], ['2027-07-19', 'Receso de invierno']]);
    expect(w.find((x) => x.semestre === 2)!.inicio).toBe('2027-07-26');
  });

  it('un receso que no cubre la semana completa la deja lectiva', () => {
    expect(semanasDe({ ...F, recesos: [{ nombre: 'Puente', desde: '2027-05-20', hasta: '2027-05-21' }] }).every((w) => w.tipo === 'lectiva')).toBe(true);
  });

  it('pide las fechas que faltan y rechaza las imposibles', () => {
    expect(erroresFechas({ inicio: '', termino: '', semestre2: '', recesos: [] }, 2027)).toHaveLength(2);
    expect(erroresFechas(F, 2027)).toEqual([]);
    expect(erroresFechas(F, 2028)).toHaveLength(2);
    expect(erroresFechas({ ...F, termino: '2027-02-01' }, 2027)).toContain('El último día de clases debe ser posterior al primero.');
    expect(erroresFechas({ ...F, recesos: [{ nombre: 'Verano', desde: '2027-01-04', hasta: '2027-01-08' }] }, 2027)).toEqual(['Verano: queda fuera del año lectivo.']);
  });

  it('ids únicos y estables: repetir no cambia nada y corregir solo toca lo distinto', () => {
    const p1 = planSemanas(F, []);
    expect(new Set(p1.crear.map((o) => o.id)).size).toBe(p1.crear.length);
    expect(p1.crear[0]).toMatchObject({ id: semanaId('2027-03-01'), expectedRev: 0 });
    const saved = guardar(p1.crear);
    expect(planSemanas(F, saved)).toMatchObject({ crear: [], cambiar: [], quitar: [], iguales: saved.length });
    // Lo guardado se vuelve a leer como fechas (de lunes a viernes) y sigue dando lo mismo.
    expect(planSemanas(fechasDe(saved), saved)).toMatchObject({ crear: [], cambiar: [], quitar: [] });
    const p2 = planSemanas({ ...F, termino: '2027-12-17', recesos: [{ ...F.recesos[0]!, hasta: '2027-07-16' }] }, saved);
    expect([p2.crear.length, p2.cambiar.length, p2.quitar.length]).toEqual([1, 1, 0]);
    expect(p2.cambiar[0]).toMatchObject({ expectedRev: 1, data: { tipo: 'lectiva', etiqueta: '' } });
    expect(planSemanas({ ...F, termino: '2027-12-03' }, saved).quitar).toHaveLength(1);
  });

  it('una semana creada a mano se reconoce por su lunes y conserva su etiqueta', () => {
    const mano = rec('wk_mano', { inicio: '2027-03-01', fin: '2027-03-05', tipo: 'lectiva', semestre: 1, etiqueta: 'Bienvenida' });
    const p = planSemanas(F, [mano]);
    expect(p.iguales).toBe(1);
    expect(p.crear.some((o) => o.data!.inicio === '2027-03-01')).toBe(false);
  });
});

describe('Preparar año · copias', () => {
  it('propone lo que seguía vigente en diciembre', () => {
    expect([rec('mtx_a'), rec('mtx_b', { valid_to: '2026-12-18' }), rec('mtx_c', { valid_to: '2026-07-01' })].map((m) => vigenteAlCierre(m, 2026))).toEqual([true, true, false]);
  });

  it('copia con el mismo id y sin las fechas del año anterior', () => {
    const m = rec('mtx_a', { title: 'Coro', space_id: 'spc_x', valid_from: '2026-04-01', valid_to: '2026-12-18', excluded_dates: ['2026-09-14'], updated_by: 'usr_z' });
    const o = { origen: 2026, desde: '', hasta: '', espacios: new Set(['spc_x']) };
    expect(copiarPermanente(m, o)).toEqual({ table: 'weekly_matrix', op: 'upsert', id: 'mtx_a', expectedRev: 0, data: expect.objectContaining({ title: 'Coro', space_id: 'spc_x', valid_from: '', valid_to: '', excluded_dates: [], libro_origen: 2026 }) });
    expect(copiarPermanente(m, { ...o, espacios: new Set() }).data!.space_id).toBe('');
  });

  it('PME: solo tareas del año nuevo que faltan, con su proyecto una vez', () => {
    const origen = { projects: [rec('pme_1'), rec('pme_2')], tasks: [rec('pmt_a', { project_id: 'pme_1', date_start: '2027-03-10' }), rec('pmt_b', { project_id: 'pme_1', date_start: '2027-04-10' }), rec('pmt_c', { project_id: 'pme_2', date_start: '2026-04-10' })] };
    const p = pmePendiente(origen, { projects: [], tasks: [] }, 2027, 2026);
    expect([p.tareas, p.ops.map((o) => o.id)]).toEqual([2, ['pme_1', 'pmt_a', 'pmt_b']]);
    expect(pmePendiente(origen, { projects: [rec('pme_1')], tasks: [rec('pmt_a'), rec('pmt_b')] }, 2027, 2026)).toEqual({ tareas: 0, ops: [] });
  });
});

describe('escritura por lotes', () => {
  const ops = (n: number): MutateOp[] => Array.from({ length: n }, (_, i) => ({ table: 't', op: 'upsert', id: `blk_${i}`, expectedRev: 0, data: {} }));
  const conflict = (id: string, serverRev: number) => new ApiError('CONFLICT', 'cambió', { conflicts: [{ table: 't', id, expectedRev: 0, serverRev }] });
  const fake = (mutate: (o: MutateOp[]) => Promise<unknown>, get: () => Rec | undefined = () => undefined) => ({ mutate: vi.fn(mutate), get }) as unknown as SyncClient & { mutate: ReturnType<typeof vi.fn> };

  it('divide y avisa el avance; un corte deja lo anterior confirmado', async () => {
    const seen: number[] = [];
    const c = fake(async () => undefined);
    await aplicarLotes(c, ops(LOTE + 5), { eliminados: 'restaurar', onSent: (n) => seen.push(n) });
    expect(seen).toEqual([LOTE, LOTE + 5]);
    let k = 0;
    const corta = fake(async () => {
      if (++k === 2) throw new ApiError('NETWORK', 'sin red');
    });
    const seen2: number[] = [];
    await expect(aplicarLotes(corta, ops(LOTE * 2), { eliminados: 'restaurar', onSent: (n) => seen2.push(n) })).rejects.toThrow('sin red');
    expect(seen2).toEqual([LOTE]);
  });

  it('un id eliminado antes se restaura con su revisión o se omite, según se pida', async () => {
    const once = () => {
      let first = true;
      return async () => {
        if (first) {
          first = false;
          throw conflict('blk_1', 9);
        }
      };
    };
    const a = fake(once());
    expect(await aplicarLotes(a, ops(3), { eliminados: 'restaurar' })).toEqual([]);
    expect((a.mutate.mock.calls[1]![0] as MutateOp[]).map((o) => o.expectedRev)).toEqual([0, 9, 0]);
    const b = fake(once());
    expect(await aplicarLotes(b, ops(3), { eliminados: 'omitir' })).toEqual(['blk_1']);
    expect((b.mutate.mock.calls[1]![0] as MutateOp[]).map((o) => o.id)).toEqual(['blk_0', 'blk_2']);
  });

  it('si otra persona lo creó o lo cambió, se detiene sin pisarlo', async () => {
    const c = fake(async () => Promise.reject(conflict('blk_1', 9)), () => rec('blk_1'));
    await expect(aplicarLotes(c, ops(3), { eliminados: 'restaurar' })).rejects.toThrow('cambió');
    expect(c.mutate).toHaveBeenCalledTimes(1);
  });
});
