/** Cursos sin clases (salidas, jornadas, cierre de año): se muestran en Hoy, Semana, el parte diario y la hoja semanal. */
import { useState } from 'react';
import { canContinue, isClosedDate } from '../../lib/anios';
import { formatDate, todayIso } from '../../lib/dates';
import { courseNames, jornadaLabel, splitSuspensions, SUSPENSION_JORNADAS } from '../../lib/gestionDiaria';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Card, Check, Empty, Modal, Page, Select, Status, Table, TextInput } from '../../ui/kit';

export function SinClases() {
  const { user, info, sync } = useApp();
  const today = todayIso();
  const core = useTables(['courses']);
  const g = useBooks(['class_suspensions'], [today, `${info.activeYear}-06-15`]);
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  const courses = byId(core.data.courses ?? []);
  const editable = can(user, 'core.gestion_edit');
  const { current, past } = splitSuspensions(g.data.class_suspensions ?? [], today);
  const rows = (list: Rec[]) =>
    list.map((r) => [
      r.date_to && r.date_to !== r.date_from ? `${formatDate(r.date_from)} al ${formatDate(r.date_to)}` : formatDate(r.date_from, true),
      courseNames(r.courses, courses) || '—',
      jornadaLabel(r.jornada),
      str(r.reason),
      editable && canContinue(r, sync.originOf('class_suspensions', r.id), g.active, today) ? (
        <button className="ghost small" onClick={() => setEditing(r)}>
          Editar
        </button>
      ) : (
        ''
      ),
    ]);
  return (
    <Page title="Cursos sin clases" subtitle="Salidas pedagógicas, jornadas y cierres por curso" actions={editable ? <button onClick={() => setEditing('new')}>Agregar</button> : undefined}>
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      <Card title="Vigentes y próximos">
        <Table head={['Fechas', 'Cursos', 'Jornada', 'Motivo', '']} rows={rows(current)} empty={g.ready ? 'No hay cursos sin clases programados.' : 'Cargando…'} />
      </Card>
      {past.length ? (
        <details className="card">
          <summary>Anteriores ({past.length})</summary>
          <Table head={['Fechas', 'Cursos', 'Jornada', 'Motivo', '']} rows={rows(past)} />
        </details>
      ) : null}
      {editing ? <SuspensionEditor record={editing === 'new' ? null : editing} courses={core.data.courses ?? []} onClose={() => setEditing(null)} /> : null}
    </Page>
  );
}

export function SuspensionEditor({ record, courses, onClose }: { record: Rec | null; courses: Rec[]; onClose: () => void }) {
  const { info, sync, run } = useApp();
  const today = isClosedDate(todayIso(), info.activeYear) ? `${info.activeYear}-01-01` : todayIso();
  const [f, setF] = useState({
    date_from: str(record?.date_from) || today,
    date_to: str(record?.date_to) || str(record?.date_from) || today,
    jornada: ['manana', 'mañana'].includes(str(record?.jornada)) ? 'manana' : str(record?.jornada) === 'tarde' ? 'tarde' : 'ambas',
    reason: str(record?.reason),
    courses: Array.isArray(record?.courses) ? (record!.courses as string[]) : [],
  });
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const active = courses.filter((c) => c.status !== 'inactivo').sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0));
  const ciclos = [...new Set(active.map((c) => str(c.ciclo) || 'Otros'))];
  const toggleMany = (ids: string[], on: boolean) => set('courses')(on ? [...new Set([...f.courses, ...ids])] : f.courses.filter((x) => !ids.includes(x)));
  const closed = isClosedDate(f.date_to, info.activeYear);
  const valid = !closed && /^\d{4}-\d{2}-\d{2}$/.test(f.date_from) && f.date_to >= f.date_from && f.courses.length > 0 && f.reason.trim() !== '';
  const save = async () => {
    const data = { ...(record ?? {}), ...f, reason: f.reason.trim() };
    const ok = await run(() => sync.mutate([{ table: 'class_suspensions', op: 'upsert', id: record?.id ?? newId('sus_'), expectedRev: record?.rev ?? 0, data }]), 'Guardado.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Eliminar este registro de cursos sin clases?')) return;
    const ok = await run(() => sync.mutate([{ table: 'class_suspensions', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Eliminado.');
    if (ok) onClose();
  };
  return (
    <Modal title={record ? 'Editar cursos sin clases' : 'Agregar cursos sin clases'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <TextInput label="Desde" type="date" value={f.date_from} onChange={(v) => setF((x) => ({ ...x, date_from: v, date_to: x.date_to < v ? v : x.date_to }))} />
          <TextInput label="Hasta" type="date" value={f.date_to} onChange={set('date_to')} error={f.date_to < f.date_from ? 'Debe ser igual o posterior a «Desde»' : closed ? `${f.date_to.slice(0, 4)} ya está cerrado` : undefined} />
          <Select label="Jornada" value={f.jornada} onChange={set('jornada')} options={SUSPENSION_JORNADAS} />
        </div>
        <TextInput label="Motivo" value={f.reason} onChange={set('reason')} placeholder="Ej.: salida pedagógica, jornada de reflexión" />
        {ciclos.map((ciclo) => {
          const ids = active.filter((c) => (str(c.ciclo) || 'Otros') === ciclo).map((c) => c.id);
          const all = ids.every((id) => f.courses.includes(id));
          return (
            <fieldset key={ciclo} className="chips">
              <legend>
                {ciclo}{' '}
                <button type="button" className="link" onClick={() => toggleMany(ids, !all)}>
                  {all ? 'Quitar todos' : 'Todos'}
                </button>
              </legend>
              {active
                .filter((c) => ids.includes(c.id))
                .map((c) => (
                  <Check key={c.id} label={str(c.name) || c.id} checked={f.courses.includes(c.id)} onChange={(v) => toggleMany([c.id], v)} />
                ))}
            </fieldset>
          );
        })}
        {active.length === 0 ? <Empty>No hay cursos cargados.</Empty> : null}
        <div className="row end">
          {record ? (
            <button className="danger ghost" onClick={remove}>
              Eliminar
            </button>
          ) : null}
          <button onClick={save} disabled={!valid}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}
