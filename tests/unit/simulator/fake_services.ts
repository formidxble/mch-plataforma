/**
 * Simuladores de CacheService, LockService, PropertiesService, Drive, reloj y HMAC para pruebas locales.
 */
import { createHmac } from 'node:crypto';
import { ApiError } from '../../../backends/shared/errors';
import type { CacheStore, Clock, DriveApi, DriveFileMeta, DriveQuota, FolderMover, HmacSha256, LockProvider, MailSender, PropertyStore } from '../../../backends/shared/types';

export class FakeClock implements Clock {
  constructor(public t = Date.UTC(2026, 2, 2, 12, 0, 0)) {}
  now(): number {
    return this.t;
  }
  advance(ms: number): void {
    this.t += ms;
  }
}

/** CacheService: 100 KB por valor, claves ≤ 250 caracteres, TTL máximo 6 h. */
export class FakeCache implements CacheStore {
  static readonly MAX_VALUE_BYTES = 100 * 1024;
  readonly store = new Map<string, { value: string; expires: number }>();
  constructor(private readonly clock: Clock) {}

  get(key: string): string | null {
    const e = this.store.get(key);
    if (!e) return null;
    if (e.expires <= this.clock.now()) {
      this.store.delete(key);
      return null;
    }
    return e.value;
  }
  getAll(keys: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const k of keys) {
      const v = this.get(k);
      if (v !== null) out[k] = v;
    }
    return out;
  }
  put(key: string, value: string, ttlSeconds: number): void {
    if (key.length > 250) throw new Error('Key too long');
    if (Buffer.byteLength(value, 'utf8') > FakeCache.MAX_VALUE_BYTES) throw new Error('Argument too large: value');
    this.store.set(key, { value, expires: this.clock.now() + Math.min(ttlSeconds, 21600) * 1000 });
  }
  putAll(values: Record<string, string>, ttlSeconds: number): void {
    for (const [k, v] of Object.entries(values)) this.put(k, v, ttlSeconds);
  }
  remove(key: string): void {
    this.store.delete(key);
  }
  removeAll(keys: string[]): void {
    for (const k of keys) this.store.delete(k);
  }
  clear(): void {
    this.store.clear();
  }
  /** Simula expulsión de claves por presión de memoria. */
  evict(predicate: (key: string) => boolean): void {
    for (const k of [...this.store.keys()]) if (predicate(k)) this.store.delete(k);
  }
  keys(): string[] {
    return [...this.store.keys()];
  }
}

/** LockService.getScriptLock(): un solo poseedor; si otra ejecución lo tiene, vence el tiempo de espera. */
export class FakeLock implements LockProvider {
  held = false;
  acquisitions = 0;
  private external = false;

  withLock<T>(_timeoutMs: number, fn: () => T): T {
    if (this.held || this.external) throw new ApiError('RATE_LIMIT', 'El servidor está ocupado. Reintente en unos segundos.');
    this.held = true;
    this.acquisitions++;
    try {
      return fn();
    } finally {
      this.held = false;
    }
  }
  /** Simula otra ejecución concurrente que retiene el lock. */
  holdExternally(on = true): void {
    this.external = on;
  }
}

export class FakeProperties implements PropertyStore {
  readonly map = new Map<string, string>();
  get(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.map.set(key, value);
  }
}

/** Drive en memoria: archivos, carpetas padre, cuota y contadores de llamadas. */
export class FakeDrive implements DriveApi, FolderMover {
  readonly moves: { fileId: string; folderId: string }[] = [];
  readonly files = new Map<string, DriveFileMeta & { dataBase64: string }>();
  quota: DriveQuota = { limit: 100 * 1024 * 1024, usage: 0 };
  readonly calls = { getFile: 0, createFile: 0, setParents: 0, getQuota: 0, readFileBase64: 0, copyFile: 0 };
  private seq = 0;

  /** Usado por bootstrapSpreadsheets(). */
  moveToFolder(fileId: string, folderId: string): void {
    this.moves.push({ fileId, folderId });
  }

  /** Siembra un archivo existente (para pruebas de lectura y reubicación). */
  seed(meta: Partial<DriveFileMeta> & { parents: string[] }, dataBase64 = 'aG9sYQ=='): DriveFileMeta {
    const id = meta.id ?? this.nextId();
    const file = { id, name: 'archivo', mimeType: 'application/pdf', size: Buffer.from(dataBase64, 'base64').length, trashed: false, ...meta, dataBase64 };
    this.files.set(id, file);
    return strip(file);
  }

  getFile(fileId: string): DriveFileMeta {
    this.calls.getFile++;
    const f = this.files.get(fileId);
    if (!f) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
    return strip(f);
  }

  createFile(meta: { name: string; mimeType: string; parents: string[] }, dataBase64: string): DriveFileMeta {
    this.calls.createFile++;
    const size = Buffer.from(dataBase64, 'base64').length;
    const file = { id: this.nextId(), ...meta, parents: [...meta.parents], size, trashed: false, dataBase64 };
    this.files.set(file.id, file);
    this.quota = { ...this.quota, usage: this.quota.usage + size };
    return strip(file);
  }

  copyFile(fileId: string, meta: { name: string; parents: string[] }): DriveFileMeta {
    this.calls.copyFile++;
    const src = this.files.get(fileId);
    if (!src || src.trashed) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
    const file = { ...src, id: this.nextId(), name: meta.name, parents: [...meta.parents] };
    this.files.set(file.id, file);
    this.quota = { ...this.quota, usage: this.quota.usage + src.size };
    return strip(file);
  }

  setParents(fileId: string, add: string[], remove: string[]): void {
    this.calls.setParents++;
    const f = this.files.get(fileId);
    if (!f) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
    f.parents = [...f.parents.filter((p) => !remove.includes(p)), ...add.filter((p) => !f.parents.includes(p))];
  }

  getQuota(): DriveQuota {
    this.calls.getQuota++;
    return { ...this.quota };
  }

  readFileBase64(fileId: string): string {
    this.calls.readFileBase64++;
    const f = this.files.get(fileId);
    if (!f) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
    return f.dataBase64;
  }

  createTextFile(meta: { name: string; mimeType: string; parents: string[] }, text: string): DriveFileMeta {
    return this.createFile(meta, Buffer.from(text, 'utf8').toString('base64'));
  }

  listChildren(folderId: string): DriveFileMeta[] {
    return [...this.files.values()].filter((f) => !f.trashed && f.parents.includes(folderId)).map(strip);
  }

  trashFile(fileId: string): void {
    const f = this.files.get(fileId);
    if (!f) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso');
    f.trashed = true;
  }

  /** Texto de un archivo creado con createTextFile. */
  text(fileId: string): string {
    return Buffer.from(this.files.get(fileId)?.dataBase64 ?? '', 'base64').toString('utf8');
  }

  private nextId(): string {
    return `archivo_simulado_${String(++this.seq).padStart(4, '0')}`;
  }
}

function strip(f: DriveFileMeta & { dataBase64?: string }): DriveFileMeta {
  return { id: f.id, name: f.name, mimeType: f.mimeType, size: f.size, parents: [...f.parents], trashed: f.trashed };
}

export class FakeMail implements MailSender {
  readonly sent: { to: string[]; subject: string; body: string }[] = [];
  quota = 100;
  send(to: string[], subject: string, body: string): void {
    if (to.length === 0) return;
    this.quota--;
    this.sent.push({ to, subject, body });
  }
  remainingQuota(): number {
    return this.quota;
  }
}

export const nodeHmac: HmacSha256 = (message, secret) => createHmac('sha256', secret).update(message, 'utf8').digest();
