/**
 * Calendario mensual de Actividades, como en la plataforma publicada: hitos del mes por sección, píldoras de
 * meses con su cantidad, filtros por sección, la rutina semanal opcional y arrastrar un evento para cambiarlo de día.
 */
import { CopyCheck, Plus } from 'lucide-react';
import { useMemo, useState, type DragEvent } from 'react';
import { isClosedDate, isClosedYear, yearOf } from '../../lib/anios';
import { repeatedPairs } from '../../lib/choques';
import { isoWeekday, mondayOf, todayIso } from '../../lib/dates';
import { SECTION_CLASS, SECTION_LABEL } from '../../lib/detalle';
import { can } from '../../lib/nav';
import { MEETING_GROUPS, meetingKind, monthCounts, monthDayEvents, monthGrid, MONTHS, routineOn, routineShortTitle, SECTION_IDS, sectionOf, staffBlocks, weekTag } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { useSelectedDay } from '../../lib/vista';
import { useBooks, YearNotice, YearPick } from '../../ui/books';
import { str, useApp } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { ActividadForm, type ActividadDefaults } from './ActividadForm';
import { EventBubble } from './HoyUtp';
import { RepetidosModal } from './Repetidos';
import { Legend } from './SemanaCards';
import './semana.css';

const TABLES = ['calendar_events', 'weekly_matrix', 'school_weeks'];
const DOW = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const BASE_LEGEND: [string, string][] = SECTION_IDS.map((id) => [SECTION_CLASS[id]!, SECTION_LABEL[id]!]);

