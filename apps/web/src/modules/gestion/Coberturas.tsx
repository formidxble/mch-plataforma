/** Coberturas del día (gestión): ausencias vigentes, bloques cubiertos y registro directo de licencias. */
import { useState } from 'react';
import { addDays, formatDate, todayIso } from '../../lib/dates';
import type { Rec } from '../../lib/sync';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, personName, str, useTables } from '../../ui/context';
import { Badge, Card, Empty, Page, Status, TextInput } from '../../ui/kit';
import { activeOn, coveragesOf, kindLabel } from './common';
import { AbsenceEditor } from './Ausencia';

export function Coberturas() {
  const [date, setDate] = useState(todayIso());
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  const core = useTables(['users']);
  const g = useBooks(['absences'], [date]);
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
      <YearNotice g={g} />
      {g.ready && list.length === 0 ? <Empty>No hay ausencias registradas para este día.</Empty> : null}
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

export { AbsenceEditor };
