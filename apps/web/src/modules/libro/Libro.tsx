/** Módulo Libro (carga diferida): cursos, ficha de curso, ficha de estudiante y acuerdos. */
import { useState } from 'react';
import { formatDate } from '../../lib/dates';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { byId, personName, str, studentName, useApp, useTables } from '../../ui/context';
import { Badge, Card, Empty, Page, Plan, Status, Tabs } from './ui';
import { EventForm } from './EventForm';
import { AgreementsList, Asistencia, Evidencias, Notas, Timeline } from './parts';
import { match } from '../../ui/router';
import { AgendarEntrevista, Inicio } from './Inicio';
import { Registrar } from './Registrar';

const LIBRO_TABLES = ['student_events', 'course_events', 'agreements', 'attendance', 'grades', 'plans', 'evidences'];

function visibleTables(u: { role: string; perms: string[] }): string[] {
  if (u.role !== 'admin' && u.perms.includes('libro.quick_only') && !u.perms.includes('libro.view_fichas')) return ['student_events', 'attendance', 'evidences'];
  if (!can(u, 'libro.view_fichas')) return ['course_events'];
  return LIBRO_TABLES;
}

export default function Libro({ path }: { path: string }) {
  const course = match('/cursos/:id', path);
  const student = match('/estudiantes/:id', path);
  if (path === '/libro') return <Inicio />;
  if (path === '/registro' || path.startsWith('/registro/')) return <Registrar path={path} />;
  if (course) return <Curso id={course.id!} />;
  if (student) return <Estudiante id={student.id!} />;
  if (path === '/acuerdos') return <Acuerdos />;
  return <Cursos />;
}

function inScope(courses: string[], id: string) {
  return courses.includes('*') || courses.includes(id);
}

/** Color de las tarjetas por ciclo, como en Trayectoria Escolar. */
function cicloTone(ciclo: string): string {
  const c = ciclo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (c.includes('pre') || c.includes('parvul')) return 'rosa';
  if (c.includes('primer')) return 'amarillo';
  if (c.includes('segundo')) return 'verde';
  if (c.includes('media')) return 'azul';
  return '';
}

function Cursos() {
  const { user } = useApp();
  const core = useTables(['courses']);
  const [q, setQ] = useState('');
  const list = (core.data.courses ?? [])
    .filter((c) => inScope(user.courses, c.id) && c.status !== 'inactivo')
    .sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name)));
  const ciclos = [...new Set(list.map((c) => str(c.ciclo) || 'Cursos'))];
  return (
    <Page title="Cursos" subtitle={user.courses.includes('*') ? 'Todo el establecimiento' : 'Sus cursos asignados'}>
      <Status loading={core.loading} error={core.error} onRetry={() => void core.refresh()} />
      <StudentSearch q={q} setQ={setQ} />
      {list.length === 0 && !core.loading ? <Empty>No tiene cursos asignados. Pida a administración que los configure.</Empty> : null}
      {ciclos.map((ci) => (
        <div key={ci}>
          <h2 className="section-title">{ci}</h2>
          <div className="grid four">
            {list
              .filter((c) => (str(c.ciclo) || 'Cursos') === ci)
              .map((c) => (
                <a key={c.id} className={`course-card ${cicloTone(ci)}`} href={`#/cursos/${encodeURIComponent(c.id)}`}>
                  <strong>{str(c.name) || c.id}</strong>
                  <span className="muted small">{str(c.jornada)}</span>
                </a>
              ))}
          </div>
        </div>
      ))}
    </Page>
  );
}

