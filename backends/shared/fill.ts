/**
 * Completar un registro sin pisar lo que ya tiene (`admin.completeBatch` y `scripts/migracion/completar.ts`).
 * Módulo puro y sin dependencias: lo usan Apps Script y Node.
 */
export type Plain = Record<string, unknown>;

export interface Replacement {
  /** Ruta del campo: `['text']` o `['details', 'motivo']`. */
  path: string[];
  from: unknown;
  to: unknown;
}

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

export const isPlain = (v: unknown): v is Plain => !!v && typeof v === 'object' && !Array.isArray(v);

/** Vacío = no hay dato: `false` y `0` sí son datos. */
export function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) || (isPlain(v) && Object.values(v).every(isEmpty));
}

/** JSON comparable: claves ordenadas y sin vacíos dentro de los objetos. */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (isPlain(v)) {
    const keys = Object.keys(v).filter((k) => !isEmpty(v[k])).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? '');
}

/** Copia de `cur` con lo que `add` trae y a `cur` le falta (los objetos, campo a campo; las listas, solo si están vacías). */
export function fillMissing(cur: Plain, add: Plain): Plain {
  const out: Plain = { ...cur };
  for (const [k, v] of Object.entries(add)) {
    if (FORBIDDEN.has(k) || isEmpty(v)) continue;
    if (isEmpty(out[k])) out[k] = v;
    else if (isPlain(out[k]) && isPlain(v)) out[k] = fillMissing(out[k] as Plain, v);
  }
  return out;
}

/** Cambia un campo solo si conserva el valor esperado (`from`). Devuelve `null` si tiene otro. */
export function replaceIfSame(cur: Plain, r: Replacement): Plain | null {
  const [k, ...rest] = r.path;
  if (!k || FORBIDDEN.has(k)) return null;
  if (rest.length) {
    if (!isPlain(cur[k])) return null;
    const inner = replaceIfSame(cur[k] as Plain, { ...r, path: rest });
    return inner && { ...cur, [k]: inner };
  }
  return canon(cur[k]) === canon(r.from) || canon(cur[k]) === canon(r.to) ? { ...cur, [k]: r.to } : null;
}
