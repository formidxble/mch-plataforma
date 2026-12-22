/**
 * Carga y normaliza `schemas/headless-tables.json` (fuente única de libros, pestañas y columnas).
 * esbuild incrusta el JSON en cada bundle de Apps Script, así el backend y las pruebas leen
 * exactamente la misma definición.
 */
import rawSchema from '../../schemas/headless-tables.json' with { type: 'json' };

export const SYSTEM_COLUMNS = ['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v'] as const;

export type TableKind = 'data' | 'kv' | 'append_only' | 'materialized';
export type ServiceName = 'API_CORE' | 'API_LIBRO' | 'API_MATERIAL';

export interface TableDef {
  name: string;
  book: string;
  kind: TableKind;
  idPrefix?: string;
  adminOnly: boolean;
  /** Orden físico completo de columnas de la pestaña (índices + payload). */
  columns: string[];
  indexColumns: string[];
  payloadColumns: string[];
  /** Nombre de columna → índice base 0. */
  col: Record<string, number>;
}

export interface BookDef {
  key: string;
  ownerService: ServiceName;
  sharding: 'singleton' | 'yearly';
  propertyKey?: string;
  propertyKeyTemplate?: string;
  tables: Record<string, TableDef>;
}

export interface EngineConfig {
  maxCellChars: number;
  payloadColumns: number;
  payloadPrefix: string;
}

export interface HeadlessSchema {
  version: number;
  engine: EngineConfig;
  books: Record<string, BookDef>;
}

interface RawTable {
  type?: string;
  idPrefix?: string;
  adminOnly?: boolean;
  indexColumns?: string[];
  columns?: string[];
  payload?: boolean;
}

interface RawBook {
  ownerService: string;
  sharding: string;
  propertyKey?: string;
  propertyKeyTemplate?: string;
  tables: Record<string, RawTable>;
}

interface RawSchema {
  $schema_version: number;
  engine: { maxCellChars: number; payloadColumns?: number; payloadPrefix: string };
  books: Record<string, RawBook>;
}

const SERVICES: readonly string[] = ['API_CORE', 'API_LIBRO', 'API_MATERIAL'];

export function loadSchema(input: unknown = rawSchema): HeadlessSchema {
  const raw = input as RawSchema;
  const engine: EngineConfig = {
    maxCellChars: raw.engine.maxCellChars,
    payloadColumns: raw.engine.payloadColumns ?? 4,
    payloadPrefix: raw.engine.payloadPrefix,
  };
  if (engine.maxCellChars > 49000) throw new Error('maxCellChars debe dejar margen bajo el límite de 50.000 de Sheets');

  const books: Record<string, BookDef> = {};
  const seenTables = new Map<string, string>();

  for (const [bookKey, rb] of Object.entries(raw.books)) {
    if (!SERVICES.includes(rb.ownerService)) throw new Error(`${bookKey}: ownerService desconocido ${rb.ownerService}`);
    if (rb.sharding !== 'singleton' && rb.sharding !== 'yearly') throw new Error(`${bookKey}: sharding inválido`);
    if (rb.sharding === 'yearly' && !rb.propertyKeyTemplate?.includes('{YEAR}')) {
      throw new Error(`${bookKey}: un libro anual requiere propertyKeyTemplate con {YEAR}`);
    }
    if (rb.sharding === 'singleton' && !rb.propertyKey) throw new Error(`${bookKey}: falta propertyKey`);

    const tables: Record<string, TableDef> = {};
    for (const [name, rt] of Object.entries(rb.tables)) {
      const kind: TableKind = rt.payload ? 'data' : ((rt.type ?? 'data') as TableKind);
      let indexColumns: string[];
      let payloadColumns: string[] = [];
      if (kind === 'data') {
        indexColumns = [...(rt.indexColumns ?? [])];
        for (const c of SYSTEM_COLUMNS) {
          if (!indexColumns.includes(c)) throw new Error(`${bookKey}.${name}: falta la columna de sistema ${c}`);
        }
        if (!rt.idPrefix) throw new Error(`${bookKey}.${name}: falta idPrefix`);
        payloadColumns = Array.from({ length: engine.payloadColumns }, (_, i) => `${engine.payloadPrefix}${i}`);
      } else {
        indexColumns = [...(rt.columns ?? [])];
      }
      const columns = [...indexColumns, ...payloadColumns];
      if (new Set(columns).size !== columns.length) throw new Error(`${bookKey}.${name}: columnas duplicadas`);
      if (columns.length === 0) throw new Error(`${bookKey}.${name}: sin columnas`);

      if (name !== '_meta') {
        const prev = seenTables.get(name);
        if (prev) throw new Error(`La tabla ${name} está repetida en ${prev} y ${bookKey}`);
        seenTables.set(name, bookKey);
      }

      const col: Record<string, number> = {};
      columns.forEach((c, i) => (col[c] = i));
      const def: TableDef = { name, book: bookKey, kind, adminOnly: rt.adminOnly === true, columns, indexColumns, payloadColumns, col };
      if (rt.idPrefix) def.idPrefix = rt.idPrefix;
      tables[name] = def;
    }

    const hasData = Object.values(tables).some((t) => t.kind === 'data');
    if (hasData && tables['_meta']?.kind !== 'kv') throw new Error(`${bookKey}: un libro con tablas de datos requiere _meta (kv)`);

    const book: BookDef = {
      key: bookKey,
      ownerService: rb.ownerService as ServiceName,
      sharding: rb.sharding,
      tables,
    };
    if (rb.propertyKey) book.propertyKey = rb.propertyKey;
    if (rb.propertyKeyTemplate) book.propertyKeyTemplate = rb.propertyKeyTemplate;
    books[bookKey] = book;
  }

  return { version: raw.$schema_version, engine, books };
}

/** Propiedad de `PropertiesService` que guarda el ID del libro (nunca en el repositorio). */
export function bookPropertyKey(book: BookDef, year?: number): string {
  if (book.sharding === 'singleton') return book.propertyKey as string;
  assertYear(year);
  return (book.propertyKeyTemplate as string).replace('{YEAR}', String(year));
}

/** Título del archivo en Drive: `DB_CORE`, `DB_LIBRO_2026`, ... */
export function bookTitle(book: BookDef, year?: number): string {
  if (book.sharding === 'singleton') return book.key;
  assertYear(year);
  return `${book.key}_${year}`;
}

export function findTableBook(schema: HeadlessSchema, table: string): BookDef | undefined {
  if (table === '_meta') return undefined;
  return Object.values(schema.books).find((b) => Object.prototype.hasOwnProperty.call(b.tables, table));
}

export function dataTables(book: BookDef): TableDef[] {
  return Object.values(book.tables).filter((t) => t.kind === 'data');
}

function assertYear(year: number | undefined): asserts year is number {
  if (!Number.isInteger(year) || (year as number) < 2000 || (year as number) > 2100) {
    throw new Error(`Año escolar inválido: ${String(year)}`);
  }
}
