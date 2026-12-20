/**
 * Contratos de los servicios externos que usa el motor headless.
 *
 * El motor nunca toca globales de Apps Script directamente: recibe estas interfaces.
 * En producción las implementa `gas_adapters.ts` (Sheets API v4, CacheService,
 * LockService, PropertiesService, Drive API v3); en pruebas, el simulador local
 * de `tests/unit/simulator/`.
 */

/** Valor de celda admitido por Sheets API v4 con `valueInputOption: 'RAW'`. */
export type CellValue = string | number | boolean;

export interface ValueRange {
  range: string;
  /** Sheets omite `values` cuando el rango está vacío. */
  values?: CellValue[][];
}

export interface SheetSpec {
  title: string;
  rowCount: number;
  columnCount: number;
}

export type SheetInfo = SheetSpec;

export interface SheetsApi {
  /** `Values.batchGet` con `valueRenderOption: 'UNFORMATTED_VALUE'` y `majorDimension: 'ROWS'`. */
  batchGet(spreadsheetId: string, ranges: string[]): ValueRange[];
  /** `Values.batchUpdate` con `valueInputOption: 'RAW'` (1 sola llamada HTTP). */
  batchUpdate(spreadsheetId: string, data: ValueRange[]): void;
  /** `Values.append` con `valueInputOption: 'RAW'` e `insertDataOption: 'INSERT_ROWS'`. */
  append(spreadsheetId: string, range: string, values: CellValue[][]): { updatedRange: string };
  /** Pestañas existentes con su tamaño de grilla. */
  getSheets(spreadsheetId: string): SheetInfo[];
  /** Crea un libro con exactamente estas pestañas y devuelve su ID. */
  createSpreadsheet(title: string, sheets: SheetSpec[]): string;
  addSheets(spreadsheetId: string, sheets: SheetSpec[]): void;
}

export interface CacheStore {
  get(key: string): string | null;
  getAll(keys: string[]): Record<string, string>;
  put(key: string, value: string, ttlSeconds: number): void;
  putAll(values: Record<string, string>, ttlSeconds: number): void;
  remove(key: string): void;
  removeAll(keys: string[]): void;
}

export interface LockProvider {
  /**
   * Ejecuta `fn` con el lock de script tomado y lo libera siempre.
   * Si no se obtiene dentro de `timeoutMs`, lanza `ApiError('RATE_LIMIT')`.
   */
  withLock<T>(timeoutMs: number, fn: () => T): T;
}

export interface PropertyStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface Clock {
  /** Timestamp UTC en milisegundos. */
  now(): number;
}

export interface DriveApi {
  moveToFolder(fileId: string, folderId: string): void;
}

/** HMAC-SHA256 de `message` (UTF-8) con `secret` (UTF-8). Devuelve los 32 bytes de la firma. */
export type HmacSha256 = (message: string, secret: string) => ArrayLike<number>;
