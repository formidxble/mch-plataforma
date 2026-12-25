/** PDF carta de la Semana: las mismas bandas y tarjetas en carta apaisada, para imprimir o guardar en PDF. */
import type { ReactNode } from 'react';
import { addDays, isoWeekday, mondayOf, todayIso } from '../../lib/dates';
import { courseNames, jornadaLabel } from '../../lib/gestionDiaria';
import { weekModel, type WeekDay } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useTables } from '../../ui/context';
import { Page, Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { activeOn } from './common';
import { PrintDoc } from './PrintDoc';
import { readChrono, useNames, WEEK_TABLES, workWeek } from './Semana';
import { BirthdayCard, BlockCard, EventCard, LEGEND, Legend, RoutineCard } from './SemanaCards';
import './semana.css';

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];

export function HojaSemanal({ lunes }: { lunes: string }) {
  const monday = /^\d{4}-\d{2}-\d{2}$/.test(lunes) ? mondayOf(lunes) : mondayOf(todayIso());
  const core = useTables(['users', 'courses', 'spaces']);
  const g = useBooks(WEEK_TABLES, workWeek(monday));
  const names = useNames();
  const chrono = readChrono();
  const model = weekModel({ monday, events: g.data.calendar_events ?? [], matrix: g.data.weekly_matrix ?? [], users: core.data.users ?? [], absences: g.data.absences ?? [], weeks: g.data.school_weeks ?? [] });
  const courses = byId(core.data.courses ?? []);
  const go = (d: string) => navigate(`/semana/hoja/${d}`);
  const card = (e: Rec, fixed: Rec | null) => <EventCard key={e.id} e={e} fixed={fixed} names={names} />;
  const suspensions = (d: WeekDay) =>
    activeOn(g.data.class_suspensions ?? [], d.date).map((x) => (
      <div key={x.id} className="ev grp k-nota">
        <b className="gt">Sin clases ({jornadaLabel(x.jornada).toLowerCase()})</b>
        <div className="gl">
          {courseNames(x.courses, courses)}
          {str(x.reason) ? <span className="lug"> · {str(x.reason)}</span> : null}
        </div>
      </div>
    ));
  const row = (cls: string, body: (d: WeekDay) => ReactNode) =>
    model.days.map((d, i) => (
      <div key={`${cls}-${d.date}`} className={`wk-cell ${cls}${i === 4 ? ' u' : ''}`}>
        <span className="dlbl">
          {DAYS[i]} {dayMonth(d.date)}
        </span>
        {body(d)}
      </div>
    ));
  const hasInfo = model.days.some((d) => d.info.length || d.birthdays.length || activeOn(g.data.class_suspensions ?? [], d.date).length);
  const hasRef = model.days.some((d) => d.ref.length);
  const hasTal = model.days.some((d) => d.tal.length);
  const info = (d: WeekDay) => (
    <>
      {d.info.map((e) => card(e, null))}
      {suspensions(d)}
      <BirthdayCard list={d.birthdays} />
    </>
  );

  return (
    <Page
      title="PDF carta"
      subtitle={`${model.title} · ${model.subtitle}`}
      prev={{ label: 'Semana anterior', onClick: () => go(addDays(monday, -7)) }}
      next={{ label: 'Semana siguiente', onClick: () => go(addDays(monday, 7)) }}
      actions={
        <div className="row wrap">
          <a className="button-like ghost" href="#/semana">
            Volver a Semana
          </a>
          <button onClick={() => window.print()}>Imprimir o PDF</button>
        </div>
      }
    >
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      {g.ready ? <PrintDoc title="Actividades de la semana" subtitle={model.subtitle} right={model.title} landscape>
        <div className="card nopad semana hoja">
          <div className="wk2">
            {model.days.map((d, i) => (
              <div key={d.date} className="wk-d">
                <b>{DAYS[i]}</b>
                <span>{dayMonth(d.date)}</span>
                {d.absences && isoWeekday(d.date) <= 5 ? <i className="tag pink">{d.absences} aus.</i> : null}
              </div>
            ))}
            {chrono ? (
              row('fila-crono', (d) => (
                <>
                  {info(d)}
                  {d.chrono.map((b, n) => (
                    <BlockCard key={b.kind === 'event' ? b.e.id : `${b.kind}-${n}`} b={b} names={names} render={card} />
                  ))}
                </>
              ))
            ) : (
              <>
                {hasInfo ? row('fila-info', info) : null}
                <div className="secbar">Actividades estudiantes</div>
                {row('', (d) => d.students.map((e) => card(e, null)))}
                <div className="secbar">Actividades funcionarios</div>
                {row('', (d) =>
                  d.staff.map((b, n) => <BlockCard key={b.kind === 'event' ? b.e.id : `${b.kind}-${n}`} b={b} names={names} render={card} />),
                )}
                {hasRef || hasTal ? <div className="secbar">Talleres y reforzamientos</div> : null}
                {hasRef ? row('fila-tal', (d) => <RoutineCard kind="ref" items={d.ref} names={names} />) : null}
                {hasTal ? row('fila-tal', (d) => <RoutineCard kind="tal" items={d.tal} names={names} />) : null}
              </>
            )}
          </div>
        </div>
        <Legend items={LEGEND} />
      </PrintDoc> : null}
    </Page>
  );
}
