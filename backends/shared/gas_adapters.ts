/**
 * Implementaciones reales de las interfaces del núcleo sobre Google Apps Script.
 * Único archivo (junto a gas_app.ts) que toca globales de Apps Script.
 * Prohibido usar SpreadsheetApp: todo pasa por el servicio avanzado `Sheets` (API v4) y `Drive` (API v3).
 */
import { ApiError } from './errors';
import type { CacheStore, Clock, DriveApi, HmacSha256, LockProvider, PropertyStore, SheetInfo, SheetSpec, SheetsApi } from './types';

export function gasSheetsApi(): SheetsApi {
  return {
    batchGet(spreadsheetId, ranges) {
      const res = Sheets.Spreadsheets.Values.batchGet(spreadsheetId, {
        ranges,
        majorDimension: 'ROWS',
        valueRenderOption: 'UNFORMATTED_VALUE',
        dateTimeRenderOption: 'SERIAL_NUMBER',
      });
      return (res.valueRanges ?? []).map((vr, i) => {
        const out: { range: string; values?: (string | number | boolean)[][] } = { range: vr.range ?? ranges[i] ?? '' };
        if (vr.values) out.values = vr.values;
        return out;
      });
    },
    batchUpdate(spreadsheetId, data) {
      if (data.length === 0) return;
      Sheets.Spreadsheets.Values.batchUpdate({ valueInputOption: 'RAW', data }, spreadsheetId);
    },
    append(spreadsheetId, range, values) {
      const res = Sheets.Spreadsheets.Values.append({ values, majorDimension: 'ROWS' }, spreadsheetId, range, {
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
      });
      const updatedRange = res.updates?.updatedRange;
      if (!updatedRange) throw new ApiError('UPSTREAM_ERROR', 'Sheets no informó el rango insertado.');
      return { updatedRange };
    },
    getSheets(spreadsheetId): SheetInfo[] {
      const res = Sheets.Spreadsheets.get(spreadsheetId, { fields: 'sheets.properties(title,gridProperties(rowCount,columnCount))' });
      return (res.sheets ?? []).map((s) => ({
        title: s.properties?.title ?? '',
        rowCount: s.properties?.gridProperties?.rowCount ?? 0,
        columnCount: s.properties?.gridProperties?.columnCount ?? 0,
      }));
    },
    createSpreadsheet(title, sheets) {
      const res = Sheets.Spreadsheets.create({
        properties: { title, locale: 'es_CL', timeZone: 'America/Santiago' },
        sheets: sheets.map(sheetProperties),
      });
      return res.spreadsheetId;
    },
    addSheets(spreadsheetId, sheets) {
      Sheets.Spreadsheets.batchUpdate({ requests: sheets.map((s) => ({ addSheet: sheetProperties(s) })) }, spreadsheetId);
    },
  };
}

function sheetProperties(s: SheetSpec) {
  return { properties: { title: s.title, gridProperties: { rowCount: s.rowCount, columnCount: s.columnCount, frozenRowCount: 0 } } };
}

export function gasCache(): CacheStore {
  const c = CacheService.getScriptCache();
  return {
    get: (k) => c.get(k),
    getAll: (ks) => c.getAll(ks),
    put: (k, v, ttl) => c.put(k, v, ttl),
    putAll: (vs, ttl) => c.putAll(vs, ttl),
    remove: (k) => c.remove(k),
    removeAll: (ks) => c.removeAll(ks),
  };
}

export function gasLock(): LockProvider {
  return {
    withLock(timeoutMs, fn) {
      const lock = LockService.getScriptLock();
      if (!lock.tryLock(timeoutMs)) throw new ApiError('RATE_LIMIT', 'El servidor está ocupado. Reintente en unos segundos.');
      try {
        return fn();
      } finally {
        lock.releaseLock();
      }
    },
  };
}

export function gasProps(): PropertyStore {
  const p = PropertiesService.getScriptProperties();
  return { get: (k) => p.getProperty(k), set: (k, v) => void p.setProperty(k, v) };
}

export function gasDrive(): DriveApi {
  return {
    moveToFolder(fileId, folderId) {
      const file = Drive.Files.get(fileId, { fields: 'parents', supportsAllDrives: true });
      Drive.Files.update({}, fileId, null, {
        addParents: folderId,
        removeParents: (file.parents ?? []).join(','),
        supportsAllDrives: true,
      });
    },
  };
}

export const gasHmac: HmacSha256 = (message, secret) =>
  Utilities.computeHmacSha256Signature(message, secret, Utilities.Charset.UTF_8).map((b) => b & 0xff);

export const systemClock: Clock = { now: () => Date.now() };
