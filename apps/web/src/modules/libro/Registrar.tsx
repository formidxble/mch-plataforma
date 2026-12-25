/** Registrar: registro rápido por lista de curso, asistencia del día y enfermería (con seguro escolar). */
import { useMemo, useState } from 'react';
import { formatDate, isoWeekday, longDate, todayIso } from '../../lib/dates';
import { areaLabel, areasFor, kindLabel, kindsFor } from '../../lib/eventForm';
import { attendanceDayOps, dayStatus, findAttendance, nursingStats, QUICK_KINDS, quickEventOps, registrarTabs, type AttStatus, type QuickKind, type RegistrarTab } from '../../lib/libroDiario';
import { can } from '../../lib/nav';
import { estaActivo } from '../../lib/pasoCurso';
import { newId, type Rec } from '../../lib/sync';
import { byId, str, studentName, useApp, useTables } from '../../ui/context';
import { match, navigate } from '../../ui/router';
import { EventForm } from './EventForm';
import { Badge, Card, Empty, Page, Select, Status, Table, Tabs, TextArea, TextInput } from './ui';

const PATHS: Record<RegistrarTab, string> = { rapido: '/registro', asistencia: '/registro/asistencia', enfermeria: '/registro/enfermeria' };

export function Registrar({ path }: { path: string }) {
  const { user } = useApp();
  const isl = match('/registro/enfermeria/seguro/:id', path);
  if (isl) return <DeclaracionSeguro id={isl.id!} />;
  const tabs = registrarTabs(user);
  const wanted = (Object.entries(PATHS).find(([, p]) => p === path)?.[0] as RegistrarTab | undefined) ?? tabs[0]?.id;
  const tab = tabs.some((t) => t.id === wanted) ? wanted : tabs[0]?.id;
  if (!tab) return <Page title="Registrar">{<Empty>Su perfil no registra en el Libro de Clases.</Empty>}</Page>;
  const nav = tabs.length > 1 ? <Tabs tabs={tabs} value={tab} onChange={(id) => navigate(PATHS[id as RegistrarTab])} /> : null;
  if (tab === 'asistencia') return <AsistenciaDia nav={nav} />;
  if (tab === 'enfermeria') return <Enfermeria nav={nav} />;
  return <RegistroRapido nav={nav} />;
}

/** Curso elegido, compartido entre las pestañas de Registrar mientras la página siga abierta. */
let lastCourse = '';
function useCourseChoice(): [string, (v: string) => void] {
  const [course, set] = useState(lastCourse);
  return [course, (v: string) => set((lastCourse = v))];
}

/** Cursos del alcance del usuario, en el orden del colegio. */
function useMyCourses(): Rec[] {
  const { user } = useApp();
  const core = useTables(['courses']);
  return (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (user.courses.includes('*') || user.courses.includes(c.id))).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name)));
}

function useCourseStudents(courseId: string): { list: Rec[]; loading: boolean } {
  const t = useTables(['students']);
  const list = (t.data.students ?? []).filter((x) => x.course_id === courseId && estaActivo(x)).sort((a, b) => studentName(a).localeCompare(studentName(b)));
  return { list, loading: t.loading };
}

function CourseDate({ courses, course, setCourse, date, setDate }: { courses: Rec[]; course: string; setCourse: (v: string) => void; date: string; setDate: (v: string) => void }) {
  return (
    <div className="row wrap filters">
      <Select label="Curso" value={course} placeholder="Elegir curso…" onChange={setCourse} options={courses.map((c) => ({ value: c.id, label: str(c.name) }))} />
      <TextInput label="Fecha" type="date" value={date} onChange={(v) => v && setDate(v)} />
    </div>
  );
}

