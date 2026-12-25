/** Parte diario: ausencias y coberturas, cursos sin clases, actividades, talleres y cumpleaños de un día. */
import { useSelectedDay } from '../../lib/vista';
import { addDays, isoWeekday, longDate, todayIso } from '../../lib/dates';
import { dailyReport, reportText } from '../../lib/gestionDiaria';
import { useBooks, YearNotice } from '../../ui/books';
import { str, useApp, useTables } from '../../ui/context';
import { Page, Status } from '../../ui/kit';
import { CORE_TABLES } from './common';
import { PrintDoc } from './PrintDoc';

const REPORT_TABLES = ['absences', 'class_suspensions', 'calendar_events', 'weekly_matrix', 'school_weeks'];

/** Día hábil siguiente o anterior (salta sábado y domingo). */
function stepWorkday(date: string, dir: 1 | -1): string {
  let d = addDays(date, dir);
  while (isoWeekday(d) > 5) d = addDays(d, dir);
  return d;
}

export function ParteDiario() {
  const { toast } = useApp();
  const [date, setDate] = useSelectedDay();
  const core = useTables(CORE_TABLES);
  const g = useBooks(REPORT_TABLES, [date]);
  const groups = dailyReport({
    date,
    users: core.data.users ?? [],
    courses: core.data.courses ?? [],
    spaces: core.data.spaces ?? [],
    absences: g.data.absences ?? [],
    suspensions: g.data.class_suspensions ?? [],
    events: g.data.calendar_events ?? [],
    matrix: g.data.weekly_matrix ?? [],
  });
  const week = (g.data.school_weeks ?? []).find((w) => str(w.inicio) <= date && date <= str(w.fin));
  const weekLabel = week ? str(week.etiqueta) || `Semana ${Number(str(week.id).slice(-2)) || ''}`.trim() : '';
  const title = `Parte diario · ${longDate(date)}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(reportText(title, groups));
      toast('Parte diario copiado.', 'ok');
    } catch {
      toast('No se pudo copiar. Use «Imprimir».', 'error');
    }
  };
  return (
    <Page
      title="Parte diario"
      subtitle={longDate(date)}
      prev={{ label: 'Día hábil anterior', onClick: () => setDate(stepWorkday(date, -1)) }}
      next={{ label: 'Día hábil siguiente', onClick: () => setDate(stepWorkday(date, 1)) }}
      actions={
        <div className="row wrap">
          {date !== todayIso() ? (
            <button className="ghost" onClick={() => setDate(todayIso())}>
              Hoy
            </button>
          ) : null}
          <button className="ghost" disabled={!g.ready} onClick={() => void copy()}>
            Copiar texto
          </button>
          <button onClick={() => window.print()}>Imprimir o PDF</button>
        </div>
      }
    >
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      {g.ready ? <PrintDoc title="Parte diario" subtitle={longDate(date)} right={weekLabel}>
        {groups.length === 0 ? <p className="muted">Sin novedades registradas para este día.</p> : null}
        <table className="report-table">
          <tbody>
            {groups.map((grp) => [
              <tr key={grp.title} className="report-group">
                <th colSpan={2}>{grp.title}</th>
              </tr>,
              ...grp.rows.map((r, i) => (
                <tr key={`${grp.title}-${i}`}>
                  <td className={`report-when ${r.warn ? 'warn' : ''}`}>{r.when}</td>
                  <td>
                    {r.lines.map((l, j) => (
                      <div key={j} className={j ? 'muted small' : ''}>
                        {l}
                      </div>
                    ))}
                  </td>
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </PrintDoc> : null}
    </Page>
  );
}
