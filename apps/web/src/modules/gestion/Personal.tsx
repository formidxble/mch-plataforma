/** Ficha de un funcionario (Datos y nóminas → Funcionarios): cargo, horas declaradas y horario semanal. */
import { addDays, mondayOf, sameWeekday, todayIso } from '../../lib/dates';
import { birthdayLabel, BLOCK_TYPE_LABEL, declaredHours, estamentos, fmtHours, personName, scheduleHours } from '../../lib/gestionDiaria';
import type { Rec } from '../../lib/sync';
import { str } from '../../ui/context';
import { Card, Empty, Modal } from '../../ui/kit';

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];

export function Ficha({ u, blocks, courses, seeHours, onClose }: { u: Rec; blocks: Rec[]; courses: Map<string, Rec>; seeHours: boolean; onClose: () => void }) {
  const mine = blocks.filter((b) => b.user_id === u.id);
  const sched = scheduleHours(blocks, u.id);
  const decl = declaredHours(u);
  const monday = mondayOf(todayIso());
  const jefatura = [...courses.values()].filter((c) => c.profesor_jefe_id === u.id).map((c) => str(c.name));
  return (
    <Modal title={personName(u)} onClose={onClose} wide>
      <dl className="details">
        <div>
          <dt>Cargo</dt>
          <dd>{str(u.cargo) || '—'}</dd>
        </div>
        <div>
          <dt>Departamento</dt>
          <dd>{str(u.departamento) || '—'}</dd>
        </div>
        <div>
          <dt>Estamento</dt>
          <dd>{estamentos(u).join(', ') || '—'}</dd>
        </div>
        <div>
          <dt>Correo</dt>
          <dd>{str(u.email) || '—'}</dd>
        </div>
        <div>
          <dt>Cumpleaños</dt>
          <dd>{birthdayLabel(u.cumpleanos) || '—'}</dd>
        </div>
        {jefatura.length ? (
          <div>
            <dt>Profesor(a) jefe</dt>
            <dd>{jefatura.join(', ')}</dd>
          </div>
        ) : null}
      </dl>
      <div className="grid two">
        {seeHours ? (
          <Card title="Horas de contrato (semanales)">
            {decl ? (
              <div className="stats compact">
                <div className="stat">
                  <strong>{fmtHours(decl.contrato)}</strong>
                  <span>Contrato</span>
                </div>
                <div className="stat blue">
                  <strong>{fmtHours(decl.lectivas)}</strong>
                  <span>Lectivas</span>
                </div>
                <div className="stat green">
                  <strong>{fmtHours(decl.no_lectivas)}</strong>
                  <span>No lectivas</span>
                </div>
              </div>
            ) : (
              <Empty>Sin horas registradas.</Empty>
            )}
            <p className="muted small">Se editan en Mantenimiento → Usuarios y permisos.</p>
          </Card>
        ) : null}
        <Card title={`Horario cargado: ${fmtHours(sched.total)} h semanales`}>
          {sched.byType.length === 0 ? <Empty>Sin bloques de horario.</Empty> : null}
          <ul className="plain-list">
            {sched.byType.map((t) => (
              <li key={t.type} className="row between">
                <span>{t.label}</span>
                <strong>{fmtHours(t.hours)} h</strong>
              </li>
            ))}
          </ul>
          <p className="muted small">Horas cronológicas según los bloques del horario (la colación no se suma al total).</p>
        </Card>
      </div>
      {mine.length ? (
        <Card title="Horario semanal">
          <div className="mini-week">
            {DAYS.map((d, i) => {
              const day = mine.filter((b) => sameWeekday(b.day, addDays(monday, i))).sort((a, b) => str(a.start).localeCompare(str(b.start)));
              return (
                <div key={d}>
                  <h4>{d}</h4>
                  {day.length === 0 ? <span className="muted small">—</span> : null}
                  {day.map((b) => (
                    <div key={b.id} className={`mini-block t-${str(b.type)}`} title={str(b.subject)}>
                      <b>
                        {str(b.start)}–{str(b.end)}
                      </b>{' '}
                      {BLOCK_TYPE_LABEL[str(b.type)] ?? str(b.type)}
                      {b.course_id ? <small> · {str(courses.get(str(b.course_id))?.name)}</small> : null}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}
    </Modal>
  );
}
