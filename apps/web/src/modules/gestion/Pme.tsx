/** Proyectos PME y su carta Gantt simplificada (barra por tarea dentro del año). */
import { useState } from 'react';
import { formatDate } from '../../lib/dates';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Card, Check, Empty, Modal, Page, Select, Status, TextInput } from '../../ui/kit';

const AREAS = ['Gestión Pedagógica', 'Liderazgo', 'Convivencia', 'Gestión de Recursos'];
const STATUSES = [
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'en_curso', label: 'En curso' },
  { value: 'cumplida', label: 'Cumplida' },
  { value: 'atrasada', label: 'Atrasada' },
];
const TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = { cumplida: 'ok', en_curso: 'info', atrasada: 'danger', pendiente: 'neutral' };

function dayOfYear(iso: string, year: number): number {
  const t = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return Math.max(0, Math.min(365, (t - Date.UTC(year, 0, 1)) / 86_400_000));
}

export function Pme() {
  const { user, info } = useApp();
  const [editProject, setEditProject] = useState<Rec | 'new' | null>(null);
  const [editTask, setEditTask] = useState<{ task: Rec | null; projectId: string } | null>(null);
  const core = useTables(['users']);
  const g = useTables(['pme_projects', 'pme_tasks']);
  const users = byId(core.data.users ?? []);
  const editable = can(user, 'core.pme_edit');
  const projects = (g.data.pme_projects ?? []).slice().sort((a, b) => str(a.area).localeCompare(str(b.area)) || Number(a.orden ?? 0) - Number(b.orden ?? 0));
  const year = info.activeYear;

  return (
    <Page title="PME" subtitle={`Plan de Mejoramiento Educativo ${year}`} actions={editable ? <button onClick={() => setEditProject('new')}>Nuevo proyecto</button> : null}>
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      {projects.length === 0 ? <Empty>No hay proyectos registrados.</Empty> : null}
      {projects.map((p) => {
        const tasks = (g.data.pme_tasks ?? []).filter((t) => t.project_id === p.id).sort((a, b) => str(a.date_start).localeCompare(str(b.date_start)));
        return (
          <Card
            key={p.id}
            title={
              <>
                {str(p.name)} <Badge tone="info">{str(p.area)}</Badge>
              </>
            }
            actions={
              editable ? (
                <div className="row">
                  <button className="ghost" onClick={() => setEditProject(p)}>
                    Editar
                  </button>
                  <button onClick={() => setEditTask({ task: null, projectId: p.id })}>Tarea</button>
                </div>
              ) : null
            }
          >
            <p className="muted small">Responsable: {personName(users.get(str(p.responsible_id))) || '—'}</p>
            {tasks.length === 0 ? <Empty>Sin tareas.</Empty> : null}
            <div className="gantt">
              {tasks.map((t) => {
                const s = dayOfYear(str(t.date_start) || `${year}-01-01`, year);
                const e = dayOfYear(str(t.date_end) || str(t.date_start) || `${year}-01-01`, year);
                return (
                  <button key={t.id} className="gantt-row" disabled={!editable} onClick={() => setEditTask({ task: t, projectId: p.id })}>
                    <span className="gantt-label">
                      {t.milestone === true ? '◆ ' : ''}
                      {str(t.title)} <Badge tone={TONE[str(t.status)] ?? 'neutral'}>{str(t.status)}</Badge>
                      <span className="muted small">
                        {' '}
                        {formatDate(t.date_start)} – {formatDate(t.date_end)} · {personName(users.get(str(t.responsible_id)))}
                      </span>
                    </span>
                    <span className="gantt-track" aria-hidden="true">
                      <span className="gantt-bar" style={{ left: `${(s / 365) * 100}%`, width: `${Math.max(1, ((e - s + 1) / 365) * 100)}%` }} />
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>
        );
      })}
      {editProject ? <ProjectEditor record={editProject === 'new' ? null : editProject} users={core.data.users ?? []} onClose={() => setEditProject(null)} /> : null}
      {editTask ? <TaskEditor record={editTask.task} projectId={editTask.projectId} users={core.data.users ?? []} onClose={() => setEditTask(null)} /> : null}
    </Page>
  );
}

function ProjectEditor({ record, users, onClose }: { record: Rec | null; users: Rec[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({ name: str(record?.name), area: str(record?.area) || AREAS[0]!, status: str(record?.status) || 'activo', responsible_id: str(record?.responsible_id), doc_url: str(record?.doc_url) });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const ok = await run(() => sync.mutate([{ table: 'pme_projects', op: 'upsert', id: record?.id ?? newId('prj_'), expectedRev: record?.rev ?? 0, data: { ...(record ?? {}), ...f } }]), 'Proyecto guardado.');
    if (ok) onClose();
  };
  return (
    <Modal title={record ? 'Editar proyecto' : 'Nuevo proyecto'} onClose={onClose}>
      <div className="form">
        <TextInput label="Nombre" value={f.name} onChange={set('name')} />
        <Select label="Dimensión" value={f.area} onChange={set('area')} options={AREAS.map((a) => ({ value: a, label: a }))} />
        <Select label="Responsable" value={f.responsible_id} onChange={set('responsible_id')} placeholder="—" options={users.filter((u) => u.status === 'active').map((u) => ({ value: u.id, label: personName(u) }))} />
        <TextInput label="Documento (enlace)" value={f.doc_url} onChange={set('doc_url')} />
        <div className="row end">
          <button onClick={save} disabled={!f.name.trim()}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}

function TaskEditor({ record, projectId, users, onClose }: { record: Rec | null; projectId: string; users: Rec[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({ title: str(record?.title), status: str(record?.status) || 'pendiente', date_start: str(record?.date_start), date_end: str(record?.date_end), responsible_id: str(record?.responsible_id), milestone: record?.milestone === true, note: str(record?.note) });
  const set = (k: keyof typeof f) => (v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const ok = await run(() => sync.mutate([{ table: 'pme_tasks', op: 'upsert', id: record?.id ?? newId('tsk_'), expectedRev: record?.rev ?? 0, data: { ...(record ?? {}), ...f, project_id: projectId } }]), 'Tarea guardada.');
    if (ok) onClose();
  };
  return (
    <Modal title={record ? 'Editar tarea' : 'Nueva tarea'} onClose={onClose}>
      <div className="form">
        <TextInput label="Título" value={f.title} onChange={set('title')} />
        <div className="row">
          <TextInput label="Inicio" type="date" value={f.date_start} onChange={set('date_start')} />
          <TextInput label="Término" type="date" value={f.date_end} onChange={set('date_end')} />
        </div>
        <Select label="Estado" value={f.status} onChange={set('status')} options={STATUSES} />
        <Select label="Responsable" value={f.responsible_id} onChange={set('responsible_id')} placeholder="—" options={users.filter((u) => u.status === 'active').map((u) => ({ value: u.id, label: personName(u) }))} />
        <Check label="Hito" checked={f.milestone} onChange={set('milestone')} />
        <TextInput label="Nota" value={f.note} onChange={set('note')} />
        <div className="row end">
          <button onClick={save} disabled={!f.title.trim()}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}
