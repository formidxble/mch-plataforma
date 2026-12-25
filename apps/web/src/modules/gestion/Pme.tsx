/**
 * Carta Gantt (PME), como en la plataforma publicada: proyectos por área del PME y sus tareas sobre las
 * semanas del año escolar (columnas «R» en los recesos), con la fila de hitos del calendario arriba.
 */
import { ChevronLeft, ExternalLink as ExternalIcon, Plus } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { isClosedYear } from '../../lib/anios';
import { todayIso } from '../../lib/dates';
import {
  AREAS_PME,
  areaColor,
  byProjectOrder,
  columnsFor,
  type GanttColumn,
  ganttColumns,
  inColumn,
  isDone,
  isFirstColumn,
  isLastColumn,
  isLate,
  milestonesByWeek,
  monthSpans,
  normalizeTask,
  PROJECT_STATUSES,
  projectRange,
  TASK_STATUSES,
  tasksOf,
  weekLabel,
  yearsOf,
} from '../../lib/gantt';
import { can } from '../../lib/nav';
import { dayMonth } from '../../lib/semanas';
import { newId, type Rec } from '../../lib/sync';
import { useSelectedDay } from '../../lib/vista';
import { shortName } from '../../lib/revisionDatos';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Modal, safeUrl, Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { Fld, ModalFoot, Seg } from './ActForm';

const TABLES = ['pme_projects', 'pme_tasks', 'school_weeks', 'calendar_events'];

type Tramo = 'anio' | '1' | '2';

const bySurname = (a: Rec, b: Rec) => str(a.apellidos).localeCompare(str(b.apellidos), 'es') || str(a.nombres).localeCompare(str(b.nombres), 'es');

