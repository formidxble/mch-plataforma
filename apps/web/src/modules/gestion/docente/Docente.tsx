/**
 * Perfil docente de Actividades (portal docente de la plataforma publicada): inicio y pendientes, mi día, mi semana,
 * pedir espacio y solicitar permiso con el material para los reemplazos. UTP lo ve como «vista previa» de cualquier
 * funcionario con «Ver como».
 */
import { BookOpen, Check, MapPin, User } from 'lucide-react';
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { isClosedDate, isDay } from '../../../lib/anios';
import { absenceOn, BLOQUES, coverOf, inJornada, suspensionFor, toMin } from '../../../lib/cobertura';
import { addDays, isoWeekday, longDate, sameWeekday, todayIso } from '../../../lib/dates';
import { itemText, parseDetail, SECTION_CLASS, sectionRank, startMinutes } from '../../../lib/detalle';
import { birthdaysBetween } from '../../../lib/gestionDiaria';
import { blockKind, buildingLabel, bySpaceOrder, cellsOf, DIAS, dayUses, mergeBlocks, myCourses, rowsFor, selectionRange, slotsOf, spaceOfBlock, weekLabel, weekOf, weekRange } from '../../../lib/horarios';
import { isOpen } from '../../../lib/libroDiario';
import { can, canAny } from '../../../lib/nav';
import { dayMonth } from '../../../lib/semanas';
import { newId, type Rec } from '../../../lib/sync';
import { useSelectedDay, useViewProfile } from '../../../lib/vista';
import { useBooks, YearNotice } from '../../../ui/books';
import { byId, str, studentName, useApp, useTables } from '../../../ui/context';
import { Status } from '../../../ui/kit';
import { navigate } from '../../../ui/router';
import { DayBar, nextWorkday, stepWorkday } from '../DayBar';
import { shortName } from '../../../lib/semana';
import { DateNav, PHead } from '../PHead';
import { workdays } from '../common';
import './docente.css';

// ---------- quién soy (o a quién ve UTP) ----------

const VER_COMO = 'mch:ver-como';
let verComo = (() => {
  try {
    return sessionStorage.getItem(VER_COMO) ?? '';
  } catch {
    return '';
  }
})();
const listeners = new Set<() => void>();
export function setVerComo(id: string) {
  verComo = id;
  try {
    sessionStorage.setItem(VER_COMO, id);
  } catch {
    /* sin sessionStorage */
  }
  for (const l of listeners) l();
}

/** Funcionario cuya vista se muestra: el propio o, para UTP, el elegido en «Ver como». */
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => verComo;

export function useMe(): { me: string; preview: boolean } {
  const { user } = useApp();
  const verComo = useSyncExternalStore(subscribe, snapshot, snapshot);
  const preview = can(user, 'core.gestion_edit');
  return { me: preview ? verComo || user.id : user.id, preview };
}

/** Tarjeta «Vista previa · Ver como» (solo UTP). */
function VerComo({ users }: { users: Rec[] }) {
  const { me, preview } = useMe();
  const [, setProfile] = useViewProfile();
  if (!preview) return null;
  const list = users.filter((u) => u.status !== 'inactive').sort((a, b) => shortName(a).localeCompare(shortName(b), 'es'));
  return (
    <div className="card dc-prev">
      <span className="tag blue">Vista previa</span>
      <label className="fld grow">
        <span>Ver como</span>
        <select value={me} onChange={(e) => setVerComo(e.target.value)}>
          {list.map((u) => (
            <option key={u.id} value={u.id}>
              {shortName(u)}
            </option>
          ))}
        </select>
      </label>
      <button
        className="btn"
        onClick={() => {
          setProfile('utp');
          navigate('/hoy');
        }}
      >
        Volver a la gestión
      </button>
    </div>
  );
}

const CORE = ['users', 'courses', 'spaces'];
const GESTION = ['schedule_blocks', 'calendar_events', 'absences', 'class_suspensions', 'space_bookings', 'leave_requests', 'school_weeks', 'weekly_matrix'];

/** Datos de las fechas que se miran: cada día sale del libro de su año (ver `useBooks`). */
function useDocenteData(dates: string[]) {
  const core = useTables(CORE);
  const g = useBooks(GESTION, dates);
  return {
    g,
    ready: g.ready,
    active: g.active,
    loading: core.loading || g.loading,
    error: core.error ?? g.error,
    refresh: () => void g.refresh(),
    users: core.data.users ?? [],
    courses: core.data.courses ?? [],
    spaces: core.data.spaces ?? [],
    blocks: g.data.schedule_blocks ?? [],
    events: g.data.calendar_events ?? [],
    absences: g.data.absences ?? [],
    suspensions: g.data.class_suspensions ?? [],
    bookings: g.data.space_bookings ?? [],
    requests: g.data.leave_requests ?? [],
    weeks: g.data.school_weeks ?? [],
    matrix: (g.data.weekly_matrix ?? []).filter((m) => !m.deleted_at),
  };
}
type DocData = ReturnType<typeof useDocenteData>;

/** Ids cuyo horario se muestra: el propio y el del titular a quien reemplaza. */
function idsFor(me: string, user: { id: string; replacesUserId: string | null }): string[] {
  return me === user.id && user.replacesUserId ? [me, user.replacesUserId] : [me];
}

// ---------- actividades ----------