export function Calendario() {
  const { user, info, sync, run } = useApp();
  const [selected] = useSelectedDay();
  const [ym, setYm] = useState(() => selected.slice(0, 7));
  const year = Number(ym.slice(0, 4));
  const grid = useMemo(() => monthGrid(ym), [ym]);
  // Los días de los meses vecinos solo piden su año si ese libro existe.
  const g = useBooks(
    TABLES,
    grid.filter((d) => yearOf(d) === year || yearOf(d) === info.activeYear || (info.archivedYears ?? []).includes(yearOf(d))),
  );
  const canEdit = can(user, 'core.gestion_edit');
  /** Los días de un año cerrado solo se consultan. */
  const dayOpen = (d: string) => canEdit && !isClosedDate(d, g.active);
  const editable = canEdit && !isClosedYear(year, g.active);
  const weeksOf = (d: string) => g.book('school_weeks', yearOf(mondayOf(d)));
  const events = g.data.calendar_events ?? [];
  const [section, setSection] = useState('');
  const [routine, setRoutine] = useState(false);
  const [form, setForm] = useState<{ record: Rec | null; defaults: ActividadDefaults } | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [pairs, setPairs] = useState<[Rec, Rec][] | null>(null);
  // Como en la plataforma anterior, el botón solo aparece cuando hay hitos del mensual repetidos en la semana.
  const repeated = useMemo(() => repeatedPairs(events.filter((e) => !isClosedDate(str(e.date), g.active))), [events, g.active]);

  const counts = useMemo(() => monthCounts(events), [events]);
  const month = Number(ym.slice(5, 7)) - 1;
  const today = todayIso();
  const total = counts.get(ym) ?? 0;
  const consulted = g.status(year) === 'ok';

  const drop = (date: string) => (ev: DragEvent) => {
    ev.preventDefault();
    setOver(null);
    const e = events.find((x) => x.id === drag);
    setDrag(null);
    if (!e || str(e.date) === date || !dayOpen(date)) return;
    void run(() => sync.mutate([{ table: 'calendar_events', op: 'upsert', id: e.id, expectedRev: e.rev, data: { ...e, date } }]), `Movido al ${DAY_NAMES[isoWeekday(date) - 1]?.toLowerCase() ?? ''} ${dayMonth(date)}.`);
  };
  const routineOf = (date: string): Rec[] => {
    const input = { matrix: g.on(date).weekly_matrix ?? [], events, weeks: weeksOf(date) };
    const tal = routineOn(input, date, ['TALLER_ACLE', 'REFORZAMIENTO']);
    const fixed = staffBlocks(
      events.filter((e) => e.date === date),
      routineOn(input, date, ['REUNION_FIJA']),
    ).flatMap((b) => (b.kind === 'group' ? b.items : []));
    return [...tal, ...fixed].sort((a, b) => str(a.start).localeCompare(str(b.start)));
  };

  return (
    <section className="page cal-pg">
      <div className="phead">
        <div>
          <h1>
            {MONTHS[month]} {ym.slice(0, 4)}
          </h1>
          <p className="sub">
            {consulted || total ? `${total} evento${total === 1 ? '' : 's'} este mes` : g.status(year) === 'loading' ? 'Cargando…' : `Sin datos de ${year}`}
            {editable ? ' · arrastra un evento para cambiarlo de día' : ''}
          </p>
        </div>
        {editable ? (
          <div className="pacts">
            {repeated.length ? (
              <button type="button" className="btn" onClick={() => setPairs(repeated)} title="Hitos del mensual que también están como actividad de la semana">
                <CopyCheck size={15} aria-hidden="true" /> Revisar y unir repetidos ({repeated.length})
              </button>
            ) : null}
            <button type="button" className="btn dark" onClick={() => setForm({ record: null, defaults: { date: ym === today.slice(0, 7) ? today : `${ym}-01`, monthly: true } })}>
              <Plus size={15} aria-hidden="true" /> Evento
            </button>
          </div>
        ) : null}
      </div>
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      <YearPick year={year} onChange={(y) => setYm(`${y}-${ym.slice(5, 7)}`)} />
      <div className="pills scroll" role="tablist" aria-label="Mes">
        {MONTHS.map((name, i) => {
          const key = `${year}-${String(i + 1).padStart(2, '0')}`;
          const n = counts.get(key) ?? 0;
          // Enero y febrero solo aparecen si se están mirando, son el mes actual o tienen eventos.
          if (i < 2 && !n && key !== ym && key !== today.slice(0, 7)) return null;
          return (
            <button key={key} type="button" role="tab" aria-selected={key === ym} className={`pill sm${key === ym ? ' on' : ''}`} onClick={() => setYm(key)}>
              {name.slice(0, 3)}
              {n ? <i>{n}</i> : null}
            </button>
          );
        })}
      </div>
      <div className="pills scroll" aria-label="Sección">
        <button type="button" className={`pill sm${section ? '' : ' on'}`} aria-pressed={!section} onClick={() => setSection('')}>
          Todas
        </button>
        {SECTION_IDS.map((id) => (
          <button key={id} type="button" className={`pill sm${section === id ? ' on' : ''}`} aria-pressed={section === id} onClick={() => setSection(section === id ? '' : id)}>
            {SECTION_LABEL[id]}
          </button>
        ))}
        <span className="sep" />
        <button type="button" className={`pill sm${routine ? ' on' : ''}`} aria-pressed={routine} onClick={() => setRoutine(!routine)}>
          {routine ? 'Ocultar' : 'Ver'} rutina
        </button>
      </div>
      <div className="card nopad">
        <div className="cal">
          {DOW.map((d) => (
            <div key={d} className="cal-h">
              {d}
            </div>
          ))}
          {grid.map((date, i) => {
            const inMonth = date.slice(0, 7) === ym;
            const list = monthDayEvents(events, date, section);
            const rut = routine && inMonth && !section ? routineOf(date) : [];
            const tag = i % 7 === 0 ? weekTag(weeksOf(date), date) : '';
            const cls = ['cal-d', inMonth ? '' : 'out', date === today ? 'today' : '', i % 7 > 4 ? 'we' : '', inMonth && !list.length && !rut.length ? 'vac' : '', over === date ? 'over' : ''].filter(Boolean).join(' ');
            return (
              <div
                key={date}
                className={cls}
                onClick={dayOpen(date) ? () => setForm({ record: null, defaults: { date, monthly: true } }) : undefined}
                onDragOver={
                  dayOpen(date) && drag
                    ? (x) => {
                        x.preventDefault();
                        if (over !== date) setOver(date);
                      }
                    : undefined
                }
                onDragLeave={() => over === date && setOver(null)}
                onDrop={dayOpen(date) ? drop(date) : undefined}
                data-date={date}
              >
                <div className="cal-n">
                  <span>
                    {Number(date.slice(8, 10))}
                    <em> {DAY_NAMES[i % 7]}</em>
                  </span>
                  {tag ? <i className={`tag ${tag === 'Receso' ? 'gray' : 'blue'}`}>{tag}</i> : null}
                </div>
                {list.map((e) => {
                  const time = str(e.time).trim();
                  const showTime = time && !str(e.title).replace('.', ':').includes(time.slice(0, 5));
                  return (
                    <div
                      key={e.id}
                      className={`ev ${SECTION_CLASS[sectionOf(e)] ?? 'k-est'}`}
                      role="button"
                      tabIndex={0}
                      draggable={dayOpen(date)}
                      onDragStart={(x) => {
                        x.dataTransfer.effectAllowed = 'move';
                        x.dataTransfer.setData('text/plain', e.id);
                        setDrag(e.id);
                      }}
                      onDragEnd={() => setDrag(null)}
                      onClick={(x) => {
                        x.stopPropagation();
                        setForm({ record: e, defaults: { date } });
                      }}
                      onKeyDown={(k) => k.key === 'Enter' && setForm({ record: e, defaults: { date } })}
                    >
                      {showTime ? <span className="evh">{time.replace('-', '–')}</span> : null}
                      <b>{str(e.title)}</b>
                    </div>
                  );
                })}
                {rut.length ? (
                  <div className="rutbox" onClick={(x) => x.stopPropagation()}>
                    <span className="rutlbl">Rutina</span>
                    {rut.map((m) => (
                      <div key={m.id} className={`ev rut ${m.category === 'REFORZAMIENTO' ? 'k-ref' : m.category === 'TALLER_ACLE' ? 'k-tal' : (SECTION_CLASS[MEETING_GROUPS[meetingKind(m.title)].section] ?? 'k-func')}`}>
                        <span className="evh">{str(m.start)}</span>
                        {m.category === 'REUNION_FIJA' ? str(m.title) : routineShortTitle(m)}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      <Legend items={routine ? [...BASE_LEGEND, ['k-ref', 'Reforzamiento'], ['k-tal', 'Taller extraescolar']] : BASE_LEGEND} />
      {form && dayOpen(form.record ? str(form.record.date) : form.defaults.date) ? <ActividadForm record={form.record} defaults={form.defaults} onClose={() => setForm(null)} /> : null}
      {pairs ? <RepetidosModal pairs={pairs} onClose={() => setPairs(null)} /> : null}
      {form?.record && !dayOpen(str(form.record.date)) ? <ReadOnlyEvent e={form.record} onClose={() => setForm(null)} /> : null}
    </section>
  );
}

/** Detalle de un evento para quien no edita el calendario. */
function ReadOnlyEvent({ e, onClose }: { e: Rec; onClose: () => void }) {
  return (
    <Modal title={`${DAY_NAMES[isoWeekday(str(e.date)) - 1] ?? ''} ${dayMonth(str(e.date))}`} onClose={onClose}>
      <EventBubble e={e} />
    </Modal>
  );
}
