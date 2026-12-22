/** Ingreso con Google Identity Services restringido al dominio institucional (docs/05 §1). */
import { useEffect, useRef, useState } from 'react';
import type { BootstrapInfo } from './context';

interface GoogleId {
  initialize(cfg: { client_id: string; callback: (r: { credential?: string }) => void; hd?: string; auto_select?: boolean; ux_mode?: 'popup'; use_fedcm_for_button?: boolean }): void;
  renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
  disableAutoSelect(): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

const GIS_SRC = 'https://accounts.google.com/gsi/client';

function loadGis(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error('GIS no disponible')));
    s.onerror = () => reject(new Error('No se pudo cargar el ingreso con Google'));
    document.head.appendChild(s);
  });
}

export function Login({ info, error, busy, onCredential }: { info: BootstrapInfo | null; error: string | null; busy: boolean; onCredential: (idToken: string) => void }) {
  const btn = useRef<HTMLDivElement>(null);
  const [gisError, setGisError] = useState<string | null>(null);
  const clientId = info?.googleClientId ?? '';

  useEffect(() => {
    if (!clientId || !btn.current) return;
    let cancelled = false;
    loadGis()
      .then((gis) => {
        if (cancelled || !btn.current) return;
        gis.initialize({ client_id: clientId, callback: (r) => r.credential && onCredential(r.credential), ...(info?.allowedDomain ? { hd: info.allowedDomain } : {}), auto_select: false, ux_mode: 'popup', use_fedcm_for_button: true });
        gis.renderButton(btn.current, { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'es', width: 280 });
      })
      .catch((e: Error) => setGisError(e.message));
    return () => {
      cancelled = true;
    };
  }, [clientId, info?.allowedDomain, onCredential]);

  return (
    <main className="login">
      <div className="login-card">
        <div className="brand-mark" aria-hidden="true">
          M
        </div>
        <h1>{info?.appName || 'Plataforma Colegio Marina de Chile'}</h1>
        <p className="muted">{info?.tagline || 'Gestión, libro de cursos y banco de material en un solo lugar.'}</p>
        {info === null && !error ? <p className="muted">Conectando…</p> : null}
        {info && !clientId ? <div className="alert warn">El ingreso con Google aún no está configurado (falta GOOGLE_CLIENT_ID en API_CORE).</div> : null}
        <div ref={btn} className="gis-button" aria-busy={busy} />
        {busy ? <p className="muted">Validando su cuenta…</p> : null}
        {error || gisError ? (
          <div className="alert error" role="alert">
            {error ?? gisError}
          </div>
        ) : null}
        <p className="small muted">Solo cuentas institucionales @{info?.allowedDomain || 'andaliensur.cl'}. En equipos compartidos, la sesión se cierra tras 20 minutos sin actividad.</p>
      </div>
    </main>
  );
}
