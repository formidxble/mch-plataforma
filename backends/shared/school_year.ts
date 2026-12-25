/**
 * Año escolar activo, bitácora del año y estado del cierre (docs/03 §2.7). Lógica pura sobre `PropertiesService`:
 * nunca devuelve IDs de planillas ni secretos.
 */
import { bookPropertyKey, type HeadlessSchema } from './schema';
import type { PropertyStore } from './types';

export const ACTIVE_YEAR_PROP = 'ACTIVE_YEAR';
/** Marca de un cierre en curso (`<año>|<inicio ms>`), para que dos ejecuciones no creen libros duplicados. */
export const CLOSE_LOCK_PROP = 'CIERRE_EN_CURSO';
/** Una ejecución de Apps Script dura como máximo 6 minutos: pasado este plazo la marca quedó de una que se cortó. */
export const CLOSE_LOCK_TTL_MS = 7 * 60_000;
const LOOKBACK_YEARS = 10;

/**
 * Año calendario en America/Santiago. El cambio de año siempre ocurre en horario de verano chileno
 * (UTC-3), así que basta desplazar 3 horas para ubicar exactamente la medianoche del 31-dic.
 */
export function santiagoYear(nowMs: number): number {
  return new Date(nowMs - 3 * 60 * 60 * 1000).getUTCFullYear();
}

export interface ActiveYear {
  year: number;
  /** `ACTIVE_YEAR` está definida; si no, el año se dedujo. */
  fixed: boolean;
}

/**
 * Año escolar activo: `ACTIVE_YEAR` o, si no está definida, el último año (hasta el año calendario) cuyos libros
 * anuales existan. Así, el 1 de enero sin cierre hecho la plataforma sigue en el año abierto en vez de buscar
 * libros inexistentes. Los servicios sin libros anuales, y una instalación nueva, usan el año calendario.
 */
export function resolveActiveYear(props: PropertyStore, schema: HeadlessSchema, servedBooks: string[], nowMs: number): ActiveYear {
  const active = Number(props.get(ACTIVE_YEAR_PROP));
  if (Number.isInteger(active) && active > 2000) return { year: active, fixed: true };
  const calendar = santiagoYear(nowMs);
  const yearly = servedBooks.map((k) => schema.books[k]).filter((b) => b?.sharding === 'yearly');
  if (yearly.length > 0) {
    for (let y = calendar; y >= calendar - LOOKBACK_YEARS; y--) {
      if (yearly.every((b) => !!props.get(bookPropertyKey(b!, y)))) return { year: y, fixed: false };
    }
  }
  return { year: calendar, fixed: false };
}

/**
 * Bitácora en que se escribe ahora: la del año calendario o, si aún no se configura, la última que exista. Es
 * preferible anotar en la del año anterior (cada fila lleva su fecha) que perder el registro.
 */
export function currentAuditBook(props: PropertyStore, schema: HeadlessSchema, nowMs: number): { id: string; year: number } | null {
  const book = schema.books.DB_AUDIT;
  if (!book) return null;
  const calendar = santiagoYear(nowMs);
  for (let y = calendar; y >= calendar - LOOKBACK_YEARS; y--) {
    const id = props.get(bookPropertyKey(book, y));
    if (id) return { id, year: y };
  }
  return null;
}

/** Cierre en curso en este servicio, o `null` si no hay o la marca ya venció. */
export function closingInProgress(props: PropertyStore, nowMs: number): { year: number; startedAt: number } | null {
  const m = /^(\d{4})\|(\d+)$/.exec(props.get(CLOSE_LOCK_PROP) ?? '');
  if (!m) return null;
  const startedAt = Number(m[2]);
  return nowMs - startedAt < CLOSE_LOCK_TTL_MS ? { year: Number(m[1]), startedAt } : null;
}
