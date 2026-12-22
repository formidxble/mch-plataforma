/**
 * Reglas de archivos sobre Drive API v3 (docs/01 §Drive, docs/03 §2.5).
 *
 * - Subida: valida nombre, tipo, tamaño y base64, y bloquea con `QUOTA_BLOCKED` sobre el umbral crítico.
 * - Lectura autorizada: solo archivos cuya carpeta directa esté en la lista permitida, no en papelera
 *   y bajo el tamaño máximo. La autorización por registro padre (evidences, materials, confidencialidad)
 *   la hace cada servicio antes de llamar aquí; la carpeta es una segunda barrera.
 * - Reubicación: deja el archivo con una sola carpeta padre.
 * - Cuota: nivel `ok` / `warn` / `blocked` según los umbrales de `variables.storage_thresholds`.
 *
 * Nada de base64 llega a Sheets: este módulo devuelve `drive_id` y metadatos, nunca contenido para guardar.
 */
import { ApiError, validation } from './errors';
import type { DriveApi, DriveFileMeta, DriveQuota } from './types';

export interface StorageThresholds {
  /** Fracción de uso que dispara alerta (por defecto 0,80). */
  warn: number;
  /** Fracción de uso que bloquea subidas binarias (por defecto 0,95). */
  block: number;
}

export interface DriveLimits {
  maxUploadBytes: number;
  maxReadBytes: number;
  allowedMimeTypes: readonly string[];
}

export const DEFAULT_THRESHOLDS: StorageThresholds = { warn: 0.8, block: 0.95 };

/**
 * 10 MiB: en base64 son ~13,98 millones de caracteres, dentro del cuerpo máximo que acepta el router.
 */
