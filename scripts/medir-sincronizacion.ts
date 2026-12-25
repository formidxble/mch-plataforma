/** Medición local con datos sintéticos. Ejecución en docs/10-revision-paridad.md. */
import { deepStrictEqual } from 'node:assert';
import { performance } from 'node:perf_hooks';
import { createSimEnv, openBook } from '../tests/unit/simulator';
import { applyMutation, emptyState, type MutateResultItem } from '../apps/web/src/lib/sync';

function mediana(fn: () => unknown) {
  fn();
  const tiempos = Array.from({ length: 9 }, () => {
    const inicio = performance.now();
    fn();
    return performance.now() - inicio;
  });
  return tiempos.sort((a, b) => a - b)[4]?.toFixed(2);
}

const tabla = 'student_events';
const actor = { userId: 'usr_prueba' };
for (const cantidad of [1000, 5000, 10000]) {
  const env = createSimEnv();
  const libro = openBook(env, 'DB_LIBRO', 'API_LIBRO');
  const alta = (i: number) => ({
    table: tabla, op: 'upsert' as const, id: 'sev_' + i, expectedRev: 0,
    data: { summary: 'x'.repeat(256), course_id: 'crs_demo', student_id: 'stu_' + i },
  });
  let rev = 0;
  for (let i = 0; i < cantidad; i += 500) {
    rev = libro.mutate(Array.from({ length: 500 }, (_, j) => alta(i + j)), actor).rev;
  }
  const cambio = alta(0);
  libro.mutate([{ ...cambio, expectedRev: 1, data: { ...cambio.data, summary: 'Cambio' } }], actor);
  const leer = (sinceRev: number) => libro.sync({ tables: [tabla], sinceRev });
  const registros = leer(0).changes[tabla]!.upserts;
  const estado = emptyState();
  estado.tables[tabla] = Object.fromEntries(registros.map(r => [r.id, r]));
  const lote: MutateResultItem[] = registros.slice(0, 100).map(record => ({
    table: tabla, op: 'upsert', status: 'applied', id: record.id, rev: record.rev + 1,
    record: { ...record, rev: record.rev + 1 },
  }));
  // Comparación para este lote de altas y cambios de una sola tabla.
  const copiarUnaVez = () => {
    const copia = { ...estado.tables[tabla] };
    for (const item of lote) copia[item.id] = item.record!;
    return { rev: { ...estado.rev }, tables: { ...estado.tables, [tabla]: copia } };
  };
  deepStrictEqual(copiarUnaVez(), applyMutation(estado, lote));
  env.sheets.resetCounters();
  const delta = leer(rev);
  console.log({
    cantidad, rangosDelta: env.sheets.batchGetLog.flat(), devueltos: delta.changes[tabla]!.upserts.length,
    completaMs: mediana(() => leer(0)), deltaMs: mediana(() => leer(rev)),
    sinCambiosMs: mediana(() => leer(delta.rev)), aplicar100Ms: mediana(() => applyMutation(estado, lote)),
    copiarUnaVezMs: mediana(copiarUnaVez),
  });
}
