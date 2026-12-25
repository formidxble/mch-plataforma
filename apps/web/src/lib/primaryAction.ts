/**
 * Acción principal del menú lateral («Nuevo registro» en Libro de Clases): el Shell la pide y el módulo
 * de la aplicación, que se carga en diferido, la atiende al montarse o en el momento si ya está abierto.
 */
import type { AppId } from './nav';

const EVENT = 'mch:accion-principal';
let pending: AppId | null = null;

export function requestPrimaryAction(app: AppId): void {
  pending = app;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: app }));
}

/** Suscribe al módulo; si había una petición pendiente para esa aplicación, la entrega de inmediato. */
export function onPrimaryAction(app: AppId, fn: () => void): () => void {
  if (pending === app) {
    pending = null;
    fn();
  }
  const handler = (e: Event) => {
    if ((e as CustomEvent<AppId>).detail !== app) return;
    pending = null;
    fn();
  };
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
