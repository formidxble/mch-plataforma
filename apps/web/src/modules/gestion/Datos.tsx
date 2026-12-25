/**
 * Datos y nóminas (Actividades → Administración), como «Configuración» en la plataforma publicada: pestañas
 * «Datos y conexión», Funcionarios, Cursos, Espacios, Matriz fija y Semanas lectivas, con buscador y columnas
 * ordenables. Edita según los permisos de cada tabla (el servidor vuelve a verificarlos).
 */
import { ChevronsUpDown, Eye, Mail, Plus, User } from 'lucide-react';
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { repeatedPairs } from '../../lib/choques';
import { estamentosOf, fullName, shortName } from '../../lib/revisionDatos';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { useViewProfile } from '../../lib/vista';
import { buildXlsx, type Sheet, tableRows } from '../../lib/xlsx';
import { str, useApp, useTables } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { Fld, ModalFoot, Seg } from './ActForm';
import { setVerComo } from './docente/Docente';
import { Ficha } from './Personal';
import { PrepararAnio } from './PrepararAnio';
import { RepetidosModal } from './Repetidos';
import { DATOS_TAB_KEY } from './RevisionDatos';
import './tramites.css';

type Tab = 'datos' | 'funcionarios' | 'cursos' | 'espacios' | 'matriz' | 'semanas' | 'preparar';
const TAB_LABEL: Record<Tab, string> = { datos: 'Datos y conexión', funcionarios: 'Funcionarios', cursos: 'Cursos', espacios: 'Espacios', matriz: 'Matriz fija', semanas: 'Semanas lectivas', preparar: 'Preparar año' };
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const EDIFICIOS: Record<string, string> = { ED_MATRIZ: 'Edificio Matriz', ED_CICLO_MENOR: 'Edificio Ciclo Menor y Párvulo' };
const CATEGORIAS: Record<string, string> = { USO_ESPACIO: 'Usos fijos de espacios', TALLER_ACLE: 'Talleres ACLE', REUNION_FIJA: 'Reuniones fijas', REFORZAMIENTO: 'Reforzamiento' };
/** Prefijo de ID de cada tabla (`schemas/headless-tables.json`). */
const ID_PREFIX: Record<string, string> = { courses: 'crs_', spaces: 'spc_', weekly_matrix: 'mtx_', school_weeks: 'wk_' };
const CICLOS = ['E-Parvularia', 'Primer-Ciclo', 'Segundo-Ciclo', 'E-Media'];

const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** «26 Abr» desde «04-26». */
const cumple = (v: unknown) => {
  const m = /^(\d{2})-(\d{2})$/.exec(str(v));
  return m ? `${Number(m[2])} ${MESES[Number(m[1]) - 1] ?? ''}` : '';
};
const byName = (a: Rec, b: Rec) => str(a.apellidos).localeCompare(str(b.apellidos), 'es') || str(a.nombres).localeCompare(str(b.nombres), 'es');

interface Col {
  label: string;
  value: (r: Rec) => string;
  /** Valor para ordenar, si no es el texto. */
  sort?: (r: Rec) => string | number;
  render?: (r: Rec) => ReactNode;
  className?: string;
}