function RegistroRapido({ nav }: { nav: React.ReactNode }) {
  const { user, sync, run } = useApp();
  const courses = useMyCourses();
  const [course, setCourse] = useCourseChoice();
  const [date, setDate] = useState(todayIso());
  const [sel, setSel] = useState<string[]>([]);
  const [quick, setQuick] = useState<QuickKind>('positiva');
  const [summary, setSummary] = useState('');
  const courseId = courses.some((c) => c.id === course) ? course : courses.length === 1 ? courses[0]!.id : '';
  const { list } = useCourseStudents(courseId);
  const def = QUICK_KINDS.find((k) => k.id === quick)!;
  const areas = areasFor(user, 'student').filter((a) => kindsFor('student', a).some((k) => k.id === def.kind));
  const [areaSel, setArea] = useState('');
  const area = areas.includes(areaSel) ? areaSel : (areas[0] ?? '');
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const save = async () => {
    const ops = quickEventOps({ studentIds: sel, courseId, date, area, quick, summary }, () => newId('sev_'));
    const ok = await run(() => sync.mutate(ops), sel.length === 1 ? 'Registro guardado.' : `${sel.length} registros guardados.`);
    if (ok) {
      setSel([]);
      setSummary('');
    }
  };
  return (
    <Page title="Registro rápido" subtitle="Anotaciones y observaciones para uno o varios estudiantes del curso">
      {nav}
      <CourseDate courses={courses} course={courseId} setCourse={(v) => (setCourse(v), setSel([]))} date={date} setDate={setDate} />
      {!courseId ? <Empty>Elija un curso para ver su lista.</Empty> : null}
      {courseId ? (
        <div className="grid two quick-grid">
          <Card
            title={`Estudiantes (${sel.length} de ${list.length})`}
            actions={
              <button className="ghost small" onClick={() => setSel(sel.length === list.length ? [] : list.map((x) => x.id))}>
                {sel.length === list.length && list.length ? 'Quitar todos' : 'Seleccionar todos'}
              </button>
            }
          >
            {list.length === 0 ? <Empty>Sin estudiantes en este curso.</Empty> : null}
            <ul className="pick-list" aria-label="Estudiantes del curso">
              {list.map((x) => (
                <li key={x.id}>
                  <label>
                    <input type="checkbox" checked={sel.includes(x.id)} onChange={() => toggle(x.id)} />
                    <span>{studentName(x)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Registro">
            <div className="form">
              <div className="seg-buttons" role="radiogroup" aria-label="Tipo de registro">
                {QUICK_KINDS.map((k) => (
                  <button key={k.id} role="radio" aria-checked={quick === k.id} className={`seg-btn ${quick === k.id ? `on ${k.id}` : ''}`} onClick={() => setQuick(k.id)}>
                    {k.label}
                  </button>
                ))}
              </div>
              {areas.length > 1 ? <Select label="Área" value={area} onChange={setArea} options={areas.map((a) => ({ value: a, label: areaLabel(a) }))} /> : null}
              {areas.length === 0 ? <p className="muted">Su perfil no registra {kindLabel('student', def.kind).toLowerCase()}.</p> : null}
              <TextArea label="Resumen" value={summary} onChange={setSummary} rows={4} />
              <div className="row end">
                <button onClick={save} disabled={sel.length === 0 || !summary.trim() || !area}>
                  {sel.length > 1 ? `Registrar para ${sel.length} estudiantes` : 'Registrar'}
                </button>
              </div>
            </div>
          </Card>
        </div>
      ) : null}
    </Page>
  );
}

const ST_OPTS: { st: AttStatus; label: string; title: string }[] = [
  { st: 'P', label: 'P', title: 'Presente' },
  { st: 'A', label: 'A', title: 'Ausente' },
  { st: 'T', label: 'T', title: 'Atraso' },
  { st: 'J', label: 'J', title: 'Ausencia justificada' },
];

function AsistenciaDia({ nav }: { nav: React.ReactNode }) {
  const { user, sync, run } = useApp();
  const courses = useMyCourses();
  const [course, setCourse] = useCourseChoice();
  const [date, setDate] = useState(todayIso());
  const [marks, setMarks] = useState<Record<string, AttStatus>>({});
  const att = useTables(['attendance']);
  const courseId = courses.some((c) => c.id === course) ? course : courses.length === 1 ? courses[0]!.id : '';
  const { list } = useCourseStudents(courseId);
  const records = att.data.attendance ?? [];
  const editable = can(user, 'libro.attendance_edit');
  const current = (id: string): AttStatus | '' => marks[id] ?? dayStatus(findAttendance(records, id, date.slice(0, 7)), date);
  const counts = useMemo(() => {
    const c = { P: 0, A: 0, T: 0, J: 0, sin: 0 };
    for (const x of list) {
      const v = marks[x.id] ?? dayStatus(findAttendance(records, x.id, date.slice(0, 7)), date);
      if (v) c[v]++;
      else c.sin++;
    }
    return c;
  }, [list, marks, records, date]);
  const weekend = isoWeekday(date) >= 6;
  const allPresent = () => setMarks((m) => Object.fromEntries(list.map((x) => [x.id, m[x.id] ?? (dayStatus(findAttendance(records, x.id, date.slice(0, 7)), date) || 'P')])) as Record<string, AttStatus>);
  const save = async () => {
    const ops = attendanceDayOps(records, courseId, date, marks);
    if (ops.length === 0) return setMarks({});
    const ok = await run(() => sync.mutate(ops), 'Asistencia guardada.');
    if (ok) setMarks({});
  };
  return (
    <Page title="Asistencia del día" subtitle={longDate(date)}>
      {nav}
      <CourseDate courses={courses} course={courseId} setCourse={(v) => (setCourse(v), setMarks({}))} date={date} setDate={(v) => (setDate(v), setMarks({}))} />
      <Status loading={att.loading} error={att.error} onRetry={() => void att.refresh()} />
      {weekend ? <div className="alert warn">La fecha elegida es fin de semana.</div> : null}
      {!editable ? <div className="alert info">Su perfil puede ver la asistencia, pero no marcarla.</div> : null}
      {!courseId ? <Empty>Elija un curso para tomar asistencia.</Empty> : null}
      {courseId ? (
        <Card
          title={`Presentes ${counts.P + counts.T} · Ausentes ${counts.A + counts.J} · Atrasos ${counts.T}${counts.sin ? ` · Sin marcar ${counts.sin}` : ''}`}
          actions={
            editable ? (
              <button className="ghost small" onClick={allPresent}>
                Marcar el resto presente
              </button>
            ) : null
          }
        >
          <ul className="att-list">
            {list.map((x) => {
              const v = current(x.id);
              return (
                <li key={x.id}>
                  <span className="att-name">{studentName(x)}</span>
                  <span className="att-opts" role="radiogroup" aria-label={`Asistencia de ${studentName(x)}`}>
                    {ST_OPTS.map((o) => (
                      <button key={o.st} role="radio" aria-checked={v === o.st} aria-label={o.title} title={o.title} disabled={!editable} className={`att-btn st-${o.st} ${v === o.st ? 'on' : ''}`} onClick={() => setMarks((m) => ({ ...m, [x.id]: o.st }))}>
                        {o.label}
                      </button>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
          {editable ? (
            <div className="row end">
              <span className="muted small">P = presente · A = ausente · T = atraso · J = justificada</span>
              <button onClick={save} disabled={Object.keys(marks).length === 0}>
                Guardar asistencia
              </button>
            </div>
          ) : null}
        </Card>
      ) : null}
    </Page>
  );
}

export function Enfermeria({ nav }: { nav?: React.ReactNode }) {
  const { user } = useApp();
  const libro = useTables(['student_events']);
  const studentsT = useTables(['students']);
  const core = useTables(['courses', 'users']);
  const [q, setQ] = useState('');
  const [student, setStudent] = useState<Rec | null>(null);
  const today = todayIso();
  const students = byId(studentsT.data.students ?? []);
  const courses = byId(core.data.courses ?? []);
  const canRegister = areasFor(user, 'student').includes('enfermeria');
  const events = (libro.data.student_events ?? []).filter((e) => e.area === 'enfermeria' && e.kind === 'atencion' && !e.restricted).sort((a, b) => `${str(b.date)}${str(b.updated_at)}`.localeCompare(`${str(a.date)}${str(a.updated_at)}`));
  const stats = nursingStats(events, today);
  const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = norm(q).split(/\s+/).filter(Boolean);
  const results = words.length ? (studentsT.data.students ?? []).filter((x) => words.every((w) => norm(studentName(x)).includes(w))).slice(0, 8) : [];
  const det = (e: Rec) => (e.details ?? {}) as Record<string, unknown>;
  return (
    <Page title="Enfermería" subtitle="Atenciones del día, seguro escolar y estadísticas del mes">
      {nav}
      <Status loading={libro.loading} error={libro.error} onRetry={() => void libro.refresh()} />
      <div className="stats">
        <div className="stat pink">
          <strong>{stats.hoy}</strong>
          <span>Atenciones hoy</span>
        </div>
        <div className="stat blue">
          <strong>{stats.mes}</strong>
          <span>Atenciones del mes</span>
        </div>
        <div className="stat red">
          <strong>{stats.seguro}</strong>
          <span>Con seguro escolar (mes)</span>
        </div>
        <div className="stat green">
          <strong>{stats.estudiantes}</strong>
          <span>Estudiantes atendidos (mes)</span>
        </div>
      </div>
      {canRegister ? (
        <Card title="Registrar atención">
          {student ? (
            <>
              <p>
                <strong>{studentName(student)}</strong> <span className="muted">{str(courses.get(str(student.course_id))?.name)}</span>{' '}
                <button className="link" onClick={() => setStudent(null)}>
                  Cambiar estudiante
                </button>
              </p>
              <EventForm scope="student" courseId={str(student.course_id)} studentId={student.id} students={[student]} staff={core.data.users ?? []} onSaved={() => (setStudent(null), setQ(''))} />
            </>
          ) : (
            <div className="student-search">
              <input type="search" placeholder="Buscar estudiante por nombre…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar estudiante para la atención" />
              {results.length ? (
                <ul className="search-results">
                  {results.map((x) => (
                    <li key={x.id}>
                      <button className="link" onClick={() => setStudent(x)}>
                        {studentName(x)} <span className="muted small">{str(courses.get(str(x.course_id))?.name)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </Card>
      ) : null}
      <Card title="Atenciones recientes">
        <Table
          head={['Fecha', 'Estudiante', 'Motivo', 'Intervención', '']}
          empty="Sin atenciones registradas."
          rows={events.slice(0, 40).map((e) => [
            <span>
              {formatDate(e.date)} {e.date === today ? <Badge tone="info">hoy</Badge> : null}
            </span>,
            <span>
              {studentName(students.get(str(e.student_id))) || 'Estudiante'}
              <span className="muted small block">{str(courses.get(str(e.course_id))?.name)}</span>
            </span>,
            str(det(e).motivo),
            str(det(e).intervencion),
            (e.flags as Record<string, unknown> | undefined)?.seguro_escolar ? (
              <a className="button-like ghost small" href={`#/registro/enfermeria/seguro/${encodeURIComponent(e.id)}`}>
                Seguro escolar
              </a>
            ) : (
              ''
            ),
          ])}
        />
      </Card>
    </Page>
  );
}

/** Hoja imprimible con los datos para la Declaración Individual de Accidente Escolar (Seguro Escolar, Ley 16.744). */
function DeclaracionSeguro({ id }: { id: string }) {
  const libro = useTables(['student_events']);
  const studentsT = useTables(['students']);
  const core = useTables(['courses']);
  const e = (libro.data.student_events ?? []).find((x) => x.id === id);
  const st = (studentsT.data.students ?? []).find((x) => x.id === e?.student_id);
  const course = (core.data.courses ?? []).find((c) => c.id === e?.course_id);
  const d = (e?.details ?? {}) as Record<string, unknown>;
  if (!e) return <Page title="Seguro escolar">{libro.loading ? <p className="muted">Cargando…</p> : <Empty>No se encontró la atención.</Empty>}</Page>;
  const row = (label: string, value: unknown) => (
    <div>
      <dt>{label}</dt>
      <dd>{str(value) || '—'}</dd>
    </div>
  );
  return (
    <Page
      title="Seguro escolar"
      subtitle="Datos para completar la Declaración Individual de Accidente Escolar (Ley 16.744, D.S. 313)"
      actions={
        <div className="row">
          <a className="button-like ghost" href="#/registro/enfermeria">
            Volver
          </a>
          <button onClick={() => window.print()}>Imprimir</button>
        </div>
      }
    >
      <div className="card print-sheet">
        <h2>Establecimiento</h2>
        <dl className="details">{row('Nombre', 'Colegio Marina de Chile')}</dl>
        <h2>Estudiante accidentado</h2>
        <dl className="details">
          {row('Nombre', studentName(st))}
          {row('RUN', st?.rut)}
          {row('Fecha de nacimiento', formatDate(st?.fecha_nacimiento))}
          {row('Curso', course?.name)}
          {row('Dirección', [str(st?.direccion), str(st?.comuna)].filter(Boolean).join(', '))}
        </dl>
        <h2>Accidente</h2>
        <dl className="details">
          {row('Fecha', formatDate(e.date))}
          {row('Hora', d.hora_accidente)}
          {row('Tipo', d.tipo_accidente === 'trayecto' ? 'De trayecto' : d.tipo_accidente === 'escolar' ? 'En el establecimiento' : d.tipo_accidente)}
          {row('Lugar', d.lugar_accidente)}
          {row('Circunstancias', d.circunstancias)}
          {row('Motivo de la atención', d.motivo)}
          {row('Atención realizada', d.intervencion)}
        </dl>
        <div className="signatures">
          <span>Firma y timbre del establecimiento</span>
          <span>Firma del apoderado(a)</span>
        </div>
        <p className="muted small">El formulario oficial se completa y entrega en el centro de salud público junto con el estudiante.</p>
      </div>
    </Page>
  );
}
