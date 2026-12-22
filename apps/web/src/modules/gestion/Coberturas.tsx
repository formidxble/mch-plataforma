/** Coberturas del día (gestión): ausencias vigentes, bloques cubiertos y registro directo de licencias. */
import { useState } from 'react';
import { addDays, formatDate, todayIso } from '../../lib/dates';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Card, Empty, Modal, Page, Select, Status, TextArea, TextInput } from '../../ui/kit';
import { activeOn, coveragesOf, kindLabel, LEAVE_KINDS, workdays } from './common';
import { CoveragePicker, type Assignment } from './CoveragePicker';

export function Coberturas() {
  const [date, setDate] = useState(todayIso());
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  const core = useTables(['users']);
  const g = useTables(['absences']);
  const users = byId(core.data.users ?? []);
  const list = activeOn(g.data.absences ?? [], date);

  return (
    <Page
      title="Coberturas"
      subtitle={formatDate(date, true)}
      actions={
        <div className="row">
          <button className="ghost" onClick={() => setDate(addDays(date, -1))} aria-label="Día anterior">
            ‹
          </button>
          <TextInput label="Fecha" type="date" value={date} onChange={setDate} />
          <button className="ghost" onClick={() => setDate(addDays(date, 1))} aria-label="Día siguiente">
            ›
          </button>
          <button onClick={() => setEditing('new')}>Registrar ausencia</button>
        </div>
      }
    >
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      {list.length === 0 ? <Empty>No hay ausencias registradas para este día.</Empty> : null}
      <div className="grid two">
        {list.map((a) => {
          const cov = coveragesOf(a).filter((c) => !c.date || c.date === date);
          return (
            <Card
              key={a.id}
              title={personName(users.get(str(a.user_id)))}
              actions={
                <button className="ghost" onClick={() => setEditing(a)}>
                  Editar
                </button>
              }
            >
              <p>
                <Badge>{kindLabel(a.kind)}</Badge> {formatDate(a.date_from)}
                {a.date_to && a.date_to !== a.date_from ? ` – ${formatDate(a.date_to)}` : ''}
              </p>
              {a.replacement_mode === 'full_period' ? <p>Reemplazo: {personName(users.get(str(a.replacement_user_id)))}</p> : null}
              {a.replacement_mode === 'blocks' ? (
                cov.length ? (
                  <ul className="plain">
                    {cov.map((c, i) => (
                      <li key={i}>
                        {c.start}–{c.end}: {c.user_id ? personName(users.get(c.user_id)) : <Badge tone="danger">sin cubrir</Badge>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Badge tone="warn">Sin coberturas asignadas</Badge>
                )
              ) : null}
              {a.note ? <p className="muted small">{str(a.note)}</p> : null}
            </Card>
          );
        })}
      </div>
      {editing ? <AbsenceEditor record={editing === 'new' ? null : editing} users={core.data.users ?? []} defaultDate={date} onClose={() => setEditing(null)} /> : null}
    </Page>
  );
}

function AbsenceEditor({ record, users, defaultDate, onClose }: { record: Rec | null; users: Rec[]; defaultDate: string; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({
    user_id: str(record?.user_id),
    date_from: str(record?.date_from) || defaultDate,
    date_to: str(record?.date_to) || defaultDate,
    kind: str(record?.kind) || 'licencia',
    note: str(record?.note),
    replacement_mode: str(record?.replacement_mode) || 'blocks',
    replacement_user_id: str(record?.replacement_user_id),
  });
  const [assign, setAssign] = useState<Assignment[]>(coveragesOf(record ?? ({} as Rec)).map((c) => ({ date: c.date, block_id: c.block_id, start: c.start, end: c.end, user_id: c.user_id })));
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const active = users.filter((u) => u.status === 'active');

  const save = async () => {
    if (!f.user_id || !f.date_from) return;
    const prev = new Map(coveragesOf(record ?? ({} as Rec)).map((c) => [`${c.date}|${c.block_id}`, c.material ?? null]));
    const block_coverages = f.replacement_mode === 'blocks' ? assign.map((a) => ({ ...a, material: prev.get(`${a.date}|${a.block_id}`) ?? null })) : [];
    const ok = await run(
      () => sync.mutate([{ table: 'absences', op: 'upsert', id: record?.id ?? newId('abs_'), expectedRev: record?.rev ?? 0, data: { ...(record ?? {}), ...f, date_to: f.date_to || f.date_from, block_coverages } }]),
      'Ausencia guardada.',
    );
    if (ok) onClose();
  };

  return (
    <Modal title={record ? 'Editar ausencia' : 'Registrar ausencia'} onClose={onClose} wide>
      <div className="form">
        <Select label="Funcionario" value={f.user_id} onChange={set('user_id')} placeholder="Elegir…" options={active.map((u) => ({ value: u.id, label: personName(u) }))} />
        <div className="row wrap">
          <TextInput label="Desde" type="date" value={f.date_from} onChange={set('date_from')} />
          <TextInput label="Hasta" type="date" value={f.date_to} onChange={set('date_to')} />
          <Select label="Tipo" value={f.kind} onChange={set('kind')} options={LEAVE_KINDS} />
        </div>
        <TextArea label="Nota interna (solo gestión y la persona)" value={f.note} onChange={set('note')} rows={2} />
        <Select
          label="Reemplazo"
          value={f.replacement_mode}
          onChange={set('replacement_mode')}
          options={[
            { value: 'blocks', label: 'Cobertura por bloques' },
            { value: 'full_period', label: 'Un reemplazo para todo el periodo' },
            { value: 'none', label: 'Sin reemplazo' },
          ]}
        />
        {f.replacement_mode === 'full_period' ? <Select label="Reemplazante" value={f.replacement_user_id} onChange={set('replacement_user_id')} placeholder="Elegir…" options={active.filter((u) => u.id !== f.user_id).map((u) => ({ value: u.id, label: personName(u) }))} /> : null}
        {f.replacement_mode === 'blocks' && f.user_id ? <CoveragePicker userId={f.user_id} dates={workdays(f.date_from, f.date_to)} value={assign} onChange={setAssign} /> : null}
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={save} disabled={!f.user_id}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}