/** Actividad del calendario en la lista del docente: hora, título, lugar y detalle por hora. */
function DocEvent({ e, mine, spaces }: { e: Rec; mine?: boolean; spaces: Map<string, Rec> }) {
  const items = parseDetail(e.detail_lines);
  const time = str(e.time).replace('-', '–');
  const place = !items.length ? str(spaces.get(str(e.space_id))?.name) : '';
  return (
    <li className={`ev ${SECTION_CLASS[str(e.section)] ?? 'k-est'} ${mine ? 'mia' : ''}`}>
      {time ? <b>{time}</b> : null} {str(e.title)}
      {mine ? <span className="tag blue">tus cursos</span> : null}
      {place ? <small>{place}</small> : null}
      {items.length ? (
        <div className="det">
          {items.map((i, n) =>
            'sub' in i ? (
              <div key={n} className="gsub">
                {i.sub}
              </div>
            ) : (
              <div key={n} className="gl">
                {i.hora ? <b>{i.hora}</b> : null} {itemText(i)}
              </div>
            ),
          )}
        </div>
      ) : null}
    </li>
  );
}

const byEventOrder = (a: Rec, b: Rec) => sectionRank(a.section) - sectionRank(b.section) || startMinutes(a) - startMinutes(b);

// ---------- inicio y pendientes ----------

