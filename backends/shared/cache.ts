/**
 * Helpers sobre `CacheService` (100 KB por clave, TTL máximo 6 h).
 * Los valores grandes (p. ej. índices `id -> rowNumber`) se fragmentan en trozos de ≤ 80 KB
 * escritos con un solo `putAll`; si falta cualquier fragmento, se trata como *cache miss*.
 */
import type { CacheStore } from './types';

export const CACHE_TTL_SECONDS = 21600;
export const MAX_FRAGMENT_BYTES = 80 * 1024;

interface FragmentHeader {
  n: number;
  len: number;
  v: string;
}

let versionCounter = 0;

export function putLarge(cache: CacheStore, key: string, value: string, ttlSeconds = CACHE_TTL_SECONDS): void {
  // Un carácter ocupa a lo más 4 bytes en UTF-8; si todo es ASCII se aprovecha el fragmento completo.
  // eslint-disable-next-line no-control-regex
  const charsPerFragment = /^[\x00-\x7f]*$/.test(value) ? MAX_FRAGMENT_BYTES - 64 : Math.floor(MAX_FRAGMENT_BYTES / 4) - 64;
  const v = `${Date.now().toString(36)}.${(versionCounter++).toString(36)}`;
  const entries: Record<string, string> = {};
  let n = 0;
  for (let i = 0; i < value.length || n === 0; i += charsPerFragment) {
    entries[`${key}#${n}`] = `${v}|${value.slice(i, i + charsPerFragment)}`;
    n++;
  }
  const header: FragmentHeader = { n, len: value.length, v };
  entries[key] = JSON.stringify(header);
  cache.putAll(entries, ttlSeconds);
}

export function getLarge(cache: CacheStore, key: string): string | null {
  const rawHeader = cache.get(key);
  if (!rawHeader) return null;
  let header: FragmentHeader;
  try {
    header = JSON.parse(rawHeader) as FragmentHeader;
  } catch {
    return null;
  }
  if (!Number.isInteger(header.n) || header.n < 1 || typeof header.v !== 'string') return null;
  const keys = Array.from({ length: header.n }, (_, i) => `${key}#${i}`);
  const got = cache.getAll(keys);
  const prefix = `${header.v}|`;
  let out = '';
  for (const k of keys) {
    const frag = got[k];
    if (frag === undefined || !frag.startsWith(prefix)) return null;
    out += frag.slice(prefix.length);
  }
  return out.length === header.len ? out : null;
}

export function removeLarge(cache: CacheStore, key: string): void {
  const rawHeader = cache.get(key);
  const keys = [key];
  if (rawHeader) {
    try {
      const header = JSON.parse(rawHeader) as FragmentHeader;
      for (let i = 0; i < header.n; i++) keys.push(`${key}#${i}`);
    } catch {
      /* encabezado corrupto: basta con borrar la clave principal */
    }
  }
  cache.removeAll(keys);
}