/** Tabla con buscador y columnas ordenables (clic en el encabezado). */
function DataTable({ rows, cols, onOpen, extra, label }: { rows: Rec[]; cols: Col[]; onOpen?: (r: Rec) => void; extra?: (shown: Rec[]) => ReactNode; label: string }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ i: number; dir: 1 | -1 } | null>(null);
  const [limit, setLimit] = useState(200);
  const words = norm(q).split(/\s+/).filter(Boolean);
  const shown = useMemo(() => {
    const list = rows.filter((r) => words.every((w) => norm(cols.map((c) => c.value(r)).join(' ')).includes(w)));
    if (!sort) return list;
    const c = cols[sort.i]!;
    const key = c.sort ?? c.value;
    return list.slice().sort((a, b) => {
      const x = key(a);
      const y = key(b);
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true })) * sort.dir;
    });
  }, [rows, cols, sort, words.join(' ')]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="card g-card dt-card">
      <div className="dt-bar">
        <input type="search" placeholder="Buscar…" aria-label={`Buscar en ${label}`} value={q} onChange={(e) => setQ(e.target.value)} />
        {extra ? extra(shown) : null}
      </div>
      <div className="tbl-wrap">
        <table className="adm-tbl dt">
          <thead>
            <tr>
              {cols.map((c, i) => (
                <th key={c.label} className={c.className} aria-sort={sort?.i === i ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                  <button className="th-sort" onClick={() => setSort((s) => (s?.i === i ? { i, dir: s.dir === 1 ? -1 : 1 } : { i, dir: 1 }))}>
                    {c.label} <ChevronsUpDown size={11} aria-hidden="true" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, limit).map((r) => (
              <tr key={r.id} className={onOpen ? 'can' : undefined} onClick={onOpen ? () => onOpen(r) : undefined}>
                {cols.map((c, i) => (
                  <td key={c.label} className={c.className}>
                    {i === 0 && onOpen ? (
                      <button className="lnk" onClick={(e) => (e.stopPropagation(), onOpen(r))}>
                        {c.render ? c.render(r) : c.value(r)}
                      </button>
                    ) : c.render ? (
                      c.render(r)
                    ) : (
                      c.value(r)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length === 0 ? <p className="muted sm dt-empty">Sin registros para esta búsqueda.</p> : null}
      {shown.length > limit ? (
        <button className="btn sm dt-more" onClick={() => setLimit((n) => n + 200)}>
          Mostrar más ({shown.length - limit})
        </button>
      ) : null}
    </div>
  );
}

/** `inicial`: pestaña que abre la dirección `#/preparar-anio`. */
export function Datos({ inicial }: { inicial?: Tab }) {
  const { user, info } = useApp();
  const core = useTables(['users', 'courses', 'spaces']);
  const g = useTables(['schedule_blocks', 'weekly_matrix', 'school_weeks', 'calendar_events']);
  const [tab, setTabState] = useState<Tab>(() => {
    const t = inicial ?? (sessionStorage.getItem(DATOS_TAB_KEY) as Tab | null);
    return t && t in TAB_LABEL ? t : 'datos';
  });
  const setTab = (t: Tab) => {
    setTabState(t);
    sessionStorage.setItem(DATOS_TAB_KEY, t);
  };
  const [ficha, setFicha] = useState<Rec | null>(null);
  const [edit, setEdit] = useState<{ table: string; record: Rec | null } | null>(null);
  const [, setProfile] = useViewProfile();
  const users = core.data.users ?? [];
  const courses = core.data.courses ?? [];
  const spaces = core.data.spaces ?? [];
  const blocks = g.data.schedule_blocks ?? [];
  const matrix = g.data.weekly_matrix ?? [];
  const weeks = useMemo(() => (g.data.school_weeks ?? []).slice().sort((a, b) => str(a.inicio).localeCompare(str(b.inicio))), [g.data.school_weeks]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  const nameOf = (id: unknown) => shortName(userMap.get(str(id)));
  const active = useMemo(() => users.filter((u) => u.status !== 'inactive').sort(byName), [users]);

  // Ciclos donde hace clases cada funcionario (por los cursos de su horario).
  const ciclosOf = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const b of blocks) {
      const c = str(courseMap.get(str(b.course_id))?.ciclo);
      if (!c) continue;
      const set = m.get(str(b.user_id)) ?? new Set<string>();
      set.add(c);
      m.set(str(b.user_id), set);
    }
    return (id: string) => [...(m.get(id) ?? [])].sort((a, b) => CICLOS.indexOf(a) - CICLOS.indexOf(b)).join(', ');
  }, [blocks, courseMap]);

  const canTable: Record<string, boolean> = {
    users: can(user, 'core.users'),
    courses: can(user, 'core.admin'),
    spaces: can(user, 'core.admin'),
    weekly_matrix: can(user, 'core.gestion_edit'),
    school_weeks: can(user, 'core.gestion_edit'),
  };
  const TABLE_OF: Partial<Record<Tab, string>> = { funcionarios: 'users', cursos: 'courses', espacios: 'spaces', matriz: 'weekly_matrix', semanas: 'school_weeks' };
  const counts: Record<Tab, number | null> = { datos: null, funcionarios: active.length, cursos: courses.length, espacios: spaces.length, matriz: matrix.length, semanas: weeks.length, preparar: null };
  const tabs = (Object.keys(TAB_LABEL) as Tab[]).filter((t) => t !== 'preparar' || canTable.school_weeks);
  const table = TABLE_OF[tab];
  const open = (t: string) => (r: Rec) => (canTable[t] ? setEdit({ table: t, record: r }) : undefined);
  const lectivaNum = useMemo(() => {
    const m = new Map<string, number>();
    let n = 0;
    for (const w of weeks) if (str(w.tipo) !== 'receso') m.set(w.id, ++n);
    return m;
  }, [weeks]);

  const preview = () => {
    setProfile('docente');
    navigate('/hoy');
  };

  return (
    <section className="page act tram-page datos-page">
      <header className="page-head">
        <div>
          <h1>Configuración</h1>
          <p className="muted">{tab === 'datos' ? 'Datos, respaldo y conexión con Google Workspace' : tab === 'preparar' ? `Semanas lectivas y actividades permanentes de ${info.activeYear}` : `${TAB_LABEL[tab]}: ${counts[tab]} registros`}</p>
        </div>
        <div className="row">
          {can(user, 'core.gestion_edit') ? (
            <button className="btn" onClick={preview}>
              <Eye size={15} aria-hidden="true" /> Previsualizar vista docente
            </button>
          ) : null}
          {table && tab === 'funcionarios' && canTable.users ? (
            <button className="btn dark" onClick={() => navigate('/admin/usuarios')}>
              <Plus size={15} aria-hidden="true" /> Agregar
            </button>
          ) : table && tab !== 'funcionarios' && canTable[table] ? (
            <button className="btn dark" onClick={() => setEdit({ table, record: null })}>
              <Plus size={15} aria-hidden="true" /> Agregar
            </button>
          ) : null}
        </div>
      </header>
      <div className="pills" role="tablist" aria-label="Datos">
        {tabs.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`pill${tab === t ? ' on' : ''}`} onClick={() => setTab(t)}>
            {TAB_LABEL[t]}
            {counts[t] !== null ? <span className="cnt">{counts[t]}</span> : null}
          </button>
        ))}
      </div>
      <Status loading={core.loading || g.loading} error={core.error ?? g.error} onRetry={() => void Promise.all([core.refresh(), g.refresh()])} />

      {tab === 'datos' ? <DatosConexion events={g.data.calendar_events ?? []} users={users} onPreview={preview} /> : null}
      {tab === 'funcionarios' ? (
        <DataTable
          label="Funcionarios"
          rows={active}
          onOpen={setFicha}
          cols={[
            { label: 'Nombre', value: (u) => shortName(u), sort: (u) => `${str(u.apellidos)} ${str(u.nombres)}` },
            { label: 'Estamento', value: (u) => estamentosOf(u).join(', ') },
            { label: 'Departamento', value: (u) => str(u.departamento) },
            { label: 'Ciclo', value: (u) => ciclosOf(u.id) },
            { label: 'Cumpleaños', value: (u) => cumple(u.cumpleanos), sort: (u) => str(u.cumpleanos) },
            { label: 'Correo', value: (u) => str(u.email) },
          ]}
          extra={(shown) => {
            const mails = shown.map((u) => str(u.email)).filter((m) => m.includes('@'));
            return mails.length ? (
              <a className="btn" href={`mailto:?bcc=${encodeURIComponent(mails.join(','))}`}>
                <Mail size={15} aria-hidden="true" /> Enviar correo a {mails.length}
              </a>
            ) : null;
          }}
        />
      ) : null}
      {tab === 'cursos' ? (
        <DataTable
          label="Cursos"
          rows={courses}
          onOpen={canTable.courses ? open('courses') : undefined}
          cols={[
            { label: 'Curso', value: (c) => str(c.name), sort: (c) => Number(c.orden ?? 0) || str(c.name) },
            { label: 'Ciclo', value: (c) => str(c.ciclo) },
            { label: 'Profesor/a jefe', value: (c) => nameOf(c.profesor_jefe_id) },
            { label: 'Profesor/a PIE', value: (c) => nameOf(c.profesor_pie_id) },
            { label: 'Equipo PIE', value: (c) => (Array.isArray(c.equipo_pie_ids) ? (c.equipo_pie_ids as unknown[]).map(nameOf).filter(Boolean).join(', ') : ''), className: 'clip' },
          ]}
        />
      ) : null}
      {tab === 'espacios' ? (
        <DataTable
          label="Espacios"
          rows={spaces.slice().sort((a, b) => str(a.name).localeCompare(str(b.name), 'es'))}
          onOpen={canTable.spaces ? open('spaces') : undefined}
          cols={[
            { label: 'Espacio', value: (s) => str(s.name) },
            { label: 'Edificio', value: (s) => EDIFICIOS[str(s.edificio)] ?? str(s.edificio) },
            { label: 'Capacidad', value: (s) => (s.capacidad ? String(s.capacidad) : ''), sort: (s) => Number(s.capacidad ?? 0) },
            { label: 'Encargado/a', value: (s) => nameOf(s.encargado_id) },
          ]}
        />
      ) : null}
      {tab === 'matriz' ? (
        <DataTable
          label="Matriz fija"
          rows={matrix.slice().sort((a, b) => Number(a.day ?? 0) - Number(b.day ?? 0) || str(a.start).localeCompare(str(b.start)))}
          onOpen={canTable.weekly_matrix ? open('weekly_matrix') : undefined}
          cols={[
            { label: 'Actividad', value: (m) => str(m.title) },
            { label: 'Categoría', value: (m) => CATEGORIAS[str(m.category)] ?? str(m.category) },
            { label: 'Día', value: (m) => DIAS[Number(m.day)] ?? str(m.day), sort: (m) => Number(m.day ?? 0) },
            { label: 'Inicio', value: (m) => str(m.start) },
            { label: 'Fin', value: (m) => str(m.end) },
          ]}
        />
      ) : null}
      {tab === 'semanas' ? (
        <DataTable
          label="Semanas lectivas"
          rows={weeks}
          onOpen={canTable.school_weeks ? open('school_weeks') : undefined}
          cols={[
            { label: 'N°', value: (w) => (lectivaNum.get(w.id) ? String(lectivaNum.get(w.id)) : '—'), sort: (w) => str(w.inicio) },
            { label: 'Inicio', value: (w) => str(w.inicio) },
            { label: 'Término', value: (w) => str(w.fin) },
            { label: 'Tipo', value: (w) => str(w.tipo).toUpperCase() },
            { label: 'Sem.', value: (w) => str(w.semestre) },
            { label: 'Etiqueta', value: (w) => str(w.etiqueta) },
          ]}
        />
      ) : null}
      {tab === 'preparar' && canTable.school_weeks ? <PrepararAnio /> : null}
      {ficha ? <Ficha u={ficha} blocks={blocks} courses={courseMap} seeHours={canTable.users!} onClose={() => setFicha(null)} /> : null}
      {edit ? <RowEditor table={edit.table} record={edit.record} users={active} spaces={spaces} spaceMap={spaceMap} onClose={() => setEdit(null)} /> : null}
    </section>
  );
}

/* ---------- Datos y conexión ---------- */

/** Tablas que entran en «Descargar base unificada», con el nombre de su hoja. */
const BASE_TABLES: [string, string][] = [
  ['users', 'Funcionarios'],
  ['courses', 'Cursos'],
  ['spaces', 'Espacios'],
  ['school_weeks', 'Semanas lectivas'],
  ['weekly_matrix', 'Matriz fija'],
  ['schedule_blocks', 'Horario'],
  ['calendar_events', 'Calendario'],
  ['absences', 'Ausencias'],
  ['leave_requests', 'Solicitudes'],
  ['class_suspensions', 'Cursos sin clases'],
  ['space_bookings', 'Reservas de espacios'],
  ['pme_projects', 'Proyectos PME'],
  ['pme_tasks', 'Tareas PME'],
];

function DatosConexion({ events, users, onPreview }: { events: Rec[]; users: Rec[]; onPreview: () => void }) {
  const { user, info, sync, logout, toast } = useApp();
  useSyncExternalStore(
    (cb) => sync.subscribeActivity(cb),
    () => sync.getActivityVersion(),
  );
  const [verComo, setVer] = useState(() => {
    try {
      return sessionStorage.getItem('mch:ver-como') ?? '';
    } catch {
      return '';
    }
  });
  const [repetidos, setRepetidos] = useState(false);
  const [historial, setHistorial] = useState(false);
  const [busy, setBusy] = useState('');
  const pending = sync.pendingRequests();
  const last = sync.lastSyncAt();
  const pairs = useMemo(() => repeatedPairs(events), [events]);
  const imports = can(user, 'core.imports');
  const people = users.filter((u) => u.status !== 'inactive').sort(byName);
  const groups = [
    ['users', 'courses', 'spaces'],
    ['schedule_blocks', 'weekly_matrix', 'school_weeks', 'calendar_events', 'absences'],
  ];
  const syncNow = async (full = false) => {
    setBusy(full ? 'reload' : 'sync');
    try {
      await Promise.all(groups.map((t) => sync.sync(t, { full })));
      toast(full ? 'Datos recargados desde la Hoja.' : 'Sincronizado.', 'ok');
    } catch {
      toast('No se pudo sincronizar. Revisa la conexión.', 'error');
    } finally {
      setBusy('');
    }
  };
  const download = async () => {
    setBusy('xlsx');
    try {
      // Cada tabla por separado: si el rol no puede leer alguna, el libro sale con las demás.
      const ok = await Promise.allSettled(BASE_TABLES.map(([t]) => sync.sync([t])));
      const sheets: Sheet[] = [];
      BASE_TABLES.forEach(([t, label], i) => {
        if (ok[i]!.status === 'fulfilled') sheets.push({ name: label, rows: tableRows(sync.select(t)) });
      });
      const now = new Date();
      const stamp = now.toLocaleString('es-CL');
      sheets.unshift({
        name: 'LEEME',
        rows: [
          ['Base unificada de Actividades · Colegio Marina de Chile'],
          [`Descargada el ${stamp} por ${user.email} (año escolar ${info.activeYear}).`],
          ['Una hoja por tabla, con los registros vigentes que tu rol puede ver. Los campos con listas van en formato JSON.'],
          ['Es un respaldo de consulta: para cargar cambios usa Mantenimiento → Importar planillas (agrega y actualiza por id; no borra nada).'],
          [],
          ['Hoja', 'Tabla', 'Registros'],
          ...sheets.map((s) => [s.name, BASE_TABLES.find(([, l]) => l === s.name)?.[0] ?? '', s.rows.length - 1]),
        ],
      });
      const bytes = buildXlsx(sheets);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `base-unificada-${now.toISOString().slice(0, 10)}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(`Base descargada (${sheets.length - 1} hojas).`, 'ok');
    } catch {
      toast('No se pudo armar la base. Revisa la conexión.', 'error');
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="cfg-grid">
      <div className="card g-card">
        <div className="g-ch">
          <h3>
            <User size={16} aria-hidden="true" /> Vista docente
          </h3>
        </div>
        <p className="muted sm">
          Lo que ve cada docente al entrar con su correo: <b>Mi día</b>, <b>Mi semana</b>, <b>Pedir espacio</b> y <b>Permisos</b>. Elige a una persona para verla como ella.
        </p>
        <label className="cfg-fld">
          <span>Ver como</span>
          <select
            value={verComo}
            onChange={(e) => {
              setVer(e.target.value);
              setVerComo(e.target.value);
            }}
          >
            <option value="">Mi propia ficha</option>
            {people.map((u) => (
              <option key={u.id} value={u.id}>
                {shortName(u)}
              </option>
            ))}
          </select>
        </label>
        <button className="btn dark wide" onClick={onPreview}>
          <Eye size={15} aria-hidden="true" /> Previsualizar vista docente
        </button>
      </div>
      <div className="card g-card">
        <div className="g-ch">
          <h3>Base de datos unificada</h3>
        </div>
        <p className="muted sm">
          Las tablas de Actividades se descargan en <b>un solo libro .xlsx</b> (una hoja por tabla + un LEEME). Guárdalo como respaldo o revísalo en Excel; para sumar cambios, cárgalos en Mantenimiento.
        </p>
        <button className="btn dark wide" disabled={busy === 'xlsx'} onClick={() => void download()}>
          {busy === 'xlsx' ? 'Armando la base…' : 'Descargar base unificada (.xlsx)'}
        </button>
        {imports ? (
          <button className="btn wide" onClick={() => navigate('/admin/importar')}>
            Actualizar / agregar a la base
          </button>
        ) : null}
        <p className="muted sm">
          Agrega las filas nuevas y actualiza las que tienen el mismo id. <b>No borra nada</b>: lo que ya está en la plataforma y no viene en el archivo se conserva.
        </p>
      </div>
      <div className="card g-card">
        <div className="g-ch">
          <h3>Agregar desde archivos originales</h3>
        </div>
        <p className="muted sm">
          Opcional. Para incorporar datos desde las planillas antiguas del colegio: base de horarios, Calendario Anual o Semanal, o los listados de docentes y asistentes del Mineduc (.csv) para los cumpleaños. El formato se revisa antes de cargar y nada se duplica.
        </p>
        {imports ? (
          <button className="btn wide" onClick={() => navigate('/admin/importar')}>
            <Plus size={15} aria-hidden="true" /> Elegir archivo original
          </button>
        ) : (
          <p className="muted sm">Las cargas las hace la administración en Mantenimiento → Importar planillas.</p>
        )}
      </div>
      <div className="card g-card">
        <div className="g-ch">
          <h3>Limpieza del calendario</h3>
        </div>
        <p className="muted sm">
          {pairs.length ? (
            <>
              <b>
                {pairs.length} evento{pairs.length === 1 ? '' : 's'}
              </b>{' '}
              aparece{pairs.length === 1 ? '' : 'n'} dos veces el mismo día: como hito del mensual y como actividad de la semana.
            </>
          ) : (
            'La semana no repite ningún hito del mensual.'
          )}
        </p>
        {can(user, 'core.gestion_edit') ? (
          <button className="btn wide" onClick={() => (pairs.length ? setRepetidos(true) : toast('La semana no repite ningún hito del mensual.', 'ok'))}>
            Revisar y unir repetidos
          </button>
        ) : null}
      </div>
      <div className="card g-card">
        <div className="g-ch">
          <h3>Conexión</h3>
        </div>
        <p className="cfg-ok">
          <span className={`dot ${pending ? 'amber' : 'green'}`} aria-hidden="true" /> {pending ? 'Sincronizando…' : 'Conectado a Google Sheets (nube)'}
        </p>
        <p className="muted sm">
          Cuenta: <b>{user.email}</b> · Rol: <b>{user.role}</b> · Año escolar: <b>{info.activeYear}</b>
          <br />
          Solicitudes en curso: <b>{pending}</b>
          {last ? ` · Última sincronización ${new Date(last).toLocaleTimeString('es-CL')}` : ''}
        </p>
        <div className="row wrap">
          <button className="btn" disabled={!!busy} onClick={() => void syncNow()}>
            Sincronizar ahora
          </button>
          <button className="btn" onClick={() => setHistorial(true)}>
            Estado e historial de guardado
          </button>
          <button className="btn" disabled={!!busy} onClick={() => void syncNow(true)}>
            Recargar todo desde la Hoja
          </button>
          <button className="btn" onClick={() => logout()}>
            Cerrar sesión y borrar datos de este equipo
          </button>
        </div>
      </div>
      <div className="card g-card">
        <div className="g-ch">
          <h3>Roles</h3>
        </div>
        <p className="muted sm">
          <b>admin</b>: todo, incluida la configuración y las cargas. <b>directivo/UTP</b>: eventos, ausencias, reemplazos y planificación. <b>docente</b>: su día, su semana y sus solicitudes. Los permisos se administran en Mantenimiento → <b>Usuarios y permisos</b>.
        </p>
      </div>
      {can(user, 'core.audit') ? <Ingresos users={users} /> : null}
      {repetidos ? <RepetidosModal pairs={pairs} onClose={() => setRepetidos(false)} /> : null}
      {historial ? <HistorialModal onClose={() => setHistorial(false)} /> : null}
    </div>
  );
}

interface Access {
  user_id?: unknown;
  email?: unknown;
  last_login_at?: unknown;
  login_count?: unknown;
}

/** «Ingresos a la plataforma»: el último ingreso de cada persona, dentro de la misma tarjeta. */
function Ingresos({ users }: { users: Rec[] }) {
  const { call } = useApp();
  const [state, setState] = useState<'idle' | 'loading' | 'error' | Access[]>('idle');
  const load = async () => {
    setState('loading');
    try {
      const r = await call<{ rows: Access[] }>('API_CORE', 'admin.accessSummary');
      setState(r.rows.filter((x) => Number(x.last_login_at) > 0).sort((a, b) => Number(b.last_login_at) - Number(a.last_login_at)));
    } catch {
      setState('error');
    }
  };
  const byEmail = new Map(users.map((u) => [str(u.email).toLowerCase(), u]));
  const list = Array.isArray(state) ? state : null;
  return (
    <div className="card g-card cfg-wide">
      <div className="g-ch">
        <h3>Ingresos a la plataforma</h3>
      </div>
      <p className="muted sm">
        Muestra cuándo entró cada persona por última vez y cuántas veces lo ha hecho. Solo la administración lo ve; el detalle completo está en la <a href="#/admin/bitacora">Bitácora</a>.
      </p>
      <div>
        <button className="btn" disabled={state === 'loading'} onClick={() => void load()}>
          {state === 'loading' ? 'Cargando…' : list ? 'Actualizar' : 'Ver últimos ingresos'}
        </button>
      </div>
      {state === 'error' ? <p className="muted sm">No se pudo cargar el registro.</p> : null}
      {list && !list.length ? <p className="muted sm">Aún no hay ingresos registrados.</p> : null}
      {list?.length ? (
        <div className="tbl-wrap ing-tbl">
          <table className="adm-tbl">
            <thead>
              <tr>
                <th>Último ingreso</th>
                <th>Persona</th>
                <th>Cuenta</th>
                <th>Rol</th>
                <th className="num">Ingresos</th>
              </tr>
            </thead>
            <tbody>
              {list.map((x) => {
                const u = byEmail.get(str(x.email).toLowerCase());
                return (
                  <tr key={str(x.email)}>
                    <td>{new Date(Number(x.last_login_at)).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td>{(u && shortName(u)) || '—'}</td>
                    <td>{str(x.email)}</td>
                    <td>{str(u?.role) || '—'}</td>
                    <td className="num">{Number(x.login_count) || 0}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

/** «Estado e historial de guardado»: solicitudes de esta sesión al servidor y su resultado. */
function HistorialModal({ onClose }: { onClose: () => void }) {
  const { sync } = useApp();
  useSyncExternalStore(
    (cb) => sync.subscribeActivity(cb),
    () => sync.getActivityVersion(),
  );
  const log = sync.history();
  const pending = sync.pendingRequests();
  const last = sync.lastSyncAt();
  const fails = log.filter((e) => !e.ok).length;
  return (
    <Modal title="Estado e historial de guardado" onClose={onClose}>
      <p className="cfg-ok">
        <span className={`dot ${pending ? 'amber' : fails ? 'red' : 'green'}`} aria-hidden="true" />
        {pending ? `${pending} solicitud${pending === 1 ? '' : 'es'} en curso` : 'Todo guardado'}
        {last ? <span className="muted sm"> · última respuesta {new Date(last).toLocaleTimeString('es-CL')}</span> : null}
      </p>
      <p className="muted sm">Cada cambio se guarda de inmediato en la Hoja de Google; si otra persona editó el mismo registro, se avisa y se recarga. El historial es de esta pestaña.</p>
      {log.length === 0 ? (
        <p className="muted sm">Aún no hay solicitudes en esta sesión.</p>
      ) : (
        <div className="tbl-wrap">
          <table className="adm-tbl cfg-log">
            <thead>
              <tr>
                <th>Hora</th>
                <th>Acción</th>
                <th>Tablas</th>
                <th>Resultado</th>
              </tr>
            </thead>
            <tbody>
              {log.map((e, i) => (
                <tr key={i}>
                  <td>{new Date(e.at).toLocaleTimeString('es-CL')}</td>
                  <td>{e.kind === 'mutate' ? `Guardado (${e.count ?? 1} cambio${e.count === 1 ? '' : 's'})` : 'Sincronización'}</td>
                  <td className="muted sm">{e.tables.join(', ')}</td>
                  <td className={e.ok ? undefined : 'sin-r'}>{e.ok ? 'OK' : e.error || 'Error'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

/* ---------- edición de filas ---------- */

function RowEditor({ table, record, users, spaces, spaceMap, onClose }: { table: string; record: Rec | null; users: Rec[]; spaces: Rec[]; spaceMap: Map<string, Rec>; onClose: () => void }) {
  const { sync, run, toast } = useApp();
  const [f, setF] = useState<Record<string, unknown>>(() => ({ ...(record ?? {}) }));
  const v = (k: string) => str(f[k]);
  const set = (k: string) => (x: unknown) => setF((p) => ({ ...p, [k]: x }));
  const userSelect = (k: string, label: string) => (
    <Fld label={label} w="half">
      {(id) => (
        <select id={id} value={v(k)} onChange={(e) => set(k)(e.target.value)}>
          <option value="">— Sin asignar —</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {fullName(u)}
            </option>
          ))}
        </select>
      )}
    </Fld>
  );
  const text = (k: string, label: string, w?: 'half' | 'third', type = 'text') => (
    <Fld label={label} w={w}>
      {(id) => <input id={id} type={type} value={v(k)} onChange={(e) => set(k)(type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />}
    </Fld>
  );
  const TITLES: Record<string, string> = { courses: 'curso', spaces: 'espacio', weekly_matrix: 'actividad fija', school_weeks: 'semana' };
  const required: Record<string, string> = { courses: 'name', spaces: 'name', weekly_matrix: 'title', school_weeks: 'inicio' };

  const save = async () => {
    if (!v(required[table]!).trim()) return toast('Completa el nombre', 'error');
    if (table === 'school_weeks' && (!/^\d{4}-\d{2}-\d{2}$/.test(v('inicio')) || !/^\d{4}-\d{2}-\d{2}$/.test(v('fin')) || v('fin') < v('inicio'))) return toast('Revisa las fechas de la semana', 'error');
    if (table === 'weekly_matrix' && v('end') && v('start') && v('end') <= v('start')) return toast('La hora de término debe ser posterior al inicio', 'error');
    const data = { ...f };
    delete data.id;
    delete data.rev;
    const ok = await run(() => sync.mutate([{ table, op: 'upsert', id: record?.id ?? newId(ID_PREFIX[table] ?? `${table.slice(0, 3)}_`), expectedRev: record?.rev ?? 0, data }]), 'Guardado.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Eliminar este registro? Queda marcado como eliminado en la Hoja.')) return;
    const ok = await run(() => sync.mutate([{ table, op: 'delete', id: record.id, expectedRev: record.rev }]), 'Eliminado.');
    if (ok) onClose();
  };

  return (
    <Modal title={`${record ? 'Editar' : 'Agregar'} ${TITLES[table] ?? 'registro'}`} onClose={onClose}>
      <div className="tf-form">
        {table === 'courses' ? (
          <>
            {text('name', 'Curso', 'half')}
            <Fld label="Ciclo" w="half">
              {(id) => (
                <select id={id} value={v('ciclo')} onChange={(e) => set('ciclo')(e.target.value)}>
                  <option value="">—</option>
                  {CICLOS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              )}
            </Fld>
            {userSelect('profesor_jefe_id', 'Profesor/a jefe')}
            {userSelect('profesor_pie_id', 'Profesor/a PIE')}
            <Fld label="Sala" w="half">
              {(id) => (
                <select id={id} value={v('sala_id')} onChange={(e) => set('sala_id')(e.target.value)}>
                  <option value="">—</option>
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {str(s.name)}
                    </option>
                  ))}
                </select>
              )}
            </Fld>
          </>
        ) : null}
        {table === 'spaces' ? (
          <>
            {text('name', 'Espacio')}
            <Fld label="Edificio" w="half">
              {(id) => (
                <select id={id} value={v('edificio')} onChange={(e) => set('edificio')(e.target.value)}>
                  <option value="">—</option>
                  {Object.entries(EDIFICIOS).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              )}
            </Fld>
            {text('capacidad', 'Capacidad', 'half', 'number')}
            {userSelect('encargado_id', 'Encargado/a')}
            <Seg
              label="Reservable"
              value={f.reservable === false ? 'no' : 'si'}
              options={[
                { value: 'si', label: 'Sí' },
                { value: 'no', label: 'No' },
              ]}
              onChange={(x) => set('reservable')(x === 'si')}
            />
          </>
        ) : null}
        {table === 'weekly_matrix' ? (
          <>
            {text('title', 'Actividad')}
            <Fld label="Categoría" w="half">
              {(id) => (
                <select id={id} value={v('category')} onChange={(e) => set('category')(e.target.value)}>
                  <option value="">—</option>
                  {Object.entries(CATEGORIAS).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              )}
            </Fld>
            <Fld label="Día" w="half">
              {(id) => (
                <select id={id} value={v('day')} onChange={(e) => set('day')(Number(e.target.value))}>
                  {[1, 2, 3, 4, 5].map((d) => (
                    <option key={d} value={d}>
                      {DIAS[d]}
                    </option>
                  ))}
                </select>
              )}
            </Fld>
            {text('start', 'Inicio', 'half', 'time')}
            {text('end', 'Fin', 'half', 'time')}
            <Fld label="Espacio">
              {(id) => (
                <select id={id} value={v('space_id')} onChange={(e) => set('space_id')(e.target.value)}>
                  <option value="">—</option>
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {str(s.name)}
                    </option>
                  ))}
                </select>
              )}
            </Fld>
            {v('space_id') && !spaceMap.has(v('space_id')) ? <p className="muted sm note-wide">El espacio guardado ya no existe.</p> : null}
          </>
        ) : null}
        {table === 'school_weeks' ? (
          <>
            {text('inicio', 'Inicio (lunes)', 'half', 'date')}
            {text('fin', 'Término', 'half', 'date')}
            <Seg
              label="Tipo"
              value={v('tipo') || 'lectiva'}
              options={[
                { value: 'lectiva', label: 'Lectiva' },
                { value: 'receso', label: 'Receso' },
              ]}
              onChange={set('tipo')}
            />
            {text('semestre', 'Semestre', 'half', 'number')}
            {text('etiqueta', 'Etiqueta', 'half')}
          </>
        ) : null}
      </div>
      <ModalFoot
        left={
          record ? (
            <button className="btn danger" onClick={() => void remove()}>
              Eliminar
            </button>
          ) : null
        }
      >
        <button className="btn dark" onClick={() => void save()}>
          Guardar
        </button>
      </ModalFoot>
    </Modal>
  );
}
