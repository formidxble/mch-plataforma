/**
 * `bootstrapSpreadsheets()`: aprovisiona los libros headless del servicio a partir de
 * `schemas/headless-tables.json` (docs/07 Fase 0).
 *
 * Idempotente y conservador:
 * - Si el libro no existe: lo crea con exactamente las pestañas del esquema (grilla justa, sin formato),
 *   escribe encabezados y `_meta`, lo mueve a la carpeta headless y guarda el ID en `PropertiesService`.
 * - Si existe: agrega pestañas y claves `_meta` faltantes y escribe encabezados en pestañas vacías.
 *   Nunca modifica datos ni encabezados existentes: las diferencias se informan como `drift`.
 * - El ID se guarda apenas se crea el archivo: si la ejecución se corta después, repetirla completa ese mismo libro
 *   en vez de crear otro.
 * - Si la propiedad apunta a un libro inaccesible, se detiene (jamás crea un reemplazo silencioso).
 */
import { fullRowRange, quoteSheet } from './a1';
import { bookPropertyKey, bookTitle, dataTables, type BookDef, type HeadlessSchema, type ServiceName, type TableDef } from './schema';
import type { CellValue, Clock, FolderMover, PropertyStore, SheetSpec, SheetsApi, ValueRange } from './types';

export interface BootstrapDeps {
  sheets: SheetsApi;
  props: PropertyStore;
  clock: Clock;
  drive?: FolderMover;
}

export interface BootstrapOptions {
  schema: HeadlessSchema;
  service: ServiceName;
  year: number;
  /** Carpeta restringida de Drive para los libros (propiedad `HEADLESS_FOLDER_ID`). */
  folderId?: string | null;
  /** Solo libros anuales (cierre de año). Además confirma que los que ya existían estén en `folderId`. */
  onlyYearly?: boolean;
}

export interface BookReport {
  book: string;
  title: string;
  propertyKey: string;
  spreadsheetId: string;
  created: boolean;
  addedSheets: string[];
  headersWritten: string[];
  metaKeysAdded: string[];
  drift: string[];
}

export function bootstrapSpreadsheets(opts: BootstrapOptions, deps: BootstrapDeps): BookReport[] {
  const books = Object.values(opts.schema.books).filter((b) => b.ownerService === opts.service && (!opts.onlyYearly || b.sharding === 'yearly'));
  return books.map((book) => bootstrapBook(book, opts, deps));
}

