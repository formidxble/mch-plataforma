/**
 * Inicio del Libro de Clases, como en la plataforma anterior: «Hola, <nombre>», Pendientes, Registros (30 días),
 * Registro rápido, la bandeja de acuerdos pendientes y los últimos registros propios.
 * «Alertas y agenda» conserva el panel con indicadores, alertas preventivas y la agenda de entrevistas.
 */
import { CalendarClock, CircleCheck, Circle, ClipboardPlus } from 'lucide-react';
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { formatDate, longDate, todayIso } from '../../lib/dates';
import { absenceAlerts, dueSoon, interviewAgenda, interviewAgreement, isOpen, negativeStreaks, nursingStats, overdueAgreements } from '../../lib/libroDiario';
import { can } from '../../lib/nav';
import { estaActivo } from '../../lib/pasoCurso';
import { newId, type Rec } from '../../lib/sync';
import { displayName } from '../../lib/session';
import { byId, str, studentName, useApp, useTables } from '../../ui/context';
import { adjuntosPorRegistro, anulado, etiquetaEvento, fechaCorta, nombreLista, opAcuerdo, PERFIL, pendientesDe, RAPIDOS, registros30, seguimientoEv, TIPO, tiposDisponibles } from '../../lib/libroRegistro';
import { navigate } from '../../ui/router';
import { agruparAcuerdos, RegistroCard } from './RegistroCard';
import { useLibro } from './RegistroModal';
import { Badge, Card, Empty, Modal, Page, Select, Status, Table, Tabs, TextInput } from './ui';
import { Enfermeria } from './Registrar';

/** Secciones de la ficha de traspaso que la persona tiene pendientes. */
const AvisoTraspaso = lazy(() => import('./areas/traspaso/AvisoTraspaso'));

export function Inicio() {
  const { user } = useApp();
  if (user.role !== 'admin' && user.perms.includes('libro.quick_only') && !can(user, 'libro.view_fichas')) return <Enfermeria />;
  return <Hola />;
}

