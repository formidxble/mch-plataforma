import { Cake } from 'lucide-react';
import { addDays, formatDate, inRange, longDate, sameWeekday, shortDay, todayIso } from '../../lib/dates';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Card, Empty, ExternalLink, Page, Status } from '../../ui/kit';
import { birthdaysBetween, courseNames, jornadaLabel } from '../../lib/gestionDiaria';
import { can } from '../../lib/nav';
import { useSelectedDay, useViewProfile } from '../../lib/vista';
import { activeOn, blocksFor, byStart, CORE_TABLES, coveragesOf } from './common';
import { HoyUtp } from './HoyUtp';

export function Hoy() {
  const { user } = useApp();
  const [date, setDate] = useSelectedDay();
  const [profile] = useViewProfile();
  if (can(user, 'core.gestion_edit') && profile === 'utp') return <HoyUtp date={date} setDate={setDate} />;
  return <MiDia date={date} setDate={setDate} />;
}

/** «Mi día» (perfil docente): horario propio, coberturas asignadas y actividades del colegio. */
function MiDia({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const { user } = useApp();
  const core = useTables(CORE_TABLES);
  const g = useTables(['schedule_blocks', 'calendar_events', 'absences', 'weekly_matrix', 'class_suspensions', 'leave_requests']);
  const users = byId(core.data.users ?? []);
  const courses = byId(core.data.courses ?? []);
  const spaces = byId(core.data.spaces ?? []);
  const myIds = [user.id, ...(user.replacesUserId ? [user.replacesUserId] : [])];

  const blocks = blocksFor(g.data.schedule_blocks ?? [], myIds, date);
  const absencesToday = activeOn(g.data.absences ?? [], date);
  const imAbsent = absencesToday.some((a) => a.user_id === user.id);
  const coverages = absencesToday.flatMap((a) => coveragesOf(a).filter((c) => c.user_id === user.id && (!c.date || c.date === date)).map((c) => ({ ...c, absent: str(a.user_id) })));
  const fullReplacement = absencesToday.filter((a) => a.replacement_mode === 'full_period' && a.replacement_user_id === user.id);
  const events = (g.data.calendar_events ?? []).filter((e) => e.date === date).sort((a, b) => str(a.time).localeCompare(str(b.time)));
  const matrix = (g.data.weekly_matrix ?? [])
    .filter((m) => sameWeekday(m.day, date) && inRange(date, m.valid_from || '0000-01-01', m.valid_to || '9999-12-31'))
    .filter((m) => !(Array.isArray(m.excluded_dates) && (m.excluded_dates as string[]).includes(date)))
    .filter((m) => !Array.isArray(m.participant_ids) || (m.participant_ids as string[]).length === 0 || (m.participant_ids as string[]).includes(user.id))
    .sort(byStart);
  const suspensions = activeOn(g.data.class_suspensions ?? [], date);
  const birthdays = birthdaysBetween(core.data.users ?? [], date, date);
  const pending = (g.data.leave_requests ?? []).filter((r) => r.user_id === user.id && r.status === 'pendiente').length;

  return (
    <Page
      title={date === todayIso() ? 'Hoy' : shortDay(date)}
      subtitle={longDate(date)}
      prev={{ label: 'Día anterior', onClick: () => setDate(addDays(date, -1)) }}
      next={{ label: 'Día siguiente', onClick: () => setDate(addDays(date, 1)) }}
      actions={
        date !== todayIso() ? (
          <button className="ghost" onClick={() => setDate(todayIso())}>
            Volver a hoy
          </button>
        ) : undefined
      }
    >
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      {imAbsent ? <div className="alert info">Tiene una ausencia registrada para este día.</div> : null}
      {fullReplacement.map((a) => (
        <div key={a.id} className="alert info">
          Reemplaza a {personName(users.get(str(a.user_id)))} durante todo el periodo ({formatDate(a.date_from)} – {formatDate(a.date_to)}).
        </div>
      ))}
      {suspensions.map((s) => (
        <div key={s.id} className="alert warn">
          Sin clases ({jornadaLabel(s.jornada).toLowerCase()}): {courseNames(s.courses, courses) || 'cursos indicados'} — {str(s.reason)}
        </div>
      ))}
      {birthdays.length ? (
        <div className="alert ok">
          <Cake size={16} aria-hidden="true" /> Cumpleaños {date === todayIso() ? 'de hoy' : 'del día'}: {birthdays.map((b) => personName(b.user)).join(', ')}
        </div>
      ) : null}
      <div className="grid two">
        <Card title="Mi horario">
          {blocks.length === 0 ? (
            <Empty>No hay bloques para este día.</Empty>
          ) : (
            <ul className="timeline">
              {blocks.map((b) => (
                <li key={b.id}>
                  <span className="time">
                    {str(b.start)}–{str(b.end)}
                  </span>
                  <span>
                    <strong>{str(b.subject) || str(b.type)}</strong> {b.course_id ? <Badge>{str(courses.get(str(b.course_id))?.name) || str(b.course_id)}</Badge> : null}
                    {b.user_id !== user.id ? <Badge tone="info">titular</Badge> : null}
                    {b.space_id ? <span className="muted small"> · {str(spaces.get(str(b.space_id))?.name)}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Coberturas asignadas">
          {coverages.length === 0 ? (
            <Empty>Sin coberturas para este día.</Empty>
          ) : (
            <ul className="timeline">
              {coverages.map((c, i) => (
                <li key={i}>
                  <span className="time">
                    {c.start}–{c.end}
                  </span>
                  <span>
                    Cubre a <strong>{personName(users.get(c.absent))}</strong>
                    {c.material && typeof c.material === 'object' ? <span className="block small">Material: {str((c.material as Record<string, unknown>).instructions)}</span> : null}
                    {c.material ? <ExternalLink href={(c.material as Record<string, unknown>).link}>Abrir enlace</ExternalLink> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Actividades del colegio">
          {events.length === 0 && matrix.length === 0 ? (
            <Empty>Sin actividades registradas.</Empty>
          ) : (
            <ul className="timeline">
              {matrix.map((m) => (
                <li key={m.id}>
                  <span className="time">
                    {str(m.start)}–{str(m.end)}
                  </span>
                  <span>
                    {str(m.title)} <Badge>{str(m.category) || 'permanente'}</Badge>
                  </span>
                </li>
              ))}
              {events.map((e) => (
                <li key={e.id}>
                  <span className="time">{str(e.time) || 'Todo el día'}</span>
                  <span>
                    {str(e.title)} <Badge tone="info">{str(e.section)}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Accesos rápidos">
          <div className="quick">
            <a className="button-like" href="#/permisos">
              Solicitar permiso{pending ? ` (${pending} pendiente${pending > 1 ? 's' : ''})` : ''}
            </a>
            <a className="button-like" href="#/espacios">
              Reservar espacio
            </a>
            <a className="button-like" href="#/semana">
              Ver semana
            </a>
          </div>
        </Card>
      </div>
    </Page>
  );
}
