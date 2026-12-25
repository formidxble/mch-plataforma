import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiClient, friendlyError, type Transport } from '../lib/api';
import { loadSession, saveSession, type Session } from '../lib/session';
import type { KvStore } from '../lib/store';
import { SyncClient } from '../lib/sync';
import { AppProvider, makeRun, useToasts, type AppCtx, type BootstrapInfo } from './context';
import { Login } from './Login';

const Shell = lazy(() => import('./Shell').then(({ Shell }) => ({ default: Shell })));

export interface AppProps {
  transport: Transport;
  store: KvStore;
  storage?: Storage;
}

const fallbackYear = () => Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric' }).format(new Date()));

export function App({ transport, store, storage = window.sessionStorage }: AppProps) {
  const [session, setSession] = useState<Session | null>(() => loadSession(storage, Date.now()));
  const [info, setInfo] = useState<BootstrapInfo | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { toasts, push } = useToasts();
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const logout = useCallback(
    (reason?: string) => {
      const token = sessionRef.current?.token;
      sessionRef.current = null;
      setSession(null);
      storage.clear();
      void store.clear();
      // En equipos compartidos, la siguiente persona parte en «Mi día», no en la última sección abierta.
      window.history.replaceState(null, '', '#/hoy');
      if (reason) setLoginError(reason);
      if (token) {
        // Registro del cierre en la bitácora; si falla, la sesión local ya está cerrada.
        const body = JSON.stringify({ action: 'auth.logout', token, payload: {} });
        void transport('API_CORE', body).catch(() => {});
      }
    },
    [storage, store, transport],
  );

  const api = useMemo(() => new ApiClient(transport, () => sessionRef.current?.token ?? null, () => logout('Su sesión expiró o fue revocada. Ingrese nuevamente.')), [transport, logout]);

  useEffect(() => {
    api
      .call<BootstrapInfo>('API_CORE', 'auth.bootstrap')
      .then(({ data }) => setInfo({ ...data, activeYear: data.activeYear || fallbackYear() }))
      .catch((err) => {
        setInfo({ activeYear: fallbackYear() });
        setLoginError(friendlyError(err));
      });
  }, [api]);

  const onCredential = useCallback(
    async (idToken: string) => {
      setBusy(true);
      setLoginError(null);
      try {
        const { data } = await api.call<Session>('API_CORE', 'auth.loginGoogle', { idToken });
        await store.clear();
        saveSession(storage, data);
        setSession(data);
      } catch (err) {
        setLoginError(friendlyError(err));
      } finally {
        setBusy(false);
      }
    },
    [api, storage, store],
  );

  const updateSession = useCallback(
    (s: Session) => {
      saveSession(storage, s);
      setSession(s);
    },
    [storage],
  );

  const activeYear = info?.activeYear ?? fallbackYear();
  const userId = session?.user.id;
  // Un cliente de sincronización por usuario: al cambiar de cuenta no se mezcla la caché.
  const sync = useMemo(() => new SyncClient(api, store, () => activeYear), [api, store, activeYear, userId]);

  const ctx = useMemo<AppCtx | null>(
    () =>
      session && info
        ? {
            api,
            sync,
            session,
            user: session.user,
            info,
            logout,
            toast: push,
            run: makeRun(push),
            call: async (service, action, payload = {}) => (await api.call(service, action, payload)).data as never,
          }
        : null,
    [api, sync, session, info, logout, push],
  );

  if (!ctx) {
    return (
      <>
        <Login info={info} error={loginError} busy={busy} onCredential={onCredential} />
        <Toasts toasts={toasts} />
      </>
    );
  }

  return (
    <AppProvider value={ctx}>
      <Suspense fallback={<p role="status">Cargando plataforma…</p>}>
        <Shell onSession={updateSession} />
      </Suspense>
      <Toasts toasts={toasts} />
    </AppProvider>
  );
}

function Toasts({ toasts }: { toasts: { id: number; kind: string; text: string }[] }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
