/**
 * Escritura de muchos registros por lotes, reanudable: cada lote es atómico y lleva `expectedRev`, así que si se corta,
 * volver a calcular la diferencia y repetir solo envía lo que falta.
 */
import { ApiError } from './api';
import type { MutateOp, SyncClient } from './sync';

/** El motor acepta hasta 500 operaciones por lote. */
export const LOTE = 400;

export interface OpcionesLotes {
  year?: number;
  /**
   * Qué hacer con un id que se creó y después se eliminó en ese libro (el servidor conserva la marca):
   * `restaurar` lo vuelve a crear; `omitir` respeta que alguien lo eliminó.
   */
  eliminados: 'restaurar' | 'omitir';
  onSent?: (confirmados: number) => void;
}

interface Conflicto {
  id: string;
  table: string;
  serverRev: number;
}

/** Devuelve los ids omitidos por estar eliminados en ese libro. Ante un conflicto real, se detiene con el error. */
export async function aplicarLotes(sync: SyncClient, ops: MutateOp[], { year, eliminados, onSent }: OpcionesLotes): Promise<string[]> {
  const opts = year === undefined ? {} : { year };
  const omitidos: string[] = [];
  let sent = 0;
  for (let i = 0; i < ops.length; i += LOTE) {
    let lot = ops.slice(i, i + LOTE);
    try {
      await sync.mutate(lot, opts);
    } catch (err) {
      const conflicts = err instanceof ApiError && err.code === 'CONFLICT' && Array.isArray(err.details?.conflicts) ? (err.details.conflicts as Conflicto[]) : null;
      if (!conflicts) throw err;
      // `mutate` ya trajo lo vigente: si se quería crear y no aparece, el id existe solo como eliminado.
      const revOf = new Map<string, number>();
      for (const c of conflicts) {
        const op = lot.find((o) => o.table === c.table && o.id === c.id);
        if (!op || op.expectedRev !== 0 || !c.serverRev || sync.get(c.table, c.id, year)) throw err;
        revOf.set(`${c.table}|${c.id}`, c.serverRev);
      }
      if (eliminados === 'omitir') {
        omitidos.push(...conflicts.map((c) => c.id));
        lot = lot.filter((o) => !revOf.has(`${o.table}|${o.id}`));
      } else lot = lot.map((o) => ({ ...o, expectedRev: revOf.get(`${o.table}|${o.id}`) ?? o.expectedRev }));
      if (lot.length) await sync.mutate(lot, opts);
    }
    sent += lot.length;
    onSent?.(sent);
  }
  return omitidos;
}
