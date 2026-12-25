/**
 * Semana de Actividades, como en la plataforma publicada: la barra del día compartida con Hoy, el encabezado
 * «Semana N de clases», columnas de lunes a viernes con las ausencias del día y bandas por grupo
 * (información y cumpleaños, estudiantes, funcionarios, talleres y reforzamientos). Incluye el modo edición,
 * el orden cronológico, el PDF carta, el boletín del viernes y los cumpleaños.
 */
import { AlertTriangle, Check, ChevronLeft, ChevronRight, CopyCheck, FileText, Mail, Pencil, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { isClosedDate, yearOf } from '../../lib/anios';
import { repeatedPairs } from '../../lib/choques';
import { addDays, isoWeekday, mondayOf, todayIso } from '../../lib/dates';
import { SECTION_LABEL } from '../../lib/detalle';
import { can } from '../../lib/nav';
import { bulletin, MONTHS, overrideOf, SECTION_IDS, sectionOf, shortName, weekModel, type WeekDay } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import { newId, type Rec } from '../../lib/sync';
import { useSelectedDay } from '../../lib/vista';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { ActividadForm, Seg, type ActividadDefaults } from './ActividadForm';
import { CambiarFija, type Undoable } from './CambiarFija';
import { DayBar, nextWorkday, stepWorkday } from './DayBar';
import { RepetidosModal } from './Repetidos';
import { BirthdayCard, BlockCard, EventCard, LEGEND, Legend, RoutineCard, type Names } from './SemanaCards';
import './semana.css';

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
type Band = 'INFO' | 'ESTUDIANTES' | 'FUNCIONARIOS' | 'REF' | 'TAL' | 'CRONO';
const CRONO_KEY = 'mch:sem-crono';

/** Orden cronológico (se recuerda en la pestaña y lo usa también el PDF carta). */
export function readChrono(): boolean {
  try {
    return sessionStorage.getItem(CRONO_KEY) === '1';
  } catch {
    return false;
  }
}

export const WEEK_TABLES = ['calendar_events', 'weekly_matrix', 'absences', 'school_weeks', 'class_suspensions'];
/** Lunes a viernes de la semana: cada día usa el libro de su año. */
export const workWeek = (monday: string): string[] => [0, 1, 2, 3, 4].map((i) => addDays(monday, i));

export function useNames(): Names & { users: Map<string, Rec> } {
  const core = useTables(['users', 'courses', 'spaces']);
  return useMemo(() => {
    const spaces = byId(core.data.spaces ?? []);
    const courses = byId(core.data.courses ?? []);
    return { space: (id: string) => str(spaces.get(id)?.name), course: (id: string) => str(courses.get(id)?.name) || id, users: byId(core.data.users ?? []) };
  }, [core.data]);
}

export function Semana() {
  const { user, sync, run, toast } = useApp();
  const [date, setDate] = useSelectedDay();
  const monday = mondayOf(date);
  const core = useTables(['users', 'courses', 'spaces']);
  const g = useBooks(WEEK_TABLES, workWeek(monday));
  const names = useNames();
  const canEdit = can(user, 'core.gestion_edit');
  /** Los días de un año cerrado solo se consultan. */
  const dayOpen = (d: string) => canEdit && !isClosedDate(d, g.active);
  /** Lo que se repite cada semana se guarda en el libro activo: solo se ofrece en días de ese año. */
  const fixedOpen = (d: string) => canEdit && yearOf(d) === g.active;
  const editable = workWeek(monday).some(dayOpen);
  const canBirthdays = can(user, 'core.users');
  const [editing, setEditing] = useState(false);
  const [chrono, setChrono] = useState(readChrono);
  const [form, setForm] = useState<{ record: Rec | null; defaults: ActividadDefaults } | null>(null);
  const [bday, setBday] = useState<{ user: Rec | null } | null>(null);
  const [showBulletin, setShowBulletin] = useState(false);
  const [routine, setRoutine] = useState<{ date: string; record: Rec | null } | null>(null);
  const [fija, setFija] = useState<{ m: Rec; date: string } | null>(null);
  const [pairs, setPairs] = useState<[Rec, Rec][] | null>(null);
  const [undo, setUndo] = useState<Undoable | null>(null);
  const [drag, setDrag] = useState<string | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(CRONO_KEY, chrono ? '1' : '0');
    } catch {
      /* sin sessionStorage */
    }
  }, [chrono]);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 10_000);
    return () => clearTimeout(t);
  }, [undo]);

  const events = g.data.calendar_events ?? [];
  const model = useMemo(
    () => weekModel({ monday, events, matrix: g.data.weekly_matrix ?? [], users: core.data.users ?? [], absences: g.data.absences ?? [], weeks: g.data.school_weeks ?? [] }),
    [monday, events, g.data.weekly_matrix, g.data.absences, g.data.school_weeks, core.data.users],
  );
  const edit = editing && editable;
  const byEvent = byId(events);

  const save = (e: Rec, patch: Record<string, unknown>, okText: string) => run(() => sync.mutate([{ table: 'calendar_events', op: 'upsert', id: e.id, expectedRev: e.rev, data: { ...e, ...patch } }]), okText);
  const remove = async (e: Rec) => {
    const res = await run(() => sync.mutate([{ table: 'calendar_events', op: 'delete', id: e.id, expectedRev: e.rev }]));
    if (res?.[0]) setUndo({ table: 'calendar_events', rec: e, rev: res[0].rev, text: `Eliminado: ${str(e.title).slice(0, 40)}` });
  };
  const restore = async () => {
    if (!undo) return;
    const { table, rec, rev } = undo;
    setUndo(null);
    await run(() => sync.mutate([{ table, op: 'upsert', id: rec.id, expectedRev: rev, data: rec }]), table === 'calendar_events' ? 'Actividad restaurada.' : 'Cambio deshecho.');
  };
  const onLine = (date: string) => (fixedOpen(date) ? (m: Rec) => setFija({ m, date }) : undefined);
  const weekDates = new Set(model.days.map((d) => d.date));
  const weekPairs = edit ? repeatedPairs(events.filter((e) => weekDates.has(str(e.date)) && dayOpen(str(e.date)))) : [];
  const dropOn = (day: string, band: Band) => (ev: DragEvent) => {
    ev.preventDefault();
    const e = drag ? byEvent.get(drag) : undefined;
    setDrag(null);
    if (!e || !dayOpen(day)) return;
    const cur = sectionOf(e);
    const section = band === 'INFO' ? 'INFO' : band === 'ESTUDIANTES' ? 'ESTUDIANTES' : band === 'FUNCIONARIOS' ? (['UTP', 'PIE', 'COLEGIO', 'EXTERNA'].includes(cur) ? cur : 'UTP') : cur;
    if (str(e.date) === day && section === cur) return;
    void save(e, { date: day, section }, `Movida al ${DAYS[isoWeekday(day) - 1]?.toLowerCase() ?? ''} ${dayMonth(day)}.`);
  };

  const tools = (e: Rec) => (
    <div className="evt" onClick={(x) => x.stopPropagation()}>
      <button type="button" aria-label="Mover al día anterior" title="Día anterior" disabled={!dayOpen(stepWorkday(str(e.date), -1))} onClick={() => void save(e, { date: stepWorkday(str(e.date), -1) }, 'Actividad movida.')}>
        <ChevronLeft size={13} aria-hidden="true" />
      </button>
      <button type="button" aria-label="Mover al día siguiente" title="Día siguiente" onClick={() => void save(e, { date: stepWorkday(str(e.date), 1) }, 'Actividad movida.')}>
        <ChevronRight size={13} aria-hidden="true" />
      </button>
      <select aria-label="Sección" title="Mover a otra sección" value={sectionOf(e)} onChange={(x) => void save(e, { section: x.target.value }, `Movida a ${(SECTION_LABEL[x.target.value] ?? x.target.value).toLowerCase()}.`)}>
        {SECTION_IDS.map((id) => (
          <option key={id} value={id}>
            {SECTION_LABEL[id]}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => setForm({ record: e, defaults: { date: str(e.date) } })}>
        Editar
      </button>
      <button type="button" className="del" aria-label="Eliminar" title="Eliminar" onClick={() => void remove(e)}>
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  );
  const card = (e: Rec, fixed: Rec | null) => (
    <EventCard
      key={e.id}
      e={e}
      fixed={fixed}
      names={names}
      dup={edit && model.duplicates.has(e.id)}
      tools={edit && dayOpen(str(e.date)) ? tools(e) : undefined}
      onOpen={dayOpen(str(e.date)) ? () => setForm({ record: e, defaults: { date: str(e.date) } }) : undefined}
      draggable={dayOpen(str(e.date))}
      onDragStart={(x) => {
        x.dataTransfer.effectAllowed = 'move';
        x.dataTransfer.setData('text/plain', e.id);
        setDrag(e.id);
      }}
    />
  );
  const pickBirthday = canBirthdays ? (u: Rec) => setBday({ user: u }) : undefined;

  const cell = (d: WeekDay, i: number, band: Band): ReactNode => {
    let body: ReactNode = null;
    if (band === 'CRONO')
      body = (
        <>
          {d.info.map((e) => card(e, null))}
          <BirthdayCard list={d.birthdays} onPick={pickBirthday} />
          {d.chrono.map((b, n) => (
            <BlockCard key={b.kind === 'event' ? b.e.id : `${b.kind}-${n}`} b={b} names={names} render={card} onLine={onLine(d.date)} />
          ))}
        </>
      );
    else if (band === 'INFO')
      body = (
        <>
          {d.info.map((e) => card(e, null))}
          <BirthdayCard list={d.birthdays} onPick={pickBirthday} />
        </>
      );
    else if (band === 'ESTUDIANTES') body = d.students.map((e) => card(e, null));
    else if (band === 'FUNCIONARIOS') body = d.staff.map((b, n) => <BlockCard key={b.kind === 'event' ? b.e.id : `${b.kind}-${n}`} b={b} names={names} render={card} onLine={onLine(d.date)} />);
    else body = <RoutineCard kind={band === 'REF' ? 'ref' : 'tal'} items={band === 'REF' ? d.ref : d.tal} names={names} onLine={onLine(d.date)} />;
    const fixedRow = band === 'REF' || band === 'TAL';
    const showAdd = fixedRow ? band === 'TAL' && fixedOpen(d.date) : dayOpen(d.date) && (band !== 'INFO' || edit);
    return (
      <div
        key={`${band}-${d.date}`}
        className={`wk-cell${band === 'INFO' ? ' fila-info' : ''}${fixedRow ? ` fila-tal fila-${band.toLowerCase()}` : ''}${band === 'CRONO' ? ' fila-crono' : ''}${i === 4 ? ' u' : ''}${drag && !fixedRow && dayOpen(d.date) ? ' drop' : ''}`}
        onDragOver={fixedRow || !drag ? undefined : (x) => x.preventDefault()}
        onDrop={fixedRow ? undefined : dropOn(d.date, band)}
      >
        <span className="dlbl">
          {DAYS[i]} {dayMonth(d.date)}
        </span>
        {body}
        {showAdd ? (
          <button
            type="button"
            className="add"
            aria-label={fixedRow ? 'Agregar taller o reforzamiento' : 'Agregar actividad'}
            title={fixedRow ? 'Agregar taller o reforzamiento' : 'Agregar actividad'}
            onClick={() =>
              fixedRow ? setRoutine({ date: d.date, record: null }) : setForm({ record: null, defaults: { date: d.date, monthly: false, ...(band === 'INFO' || band === 'ESTUDIANTES' ? { section: band } : band === 'FUNCIONARIOS' ? { section: 'UTP' } : {}) } })
            }
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    );
  };

  const days = model.days;
  const hasInfo = edit || days.some((d) => d.info.length || d.birthdays.length);
  const hasRef = days.some((d) => d.ref.length);
  const hasTal = days.some((d) => d.tal.length);
  const dups = edit ? model.duplicates.size : 0;
  const today = todayIso();

  return (
    <section className="page semana-pg">
      <DayBar date={date} onChange={setDate} weeks={g.data.school_weeks ?? []} />
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      <div className="phead">
        <div>
          <h1>{model.title}</h1>
          <p className="sub">{model.subtitle}</p>
        </div>
        <div className="pacts">
          <div className="datenav">
            <button type="button" className="ibtn" aria-label="Anterior" onClick={() => setDate(addDays(date, -7))}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button type="button" className="pill-mid" onClick={() => setDate(nextWorkday())}>
              Semana actual
            </button>
            <button type="button" className="ibtn" aria-label="Siguiente" onClick={() => setDate(addDays(date, 7))}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
          {editable ? (
            <button type="button" className={`btn${edit ? ' on' : ''}`} aria-pressed={edit} onClick={() => setEditing(!edit)}>
              {edit ? <Check size={15} aria-hidden="true" /> : <Pencil size={15} aria-hidden="true" />} {edit ? 'Terminar edición' : 'Modo edición'}
            </button>
          ) : null}
          {canBirthdays ? (
            <button type="button" className="btn" onClick={() => setBday({ user: null })}>
              🎂 Cumpleaños
            </button>
          ) : null}
          <button type="button" className="btn" onClick={() => navigate(`/semana/hoja/${monday}`)}>
            <FileText size={15} aria-hidden="true" /> PDF carta
          </button>
          <button type="button" className="btn dark" disabled={!g.ready} onClick={() => setShowBulletin(true)}>
            <Mail size={15} aria-hidden="true" /> Boletín del viernes
          </button>
        </div>
      </div>
      <div className="sem-opc">
        <label className="pchk sem-chk">
          <input type="checkbox" checked={chrono} onChange={(e) => setChrono(e.target.checked)} />
          <span>Orden cronológico</span>
        </label>
        <span className="muted sm-t">Todas las actividades de cada día por hora, sin separar por sección (también en PDF y boletín).</span>
      </div>
      {edit ? (
        <div className="editbar">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <b>Modo edición general.</b> Cada actividad muestra sus controles: ◀ ▶ la mueve de día, el selector la cambia de sección, <b>Editar</b> abre su ficha y ✕ la elimina al instante (con opción de deshacer). {model.count} actividades esta semana
            {dups ? (
              <>
                {' · '}
                <b>
                  {dups} posible{dups > 1 ? 's' : ''} duplicado{dups > 1 ? 's' : ''}
                </b>{' '}
                marcado{dups > 1 ? 's' : ''} en amarillo
              </>
            ) : null}
            .
          </div>
          {weekPairs.length ? (
            <button type="button" className="btn sm" onClick={() => setPairs(weekPairs)}>
              <CopyCheck size={14} aria-hidden="true" /> Unir repetidos ({weekPairs.length})
            </button>
          ) : null}
        </div>
      ) : null}
      {g.ready ? <div className={`card nopad semana${edit ? ' editing' : ''}${chrono ? ' crono' : ''}`}>
        <div className="wk2">
          {days.map((d, i) => (
            <button
              key={d.date}
              type="button"
              className={`wk-d${d.date === today ? ' today' : ''}`}
              title="Ver el día en Hoy"
              onClick={() => {
                setDate(d.date);
                navigate('/hoy');
              }}
            >
              <b>{DAYS[i]}</b>
              <span>{dayMonth(d.date)}</span>
              {d.absences ? <i className="tag pink">{d.absences} aus.</i> : null}
            </button>
          ))}
          {chrono ? (
            days.map((d, i) => cell(d, i, 'CRONO'))
          ) : (
            <>
              {hasInfo ? days.map((d, i) => cell(d, i, 'INFO')) : null}
              <div className="secbar">Actividades estudiantes</div>
              {days.map((d, i) => cell(d, i, 'ESTUDIANTES'))}
              <div className="secbar">Actividades funcionarios</div>
              {days.map((d, i) => cell(d, i, 'FUNCIONARIOS'))}
              {hasRef || hasTal || editable ? <div className="secbar">Talleres y reforzamientos</div> : null}
              {hasRef ? days.map((d, i) => cell(d, i, 'REF')) : null}
              {hasTal || editable ? days.map((d, i) => cell(d, i, 'TAL')) : null}
            </>
          )}
        </div>
      </div> : null}
      <Legend items={LEGEND} />
      {undo ? (
        <div className="undo-bar" role="status">
          <span>{undo.text}</span>
          <button type="button" className="lnk" onClick={() => void restore()}>
            Deshacer
          </button>
        </div>
      ) : null}
      {form ? <ActividadForm record={form.record} defaults={form.defaults} onClose={() => setForm(null)} /> : null}
      {bday ? <BirthdayForm user={bday.user} users={core.data.users ?? []} monday={monday} onClose={() => setBday(null)} /> : null}
      {showBulletin ? (
        <BulletinModal
          {...bulletin(model, { person: shortName, space: names.space, course: names.course }, chrono)}
          onCopied={() => toast('Texto copiado.', 'ok')}
          onClose={() => setShowBulletin(false)}
        />
      ) : null}
      {routine ? <RoutineForm date={routine.date} record={routine.record} onClose={() => setRoutine(null)} /> : null}
      {fija ? (
        <CambiarFija
          m={fija.m}
          date={fija.date}
          space={names.space(str(fija.m.space_id))}
          onDone={setUndo}
          onClose={() => setFija(null)}
          onChangeDay={() => {
            const o = overrideOf(fija.m, fija.date);
            setFija(null);
            setForm({ record: null, defaults: { date: fija.date, section: str(o.section), monthly: false, title: str(o.title), time: str(o.time), extra: o } });
          }}
          onEditAll={() => {
            setFija(null);
            setRoutine({ date: fija.date, record: fija.m });
          }}
        />
      ) : null}
      {pairs ? <RepetidosModal pairs={pairs} onClose={() => setPairs(null)} /> : null}
    </section>
  );
}

/** Boletín semanal listo para copiar, enviar por WhatsApp o abrir en Gmail. */
function BulletinModal({ text, subject, onCopied, onClose }: { text: string; subject: string; onCopied: () => void; onClose: () => void }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      onCopied();
    } catch {
      /* el texto queda seleccionable en el cuadro */
    }
  };
  const u = encodeURIComponent;
  return (
    <Modal title="Boletín semanal" onClose={onClose} wide>
      <textarea className="mono bol-txt" rows={16} readOnly value={text} aria-label="Texto del boletín" />
      <div className="modal-foot">
        <span className="grow" />
        <button type="button" className="btn" onClick={() => void copy()}>
          Copiar texto
        </button>
        <a className="btn" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${u(text)}`}>
          WhatsApp
        </a>
        <a className="btn dark" target="_blank" rel="noopener noreferrer" href={`https://mail.google.com/mail/?view=cm&fs=1&su=${u(subject)}&body=${u(text.slice(0, 6000))}`}>
          <Mail size={15} aria-hidden="true" /> Abrir en Gmail
        </a>
      </div>
    </Modal>
  );
}

/** Agregar o cambiar el cumpleaños de un funcionario (se guarda como `MM-DD` en su ficha). */
function BirthdayForm({ user, users, monday, onClose }: { user: Rec | null; users: Rec[]; monday: string; onClose: () => void }) {
  const { sync, run } = useApp();
  const cur = /^(\d{2})-(\d{2})$/.exec(str(user?.cumpleanos));
  const [who, setWho] = useState(user?.id ?? '');
  const [day, setDay] = useState(cur ? String(Number(cur[2])) : String(Number(monday.slice(8, 10))));
  const [month, setMonth] = useState(cur ? String(Number(cur[1])) : String(Number(monday.slice(5, 7))));
  const list = users.filter((u) => u.status !== 'inactive').sort((a, b) => str(a.apellidos).localeCompare(str(b.apellidos), 'es') || str(a.nombres).localeCompare(str(b.nombres), 'es'));
  const target = users.find((u) => u.id === who);
  const valid = !!target && Number(day) >= 1 && Number(day) <= 31;
  const write = async (value: string, okText: string) => {
    if (!target) return;
    const ok = await run(() => sync.mutate([{ table: 'users', op: 'upsert', id: target.id, expectedRev: target.rev, data: { ...target, cumpleanos: value } }]), okText);
    if (ok) onClose();
  };
  return (
    <Modal title={user && cur ? 'Editar cumpleaños' : 'Agregar cumpleaños'} onClose={onClose}>
      <div className="act-form">
        {user ? (
          <p>
            <b>{`${str(user.nombres)} ${str(user.apellidos)}`.trim()}</b>
          </p>
        ) : (
          <label className="fld">
            <span className="fld-l">Funcionario/a</span>
            <select name="nombre" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">— Elige funcionario/a —</option>
              {list.map((u) => (
                <option key={u.id} value={u.id}>
                  {shortName(u)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="fld-2">
          <label className="fld">
            <span className="fld-l">Día</span>
            <input type="number" name="dia" min={1} max={31} value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
          <label className="fld">
            <span className="fld-l">Mes</span>
            <select name="mes" value={month} onChange={(e) => setMonth(e.target.value)}>
              {MONTHS.map((m, i) => (
                <option key={m} value={String(i + 1)}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="modal-foot">
        {user && cur ? (
          <button type="button" className="btn del-btn" onClick={() => void write('', 'Cumpleaños quitado.')}>
            Quitar cumpleaños
          </button>
        ) : null}
        <span className="grow" />
        <button type="button" className="btn dark" disabled={!valid} onClick={() => void write(`${month.padStart(2, '0')}-${day.padStart(2, '0')}`, 'Cumpleaños guardado.')}>
          Guardar
        </button>
      </div>
    </Modal>
  );
}

/** Nuevo taller extraescolar o reforzamiento semanal (actividad permanente en `weekly_matrix`). */
function RoutineForm({ date, record = null, onClose }: { date: string; record?: Rec | null; onClose: () => void }) {
  const { sync, run } = useApp();
  const core = useTables(['spaces']);
  const [f, setF] = useState(() => ({ category: str(record?.category) || 'TALLER_ACLE', title: str(record?.title), start: str(record?.start), end: str(record?.end), space_id: str(record?.space_id) }));
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const valid = f.title.trim() !== '' && /^\d{2}:\d{2}$/.test(f.start) && /^\d{2}:\d{2}$/.test(f.end) && f.end > f.start;
  const save = async () => {
    if (!valid) return;
    const data = record ? { ...record, ...f, title: f.title.trim() } : { ...f, title: f.title.trim(), day: isoWeekday(date), group: '', valid_from: '', valid_to: '', participant_ids: [], excluded_dates: [] };
    const ok = await run(() => sync.mutate([{ table: 'weekly_matrix', op: 'upsert', id: record?.id ?? newId('mtx_'), expectedRev: record?.rev ?? 0, data }]), record ? 'Cambiada en todas las semanas.' : 'Actividad permanente agregada.');
    if (ok) onClose();
  };
  return (
    <Modal title={`${record ? str(record.title) : 'Taller o reforzamiento'} · todos los ${DAYS[isoWeekday(date) - 1]?.toLowerCase() ?? ''}`} onClose={onClose}>
      <div className="act-form">
        {f.category === 'REUNION_FIJA' ? null : (
          <Seg
            label="Tipo"
            value={f.category}
            onChange={set('category')}
            options={[
              { value: 'TALLER_ACLE', label: 'Taller extraescolar' },
              { value: 'REFORZAMIENTO', label: 'Reforzamiento' },
            ]}
          />
        )}
        <label className="fld">
          <span className="fld-l">Nombre</span>
          <input value={f.title} onChange={(e) => set('title')(e.target.value)} placeholder="Ej.: Ajedrez - 2° ciclo" />
        </label>
        <div className="fld-2">
          <label className="fld">
            <span className="fld-l">Inicio</span>
            <input type="time" value={f.start} onChange={(e) => set('start')(e.target.value)} />
          </label>
          <label className="fld">
            <span className="fld-l">Término</span>
            <input type="time" value={f.end} onChange={(e) => set('end')(e.target.value)} />
          </label>
        </div>
        <label className="fld">
          <span className="fld-l">Lugar</span>
          <select value={f.space_id} onChange={(e) => set('space_id')(e.target.value)}>
            <option value="">Sin lugar</option>
            {(core.data.spaces ?? [])
              .slice()
              .sort((a, b) => str(a.name).localeCompare(str(b.name), 'es'))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {str(x.name)}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="modal-foot">
        <span className="grow" />
        <button type="button" className="btn dark" disabled={!valid} onClick={() => void save()}>
          Guardar
        </button>
      </div>
    </Modal>
  );
}
