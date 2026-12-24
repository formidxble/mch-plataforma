/**
 * Estado de la vista de Actividades compartido entre pantallas (como en la plataforma publicada):
 * el día elegido (Hoy y Semana avanzan juntos) y el perfil de vista (UTP o Docente). Vive en `sessionStorage`.
 */
import { useSyncExternalStore } from 'react';
import { todayIso } from './dates';

type Listener = () => void;

function store<T extends string>(key: string, initial: () => T) {
  const listeners = new Set<Listener>();
  let value: T = ((): T => {
    try {
      return (sessionStorage.getItem(key) as T | null) ?? initial();
    } catch {
      return initial();
    }
  })();
  return {
    get: () => value,
    set(v: T) {
      value = v;
      try {
        sessionStorage.setItem(key, v);
      } catch {
        /* sin sessionStorage */
      }
      for (const l of listeners) l();
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

const day = store<string>('mch:dia', () => todayIso());
const profile = store<'utp' | 'docente'>('mch:perfil', () => 'utp');

/** Día elegido en Hoy y Semana. Al abrir la plataforma otro día, parte en hoy. */
export function useSelectedDay(): [string, (d: string) => void] {
  const v = useSyncExternalStore(day.subscribe, day.get, day.get);
  return [v, day.set];
}

/** Perfil de vista de Actividades: «utp» (gestión del día) o «docente» (mi día). */
export function useViewProfile(): ['utp' | 'docente', (p: 'utp' | 'docente') => void] {
  const v = useSyncExternalStore(profile.subscribe, profile.get, profile.get);
  return [v, profile.set];
}
