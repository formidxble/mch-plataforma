/**
 * `admin.completeBatch` (docs/03 §2.7): completa registros existentes agregando solo lo que les falta.
 *
 * A diferencia de `admin.importBatch`, que reemplaza el registro, aquí el servidor lee lo vigente y lo mezcla: quien
 * migra no necesita leer (ni recibe) el contenido, por lo que también sirve para los registros reservados de otras
 * áreas. Cada registro lleva el `rev` que se conocía: si alguien lo cambió, se omite y se informa. Un registro que ni
 * siquiera se entrega (un acuerdo reservado) lleva `loaded_by`: se completa solo si nadie más lo escribió desde la carga.
 */
import { ApiError, validation } from './errors';
import { canon, fillMissing, isPlain, replaceIfSame, type Plain, type Replacement } from './fill';
import { hasPerm, isAdmin } from './jwt_auth';
import type { ActionDef } from './router';
import { ENGINE_LIMITS, type MutateOp } from './sheets_engine';

const SYSTEM = new Set(['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);
const LEVEL: Record<string, number> = { normal: 0, area: 1, restricted: 2 };
const level = (v: unknown) => LEVEL[typeof v === 'string' && v ? v : 'normal'] ?? 0;
const content = (r: Plain): Plain => Object.fromEntries(Object.entries(r).filter(([k]) => !SYSTEM.has(k)));

export function completeActions(served: string[], importTables: Record<string, string[]>): Record<string, ActionDef> {
  return {
    'admin.completeBatch': {
      handler(ctx) {
        const { table, items } = ctx.payload;
        if (typeof table !== 'string' || !importTables[table]) throw validation('Tabla no importable en este servicio', { table: String(table) });
        const u = ctx.user;
        if (!u || !(isAdmin(u) || importTables[table].some((p) => hasPerm(u, p)))) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
        if (!Array.isArray(items) || items.length === 0) throw validation('items debe ser una lista no vacía');
        if (items.length > ENGINE_LIMITS.maxOpsPerBatch) throw validation(`Máximo ${ENGINE_LIMITS.maxOpsPerBatch} registros por lote`);
        const bookKey = served.find((k) => ctx.schema.books[k]?.tables[table]);
        if (!bookKey) throw validation('Tabla no atendida por este servicio', { table });
        const book = ctx.openBook(bookKey, ctx.payload.year);
        const current = new Map((book.sync({ sinceRev: 0, tables: [table] }).changes[table]?.upserts ?? []).map((r) => [r.id, r]));

        const ops: MutateOp[] = [];
        const skipped: Record<string, 'no_existe' | 'modificado' | 'distinto'> = {};
        let unchanged = 0;
        for (const [i, raw] of items.entries()) {
          if (!isPlain(raw) || typeof raw.id !== 'string' || !(Number.isInteger(raw.rev) || (raw.rev === undefined && typeof raw.loaded_by === 'string' && raw.loaded_by))) throw validation(`Registro ${i}: requiere id y rev (o loaded_by)`, { index: i });
          const add = raw.add ?? {};
          const replace = raw.replace ?? [];
          if (!isPlain(add) || !Array.isArray(replace)) throw validation(`Registro ${i} inválido`, { index: i });
          const cur = current.get(raw.id);
          if (!cur || (raw.rev === undefined ? cur.updated_by !== raw.loaded_by : cur.rev !== raw.rev)) {
            skipped[raw.id] = cur ? 'modificado' : 'no_existe';
            continue;
          }
          const before = content(cur);
          let data: Plain | null = fillMissing(before, content(add));
          for (const r of replace as Replacement[]) {
            if (!isPlain(r) || !Array.isArray(r.path) || !r.path.every((p) => typeof p === 'string') || SYSTEM.has(r.path[0] ?? '')) throw validation(`Registro ${i}: reemplazo inválido`, { index: i });
            data = data && replaceIfSame(data, r);
          }
          if (!data) {
            skipped[raw.id] = 'distinto';
            continue;
          }
          if (level(data.confidentiality) < level(cur.confidentiality)) throw validation('Completar no puede rebajar la confidencialidad', { index: i });
          if (canon(before) === canon(data)) unchanged++;
          else ops.push({ table, op: 'upsert', id: raw.id, expectedRev: cur.rev, data });
        }
        if (ops.length === 0) return { ok: true, data: { applied: 0, unchanged, skipped, rev: null } };
        const res = book.mutate(ops, { userId: u.sub });
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'admin.completeBatch', table, record_id: '', summary: `completados=${ops.length} sin_cambios=${unchanged} omitidos=${Object.keys(skipped).length} rev=${res.rev}` }]);
        return { ok: true, rev: res.rev, data: { applied: ops.length, unchanged, skipped, rev: res.rev } };
      },
    },
  };
}
