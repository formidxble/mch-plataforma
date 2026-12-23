/** Cesta de clase: material elegido en el banco para llevarlo a una clase del planificador (solo esta pestaña). */
import { useSyncExternalStore } from 'react';
import { loadBasket, saveBasket } from '../../lib/banco';

const store = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

let items: string[] | null = null;
const listeners = new Set<() => void>();

function current(): string[] {
  if (items === null) items = loadBasket(store());
  return items;
}

function set(next: string[]): void {
  items = [...new Set(next)].slice(0, 50);
  saveBasket(store(), items);
  for (const l of listeners) l();
}

export interface Basket {
  ids: string[];
  has: (id: string) => boolean;
  toggle: (id: string) => void;
  remove: (id: string) => void;
  clear: () => void;
}

export function useBasket(): Basket {
  const ids = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    current,
  );
  return {
    ids,
    has: (id) => ids.includes(id),
    toggle: (id) => set(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]),
    remove: (id) => set(ids.filter((x) => x !== id)),
    clear: () => set([]),
  };
}