function bootstrapBook(book: BookDef, opts: BootstrapOptions, deps: BootstrapDeps): BookReport {
  const year = book.sharding === 'yearly' ? opts.year : undefined;
  const propertyKey = bookPropertyKey(book, year);
  const title = bookTitle(book, year);
  const tables = Object.values(book.tables);
  const now = deps.clock.now();
  const metaRows = initialMeta(book, opts, now);
  const report: BookReport = {
    book: book.key,
    title,
    propertyKey,
    spreadsheetId: '',
    created: false,
    addedSheets: [],
    headersWritten: [],
    metaKeysAdded: [],
    drift: [],
  };

  const existingId = deps.props.get(propertyKey);
  if (!existingId) {
    const specs = tables.map((t) => sheetSpec(t, metaRows.length));
    const id = deps.sheets.createSpreadsheet(title, specs);
    deps.props.set(propertyKey, id);
    deps.sheets.batchUpdate(id, initialWrites(tables, metaRows));
    if (opts.folderId && deps.drive) deps.drive.moveToFolder(id, opts.folderId);
    return { ...report, spreadsheetId: id, created: true, addedSheets: tables.map((t) => t.name), headersWritten: tables.map((t) => t.name), metaKeysAdded: metaRows.map((r) => String(r[0])) };
  }

  report.spreadsheetId = existingId;
  let existing;
  try {
    existing = deps.sheets.getSheets(existingId);
  } catch (err) {
    throw new Error(
      `El libro ${title} (propiedad ${propertyKey}) no es accesible. Revise permisos o elimine la propiedad manualmente ` +
        `antes de volver a ejecutar. Detalle: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (opts.onlyYearly && opts.folderId && deps.drive) deps.drive.moveToFolder(existingId, opts.folderId);
  const byTitle = new Map(existing.map((s) => [s.title, s]));

  // Pestañas faltantes.
  const missing = tables.filter((t) => !byTitle.has(t.name));
  if (missing.length > 0) {
    deps.sheets.addSheets(existingId, missing.map((t) => sheetSpec(t, metaRows.length)));
    deps.sheets.batchUpdate(existingId, initialWrites(missing, metaRows));
    report.addedSheets = missing.map((t) => t.name);
    report.headersWritten.push(...report.addedSheets);
    if (missing.some((t) => t.name === '_meta')) report.metaKeysAdded = metaRows.map((r) => String(r[0]));
  }

  // Encabezados de pestañas existentes (1 lectura para todas).
  const present = tables.filter((t) => byTitle.has(t.name));
  if (present.length > 0) {
    const res = deps.sheets.batchGet(existingId, present.map((t) => fullRowRange(t.name, 1)));
    const writes: ValueRange[] = [];
    present.forEach((t, i) => {
      const header = res[i]?.values?.[0] ?? [];
      const info = byTitle.get(t.name) as SheetSpec;
      if (header.length === 0) {
        if (info.columnCount < t.columns.length) {
          report.drift.push(`${t.name}: la grilla tiene ${info.columnCount} columnas y el esquema requiere ${t.columns.length}`);
          return;
        }
        writes.push({ range: `${quoteSheet(t.name)}!A1`, values: [t.columns] });
        report.headersWritten.push(t.name);
        return;
      }
      const same = header.length === t.columns.length && t.columns.every((c, j) => header[j] === c);
      if (!same) report.drift.push(`${t.name}: encabezado [${header.join(', ')}] ≠ esquema [${t.columns.join(', ')}]`);
    });
    if (writes.length > 0) deps.sheets.batchUpdate(existingId, writes);
  }

  // Claves de _meta faltantes (p. ej. una tabla nueva en el esquema → table_rev:<tabla>).
  if (book.tables._meta && byTitle.has('_meta')) {
    const res = deps.sheets.batchGet(existingId, [quoteSheet('_meta')]);
    const keys = new Set((res[0]?.values ?? []).slice(1).map((r) => r[0]));
    const toAdd = metaRows.filter((r) => !keys.has(r[0] as string));
    if (toAdd.length > 0) {
      deps.sheets.append(existingId, `${quoteSheet('_meta')}!A1`, toAdd);
      report.metaKeysAdded = toAdd.map((r) => String(r[0]));
    }
  }
  return report;
}

function sheetSpec(t: TableDef, metaRowCount: number): SheetSpec {
  // Grilla justa: sin columnas ni filas extra (los `append` agregan filas a medida).
  return { title: t.name, rowCount: t.kind === 'kv' ? 1 + metaRowCount : 1, columnCount: t.columns.length };
}

function initialWrites(tables: TableDef[], metaRows: CellValue[][]): ValueRange[] {
  return tables.map((t) => ({
    range: `${quoteSheet(t.name)}!A1`,
    values: t.kind === 'kv' ? [t.columns, ...metaRows] : [t.columns],
  }));
}

function initialMeta(book: BookDef, opts: BootstrapOptions, now: number): CellValue[][] {
  if (!book.tables._meta) return [];
  const rows: CellValue[][] = [
    ['global_rev', 0, now],
    ['schema_version', opts.schema.version, now],
    ['created_at', now, now],
  ];
  if (book.sharding === 'yearly') rows.push(['year', opts.year, now], ['readonly', false, now]);
  else rows.push(['readonly', false, now]);
  if (book.key === 'DB_CORE') rows.push(['active_year', opts.year, now]);
  for (const t of dataTables(book)) rows.push([`table_rev:${t.name}`, 0, now]);
  return rows;
}
