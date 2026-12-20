/**
 * Simulador local de Google Sheets API v4 (servicio avanzado `Sheets`).
 *
 * Reproduce la semántica que importa al motor headless:
 * - `RAW`: los valores se guardan tal cual (un string "=SUM(A1)" sigue siendo texto).
 * - `UNFORMATTED_VALUE`: números y booleanos vuelven tipados; celdas vacías como "".
 * - Respuestas recortadas: se omiten celdas vacías al final de cada fila, filas vacías al final
 *   y la propiedad `values` si el rango está vacío.
 * - Límites de grilla: leer o escribir fuera de `rowCount`/`columnCount` falla como en Google;
 *   `append` con `INSERT_ROWS` agrega filas a la grilla.
 * - `null` en una escritura significa "no tocar la celda" (como la API real).
 * - Máximo 50.000 caracteres por celda.
 * - Contadores de llamadas e inyección de fallas para simular cortes de ejecución.
 */
import type { CellValue, SheetInfo, SheetSpec, SheetsApi, ValueRange } from '../../../backends/shared/types';

type Cell = CellValue | undefined;

interface Grid {
  title: string;
  rowCount: number;
  columnCount: number;
  cells: Cell[][];
}

interface Book {
  title: string;
  sheets: Grid[];
}

interface ParsedRange {
  grid: Grid;
  r1: number;
  c1: number;
  r2: number;
  c2: number;
  openRows: boolean;
  openCols: boolean;
}

export type SheetsMethod = keyof SheetsApi;

export const SHEETS_CELL_LIMIT = 50000;

export class FakeSheetsApi implements SheetsApi {
  readonly books = new Map<string, Book>();
  readonly calls: Record<SheetsMethod, number> = {
    batchGet: 0,
    batchUpdate: 0,
    append: 0,
    getSheets: 0,
    createSpreadsheet: 0,
    addSheets: 0,
  };
  /** Rangos pedidos en cada batchGet (útil para verificar lecturas mínimas). */
  readonly batchGetLog: string[][] = [];
  private readonly faults = new Map<SheetsMethod, Error[]>();
  private counter = 0;

  // ───────────── Utilidades para pruebas ─────────────

  failNext(method: SheetsMethod, error: Error = new Error(`Falla simulada en ${method}`)): void {
    const list = this.faults.get(method) ?? [];
    list.push(error);
    this.faults.set(method, list);
  }

  resetCounters(): void {
    for (const k of Object.keys(this.calls) as SheetsMethod[]) this.calls[k] = 0;
    this.batchGetLog.length = 0;
  }

  totalCalls(): number {
    return Object.values(this.calls).reduce((a, b) => a + b, 0);
  }

  /** Contenido de una pestaña tal como lo devolvería la API (recortado). */
  dump(spreadsheetId: string, title: string): CellValue[][] {
    const grid = this.grid(spreadsheetId, title);
    return trimRows(grid.cells.slice(0, grid.rowCount).map((r) => (r ?? []).slice(0, grid.columnCount)));
  }

  gridSize(spreadsheetId: string, title: string): { rowCount: number; columnCount: number } {
    const g = this.grid(spreadsheetId, title);
    return { rowCount: g.rowCount, columnCount: g.columnCount };
  }

  /** Escritura directa (simula corrupción o manipulación externa en pruebas). */
  poke(spreadsheetId: string, title: string, row: number, col: number, value: CellValue): void {
    const g = this.grid(spreadsheetId, title);
    (g.cells[row - 1] ??= [])[col - 1] = value;
  }

  // ───────────── SheetsApi ─────────────

  batchGet(spreadsheetId: string, ranges: string[]): ValueRange[] {
    this.enter('batchGet');
    this.batchGetLog.push([...ranges]);
    const parsed = ranges.map((r) => this.parse(spreadsheetId, r, 'read'));
    return parsed.map((p, i) => {
      const rows: CellValue[][] = [];
      for (let r = p.r1; r <= p.r2; r++) {
        const src = p.grid.cells[r - 1] ?? [];
        const row: CellValue[] = [];
        for (let c = p.c1; c <= p.c2; c++) row.push(src[c - 1] ?? '');
        rows.push(row);
      }
      const values = trimRows(rows);
      const out: ValueRange = { range: ranges[i] as string };
      if (values.length > 0) out.values = values;
      return out;
    });
  }

