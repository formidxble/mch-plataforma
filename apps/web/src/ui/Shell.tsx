import { ArrowLeft, ChevronLeft, Cloud, LogOut, Menu, ShieldCheck, Wrench } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { APPS, appOf, appsFor, can, effectiveProfile, forProfile, navFor, searchNav, type AppId, type NavItem } from '../lib/nav';
import { requestPrimaryAction } from '../lib/primaryAction';
import { useViewProfile } from '../lib/vista';
import { displayName, IdleTracker, needsRefresh, type Session } from '../lib/session';
import { SideStatus } from '../modules/gestion/AccionesPendientes';
import { Calendario } from '../modules/gestion/Calendario';
import { Coberturas } from '../modules/gestion/Coberturas';
import { Espacios } from '../modules/gestion/Espacios';
import { Horarios } from '../modules/gestion/Horarios';
import { Permanentes } from '../modules/gestion/Permanentes';
import { InicioDocente, MiSemana, PedirEspacio, PermisoDocente } from '../modules/gestion/docente/Docente';
import { HojaSemanal } from '../modules/gestion/HojaSemanal';
import { Hoy } from '../modules/gestion/Hoy';
import { ParteDiario } from '../modules/gestion/ParteDiario';
import { Datos } from '../modules/gestion/Datos';
import { RevisionDatos } from '../modules/gestion/RevisionDatos';
import { Licencias, PermisosAdm } from '../modules/gestion/Tramites';
import { Pme } from '../modules/gestion/Pme';
import { Semana } from '../modules/gestion/Semana';
import { SinClases } from '../modules/gestion/SinClases';
import { useMaterialBadges } from '../modules/material/navBadges';
import { useApp, useTables } from './context';
import { AppIcon, NavIcon } from './icons';
import { Brand, Modal } from './kit';
import { match, navigate, useRoute } from './router';

const Libro = lazy(() => import('../modules/libro/Libro'));
const Material = lazy(() => import('../modules/material/Material'));
const Dotacion = lazy(() => import('../modules/dotacion/Dotacion'));
const Admin = lazy(() => import('../modules/admin/Admin'));
const Mantenimiento = lazy(() => import('../modules/dotacion/Mantenimiento'));

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administración',
  directivo_utp: 'Directivo / UTP',
  convivencia: 'Convivencia',
  pie: 'PIE',
  docente: 'Docente',
  asistente_enfermeria: 'Enfermería',
  paradocente: 'Paradocente / Inspectoría',
};

