/**
 * Cliente de sincronización incremental (docs/01, docs/03 §2.2):
 * - Pinta desde la caché local (`IndexedDB`) y pide solo el delta con `sync({ sinceRev })`.
 * - Un `rev` por tabla dentro de cada libro: al pedir varias tablas se usa el menor, así una tabla
 *   agregada después recibe todo lo que le falta.
 * - `mutate` con `expectedRev`; ante `CONFLICT` se resincroniza para mostrar el dato vigente.
 */
import schemaJson from '../../../../schemas/headless-tables.json' with { type: 'json' };
import { DATED_TABLES, isVoided } from './anios';
import { ApiError, type ApiClient, type Service } from './api';
import type { KvStore } from './store';

export type Rec = Record<string, unknown> & { id: string; rev: number };

interface SchemaBook {
  ownerService: Service;
  sharding: 'singleton' | 'yearly';
  tables: Record<string, unknown>;
}
const BOOKS = (schemaJson as unknown as { books: Record<string, SchemaBook> }).books;

export interface TableLocation {
  service: Service;
  book: string;
  yearly: boolean;
}

export function locateTable(table: string): TableLocation {
  for (const [book, def] of Object.entries(BOOKS)) {
    if (table in def.tables && table !== '_meta') return { service: def.ownerService, book, yearly: def.sharding === 'yearly' };
  }
  throw new Error(`Tabla desconocida: ${table}`);
}

export interface BookState {
  rev: Record<string, number>;
  tables: Record<string, Record<string, Rec>>;
}

export interface SyncResponse {
  unchanged: boolean;
  full: boolean;
  rev: number;
  changes: Record<string, { upserts: Rec[]; deletes: string[] }>;
}

export const emptyState = (): BookState => ({ rev: {}, tables: {} });

/** `sinceRev` para un conjunto de tablas: el menor conocido (0 si alguna nunca se sincronizó). */
export function sinceRevFor(state: BookState, tables: string[]): number {
  let min = Number.POSITIVE_INFINITY;
  for (const t of tables) min = Math.min(min, state.rev[t] ?? 0);
  return Number.isFinite(min) ? min : 0;
}

/** Aplica una respuesta de `sync` (función pura). */
export function applySync(state: BookState, tables: string[], res: SyncResponse): BookState {
  const next: BookState = { rev: { ...state.rev }, tables: { ...state.tables } };
  if (!res.unchanged) {
    for (const t of tables) {
      const ch = res.changes[t];
      if (res.full) {
        const fresh: Record<string, Rec> = {};
        for (const r of ch?.upserts ?? []) fresh[r.id] = r;
        next.tables[t] = fresh;
        continue;
      }
      if (!ch) continue;
      const tbl = { ...(next.tables[t] ?? {}) };
      for (const r of ch.upserts) {
        const cur = tbl[r.id];
        if (!cur || r.rev >= cur.rev) tbl[r.id] = r;
      }
      for (const id of ch.deletes) delete tbl[id];
      next.tables[t] = tbl;
    }
  }
  for (const t of tables) next.rev[t] = res.rev;
  return next;
}

export interface MutateOp {
  table: string;
  op: 'upsert' | 'delete';
  id: string;
  expectedRev: number;
  data?: Record<string, unknown>;
}

export interface MutateResultItem {
  table: string;
  id: string;
  op: 'upsert' | 'delete';
  status: 'applied' | 'noop';
  rev: number;
  record?: Rec;
}

/** Aplica el resultado de `mutate` sin mover el `rev` de sincronización (otros cambios pueden faltar). */
export function applyMutation(state: BookState, results: MutateResultItem[]): BookState {
  const next: BookState = { rev: { ...state.rev }, tables: { ...state.tables } };
  for (const r of results) {
    // Mientras ambas referencias coinciden, la tabla todavía pertenece al estado anterior.
    if (next.tables[r.table] === state.tables[r.table]) next.tables[r.table] = { ...state.tables[r.table] };
    const tbl = next.tables[r.table]!;
    if (r.op === 'delete') delete tbl[r.id];
    else if (r.record) tbl[r.id] = r.record;
  }
  return next;
}