  batchUpdate(spreadsheetId: string, data: ValueRange[]): void {
    this.enter('batchUpdate');
    // Valida todo antes de aplicar (la API real rechaza el lote completo).
    const plans = data.map((vr) => {
      const values = vr.values ?? [];
      const p = this.parse(spreadsheetId, vr.range, 'write');
      const height = values.length;
      const width = Math.max(0, ...values.map((r) => r.length));
      if (p.r1 + height - 1 > p.grid.rowCount || p.c1 + width - 1 > p.grid.columnCount) {
        throw gridError(vr.range, p.grid);
      }
      if (!p.openRows && height > p.r2 - p.r1 + 1) throw new Error(`Requested writing within range [${vr.range}], but tried writing to row [${p.r1 + height - 1}]`);
      if (!p.openCols && width > p.c2 - p.c1 + 1) throw new Error(`Requested writing within range [${vr.range}], but tried writing to column [${p.c1 + width - 1}]`);
      values.forEach((row) => row.forEach(checkValue));
      return { p, values };
    });
    for (const { p, values } of plans) writeBlock(p.grid, p.r1, p.c1, values);
  }

  append(spreadsheetId: string, range: string, values: CellValue[][]): { updatedRange: string } {
    this.enter('append');
    const p = this.parse(spreadsheetId, range, 'write');
    const width = Math.max(0, ...values.map((r) => r.length));
    if (p.c1 + width - 1 > p.grid.columnCount) throw gridError(range, p.grid);
    values.forEach((row) => row.forEach(checkValue));
    let last = 0;
    for (let r = 0; r < p.grid.rowCount; r++) if ((p.grid.cells[r] ?? []).some((v) => v !== undefined && v !== '')) last = r + 1;
    const start = last + 1;
    // INSERT_ROWS: inserta filas nuevas para los datos (las filas que hubiera debajo se desplazan).
    p.grid.cells.splice(start - 1, 0, ...values.map(() => [] as Cell[]));
    p.grid.rowCount += values.length;
    writeBlock(p.grid, start, p.c1, values);
    const end = start + values.length - 1;
    return { updatedRange: `${displayTitle(p.grid.title)}!${colLetter(p.c1)}${start}:${colLetter(p.c1 + width - 1)}${end}` };
  }

  getSheets(spreadsheetId: string): SheetInfo[] {
    this.enter('getSheets');
    return this.book(spreadsheetId).sheets.map((g) => ({ title: g.title, rowCount: g.rowCount, columnCount: g.columnCount }));
  }

  createSpreadsheet(title: string, sheets: SheetSpec[]): string {
    this.enter('createSpreadsheet');
    const id = `sim-${String(++this.counter).padStart(4, '0')}`;
    const book: Book = { title, sheets: [] };
    for (const s of sheets) addGrid(book, s);
    this.books.set(id, book);
    return id;
  }

  addSheets(spreadsheetId: string, sheets: SheetSpec[]): void {
    this.enter('addSheets');
    const book = this.book(spreadsheetId);
    for (const s of sheets) addGrid(book, s);
  }

  // ───────────── Internos ─────────────

  private enter(method: SheetsMethod): void {
    this.calls[method]++;
    const pending = this.faults.get(method);
    const fault = pending?.shift();
    if (fault) throw fault;
  }

  private book(id: string): Book {
    const b = this.books.get(id);
    if (!b) throw new Error('Requested entity was not found.');
    return b;
  }

  private grid(id: string, title: string): Grid {
    const g = this.book(id).sheets.find((s) => s.title === title);
    if (!g) throw new Error(`Unable to parse range: ${title}`);
    return g;
  }

