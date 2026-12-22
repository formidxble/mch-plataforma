import { ChevronLeft, LogOut, Menu, Search, ShieldCheck } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { APPS, appOf, appsFor, navFor, searchNav, type AppId, type NavItem } from '../lib/nav';
import { displayName, IdleTracker, needsRefresh, type Session } from '../lib/session';
import { Coberturas } from '../modules/gestion/Coberturas';
import { Espacios } from '../modules/gestion/Espacios';
import { Hoy } from '../modules/gestion/Hoy';
import { Permisos } from '../modules/gestion/Permisos';
import { Pme } from '../modules/gestion/Pme';
import { Semana } from '../modules/gestion/Semana';
import { useApp } from './context';
import { AppIcon, NavIcon } from './icons';
import { Brand, Modal } from './kit';
import { match, navigate, useRoute } from './router';

const Libro = lazy(() => import('../modules/libro/Libro'));
const Material = lazy(() => import('../modules/material/Material'));
const Admin = lazy(() => import('../modules/admin/Admin'));

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administración',
  directivo_utp: 'Directivo / UTP',
  convivencia: 'Convivencia',
  pie: 'PIE',
  docente: 'Docente',
  asistente_enfermeria: 'Enfermería',
};

function routeView(path: string, items: NavItem[]): ReactNode {
  const allowed = (p: string) => items.some((i) => i.path === p);
  if (path === '/hoy') return <Hoy />;
  if (path === '/semana') return <Semana />;
  if (path === '/permisos') return <Permisos />;
  if (path === '/espacios') return <Espacios />;
  if (path === '/coberturas' && allowed('/coberturas')) return <Coberturas />;
  if (path === '/pme' && allowed('/pme')) return <Pme />;
  if ((path === '/cursos' || match('/cursos/:id', path) || match('/estudiantes/:id', path) || path === '/acuerdos') && allowed('/cursos')) return <Libro path={path} />;
  if (path === '/banco' && allowed('/banco')) return <Material path={path} />;
  if ((path === '/planificador' || match('/planificador/:id', path)) && allowed('/planificador')) return <Material path={path} />;
  if (path.startsWith('/admin/') && items.some((i) => i.path === path)) return <Admin path={path} />;
  return (
    <section className="page">
      <h1>Página no disponible</h1>
      <p className="muted">La dirección no existe o su perfil no tiene acceso.</p>
      <button onClick={() => navigate('/hoy')}>Ir a Mi día</button>
    </section>
  );
}