export function newId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}${uuid.replace(/-/g, '')}`;
}

type Listener = () => void;

/** Entrada del historial de guardado (pie del menú y Datos y nóminas → Conexión). */
export interface SyncLogEntry {
  at: number;
  kind: 'sync' | 'mutate';
  tables: string[];
  ok: boolean;
  /** Cambios enviados (solo `mutate`). */
  count?: number;
  error?: string;
}

export class SyncClient {
  private readonly states = new Map<string, BookState>();
  private readonly loaded = new Map<string, Promise<void>>();
  private readonly inflight = new Map<string, Promise<void>>();
  /** Tablas (`<libro>|<tabla>`) que ya respondieron en esta sesión. */
  private readonly fetched = new Set<string>();
  private readonly listeners = new Set<Listener>();
  private version = 0;
  /** Solicitudes en curso (sincronizaciones y cambios) y la última que terminó bien, para el pie del menú. */
  private busy = 0;
  private lastOk = 0;
  private readonly activity = new Set<Listener>();
  private activityVersion = 0;
  /** Últimas solicitudes al servidor (memoria de la pestaña; se pierde al recargar). */
  private readonly log: SyncLogEntry[] = [];

  constructor(
    private readonly api: ApiClient,
    private readonly store: KvStore,
    private readonly activeYear: () => number,
  ) {}

  private key(book: string, year: number | null): string {
    return year === null ? `sync:${book}` : `sync:${book}:${year}`;
  }

  private resolve(tables: string[], year?: number): { loc: TableLocation; key: string; year: number | null } {
    const locs = tables.map(locateTable);
    const loc = locs[0]!;
    if (locs.some((l) => l.book !== loc.book)) throw new Error('Las tablas de una solicitud deben pertenecer a un mismo libro.');
    const y = loc.yearly ? (year ?? this.activeYear()) : null;
    return { loc, key: this.key(loc.book, y), year: y };
  }

  private async ensureLoaded(key: string): Promise<void> {
    let p = this.loaded.get(key);
    if (!p) {
      p = this.store.get<BookState>(key).then((s) => {
        if (s && !this.states.has(key)) this.states.set(key, s);
      });
      this.loaded.set(key, p);
    }
    await p;
  }

  private commit(key: string, state: BookState): void {
    this.states.set(key, state);
    this.version++;
    void this.store.set(key, state);
    for (const l of this.listeners) l();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private record(entry: Omit<SyncLogEntry, 'at' | 'ok'>, p: Promise<unknown>): void {
    p.then(
      () => this.pushLog({ ...entry, at: Date.now(), ok: true }),
      (err: unknown) => this.pushLog({ ...entry, at: Date.now(), ok: false, error: err instanceof Error ? err.message : String(err) }),
    );
  }

  private pushLog(e: SyncLogEntry): void {
    this.log.unshift(e);
    this.log.length = Math.min(this.log.length, 40);
  }

  /** Historial reciente de sincronizaciones y guardados, del más nuevo al más antiguo. */
  history(): SyncLogEntry[] {
    return [...this.log];
  }

  private track<T>(p: Promise<T>): Promise<T> {
    const bump = () => {
      this.activityVersion++;
      for (const l of this.activity) l();
    };
    this.busy++;
    bump();
    return p
      .then((v) => {
        this.lastOk = Date.now();
        return v;
      })
      .finally(() => {
        this.busy--;
        bump();
      });
  }

  /** Avisa cuando empieza o termina una solicitud al servidor. */
  subscribeActivity(fn: Listener): () => void {
    this.activity.add(fn);
    return () => this.activity.delete(fn);
  }

  /** Cambia con cada inicio o término de una solicitud (para `useSyncExternalStore`). */
  getActivityVersion(): number {
    return this.activityVersion;
  }

  /** Solicitudes al servidor en curso. */
  pendingRequests(): number {
    return this.busy;
  }

  /** Hora (ms) de la última solicitud que terminó bien; 0 si aún no hay. */
  lastSyncAt(): number {
    return this.lastOk;
  }

  /** Cambia con cada actualización (para `useSyncExternalStore`). */
  getVersion(): number {
    return this.version;
  }

  /** Registros vigentes de una tabla desde la memoria local. */
  select(table: string, year?: number): Rec[] {
    return this.selectAll(table, year).filter((r) => !isVoided(r));
  }

  /** Como `select`, con lo anulado después del cierre: lo necesita quien une libros, para ocultar el original. */
  selectAll(table: string, year?: number): Rec[] {
    const { key } = this.resolve([table], year);
    return Object.values(this.states.get(key)?.tables[table] ?? {});
  }

  /** Pedida al servidor en esta sesión: un libro cerrado ya no cambia, así que no hace falta volver a pedirla. */
  wasFetched(table: string, year?: number): boolean {
    return this.fetched.has(`${this.resolve([table], year).key}|${table}`);
  }

  /** Año del libro del que sale un registro: el activo si está ahí; si no, el cerrado más reciente que lo tenga. */
  originOf(table: string, id: string): number {
    const active = this.activeYear();
    return this.get(table, id, active) ? active : (this.closedCopy(table, id)?.year ?? active);
  }

  private closedCopy(table: string, id: string): { year: number; rec: Rec } | null {
    const { loc } = this.resolve([table]);
    const active = this.activeYear();
    const years = [...this.states.keys()]
      .filter((k) => k.startsWith(`sync:${loc.book}:`))
      .map((k) => Number(k.split(':')[2]))
      .filter((y) => y < active)
      .sort((a, b) => b - a);
    for (const year of years) {
      const rec = this.states.get(this.key(loc.book, year))?.tables[table]?.[id];
      if (rec) return { year, rec };
    }
    return null;
  }

  /**
   * Cambios sobre algo registrado en un libro cerrado: ese libro no se toca. El cambio se guarda en el activo con
   * el mismo id (`expectedRev: 0`, así dos personas a la vez dan conflicto) y `libro_origen`. Eliminar deja la copia
   * anulada: si solo se borrara, volvería a verse el original.
   */
  private continueClosed(ops: MutateOp[]): MutateOp[] {
    return ops.map((op) => {
      if (!DATED_TABLES.has(op.table) || op.expectedRev === 0) return op;
      const current = this.get(op.table, op.id);
      const closed = this.closedCopy(op.table, op.id);
      if (current) {
        const from = closed?.year ?? current.libro_origen;
        return op.op === 'delete' && from ? { ...op, op: 'upsert', data: { ...current, libro_origen: from, anulada: true } } : op;
      }
      if (!closed) return op;
      const data = op.op === 'delete' ? { ...closed.rec, anulada: true } : op.data;
      return { ...op, op: 'upsert', expectedRev: 0, data: { ...data, libro_origen: closed.year } };
    });
  }

  /** La tabla de ese año llegó alguna vez del servidor: solo entonces una lista vacía significa «no hay». */
  isSynced(table: string, year?: number): boolean {
    const { key } = this.resolve([table], year);
    return this.states.get(key)?.rev[table] !== undefined;
  }

  get(table: string, id: string, year?: number): Rec | undefined {
    const { key } = this.resolve([table], year);
    return this.states.get(key)?.tables[table]?.[id];
  }

  /**
   * Carga la caché local (pinta de inmediato) y luego pide el delta al servidor. Con `full`, pide las tablas
   * completas (sinceRev 0) y reemplaza la copia local: «Recargar todo desde la Hoja».
   */
  async sync(tables: string[], opts: { year?: number; full?: boolean } = {}): Promise<void> {
    const { loc, key, year } = this.resolve(tables, opts.year);
    await this.ensureLoaded(key);
    const flightKey = `${key}|${[...tables].sort().join(',')}${opts.full ? '|full' : ''}`;
    const running = this.inflight.get(flightKey);
    if (running) return running;
    const p = (async () => {
      const state = this.states.get(key) ?? emptyState();
      if (this.states.get(key) === undefined) this.commit(key, state);
      const sinceRev = opts.full ? 0 : sinceRevFor(state, tables);
      const req = this.track(this.api.call<SyncResponse>(loc.service, 'sync', { tables, sinceRev, ...(year !== null ? { year } : {}) }));
      this.record({ kind: 'sync', tables }, req);
      const { data } = await req;
      for (const t of tables) this.fetched.add(`${key}|${t}`);
      this.commit(key, applySync(this.states.get(key) ?? emptyState(), tables, data));
    })().finally(() => this.inflight.delete(flightKey));
    this.inflight.set(flightKey, p);
    return p;
  }

  /** Solo la caché local, sin red (para pintar al instante). */
  async warm(tables: string[], opts: { year?: number } = {}): Promise<void> {
    const { key } = this.resolve(tables, opts.year);
    await this.ensureLoaded(key);
    this.version++;
    for (const l of this.listeners) l();
  }

  async mutate(input: MutateOp[], opts: { year?: number } = {}): Promise<MutateResultItem[]> {
    const tables = [...new Set(input.map((o) => o.table))];
    const { loc, key, year } = this.resolve(tables, opts.year);
    await this.ensureLoaded(key);
    const ops = year !== null && year === this.activeYear() ? this.continueClosed(input) : input;
    try {
      const req = this.track(this.api.call<{ results: MutateResultItem[] }>(loc.service, 'mutate', { ops, ...(year !== null ? { year } : {}) }));
      this.record({ kind: 'mutate', tables, count: ops.length }, req);
      const { data } = await req;
      this.commit(key, applyMutation(this.states.get(key) ?? emptyState(), data.results));
      return data.results;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONFLICT') await this.sync(tables, opts).catch(() => {});
      throw err;
    }
  }

  /** Incorpora registros devueltos por acciones propias (p. ej. `files.upload`, `leave.resolve`). */
  absorb(table: string, records: Rec[], year?: number): void {
    const { key } = this.resolve([table], year);
    this.commit(key, applyMutation(this.states.get(key) ?? emptyState(), records.map((r) => ({ table, id: r.id, op: 'upsert', status: 'applied', rev: r.rev, record: r }))));
  }
}
