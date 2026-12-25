/**
 * Motor headless sobre Google Sheets API v4 (docs/01 §2-3, docs/02 §1, docs/03 §2.2-2.3).
 *
 * Reglas que garantiza este módulo:
 * - E/S solo con `batchGet`, `batchUpdate` (RAW) y `append` (RAW). Nunca `SpreadsheetApp`.
 * - `rev` monotónico por libro: cada lote confirmado recibe `global_rev + 1`.
 * - Control optimista: toda operación declara `expectedRev`; si no coincide con la fila → `CONFLICT` (409)
 *   y se aborta el lote completo sin escribir nada.
 * - Soft-delete con `deleted_at` (tombstone). Nunca se eliminan filas.
 * - `payload_json` minificado, fragmentado en `payload_0..N` si supera `maxCellChars`.
 * - `CacheService`: estado de `_meta` (global_rev y table_rev por tabla) e índices `id -> rowNumber`.
 *
 * Estructura física de cada pestaña de datos: fila 1 = encabezado con los nombres de columna del esquema,
 * datos desde la fila 2, una fila por registro. `_meta` es una tabla clave/valor (`key | value | updated_at`)
 * con `global_rev`, `table_rev:<tabla>` y `readonly`.
 *
 * Orden de escritura de un lote: primero `append` (altas), luego un único `batchUpdate` con las
 * modificaciones y `_meta`. Así, si la ejecución se corta a mitad, `global_rev` no avanza: ningún cliente
 * puede saltarse filas en `sync`. Las altas huérfanas que queden se resuelven leyendo la última fila de
 * cada `id` (última escritura gana) y quedan para la compactación semanal.
 */
import { columnLetter, columnRange, parseRowSpan, quoteSheet, rowRange } from './a1';
import { CACHE_TTL_SECONDS, getLarge, putLarge, removeLarge } from './cache';
import { ApiError, validation } from './errors';
import { dataTables, type BookDef, type EngineConfig, type TableDef } from './schema';
import type { CacheStore, CellValue, Clock, LockProvider, SheetsApi, ValueRange } from './types';

export interface EngineDeps {
  sheets: SheetsApi;
  cache: CacheStore;
  lock: LockProvider;
  clock: Clock;
}

export interface Actor {
  userId: string;
}

export type HeadlessRecord = Record<string, unknown> & {
  id: string;
  rev: number;
  updated_at: number | '';
  updated_by: string;
  deleted_at: number | '';
  schema_v: number;
};

export interface MutateOp {
  table: string;
  op: 'upsert' | 'delete';
  id: string;
  /** `0` = el registro no debe existir (alta). Mayor que 0 = `rev` vigente que el cliente conoce. */
  expectedRev: number;
  data?: Record<string, unknown>;
}

export interface MutateResultItem {
  table: string;
  id: string;
  op: 'upsert' | 'delete';
  status: 'applied' | 'noop';
  rev: number;
  record?: HeadlessRecord;
}

export interface MutateResult {
  rev: number;
  results: MutateResultItem[];
}

export type RecordFilter = (table: string, record: HeadlessRecord) => HeadlessRecord | null;

export interface SyncRequest {
  sinceRev: number;
  tables: string[];
  /** Filtro RBAC/confidencialidad aplicado en servidor antes de responder. */
  filter?: RecordFilter;
}

export interface TableChanges {
  upserts: HeadlessRecord[];
  deletes: string[];
}

export interface SyncResult {
  unchanged: boolean;
  full: boolean;
  rev: number;
  changes: Record<string, TableChanges>;
}

export const ENGINE_LIMITS = {
  maxOpsPerBatch: 500,
  lockTimeoutMs: 15000,
  maxIdLength: 140,
};

