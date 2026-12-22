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

declare namespace GasDrive {
  interface File {
    id?: string;
    name?: string;
    mimeType?: string;
    size?: string | number;
    parents?: string[];
    trashed?: boolean;
  }
}

declare const Drive: {
  Files: {
    get(fileId: string, optionalArgs?: object): GasDrive.File;
    create(resource: object, mediaData?: GasBlob, optionalArgs?: object): GasDrive.File;
    update(resource: object, fileId: string, mediaData: null, optionalArgs?: object): GasDrive.File;
    copy(resource: object, fileId: string, optionalArgs?: object): GasDrive.File;
    list(optionalArgs: object): { files?: GasDrive.File[]; nextPageToken?: string };
  };
  About: {
    get(optionalArgs: object): { storageQuota?: { limit?: string | number | null; usage?: string | number } };
  };
};

/** Blob opaco de Apps Script. */
type GasBlob = { readonly __gasBlob: unique symbol };

declare const UrlFetchApp: {
  fetch(url: string, params?: object): { getResponseCode(): number; getContent(): number[]; getContentText(): string };
};

declare const ScriptApp: {
  getOAuthToken(): string;
  getProjectTriggers(): GasTriggers.Trigger[];
  deleteTrigger(t: GasTriggers.Trigger): void;
  newTrigger(functionName: string): GasTriggers.Builder;
  WeekDay: { SUNDAY: unknown };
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
  base64Decode(encoded: string): number[];
  base64Encode(data: number[]): string;
  newBlob(data: number[] | string, contentType: string, name: string): GasBlob;
  Charset: { UTF_8: unknown };
};

declare const ContentService: {
  createTextOutput(content: string): { setMimeType(mimeType: unknown): unknown };
  MimeType: { JSON: unknown };
};

declare const MailApp: {
  sendEmail(message: { to: string; subject: string; body: string; noReply?: boolean }): void;
  getRemainingDailyQuota(): number;
};

declare namespace GasTriggers {
  interface Trigger {
    getHandlerFunction(): string;
  }
  interface Builder {
    timeBased(): Builder;
    everyDays(n: number): Builder;
    everyWeeks(n: number): Builder;
    onWeekDay(day: unknown): Builder;
    atHour(h: number): Builder;
    inTimezone(tz: string): Builder;
    create(): Trigger;
  }
}
