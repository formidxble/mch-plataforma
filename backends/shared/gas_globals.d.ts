/**
 * Declaraciones mínimas de los servicios de Google Apps Script que usa el núcleo.
 * Solo `gas_adapters.ts` y `gas_app.ts` pueden referenciarlos; el resto del código recibe interfaces.
 */
declare namespace GasSheets {
  interface ValueRange {
    range?: string;
    values?: (string | number | boolean)[][];
  }
}

declare const Sheets: {
  Spreadsheets: {
    create(resource: object): { spreadsheetId: string };
    get(spreadsheetId: string, optionalArgs?: object): {
      sheets?: { properties?: { title?: string; gridProperties?: { rowCount?: number; columnCount?: number } } }[];
    };
    batchUpdate(resource: object, spreadsheetId: string): unknown;
    Values: {
      batchGet(spreadsheetId: string, optionalArgs: object): { valueRanges?: GasSheets.ValueRange[] };
      batchUpdate(resource: object, spreadsheetId: string): unknown;
      append(resource: object, spreadsheetId: string, range: string, optionalArgs: object): { updates?: { updatedRange?: string } };
    };
  };
};

declare const Drive: {
  Files: {
    get(fileId: string, optionalArgs?: object): { parents?: string[] };
    update(resource: object, fileId: string, mediaData: null, optionalArgs?: object): unknown;
  };
};

declare namespace GasCache {
  interface Cache {
    get(key: string): string | null;
    getAll(keys: string[]): Record<string, string>;
    put(key: string, value: string, expirationInSeconds?: number): void;
    putAll(values: Record<string, string>, expirationInSeconds?: number): void;
    remove(key: string): void;
    removeAll(keys: string[]): void;
  }
}

declare const CacheService: { getScriptCache(): GasCache.Cache };

declare const LockService: {
  getScriptLock(): { tryLock(timeoutInMillis: number): boolean; releaseLock(): void };
};

declare const PropertiesService: {
  getScriptProperties(): { getProperty(key: string): string | null; setProperty(key: string, value: string): unknown };
};

declare const Utilities: {
  computeHmacSha256Signature(value: string, key: string, charset?: unknown): number[];
  Charset: { UTF_8: unknown };
};

declare const ContentService: {
  createTextOutput(content: string): { setMimeType(mimeType: unknown): unknown };
  MimeType: { JSON: unknown };
};