const ID_RE = /^[a-z]{1,8}_[A-Za-z0-9_-]{1,128}$/;
const SYSTEM_FIELDS = new Set(['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const META = '_meta';

interface MetaEntry {
  row: number;
  value: CellValue;
}

// Solo en caché. Cada entrada representa un lote completo confirmado bajo el lock.
interface RecentBatch {
  rev: number;
  rows: { table: string; row: number; id: string }[];
}

interface MetaState {
  recent?: RecentBatch[];
  entries: Record<string, MetaEntry>;
  globalRev: number;
  tableRevs: Record<string, number>;
  readonly: boolean;
}

interface IndexEntry {
  /** `table_rev` de la tabla cuando se construyó/actualizó el índice. */
  trev: number;
  /** Última fila ocupada (1 = solo encabezado). */
  maxRow: number;
  ids: Record<string, number>;
}

interface RowStatus {
  row: number;
  rev: number;
  deleted: boolean;
}

interface PreparedOp {
  op: MutateOp;
  table: TableDef;
  key: string;
  /** Solo en upsert: valores de columnas índice (sin sistema) y fragmentos del payload. */
  indexValues?: Record<string, CellValue>;
  schemaV?: number;
  chunks?: string[];
}

export class HeadlessBook {
  private readonly metaTable: TableDef;

  constructor(
    readonly book: BookDef,
    readonly spreadsheetId: string,
    private readonly deps: EngineDeps,
    private readonly config: EngineConfig,
  ) {
    const meta = book.tables[META];
    if (!meta || meta.kind !== 'kv') throw new Error(`${book.key} no tiene tabla _meta`);
    this.metaTable = meta;
  }

  // ───────────────────────────── Lectura: sync(sinceRev) ─────────────────────────────

  sync(req: SyncRequest): SyncResult {
    const sinceRev = req.sinceRev ?? 0;
    if (!Number.isInteger(sinceRev) || sinceRev < 0) throw validation('sinceRev debe ser un entero ≥ 0');
    if (!Array.isArray(req.tables) || req.tables.length === 0) throw validation('Debe indicar al menos una tabla');
    const tables = [...new Set(req.tables)].map((t) => this.dataTable(t));

    // `global_rev` se obtiene ANTES de leer datos: lo leído contiene al menos todo lo confirmado hasta ese rev.
    const meta = this.getMeta();
    const rev = meta.globalRev;
    if (sinceRev > 0 && sinceRev === rev) return { unchanged: true, full: false, rev, changes: {} };

    // Un cliente "adelantado" (compactación, restauración o libro distinto) recibe una carga completa.
    const full = sinceRev === 0 || sinceRev > rev;
    const toRead = full ? tables : tables.filter((t) => (meta.tableRevs[t.name] ?? Number.MAX_SAFE_INTEGER) > sinceRev);
    if (toRead.length === 0) return { unchanged: true, full: false, rev, changes: {} };

    const res = this.readChanges(toRead, full ? 0 : sinceRev, meta);
    const changes: Record<string, TableChanges> = {};

    toRead.forEach((table, i) => {
      const rows = this.parseTable(table, res[i], full ? 0 : sinceRev);
      const out: TableChanges = { upserts: [], deletes: [] };
      for (const { record } of rows.values()) {
        if (record.deleted_at !== '') {
          if (!full) out.deletes.push(record.id);
          continue;
        }
        const visible = req.filter ? req.filter(table.name, record) : record;
        if (visible) out.upserts.push(visible);
        // Un registro que dejó de ser visible para este usuario se informa como eliminado en el delta.
        else if (!full) out.deletes.push(record.id);
      }
      changes[table.name] = out;
    });

    return { unchanged: false, full, rev, changes };
  }

  /** Una sola llamada para las filas cambiadas. Si falta parte del historial, se usa la lectura normal. */
  private readChanges(tables: TableDef[], since: number, meta: MetaState): CellValue[][][] {
    const readAll = () => this.deps.sheets.batchGet(this.spreadsheetId, tables.map(t => quoteSheet(t.name)))
      .map(r => r.values ?? []);
    if (!since || !meta.recent) return readAll();
    const batches = meta.recent.filter(b => b.rev > since);
    if (batches.length !== meta.globalRev - since || batches.some((b, i) => b.rev !== since + i + 1)) return readAll();

    const ranges: string[] = [];
    const plans = tables.map(t => {
      const rows = new Map<number, { id: string; rev: number }>();
      for (const batch of batches) {
        for (const item of batch.rows) {
          if (item.table === t.name) rows.set(item.row, { id: item.id, rev: batch.rev });
        }
      }
      const sorted = [...rows.keys()].sort((a, b) => a - b);
      const start = ranges.length;
      ranges.push(rowRange(t.name, 1, 0, t.columns.length - 1));
      for (let i = 0; i < sorted.length; i++) {
        const first = sorted[i]!;
        while (i + 1 < sorted.length && sorted[i + 1] === sorted[i]! + 1) i++;
        ranges.push(`${quoteSheet(t.name)}!A${first}:${columnLetter(t.columns.length - 1)}${sorted[i]}`);
      }
      return { t, start, end: ranges.length, expected: sorted.map(r => rows.get(r)!) };
    });
    // Limitar el largo de la URL de batchGet cuando se editan muchas filas dispersas.
    if (ranges.length > 32 || plans.some(p => !p.expected.length)) return readAll();
    let parts: ValueRange[];
    try {
      parts = this.deps.sheets.batchGet(this.spreadsheetId, ranges);
    } catch (err) {
      // Una compactación puede dejar un rango fuera de la grilla.
      if (!/grid limits|exceeds grid|fuera de la grilla/i.test(String(err))) throw err;
      return readAll();
    }
    const result: CellValue[][][] = [];
    for (const { t, start, end, expected } of plans) {
      const values = parts.slice(start, end).flatMap(p => p.values ?? []);
      // Una restauración o un cambio concurrente puede haber desplazado las filas.
      if (values.length !== expected.length + 1 || expected.some(({ id, rev }, i) => {
        const row = values[i + 1]!;
        return cell(row, t.col.id) !== id || toInt(cell(row, t.col.rev)) !== rev;
      })) return readAll();
      result.push(values);
    }
    return result;
  }

  /**
   * `rev` vigente de las filas eliminadas (con `deleted_at`) entre los `ids` dados. Permite recuperarlas con un
   * `upsert` normal: `mutate` vuelve a comprobar ese `rev` bajo lock.
   */
  tombstoneRevs(tableName: string, ids: string[]): Map<string, number> {
    const table = this.dataTable(tableName);
    const res = this.deps.sheets.batchGet(this.spreadsheetId, [quoteSheet(table.name)]);
    const rows = this.parseTable(table, res[0]?.values);
    const out = new Map<string, number>();
    for (const id of ids) {
      const record = rows.get(id)?.record;
      if (record && record.deleted_at !== '') out.set(id, record.rev);
    }
    return out;
  }

  /** Estado de `_meta` desde `CacheService` o, si no está, desde la hoja. */
  getMeta(): MetaState {
    const cached = this.deps.cache.get(this.metaCacheKey());
    if (cached) {
      try {
        return JSON.parse(cached) as MetaState;
      } catch {
        /* caché corrupta: se relee */
      }
    }
    const res = this.deps.sheets.batchGet(this.spreadsheetId, [quoteSheet(META)]);
    const meta = this.parseMeta(res[0]?.values);
    this.deps.cache.put(this.metaCacheKey(), JSON.stringify(meta), CACHE_TTL_SECONDS);
    return meta;
  }

  /**
   * Congela (o reabre) el libro: con `readonly`, toda mutación responde `READONLY_ARCHIVE`.
   * Usado por el cierre de año. Bajo lock, escribe `_meta.readonly` e invalida la caché de `_meta`.
   */
  setReadonly(readonly: boolean): void {
    this.deps.lock.withLock(ENGINE_LIMITS.lockTimeoutMs, () => {
      const res = this.deps.sheets.batchGet(this.spreadsheetId, [quoteSheet(META)]);
      const meta = this.parseMeta(res[0]?.values);
      if (!meta.entries.readonly) throw new ApiError('INTERNAL_ERROR', `El libro ${this.book.key} no tiene la clave readonly en _meta.`);
      this.deps.sheets.batchUpdate(this.spreadsheetId, [this.metaUpdate(meta, 'readonly', readonly, this.deps.clock.now())]);
      this.deps.cache.remove(this.metaCacheKey());
    });
  }

  /** Borra estado en caché (usar tras compactación, restauración o cambios estructurales). */
  invalidateCache(): void {
    this.deps.cache.remove(this.metaCacheKey());
    for (const t of dataTables(this.book)) removeLarge(this.deps.cache, this.indexCacheKey(t.name));
  }

  // ───────────────────────────── Escritura: mutate(ops) ─────────────────────────────

  mutate(ops: MutateOp[], actor: Actor): MutateResult {
    if (!actor || typeof actor.userId !== 'string' || actor.userId === '') throw validation('Falta el autor de la mutación');
    const prepared = this.prepare(ops);
    return this.deps.lock.withLock(ENGINE_LIMITS.lockTimeoutMs, () => this.commit(prepared, actor));
  }

  /** Validación y serialización fuera del lock (barata y sin E/S). */
  private prepare(ops: MutateOp[]): PreparedOp[] {
    if (!Array.isArray(ops) || ops.length === 0) throw validation('El lote no contiene operaciones');
    if (ops.length > ENGINE_LIMITS.maxOpsPerBatch) {
      throw validation(`El lote supera el máximo de ${ENGINE_LIMITS.maxOpsPerBatch} operaciones`);
    }
    const seen = new Set<string>();
    return ops.map((op, i) => {
      if (!op || typeof op !== 'object') throw validation(`Operación ${i} inválida`);
      const table = this.dataTable(op.table);
      if (typeof op.id !== 'string' || op.id.length > ENGINE_LIMITS.maxIdLength || !ID_RE.test(op.id)) {
        throw validation(`ID inválido en operación ${i}`, { index: i });
      }
      if (!op.id.startsWith(table.idPrefix as string)) {
        throw validation(`El ID ${op.id} no corresponde al prefijo ${table.idPrefix} de ${table.name}`, { index: i });
      }
      if (op.op !== 'upsert' && op.op !== 'delete') throw validation(`Operación desconocida en posición ${i}`);
      if (!Number.isInteger(op.expectedRev) || op.expectedRev < 0) {
        throw validation(`expectedRev es obligatorio (entero ≥ 0) en operación ${i}`, { index: i, id: op.id });
      }
      const key = `${table.name}\u0000${op.id}`;
      if (seen.has(key)) throw validation(`El registro ${op.id} aparece dos veces en el lote`, { id: op.id });
      seen.add(key);

      if (op.op === 'delete') {
        if (op.expectedRev === 0) throw validation(`Para eliminar ${op.id} debe indicar su expectedRev`, { id: op.id });
        return { op, table, key };
      }
      return { op, table, key, ...this.serialize(table, op.data, i) };
    });
  }

  private serialize(table: TableDef, data: unknown, i: number): Pick<PreparedOp, 'indexValues' | 'schemaV' | 'chunks'> {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw validation(`upsert sin objeto data en operación ${i}`);
    const src = data as Record<string, unknown>;
    const indexSet = new Set(table.indexColumns);
    const indexValues: Record<string, CellValue> = {};
    for (const c of table.indexColumns) {
      if (SYSTEM_FIELDS.has(c)) continue;
      indexValues[c] = this.toCell(src[c], c);
    }
    let schemaV = 1;
    if (src.schema_v !== undefined) {
      if (!Number.isInteger(src.schema_v) || (src.schema_v as number) < 1) throw validation('schema_v debe ser un entero ≥ 1');
      schemaV = src.schema_v as number;
    }
    const payload: Record<string, unknown> = {};
    for (const k of Object.keys(src)) {
      if (FORBIDDEN_KEYS.has(k)) throw validation(`Campo no permitido: ${k}`);
      if (indexSet.has(k) || SYSTEM_FIELDS.has(k)) continue;
      payload[k] = src[k];
    }
    const json = Object.keys(payload).length > 0 ? JSON.stringify(payload) : '';
    const chunks = chunkString(json, this.config.maxCellChars);
    if (chunks.length > table.payloadColumns.length) {
      throw validation(
        `El registro supera el tamaño máximo (${table.payloadColumns.length * this.config.maxCellChars} caracteres). ` +
          'Los archivos e imágenes deben ir a Drive, no al registro.',
        { size: json.length },
      );
    }
    return { indexValues, schemaV, chunks };
  }

  private toCell(value: unknown, column: string): CellValue {
    if (value === undefined || value === null) return '';
    if (typeof value === 'string') {
      if (value.length > this.config.maxCellChars) throw validation(`La columna ${column} supera ${this.config.maxCellChars} caracteres`);
      return value;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw validation(`La columna ${column} no admite ${value}`);
      return value;
    }
    if (typeof value === 'boolean') return value;
    throw validation(`La columna índice ${column} debe ser texto, número o booleano`);
  }

  private commit(prepared: PreparedOp[], actor: Actor): MutateResult {
    const { sheets } = this.deps;
    const tableNames = [...new Set(prepared.map((p) => p.table.name))];
    const indexes = new Map<string, IndexEntry | null>(tableNames.map((t) => [t, this.loadIndex(t)]));

    // 1) Lectura optimista en 1 llamada: _meta + filas apuntadas por los índices en caché.
    const ranges = [quoteSheet(META)];
    const rowReads: { p: PreparedOp; row: number; at: number }[] = [];
    for (const p of prepared) {
      const row = indexes.get(p.table.name)?.ids[p.op.id];
      if (row !== undefined) {
        rowReads.push({ p, row, at: ranges.length });
        ranges.push(rowRange(p.table.name, row, 0, this.statusLastCol(p.table)));
      }
    }
    let res: ValueRange[];
    try {
      res = sheets.batchGet(this.spreadsheetId, ranges);
    } catch (err) {
      if (rowReads.length === 0) throw err;
      // Un índice obsoleto puede apuntar fuera de la grilla: se descarta y se relee solo _meta.
      for (const t of tableNames) indexes.set(t, null);
      rowReads.length = 0;
      res = sheets.batchGet(this.spreadsheetId, [quoteSheet(META)]);
    }
    const meta = this.parseMeta(res[0]?.values);
    if (meta.readonly) throw new ApiError('READONLY_ARCHIVE', 'El año escolar está cerrado: el libro es de solo lectura.');

    // 2) Validar índices: deben corresponder al table_rev vigente y apuntar a la fila correcta.
    const stale = new Set<string>();
    for (const t of tableNames) {
      const idx = indexes.get(t);
      if (!idx || idx.trev !== meta.tableRevs[t]) stale.add(t);
    }
    const status = new Map<string, RowStatus | null>();
    for (const { p, row, at } of rowReads) {
      if (stale.has(p.table.name)) continue;
      const cells = res[at]?.values?.[0] ?? [];
      if (cell(cells, p.table.col.id) !== p.op.id) {
        stale.add(p.table.name);
        continue;
      }
      status.set(p.key, {
        row,
        rev: toInt(cell(cells, p.table.col.rev)),
        deleted: cell(cells, p.table.col.deleted_at) !== '',
      });
    }
    if (stale.size > 0) this.rebuildIndexes([...stale], meta, indexes, prepared, status);
    for (const p of prepared) if (!status.has(p.key)) status.set(p.key, null);

    // 3) Control optimista: cualquier discrepancia aborta el lote completo (409).
    const conflicts: { table: string; id: string; expectedRev: number; serverRev: number }[] = [];
    for (const p of prepared) {
      const cur = status.get(p.key) ?? null;
      const ok = p.op.expectedRev === 0 ? cur === null : cur !== null && cur.rev === p.op.expectedRev;
      if (!ok) conflicts.push({ table: p.table.name, id: p.op.id, expectedRev: p.op.expectedRev, serverRev: cur?.rev ?? 0 });
    }
    if (conflicts.length > 0) {
      const first = conflicts[0] as (typeof conflicts)[number];
      throw new ApiError('CONFLICT', 'El registro fue modificado por otro usuario. Actualice antes de guardar.', {
        id: first.id,
        serverRev: first.serverRev,
        conflicts,
      });
    }

    // 4) Construir escrituras con el nuevo rev.
    const newRev = meta.globalRev + 1;
    const now = this.deps.clock.now();
    const updates: ValueRange[] = [];
    const appends = new Map<string, { p: PreparedOp; values: CellValue[] }[]>();
    const touched = new Set<string>();
    const results: MutateResultItem[] = [];

    for (const p of prepared) {
      const cur = status.get(p.key) ?? null;
      const t = p.table;
      if (p.op.op === 'delete') {
        const target = cur as RowStatus;
        if (target.deleted) {
          results.push({ table: t.name, id: p.op.id, op: 'delete', status: 'noop', rev: target.rev });
          continue;
        }
        for (const [c, v] of [
          ['rev', newRev],
          ['updated_at', now],
          ['updated_by', actor.userId],
          ['deleted_at', now],
        ] as const) {
          updates.push({ range: rowRange(t.name, target.row, t.col[c] as number, t.col[c] as number), values: [[v]] });
        }
        touched.add(t.name);
        results.push({ table: t.name, id: p.op.id, op: 'delete', status: 'applied', rev: newRev });
        continue;
      }
      const values = this.buildRow(p, newRev, now, actor.userId);
      if (cur) updates.push({ range: rowRange(t.name, cur.row, 0, t.columns.length - 1), values: [values] });
      else {
        const list = appends.get(t.name) ?? [];
        list.push({ p, values });
        appends.set(t.name, list);
      }
      touched.add(t.name);
      results.push({ table: t.name, id: p.op.id, op: 'upsert', status: 'applied', rev: newRev, record: this.rowToRecord(t, values) as HeadlessRecord });
    }

    if (touched.size === 0) {
      this.saveIndexes(indexes, new Set(), new Set());
      return { rev: meta.globalRev, results };
    }

    // 5) Altas primero (append RAW por tabla), luego 1 solo batchUpdate con cambios + _meta.
    const invalid = new Set<string>();
    for (const [tableName, rows] of appends) {
      const { updatedRange } = sheets.append(this.spreadsheetId, `${quoteSheet(tableName)}!A1`, rows.map((r) => r.values));
      const span = parseRowSpan(updatedRange);
      const idx = indexes.get(tableName) as IndexEntry;
      // Si el append no quedó justo después de la última fila conocida, hay filas huérfanas: se reconstruirá.
      if (span.startRow !== idx.maxRow + 1 || span.endRow - span.startRow + 1 !== rows.length) invalid.add(tableName);
      rows.forEach((r, i) => (idx.ids[r.p.op.id] = span.startRow + i));
      idx.maxRow = Math.max(idx.maxRow, span.endRow);
    }

    const newMeta: MetaState = { ...meta, globalRev: newRev, tableRevs: { ...meta.tableRevs } };
    updates.push(this.metaUpdate(meta, 'global_rev', newRev, now));
    for (const t of touched) {
      updates.push(this.metaUpdate(meta, `table_rev:${t}`, newRev, now));
      newMeta.tableRevs[t] = newRev;
    }
    sheets.batchUpdate(this.spreadsheetId, updates);

    // 6) Caché coherente con lo escrito (estamos aún bajo lock).
    // Un salto en el append puede indicar filas huérfanas. Nunca publicar un lote parcial.
    const applied = results.filter(r => r.status === 'applied');
    if (!invalid.size && applied.length <= 128) {
      const rows = applied.map(({ table, id }) => ({ table, id, row: indexes.get(table)!.ids[id]! }));
      const recent: RecentBatch[] = [{ rev: newRev, rows }];
      const cached = this.deps.cache.get(this.metaCacheKey());
      if (cached) {
        try {
          const previous = (JSON.parse(cached) as MetaState).recent ?? [];
          let count = rows.length;
          for (let i = previous.length - 1; i >= 0 && recent.length < 16; i--) {
            const batch = previous[i]!;
            count += batch.rows.length;
            if (batch.rev !== newRev - recent.length || count > 128) break;
            recent.unshift(batch);
          }
        } catch {
          // La caché es opcional. El lote actual basta para quien está al día.
        }
      }
      newMeta.recent = recent;
    }
    this.deps.cache.put(this.metaCacheKey(), JSON.stringify(newMeta), CACHE_TTL_SECONDS);
    for (const t of touched) {
      const idx = indexes.get(t);
      if (idx) idx.trev = newRev;
    }
    this.saveIndexes(indexes, touched, invalid);

    return { rev: newRev, results };
  }

  private buildRow(p: PreparedOp, rev: number, now: number, userId: string): CellValue[] {
    const t = p.table;
    const values: CellValue[] = new Array<CellValue>(t.columns.length).fill('');
    for (const [c, v] of Object.entries(p.indexValues ?? {})) values[t.col[c] as number] = v;
    values[t.col.id as number] = p.op.id;
    values[t.col.rev as number] = rev;
    values[t.col.updated_at as number] = now;
    values[t.col.updated_by as number] = userId;
    values[t.col.deleted_at as number] = '';
    values[t.col.schema_v as number] = p.schemaV ?? 1;
    (p.chunks ?? []).forEach((chunk, i) => (values[t.col[t.payloadColumns[i] as string] as number] = chunk));
    return values;
  }

  private metaUpdate(meta: MetaState, key: string, value: CellValue, now: number): ValueRange {
    const entry = meta.entries[key];
    if (!entry) throw new ApiError('INTERNAL_ERROR', `Falta la clave ${key} en _meta. Ejecute bootstrapSpreadsheets().`);
    const m = this.metaTable;
    return { range: rowRange(META, entry.row, m.col.value as number, m.col.updated_at as number), values: [[value, now]] };
  }

  /** Reconstruye índices leyendo solo las columnas id, rev y deleted_at (1 llamada para todas las tablas). */
  private rebuildIndexes(
    tables: string[],
    meta: MetaState,
    indexes: Map<string, IndexEntry | null>,
    prepared: PreparedOp[],
    status: Map<string, RowStatus | null>,
  ): void {
    const ranges: string[] = [];
    for (const name of tables) {
      const t = this.book.tables[name] as TableDef;
      ranges.push(columnRange(name, t.col.id as number), columnRange(name, t.col.rev as number), columnRange(name, t.col.deleted_at as number));
    }
    const res = this.deps.sheets.batchGet(this.spreadsheetId, ranges);
    tables.forEach((name, i) => {
      const ids = res[i * 3]?.values ?? [];
      const revs = res[i * 3 + 1]?.values ?? [];
      const dels = res[i * 3 + 2]?.values ?? [];
      const idx: IndexEntry = { trev: meta.tableRevs[name] ?? 0, maxRow: Math.max(1, ids.length), ids: {} };
      const rowStatus: Record<string, RowStatus> = {};
      for (let r = 1; r < ids.length; r++) {
        const id = cell(ids[r] ?? [], 0);
        if (typeof id !== 'string' || id === '') continue;
        idx.ids[id] = r + 1; // última fila gana ante IDs duplicados
        rowStatus[id] = { row: r + 1, rev: toInt(cell(revs[r] ?? [], 0)), deleted: cell(dels[r] ?? [], 0) !== '' };
      }
      indexes.set(name, idx);
      for (const p of prepared) {
        if (p.table.name !== name) continue;
        status.set(p.key, rowStatus[p.op.id] ?? null);
      }
    });
  }

  private loadIndex(table: string): IndexEntry | null {
    const raw = getLarge(this.deps.cache, this.indexCacheKey(table));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as IndexEntry;
    } catch {
      return null;
    }
  }

  private saveIndexes(indexes: Map<string, IndexEntry | null>, touched: Set<string>, invalid: Set<string>): void {
    for (const [t, idx] of indexes) {
      const key = this.indexCacheKey(t);
      if (invalid.has(t)) removeLarge(this.deps.cache, key);
      else if (idx) putLarge(this.deps.cache, key, JSON.stringify(idx));
      else if (touched.has(t)) removeLarge(this.deps.cache, key);
    }
  }

  // ───────────────────────────── Parseo ─────────────────────────────

  private parseMeta(values: CellValue[][] | undefined): MetaState {
    const rows = values ?? [];
    const m = this.metaTable;
    const entries: Record<string, MetaEntry> = {};
    for (let i = 1; i < rows.length; i++) {
      const key = cell(rows[i] ?? [], m.col.key as number);
      if (typeof key === 'string' && key !== '') entries[key] = { row: i + 1, value: cell(rows[i] ?? [], m.col.value as number) };
    }
    const missing = ['global_rev', ...dataTables(this.book).map((t) => `table_rev:${t.name}`)].filter((k) => !entries[k]);
    if (missing.length > 0) {
      throw new ApiError('INTERNAL_ERROR', `El libro ${this.book.key} no está aprovisionado (faltan ${missing.join(', ')}). Ejecute bootstrapSpreadsheets().`);
    }
    const tableRevs: Record<string, number> = {};
    for (const t of dataTables(this.book)) tableRevs[t.name] = toInt(entries[`table_rev:${t.name}`]?.value);
    const ro = entries.readonly?.value;
    return { entries, globalRev: toInt(entries.global_rev?.value), tableRevs, readonly: ro === true || ro === 'true' || ro === 'TRUE' };
  }

  /** Filas de una pestaña indexadas por id (ante duplicados gana la última fila). */
  private parseTable(table: TableDef, values: CellValue[][] | undefined, since = 0): Map<string, { row: number; record: HeadlessRecord }> {
    const rows = values ?? [];
    const header = rows[0] ?? [];
    const matches = table.columns.every((c, i) => header[i] === c);
    if (!matches) {
      throw new ApiError('INTERNAL_ERROR', `La pestaña ${table.name} no coincide con el esquema. Ejecute bootstrapSpreadsheets() para diagnosticar.`);
    }
    const out = new Map<string, { row: number; record: HeadlessRecord }>();
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i] ?? [];
      if (since && toInt(cell(row, table.col.rev)) <= since) {
        // Incluso si se leyó toda la pestaña, evitar decodificar los JSON antiguos.
        // Una fila posterior con el mismo id prevalece sobre cualquier duplicado.
        out.delete(String(cell(row, table.col.id)));
        continue;
      }
      const record = this.rowToRecord(table, row);
      if (record) out.set(record.id, { row: i + 1, record });
    }
    return out;
  }

  private rowToRecord(table: TableDef, row: CellValue[]): HeadlessRecord | null {
    const id = cell(row, table.col.id as number);
    if (typeof id !== 'string' || id === '') return null;
    const json = table.payloadColumns.map((c) => String(cell(row, table.col[c] as number))).join('');
    let payload: Record<string, unknown> = {};
    if (json !== '') {
      try {
        payload = JSON.parse(json) as Record<string, unknown>;
      } catch {
        throw new ApiError('INTERNAL_ERROR', `Payload ilegible en ${table.name}/${id}`);
      }
    }
    const record: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(payload)) if (!FORBIDDEN_KEYS.has(k)) record[k] = v;
    for (const c of table.indexColumns) record[c] = cell(row, table.col[c] as number);
    record.rev = toInt(record.rev);
    record.schema_v = toInt(record.schema_v) || 1;
    record.updated_by = String(record.updated_by);
    return record as HeadlessRecord;
  }

  private dataTable(name: unknown): TableDef {
    const t = typeof name === 'string' && Object.prototype.hasOwnProperty.call(this.book.tables, name) ? this.book.tables[name] : undefined;
    if (!t || t.kind !== 'data') throw validation(`Tabla desconocida en ${this.book.key}: ${String(name)}`);
    return t;
  }

  /** Última columna necesaria para validar una fila (id, rev, deleted_at). */
  private statusLastCol(t: TableDef): number {
    return Math.max(t.col.id as number, t.col.rev as number, t.col.deleted_at as number);
  }

  private metaCacheKey(): string {
    return `mch:meta:${this.spreadsheetId}`;
  }

  private indexCacheKey(table: string): string {
    return `mch:idx:${this.spreadsheetId}:${table}`;
  }
}

/** Divide un string en fragmentos de `size` sin partir pares sustitutos UTF-16 (emojis). */
export function chunkString(s: string, size: number): string[] {
  if (s === '') return [];
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    let end = Math.min(i + size, s.length);
    if (end < s.length) {
      const code = s.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end -= 1;
    }
    out.push(s.slice(i, end));
    i = end;
  }
  return out;
}

function cell(row: CellValue[], index: number | undefined): CellValue {
  return index === undefined ? '' : (row[index] ?? '');
}

function toInt(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}
