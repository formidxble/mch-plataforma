/**
 * Espacios, como en la plataforma publicada: dependencias agrupadas por edificio con su ocupación semanal por
 * bloque, ficha con la grilla de la semana y reservas. Administración edita la ficha y el orden del recorrido.
 */
import { ArrowDown, ArrowUp, ArrowUpRight, Check, LayoutGrid, MapPin, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isClosedDate } from '../../lib/anios';
import { BLOQUES, toMin } from '../../lib/cobertura';
import { formatDate, todayIso } from '../../lib/dates';
import { buildingLabel, buildingsOf, bySpaceOrder, DIAS, occupancy, occupancyPct, occupancyTone, ownFields, type SpaceData, weekOf } from '../../lib/horarios';
import { can } from '../../lib/nav';
import { dayMonth } from '../../lib/semanas';
import { newId, type Rec } from '../../lib/sync';
import { useSelectedDay } from '../../lib/vista';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Check as CheckBox, Modal, Select, Status, TextInput } from '../../ui/kit';
import { shortName } from '../../lib/semana';
import { PHead, Pill } from './PHead';

const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) => toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end);

const TABLES = ['space_bookings', 'schedule_blocks', 'weekly_matrix', 'calendar_events'];

export function Espacios() {
  const { user, sync, run } = useApp();
  const core = useTables(['spaces', 'users', 'courses']);
  const [date] = useSelectedDay();
  const g = useBooks(TABLES, weekOf(date));
  const spaces = (core.data.spaces ?? []).filter((x) => !x.deleted_at);
  const buildings = buildingsOf(spaces).filter(([k], i) => i < 4 || spaces.some((x) => str(x.edificio) === k));
  const [building, setBuilding] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('mch:esp-edif');
    } catch {
      return null;
    }
  });
  const current = building !== null && buildings.some(([k]) => k === building) ? building : (buildings.find(([k]) => spaces.some((x) => str(x.edificio) === k))?.[0] ?? buildings[0]?.[0] ?? '');
  const pick = (k: string) => {
    setBuilding(k);
    try {
      sessionStorage.setItem('mch:esp-edif', k);
    } catch {
      /* sin sessionStorage */
    }
  };
  const [ordering, setOrdering] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  const admin = can(user, 'core.admin');
  const monday = weekOf(date)[0]!;
  const data: SpaceData = useMemo(
    () => ({ blocks: g.data.schedule_blocks ?? [], courses: core.data.courses ?? [], users: core.data.users ?? [], matrix: (g.data.weekly_matrix ?? []).filter((m) => !m.deleted_at), bookings: g.data.space_bookings ?? [], events: g.data.calendar_events ?? [] }),
    [core.data, g.data],
  );
  const users = byId(core.data.users ?? []);
  const list = spaces.filter((x) => str(x.edificio) === current).sort(bySpaceOrder);

  const move = (s: Rec, dir: -1 | 1) => {
    const i = list.indexOf(s);
    const other = list[i + dir];
    if (!other) return;
    const order = list.map((x) => x.id);
    order[i] = other.id;
    order[i + dir] = s.id;
    const ops = order
      .map((id, n) => ({ r: list.find((x) => x.id === id)!, n: n + 1 }))
      .filter(({ r, n }) => Number(r.orden) !== n)
      .map(({ r, n }) => ({ table: 'spaces', op: 'upsert' as const, id: r.id, expectedRev: r.rev, data: { ...ownFields(r), orden: n } }));
    if (ops.length) void run(() => sync.mutate(ops), 'Orden guardado.');
  };

  return (
    <section className="page org">
      <PHead
        title="Espacios"
        sub={ordering && admin ? 'Ordena los espacios como se recorren en el edificio' : 'Capacidad, encargado y ocupación por bloque de cada dependencia'}
        actions={
          admin ? (
            <>
              <button className={ordering ? 'btn sm dark' : 'btn sm'} onClick={() => setOrdering(!ordering)}>
                {ordering ? <Check size={15} aria-hidden="true" /> : <LayoutGrid size={15} aria-hidden="true" />} {ordering ? 'Listo' : 'Ordenar'}
              </button>
              <button className="btn sm dark" onClick={() => setEditing('new')}>
                <Plus size={15} aria-hidden="true" /> Espacio
              </button>
            </>
          ) : null
        }
      />
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      <div className="pills scroll" role="group" aria-label="Edificio">
        {buildings.map(([k, label]) => (
          <Pill key={k} on={k === current} onClick={() => pick(k)} count={spaces.filter((x) => str(x.edificio) === k).length}>
            {label}
          </Pill>
        ))}
      </div>
      {ordering && admin ? (
        <div className="card nopad">
          <p className="muted sm esp-ord-ayuda">Usa las flechas para dejar los espacios en el orden del recorrido: por piso, pasillo o ala.</p>
          <ol className="esp-ord">
            {list.map((s, i) => (
              <li key={s.id}>
                <b>{i + 1}</b>
                <span className="grow">
                  <strong>{str(s.name)}</strong>
                  <span className="muted sm">{str(s.ubicacion)}</span>
                </span>
                <button className="ibtn-sm" aria-label={`Subir ${str(s.name)}`} disabled={!i} onClick={() => move(s, -1)}>
                  <ArrowUp size={15} aria-hidden="true" />
                </button>
                <button className="ibtn-sm" aria-label={`Bajar ${str(s.name)}`} disabled={i === list.length - 1} onClick={() => move(s, 1)}>
                  <ArrowDown size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        </div>
      ) : !g.ready ? null : (
        <div className="esp-grid">
          {list.map((s) => {
            const n = occupancy(s.id, data, monday).size;
            const p = occupancyPct(n);
            const tone = occupancyTone(p);
            const foot = [str(s.ubicacion), s.capacidad ? `Capacidad ${str(s.capacidad)}` : '', shortName(users.get(str(s.encargado_id))) || 'Sin encargado'].filter(Boolean).join(' · ');
            return (
              <button key={s.id} className="card esp" onClick={() => setOpen(s.id)} aria-label={`${str(s.name)}: ${p}% de ocupación`}>
                <div className="kh">
                  <span className={`esp-av ${tone}`} aria-hidden="true">
                    <MapPin size={18} />
                  </span>
                  <span className="esp-n">{str(s.name)}</span>
                  <span className="esp-go" aria-hidden="true">
                    <ArrowUpRight size={16} />
                  </span>
                </div>
                <div className="big">
                  {p}%<sup>{n} bloques/sem.</sup>
                </div>
                <div className="bar">
                  <i className={tone} style={{ width: `${Math.max(p, 2)}%` }} />
                </div>
                <div className="kf">{foot}</div>
              </button>
            );
          })}
          {list.length === 0 ? <p className="muted">No hay espacios en este edificio.</p> : null}
        </div>
      )}
      {open ? <SpaceSheet space={spaces.find((x) => x.id === open)!} data={data} monday={monday} date={date} onEdit={(r) => setEditing(r)} onClose={() => setOpen(null)} /> : null}
      {editing ? <SpaceEditor record={editing === 'new' ? null : editing} building={current} users={core.data.users ?? []} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}

function SpaceSheet({ space, data, monday, date, onEdit, onClose }: { space: Rec; data: SpaceData; monday: string; date: string; onEdit: (r: Rec) => void; onClose: () => void }) {
  const { user, info, sync, run } = useApp();
  const [booking, setBooking] = useState(false);
  const occ = occupancy(space.id, data, monday);
  const days = weekOf(monday);
  const users = byId(data.users);
  const courses = byId(data.courses);
  const week = data.bookings.filter((b) => b.space_id === space.id && days.includes(str(b.date))).sort((a, b) => `${str(a.date)}${str(a.start)}`.localeCompare(`${str(b.date)}${str(b.start)}`));
  const rows = BLOQUES.filter((r) => (r.code !== 'M8' && r.code !== 'T7') || [1, 2, 3, 4, 5].some((d) => occ.has(`${r.code}|${d}`)));
  const gestion = can(user, 'core.gestion_edit');
  const cancel = (b: Rec) => window.confirm('¿Cancelar la reserva?') && void run(() => sync.mutate([{ table: 'space_bookings', op: 'delete', id: b.id, expectedRev: b.rev }]), 'Reserva cancelada.');
  return (
    <Modal title={str(space.name)} onClose={onClose} wide>
      <div className="org">
        <div className="sel flat">
          <div className="stat">
            <b>{str(space.capacidad) || '—'}</b>
            <small>capacidad</small>
          </div>
          <div className="stat grow2">
            <b>{shortName(users.get(str(space.encargado_id))) || '—'}</b>
            <small>encargado/a</small>
          </div>
          <div className="stat grow2">
            <b className="sm">{buildingLabel(space.edificio)}</b>
            <small>{str(space.tipo)}</small>
          </div>
        </div>
        {week.length ? (
          <>
            <h4>Reservas esta semana</h4>
            <ul className="esp-res">
              {week.map((b) => (
                <li key={b.id}>
                  <span>
                    <b>
                      {DIAS[days.indexOf(str(b.date)) + 1]} {dayMonth(str(b.date))} · {str(b.start)}–{str(b.end)}
                    </b>{' '}
                    {[str(courses.get(str(b.course_id))?.name), str(b.group), str(b.activity)].filter(Boolean).join(' · ')} <span className="muted sm">{shortName(users.get(str(b.user_id)))}</span>
                  </span>
                  {(b.user_id === user.id || gestion) && !isClosedDate(str(b.date), info.activeYear) ? (
                    <button className="btn sm" onClick={() => cancel(b)}>
                      Cancelar
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <h4>Ocupación fija semanal</h4>
        <div className="scrollx">
          <div className="hg sm" role="table" aria-label="Ocupación semanal">
            <div className="hg-c" />
            {days.map((d, i) => (
              <div key={d} className="hg-d" role="columnheader">
                <b>{DIAS[i + 1]!.slice(0, 3)}</b>
              </div>
            ))}
            {rows.map((r) => (
              <div key={r.code} className="hg-row" role="row">
                <div className="hg-b" role="rowheader">
                  <b>{r.code}</b>
                  <small>{r.start}</small>
                </div>
                {days.map((_, i) => (
                  <div key={i} className="hg-cell" role="cell">
                    {(occ.get(`${r.code}|${i + 1}`) ?? []).map((x) => (
                      <div key={x.txt} className={`hb ${x.cls}`}>
                        <small>{x.txt}</small>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="row end">
          {can(user, 'core.admin') ? (
            <button className="btn" onClick={() => onEdit(space)}>
              Editar ficha
            </button>
          ) : null}
          <button className="btn dark" onClick={() => setBooking(true)}>
            <Plus size={15} aria-hidden="true" /> Reservar
          </button>
        </div>
      </div>
      {booking ? <BookingForm spaceId={space.id} date={date} bookings={data.bookings} courses={data.courses} onClose={() => setBooking(false)} /> : null}
    </Modal>
  );
}

function BookingForm({ spaceId, date, bookings, courses, onClose }: { spaceId: string; date: string; bookings: Rec[]; courses: Rec[]; onClose: () => void }) {
  const { user, info, sync, run } = useApp();
  const first = date < todayIso() ? todayIso() : date;
  const [f, setF] = useState({ date: isClosedDate(first, info.activeYear) ? `${info.activeYear}-01-01` : first, start: '08:00', end: '09:30', course_id: '', activity: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const clash = bookings.find((b) => b.space_id === spaceId && b.date === f.date && overlaps(f, { start: str(b.start), end: str(b.end) }));
  const closed = isClosedDate(f.date, info.activeYear);
  const valid = toMin(f.start) < toMin(f.end) && !clash && !closed;
  const save = async () => {
    if (!valid) return;
    const ok = await run(() => sync.mutate([{ table: 'space_bookings', op: 'upsert', id: newId('res_'), expectedRev: 0, data: { ...f, space_id: spaceId, user_id: user.id } }]), 'Reserva registrada.');
    if (ok) onClose();
  };
  return (
    <Modal title="Reservar espacio" onClose={onClose}>
      <div className="form">
        <TextInput label="Fecha" type="date" value={f.date} onChange={set('date')} hint={formatDate(f.date, true)} error={closed ? `${f.date.slice(0, 4)} ya está cerrado` : undefined} />
        <div className="row">
          <TextInput label="Inicio" type="time" value={f.start} onChange={set('start')} />
          <TextInput label="Término" type="time" value={f.end} onChange={set('end')} error={toMin(f.start) >= toMin(f.end) ? 'Debe ser posterior' : undefined} />
        </div>
        {clash ? (
          <div className="alert warn">
            Se cruza con otra reserva ({str(clash.start)}–{str(clash.end)}).
          </div>
        ) : null}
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

function SpaceEditor({ record, building, users, onClose }: { record: Rec | null; building: string; users: Rec[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({
    name: str(record?.name),
    edificio: str(record?.edificio) || building,
    ubicacion: str(record?.ubicacion),
    orden: str(record?.orden),
    tipo: str(record?.tipo),
    capacidad: str(record?.capacidad),
    encargado_id: str(record?.encargado_id),
    reservable: record ? record.reservable === true || record.reservable === 'true' : true,
  });
  const [tried, setTried] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setTried(true);
    if (!f.name.trim()) return;
    const data = { ...(record ? ownFields(record) : {}), ...f, name: f.name.trim(), orden: f.orden === '' ? '' : Number(f.orden), capacidad: f.capacidad === '' ? '' : Number(f.capacidad) };
    const ok = await run(() => sync.mutate([{ table: 'spaces', op: 'upsert', id: record?.id ?? newId('spc_'), expectedRev: record?.rev ?? 0, data }]), 'Espacio guardado.');
    if (ok) onClose();
  };
  return (
    <Modal title={record ? `Editar ${str(record.name)}` : 'Nuevo espacio'} onClose={onClose}>
      <div className="form">
        <TextInput label="Nombre del espacio" value={f.name} onChange={set('name')} error={tried && !f.name.trim() ? 'Obligatorio' : undefined} />
        <Select label="Edificio / sector" value={f.edificio} onChange={set('edificio')} options={buildingsOf([]).map(([value, label]) => ({ value, label }))} />
        <div className="row">
          <TextInput label="Ubicación" value={f.ubicacion} onChange={set('ubicacion')} placeholder="Ej.: 2° piso, pasillo norte" />
          <TextInput label="Orden en el edificio" type="number" value={f.orden} onChange={set('orden')} />
        </div>
        <div className="row">
          <TextInput label="Tipo" value={f.tipo} onChange={set('tipo')} />
          <TextInput label="Capacidad máxima" type="number" value={f.capacidad} onChange={set('capacidad')} />
        </div>
        <Select label="Funcionario/a responsable" value={f.encargado_id} onChange={set('encargado_id')} placeholder="— Sin encargado —" options={users.filter((u) => u.status !== 'inactive').map((u) => ({ value: u.id, label: shortName(u) }))} />
        <CheckBox label="Los docentes pueden pedir este espacio" checked={f.reservable} onChange={(v) => setF((x) => ({ ...x, reservable: v }))} />
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={save}>Guardar</button>
        </div>
      </div>
    </Modal>
  );
}