export function Pme() {
  const { user, info, toast } = useApp();
  const core = useTables(['users']);
  const [year, setYear] = useState(info.activeYear);
  const g = useBooks(TABLES, [`${year}-06-15`]);
  /** El PME es de su año: no se suma con el de otros. Un año posterior al activo se planifica en el libro activo. */
  const own = (t: string) => g.book(t, Math.min(year, g.active));
  const users = byId(core.data.users ?? []);
  const editable = can(user, 'core.pme_edit') && !isClosedYear(year, g.active);
  const projects = own('pme_projects');
  const tasks = own('pme_tasks');
  const weeks = own('school_weeks');
  const events = g.data.calendar_events ?? [];
  /** Tareas de este año que se planificaron en el libro anterior y todavía no se traen al activo. */
  const pending = editable && year === g.active ? (g.data.pme_tasks ?? []).filter((t) => str(t.date_start).startsWith(String(year)) && !tasks.some((x) => x.id === t.id)).length : 0;
  const today = todayIso();
  const [tramo, setTramo] = useState<Tramo>('anio');
  const [area, setArea] = useState('');
  const [resp, setResp] = useState('');
  const [showDone, setShowDone] = useState(true);
  const [editProject, setEditProject] = useState<Rec | 'new' | null>(null);
  const [editTask, setEditTask] = useState<{ task: Rec | null; pre?: Partial<Record<string, string>> } | null>(null);
  const [hitos, setHitos] = useState<string | null>(null);

  const years = [...new Set([...yearsOf(weeks, tasks, info.activeYear), ...(info.archivedYears ?? []), year])].sort((a, b) => a - b);
  const { cols: allCols, provisional } = useMemo(() => ganttColumns(weeks, year, tasks), [weeks, year, tasks]);
  const cols = columnsFor(allCols, tramo);
  const milestones = useMemo(() => milestonesByWeek(events, year), [events, year]);
  const nowMonday = cols.find((c) => c.lunes <= today && today <= addWeek(c.lunes))?.lunes ?? '';
  const responsibles = [...new Set(tasks.map((t) => str(t.responsible_id)).filter((id) => users.has(id)))].map((id) => users.get(id)!).sort(bySurname);
  const visible = (t: Rec) => (!resp || t.responsible_id === resp) && (showDone || !isDone(t));
  const shownProjects = projects.filter((p) => !area || p.area === area).sort(byProjectOrder);

  const cellCls = (c: GanttColumn) => `gc${c.tipo !== 'lectiva' ? ' off' : ''}${c.lunes === nowMonday ? ' now' : ''}`;
  const bar = (from: string, to: string, cls: string, milestone = false) =>
    cols.map((c) => (
      <td key={c.lunes} className={cellCls(c)}>
        {inColumn(c, from, to) ? milestone ? <span className={`gd ${cls}`} /> : <span className={`gb ${cls}${isFirstColumn(c, from) ? ' a' : ''}${isLastColumn(c, from, to) ? ' z' : ''}`} /> : null}
      </td>
    ));

  const newTask = (pre?: Partial<Record<string, string>>) => {
    if (!projects.length) {
      toast('Primero crea un proyecto', 'error');
      return;
    }
    setEditTask({ task: null, ...(pre ? { pre } : {}) });
  };

  const rows: ReactNode[] = [];
  for (const a of AREAS_PME) {
    const ps = shownProjects.filter((p) => p.area === a.value);
    if (!ps.length) continue;
    const projectRows: ReactNode[] = [];
    for (const p of ps) {
      const ts = tasksOf(tasks, p.id, year);
      const vs = ts.filter(visible);
      if (resp && !vs.length) continue;
      const done = ts.filter(isDone).length;
      const range = projectRange(ts);
      const doc = safeUrl(p.doc_url);
      projectRows.push(
        <tr key={p.id} className="gp">
          <th className="gl">
            <div className="glin">
              <button className="gtit" onClick={() => editable && setEditProject(p)}>
                <b>{str(p.name)}</b>
                <small>
                  {shortName(users.get(str(p.responsible_id)))}
                  {ts.length ? ` · ${done}/${ts.length}` : ''}
                  {p.status === 'borrador' ? ' · borrador' : ''}
                </small>
              </button>
              {editable ? (
                <button className="ibtn sm" aria-label={`Agregar tarea a ${str(p.name)}`} onClick={() => newTask({ project_id: p.id, responsible_id: str(p.responsible_id) })}>
                  <Plus size={14} aria-hidden="true" />
                </button>
              ) : null}
              {doc ? (
                <a className="ibtn sm" href={doc} target="_blank" rel="noopener noreferrer" aria-label="Abrir documento">
                  <ExternalIcon size={14} aria-hidden="true" />
                </a>
              ) : null}
            </div>
          </th>
          {range ? bar(range.from, range.to, `sum ${a.color}`) : cols.map((c) => <td key={c.lunes} className={cellCls(c)} />)}
        </tr>,
      );
      for (const t of vs) {
        const cls = [a.color, isDone(t) ? 'done' : '', isLate(t, today) ? 'late' : '', t.status === 'en_curso' ? 'run' : ''].filter(Boolean).join(' ');
        projectRows.push(
          <tr key={t.id} className="gt">
            <th className="gl">
              <div className="glin">
                <button className="gtit" onClick={() => editable && setEditTask({ task: t })}>
                  <span>
                    {isDone(t) ? '✓ ' : ''}
                    {str(t.title)}
                  </span>
                  <small>
                    {shortName(users.get(str(t.responsible_id)))}
                    {t.date_end ? ` · ${dayMonth(str(t.date_end))}` : ''}
                    {t.scheduled ? ' · agendada' : ''}
                  </small>
                </button>
              </div>
            </th>
            {bar(str(t.date_start), str(t.date_end), cls, t.milestone === true)}
          </tr>,
        );
      }
    }
    if (!projectRows.length) continue;
    rows.push(
      <tr key={a.value} className="ga">
        <th className="gl">
          <div className="glin">
            <span className={`dot ${a.color}`} />
            {a.value}
          </div>
        </th>
        <td colSpan={cols.length} className="ga-f" />
      </tr>,
      ...projectRows,
    );
  }

  return (
    <section className="page act gantt-page">
      <a className="back" href="#/hoy">
        <ChevronLeft size={18} aria-hidden="true" /> Volver a Hoy
      </a>
      <header className="page-head">
        <div>
          <h1>Carta Gantt</h1>
          <p className="muted">Planeación UTP {year} por área del PME · rombo = hito de un día · números arriba = hitos del calendario</p>
        </div>
        {editable ? (
          <div className="page-actions">
            <button className="btn" onClick={() => setEditProject('new')}>
              <Plus size={16} aria-hidden="true" /> Proyecto
            </button>
            <button className="btn dark" onClick={() => newTask()}>
              <Plus size={16} aria-hidden="true" /> Tarea
            </button>
          </div>
        ) : null}
      </header>
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      {pending ? (
        <div className="alert info">
          <span>
            {pending === 1 ? 'Hay 1 tarea' : `Hay ${pending} tareas`} de {year} en el libro de un año anterior. Se {pending === 1 ? 'trae' : 'traen'} desde <a href="#/datos">Datos y nóminas</a>, pestaña «Preparar año».
          </span>
        </div>
      ) : null}
      <div className="pills scroll" role="toolbar" aria-label="Filtros de la Gantt">
        {years.map((y) => (
          <button key={y} className={`pill sm${y === year ? ' on' : ''}`} aria-pressed={y === year} onClick={() => setYear(y)}>
            {y}
          </button>
        ))}
        <span className="sep" />
        {(
          [
            ['anio', 'Año'],
            ['1', '1° sem.'],
            ['2', '2° sem.'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} className={`pill sm${tramo === k ? ' on' : ''}`} aria-pressed={tramo === k} onClick={() => setTramo(k)}>
            {label}
          </button>
        ))}
        <span className="sep" />
        <button className={`pill sm${!area ? ' on' : ''}`} aria-pressed={!area} onClick={() => setArea('')}>
          Todas las áreas
        </button>
        {AREAS_PME.map((a) => (
          <button key={a.value} className={`pill sm${area === a.value ? ' on' : ''}`} aria-pressed={area === a.value} onClick={() => setArea(a.value)}>
            <span className={`dot ${a.color}`} />
            {a.value}
          </button>
        ))}
      </div>
      <div className="pfil">
        <label>
          Responsable{' '}
          <select value={resp} onChange={(e) => setResp(e.target.value)}>
            <option value="">Todos</option>
            {responsibles.map((u) => (
              <option key={u.id} value={u.id}>
                {shortName(u)}
              </option>
            ))}
          </select>
        </label>
        <label className="pchk">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          <span>Mostrar tareas hechas</span>
        </label>
        {provisional ? <span className="tag amber">Semanas {year} provisionales (año base). Cárgalas en Datos y nóminas → Semanas lectivas cuando salga el calendario oficial.</span> : null}
      </div>
      <div className="card nopad">
        <div className="gantt">
          <table className="gtab">
            <thead>
              <tr>
                <th className="gl gcorner" rowSpan={2}>
                  Proyecto / tarea
                </th>
                {monthSpans(cols).map((m, i) => (
                  <th key={i} colSpan={m.span} className="gm">
                    {m.label}
                  </th>
                ))}
              </tr>
              <tr>
                {cols.map((c) => (
                  <th key={c.lunes} className={`gw${c.tipo !== 'lectiva' ? ' off' : ''}${c.lunes === nowMonday ? ' now' : ''}`} title={`Semana del ${dayMonth(c.lunes)}`}>
                    {weekLabel(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="gh-row">
                <th className="gl">
                  <small>Hitos del calendario</small>
                </th>
                {cols.map((c) => {
                  const h = milestones.get(c.lunes) ?? [];
                  return (
                    <td key={c.lunes} className={cellCls(c)}>
                      {h.length ? (
                        <button className="gh" title={h.map((e) => `${dayMonth(str(e.date))} · ${str(e.title)}`).join('\n')} onClick={() => setHitos(c.lunes)}>
                          {h.length}
                        </button>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
              {rows.length ? (
                rows
              ) : (
                <tr>
                  <td colSpan={cols.length + 1} className="gvac">
                    {!g.ready ? 'Cargando…' : projects.length ? 'No hay tareas con estos filtros.' : 'Aún no hay proyectos. Cárgalos en Mantenimiento → Importar planillas, o crea el primero.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <p className="legend">
        <span className="gb blue a z demo" /> tarea · <span className="gb late a z demo" /> atrasada · <span className="gb done a z demo" /> hecha · columnas grises = receso o fuera del año lectivo · la columna marcada es la semana actual
      </p>
      {editProject ? <ProjectEditor record={editProject === 'new' ? null : editProject} defaultArea={area} users={core.data.users ?? []} tasks={tasks} onClose={() => setEditProject(null)} /> : null}
      {editTask ? <TaskEditor record={editTask.task} pre={editTask.pre ?? {}} projects={projects} users={core.data.users ?? []} events={events} onClose={() => setEditTask(null)} /> : null}
      {hitos ? <HitosModal monday={hitos} events={milestones.get(hitos) ?? []} onClose={() => setHitos(null)} /> : null}
    </section>
  );
}

const addWeek = (monday: string) => {
  const d = new Date(`${monday}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
};

function HitosModal({ monday, events, onClose }: { monday: string; events: Rec[]; onClose: () => void }) {
  const [, setDay] = useSelectedDay();
  const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  return (
    <Modal title={`Hitos · semana del ${dayMonth(monday)}`} onClose={onClose}>
      <div className="hitos-list">
        {events.map((e) => (
          <button
            key={e.id}
            className="chip"
            onClick={() => {
              setDay(str(e.date));
              navigate('/hoy');
            }}
          >
            {str(e.title)}
            <small>
              {DIAS[new Date(`${str(e.date)}T12:00:00Z`).getUTCDay()]} {dayMonth(str(e.date))}
            </small>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function ResponsibleSelect({ id, value, users, onChange }: { id: string; value: string; users: Rec[]; onChange: (v: string) => void }) {
  const list = users.filter((u) => u.status !== 'inactive' || u.id === value).sort(bySurname);
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">— Sin responsable —</option>
      {list.map((u) => (
        <option key={u.id} value={u.id}>
          {shortName(u)}
        </option>
      ))}
    </select>
  );
}

function ProjectEditor({ record, defaultArea, users, tasks, onClose }: { record: Rec | null; defaultArea: string; users: Rec[]; tasks: Rec[]; onClose: () => void }) {
  const { sync, run, toast } = useApp();
  const [f, setF] = useState({
    name: str(record?.name),
    area: str(record?.area) || defaultArea || AREAS_PME[0].value,
    responsible_id: str(record?.responsible_id),
    status: str(record?.status) || 'en_curso',
    doc_url: str(record?.doc_url),
    orden: str(record?.orden),
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    if (!f.name.trim()) return toast('Escribe el nombre del proyecto', 'error');
    if (f.doc_url && !/^https:\/\//i.test(f.doc_url.trim())) return toast('El enlace debe comenzar con https://', 'error');
    const data = { ...(record ?? {}), ...f, name: f.name.trim(), doc_url: f.doc_url.trim(), orden: f.orden === '' ? '' : Number(f.orden) || '' };
    const ok = await run(() => sync.mutate([{ table: 'pme_projects', op: 'upsert', id: record?.id ?? newId('prj_'), expectedRev: record?.rev ?? 0, data }]), 'Proyecto guardado.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!record) return;
    if (tasks.some((t) => t.project_id === record.id)) return toast('El proyecto tiene tareas: muévelas o elimínalas antes', 'error');
    if (!window.confirm('¿Eliminar el proyecto?')) return;
    const ok = await run(() => sync.mutate([{ table: 'pme_projects', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Proyecto eliminado.');
    if (ok) onClose();
  };
  return (
    <Modal title={record ? 'Editar proyecto' : 'Nuevo proyecto'} onClose={onClose}>
      <div className="tf-form">
        <Fld label="Proyecto">{(id) => <input id={id} autoFocus value={f.name} placeholder="Ej.: Evaluación auténtica (Decreto 67)" onChange={(e) => set('name')(e.target.value)} />}</Fld>
        <Fld label="Área PME" w="half">
          {(id) => (
            <select id={id} value={f.area} onChange={(e) => set('area')(e.target.value)}>
              {AREAS_PME.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.value}
                </option>
              ))}
            </select>
          )}
        </Fld>
        <Fld label="Responsable" w="half">
          {(id) => <ResponsibleSelect id={id} value={f.responsible_id} users={users} onChange={set('responsible_id')} />}
        </Fld>
        <Seg label="Estado" value={f.status} options={PROJECT_STATUSES} onChange={set('status')} />
        <Fld label="Documento del proyecto (Google Docs)" hint="Acta y bitácora. Las notas privadas no van aquí: esta base la ve el equipo directivo.">
          {(id) => <input id={id} type="url" maxLength={400} value={f.doc_url} placeholder="https://docs.google.com/…" onChange={(e) => set('doc_url')(e.target.value)} />}
        </Fld>
        <Fld label="Orden en la Gantt" w="third">
          {(id) => <input id={id} type="number" value={f.orden} onChange={(e) => set('orden')(e.target.value)} />}
        </Fld>
      </div>
      <ModalFoot
        left={
          record ? (
            <button className="btn danger" onClick={remove}>
              Eliminar
            </button>
          ) : null
        }
      >
        <button className="btn dark" onClick={save}>
          Guardar
        </button>
      </ModalFoot>
    </Modal>
  );
}

function TaskEditor({ record, pre, projects, users, events, onClose }: { record: Rec | null; pre: Partial<Record<string, string>>; projects: Rec[]; users: Rec[]; events: Rec[]; onClose: () => void }) {
  const { sync, run, toast } = useApp();
  const monday = (() => {
    const t = todayIso();
    const wd = new Date(`${t}T12:00:00Z`).getUTCDay() || 7;
    const d = new Date(`${t}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1 - wd);
    return d.toISOString().slice(0, 10);
  })();
  const [f, setF] = useState({
    title: str(record?.title),
    project_id: str(record?.project_id) || pre.project_id || '',
    responsible_id: str(record?.responsible_id) || pre.responsible_id || '',
    date_start: str(record?.date_start) || monday,
    date_end: str(record?.date_end),
    milestone: record?.milestone === true,
    status: str(record?.status) || 'pendiente',
    duration_min: str(record?.duration_min),
    scheduled: str(record?.scheduled),
    calendar_event_id: str(record?.calendar_event_id),
    note: str(record?.note),
  });
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const year = f.date_start.slice(0, 4);
  const hitos = events.filter((e) => (str(e.date).startsWith(year) && str(e.section).toUpperCase() === 'INFO') || e.id === f.calendar_event_id).sort((a, b) => str(a.date).localeCompare(str(b.date)));
  const persist = async (data: typeof f, msg: string) => {
    const clean = normalizeTask({ ...data, title: data.title.trim(), duration_min: data.duration_min === '' ? '' : Number(data.duration_min) || '' });
    const ok = await run(() => sync.mutate([{ table: 'pme_tasks', op: 'upsert', id: record?.id ?? newId('tsk_'), expectedRev: record?.rev ?? 0, data: { ...(record ?? {}), ...clean } }]), msg);
    if (ok) onClose();
  };
  const save = () => {
    if (!f.title.trim()) return toast('Escribe la tarea', 'error');
    if (!f.project_id) return toast('Elige un proyecto', 'error');
    if (!f.date_start) return toast('Indica desde cuándo', 'error');
    return persist(f, 'Tarea guardada.');
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Eliminar la tarea?')) return;
    const ok = await run(() => sync.mutate([{ table: 'pme_tasks', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Tarea eliminada.');
    if (ok) onClose();
  };
  return (
    <Modal title={record ? 'Editar tarea' : 'Nueva tarea'} onClose={onClose}>
      <div className="tf-form">
        <Fld label="Tarea">{(id) => <input id={id} autoFocus value={f.title} placeholder="Ej.: Revisar planificaciones Unidad 3" onChange={(e) => set('title')(e.target.value)} />}</Fld>
        <Fld label="Proyecto" w="half">
          {(id) => (
            <select id={id} value={f.project_id} onChange={(e) => set('project_id')(e.target.value)}>
              <option value="">— Elegir —</option>
              {AREAS_PME.map((a) => {
                const ps = projects.filter((p) => p.area === a.value).sort(byProjectOrder);
                return ps.length ? (
                  <optgroup key={a.value} label={a.value}>
                    {ps.map((p) => (
                      <option key={p.id} value={p.id}>
                        {str(p.name)}
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
            </select>
          )}
        </Fld>
        <Fld label="Responsable" w="half">
          {(id) => <ResponsibleSelect id={id} value={f.responsible_id} users={users} onChange={set('responsible_id')} />}
        </Fld>
        <Fld label="Desde" w="half">
          {(id) => <input id={id} type="date" required value={f.date_start} onChange={(e) => set('date_start')(e.target.value)} />}
        </Fld>
        <Fld label="Hasta (fecha límite)" w="half">
          {(id) => <input id={id} type="date" value={f.milestone ? f.date_start : f.date_end} disabled={f.milestone} onChange={(e) => set('date_end')(e.target.value)} />}
        </Fld>
        <label className="pchk tf-fld">
          <input type="checkbox" checked={f.milestone} onChange={(e) => set('milestone')(e.target.checked)} />
          <span>Es un hito de un solo día (se dibuja como rombo)</span>
        </label>
        <Seg label="Estado" value={f.status} options={TASK_STATUSES} onChange={set('status')} />
        <Fld label="Duración estimada (min)" w="half" hint="Para reservar tiempo en el calendario.">
          {(id) => <input id={id} type="number" min={0} value={f.duration_min} onChange={(e) => set('duration_min')(e.target.value)} />}
        </Fld>
        <Fld label="Agendada" w="half" hint="Cuándo se bloqueó en el calendario.">
          {(id) => <input id={id} maxLength={40} value={f.scheduled} placeholder="AAAA-MM-DD HH:MM" onChange={(e) => set('scheduled')(e.target.value)} />}
        </Fld>
        <Fld label="Hito del calendario asociado">
          {(id) => (
            <select id={id} value={f.calendar_event_id} onChange={(e) => set('calendar_event_id')(e.target.value)}>
              <option value="">— Sin hito asociado —</option>
              {hitos.map((e) => (
                <option key={e.id} value={e.id}>
                  {`${dayMonth(str(e.date))} · ${str(e.title)}`.slice(0, 80)}
                </option>
              ))}
            </select>
          )}
        </Fld>
        <Fld label="Nota">{(id) => <textarea id={id} rows={3} value={f.note} onChange={(e) => set('note')(e.target.value)} />}</Fld>
      </div>
      <ModalFoot
        left={
          record ? (
            <button className="btn danger" onClick={remove}>
              Eliminar
            </button>
          ) : null
        }
      >
        {record ? (
          <button className="btn" onClick={() => void persist({ ...f, status: f.status === 'hecha' ? 'pendiente' : 'hecha' }, f.status === 'hecha' ? 'Tarea reabierta.' : 'Tarea hecha.')}>
            {f.status === 'hecha' ? 'Reabrir' : 'Marcar hecha'}
          </button>
        ) : null}
        <button className="btn dark" onClick={() => void save()}>
          Guardar
        </button>
      </ModalFoot>
    </Modal>
  );
}
