import { useState } from 'react';
import { addDays, formatDate, todayIso } from '../../lib/dates';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Card, Empty, Modal, Page, Select, Status, TextInput } from '../../ui/kit';

const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) => a.start < b.end && b.start < a.end;

export function Espacios() {
  const { user, sync, run } = useApp();
  const [date, setDate] = useState(todayIso());
  const [booking, setBooking] = useState<string | null>(null);
  const core = useTables(['spaces', 'users', 'courses']);
  const g = useTables(['space_bookings']);
  const users = byId(core.data.users ?? []);
  const courses = byId(core.data.courses ?? []);
  const spaces = (core.data.spaces ?? []).filter((s) => s.reservable !== false && s.reservable !== 'false').sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0));
  const day = (g.data.space_bookings ?? []).filter((b) => b.date === date);
  const gestion = can(user, 'core.gestion_edit');

  const cancel = (b: Rec) => window.confirm('¿Cancelar la reserva?') && void run(() => sync.mutate([{ table: 'space_bookings', op: 'delete', id: b.id, expectedRev: b.rev }]), 'Reserva cancelada.');

  return (
    <Page
      title="Espacios"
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
        </div>
      }
    >
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      {spaces.length === 0 ? <Empty>No hay espacios reservables configurados.</Empty> : null}
      <div className="grid three">
        {spaces.map((s) => {
          const list = day.filter((b) => b.space_id === s.id).sort((a, b) => str(a.start).localeCompare(str(b.start)));
          return (
            <Card key={s.id} title={str(s.name) || s.id} actions={<button onClick={() => setBooking(s.id)}>Reservar</button>}>
              <p className="muted small">
                {str(s.tipo)} {s.capacidad ? `· ${str(s.capacidad)} personas` : ''} {s.edificio ? `· ${str(s.edificio)}` : ''}
              </p>
              {list.length === 0 ? <Empty>Libre todo el día.</Empty> : null}
              <ul className="plain">
                {list.map((b) => (
                  <li key={b.id} className="row between">
                    <span>
                      <strong>
                        {str(b.start)}–{str(b.end)}
                      </strong>{' '}
                      {personName(users.get(str(b.user_id)))} {str(courses.get(str(b.course_id))?.name)} <span className="muted small">{str(b.activity)}</span>
                    </span>
                    {b.user_id === user.id || gestion ? (
                      <button className="ghost danger small" onClick={() => cancel(b)}>
                        Cancelar
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
      {booking ? <BookingForm spaceId={booking} date={date} existing={day.filter((b) => b.space_id === booking)} courses={core.data.courses ?? []} onClose={() => setBooking(null)} /> : null}
    </Page>
  );
}

function BookingForm({ spaceId, date, existing, courses, onClose }: { spaceId: string; date: string; existing: Rec[]; courses: Rec[]; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const [f, setF] = useState({ start: '08:00', end: '09:30', course_id: '', activity: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const clash = existing.find((b) => overlaps(f, { start: str(b.start), end: str(b.end) }));
  const valid = f.start < f.end && !clash;
  const save = async () => {
    if (!valid) return;
    const ok = await run(() => sync.mutate([{ table: 'space_bookings', op: 'upsert', id: newId('res_'), expectedRev: 0, data: { ...f, date, space_id: spaceId, user_id: user.id } }]), 'Reserva registrada.');
    if (ok) onClose();
  };
  return (
    <Modal title="Reservar espacio" onClose={onClose}>
      <div className="form">
        <div className="row">
          <TextInput label="Inicio" type="time" value={f.start} onChange={set('start')} />
          <TextInput label="Término" type="time" value={f.end} onChange={set('end')} error={f.start >= f.end ? 'Debe ser posterior' : undefined} />
        </div>
        {clash ? <div className="alert warn">Se cruza con otra reserva ({str(clash.start)}–{str(clash.end)}).</div> : null}
        <Select label="Curso (opcional)" value={f.course_id} onChange={set('course_id')} placeholder="—" options={courses.map((c) => ({ value: c.id, label: str(c.name) || c.id }))} />
        <TextInput label="Actividad" value={f.activity} onChange={set('activity')} />
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={save} disabled={!valid}>
            Reservar
          </button>
        </div>
      </div>
    </Modal>
  );
}
