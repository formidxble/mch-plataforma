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

/** Metadatos mínimos de un archivo en Drive (API v3). */
export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  /** Bytes. Los documentos nativos de Google no informan tamaño: 0. */
  size: number;
  parents: string[];
  trashed: boolean;
}

export interface DriveQuota {
  /** Límite en bytes; `null` si la cuenta no informa límite (almacenamiento ilimitado o agrupado). */
  limit: number | null;
  usage: number;
}

/**
 * Operaciones de bajo nivel sobre Drive API v3 (con `supportsAllDrives`).
 * Las reglas (cuota, tipos permitidos, carpetas autorizadas) viven en `drive_v3.ts`.
 */
export interface DriveApi {
  /** Lanza `ApiError('FORBIDDEN')` si el archivo no existe o la cuenta no tiene acceso. */
  getFile(fileId: string): DriveFileMeta;
  createFile(meta: { name: string; mimeType: string; parents: string[] }, dataBase64: string): DriveFileMeta;
  setParents(fileId: string, add: string[], remove: string[]): void;
  /** Copia un archivo (al que la cuenta tiene acceso) con nuevo nombre y carpetas; la copia pertenece a la cuenta del script. */
  copyFile(fileId: string, meta: { name: string; parents: string[] }): DriveFileMeta;
  getQuota(): DriveQuota;
  /** Contenido binario del archivo en base64 estándar. */
  readFileBase64(fileId: string): string;
  /** Crea un archivo de texto (p. ej. respaldos JSON). */
  createTextFile(meta: { name: string; mimeType: string; parents: string[] }, text: string): DriveFileMeta;
  /** Hijos directos (no en papelera) de una carpeta. */
  listChildren(folderId: string): DriveFileMeta[];
  trashFile(fileId: string): void;
}

/** Correo institucional (MailApp) con control de cuota diaria. */
export interface MailSender {
  send(to: string[], subject: string, body: string): void;
  remainingQuota(): number;
}

/** Lo único que `bootstrapSpreadsheets()` necesita de Drive: mover el libro a su carpeta. */
export interface FolderMover {
  moveToFolder(fileId: string, folderId: string): void;
}

/** HMAC-SHA256 de `message` (UTF-8) con `secret` (UTF-8). Devuelve los 32 bytes de la firma. */
export type HmacSha256 = (message: string, secret: string) => ArrayLike<number>;

/**
 * Consulta el endpoint `tokeninfo` de Google, que valida la firma y la vigencia de un ID token.
 * Devuelve sus claims; lanza `ApiError('AUTH_INVALID')` si Google lo rechaza.
 */
export interface GoogleTokenInfo {
  fetch(idToken: string): Record<string, unknown>;
}

/** Cliente HTTP saliente (UrlFetchApp) para APIs externas como Groq. */
export interface HttpClient {
  request(url: string, opts: { method: 'get' | 'post'; headers?: Record<string, string>; json?: unknown }): { status: number; body: string };
}
