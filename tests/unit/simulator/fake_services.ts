/**
 * Simuladores de CacheService, LockService, PropertiesService, reloj y HMAC para pruebas locales.
 */
import { createHmac } from 'node:crypto';
import { ApiError } from '../../../backends/shared/errors';
import type { CacheStore, Clock, DriveApi, HmacSha256, LockProvider, PropertyStore } from '../../../backends/shared/types';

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

export class FakeDrive implements DriveApi {
  readonly moves: { fileId: string; folderId: string }[] = [];
  moveToFolder(fileId: string, folderId: string): void {
    this.moves.push({ fileId, folderId });
  }
}

export const nodeHmac: HmacSha256 = (message, secret) => createHmac('sha256', secret).update(message, 'utf8').digest();
