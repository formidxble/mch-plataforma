/**
 * Módulo Libro de Clases (carga diferida), con la organización de la plataforma anterior: Inicio y pendientes,
 * Cursos, ficha de curso, Estudiantes y ficha de estudiante. Conserva las funciones propias de la plataforma
 * nueva (asistencia mensual, notas, acuerdos, paneo y reuniones, documentos, planes y años anteriores) como
 * pestañas de las fichas o en «Más herramientas».
 */
import { ChevronRight, Circle, ClipboardPlus, FileText, Search, User as UserIcon } from 'lucide-react';
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { formatDate, todayIso } from '../../lib/dates';
import { adjuntosPorRegistro, coincideEstudiante, conteosPorEstudiante, fechaCorta, nombreLista, opAcuerdo, opsAsistencia, PERFIL, TIPO, anulado, etiquetaEvento, tipoDeEvento, type TipoId } from '../../lib/libroRegistro';
import { dayStatus, findAttendance, isOpen } from '../../lib/libroDiario';
import { can } from '../../lib/nav';
import { estaActivo, historialDe } from '../../lib/pasoCurso';
import type { Rec } from '../../lib/sync';
import { byId, personName, str, studentName, useApp, useTables } from '../../ui/context';
import { match } from '../../ui/router';
import { areaDe, PESTANAS_CURSO, PESTANAS_ESTUDIANTE } from './areas';
import { EventForm } from './EventForm';
import { Historial } from './Historial';
import { Alertas, AgendarEntrevista, Inicio } from './Inicio';
import { AgreementsList, Asistencia, Evidencias, Notas, Timeline } from './parts';
import { agruparAcuerdos, RegistroCard, type CardCtx } from './RegistroCard';
import { LibroProvider, useLibro } from './RegistroModal';
import { Registrar } from './Registrar';
import { Card, Empty, Page, Status } from './ui';
import './libro.css';

const Planes = lazy(() => import('./areas/pie/PlanesEstudiante'));
const Documentos = lazy(() => import('./areas/pie/Documentos'));

const LIBRO_TABLES = ['student_events', 'course_events', 'agreements', 'attendance', 'grades', 'plans', 'evidences'];

/** Tablas del libro que cada perfil puede leer (igual que `canReadTable` del servidor). */
function visibleTables(u: { role: string; perms: string[] }): string[] {
  if (u.role !== 'admin' && u.perms.includes('libro.quick_only') && !u.perms.includes('libro.view_fichas')) return ['student_events', 'attendance', 'evidences'];
  if (!can(u, 'libro.view_fichas')) return ['course_events'];
  return LIBRO_TABLES;
}

export default function Libro({ path }: { path: string }) {
  return (
    <LibroProvider>
      <Vista path={path} />
    </LibroProvider>
  );
}

function Vista({ path }: { path: string }) {
  const course = match('/cursos/:id', path);
  const student = match('/estudiantes/:id', path);
  if (path === '/libro') return <Inicio />;
  if (path === '/libro/panel') return <Alertas />;
  if (path === '/registro' || path.startsWith('/registro/')) return <Registrar path={path} />;
  if (course) return <Curso id={course.id!} />;
  if (student) return <Estudiante id={student.id!} />;
  if (path === '/estudiantes') return <Estudiantes />;
  if (path === '/acuerdos') return <Acuerdos />;
  const Area = areaDe(path);
  if (Area)
    return (
      <Suspense fallback={<p className="muted">Cargando…</p>}>
        <Area path={path} />
      </Suspense>
    );
  return <Cursos />;
}

const inScope = (courses: string[], id: string) => courses.includes('*') || courses.includes(id);
const ordenCurso = (a: Rec, b: Rec) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name));
const activos = (list: Rec[]) => list.filter(estaActivo);

