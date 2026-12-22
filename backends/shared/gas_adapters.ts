/**
 * Implementaciones reales de las interfaces del núcleo sobre Google Apps Script.
 * Único archivo (junto a gas_app.ts) que toca globales de Apps Script.
 * Prohibido usar SpreadsheetApp: todo pasa por el servicio avanzado `Sheets` (API v4) y `Drive` (API v3).
 */
import { ApiError } from './errors';
import type { CacheStore, Clock, DriveApi, DriveFileMeta, GoogleTokenInfo, HmacSha256, HttpClient, MailSender, LockProvider, PropertyStore, SheetInfo, SheetSpec, SheetsApi } from './types';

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

const DRIVE_FIELDS = 'id,name,mimeType,size,parents,trashed';

function toMeta(f: GasDrive.File): DriveFileMeta {
  return {
    id: f.id ?? '',
    name: f.name ?? '',
    mimeType: f.mimeType ?? '',
    size: Number(f.size ?? 0) || 0,
    parents: f.parents ?? [],
    trashed: f.trashed === true,
  };
}

/** 404 o sin permiso → FORBIDDEN (no revela si el archivo existe); el resto → UPSTREAM_ERROR. */
function driveCall<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/not ?found|404|403|insufficient|permission/i.test(msg)) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
    throw new ApiError('UPSTREAM_ERROR', 'Drive no respondió correctamente. Reintente en unos minutos.');
  }
}

export function gasDrive(): DriveApi {
  return {
    getFile(fileId) {
      return driveCall(() => toMeta(Drive.Files.get(fileId, { fields: DRIVE_FIELDS, supportsAllDrives: true })));
    },
    createFile(meta, dataBase64) {
      const blob = Utilities.newBlob(Utilities.base64Decode(dataBase64), meta.mimeType, meta.name);
      return driveCall(() => toMeta(Drive.Files.create(meta, blob, { fields: DRIVE_FIELDS, supportsAllDrives: true })));
    },
    copyFile(fileId, meta) {
      return driveCall(() => toMeta(Drive.Files.copy({ name: meta.name, parents: meta.parents }, fileId, { fields: DRIVE_FIELDS, supportsAllDrives: true })));
    },
    setParents(fileId, add, remove) {
      driveCall(() =>
        Drive.Files.update({}, fileId, null, {
          addParents: add.join(','),
          removeParents: remove.join(','),
          fields: 'id',
          supportsAllDrives: true,
        }),
      );
    },
    getQuota() {
      const q = driveCall(() => Drive.About.get({ fields: 'storageQuota(limit,usage)' })).storageQuota ?? {};
      const limit = q.limit === undefined || q.limit === null || q.limit === '' ? null : Number(q.limit);
      return { limit: limit !== null && Number.isFinite(limit) ? limit : null, usage: Number(q.usage ?? 0) || 0 };
    },
    readFileBase64(fileId) {
      // El servicio avanzado no expone `alt=media` de forma fiable: se usa el endpoint REST v3 con el token del script.
      const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
      const res = UrlFetchApp.fetch(url, { headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` }, muteHttpExceptions: true });
      const code = res.getResponseCode();
      if (code === 404 || code === 403) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
      if (code !== 200) throw new ApiError('UPSTREAM_ERROR', 'Drive no respondió correctamente. Reintente en unos minutos.');
      return Utilities.base64Encode(res.getContent());
    },
    createTextFile(meta, text) {
      const blob = Utilities.newBlob(text, meta.mimeType, meta.name);
      return driveCall(() => toMeta(Drive.Files.create(meta, blob, { fields: DRIVE_FIELDS, supportsAllDrives: true })));
    },
    listChildren(folderId) {
      const out: DriveFileMeta[] = [];
      let pageToken: string | undefined;
      do {
        const res = driveCall(() =>
          Drive.Files.list({
            q: `'${folderId.replace(/[^A-Za-z0-9_-]/g, '')}' in parents and trashed = false`,
            fields: `nextPageToken,files(${DRIVE_FIELDS})`,
            pageSize: 1000,
            supportsAllDrives: true,
            includeItemsFromAllDrives: true,
            ...(pageToken ? { pageToken } : {}),
          }),
        );
        for (const f of res.files ?? []) out.push(toMeta(f));
        pageToken = res.nextPageToken;
      } while (pageToken);
      return out;
    },
    trashFile(fileId) {
      driveCall(() => Drive.Files.update({ trashed: true }, fileId, null, { fields: 'id', supportsAllDrives: true }));
    },
  };
}

export function gasMail(): MailSender {
  return {
    send(to, subject, body) {
      if (to.length === 0) return;
      MailApp.sendEmail({ to: to.join(','), subject, body, noReply: true });
    },
    remainingQuota: () => MailApp.getRemainingDailyQuota(),
  };
}

/** `tokeninfo` por POST (el token no queda en URLs ni registros de acceso). */
export function gasGoogleTokenInfo(): GoogleTokenInfo {
  return {
    fetch(idToken) {
      const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', {
        method: 'post',
        payload: { id_token: idToken },
        muteHttpExceptions: true,
      });
      const code = res.getResponseCode();
      if (code === 400) throw new ApiError('AUTH_INVALID', 'No se pudo verificar la cuenta de Google. Vuelva a intentarlo.');
      if (code !== 200) throw new ApiError('UPSTREAM_ERROR', 'Google no respondió. Reintente en unos segundos.');
      try {
        return JSON.parse(res.getContentText()) as Record<string, unknown>;
      } catch {
        throw new ApiError('UPSTREAM_ERROR', 'Respuesta inesperada de Google.');
      }
    },
  };
}

export function gasHttp(): HttpClient {
  return {
    request(url, opts) {
      const res = UrlFetchApp.fetch(url, {
        method: opts.method,
        headers: opts.headers ?? {},
        muteHttpExceptions: true,
        ...(opts.json !== undefined ? { contentType: 'application/json', payload: JSON.stringify(opts.json) } : {}),
      });
      return { status: res.getResponseCode(), body: res.getContentText() };
    },
  };
}

export const gasHmac: HmacSha256 = (message, secret) =>
  Utilities.computeHmacSha256Signature(message, secret, Utilities.Charset.UTF_8).map((b) => b & 0xff);

export const systemClock: Clock = { now: () => Date.now() };