function routeView(path: string, items: NavItem[], profile: 'utp' | 'docente'): ReactNode {
  const allowed = (p: string) => items.some((i) => i.path === p);
  if (path === '/hoy') return <Hoy />;
  if (path === '/semana') return <Semana />;
  if (path === '/calendario') return <Calendario />;
  const hoja = match('/semana/hoja/:lunes', path);
  if (hoja) return <HojaSemanal lunes={hoja.lunes!} />;
  if (path === '/parte-diario' && allowed('/parte-diario')) return <ParteDiario />;
  if (path === '/sin-clases' && allowed('/sin-clases')) return <SinClases />;
  // `/personal` y `/permisos` quedan como alias de las direcciones anteriores.
  if ((path === '/datos' || path === '/personal') && allowed('/datos')) return <Datos key="datos" />;
  if (path === '/preparar-anio' && allowed('/datos')) return <Datos key="preparar" inicial="preparar" />;
  if (path === '/revision-datos' && allowed('/revision-datos')) return <RevisionDatos />;
  if (path === '/permisos-adm' || path === '/permisos') return profile === 'docente' ? <PermisoDocente /> : <PermisosAdm />;
  if (path === '/licencias' && allowed('/licencias')) return <Licencias />;
  if (path === '/espacios') return <Espacios />;
  if (path === '/horarios') return <Horarios />;
  if (path === '/permanentes') return <Permanentes />;
  if (path === '/inicio-docente') return <InicioDocente />;
  if (path === '/mi-semana') return <MiSemana />;
  if (path === '/pedir-espacio') return <PedirEspacio />;
  if (path === '/coberturas' && allowed('/coberturas')) return <Coberturas />;
  if (path === '/pme' && allowed('/pme')) return <Pme />;
  if (path === '/libro' && allowed('/libro')) return <Libro path={path} />;
  if ((path === '/registro' || path.startsWith('/registro/')) && allowed('/registro')) return <Libro path={path} />;
  if ((path === '/libro/panel' && allowed('/libro/panel')) || (path === '/acuerdos' && allowed('/acuerdos'))) return <Libro path={path} />;
  // Áreas del Libro: «/libro/<área>» y sus subrutas; el permiso es el del ítem del menú.
  if (path.startsWith('/libro/') && items.some((i) => i.app === 'libro' && (path === i.path || path.startsWith(`${i.path}/`)) && i.path !== '/libro')) return <Libro path={path} />;
  if ((path === '/cursos' || match('/cursos/:id', path)) && allowed('/cursos')) return <Libro path={path} />;
  if ((path === '/estudiantes' && allowed('/estudiantes')) || (match('/estudiantes/:id', path) && (allowed('/estudiantes') || allowed('/cursos')))) return <Libro path={path} />;
  // Clases y Material: cada ítem del menú abre su vista (el permiso lo decide `allowed`).
  if (items.some((i) => i.app === 'material' && i.path === path)) return <Material path={path} />;
  if (match('/planificador/:id', path) && allowed('/planificador')) return <Material path={path} />;
  if (path === '/dotacion' && allowed('/dotacion')) return <Dotacion />;
  if (path.startsWith('/mantenimiento/') && allowed(path)) return <Mantenimiento path={path} />;
  if (path.startsWith('/admin/') && items.some((i) => i.path === path)) return <Admin path={path} />;
  return (
    <section className="page">
      <h1>Página no disponible</h1>
      <p className="muted">La dirección no existe o su perfil no tiene acceso.</p>
      <button onClick={() => navigate('/hoy')}>Ir a Hoy</button>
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

  useEffect(() => setMenuOpen(false), [path]);

  const currentApp = appOf(path);
  const apps = useMemo(() => appsFor(items), [items]);
  // En el menú móvil se puede mirar otra aplicación sin salir de la página actual.
  const [drawerApp, setDrawerApp] = useState<AppId>(currentApp);
  useEffect(() => setDrawerApp(currentApp), [currentApp]);
  const shownApp = menuOpen ? drawerApp : currentApp;
  const appDef = APPS.find((a) => a.id === shownApp) ?? APPS[0]!;

  const [profile, setProfile] = useViewProfile();
  const viewProfile = effectiveProfile(user, profile);
  const menuItems = useMemo(() => forProfile(items, viewProfile), [items, viewProfile]);
  const sections = useMemo(() => {
    const g = new Map<string, NavItem[]>();
    for (const i of menuItems.filter((x) => x.app === shownApp && !x.hidden)) g.set(i.section, [...(g.get(i.section) ?? []), i]);
    return [...g.entries()];
  }, [menuItems, shownApp]);

  const firstOf = (app: AppId) => items.find((i) => i.app === app)?.path ?? '/hoy';
  // Sección activa: la ruta del menú más larga que contiene la actual (así «/libro/panel» no marca también «/libro»).
  const activePath = items.reduce<string>((best, i) => ((path === i.path || (i.path !== '/hoy' && path.startsWith(`${i.path}/`))) && i.path.length > best.length ? i.path : best), '');
  const active = (p: string) => p === activePath;

  const roleLabel = ROLE_LABELS[user.role] ?? user.role;
  // En el pie del Libro de Clases la dirección y UTP aparecen como «Gestión», igual que en la plataforma anterior.
  const libroRole = user.role === 'admin' || user.role === 'directivo_utp' ? 'Gestión' : roleLabel;
  const hasAdmin = apps.some((a) => a.id === 'admin');
  const canUtp = can(user, 'core.gestion_edit');
  const badges = useMaterialBadges(shownApp === 'material', user);

  return (
    <div className={`shell app-${currentApp} ${menuOpen ? 'menu-open' : ''} ${collapsed && currentApp !== 'admin' ? 'collapsed' : ''}`}>
      <header className="topbar">
        <button className="icon menu-toggle" aria-label="Menú" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
          <Menu size={20} aria-hidden="true" />
        </button>
        <a className="brand" href="#/hoy">
          <Brand />
          <span className="brand-text">Colegio Marina de Chile</span>
        </a>
        <nav className="apps" aria-label="Aplicaciones">
          {apps.map((a) => (
            <a key={a.id} href={`#${firstOf(a.id)}`} className={a.id === currentApp ? 'app-tab active' : 'app-tab'} aria-current={a.id === currentApp ? 'page' : undefined}>
              <AppIcon app={a.id} size={14} />
              <span>{a.label}</span>
            </a>
          ))}
        </nav>
        <div className="top-actions">
          <span className="user-chip" title={roleLabel}>
            <ShieldCheck size={15} aria-hidden="true" />
            <span className="user-name">{displayName(user)}</span>
          </span>
          <button className="logout" aria-label="Salir" onClick={() => logout()}>
            <LogOut size={15} aria-hidden="true" />
            <span>Salir</span>
          </button>
        </div>
      </header>
      <div className="frame">
        <nav className={`sidebar side-${shownApp}`} aria-label="Navegación principal">
          <div className="side-head">
            <span className={appDef.id === 'material' || appDef.id === 'libro' ? 'side-icon' : 'side-icon crest'}>{appDef.id === 'material' || appDef.id === 'libro' ? <AppIcon app={appDef.id} size={18} /> : <Brand />}</span>
            <span className="side-title">
              <strong>{appDef.label}</strong>
              <small>{appDef.id === 'actividades' && viewProfile === 'docente' ? 'Portal docente' : appDef.subtitle}</small>
            </span>
            {/* Mantenimiento no tiene botón para contraer el menú, como en la plataforma anterior. */}
            {shownApp === 'admin' ? null : (
              <button className="icon collapse-toggle" aria-label={collapsed ? 'Expandir panel lateral' : 'Contraer panel lateral'} aria-pressed={collapsed} onClick={() => setCollapsed((c) => !c)}>
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="side-body">
            {apps.length > 1 ? (
              <div className="side-apps" role="group" aria-label="Aplicación">
                {apps.map((a) => (
                  <button key={a.id} className={a.id === shownApp ? 'active' : ''} aria-pressed={a.id === shownApp} onClick={() => setDrawerApp(a.id)}>
                    <AppIcon app={a.id} size={15} />
                    {a.label}
                  </button>
                ))}
              </div>
            ) : null}
            {appDef.primaryAction?.visible(user) ? (
              <button
                className="side-primary"
                title={appDef.primaryAction.label}
                onClick={() => {
                  if (shownApp !== currentApp) navigate(firstOf(shownApp));
                  setMenuOpen(false);
                  requestPrimaryAction(shownApp);
                }}
              >
                <NavIcon name={appDef.primaryAction.icon} />
                <span>{appDef.primaryAction.label}</span>
              </button>
            ) : null}
            {sections.map(([section, list]) => (
              <div key={section || 'menu'} className="nav-group">
                {section ? <h3>{section}</h3> : null}
                {list.map((i) => (
                  <a key={i.path} href={`#${i.path}`} onClick={() => setMenuOpen(false)} className={active(i.path) ? 'active' : ''} aria-current={active(i.path) ? 'page' : undefined} title={i.label}>
                    <NavIcon name={i.icon} />
                    <span>{i.label}</span>
                    {i.badge && badges[i.badge] ? <span className={`nav-badge ${badges[i.badge]!.tone}`} aria-hidden="true">{badges[i.badge]!.text}</span> : null}
                  </a>
                ))}
              </div>
            ))}
            <div className={shownApp === 'libro' ? 'side-foot libro' : 'side-foot'}>
              {shownApp === 'libro' ? (
                <div className="libro-foot" title={`${displayName(user)} · ${libroRole}`}>
                  <span className="libro-foot-app">
                    <span className="dot" aria-hidden="true" />
                    <span className="side-label">Libro de Clases · v2</span>
                  </span>
                  <span className="side-label libro-foot-user">
                    {displayName(user)} · {libroRole}
                  </span>
                </div>
              ) : null}
              {shownApp === 'actividades' ? (
                <SideStatus showPending={canUtp} />
              ) : (
                <>
                  {shownApp === 'admin' ? (
                    <div className="side-saved">
                      <Cloud size={15} aria-hidden="true" />
                      <span className="side-label">
                        <strong>
                          Guardado en la plataforma · <AnioDotacion />
                        </strong>
                        <small>Uso interno de UTP. Los datos se guardan en la base de la plataforma, con su sesión.</small>
                      </span>
                    </div>
                  ) : null}
                  <div className={shownApp === 'admin' ? 'side-status admin-hide' : 'side-status'}>
                    <span className="side-sync" title="Datos al día">
                      <span className="dot" aria-hidden="true" />
                      <span className="side-label">{shownApp === 'material' && badges['ciclo:'] ? `${badges['ciclo:'].text} recursos · 0 PII` : `Año escolar ${info.activeYear}`}</span>
                    </span>
                  </div>
                  {shownApp === 'material' && menuItems.some((i) => i.path === '/trayectorias') ? (
                    <a className="side-res" href="#/trayectorias" onClick={() => setMenuOpen(false)} title="Atlas Trayectorias">
                      <NavIcon name="mtrayectorias" />
                      <span>Atlas Trayectorias</span>
                    </a>
                  ) : null}
                </>
              )}
              {(shownApp === 'actividades' && canUtp) || shownApp === 'admin' || shownApp === 'material' ? null : <span className="side-role side-label">{roleLabel}</span>}
              {shownApp === 'actividades' && canUtp ? (
                <div className="side-profile" role="group" aria-label="Perfil de vista">
                  {(['utp', 'docente'] as const).map((p) => (
                    <button
                      key={p}
                      className={profile === p ? 'active' : ''}
                      aria-pressed={profile === p}
                      onClick={() => {
                        setProfile(p);
                        navigate('/hoy');
                      }}
                    >
                      {p === 'utp' ? 'UTP' : 'Docente'}
                    </button>
                  ))}
                </div>
              ) : null}
              {shownApp === 'admin' ? (
                <a className="side-link" href="#/hoy" title="Volver a la plataforma">
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>Volver a la plataforma</span>
                </a>
              ) : hasAdmin && shownApp !== 'material' ? (
                <a className="side-link" href={`#${firstOf('admin')}`} title="Mantenimiento">
                  <Wrench size={14} aria-hidden="true" />
                  <span>Mantenimiento</span>
                </a>
              ) : null}
            </div>
          </div>
        </nav>
        <main className="content" id="contenido">
          <Suspense fallback={<p className="muted">Cargando módulo…</p>}>{routeView(path, items, viewProfile)}</Suspense>
        </main>
      </div>
      {palette ? <Palette items={menuItems} onClose={() => setPalette(false)} /> : null}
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

/** Año de la dotación: el último planificado. Tras el cierre coincide con el año activo hasta que se prepare el siguiente. */
function AnioDotacion() {
  const { info } = useApp();
  const t = useTables(['staffing_config']);
  const years = (t.data.staffing_config ?? []).map((c) => Number(c.anio)).filter(Number.isInteger);
  return <>{years.length ? Math.max(...years) : info.activeYear + 1}</>;
}