function useStudents(): Rec[] {
  const { user } = useApp();
  const t = useTables(['students'], { enabled: can(user, 'libro.view_fichas') || user.perms.includes('libro.quick_only') });
  return t.data.students ?? [];
}

function NuevoBtn({ opts }: { opts?: Parameters<ReturnType<typeof useLibro>['nuevo']>[0] }) {
  const { nuevo, puede } = useLibro();
  if (!puede) return null;
  return (
    <button className="lib-primary" onClick={() => nuevo(opts)}>
      <ClipboardPlus size={17} aria-hidden="true" /> Nuevo registro
    </button>
  );
}

function Seg({ tabs, value, onChange, label }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="lib-seg" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className={t.id === value ? 'on' : ''} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

function Cursos() {
  const { user } = useApp();
  const core = useTables(['courses', 'users']);
  const students = activos(useStudents());
  const users = byId(core.data.users ?? []);
  const list = (core.data.courses ?? []).filter((c) => inScope(user.courses, c.id) && c.status !== 'inactivo').sort(ordenCurso);
  const count = (id: string) => students.filter((s) => s.course_id === id).length;
  return (
    <Page title="Cursos" subtitle={`${list.length} ${list.length === 1 ? 'curso' : 'cursos'}`}>
      <Status loading={core.loading} error={core.error} onRetry={() => void core.refresh()} />
      {list.length === 0 && !core.loading ? <Empty>No tiene cursos asignados. Pida a administración que los configure.</Empty> : null}
      <div className="lib-cursos">
        {list.map((c) => {
          const jefe = personName(users.get(str(c.profesor_jefe_id)));
          return (
            <a key={c.id} className="lib-card lib-curso" href={`#/cursos/${encodeURIComponent(c.id)}`}>
              <strong>{str(c.name) || c.id}</strong>
              <span>{[students.length ? `${count(c.id)} estudiantes` : '', jefe].filter(Boolean).join(' · ')}</span>
            </a>
          );
        })}
      </div>
    </Page>
  );
}

/** Contexto de las tarjetas de registro: estudiantes, cursos, funcionarios y acuerdos por registro. */
function useCardCtx(agreements: Rec[], evidences: Rec[] = []): CardCtx {
  const studentsList = useStudents();
  const core = useTables(['courses', 'users']);
  return useMemo(
    () => ({ students: byId(studentsList), courses: byId(core.data.courses ?? []), users: byId(core.data.users ?? []), acuerdos: agruparAcuerdos(agreements), adjuntos: adjuntosPorRegistro(evidences) }),
    [studentsList, core.data.courses, core.data.users, agreements, evidences],
  );
}

function Curso({ id }: { id: string }) {
  const { user, sync, run } = useApp();
  const tables = visibleTables(user);
  const core = useTables(['courses', 'users']);
  const libro = useTables(tables);
  const allStudents = useStudents();
  const fichas = tables.includes('student_events');
  const [tab, setTab] = useState(fichas ? 'resumen' : 'paneo');
  const [modo, setModo] = useState<'' | 'A' | 'T'>('');
  const [marcados, setMarcados] = useState<string[]>([]);
  const [fecha, setFecha] = useState(todayIso());
  const [adding, setAdding] = useState(false);
  const course = byId(core.data.courses ?? []).get(id);
  const users = byId(core.data.users ?? []);
  const students = activos(allStudents)
    .filter((s) => s.course_id === id)
    .sort((a, b) => nombreLista(a).localeCompare(nombreLista(b)));
  const ofCourse = (t: string) => (libro.data[t] ?? []).filter((r) => r.course_id === id || (r.scope_type === 'course' && r.scope_id === id));
  const events = ofCourse('student_events');
  const attendance = ofCourse('attendance');
  const conteos = useMemo(() => conteosPorEstudiante(events, attendance), [events, attendance]);
  const ctx = useCardCtx(libro.data.agreements ?? [], libro.data.evidences);
  const recientes = events
    .filter((e) => !anulado(e))
    .sort((a, b) => str(b.date).localeCompare(str(a.date)) || b.rev - a.rev)
    .slice(0, 30);
  const editaAsistencia = can(user, 'libro.attendance_edit');
  const rol = str(course?.profesor_jefe_id) === user.id ? 'Profesor jefe' : (PERFIL[user.role] ?? user.role);
  const ya = (sid: string) => modo !== '' && dayStatus(findAttendance(attendance, sid, fecha.slice(0, 7)), fecha) === modo;

  const tabs = [
    ...(fichas ? [{ id: 'resumen', label: 'Resumen' }] : []),
    ...(tables.includes('attendance') && fichas ? [{ id: 'asistencia', label: 'Asistencia' }] : []),
    ...(tables.includes('course_events') ? [{ id: 'paneo', label: 'Paneo y reuniones' }] : []),
    ...(tables.includes('agreements') ? [{ id: 'acuerdos', label: 'Acuerdos' }] : []),
    ...(tables.includes('evidences') && can(user, 'libro.view_fichas') ? [{ id: 'documentos', label: 'Documentos y DIA' }] : []),
    ...PESTANAS_CURSO.filter((p) => p.visible(user)).map(({ id: t, label }) => ({ id: t, label })),
  ];
  const Extra = PESTANAS_CURSO.find((p) => p.id === tab && p.visible(user))?.Component;

  const empezar = (m: 'A' | 'T') => {
    setTab('resumen');
    setModo(m);
    setMarcados([]);
  };
  const guardar = async () => {
    const dest = students.filter((s) => marcados.includes(s.id)).map((s) => ({ id: s.id, courseId: id }));
    const ops = opsAsistencia(attendance, fecha, dest, modo as 'A' | 'T');
    const n = dest.length;
    const ok = !ops.length || (await run(() => sync.mutate(ops), `${n} ${modo === 'T' ? (n === 1 ? 'atraso registrado' : 'atrasos registrados') : n === 1 ? 'inasistencia registrada' : 'inasistencias registradas'}.`));
    if (ok) {
      setModo('');
      setMarcados([]);
    }
  };

  return (
    <Page
      title={str(course?.name) || 'Curso'}
      subtitle={`${students.length} estudiantes · su rol: ${rol}`}
      actions={
        <>
          {editaAsistencia && !modo ? (
            <>
              <button className="lib-btn" onClick={() => empezar('A')}>
                Pasar inasistencias
              </button>
              <button className="lib-btn" onClick={() => empezar('T')}>
                Registrar atrasos
              </button>
            </>
          ) : null}
          <NuevoBtn opts={{ courseId: id }} />
        </>
      }
    >
      <Status loading={libro.loading} error={libro.error} onRetry={() => void libro.refresh()} />
      {tabs.length > 1 ? <Seg label="Secciones del curso" tabs={tabs} value={tab} onChange={setTab} /> : null}
      {modo && tab === 'resumen' ? (
        <div className="lib-masivo">
          <strong>{modo === 'T' ? 'Atrasos' : 'Inasistencias'}: marque a los estudiantes</strong>
          <input type="date" value={fecha} max={todayIso()} aria-label="Fecha" onChange={(e) => e.target.value && (setFecha(e.target.value), setMarcados([]))} />
          <span className="grow" />
          <button className="lib-btn" onClick={() => (setModo(''), setMarcados([]))}>
            Cancelar
          </button>
          <button className="lib-primary" disabled={!marcados.length} onClick={() => void guardar()}>
            Guardar ({marcados.length})
          </button>
        </div>
      ) : null}
      {tab === 'resumen' ? (
        <div className="lib-curso-grid">
          <section className="lib-card nopad">
            <table className="lib-t">
              <thead>
                <tr>
                  {modo ? <th aria-label="Marcar" className="chk" /> : null}
                  <th>Estudiante</th>
                  <th title="Anotaciones positivas">A+</th>
                  <th title="Anotaciones negativas">A−</th>
                  <th title="Atrasos">Atr.</th>
                  <th title="Inasistencias">Ina.</th>
                  <th title="Entrevistas">Ent.</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const c = conteos.get(s.id);
                  const n = (v: number | undefined) => (v ? v : '');
                  const marcado = marcados.includes(s.id) || ya(s.id);
                  const toggle = () => !ya(s.id) && setMarcados((l) => (l.includes(s.id) ? l.filter((x) => x !== s.id) : [...l, s.id]));
                  return (
                    <tr key={s.id} className={marcado && modo ? 'marcado' : ''} onClick={modo ? toggle : undefined}>
                      {modo ? (
                        <td className="chk">
                          <input type="checkbox" checked={marcado} disabled={ya(s.id)} onChange={toggle} onClick={(e) => e.stopPropagation()} aria-label={nombreLista(s)} />
                        </td>
                      ) : null}
                      <td className="nom">{modo ? nombreLista(s) : <a href={`#/estudiantes/${encodeURIComponent(s.id)}`}>{nombreLista(s)}</a>}</td>
                      <td>{n(c?.pos)}</td>
                      <td>{n(c?.neg)}</td>
                      <td>{n(c?.atr)}</td>
                      <td>{n(c?.ina)}</td>
                      <td>{n(c?.ent)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {students.length === 0 && !libro.loading ? <p className="lib-vacio">Sin estudiantes visibles en este curso.</p> : null}
          </section>
          <section className="lib-card">
            <h2 className="lib-h2">Últimos registros del curso</h2>
            {recientes.length === 0 ? (
              <p className="muted">Sin registros.</p>
            ) : (
              <div className="reg-lista">
                {recientes.map((e) => (
                  <RegistroCard key={e.id} e={e} ctx={ctx} conEstudiante />
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}
      {tab === 'asistencia' ? <Asistencia courseId={id} students={students} attendance={libro.data.attendance ?? []} /> : null}
      {Extra && course ? (
        <Suspense fallback={<p className="muted">Cargando…</p>}>
          <Extra course={course} students={students} />
        </Suspense>
      ) : null}
      {tab === 'paneo' ? (
        <>
          {can(user, 'libro.course_events') ? (
            adding ? (
              <Card title="Nuevo registro de curso" actions={<button className="ghost" onClick={() => setAdding(false)}>Cerrar</button>}>
                <EventForm scope="course" courseId={id} students={students} staff={core.data.users ?? []} onSaved={() => setAdding(false)} />
              </Card>
            ) : (
              <button onClick={() => setAdding(true)}>Nuevo registro de curso</button>
            )
          ) : null}
          <Timeline scope="course" events={ofCourse('course_events')} users={users} />
        </>
      ) : null}
      {tab === 'acuerdos' ? <AgreementsList agreements={ofCourse('agreements')} label={(a) => (a.scope_type === 'student' ? nombreLista(ctx.students.get(str(a.scope_id))) || 'De un estudiante' : 'Del curso')} /> : null}
      {tab === 'documentos' ? <Evidencias scope="course" scopeId={id} courseId={id} evidences={(libro.data.evidences ?? []).filter((e) => e.scope_type === 'course' && e.scope_id === id)} /> : null}
    </Page>
  );
}

const PAGINA = 120;
const SITUACION: Record<string, string> = { retirado: 'Retirado', egresado: 'Egresado' };

function Estudiantes() {
  const { user } = useApp();
  const studentsT = useTables(['students']);
  const core = useTables(['courses']);
  const [q, setQ] = useState('');
  const [curso, setCurso] = useState('');
  const [n, setN] = useState(PAGINA);
  const courses = (core.data.courses ?? []).filter((c) => inScope(user.courses, c.id) && c.status !== 'inactivo').sort(ordenCurso);
  const names = new Map(courses.map((c) => [c.id, str(c.name)]));
  // Egresados y retirados quedan sin curso tras el paso de curso: solo los ve quien tiene acceso a todo el colegio.
  const [fuera, setFuera] = useState(false);
  const todos = user.courses.includes('*');
  const all = (studentsT.data.students ?? []).filter((s) => estaActivo(s) !== fuera && inScope(user.courses, str(s.course_id)));
  const list = all.filter((s) => (!curso || s.course_id === curso) && coincideEstudiante(s, q)).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b)));
  return (
    <Page title="Estudiantes" subtitle={fuera ? `${all.length} egresados y retirados` : `${all.length} en la matrícula`}>
      <Status loading={studentsT.loading} error={studentsT.error} onRetry={() => void studentsT.refresh()} />
      <section className="lib-card">
        <div className="lib-filtros">
          <div className="lib-buscar">
            <Search size={16} aria-hidden="true" />
            <input type="search" placeholder="Nombre o RUN" aria-label="Buscar estudiante" value={q} onChange={(e) => (setQ(e.target.value), setN(PAGINA))} />
          </div>
          <select aria-label="Curso" value={curso} onChange={(e) => (setCurso(e.target.value), setN(PAGINA))}>
            <option value="">Todos los cursos</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {str(c.name)}
              </option>
            ))}
          </select>
          {todos ? (
            <label className="lib-check">
              <input type="checkbox" checked={fuera} onChange={(e) => (setFuera(e.target.checked), setCurso(''), setN(PAGINA))} /> Egresados y retirados
            </label>
          ) : null}
          <span className="muted small">{list.length} {list.length === 1 ? 'resultado' : 'resultados'}</span>
        </div>
        <ul className="lib-est-lista">
          {list.slice(0, n).map((s) => (
            <li key={s.id}>
              <a href={`#/estudiantes/${encodeURIComponent(s.id)}`}>
                <UserIcon size={16} aria-hidden="true" className="muted" />
                <span className="nom">{nombreLista(s)}</span>
                {s.rut ? <span className="muted small run">{str(s.rut)}</span> : null}
                <span className="lib-pill">{fuera ? SITUACION[str(s.status)] : (names.get(str(s.course_id)) ?? '')}</span>
                <ChevronRight size={16} aria-hidden="true" className="muted" />
              </a>
            </li>
          ))}
        </ul>
        {list.length === 0 && !studentsT.loading ? <p className="lib-vacio">Sin resultados.</p> : null}
        {list.length > n ? (
          <button className="lib-btn" onClick={() => setN(n + PAGINA)}>
            Mostrar más
          </button>
        ) : null}
      </section>
    </Page>
  );
}

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function Estudiante({ id }: { id: string }) {
  const { user, info, run, sync } = useApp();
  const tables = visibleTables(user);
  const core = useTables(['courses', 'users']);
  const studentsT = useTables(['students']);
  const libro = useTables(tables);
  const [tab, setTab] = useState('resumen');
  const [filtro, setFiltro] = useState<'todos' | TipoId>('todos');
  const [verAnulados, setVerAnulados] = useState(false);
  const [agendar, setAgendar] = useState(false);
  const s = byId(studentsT.data.students ?? []).get(id);
  const users = byId(core.data.users ?? []);
  const course = byId(core.data.courses ?? []).get(str(s?.course_id));
  const mine = (t: string) => (libro.data[t] ?? []).filter((r) => r.student_id === id || (r.scope_type === 'student' && r.scope_id === id));
  const quick = !tables.includes('agreements');
  const ctx = useCardCtx(mine('agreements'), libro.data.evidences);
  const eventos = mine('student_events').sort((a, b) => str(b.date).localeCompare(str(a.date)) || b.rev - a.rev);
  const vigentes = eventos.filter((e) => !anulado(e));
  const tiposPresentes = [...new Set(vigentes.map((e) => tipoDeEvento(e)).filter((t): t is TipoId => !!t))];
  const listaRegistros = (verAnulados ? eventos : vigentes).filter((e) => filtro === 'todos' || tipoDeEvento(e) === filtro);
  const conteo = new Map<string, number>();
  for (const e of vigentes) conteo.set(etiquetaEvento(e).label, (conteo.get(etiquetaEvento(e).label) ?? 0) + 1);
  const abiertos = mine('agreements')
    .filter((a) => isOpen(a) && a.kind !== 'entrevista')
    .sort((a, b) => (str(a.due_date) || '9999').localeCompare(str(b.due_date) || '9999'));
  const eventoDe = byId(eventos);
  const pieEvents = vigentes.filter((e) => e.area === 'pie');

  const tabs = [
    { id: 'resumen', label: 'Resumen' },
    { id: 'registros', label: `Registros (${vigentes.length})` },
    ...(!quick ? [{ id: 'apoyos', label: 'Apoyos' }] : []),
    { id: 'documentos', label: 'Documentos' },
    ...(!quick
      ? [
          { id: 'asistencia', label: 'Asistencia' },
          { id: 'notas', label: 'Notas' },
          { id: 'ficha', label: 'Ficha' },
        ]
      : []),
    ...(!quick && (info.archivedYears ?? []).length ? [{ id: 'historial', label: 'Años anteriores' }] : []),
    ...PESTANAS_ESTUDIANTE.filter((p) => p.visible(user)).map(({ id: t, label }) => ({ id: t, label })),
  ];
  const Extra = PESTANAS_ESTUDIANTE.find((p) => p.id === tab && p.visible(user))?.Component;

  if (!s && !studentsT.loading) return <Page title="Estudiante">{<Empty>No se encontró el estudiante o no está en sus cursos.</Empty>}</Page>;
  const flags = obj(s?.flags);
  const titular = obj(obj(s?.contacto).titular);
  const correo = str(titular.email) || str(titular.correo);
  const telefono = str(titular.telefono);
  const ultimo = vigentes[0];

  return (
    <Page
      title={nombreLista(s)}
      subtitle={[str(course?.name) || (s && !estaActivo(s) ? SITUACION[str(s.status)] : ''), s?.rut ? `RUN ${str(s.rut)}` : ''].filter(Boolean).join(' · ')}
      actions={
        <>
          {!quick && can(user, 'libro.create_events') ? (
            <button className="lib-btn" onClick={() => setAgendar(true)}>
              Agendar entrevista
            </button>
          ) : null}
          <NuevoBtn opts={{ studentIds: [id] }} />
        </>
      }
    >
      <Status loading={libro.loading} error={libro.error} onRetry={() => void libro.refresh()} />
      {agendar ? <AgendarEntrevista studentId={id} onClose={() => setAgendar(false)} /> : null}
      <Seg label="Secciones de la ficha" tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'resumen' ? (
        <div className="lib-grid2">
          <section className="lib-card">
            {!quick ? (
              <>
                <h2 className="lib-h2">Contacto del apoderado</h2>
                <dl className="lib-dl">
                  {str(titular.nombre) ? (
                    <>
                      <dt>Nombre</dt>
                      <dd>{str(titular.nombre)}</dd>
                    </>
                  ) : null}
                  <dt>Correo</dt>
                  <dd>{correo ? <a href={`mailto:${correo}`}>{correo}</a> : '—'}</dd>
                  <dt>Teléfono</dt>
                  <dd>{telefono ? <a href={`tel:${telefono.replace(/\s+/g, '')}`}>{telefono}</a> : '—'}</dd>
                </dl>
              </>
            ) : null}
            <h2 className="lib-h2">Registros del año</h2>
            {conteo.size === 0 ? (
              <p className="muted">Sin registros este año.</p>
            ) : (
              <div className="lib-conteo">
                {[...conteo.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .map(([label, k]) => {
                    const tono = vigentes.map(etiquetaEvento).find((t) => t.label === label)?.tono ?? 'mut';
                    return (
                      <span key={label}>
                        <span className={`reg-tag ${tono}`}>{label}</span> <strong>{k}</strong>
                      </span>
                    );
                  })}
              </div>
            )}
          </section>
          <section className="lib-card">
            {!quick ? (
              <>
                <h2 className="lib-h2">Acuerdos abiertos ({abiertos.length})</h2>
                {abiertos.length === 0 ? <p className="muted">Sin acuerdos abiertos.</p> : null}
                <ul className="lib-acuerdos">
                  {abiertos.map((a) => {
                    const ev = eventoDe.get(str(a.event_id));
                    return (
                      <li key={a.id}>
                        <button
                          type="button"
                          className="reg-check-btn"
                          disabled={!can(user, 'libro.create_events')}
                          aria-label="Marcar como cumplido"
                          title="Marcar como cumplido"
                          onClick={() => void run(() => sync.mutate([opAcuerdo(a, 'cumplido', user.id, Date.now())]), 'Acuerdo cumplido.')}
                        >
                          <Circle size={18} aria-hidden="true" />
                        </button>
                        <span>
                          {str(a.text)}
                          <small className="muted">{[ev ? `${etiquetaEvento(ev).label} del ${fechaCorta(ev.date)}` : '', a.due_date ? `plazo ${fechaCorta(a.due_date)}` : ''].filter(Boolean).join(' · ')}</small>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : null}
            <h2 className="lib-h2">Último registro</h2>
            {ultimo ? <RegistroCard e={ultimo} ctx={ctx} /> : <p className="muted">Sin registros.</p>}
          </section>
        </div>
      ) : null}

      {tab === 'registros' ? (
        <section className="lib-card">
          <div className="lib-filtros">
            <Seg
              label="Filtrar registros"
              tabs={[{ id: 'todos', label: 'Todos' }, ...tiposPresentes.map((t) => ({ id: t, label: TIPO[t].grupo === 'Entrevistas' ? 'Entrevistas' : TIPO[t].label }))]}
              value={filtro}
              onChange={(v) => setFiltro(v as 'todos' | TipoId)}
            />
            <label className="lib-check">
              <input type="checkbox" checked={verAnulados} onChange={(e) => setVerAnulados(e.target.checked)} /> Ver anulados
            </label>
          </div>
          {listaRegistros.length === 0 ? <p className="lib-vacio">Sin registros.</p> : null}
          <div className="reg-lista">
            {listaRegistros.map((e) => (
              <RegistroCard key={e.id} e={e} ctx={ctx} ancho />
            ))}
          </div>
        </section>
      ) : null}

      {tab === 'apoyos' ? (
        <>
          <div className="lib-grid2">
            <section className="lib-card">
              <h2 className="lib-h2">Programa de Integración (PIE)</h2>
              <p className="muted">{flags.pie ? 'Estudiante del Programa de Integración Escolar.' : 'Sin información PIE en la ficha.'}</p>
              <h2 className="lib-h2">Salud</h2>
              <p className="muted">{str(obj(s?.salud).resumen) || 'Sin información de salud en la ficha.'}</p>
              {flags.riesgo_repitencia ? (
                <>
                  <h2 className="lib-h2">Riesgo de repitencia</h2>
                  <p className="muted">Marcado en la ficha.</p>
                </>
              ) : null}
            </section>
            <section className="lib-card">
              <h2 className="lib-h2">Intervenciones PIE ({pieEvents.length})</h2>
              {pieEvents.length === 0 ? (
                <p className="muted">Sin intervenciones registradas.</p>
              ) : (
                <div className="reg-lista">
                  {pieEvents.map((e) => (
                    <RegistroCard key={e.id} e={e} ctx={ctx} />
                  ))}
                </div>
              )}
            </section>
          </div>
          <section className="lib-card">
            <h2 className="lib-h2">Planes de apoyo</h2>
            <Suspense fallback={<p className="muted">Cargando…</p>}>
              <Planes studentId={id} courseId={str(s?.course_id)} plans={mine('plans')} />
            </Suspense>
          </section>
        </>
      ) : null}

      {tab === 'documentos' ? (
        <section className="lib-card">
          <div className="lib-docs-head">
            <FileText size={22} aria-hidden="true" className="muted" />
            <span className="muted small">Respaldos, certificados y documentos del estudiante.</span>
          </div>
          <Suspense fallback={<p className="muted">Cargando…</p>}>
            <Documentos studentId={id} courseId={str(s?.course_id)} evidences={libro.data.evidences ?? []} />
          </Suspense>
        </section>
      ) : null}
      {tab === 'asistencia' ? <Asistencia courseId={str(s?.course_id)} students={s ? [s] : []} attendance={libro.data.attendance ?? []} /> : null}
      {tab === 'notas' ? <Notas grades={mine('grades')} /> : null}
      {tab === 'historial' && s ? <Historial s={s} users={users} courses={byId(core.data.courses ?? [])} /> : null}
      {tab === 'ficha' && s ? <FichaMatricula s={s} courses={byId(core.data.courses ?? [])} /> : null}
      {Extra && s ? (
        <Suspense fallback={<p className="muted">Cargando…</p>}>
          <Extra student={s} />
        </Suspense>
      ) : null}
    </Page>
  );
}

function FichaMatricula({ s, courses }: { s: Rec; courses: Map<string, Rec> }) {
  const titular = obj(obj(s.contacto).titular);
  const row = (label: string, value: ReactNode) => (
    <div>
      <dt>{label}</dt>
      <dd>{value || '—'}</dd>
    </div>
  );
  return (
    <dl className="details card">
      {row('Nombre', studentName(s))}
      {row('Fecha de nacimiento', formatDate(s.fecha_nacimiento))}
      {s.rut ? row('RUN', str(s.rut)) : null}
      {row('Apoderado(a)', str(titular.nombre))}
      {s.direccion ? row('Dirección', `${str(s.direccion)} ${str(s.comuna)}`.trim()) : null}
      {row('Historial de cursos', historialDe(s, courses).map((h) => `${h.anio} ${h.curso} (${h.situacion})`).join(' · '))}
    </dl>
  );
}

function Acuerdos() {
  const { user } = useApp();
  const libro = useTables(['agreements']);
  const studentsT = useTables(['students']);
  const core = useTables(['courses']);
  const [onlyMine, setOnlyMine] = useState(true);
  const [status, setStatus] = useState('abiertos');
  const students = byId(studentsT.data.students ?? []);
  const courses = byId(core.data.courses ?? []);
  const list = (libro.data.agreements ?? [])
    .filter((a) => !onlyMine || a.responsible_id === user.id)
    .filter((a) => (status === 'abiertos' ? a.status === 'pendiente' || a.status === 'en_proceso' : status === 'todos' ? true : a.status === status));
  return (
    <Page title="Acuerdos" subtitle="Compromisos con fecha de estudiantes y cursos">
      <Status loading={libro.loading} error={libro.error} onRetry={() => void libro.refresh()} />
      <div className="row wrap filters">
        <label className="check">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> Solo aquellos de los que soy responsable
        </label>
        <select aria-label="Estado" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="abiertos">Abiertos</option>
          <option value="cumplido">Cumplidos</option>
          <option value="no_cumplido">No cumplidos</option>
          <option value="todos">Todos</option>
        </select>
      </div>
      <AgreementsList agreements={list} label={(a) => (a.scope_type === 'student' ? `${nombreLista(students.get(str(a.scope_id)))} · ${str(courses.get(str(a.course_id))?.name)}` : str(courses.get(str(a.scope_id))?.name))} />
    </Page>
  );
}