export function InicioDocente() {
  const { user } = useApp();
  const { me } = useMe();
  const core = useTables(['users']);
  const canLibro = canAny(user, ['libro.view_fichas']);
  const libro = useTables(['agreements'], { enabled: canLibro });
  const studentsT = useTables(['students'], { enabled: canLibro });
  const students = byId(studentsT.data.students ?? []);
  const today = todayIso();
  const pending = (libro.data.agreements ?? []).filter((a) => isOpen(a) && a.kind !== 'entrevista' && str(a.responsible_id) === me).sort((a, b) => (str(a.due_date) || '9999').localeCompare(str(b.due_date) || '9999'));
  const late = pending.filter((a) => str(a.due_date) && str(a.due_date) < today).length;
  return (
    <section className="page org docente">
      <PHead
        title="Inicio y pendientes"
        sub="Libro de Clases · acuerdos y registros recientes"
        actions={
          <a className="btn dark sm" href="#/libro">
            <BookOpen size={15} aria-hidden="true" /> Abrir Libro de Clases
          </a>
        }
      />
      <VerComo users={core.data.users ?? []} />
      {canLibro ? (
        <div className="dc-grid">
          <div className="card g-card">
            <div className="g-ch">
              <h3>Acuerdos pendientes</h3>
              <span className={pending.length ? 'tag amber' : 'tag green'}>{pending.length}</span>
            </div>
            {late ? <p className="dc-late">{late} con plazo vencido</p> : null}
            {pending.length ? (
              <ul className="dc-tray-list">
                {pending.slice(0, 12).map((a) => (
                  <li key={a.id} className={str(a.due_date) && str(a.due_date) < today ? 'dc-tray-it is-venc' : 'dc-tray-it'}>
                    <div>{str(a.text)}</div>
                    <small className="muted">
                      {a.scope_type === 'student' ? studentName(students.get(str(a.scope_id))) || 'Estudiante' : 'Curso'}
                      {a.due_date ? ` · plazo ${dayMonth(str(a.due_date))}` : ''}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted sm">No tienes acuerdos pendientes.</p>
            )}
          </div>
          <div className="card g-card">
            <div className="g-ch">
              <h3>Accesos rápidos</h3>
            </div>
            <div className="row wrap">
              <a className="btn sm" href="#/hoy">
                Mi día
              </a>
              <a className="btn sm" href="#/pedir-espacio">
                <MapPin size={15} aria-hidden="true" /> Pedir espacio
              </a>
              <a className="btn sm dark" href="#/cursos">
                <BookOpen size={15} aria-hidden="true" /> Cursos
              </a>
            </div>
          </div>
        </div>
      ) : (
        <div className="card empty-card">
          <h2>Pendientes de Libro de Clases</h2>
          <p>Los acuerdos y registros de tus cursos están en Libro de Clases.</p>
          <a className="btn dark" href="#/libro">
            Ir a Libro de Clases
          </a>
        </div>
      )}
    </section>
  );
}

// ---------- mi día ----------

export function MiDia({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const { user } = useApp();
  const { me } = useMe();
  const d = useDocenteData([date]);
  const users = byId(d.users);
  const courses = byId(d.courses);
  const spaces = byId(d.spaces);
  const person = users.get(me);
  const wd = isoWeekday(date);
  const mine = myCourses(d.blocks, d.courses, me);
  const blocks = mergeBlocks(d.blocks.filter((b) => idsFor(me, user).includes(str(b.user_id)) && sameWeekday(b.day, date) && b.type !== 'colacion'));
  const bookings = d.bookings.filter((r) => r.date === date && r.user_id === me).sort((a, b) => toMin(a.start) - toMin(b.start));
  const covers = d.absences
    .filter((a) => absenceOn(a, date))
    .flatMap((a) =>
      d.blocks
        .filter((b) => b.user_id === a.user_id && sameWeekday(b.day, date) && b.type === 'clase' && inJornada(a.jornada, b.start, b.end))
        .map((b) => ({ a, b, c: coverOf(a, date, b) }))
        .filter((x) => x.c?.user_id === me),
    )
    .sort((x, y) => toMin(x.b.start) - toMin(y.b.start));
  const susp = d.suspensions.filter((x) => absenceOn(x, date) && (Array.isArray(x.courses) ? (x.courses as string[]) : []).some((c) => mine.includes(c)));
  const events = d.events.filter((e) => e.date === date);
  const mineEv = (e: Rec) => Array.isArray(e.courses) && (e.courses as string[]).some((c) => mine.includes(c));
  const list = [...events].sort((a, b) => Number(mineEv(b)) - Number(mineEv(a)) || byEventOrder(a, b));
  const bdays = birthdaysBetween(d.users, date, date);
  const today = todayIso();
  const recent = d.requests.filter((r) => r.user_id === me && (r.status === 'pendiente' || str(r.date_from) >= addDays(today, -7)));

  return (
    <section className="page org docente">
      <DayBar date={date} onChange={setDate} weeks={d.weeks} />
      <PHead
        title={date === today ? 'Mi día' : DIAS[wd] || 'Fin de semana'}
        sub={`${longDate(date)}${person ? ` · ${shortName(person)}` : ''}`}
        actions={<DateNav label={date === today ? 'Hoy' : 'Ir a hoy'} prevLabel="Día anterior" nextLabel="Día siguiente" onPrev={() => setDate(stepWorkday(date, -1))} onNext={() => setDate(stepWorkday(date, 1))} onToday={() => setDate(nextWorkday())} />}
      />
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <YearNotice g={d.g} />
      <VerComo users={d.users} />
      {wd > 5 ? (
        <div className="card empty-card">
          <p>Fin de semana.</p>
        </div>
      ) : !d.ready ? null : (
        <>
          {susp.length ? (
            <div className="alert info">
              <b>Sin clases hoy:</b>{' '}
              {susp
                .map((x) => {
                  const ids = (x.courses as string[]).filter((c) => mine.includes(c));
                  return `${ids.map((c) => str(courses.get(c)?.name) || c).join(', ')}${x.reason ? ` (${str(x.reason)})` : ''}`;
                })
                .join(' · ')}
            </div>
          ) : null}
          {covers.length ? (
            <div className="card g-card dc-cubre">
              <h3>Hoy cubres a otro docente</h3>
              {covers.map(({ a, b }) => {
                const note = (Array.isArray(a.block_coverages) ? (a.block_coverages as Rec[]) : []).find((c) => c.date === date && c.block_id === b.id);
                return (
                  <div key={`${a.id}${b.id}`} className="md-it g-rojo">
                    <b>
                      {str(b.start)}–{str(b.end)}
                    </b>
                    <div>
                      <strong>
                        {str(courses.get(str(b.course_id))?.name) || str(b.course_id)} · {str(b.subject)}
                      </strong>
                      <small>
                        en lugar de {shortName(users.get(str(a.user_id)))} · {str(spaces.get(spaceOfBlock(b, courses))?.name) || 'sala por definir'}
                      </small>
                      {note?.note ? (
                        <small className="dc-nota">
                          <b>Nota:</b> {str(note.note)}
                        </small>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
          <div className="dc-grid">
            <div className="card g-card">
              <h3>Mi horario</h3>
              {blocks.length ? (
                blocks.map((b) => {
                  const k = blockKind(b.type);
                  const sin = b.type === 'clase' && !!suspensionFor(d, b.course_id, date, b.start, b.end);
                  const course = courses.get(str(b.course_id));
                  const title = b.type === 'clase' ? `${course ? `${str(course.name)} · ` : ''}${str(b.subject)}` : `${k.label}${course ? ` · ${str(course.name)}` : ''}`;
                  return (
                    <div key={b.id} className={`md-it ${k.cls} ${sin ? 'sin' : ''}`}>
                      <b>
                        {str(b.start)}–{str(b.end)}
                      </b>
                      <div>
                        <strong>{title}</strong>
                        <small>
                          {sin ? 'Curso sin clases · ' : ''}
                          {str(spaces.get(spaceOfBlock(b, courses))?.name)}
                          {b.user_id !== me ? ' · horario del titular' : ''}
                        </small>
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="muted">No tienes horas registradas este día.</p>
              )}
              {bookings.length ? (
                <>
                  <h4>Mis reservas de espacios</h4>
                  {bookings.map((r) => (
                    <div key={r.id} className="md-it pink">
                      <b>
                        {str(r.start)}–{str(r.end)}
                      </b>
                      <div>
                        <strong>{str(spaces.get(str(r.space_id))?.name)}</strong>
                        <small>{[str(courses.get(str(r.course_id))?.name), str(r.group), str(r.activity) || str(r.subject)].filter(Boolean).join(' · ')}</small>
                      </div>
                    </div>
                  ))}
                </>
              ) : null}
            </div>
            <div className="col">
              <div className="card g-card">
                <h3>Actividades del día</h3>
                {list.length ? (
                  <ul className="dc-ev">
                    {list.map((e) => (
                      <DocEvent key={e.id} e={e} mine={mineEv(e)} spaces={spaces} />
                    ))}
                  </ul>
                ) : (
                  <p className="muted sm">Sin actividades registradas.</p>
                )}
                {bdays.length ? (
                  <>
                    <h4>🎂 Cumpleaños</h4>
                    <div className="g-chips">
                      {bdays.map((x) => (
                        <span key={x.user.id} className="chip cum">
                          {shortName(x.user)}
                        </span>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
              <div className="card g-card">
                <h3>¿Necesitas un día administrativo?</h3>
                {recent.length ? (
                  recent.slice(0, 3).map((r) => (
                    <div key={r.id} className="md-it">
                      <b>{periodText(r)}</b>
                      <div>
                        <strong>{KIND_LABEL[str(r.kind)] ?? str(r.kind)}</strong>
                        {r.resolution ? <small>{str(r.resolution)}</small> : null}
                      </div>
                      <StatusTag r={r} />
                    </div>
                  ))
                ) : (
                  <p className="muted sm">Solicítalo aquí y deja el material para cada bloque que se debe cubrir.</p>
                )}
                <a className="btn wide" href="#/permisos">
                  <User size={15} aria-hidden="true" /> Solicitar permiso
                </a>
              </div>
              <div className="card g-card">
                <h3>¿Necesitas un espacio?</h3>
                <p className="muted sm">Sala de computación, gimnasio, biblioteca y más: elige el día y los bloques libres.</p>
                <a className="btn dark wide" href="#/pedir-espacio">
                  <MapPin size={15} aria-hidden="true" /> Pedir espacio
                </a>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

// ---------- mi semana ----------

export function MiSemana() {
  const { user } = useApp();
  const { me } = useMe();
  const [date, setDate] = useSelectedDay();
  const days = weekOf(date);
  const d = useDocenteData(days);
  const users = byId(d.users);
  const courses = byId(d.courses);
  const spaces = byId(d.spaces);
  const blocks = d.blocks.filter((b) => idsFor(me, user).includes(str(b.user_id)) && b.type !== 'colacion');
  const rows = rowsFor(
    blocks.flatMap((b) => slotsOf(b.start, b.end)),
    'ambas',
  );
  const cells = cellsOf(blocks);
  const mine = d.bookings.filter((r) => r.user_id === me);
  const today = todayIso();
  const w = weekLabel(d.weeks, days[0]!);
  const person = users.get(me);

  return (
    <section className="page org docente">
      <DayBar date={date} onChange={setDate} weeks={d.weeks} />
      <PHead
        title="Mi semana"
        sub={[w, weekRange(days), person ? shortName(person) : ''].filter(Boolean).join(' · ')}
        actions={<DateNav label="Semana actual" prevLabel="Semana anterior" nextLabel="Semana siguiente" onPrev={() => setDate(addDays(date, -7))} onNext={() => setDate(addDays(date, 7))} onToday={() => setDate(todayIso())} />}
      />
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <YearNotice g={d.g} />
      <VerComo users={d.users} />
      {d.ready ? (
        <>
      <div className="card nopad scrollx">
        <div className="hg" role="table" aria-label="Mi horario semanal">
          <div className="hg-c" />
          {days.map((f, i) => (
            <div key={f} className={f === today ? 'hg-d today' : 'hg-d'} role="columnheader">
              <b>{DIAS[i + 1]}</b>
              <span>{dayMonth(f)}</span>
            </div>
          ))}
          {rows.map((r) => (
            <div key={r.code} className="hg-row" role="row">
              <div className="hg-b" role="rowheader">
                <b>{r.code}</b>
                <small>
                  {r.start}
                  <br />
                  {r.end}
                </small>
              </div>
              {days.map((f, i) => {
                const list = (cells.get(`${r.code}|${i + 1}`) ?? []).slice().sort((a, b) => Number(a.type !== 'clase') - Number(b.type !== 'clase'));
                const res = mine.filter((x) => x.date === f && toMin(x.start) < BLOQUES.find((k) => k.code === r.code)!.b && toMin(x.end) > BLOQUES.find((k) => k.code === r.code)!.a);
                return (
                  <div key={f} className="hg-cell" role="cell">
                    {list.map((b) => {
                      const k = blockKind(b.type);
                      const sin = b.type === 'clase' && !!suspensionFor(d, b.course_id, f, b.start, b.end);
                      const course = courses.get(str(b.course_id));
                      return (
                        <div key={b.id} className={`hb ${k.cls} ${sin ? 'aus' : ''}`} title={`${k.label} · ${str(b.start)}–${str(b.end)}`}>
                          <b>{course ? str(course.name) : k.label}</b>
                          <small>
                            {b.type === 'clase' ? str(b.subject) : str(b.subject) || str(b.detail)}
                            {sin ? ' · sin clases' : ''}
                          </small>
                        </div>
                      );
                    })}
                    {res.map((x) => (
                      <div key={x.id} className="hb pink mini">
                        <b>Reserva</b> <small>{str(spaces.get(str(x.space_id))?.name)}</small>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="card g-card">
        <h3>Actividades de la semana</h3>
        <div className="dc-sem">
          {days.map((f, i) => {
            const ev = d.events.filter((e) => e.date === f).sort(byEventOrder);
            return (
              <div key={f} className="dc-dia">
                <h4>
                  {DIAS[i + 1]} {dayMonth(f)}
                </h4>
                {ev.length ? (
                  <ul className="dc-ev">
                    {ev.map((e) => (
                      <DocEvent key={e.id} e={e} spaces={spaces} />
                    ))}
                  </ul>
                ) : (
                  <p className="muted sm">—</p>
                )}
              </div>
            );
          })}
        </div>
      </div>
        </>
      ) : null}
    </section>
  );
}

// ---------- pedir espacio ----------

const isReservable = (x: Rec) => x.reservable === true || x.reservable === 'true' || x.reservable === 'SI' || x.reservable === 1;

export function PedirEspacio() {
  const { user, sync, run, toast } = useApp();
  const { me } = useMe();
  const [date, setDate] = useSelectedDay();
  const d = useDocenteData([date]);
  const courses = byId(d.courses);
  const spaces = d.spaces.filter((x) => !x.deleted_at && isReservable(x)).sort(bySpaceOrder);
  const [spaceId, setSpaceId] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [selKey, setSelKey] = useState('');
  const [form, setForm] = useState({ course: '', group: '', subject: '', activity: '', resources: '' });
  const [warned, setWarned] = useState('');
  const space = spaces.find((x) => x.id === spaceId) ?? spaces[0];
  // Al cambiar de día o de espacio se limpia la selección.
  const key = `${date}|${space?.id ?? ''}`;
  if (key !== selKey) {
    setSelKey(key);
    setSel([]);
    setWarned('');
  }
  const today = todayIso();
  const past = date < today;
  /** Año cerrado: se ve la ocupación, sin reservar ni anular. */
  const closed = isClosedDate(date, d.active);
  const weekend = isoWeekday(date) > 5;
  const uses = useMemo(() => (space ? dayUses(space.id, date, { ...d }, me) : []), [space, date, d, me]);
  const rows = BLOQUES.map((b) => {
    const o = uses.filter((x) => x.a < b.b && x.b > b.a);
    return { b, o, free: !o.length && !past && !weekend && !closed && d.ready };
  });
  const range = selectionRange(sel);
  const mineCourses = myCourses(d.blocks, d.courses, me);
  const myBookings = d.bookings.filter((x) => x.user_id === me && str(x.date) >= today).sort((a, b) => `${str(a.date)}${str(a.start)}`.localeCompare(`${str(b.date)}${str(b.start)}`));

  const cancel = (r: Rec) => window.confirm('¿Anular la reserva?') && void run(() => sync.mutate([{ table: 'space_bookings', op: 'delete', id: r.id, expectedRev: r.rev }]), 'Reserva anulada.');
  const reserve = async () => {
    if (!space || !range || 'error' in range) return;
    if (!form.course) return toast('Elige el curso', 'error');
    if (form.course === '__grupo' && !form.group.trim()) return toast('Escribe el nombre del grupo', 'error');
    if (!form.activity.trim()) return toast('Cuéntanos qué van a hacer', 'error');
    const a = toMin(range.start);
    const b = toMin(range.end);
    const clash = dayUses(space.id, date, d, me).find((x) => x.a < b && x.b > a);
    if (clash) {
      setSel([]);
      return toast(`Ese horario ya no está libre: ${clash.txt}`, 'error');
    }
    const busy = [
      ...d.blocks.filter((x) => idsFor(me, user).includes(str(x.user_id)) && sameWeekday(x.day, date) && x.type === 'clase' && toMin(x.start) < b && toMin(x.end) > a).map((x) => `Clase ${str(courses.get(str(x.course_id))?.name)} (${str(x.start)}–${str(x.end)})`),
      ...d.bookings.filter((x) => x.user_id === me && x.date === date && toMin(x.start) < b && toMin(x.end) > a).map((x) => `Otra reserva (${str(x.start)}–${str(x.end)})`),
    ];
    const sign = busy.join('|');
    if (busy.length && warned !== sign) {
      setWarned(sign);
      return;
    }
    const data = {
      date,
      start: range.start,
      end: range.end,
      space_id: space.id,
      course_id: form.course === '__grupo' ? '' : form.course,
      group: form.course === '__grupo' ? form.group.trim() : '',
      subject: form.subject.trim(),
      activity: form.activity.trim(),
      resources: form.resources.trim(),
      user_id: me,
    };
    const ok = await run(() => sync.mutate([{ table: 'space_bookings', op: 'upsert', id: newId('res_'), expectedRev: 0, data }]), 'Reserva guardada.');
    if (ok) {
      setSel([]);
      setForm({ course: '', group: '', subject: '', activity: '', resources: '' });
      setWarned('');
    }
  };
  const busyNow = warned ? warned.split('|') : [];

  return (
    <section className="page org docente">
      <PHead
        title="Pedir espacio"
        sub="Elige el día, el espacio y los bloques que necesitas"
        actions={<DateNav label="Hoy" prevLabel="Día anterior" nextLabel="Día siguiente" onPrev={() => setDate(addDays(date, -1))} onNext={() => setDate(addDays(date, 1))} onToday={() => setDate(today)} />}
      />
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <YearNotice g={d.g} />
      <VerComo users={d.users} />
      {spaces.length ? (
        <>
          <div className="pills scroll" role="group" aria-label="Espacio">
            {spaces.map((x) => (
              <button key={x.id} className={x.id === space?.id ? 'pill on' : 'pill'} aria-pressed={x.id === space?.id} title={str(x.ubicacion)} onClick={() => setSpaceId(x.id)}>
                {str(x.name)}
              </button>
            ))}
          </div>
          {space && (space.edificio || space.ubicacion) ? (
            <p className="muted sm pe-ubic">
              <MapPin size={15} aria-hidden="true" /> {[space.edificio ? buildingLabel(space.edificio) : '', str(space.ubicacion)].filter(Boolean).join(' · ')}
            </p>
          ) : null}
        </>
      ) : (
        <div className="card empty-card">
          <p>La Jefatura de UTP aún no habilitó espacios para pedir.</p>
        </div>
      )}
      {space ? (
        <div className="card nopad">
          <div className="pe-tab" aria-label={`Bloques de ${str(space.name)} el ${longDate(date)}`}>
            {past ? <p className="pe-nota">Esa fecha ya pasó.</p> : closed ? <p className="pe-nota">{date.slice(0, 4)} ya está cerrado: elige una fecha de {d.active}.</p> : weekend ? <p className="pe-nota">Elige un día de lunes a viernes.</p> : null}
            {rows.map(({ b, o, free }) => {
              const on = sel.includes(b.code);
              const own = o.find((x) => x.mine && x.id);
              return (
                <div key={b.code} className={`pe-row ${on ? 'on' : ''} ${free ? '' : 'oc'}`}>
                  <span className="pe-b">
                    <b>{b.code}</b> {b.start}–{b.end}
                  </span>
                  {free ? (
                    <button className="pe-bt" aria-pressed={on} onClick={() => setSel(on ? sel.filter((c) => c !== b.code) : [...sel, b.code])}>
                      {on ? '✓ Elegido' : 'Libre · elegir'}
                    </button>
                  ) : (
                    <>
                      <span className={own ? 'pe-oc mia' : 'pe-oc'}>{o.map((x) => x.txt).join(' · ') || '—'}</span>
                      {own && !closed ? (
                        <button className="pe-bt anular" onClick={() => cancel(d.bookings.find((x) => x.id === own.id)!)}>
                          Anular
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      {range && 'error' in range ? <div className="alert error">{range.error}</div> : null}
      {space && range && !('error' in range) ? (
        <div className="card g-card pe-form">
          <h3>Datos de la reserva</h3>
          <p>
            <b>{str(space.name)}</b> · {DIAS[isoWeekday(date)]} {dayMonth(date)} · <b>{range.start}–{range.end}</b>
          </p>
          <div className="form">
            <label className="fld">
              <span>Curso</span>
              <select aria-label="Curso" value={form.course} onChange={(e) => setForm((f) => ({ ...f, course: e.target.value }))}>
                <option value="">— Elige el curso —</option>
                {mineCourses.length ? (
                  <optgroup label="Mis cursos">
                    {mineCourses.map((c) => (
                      <option key={c} value={c}>
                        {str(courses.get(c)?.name) || c}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                <optgroup label="Otros cursos">
                  {d.courses
                    .filter((c) => !mineCourses.includes(c.id))
                    .sort((a, b) => (Number(a.orden) || 999) - (Number(b.orden) || 999))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {str(c.name) || c.id}
                      </option>
                    ))}
                </optgroup>
                <option value="__grupo">Otro grupo (electivo, taller, reunión…)</option>
              </select>
            </label>
            {form.course === '__grupo' ? <Field label="Grupo" value={form.group} max={60} placeholder="Ej.: Electivo 3, Taller de teatro" onChange={(v) => setForm((f) => ({ ...f, group: v }))} /> : null}
            <Field label="Asignatura" value={form.subject} max={60} placeholder="Ej.: Lenguaje" onChange={(v) => setForm((f) => ({ ...f, subject: v }))} />
            <Field label="¿Qué van a hacer?" value={form.activity} max={120} placeholder="Ej.: Elaboración de disertación" onChange={(v) => setForm((f) => ({ ...f, activity: v }))} />
            <Field label="Recursos que necesitas (opcional)" value={form.resources} max={120} placeholder="Ej.: 20 Chromebooks, proyector" onChange={(v) => setForm((f) => ({ ...f, resources: v }))} />
            {busyNow.length ? (
              <div className="alert error">
                <b>Estás ocupado/a en ese horario</b>
                <ul className="ocup-l">
                  {busyNow.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <small>Si quieres reservar igual, vuelve a pulsar el botón.</small>
              </div>
            ) : null}
            <button className="btn dark wide" onClick={() => void reserve()}>
              <Check size={15} aria-hidden="true" /> Reservar
            </button>
          </div>
        </div>
      ) : null}
      <div className="card g-card">
        <h3>Mis reservas próximas</h3>
        {myBookings.length ? (
          myBookings.map((x) => (
            <div key={x.id} className="md-it pink">
              <b>
                {dayMonth(str(x.date))} {str(x.start)}–{str(x.end)}
              </b>
              <div>
                <strong>{str(d.spaces.find((s) => s.id === x.space_id)?.name)}</strong>
                <small>{[str(courses.get(str(x.course_id))?.name), str(x.group), str(x.activity) || str(x.subject)].filter(Boolean).join(' · ')}</small>
              </div>
              {isClosedDate(str(x.date), d.active) ? null : (
                <button className="btn sm" onClick={() => cancel(x)}>
                  Anular
                </button>
              )}
            </div>
          ))
        ) : (
          <p className="muted sm">No tienes reservas próximas.</p>
        )}
      </div>
    </section>
  );
}

function Field({ label, value, onChange, placeholder, max, area }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; max: number; area?: boolean }) {
  return (
    <label className="fld">
      <span>{label}</span>
      {area ? <textarea value={value} maxLength={max} rows={2} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} /> : <input value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}

// ---------- solicitar permiso ----------

const KIND_LABEL: Record<string, string> = { administrativo: 'Día administrativo', admin_medio: '½ día administrativo', permiso: 'Otro permiso' };
const STATUS: Record<string, [string, string]> = { pendiente: ['Pendiente', 'amber'], aprobada: ['Aprobada', 'green'], rechazada: ['Rechazada', 'pink'] };
const StatusTag = ({ r }: { r: Rec }) => {
  const [n, k] = STATUS[str(r.status)] ?? STATUS.pendiente!;
  return <span className={`tag ${k}`}>{n}</span>;
};
function periodText(r: Rec): string {
  const to = str(r.date_to);
  const from = str(r.date_from);
  return `${dayMonth(from)}${to && to !== from ? ` al ${dayMonth(to)}` : ''}${r.kind === 'admin_medio' ? (r.jornada === 'tarde' ? ' · tarde' : ' · mañana') : ''}`;
}

interface Tramo {
  key: string;
  date: string;
  start: string;
  end: string;
  blocks: Rec[];
}

/** Clases que deja el período (por día, unidas en tramos seguidos del mismo curso y asignatura). `blocksOn`: horario de esa fecha. */
export function tramosPeriodo(blocksOn: (date: string) => Rec[], ids: string[], from: string, to: string, jornada: string): Tramo[] {
  const out: Tramo[] = [];
  for (const date of workdays(from, to)) {
    const day = blocksOn(date).filter((b) => ids.includes(str(b.user_id)) && sameWeekday(b.day, date) && b.type === 'clase' && inJornada(jornada, b.start, b.end)).sort((a, b) => toMin(a.start) - toMin(b.start));
    for (const b of day) {
      const t = out[out.length - 1];
      const prev = t?.blocks[t.blocks.length - 1];
      if (t && prev && t.date === date && str(prev.course_id) === str(b.course_id) && str(prev.subject) === str(b.subject) && toMin(b.start) <= toMin(t.end) + 15) {
        t.blocks.push(b);
        t.end = str(b.end);
        continue;
      }
      out.push({ key: `${date}|${b.id}`, date, start: str(b.start), end: str(b.end), blocks: [b] });
    }
  }
  return out;
}

export function PermisoDocente() {
  const { user, sync, run, toast } = useApp();
  const { me } = useMe();
  const today = todayIso();
  const next = stepWorkday(today, 1);
  const [f, setF] = useState({ kind: 'administrativo', date: next, to: '', jornada: 'manana', reason: '' });
  const d = useDocenteData([today, f.date, f.to].filter(isDay));
  const courses = byId(d.courses);
  const spaces = byId(d.spaces);
  const [mat, setMat] = useState<Record<string, { t: string; l: string }>>({});
  const [dupOk, setDupOk] = useState('');
  const set = (k: keyof typeof f) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setDupOk('');
  };
  const jornada = f.kind === 'admin_medio' ? f.jornada : 'completa';
  const to = f.kind === 'permiso' && f.to > f.date ? f.to : '';
  const list = tramosPeriodo((day) => d.g.on(day).schedule_blocks ?? [], idsFor(me, user), f.date, to || f.date, jornada);
  const hasMat = (k: string) => !!(mat[k]?.t.trim() || mat[k]?.l.trim());
  const ready = list.filter((t) => hasMat(t.key)).length;
  const mine = d.requests.filter((r) => r.user_id === me).sort((a, b) => str(b.date_from).localeCompare(str(a.date_from)));
  const year = today.slice(0, 4);
  const used = mine.filter((r) => r.status === 'aprobada' && str(r.date_from).startsWith(year)).reduce((n, r) => n + (r.kind === 'administrativo' ? 1 : r.kind === 'admin_medio' ? 0.5 : 0), 0);
  const fail = (msg: string) => toast(msg, 'error');

  const submit = async () => {
    if (!d.ready) return fail('Espera a que carguen los datos del período');
    if (!f.date || f.date < today) return fail('Elige una fecha desde hoy en adelante');
    if (f.kind === 'permiso' && !f.reason.trim()) return fail('Cuéntanos el motivo del permiso');
    const missing = list.filter((t) => !hasMat(t.key));
    if (missing.length) return fail(`Falta el material de ${missing.length} bloque${missing.length > 1 ? 's' : ''}`);
    const dup = mine.find((r) => r.status !== 'rechazada' && str(r.date_from) <= (to || f.date) && (str(r.date_to) || str(r.date_from)) >= f.date);
    if (dup && dupOk !== dup.id) {
      setDupOk(dup.id);
      return fail(`Ya tienes una solicitud para ${periodText(dup)}. Pulsa de nuevo para enviar igual.`);
    }
    const block_materials = list.flatMap((t) => t.blocks.map((b) => ({ block_id: b.id, date: t.date, instructions: mat[t.key]!.t.trim().slice(0, 600), link: mat[t.key]!.l.trim().slice(0, 400) })));
    const data = { user_id: me, status: 'pendiente', kind: f.kind, date_from: f.date, date_to: to || f.date, jornada, reason: f.reason.trim().slice(0, 200), block_materials };
    const ok = await run(() => sync.mutate([{ table: 'leave_requests', op: 'upsert', id: newId('req_'), expectedRev: 0, data }]), 'Solicitud enviada a UTP.');
    if (ok) {
      setF({ kind: 'administrativo', date: next, to: '', jornada: 'manana', reason: '' });
      setMat({});
      window.scrollTo(0, 0);
    }
  };
  const withdraw = (r: Rec) => window.confirm('¿Retirar la solicitud?') && void run(() => sync.mutate([{ table: 'leave_requests', op: 'delete', id: r.id, expectedRev: r.rev }]), 'Solicitud retirada.');

  return (
    <section className="page org docente">
      <PHead title="Solicitar permiso" sub={`Días administrativos y otros permisos${used ? ` · has usado ${String(used).replace('.', ',')} día${used === 1 ? '' : 's'} administrativo${used === 1 ? '' : 's'} en ${year}` : ''}`} />
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <YearNotice g={d.g} />
      <VerComo users={d.users} />
      <div className="card g-card sp-form">
        <h3>Nueva solicitud</h3>
        <div className="sp-grid">
          <label className="fld">
            <span>Tipo</span>
            <select value={f.kind} onChange={(e) => set('kind')(e.target.value)}>
              {Object.entries(KIND_LABEL).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="fld">
            <span>{f.kind === 'permiso' ? 'Desde' : 'Fecha'}</span>
            <input type="date" min={today} value={f.date} onChange={(e) => set('date')(e.target.value)} />
          </label>
          {f.kind === 'permiso' ? (
            <label className="fld">
              <span>Hasta (opcional)</span>
              <input type="date" min={f.date} value={f.to} onChange={(e) => set('to')(e.target.value)} />
            </label>
          ) : null}
          {f.kind === 'admin_medio' ? (
            <label className="fld">
              <span>Jornada</span>
              <select value={f.jornada} onChange={(e) => set('jornada')(e.target.value)}>
                <option value="manana">Mañana</option>
                <option value="tarde">Tarde (desde 14:00)</option>
              </select>
            </label>
          ) : null}
        </div>
        <Field label={`Motivo${f.kind === 'permiso' ? '' : ' (opcional)'}`} value={f.reason} max={200} placeholder={f.kind === 'permiso' ? 'Ej.: trámite médico, matrimonio' : 'Solo si quieres contarlo'} onChange={set('reason')} />
        <h4 className="sp-h4">
          Material para tus reemplazos <span className={list.length && ready === list.length ? 'tag green' : 'tag amber'}>{`${ready}/${list.length}`}</span>
        </h4>
        {list.length ? (
          <>
            <p className="muted sm">
              Deja indicaciones o un enlace para <b>cada bloque</b>: lo verá quien te reemplace.
            </p>
            {list.map((t) => {
              const b = t.blocks[0]!;
              const m = mat[t.key] ?? { t: '', l: '' };
              const upd = (patch: Partial<{ t: string; l: string }>) => setMat((x) => ({ ...x, [t.key]: { ...m, ...patch } }));
              const sala = str(spaces.get(spaceOfBlock(b, courses))?.name);
              const label = `${DIAS[isoWeekday(t.date)]} ${dayMonth(t.date)} · ${t.start}–${t.end}`;
              return (
                <div key={t.key} className={hasMat(t.key) ? 'sp-b ok' : 'sp-b'}>
                  <div className="sp-bh">
                    <span className="sp-n" aria-hidden="true">
                      {hasMat(t.key) ? <Check size={13} /> : null}
                    </span>
                    <div>
                      <b>{label}</b>
                      <small>
                        {str(courses.get(str(b.course_id))?.name)} · {str(b.subject)}
                        {sala ? ` · ${sala}` : ''}
                      </small>
                    </div>
                  </div>
                  <textarea aria-label={`Indicaciones para ${label}`} rows={2} maxLength={600} placeholder="¿Qué deben hacer? Ej.: guía págs. 34–36, en parejas; entregar al final" value={m.t} onChange={(e) => upd({ t: e.target.value })} />
                  <input aria-label={`Enlace para ${label}`} className="sp-link" maxLength={400} placeholder="o pega un enlace (Drive, Classroom…)" value={m.l} onChange={(e) => upd({ l: e.target.value })} />
                </div>
              );
            })}
          </>
        ) : (
          <p className="muted sm">No tienes clases en ese período: no hay bloques que cubrir.</p>
        )}
        <button className={ready < list.length ? 'btn dark wide falta' : 'btn dark wide'} onClick={() => void submit()}>
          <Check size={15} aria-hidden="true" /> Enviar solicitud a UTP
        </button>
      </div>
      <div className="card g-card">
        <h3>Mis solicitudes</h3>
        {mine.length ? (
          mine.map((r) => {
            const n = Array.isArray(r.block_materials) ? r.block_materials.length : 0;
            const extra: ReactNode[] = [r.reason ? str(r.reason) : '', n ? `material para ${n} bloque${n > 1 ? 's' : ''}` : '', r.resolution ? `UTP: ${str(r.resolution)}` : ''].filter(Boolean);
            return (
              <div key={r.id} className="md-it">
                <b>{periodText(r)}</b>
                <div>
                  <strong>{KIND_LABEL[str(r.kind)] ?? str(r.kind)}</strong>
                  {extra.length ? <small>{extra.join(' · ')}</small> : null}
                </div>
                <StatusTag r={r} />
                {r.status === 'pendiente' ? (
                  <button className="btn sm" onClick={() => withdraw(r)}>
                    Retirar
                  </button>
                ) : null}
              </div>
            );
          })
        ) : (
          <p className="muted sm">Aún no has enviado solicitudes.</p>
        )}
      </div>
    </section>
  );
}
