/**
 * Trámites: «Permisos administrativos» y «Licencias médicas», como en la plataforma publicada. Calendario del mes
 * de lunes a viernes, vigentes y próximos, conteo anual por funcionario y la tabla de licencias del mes con sus
 * reemplazos. Gestión registra y edita las ausencias; el resto del personal ve «Solicitar permiso».
 */
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  ADMIN_KINDS,
  adminDatesText,
  adminDaysByUser,
  calendarDays,
  currentAndUpcoming,
  dayMonth2,
  fmtDays,
  from,
  LICENSE_KIND,
  licenseDaysByUser,
  monthTitle,
  monthWeeks,
  ofMonth,
  onDay,
  PHASE_LABEL,
  periodsText,
  periodText,
  phaseOf,
  replacementText,
  shiftMonth,
  surnameKey,
  to,
} from '../../lib/ausencias';
import { absenceKind } from '../../lib/cobertura';
import { todayIso } from '../../lib/dates';
import { shortName } from '../../lib/revisionDatos';
import type { Rec } from '../../lib/sync';
import { useBooks, YearNotice } from '../../ui/books';
import { str, useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { AbsenceEditor, ReplacementModal } from './Ausencia';
import { PendingRequests } from './Permisos';
import './tramites.css';

const people = (n: number) => `${n} persona${n === 1 ? '' : 's'}`;
const DOW = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'];
/** Motivos que no son licencia ni día administrativo («Incluir otras ausencias»). */
const isOther = (a: Rec) => str(a.kind) !== LICENSE_KIND && !ADMIN_KINDS.includes(str(a.kind));

function useTramites() {
  const { info, sync } = useApp();
  const core = useTables(['users', 'courses']);
  const today = todayIso();
  const activeYear = info.activeYear;
  // Parte en el mes de hoy: su año puede ser el activo o uno recién cerrado (28 al 31 de diciembre).
  const [ym, setYm] = useState(today.slice(0, 7));
  const users = useMemo(() => new Map((core.data.users ?? []).map((u) => [u.id, u])), [core.data.users]);
  const courses = useMemo(() => new Map((core.data.courses ?? []).map((c) => [c.id, c])), [core.data.courses]);
  const nameOfId = (id: string) => shortName(users.get(id));
  const nameOf = (a: Rec) => (a.user_id ? nameOfId(str(a.user_id)) : '') || str(a.name) || 'Sin nombre';
  /** Clave de orden: primero el tipo (administrativo, licencia, otra) y después el apellido. */
  const order = (a: Rec) => `${ADMIN_KINDS.includes(str(a.kind)) ? 0 : str(a.kind) === LICENSE_KIND ? 1 : 2} ${surnameKey(users.get(str(a.user_id)), str(a.name))}`;
  const courseName = (id: string) => str(courses.get(id)?.name);
  const staff = { users: core.data.users ?? [], nameOf: nameOfId };
  /**
   * Los conteos siguen al año del mes que se está mirando. Una ausencia queda en el libro que estaba activo al
   * registrarla, así que se suman el libro de ese año, el anterior y el activo.
   */
  const year = Number(ym.slice(0, 4));
  const g = useBooks(['absences'], [`${ym}-15`]);
  /** «Vigentes y próximos» se mide desde hoy, sin importar el mes que se mira. */
  const now = useBooks(['absences'], [today, `${activeYear}-06-15`]);
  const refreshAll = async () => {
    await Promise.all([core.refresh(), g.refresh(), now.refresh()]);
    if (g.status(year) === 'error') throw new Error('sin respuesta');
  };

  const absences = g.data.absences ?? [];
  /** Un 0 solo se muestra si la nómina y los libros que hacen falta llegaron del servidor. */
  const consulted = sync.isSynced('users') && g.status(year) === 'ok' && !g.missing.length;
  const counts: 'ok' | 'loading' | 'none' = consulted ? 'ok' : ['none', 'error'].includes(g.status(year)) || g.error || core.error ? 'none' : 'loading';
  return { core, g, today, year, activeYear, ym, setYm, staff, order, nameOf, nameOfId, courseName, absences, current: now.data.absences ?? [], counts, refreshAll };
}

type Ctx = ReturnType<typeof useTramites>;
type Open = { kind: 'new'; date: string; defaultKind: string } | { kind: 'ficha'; absence: Rec } | null;

/** Mes anterior, mes que se muestra (clic: vuelve al mes de hoy) y mes siguiente. */
function MonthNav({ ym, today, setYm }: { ym: string; today: string; setYm: (v: string) => void }) {
  return (
    <div className="mnav" role="group" aria-label="Mes">
      <button className="ibtn" onClick={() => setYm(shiftMonth(ym, -1))} aria-label="Mes anterior">
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <button className="mnav-l" title="Volver al mes actual" onClick={() => setYm(today.slice(0, 7))}>
        {monthTitle(ym)}
      </button>
      <button className="ibtn" onClick={() => setYm(shiftMonth(ym, 1))} aria-label="Mes siguiente">
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function Head({ c, title, subtitle, action, onAdd }: { c: Ctx; title: string; subtitle: string; action?: string; onAdd?: () => void }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        <p className="muted">
          {monthTitle(c.ym)} {c.ym.slice(0, 4)} · {subtitle}
        </p>
      </div>
      <div className="row">
        <MonthNav ym={c.ym} today={c.today} setYm={c.setYm} />
        {action && onAdd ? (
          <button className="btn sm dark" onClick={onAdd}>
            <Plus size={14} aria-hidden="true" /> {action}
          </button>
        ) : null}
      </div>
    </header>
  );
}

/** Calendario del mes con un chip por ausencia; clic en el chip abre su ficha y en el día vacío registra. */
function MonthCalendar({ c, list, chipClass, label, onDayClick, onChip }: { c: Ctx; list: Rec[]; chipClass: (a: Rec) => string; label: (a: Rec) => string; onDayClick?: (date: string) => void; onChip: (a: Rec) => void }) {
  const weeks = monthWeeks(c.ym);
  return (
    <div className="cal5" role="table" aria-label={`Calendario de ${monthTitle(c.ym)}`}>
      <div className="cal5-h" role="row">
        {DOW.map((d) => (
          <div key={d} role="columnheader">
            {d}
          </div>
        ))}
      </div>
      {weeks.map((w) => (
        <div key={w[0]!.date} className="cal5-w" role="row">
          {w.map(({ date, inMonth }) => {
            const items = onDay(list, date, null).sort((a, b) => c.order(a).localeCompare(c.order(b), 'es'));
            return (
              <div
                key={date}
                role="cell"
                className={`cal5-d${inMonth ? '' : ' out'}${onDayClick ? ' can' : ''}`}
                onClick={onDayClick ? (e) => e.target === e.currentTarget && onDayClick(date) : undefined}
              >
                <div className="cal5-n">
                  <span className={date === c.today ? 'hoy' : undefined}>{Number(date.slice(8, 10))}</span>
                  {items.length ? <span className="cal5-c">{items.length}</span> : null}
                </div>
                {items.map((a) => (
                  <button key={a.id} className={`lic-chip ${chipClass(a)}`} title={`${c.nameOf(a)} · ${absenceKind(a.kind)} · ${rangeText(a)}`} onClick={() => onChip(a)}>
                    {label(a)}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** «04 Mar» o «04 Mar al 09 Mar». */
const rangeText = (a: Rec) => (from(a) === to(a) ? dayMonth2(from(a)) : `${dayMonth2(from(a))} al ${dayMonth2(to(a))}`);

/** Fila de «vigentes y próximos»: días hábiles para los administrativos y corridos para el resto. */
function UpcomingRow({ c, a, onOpen }: { c: Ctx; a: Rec; onOpen: () => void }) {
  const rep = replacementText(a, c.nameOfId, c.courseName);
  const n = calendarDays(a);
  return (
    <button className={`lic-row ${str(a.kind) === LICENSE_KIND ? 'lic' : isOther(a) ? 'otra' : 'adm'}`} onClick={onOpen}>
      <span className="dot sq" aria-hidden="true" />
      <span className="lr-n">{c.nameOf(a)}</span>
      <span>{absenceKind(a.kind)}</span>
      <span>
        {ADMIN_KINDS.includes(str(a.kind)) ? periodText(a) : `${rangeText(a)} · ${n} día${n === 1 ? '' : 's'}`}
        {from(a) <= c.today ? (
          <>
            {' · '}
            <b>en curso</b>
          </>
        ) : null}
      </span>
      <span className={rep ? undefined : 'sin-r'}>{rep || 'Sin reemplazo'}</span>
    </button>
  );
}

function Modals({ open, setOpen, c }: { open: Open; setOpen: (o: Open) => void; c: Ctx }) {
  const users = c.core.data.users ?? [];
  if (!open) return null;
  if (open.kind === 'new') return <AbsenceEditor record={null} users={users} defaultDate={open.date} defaultKind={open.defaultKind} onClose={() => setOpen(null)} />;
  return <ReplacementModal absence={open.absence} users={users} onClose={() => setOpen(null)} />;
}

function RefreshButton({ c }: { c: Ctx }) {
  const { toast } = useApp();
  return (
    <button
      className="btn sm"
      onClick={() =>
        void c
          .refreshAll()
          .then(() => toast('Datos actualizados.', 'ok'))
          .catch(() => toast('No se pudo actualizar.', 'error'))
      }
    >
      Actualizar desde la Hoja
    </button>
  );
}

const ficha = (a: Rec): Open => ({ kind: 'ficha', absence: a });

/** Reemplaza los conteos cuando los datos del año no se han consultado: nunca se muestran ceros sin respaldo. */
function YearGap({ c, kinds = [] }: { c: Ctx; kinds?: string[] }) {
  if (c.counts === 'loading') return <p className="muted sm">Cargando datos de {c.year}…</p>;
  if (c.g.status(c.year) !== 'none')
    return (
      <p className="muted sm">
        No se pudieron consultar todos los datos de {c.year}: sin ellos no se muestra el conteo. Pulsa «Actualizar desde la Hoja».
      </p>
    );
  const crossing = c.absences.some((a) => kinds.includes(str(a.kind)) && from(a) <= `${c.year}-12-31` && to(a) >= `${c.year}-01-01`);
  return (
    <p className="muted sm">
      No hay datos de {c.year}.{crossing ? ` Las ausencias de ${c.year} que se ven en el calendario están registradas en el año escolar ${c.activeYear}.` : ''}
    </p>
  );
}

/** Vista de gestión (perfil UTP). Con el perfil Docente, Shell abre `PermisoDocente` en la misma dirección. */
export function PermisosAdm() {
  const c = useTramites();
  const [open, setOpen] = useState<Open>(null);
  const admin = c.absences.filter((a) => ADMIN_KINDS.includes(str(a.kind)));
  const upcoming = currentAndUpcoming(c.current, c.today, ADMIN_KINDS);
  const summary = adminDaysByUser(c.absences, c.year, c.nameOf, c.staff);
  const add = (date: string) => setOpen({ kind: 'new', date, defaultKind: 'administrativo' });
  return (
    <section className="page act tram-page">
      <Head c={c} title="Permisos administrativos" subtitle="solicitudes pendientes y días administrativos registrados" action="Registrar permiso" onAdd={() => add(c.ym === c.today.slice(0, 7) ? c.today : `${c.ym}-01`)} />
      <Status loading={c.g.loading} error={c.g.error} onRetry={() => void c.g.refresh()} />
      {c.year < c.activeYear && c.counts === 'ok' ? (
        <YearNotice g={c.g}>
          Lo que sigue vigente o llega a {c.activeYear} sí se puede cambiar, y lo nuevo queda guardado en {c.activeYear}.
        </YearNotice>
      ) : null}
      <PendingRequests nameOf={c.nameOfId} />
      <MonthCalendar c={c} list={admin} chipClass={() => 'adm'} label={(a) => `${c.nameOf(a)}${str(a.kind) === 'admin_medio' ? ' ½' : ''}`} onDayClick={add} onChip={(a) => setOpen(ficha(a))} />
      <div className="card g-card">
        <div className="g-ch"><h3>Permisos vigentes y próximos</h3></div>
        {upcoming.length === 0 ? <p className="muted sm">No hay permisos administrativos vigentes.</p> : null}
        {upcoming.map((a) => (
          <UpcomingRow key={a.id} c={c} a={a} onOpen={() => setOpen(ficha(a))} />
        ))}
      </div>
      <div className="card g-card">
        <div className="g-ch">
          <h3>Días administrativos {c.year} por funcionario</h3>
          <RefreshButton c={c} />
        </div>
        {c.counts !== 'ok' ? (
          <YearGap c={c} kinds={ADMIN_KINDS} />
        ) : summary.rows.length === 0 ? (
          <p className="muted sm">Aún no hay días administrativos registrados en {c.year}.</p>
        ) : (
          <div className="tbl-wrap">
            <table className="adm-tbl">
              <thead>
                <tr>
                  <th>Funcionario/a</th>
                  <th className="num">Días completos</th>
                  <th className="num">Medios días</th>
                  <th className="num">Total</th>
                  <th>Fechas</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => (
                  <tr key={r.userId || r.name} className={r.total ? undefined : 'cero'}>
                    <th scope="row">{r.name}</th>
                    <td className="num">{r.full}</td>
                    <td className="num">{r.half}</td>
                    <td className="num b">{fmtDays(r.total)}</td>
                    <td className="muted sm">{adminDatesText(r)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total colegio</th>
                  <td className="num">{summary.full}</td>
                  <td className="num">{summary.half}</td>
                  <td className="num b">{fmtDays(summary.total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {c.counts === 'ok' ? (
          <p className="muted sm tbl-note">
            {people(summary.rows.length)}: {summary.rows.filter((r) => !r.total).length} sin días administrativos en {c.year}. Solo cuentan los días de lunes a viernes, y cada medio día vale 0,5.
          </p>
        ) : null}
      </div>
      <Modals open={open} setOpen={setOpen} c={c} />
    </section>
  );
}

export function Licencias() {
  const c = useTramites();
  const [open, setOpen] = useState<Open>(null);
  const [others, setOthers] = useState(false);
  const visible = (a: Rec) => str(a.kind) === LICENSE_KIND || (others && isOther(a));
  const shown = c.absences.filter(visible);
  const month = ofMonth(c.absences, c.ym, [LICENSE_KIND]).sort((a, b) => from(a).localeCompare(from(b)) || c.order(a).localeCompare(c.order(b), 'es'));
  const upcoming = currentAndUpcoming(c.current.filter(visible), c.today, null);
  const summary = licenseDaysByUser(c.absences, c.year, c.nameOf, c.staff);
  const add = (date: string, defaultKind = LICENSE_KIND) => setOpen({ kind: 'new', date, defaultKind });
  const defaultDate = c.ym === c.today.slice(0, 7) ? c.today : `${c.ym}-01`;
  return (
    <section className="page act tram-page">
      <Head c={c} title="Licencias médicas" subtitle="licencias médicas vigentes, historial y días corridos" action="Registrar licencia" onAdd={() => add(defaultDate)} />
      <Status loading={c.g.loading} error={c.g.error} onRetry={() => void c.g.refresh()} />
      {c.year < c.activeYear && c.counts === 'ok' ? (
        <YearNotice g={c.g}>
          Lo que sigue vigente o llega a {c.activeYear} sí se puede cambiar, y lo nuevo queda guardado en {c.activeYear}.
        </YearNotice>
      ) : null}
      <div className="pills" role="group" aria-label="Ausencias en el calendario">
        <button className={`pill lic-p${others ? '' : ' on'}`} aria-pressed={!others} onClick={() => setOthers(false)}>
          <span className="sqr" aria-hidden="true" /> Solo licencias médicas
        </button>
        <button className={`pill${others ? ' on' : ''}`} aria-pressed={others} onClick={() => setOthers(true)}>
          Incluir otras ausencias
        </button>
      </div>
      <MonthCalendar c={c} list={shown} chipClass={(a) => (str(a.kind) === LICENSE_KIND ? 'lic' : 'otra')} label={c.nameOf} onDayClick={(d) => add(d)} onChip={(a) => setOpen(ficha(a))} />
      <div className="card g-card">
        <div className="g-ch">
          <h3>Licencias médicas de {monthTitle(c.ym).toLowerCase()}</h3>
          <button className="btn sm" onClick={() => add(defaultDate, 'administrativo')}>
            <Plus size={14} aria-hidden="true" /> Registrar ausencia
          </button>
        </div>
        {month.length === 0 ? (
          c.counts === 'ok' ? <p className="muted sm">No hay licencias médicas en este mes.</p> : <YearGap c={c} />
        ) : (
          <div className="tbl-wrap">
            <table className="adm-tbl lic-tbl">
              <thead>
                <tr>
                  <th>Funcionario/a</th>
                  <th>Inicio</th>
                  <th>Término</th>
                  <th>Días</th>
                  <th>Reemplazos</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {month.map((a) => {
                  const phase = phaseOf(a, c.today);
                  const rep = replacementText(a, c.nameOfId, c.courseName);
                  return (
                    <tr key={a.id} className="can" onClick={() => setOpen(ficha(a))}>
                      <th scope="row">
                        <button className="lnk">
                          {c.nameOf(a)}
                        </button>
                      </th>
                      <td>{dayMonth2(from(a))}</td>
                      <td>{dayMonth2(to(a))}</td>
                      <td>{calendarDays(a)}</td>
                      <td className={rep ? undefined : 'sin-r'}>{rep || 'Sin reemplazo · asignar'}</td>
                      <td>
                        <span className={`tag ${phase === 'terminada' ? 'gray' : phase === 'vigente' ? 'red' : 'blue'}`}>{PHASE_LABEL[phase]}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="card g-card">
        <div className="g-ch"><h3>Licencias vigentes y próximas</h3></div>
        {upcoming.length === 0 ? <p className="muted sm">No hay licencias médicas vigentes.</p> : null}
        {upcoming.map((a) => (
          <UpcomingRow key={a.id} c={c} a={a} onOpen={() => setOpen(ficha(a))} />
        ))}
      </div>
      <div className="card g-card">
        <div className="g-ch">
          <h3>Días de licencia médica {c.year} por funcionario</h3>
          <RefreshButton c={c} />
        </div>
        {c.counts !== 'ok' ? (
          <YearGap c={c} kinds={[LICENSE_KIND]} />
        ) : summary.rows.length === 0 ? (
          <p className="muted sm">Aún no hay licencias médicas registradas en {c.year}.</p>
        ) : (
          <div className="tbl-wrap">
            <table className="adm-tbl">
              <thead>
                <tr>
                  <th>Funcionario/a</th>
                  <th className="num">Licencias</th>
                  <th className="num">Días corridos</th>
                  <th className="num">Días hábiles</th>
                  <th>Períodos</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((r) => (
                  <tr key={r.userId || r.name} className={r.count ? undefined : 'cero'}>
                    <th scope="row">{r.name}</th>
                    <td className="num">{r.count}</td>
                    <td className="num b">{r.calendarDays}</td>
                    <td className="num">{r.workDays}</td>
                    <td className="muted sm">{periodsText(r)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total colegio</th>
                  <td className="num">{summary.count}</td>
                  <td className="num b">{summary.calendarDays}</td>
                  <td className="num">{summary.workDays}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {c.counts === 'ok' ? (
          <p className="muted sm tbl-note">
            {people(summary.rows.length)}: {summary.rows.filter((r) => r.count).length} con licencia médica en {c.year}. Los días corridos se cuentan dentro del año; los hábiles, de lunes a viernes.
          </p>
        ) : null}
      </div>
      <Modals open={open} setOpen={setOpen} c={c} />
    </section>
  );
}