function Hola() {
  const { user, sync, run } = useApp();
  const { nuevo, puede } = useLibro();
  const libro = useTables(['student_events', 'agreements', 'attendance', 'evidences']);
  const studentsT = useTables(['students']);
  const core = useTables(['courses', 'users']);
  const today = todayIso();
  const events = libro.data.student_events ?? [];
  const agreements = libro.data.agreements ?? [];
  const students = useMemo(() => byId(studentsT.data.students ?? []), [studentsT.data.students]);
  const evidences = libro.data.evidences;
  const ctx = useMemo(
    () => ({ students, courses: byId(core.data.courses ?? []), users: byId(core.data.users ?? []), acuerdos: agruparAcuerdos(agreements), adjuntos: adjuntosPorRegistro(evidences ?? []) }),
    [students, core.data.courses, core.data.users, agreements, evidences],
  );
  const pendientes = pendientesDe(agreements, user.id);
  const vencidos = pendientes.filter((a) => str(a.due_date) !== '' && str(a.due_date) < today).length;
  const r30 = registros30(events, libro.data.attendance ?? [], today);
  const disponibles = tiposDisponibles(user).map((t) => t.id);
  const rapidos = RAPIDOS.filter((id) => disponibles.includes(id));
  const mios = events
    .filter((e) => e.author_id === user.id && e.status !== 'anulado')
    .sort((a, b) => str(b.date).localeCompare(str(a.date)) || b.rev - a.rev)
    .slice(0, 6);
  const firstName = user.nombres.trim().split(/\s+/)[0] || displayName(user);
  const n = user.courses.filter((c) => c !== '*').length;
  const alcance = user.courses.includes('*') ? 'todos los cursos' : n === 1 ? '1 curso' : `${n} cursos`;

  return (
    <Page
      title={`Hola, ${firstName}`}
      subtitle={`${PERFIL[user.role] ?? user.role} · ${alcance}`}
      actions={
        puede ? (
          <button className="lib-primary" onClick={() => nuevo()}>
            <ClipboardPlus size={17} aria-hidden="true" /> Nuevo registro
          </button>
        ) : null
      }
    >
      <Status loading={libro.loading} error={libro.error ?? studentsT.error} onRetry={() => void libro.refresh()} />
      <Suspense fallback={null}>
        <AvisoTraspaso />
      </Suspense>
      <div className="lib-kpis">
        <div className="lib-card lib-kpi">
          <span>Pendientes</span>
          <strong>{pendientes.length}</strong>
          {vencidos ? <small className="error-text">{vencidos} con plazo vencido</small> : null}
        </div>
        <div className="lib-card lib-kpi">
          <span>Registros (30 días)</span>
          <strong>{r30.total}</strong>
          <small className="muted">
            {r30.atrasos} atraso · {r30.inasistencias} inasistencia · {r30.negativas} anotación negativa
          </small>
        </div>
        {rapidos.length ? (
          <div className="lib-card lib-kpi">
            <span>Registro rápido</span>
            <div className="lib-rapidos">
              {rapidos.map((id) => (
                <button key={id} className="lib-btn sm" onClick={() => nuevo({ tipo: id })}>
                  {TIPO[id].label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <div className="lib-grid2">
        <section className="lib-card">
          <h2 className="lib-ch">
            <CalendarClock size={18} aria-hidden="true" /> Pendientes
          </h2>
          {pendientes.length === 0 ? (
            <p className="lib-vacio">No tiene acuerdos pendientes.</p>
          ) : (
            <ul className="lib-pend">
              {pendientes.slice(0, 30).map((a) => {
                const st = students.get(str(a.scope_id));
                const late = str(a.due_date) !== '' && str(a.due_date) < today;
                return (
                  <li key={a.id}>
                    <button type="button" className="reg-check-btn" aria-label="Marcar como cumplido" title="Marcar como cumplido" onClick={() => void run(() => sync.mutate([opAcuerdo(a, 'cumplido', user.id, Date.now())]), 'Acuerdo cumplido.')}>
                      <Circle size={18} aria-hidden="true" />
                    </button>
                    <span>
                      {str(a.text)}
                      <small className="muted">
                        {a.scope_type === 'student' && st ? <a href={`#/estudiantes/${encodeURIComponent(st.id)}`}>{nombreLista(st)}</a> : str(ctx.courses.get(str(a.scope_id))?.name)}
                        {a.due_date ? <span className={late ? 'error-text' : ''}> · plazo {fechaCorta(a.due_date)}</span> : null}
                      </small>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section className="lib-card">
          <h2 className="lib-ch">
            <CircleCheck size={18} aria-hidden="true" /> Sus últimos registros
          </h2>
          {mios.length === 0 ? (
            <p className="lib-vacio">Aún no ha registrado nada.</p>
          ) : (
            <div className="reg-lista">
              {mios.map((e) => (
                <RegistroCard key={e.id} e={e} ctx={ctx} conEstudiante />
              ))}
            </div>
          )}
        </section>
      </div>
    </Page>
  );
}

/** Panel con indicadores, alertas preventivas y la agenda de entrevistas (función propia de la plataforma nueva). */
export function Alertas() {
  const { user } = useApp();
  const [tab, setTab] = useState('panel');
  const libro = useTables(['student_events', 'agreements', 'attendance']);
  const studentsT = useTables(['students']);
  const core = useTables(['courses']);
  const today = todayIso();
  const students = byId(studentsT.data.students ?? []);
  const courses = byId(core.data.courses ?? []);
  const events = (libro.data.student_events ?? []).filter((e) => !e.restricted);
  const agreements = libro.data.agreements ?? [];
  const attendance = libro.data.attendance ?? [];
  const month = today.slice(0, 7);
  const overdue = overdueAgreements(agreements, today);
  const soon = dueSoon(agreements, today);
  const negatives = negativeStreaks(events, today);
  const absences = absenceAlerts(attendance, month);
  const nursing = nursingStats(events, today);
  const agenda = interviewAgenda(agreements, today);
  const seguimiento = events.filter((e) => seguimientoEv(e) && !anulado(e)).sort((a, b) => str(b.date).localeCompare(str(a.date)));
  const who = (id: string) => {
    const st = students.get(id);
    return (
      <a href={`#/estudiantes/${encodeURIComponent(id)}`}>
        {studentName(st) || 'Estudiante'} <span className="muted small">{str(courses.get(str(st?.course_id))?.name)}</span>
      </a>
    );
  };
  const mine = events
    .filter((e) => e.author_id === user.id)
    .sort((a, b) => str(b.date).localeCompare(str(a.date)))
    .slice(0, 8);

  return (
    <Page title="Alertas y agenda" subtitle={`${longDate(today)} · Indicadores, alertas preventivas y entrevistas agendadas de sus cursos`}>
      <Status loading={libro.loading} error={libro.error ?? studentsT.error} onRetry={() => void libro.refresh()} />
      <Tabs
        tabs={[
          { id: 'panel', label: 'Panel principal' },
          { id: 'agenda', label: `Agenda de entrevistas (${agenda.upcoming.length})` },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'panel' ? (
        <>
          <div className="stats">
            <div className="stat">
              <strong>{(studentsT.data.students ?? []).filter(estaActivo).length}</strong>
              <span>Estudiantes</span>
            </div>
            <div className="stat green">
              <strong>{events.filter((e) => str(e.date).startsWith(month)).length}</strong>
              <span>Registros del mes</span>
            </div>
            <div className="stat blue">
              <strong>{agreements.filter(isOpen).length}</strong>
              <span>Acuerdos abiertos</span>
            </div>
            <div className="stat red">
              <strong>{overdue.length}</strong>
              <span>Acuerdos vencidos</span>
            </div>
            <div className="stat yellow">
              <strong>{absences.length}</strong>
              <span>Con 4+ inasistencias en el mes</span>
            </div>
            <div className="stat pink">
              <strong>{nursing.mes}</strong>
              <span>Atenciones de enfermería del mes</span>
            </div>
          </div>
          <div className="grid two">
            <Card title="Alertas preventivas">
              {overdue.length + negatives.length + absences.length + seguimiento.length === 0 ? <Empty>Sin alertas por ahora.</Empty> : null}
              {seguimiento.length ? (
                <div className="alert-group">
                  <h3>Marcados para seguimiento</h3>
                  <ul className="plain-list">
                    {seguimiento.slice(0, 8).map((e) => (
                      <li key={e.id}>
                        <Badge tone="info">{formatDate(e.date)}</Badge> {etiquetaEvento(e).label} · {who(str(e.student_id))}
                      </li>
                    ))}
                  </ul>
                  {seguimiento.length > 8 ? <p className="muted small">Y {seguimiento.length - 8} más.</p> : null}
                </div>
              ) : null}
              {overdue.length ? (
                <div className="alert-group">
                  <h3>Acuerdos vencidos</h3>
                  <ul className="plain-list">
                    {overdue.slice(0, 8).map((a) => (
                      <li key={a.id}>
                        <Badge tone="danger">{formatDate(a.due_date)}</Badge> {str(a.text)} · {a.scope_type === 'student' ? who(str(a.scope_id)) : str(courses.get(str(a.scope_id))?.name)}
                      </li>
                    ))}
                  </ul>
                  {overdue.length > 8 ? (
                    <button className="link" onClick={() => navigate('/acuerdos')}>
                      Ver los {overdue.length} acuerdos vencidos
                    </button>
                  ) : null}
                </div>
              ) : null}
              {negatives.length ? (
                <div className="alert-group">
                  <h3>3 o más anotaciones negativas en 30 días</h3>
                  <ul className="plain-list">
                    {negatives.slice(0, 8).map((n) => (
                      <li key={n.studentId}>
                        <Badge tone="warn">{n.count}</Badge> {who(n.studentId)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {absences.length ? (
                <div className="alert-group">
                  <h3>Inasistencias reiteradas este mes</h3>
                  <ul className="plain-list">
                    {absences.slice(0, 8).map((a) => (
                      <li key={a.studentId}>
                        <Badge tone="warn">{a.ausentes}</Badge> {who(a.studentId)} {a.justificados ? <span className="muted small">({a.justificados} justificadas)</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Card>
            <Card title="Próximos días">
              {soon.length === 0 && agenda.upcoming.length === 0 ? <Empty>Sin acuerdos ni entrevistas en los próximos días.</Empty> : null}
              <ul className="plain-list">
                {agenda.upcoming.slice(0, 5).map((a) => (
                  <li key={a.id}>
                    <Badge tone="info">
                      {formatDate(a.due_date)} {str(a.time)}
                    </Badge>{' '}
                    Entrevista · {who(str(a.scope_id))}
                  </li>
                ))}
                {soon.slice(0, 6).map((a) => (
                  <li key={a.id}>
                    <Badge tone="warn">{formatDate(a.due_date)}</Badge> {str(a.text)}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
          <Card title="Mis registros recientes">
            <Table
              head={['Fecha', 'Estudiante', 'Registro']}
              empty="Aún no tiene registros."
              rows={mine.map((e) => [formatDate(e.date), who(str(e.student_id)), <span>{str(e.summary) || str((e.details as Record<string, unknown> | undefined)?.motivo) || str(e.kind)}</span>])}
            />
          </Card>
        </>
      ) : (
        <Agenda agenda={agenda} who={who} />
      )}
    </Page>
  );
}

function Agenda({ agenda, who }: { agenda: { upcoming: Rec[]; unclosed: Rec[] }; who: (id: string) => ReactNode }) {
  const { user, sync, run } = useApp();
  const [open, setOpen] = useState(false);
  const close = (a: Rec, status: 'cumplido' | 'no_cumplido') =>
    run(
      () => sync.mutate([{ table: 'agreements', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...a, status, history: [...(Array.isArray(a.history) ? a.history : []), { at: Date.now(), by: user.id, from: a.status, to: status }] } }]),
      status === 'cumplido' ? 'Entrevista marcada como realizada.' : 'Entrevista marcada como no realizada.',
    );
  const rows = (list: Rec[]) =>
    list.map((a) => [
      <span>
        {formatDate(a.due_date)} <strong>{str(a.time)}</strong>
      </span>,
      who(str(a.scope_id)),
      <span>
        {str(a.motivo) || str(a.text)}
        {a.with ? <span className="muted small block">Con: {str(a.with)}</span> : null}
      </span>,
      str(a.responsible_name),
      <div className="row">
        <a className="button-like ghost small" href={`#/estudiantes/${encodeURIComponent(str(a.scope_id))}`}>
          Registrar
        </a>
        <button className="ghost small" onClick={() => void close(a, 'cumplido')}>
          Realizada
        </button>
        <button className="ghost small" onClick={() => void close(a, 'no_cumplido')}>
          No asistió
        </button>
      </div>,
    ]);
  return (
    <>
      {can(user, 'libro.create_events') ? (
        <div className="row">
          <button onClick={() => setOpen(true)}>Agendar entrevista</button>
        </div>
      ) : null}
      <Card title="Próximas entrevistas">
        <Table head={['Fecha', 'Estudiante', 'Motivo', 'Agendó', '']} empty="No hay entrevistas agendadas." rows={rows(agenda.upcoming)} />
      </Card>
      {agenda.unclosed.length ? (
        <Card title="Entrevistas pasadas sin cerrar">
          <Table head={['Fecha', 'Estudiante', 'Motivo', 'Agendó', '']} rows={rows(agenda.unclosed)} />
        </Card>
      ) : null}
      {open ? <AgendarEntrevista onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Agenda una entrevista como acuerdo con fecha y hora (aparece en el panel y en los acuerdos del estudiante). */
export function AgendarEntrevista({ studentId, onClose }: { studentId?: string; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const studentsT = useTables(['students']);
  const core = useTables(['courses']);
  const courses = (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (user.courses.includes('*') || user.courses.includes(c.id))).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0));
  const preset = studentId ? (studentsT.data.students ?? []).find((x) => x.id === studentId) : undefined;
  const [course, setCourse] = useState('');
  const [student, setStudent] = useState(studentId ?? '');
  const [f, setF] = useState({ date: todayIso(), time: '', motivo: '', with: 'Apoderado(a)' });
  const courseId = str(preset?.course_id) || course;
  const list = (studentsT.data.students ?? []).filter((x) => x.course_id === courseId && estaActivo(x)).sort((a, b) => studentName(a).localeCompare(studentName(b)));
  const ok = !!student && !!courseId && /^\d{4}-\d{2}-\d{2}$/.test(f.date) && /^\d{2}:\d{2}$/.test(f.time) && f.motivo.trim() !== '';
  const save = async () => {
    const res = await run(
      () => sync.mutate([{ table: 'agreements', op: 'upsert', id: newId('agr_'), expectedRev: 0, data: interviewAgreement({ studentId: student, courseId, date: f.date, time: f.time, motivo: f.motivo, with: f.with, userId: user.id, userName: displayName(user) }) }]),
      'Entrevista agendada.',
    );
    if (res) onClose();
  };
  return (
    <Modal title="Agendar entrevista" onClose={onClose}>
      <div className="form">
        {preset ? (
          <p>
            <strong>{studentName(preset)}</strong>
          </p>
        ) : (
          <>
            <Select label="Curso" value={course} placeholder="Elegir curso…" onChange={(v) => (setCourse(v), setStudent(''))} options={courses.map((c) => ({ value: c.id, label: str(c.name) }))} />
            <Select label="Estudiante" value={student} placeholder="Elegir estudiante…" onChange={setStudent} options={list.map((x) => ({ value: x.id, label: studentName(x) }))} />
          </>
        )}
        <div className="row wrap">
          <TextInput label="Fecha" type="date" value={f.date} onChange={(v) => setF((x) => ({ ...x, date: v }))} />
          <TextInput label="Hora" type="time" value={f.time} onChange={(v) => setF((x) => ({ ...x, time: v }))} />
        </div>
        <TextInput label="Con quién" value={f.with} onChange={(v) => setF((x) => ({ ...x, with: v }))} />
        <TextInput label="Motivo" value={f.motivo} onChange={(v) => setF((x) => ({ ...x, motivo: v }))} />
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={save} disabled={!ok}>
            Agendar
          </button>
        </div>
      </div>
    </Modal>
  );
}