export function Shell({ onSession }: { onSession: (s: Session) => void }) {
  const { user, info, logout, api, session, toast } = useApp();
  const path = useRoute();
  const items = useMemo(() => navFor(user), [user]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => sessionStorage.getItem('mch.menu') === 'contraido');
  useEffect(() => sessionStorage.setItem('mch.menu', collapsed ? 'contraido' : 'abierto'), [collapsed]);
  const [palette, setPalette] = useState(false);
  const [warnLeft, setWarnLeft] = useState<number | null>(null);
  const idle = useRef(new IdleTracker(() => Date.now()));

  // Inactividad: cualquier interacción reinicia el contador; aviso 60 s antes del cierre.
  useEffect(() => {
    const touch = () => idle.current.touch();
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const e of events) window.addEventListener(e, touch, { passive: true });
    const timer = setInterval(() => {
      const st = idle.current.state();
      if (st === 'expired') logout('Sesión cerrada por inactividad.');
      else setWarnLeft(st === 'warning' ? idle.current.secondsLeft() : null);
    }, 1000);
    return () => {
      for (const e of events) window.removeEventListener(e, touch);
      clearInterval(timer);
    };
  }, [logout]);

  // Renovación del token antes de que expire (solo con uso activo).
  useEffect(() => {
    const timer = setInterval(async () => {
      if (!needsRefresh(session, Date.now()) || idle.current.state() !== 'active') return;
      try {
        const { data } = await api.call<Session>('API_CORE', 'auth.refresh');
        onSession(data);
      } catch {
        /* AUTH_* ya cierra la sesión; otros errores se reintentan en el siguiente ciclo */
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [api, session, onSession]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const currentApp = appOf(path);
  const apps = useMemo(() => appsFor(items), [items]);

  const sections = useMemo(() => {
    const g = new Map<string, NavItem[]>();
    for (const i of items.filter((x) => x.app === currentApp)) g.set(i.section, [...(g.get(i.section) ?? []), i]);
    return [...g.entries()];
  }, [items, currentApp]);

  const firstOf = (app: AppId) => items.find((i) => i.app === app)?.path ?? '/hoy';
  const active = (p: string) => path === p || (p !== '/hoy' && path.startsWith(`${p}/`)) || (p === '/cursos' && path.startsWith('/estudiantes/'));
  const roleLabel = ROLE_LABELS[user.role] ?? user.role;

  return (
    <div className={`shell ${menuOpen ? 'menu-open' : ''} ${collapsed ? 'collapsed' : ''}`}>
      {/* Solo en celular: botón para abrir el menú lateral. */}
      <header className="mobile-bar">
        <button className="icon menu-toggle" aria-label="Menú" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
          <Menu size={22} aria-hidden="true" />
        </button>
        <a className="brand" href="#/hoy">
          <Brand />
          <span>{info.appName || 'Colegio Marina de Chile'}</span>
        </a>
        <button className="logout mobile-logout" aria-label="Salir" title="Salir" onClick={() => logout()}>
          <LogOut size={18} aria-hidden="true" />
        </button>
      </header>
      <nav className="sidebar" aria-label="Navegación principal">
        <div className="side-brand">
          <a className="brand" href="#/hoy" title={info.appName || 'Colegio Marina de Chile'}>
            <Brand />
            <span className="brand-text">{info.appName || 'Colegio Marina de Chile'}</span>
          </a>
          <button className="icon collapse-toggle" aria-label={collapsed ? 'Expandir panel lateral' : 'Contraer panel lateral'} aria-pressed={collapsed} onClick={() => setCollapsed((c) => !c)}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
        </div>
        {apps.length > 1 ? (
          <nav className="side-apps" aria-label="Aplicaciones">
            {apps.map((a) => (
              <a key={a.id} href={`#${firstOf(a.id)}`} className={a.id === currentApp ? 'active' : ''} aria-current={a.id === currentApp ? 'page' : undefined} title={a.label}>
                <AppIcon app={a.id} size={17} />
                <span>{a.label}</span>
              </a>
            ))}
          </nav>
        ) : null}
        <button className="side-search" onClick={() => setPalette(true)} aria-label="Búsqueda rápida" title="Búsqueda rápida (Ctrl K)">
          <Search size={16} aria-hidden="true" />
          <span>¿Qué desea hacer?</span>
          <kbd>Ctrl K</kbd>
        </button>
        {sections.map(([section, list]) => (
          <div key={section} className="nav-group">
            <h3>{section}</h3>
            {list.map((i) => (
              <a key={i.path} href={`#${i.path}`} className={active(i.path) ? 'active' : ''} aria-current={active(i.path) ? 'page' : undefined} title={i.label} onClick={() => setMenuOpen(false)}>
                <NavIcon name={i.icon} />
                <span>{i.label}</span>
              </a>
            ))}
          </div>
        ))}
        <div className="side-foot">
          <div className="side-user" title={roleLabel}>
            <ShieldCheck size={16} aria-hidden="true" />
            <span>
              <strong>{displayName(user)}</strong>
              <small>
                {roleLabel} · {info.activeYear}
              </small>
            </span>
          </div>
          <button className="logout" aria-label="Salir" title="Salir" onClick={() => logout()}>
            <LogOut size={16} aria-hidden="true" />
            <span>Salir</span>
          </button>
        </div>
      </nav>
      {menuOpen ? <div className="scrim" aria-hidden="true" onClick={() => setMenuOpen(false)} /> : null}
      <main className="content" id="contenido">
        <Suspense fallback={<p className="muted">Cargando módulo…</p>}>{routeView(path, items)}</Suspense>
      </main>
      {palette ? <Palette items={items} onClose={() => setPalette(false)} /> : null}
      {warnLeft !== null ? (
        <Modal title="¿Sigue ahí?" onClose={() => idle.current.touch()}>
          <p>Por seguridad, la sesión se cerrará en {warnLeft} segundos por inactividad.</p>
          <div className="row end">
            <button className="ghost" onClick={() => logout()}>
              Cerrar sesión
            </button>
            <button
              onClick={() => {
                idle.current.touch();
                setWarnLeft(null);
                toast('Sesión extendida.', 'ok');
              }}
            >
              Seguir trabajando
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function Palette({ items, onClose }: { items: NavItem[]; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const results = searchNav(items, q);
  const go = (i: NavItem | undefined) => {
    if (!i) return;
    navigate(i.path);
    onClose();
  };
  return (
    <Modal title="Búsqueda rápida" onClose={onClose}>
      <input
        autoFocus
        className="palette-input"
        placeholder="Escriba una sección (p. ej. «permisos», «banco», «cursos»)"
        value={q}
        aria-label="Buscar sección"
        onChange={(e) => {
          setQ(e.target.value);
          setSel(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setSel((s) => Math.min(s + 1, results.length - 1));
          else if (e.key === 'ArrowUp') setSel((s) => Math.max(s - 1, 0));
          else if (e.key === 'Enter') go(results[sel]);
        }}
      />
      <ul className="palette-list" role="listbox">
        {results.map((r, i) => (
          <li key={r.path} role="option" aria-selected={i === sel}>
            <button className={i === sel ? 'selected' : ''} onClick={() => go(r)}>
              <span>{r.label}</span> <span className="muted small">{APPS.find((a) => a.id === r.app)?.label}</span>
            </button>
          </li>
        ))}
        {results.length === 0 ? <li className="muted">Sin resultados.</li> : null}
      </ul>
    </Modal>
  );
}