function StudentSearch({ q, setQ }: { q: string; setQ: (v: string) => void }) {
  const { user } = useApp();
  const enabled = can(user, 'libro.view_fichas') || user.perms.includes('libro.quick_only');
  const core = useTables(['students'], { enabled });
  const courses = byId(useTables(['courses']).data.courses ?? []);
  if (!enabled) return null;
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = norm(q).split(/\s+/).filter(Boolean);
  const results = words.length ? (core.data.students ?? []).filter((s) => words.every((w) => norm(studentName(s)).includes(w))).slice(0, 12) : [];
  return (
    <div className="student-search">
      <input type="search" placeholder="Buscar estudiante por nombre…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar estudiante" />
      {results.length ? (
        <ul className="search-results">
          {results.map((s) => (
            <li key={s.id}>
              <a href={`#/estudiantes/${encodeURIComponent(s.id)}`}>
                {studentName(s)} <span className="muted small">{str(courses.get(str(s.course_id))?.name)}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Curso({ id }: { id: string }) {
  const { user } = useApp();
  const tables = visibleTables(user);
  const core = useTables(['courses', 'users']);
  const studentsT = useTables(['students'], { enabled: can(user, 'libro.view_fichas') || user.perms.includes('libro.quick_only') });
  const libro = useTables(tables);
  const [tab, setTab] = useState('estudiantes');
  const [adding, setAdding] = useState(false);
  const course = byId(core.data.courses ?? []).get(id);
  const users = byId(core.data.users ?? []);
  const students = (studentsT.data.students ?? []).filter((s) => s.course_id === id).sort((a, b) => studentName(a).localeCompare(studentName(b)));
  const ofCourse = (t: string) => (libro.data[t] ?? []).filter((r) => r.course_id === id || (r.scope_type === 'course' && r.scope_id === id));
  const tabs = [
    { id: 'estudiantes', label: `Estudiantes (${students.length})` },
    ...(tables.includes('course_events') ? [{ id: 'paneo', label: 'Paneo y reuniones' }] : []),
    ...(tables.includes('agreements') ? [{ id: 'acuerdos', label: 'Acuerdos' }] : []),
    ...(tables.includes('attendance') && can(user, 'libro.view_fichas') ? [{ id: 'asistencia', label: 'Asistencia' }] : []),
    ...(tables.includes('evidences') && can(user, 'libro.view_fichas') ? [{ id: 'documentos', label: 'Documentos y DIA' }] : []),
  ];

  return (
    <Page title={str(course?.name) || 'Curso'} subtitle={course ? `${str(course.ciclo)} · Profesor(a) jefe: ${personName(users.get(str(course.profesor_jefe_id))) || '—'}` : undefined} actions={<a href="#/cursos" className="button-like ghost">Volver</a>}>
      <Status loading={libro.loading} error={libro.error ?? studentsT.error} onRetry={() => void libro.refresh()} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'estudiantes' ? (
        students.length ? (
          <ul className="student-list">
            {students.map((s) => {
              const flags = s.flags && typeof s.flags === 'object' ? (s.flags as Record<string, unknown>) : {};
              return (
                <li key={s.id}>
                  <a href={`#/estudiantes/${encodeURIComponent(s.id)}`}>
                    {studentName(s)} {flags.pie ? <Badge tone="info">PIE</Badge> : null}
                    {flags.riesgo_repitencia ? <Badge tone="warn">Riesgo</Badge> : null}
                  </a>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>Sin estudiantes visibles en este curso.</Empty>
        )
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
      {tab === 'acuerdos' ? <AgreementsList agreements={ofCourse('agreements')} label={(a) => (a.scope_type === 'student' ? 'De un estudiante' : 'Del curso')} /> : null}
      {tab === 'asistencia' ? <Asistencia courseId={id} students={students} attendance={libro.data.attendance ?? []} /> : null}
      {tab === 'documentos' ? <Evidencias scope="course" scopeId={id} courseId={id} evidences={(libro.data.evidences ?? []).filter((e) => e.scope_type === 'course' && e.scope_id === id)} /> : null}
    </Page>
  );
}

function Estudiante({ id }: { id: string }) {
  const { user, info, call, run } = useApp();
  const tables = visibleTables(user);
  const core = useTables(['courses', 'users']);
  const studentsT = useTables(['students']);
  const libro = useTables(tables);
  const [tab, setTab] = useState('registro');
  const [adding, setAdding] = useState(false);
  const [agendar, setAgendar] = useState(false);
  const [archive, setArchive] = useState<{ year: number; data: Record<string, Rec[]> } | null>(null);
  const s = byId(studentsT.data.students ?? []).get(id);
  const users = byId(core.data.users ?? []);
  const course = byId(core.data.courses ?? []).get(str(s?.course_id));
  const mine = (t: string) => (libro.data[t] ?? []).filter((r) => r.student_id === id || (r.scope_type === 'student' && r.scope_id === id));
  const quick = tables.length === 3;
  const tabs = [
    { id: 'registro', label: 'Línea de tiempo' },
    ...(!quick ? [{ id: 'acuerdos', label: 'Acuerdos' }, { id: 'asistencia', label: 'Asistencia' }, { id: 'notas', label: 'Notas' }, { id: 'planes', label: 'Planes' }] : []),
    { id: 'documentos', label: 'Documentos' },
    ...(!quick && (info.archivedYears ?? []).length ? [{ id: 'historial', label: 'Años anteriores' }] : []),
    ...(!quick ? [{ id: 'ficha', label: 'Ficha' }] : []),
  ];
  const loadYear = async (year: number) => {
    const res = await run(() => call<{ year: number; tables: Record<string, Rec[]> }>('API_LIBRO', 'archive.read', { year, tables: ['student_events', 'agreements', 'grades', 'plans'], scope: { studentId: id } }));
    if (res) setArchive({ year: res.year, data: res.tables });
  };

  if (!s && !studentsT.loading) return <Page title="Estudiante">{<Empty>No se encontró el estudiante o no está en sus cursos.</Empty>}</Page>;
  const flags = s?.flags && typeof s.flags === 'object' ? (s.flags as Record<string, unknown>) : {};
  const contacto = s?.contacto && typeof s.contacto === 'object' ? (s.contacto as Record<string, unknown>) : {};

  return (
    <Page
      title={studentName(s)}
      subtitle={
        <>
          {str(course?.name)} {flags.pie ? <Badge tone="info">PIE</Badge> : null} {flags.riesgo_repitencia ? <Badge tone="warn">Riesgo de repitencia</Badge> : null}
        </>
      }
      actions={
        <div className="row">
          {!quick && can(user, 'libro.create_events') ? (
            <button className="ghost" onClick={() => setAgendar(true)}>
              Agendar entrevista
            </button>
          ) : null}
          <a href={`#/cursos/${encodeURIComponent(str(s?.course_id))}`} className="button-like ghost">
            Ver curso
          </a>
        </div>
      }
    >
      <Status loading={libro.loading} error={libro.error} onRetry={() => void libro.refresh()} />
      {agendar ? <AgendarEntrevista studentId={id} onClose={() => setAgendar(false)} /> : null}
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'registro' ? (
        <>
          {can(user, 'libro.create_events') || user.perms.includes('libro.quick_only') ? (
            adding ? (
              <Card title="Nuevo registro" actions={<button className="ghost" onClick={() => setAdding(false)}>Cerrar</button>}>
                <EventForm scope="student" courseId={str(s?.course_id)} studentId={id} students={s ? [s] : []} staff={core.data.users ?? []} onSaved={() => setAdding(false)} />
              </Card>
            ) : (
              <button onClick={() => setAdding(true)}>Nuevo registro</button>
            )
          ) : null}
          <Timeline scope="student" events={mine('student_events')} users={users} />
        </>
      ) : null}
      {tab === 'acuerdos' ? <AgreementsList agreements={mine('agreements')} /> : null}
      {tab === 'asistencia' ? <Asistencia courseId={str(s?.course_id)} students={s ? [s] : []} attendance={libro.data.attendance ?? []} /> : null}
      {tab === 'notas' ? <Notas grades={mine('grades')} /> : null}
      {tab === 'planes' ? <Plan studentId={id} courseId={str(s?.course_id)} plans={mine('plans')} /> : null}
      {tab === 'documentos' ? <Evidencias scope="student" scopeId={id} courseId={str(s?.course_id)} studentId={id} evidences={mine('evidences')} /> : null}
      {tab === 'historial' ? (
        <div>
          <div className="row wrap">
            {(info.archivedYears ?? []).map((y) => (
              <button key={y} className={archive?.year === y ? '' : 'ghost'} onClick={() => void loadYear(y)}>
                {y}
              </button>
            ))}
          </div>
          {archive ? (
            <>
              <h3>Registros {archive.year}</h3>
              <Timeline scope="student" events={archive.data.student_events ?? []} users={users} />
              <h3>Notas {archive.year}</h3>
              <Notas grades={archive.data.grades ?? []} />
            </>
          ) : (
            <p className="muted">Elija un año cerrado para consultarlo (queda registrado en la bitácora).</p>
          )}
        </div>
      ) : null}
      {tab === 'ficha' && s ? (
        <dl className="details card">
          <div>
            <dt>Fecha de nacimiento</dt>
            <dd>{formatDate(s.fecha_nacimiento)}</dd>
          </div>
          {s.rut ? (
            <div>
              <dt>RUN</dt>
              <dd>{str(s.rut)}</dd>
            </div>
          ) : null}
          <div>
            <dt>Apoderado(a)</dt>
            <dd>{str((contacto.titular as Record<string, unknown> | undefined)?.nombre) || '—'}</dd>
          </div>
          {s.direccion ? (
            <div>
              <dt>Dirección</dt>
              <dd>
                {str(s.direccion)} {str(s.comuna)}
              </dd>
            </div>
          ) : null}
          <div>
            <dt>Historial de cursos</dt>
            <dd>{(Array.isArray(s.historial_cursos) ? (s.historial_cursos as Record<string, unknown>[]) : []).map((h) => `${str(h.anio)} ${str(h.curso)} (${str(h.situacion)})`).join(' · ') || '—'}</dd>
          </div>
        </dl>
      ) : null}
    </Page>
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
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> Solo los que registré
        </label>
        <select aria-label="Estado" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="abiertos">Abiertos</option>
          <option value="cumplido">Cumplidos</option>
          <option value="no_cumplido">No cumplidos</option>
          <option value="todos">Todos</option>
        </select>
      </div>
      <AgreementsList agreements={list} label={(a) => (a.scope_type === 'student' ? `${studentName(students.get(str(a.scope_id)))} · ${str(courses.get(str(a.course_id))?.name)}` : str(courses.get(str(a.scope_id))?.name))} />
    </Page>
  );
}
