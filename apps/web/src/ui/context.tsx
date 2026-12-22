import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { friendlyError, type ApiClient, type Service } from '../lib/api';
import type { Session, SessionUser } from '../lib/session';
import type { Rec, SyncClient } from '../lib/sync';

export interface BootstrapInfo {
  appName?: string;
  tagline?: string;
  googleClientId?: string;
  allowedDomain?: string;
  activeYear: number;
  archivedYears?: number[];
}

export interface Toast {
  id: number;
  kind: 'ok' | 'error' | 'info';
  text: string;
}

export interface AppCtx {
  api: ApiClient;
  sync: SyncClient;
  session: Session;
  user: SessionUser;
  info: BootstrapInfo;
  logout: (reason?: string) => void;
  toast: (text: string, kind?: Toast['kind']) => void;
  /** Ejecuta una acción mostrando el error amigable si falla. Devuelve `undefined` en error. */
  run: <T>(fn: () => Promise<T>, okText?: string) => Promise<T | undefined>;
  call: <T = Record<string, unknown>>(service: Service, action: string, payload?: Record<string, unknown>) => Promise<T>;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ value, children }: { value: AppCtx; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp fuera de AppProvider');
  return c;
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const push = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 8000 : 4000);
  }, []);
  return { toasts, push };
}

export function makeRun(toast: AppCtx['toast']): AppCtx['run'] {
  return async (fn, okText) => {
    try {
      const out = await fn();
      if (okText) toast(okText, 'ok');
      return out;
    } catch (err) {
      toast(friendlyError(err), 'error');
      return undefined;
    }
  };
}

export interface TablesState {
  data: Record<string, Rec[]>;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const REFRESH_MS = 120_000;

/**
 * Tablas de un mismo libro: pinta desde la caché local y sincroniza el delta al montar, al volver a la
 * pestaña y cada 2 minutos mientras está visible.
 */
export function useTables(tables: string[], opts: { year?: number; enabled?: boolean } = {}): TablesState {
  const { sync } = useApp();
  const enabled = opts.enabled ?? true;
  const key = tables.join(',');
  const version = useSyncExternalStore(
    (cb) => sync.subscribe(cb),
    () => sync.getVersion(),
  );
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      await sync.sync(key.split(','), opts.year !== undefined ? { year: opts.year } : {});
      setError(null);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [sync, key, opts.year, enabled]);

  useEffect(() => {
    if (!enabled) return;
    void sync.warm(key.split(','), opts.year !== undefined ? { year: opts.year } : {});
    void refresh();
    const onVisible = () => document.visibilityState === 'visible' && void refresh();
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => document.visibilityState === 'visible' && void refresh(), REFRESH_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [refresh, sync, key, opts.year, enabled]);

  const data = useMemo(() => {
    const out: Record<string, Rec[]> = {};
    if (enabled) for (const t of key.split(',')) out[t] = sync.select(t, opts.year);
    else for (const t of key.split(',')) out[t] = [];
    return out;
    // `version` cambia con cada actualización del cliente de sincronización.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, key, opts.year, enabled, sync]);

  return { data, loading, error, refresh };
}

/** Mapa id → registro. */
export function byId(list: Rec[]): Map<string, Rec> {
  return new Map(list.map((r) => [r.id, r]));
}

export const str = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));

export function personName(u: Rec | undefined): string {
  if (!u) return '';
  const n = `${str(u.nombres)} ${str(u.apellidos)}`.trim();
  return n || str(u.email);
}

export function studentName(s: Rec | undefined): string {
  if (!s) return '';
  return `${str(s.nombres)} ${str(s.apellido_paterno)} ${str(s.apellido_materno)}`.replace(/\s+/g, ' ').trim() || s.id;
}