export const DRIVE_LIMITS: DriveLimits = {
  maxUploadBytes: 10 * 1024 * 1024,
  maxReadBytes: 10 * 1024 * 1024,
  allowedMimeTypes: [
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
};

export type QuotaLevel = 'ok' | 'warn' | 'blocked';

export interface QuotaStatus {
  usage: number;
  limit: number | null;
  /** `usage / limit`, o `null` si no hay límite informado. */
  ratio: number | null;
  level: QuotaLevel;
}

const ID_RE = /^[A-Za-z0-9_-]{10,128}$/;
const MAX_NAME_CHARS = 200;
// Caracteres de control C0/C1 y separadores de línea Unicode.
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

export function assertDriveId(id: unknown, field = 'fileId'): string {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw validation(`${field} inválido`, { field });
  return id;
}

function normalizeThresholds(t: StorageThresholds): StorageThresholds {
  const ok = (n: number) => Number.isFinite(n) && n > 0 && n <= 1;
  if (!ok(t.warn) || !ok(t.block) || t.warn > t.block) throw validation('Umbrales de almacenamiento inválidos', { warn: t.warn, block: t.block });
  return t;
}

export function quotaStatus(q: DriveQuota, thresholds: StorageThresholds = DEFAULT_THRESHOLDS): QuotaStatus {
  const t = normalizeThresholds(thresholds);
  if (q.limit === null || !(q.limit > 0)) return { usage: q.usage, limit: null, ratio: null, level: 'ok' };
  const ratio = q.usage / q.limit;
  const level: QuotaLevel = ratio >= t.block ? 'blocked' : ratio >= t.warn ? 'warn' : 'ok';
  return { usage: q.usage, limit: q.limit, ratio, level };
}

/** Lanza `QUOTA_BLOCKED` si el uso supera el umbral crítico, o si la subida lo haría superar. */
export function assertUploadAllowed(drive: DriveApi, incomingBytes = 0, thresholds: StorageThresholds = DEFAULT_THRESHOLDS): QuotaStatus {
  const q = drive.getQuota();
  const now = quotaStatus(q, thresholds);
  const after = quotaStatus({ limit: q.limit, usage: q.usage + incomingBytes }, thresholds);
  if (after.level === 'blocked') {
    throw new ApiError('QUOTA_BLOCKED', 'Las subidas de archivos están pausadas: el almacenamiento llegó al umbral crítico.', {
      ratio: now.ratio,
      block: thresholds.block,
    });
  }
  return now;
}

/**
 * Bytes que representa un texto base64 estándar (RFC 4648 §4, con relleno obligatorio).
 * Lanza `VALIDATION_ERROR` si no es base64 canónico.
 */
export function base64ByteLength(data: string): number {
  if (data.length === 0 || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw validation('Contenido base64 inválido');
  const pad = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  // Bits sobrantes del último carácter deben ser cero (forma canónica).
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  if (pad > 0) {
    const last = alphabet.indexOf(data.charAt(data.length - pad - 1));
    const mask = pad === 2 ? 0x0f : 0x03;
    if ((last & mask) !== 0) throw validation('Contenido base64 inválido');
  }
  return (data.length / 4) * 3 - pad;
}

export interface UploadInput {
  name: unknown;
  mimeType: unknown;
  dataBase64: unknown;
  folderId: unknown;
}

export interface UploadOptions {
  thresholds?: StorageThresholds;
  limits?: DriveLimits;
}

export function uploadFile(drive: DriveApi, input: UploadInput, opts: UploadOptions = {}): DriveFileMeta {
  const limits = opts.limits ?? DRIVE_LIMITS;
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name === '' || name.length > MAX_NAME_CHARS || CONTROL_RE.test(name)) throw validation('Nombre de archivo inválido', { field: 'name' });
  if (typeof input.mimeType !== 'string' || !limits.allowedMimeTypes.includes(input.mimeType)) {
    throw validation('Tipo de archivo no permitido', { field: 'mimeType', mimeType: String(input.mimeType).slice(0, 100) });
  }
  if (typeof input.dataBase64 !== 'string') throw validation('Falta el contenido del archivo', { field: 'dataBase64' });
  const folderId = assertDriveId(input.folderId, 'folderId');
  const bytes = base64ByteLength(input.dataBase64);
  if (bytes > limits.maxUploadBytes) throw validation('El archivo supera el tamaño máximo', { bytes, max: limits.maxUploadBytes });

  // Llamadas lentas a Drive: siempre fuera del lock de escritura (docs/01).
  assertUploadAllowed(drive, bytes, opts.thresholds);
  return drive.createFile({ name, mimeType: input.mimeType, parents: [folderId] }, input.dataBase64);
}

export interface ReadOptions {
  /** Carpetas cuyos hijos directos se pueden leer. Vacío: no se puede leer nada. */
  allowedFolderIds: readonly string[];
  maxBytes?: number;
}

export function readFile(drive: DriveApi, fileId: unknown, opts: ReadOptions): { meta: DriveFileMeta; dataBase64: string } {
  const meta = authorizedMeta(drive, fileId, opts.allowedFolderIds);
  const max = opts.maxBytes ?? DRIVE_LIMITS.maxReadBytes;
  if (meta.size <= 0 || meta.mimeType.startsWith('application/vnd.google-apps.')) {
    throw validation('Los documentos nativos de Google se abren con su enlace, no se descargan', { mimeType: meta.mimeType });
  }
  if (meta.size > max) throw validation('El archivo supera el tamaño máximo de lectura', { bytes: meta.size, max });
  return { meta, dataBase64: drive.readFileBase64(meta.id) };
}

/** Metadatos de un archivo solo si está en una carpeta autorizada y no en la papelera. */
export function authorizedMeta(drive: DriveApi, fileId: unknown, allowedFolderIds: readonly string[]): DriveFileMeta {
  const id = assertDriveId(fileId);
  const meta = drive.getFile(id);
  const allowed = new Set(allowedFolderIds);
  if (meta.trashed || !meta.parents.some((p) => allowed.has(p))) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
  return meta;
}

/**
 * Deja el archivo con `toFolderId` como única carpeta padre. Idempotente.
 * Devuelve `false` si ya estaba ahí y no hubo cambios.
 */
export function relocateFile(drive: DriveApi, fileId: unknown, toFolderId: unknown): boolean {
  const id = assertDriveId(fileId);
  const target = assertDriveId(toFolderId, 'folderId');
  const meta = drive.getFile(id);
  if (meta.trashed) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
  const remove = meta.parents.filter((p) => p !== target);
  const add = meta.parents.includes(target) ? [] : [target];
  if (add.length === 0 && remove.length === 0) return false;
  drive.setParents(id, add, remove);
  return true;
}

/**
 * Copia dentro de `folderId` un archivo al que la cuenta del script tiene acceso (migración de documentos que
 * pertenecen a otras cuentas). Idempotente: si el archivo ya está en la carpeta, lo devuelve sin copiar.
 * No copia carpetas ni archivos en la papelera, y respeta el umbral crítico de almacenamiento.
 */
export function copyIntoFolder(
  drive: DriveApi,
  fileId: unknown,
  folderId: unknown,
  thresholds: StorageThresholds = DEFAULT_THRESHOLDS,
): { meta: DriveFileMeta; copied: boolean } {
  const id = assertDriveId(fileId);
  const target = assertDriveId(folderId, 'folderId');
  const src = drive.getFile(id);
  if (src.trashed) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
  if (src.mimeType === 'application/vnd.google-apps.folder') throw validation('Las carpetas no se copian', { fileId: id });
  if (src.parents.includes(target)) return { meta: src, copied: false };
  assertUploadAllowed(drive, src.size, thresholds);
  return { meta: drive.copyFile(id, { name: src.name || id, parents: [target] }), copied: true };
}
