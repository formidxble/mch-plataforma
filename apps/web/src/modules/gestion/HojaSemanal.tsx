/** Hoja semanal en carta apaisada: actividades de estudiantes y de funcionarios por día, para imprimir o guardar en PDF. */
import { addDays, formatDate, isoWeekday, mondayOf, todayIso } from '../../lib/dates';
import { weekSheet, type Bubble } from '../../lib/gestionDiaria';
import { str, useTables } from '../../ui/context';
import { Page, Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { PrintDoc } from './PrintDoc';

const DAY = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const dayLabel = (iso: string) => `${DAY[isoWeekday(iso) - 1] ?? ''} ${Number(iso.slice(8, 10))}`;

function Bubbles({ list }: { list: Bubble[] }) {
  if (list.length === 0) return <span className="sheet-empty">—</span>;
  return (
    <>
      {list.map((b, i) => (
        <div key={i} className={`bubble k-${b.kind}`}>
          {b.time ? <b>{b.time} </b> : null}
          {b.title}
          {b.sub ? <small>{b.sub}</small> : null}
        </div>
      ))}
    </>
  );
}

export function HojaSemanal({ lunes }: { lunes: string }) {
  const monday = /^\d{4}-\d{2}-\d{2}$/.test(lunes) ? mondayOf(lunes) : mondayOf(todayIso());
  const core = useTables(['users', 'courses']);
  const g = useTables(['calendar_events', 'class_suspensions', 'school_weeks']);
  const days = weekSheet({ monday, users: core.data.users ?? [], courses: core.data.courses ?? [], events: g.data.calendar_events ?? [], suspensions: g.data.class_suspensions ?? [] });
  const week = (g.data.school_weeks ?? []).find((w) => str(w.inicio) <= monday && monday <= str(w.fin));
  const weekLabel = week ? str(week.etiqueta) || `Semana ${Number(str(week.id).slice(-2)) || ''}`.trim() : '';
  const range = `${formatDate(monday)} al ${formatDate(addDays(monday, 4))}`;
  const go = (d: string) => navigate(`/semana/hoja/${d}`);
  return (
    <Page
      title="Hoja semanal"
      subtitle={range}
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
      <PrintDoc title="Actividades de la semana" subtitle={range} right={weekLabel} landscape>
        <div className="sheet">
          <div className="sheet-row sheet-head">
            {days.map((d) => (
              <div key={d.date}>{dayLabel(d.date)}</div>
            ))}
          </div>
          <div className="sheet-band">Actividades estudiantes</div>
          <div className="sheet-row">
            {days.map((d) => (
              <div key={d.date}>
                <span className="sheet-day">{dayLabel(d.date)}</span>
                <Bubbles list={d.students} />
              </div>
            ))}
          </div>
          <div className="sheet-band">Actividades funcionarios</div>
          <div className="sheet-row">
            {days.map((d) => (
              <div key={d.date}>
                <span className="sheet-day">{dayLabel(d.date)}</span>
                <Bubbles list={d.staff} />
              </div>
            ))}
          </div>
        </div>
      </PrintDoc>
    </Page>
  );
}
