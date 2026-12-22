import { useState } from 'react';
import { addDays, formatDate, mondayOf, todayIso } from '../../lib/dates';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Badge, Card, Check, Empty, Modal, Page, Select, Status, TextArea, TextInput } from '../../ui/kit';
import { birthdaysBetween, courseNames, jornadaLabel, personName } from '../../lib/gestionDiaria';
import { navigate } from '../../ui/router';
import { activeOn, blocksFor, SECTIONS } from './common';

const SECTION_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = { UTP: 'info', PIE: 'warn', ESTUDIANTES: 'ok', EXTERNA: 'danger' };

export function Semana() {
  const { user } = useApp();
  const [monday, setMonday] = useState(mondayOf(todayIso()));
  const [section, setSection] = useState('');
  const [mine, setMine] = useState(false);
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  const core = useTables(['courses', 'users']);
  const g = useTables(['calendar_events', 'schedule_blocks', 'school_weeks', 'class_suspensions']);
  const birthdays = birthdaysBetween(core.data.users ?? [], monday, addDays(monday, 6));
  const courses = byId(core.data.courses ?? []);
  const days = [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
  const week = (g.data.school_weeks ?? []).find((w) => str(w.inicio) <= monday && monday <= str(w.fin));
  const editable = can(user, 'core.gestion_edit');
  const myIds = [user.id, ...(user.replacesUserId ? [user.replacesUserId] : [])];

  return (
    <Page
      title="Semana"
      subtitle={`${formatDate(days[0])} al ${formatDate(days[4])}${week ? ` · ${str(week.etiqueta) || str(week.id)}` : ''}`}
      actions={
        <div className="row wrap">
          <button className="ghost" onClick={() => setMonday(addDays(monday, -7))} aria-label="Semana anterior">
            ‹
          </button>
          <button className="ghost" onClick={() => setMonday(mondayOf(todayIso()))}>
            Esta semana
          </button>
          <button className="ghost" onClick={() => setMonday(addDays(monday, 7))} aria-label="Semana siguiente">
            ›
          </button>
          <button className="ghost" onClick={() => navigate(`/semana/hoja/${monday}`)}>
            Hoja semanal (PDF)
          </button>
          {editable ? <button onClick={() => setEditing('new')}>Nueva actividad</button> : null}
        </div>
      }
    >
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      <div className="row wrap filters">
        <Select label="Sección" value={section} onChange={setSection} placeholder="Todas" options={SECTIONS.map((s) => ({ value: s, label: s }))} />
        <Check label="Mostrar mi horario" checked={mine} onChange={setMine} />
      </div>
      <div className="week">
        {days.map((d) => {
          const evs = (g.data.calendar_events ?? []).filter((e) => e.date === d && (!section || e.section === section)).sort((a, b) => str(a.time).localeCompare(str(b.time)));
          const blocks = mine ? blocksFor(g.data.schedule_blocks ?? [], myIds, d) : [];
          const sus = !section ? activeOn(g.data.class_suspensions ?? [], d) : [];
          const cum = !section ? birthdays.filter((b) => b.date === d || (d === days[4] && b.date > d)) : [];
          return (
            <Card key={d} title={formatDate(d, true)} className={d === todayIso() ? 'today' : ''}>
              {evs.length === 0 && blocks.length === 0 && sus.length === 0 && cum.length === 0 ? <Empty>Sin actividades.</Empty> : null}
              <ul className="plain">
                {sus.map((x) => (
                  <li key={x.id} className="day-note warn">
                    Sin clases ({jornadaLabel(x.jornada).toLowerCase()}): {courseNames(x.courses, courses)}
                    {x.reason ? <span className="muted small"> · {str(x.reason)}</span> : null}
                  </li>
                ))}
                {evs.map((e) => (
                  <li key={e.id}>
                    <button className="item" disabled={!editable} onClick={() => setEditing(e)}>
                      <span className="time">{str(e.time)}</span> {str(e.title)} <Badge tone={SECTION_TONE[str(e.section)] ?? 'neutral'}>{str(e.section)}</Badge>
                      {Array.isArray(e.courses) && e.courses.length ? <span className="muted small"> · {(e.courses as string[]).map((c) => str(courses.get(c)?.name) || c).join(', ')}</span> : null}
                    </button>
                  </li>
                ))}
                {cum.map((b) => (
                  <li key={`${b.user.id}-${b.date}`} className="day-note cake">
                    Cumpleaños: {personName(b.user)}
                    {b.date !== d ? <span className="muted small"> · fin de semana</span> : null}
                  </li>
                ))}
                {blocks.map((b) => (
                  <li key={b.id} className="muted small">
                    {str(b.start)}–{str(b.end)} {str(b.subject) || str(b.type)} {str(courses.get(str(b.course_id))?.name)}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
      {editing ? <EventEditor record={editing === 'new' ? null : editing} defaultDate={monday} courses={core.data.courses ?? []} onClose={() => setEditing(null)} /> : null}
    </Page>
  );
}

function EventEditor({ record, defaultDate, courses, onClose }: { record: Rec | null; defaultDate: string; courses: Rec[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({
    date: str(record?.date) || defaultDate,
    time: str(record?.time),
    title: str(record?.title),
    section: str(record?.section) || 'COLEGIO',
    web: record?.web === true || record?.web === 'true',
    public_detail: str(record?.public_detail),
    courses: Array.isArray(record?.courses) ? (record!.courses as string[]) : [],
  });
  const set = (k: keyof typeof f) => (v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    if (!f.title.trim() || !f.date) return;
    const ok = await run(() => sync.mutate([{ table: 'calendar_events', op: 'upsert', id: record?.id ?? newId('cal_'), expectedRev: record?.rev ?? 0, data: { ...(record ?? {}), ...f, title: f.title.trim() } }]), 'Actividad guardada.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Eliminar esta actividad?')) return;
    const ok = await run(() => sync.mutate([{ table: 'calendar_events', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Actividad eliminada.');
    if (ok) onClose();
  };
  return (
    <Modal title={record ? 'Editar actividad' : 'Nueva actividad'} onClose={onClose}>
      <div className="form">
        <TextInput label="Título" value={f.title} onChange={set('title')} required />
        <div className="row">
          <TextInput label="Fecha" type="date" value={f.date} onChange={set('date')} />
          <TextInput label="Hora" type="time" value={f.time} onChange={set('time')} />
        </div>
        <Select label="Sección" value={f.section} onChange={set('section')} options={SECTIONS.map((s) => ({ value: s, label: s }))} />
        <fieldset className="chips">
          <legend>Cursos (opcional)</legend>
          {courses
            .slice()
            .sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0))
            .map((c) => (
              <Check key={c.id} label={str(c.name) || c.id} checked={f.courses.includes(c.id)} onChange={(v) => set('courses')(v ? [...f.courses, c.id] : f.courses.filter((x) => x !== c.id))} />
            ))}
        </fieldset>
        <Check label="Publicar en el sitio web del colegio" checked={f.web} onChange={set('web')} />
        {f.web ? <TextArea label="Detalle público (sin datos personales)" value={f.public_detail} onChange={set('public_detail')} rows={2} /> : null}
        <div className="row end">
          {record ? (
            <button className="danger ghost" onClick={remove}>
              Eliminar
            </button>
          ) : null}
          <button onClick={save} disabled={!f.title.trim()}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}