  private parse(spreadsheetId: string, a1: string, mode: 'read' | 'write'): ParsedRange {
    const { title, ref } = splitA1(a1);
    const grid = this.grid(spreadsheetId, title);
    if (ref === '') return { grid, r1: 1, c1: 1, r2: grid.rowCount, c2: grid.columnCount, openRows: true, openCols: true };
    const m = /^([A-Z]+)?(\d+)?(?::([A-Z]+)?(\d+)?)?$/.exec(ref);
    if (!m || (!m[1] && !m[2])) throw new Error(`Unable to parse range: ${a1}`);
    const hasEnd = ref.includes(':');
    const c1 = m[1] ? colIndex(m[1]) : 1;
    const r1 = m[2] ? Number(m[2]) : 1;
    let c2: number;
    let r2: number;
    let openCols = false;
    let openRows = false;
    if (!hasEnd) {
      c2 = c1;
      r2 = r1;
    } else {
      if (m[3]) c2 = colIndex(m[3]);
      else {
        c2 = grid.columnCount;
        openCols = true;
      }
      if (m[4]) r2 = Number(m[4]);
      else {
        r2 = grid.rowCount;
        openRows = true;
      }
    }
    if (r1 > grid.rowCount || c1 > grid.columnCount || (!openRows && r2 > grid.rowCount) || (!openCols && c2 > grid.columnCount)) {
      throw gridError(a1, grid);
    }
    if (mode === 'write' && !hasEnd) {
      // Una celda de inicio en escritura se extiende según los datos (como la API real).
      return { grid, r1, c1, r2: grid.rowCount, c2: grid.columnCount, openRows: true, openCols: true };
    }
    return { grid, r1, c1, r2, c2, openRows, openCols };
  }
}

function splitA1(a1: string): { title: string; ref: string } {
  if (a1.startsWith("'")) {
    let i = 1;
    let title = '';
    while (i < a1.length) {
      if (a1[i] === "'") {
        if (a1[i + 1] === "'") {
          title += "'";
          i += 2;
          continue;
        }
        break;
      }
      title += a1[i];
      i++;
    }
    const rest = a1.slice(i + 1);
    return { title, ref: rest.startsWith('!') ? rest.slice(1) : '' };
  }
  const bang = a1.indexOf('!');
  return bang < 0 ? { title: a1, ref: '' } : { title: a1.slice(0, bang), ref: a1.slice(bang + 1) };
}

function addGrid(book: Book, s: SheetSpec): void {
  if (book.sheets.some((g) => g.title === s.title)) throw new Error(`A sheet with the name "${s.title}" already exists.`);
  book.sheets.push({ title: s.title, rowCount: s.rowCount, columnCount: s.columnCount, cells: [] });
}

function writeBlock(grid: Grid, r1: number, c1: number, values: CellValue[][]): void {
  values.forEach((row, i) => {
    const target = (grid.cells[r1 - 1 + i] ??= []);
    row.forEach((v, j) => {
      if (v === null || v === undefined) return; // null = no modificar
      target[c1 - 1 + j] = v;
    });
  });
}

function checkValue(v: unknown): void {
  if (v === null || v === undefined) return;
  if (typeof v === 'string') {
    if (v.length > SHEETS_CELL_LIMIT) throw new Error(`Your input contains more than the maximum of ${SHEETS_CELL_LIMIT} characters in a single cell.`);
    return;
  }
  if (typeof v === 'number' || typeof v === 'boolean') return;
  throw new Error(`Invalid value at 'data.values': ${JSON.stringify(v)}`);
}

function trimRows(rows: Cell[][]): CellValue[][] {
  const out = rows.map((r) => {
    let end = r.length;
    while (end > 0 && (r[end - 1] === '' || r[end - 1] === undefined)) end--;
    return r.slice(0, end).map((v) => v ?? '');
  });
  while (out.length > 0 && (out[out.length - 1] as CellValue[]).length === 0) out.pop();
  return out;
}

function gridError(a1: string, g: Grid): Error {
  return new Error(`Range (${a1}) exceeds grid limits. Max rows: ${g.rowCount}, max columns: ${g.columnCount}`);
}

function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function colLetter(index1: number): string {
  let n = index1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Google devuelve el título sin comillas cuando no las necesita. */
function displayTitle(title: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(title) ? title : `'${title.replace(/'/g, "''")}'`;
}
