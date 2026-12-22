/** Personal: directorio con cargo, departamento, estamento y cumpleaños; ficha con horas y horario semanal. */
import { useMemo, useState } from 'react';
import { addDays, mondayOf, sameWeekday, todayIso } from '../../lib/dates';
import { birthdayLabel, birthdaysBetween, BLOCK_TYPE_LABEL, declaredHours, estamentos, fmtHours, personName, scheduleHours } from '../../lib/gestionDiaria';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Badge, Card, Check, Empty, Modal, Page, Select, Status, Table } from '../../ui/kit';

const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function Personal() {
  const { user } = useApp();
  const core = useTables(['users', 'courses']);
  const g = useTables(['schedule_blocks']);
  const [q, setQ] = useState('');
  const [estamento, setEstamento] = useState('');
  const [depto, setDepto] = useState('');
  const [inactive, setInactive] = useState(false);
  const [open, setOpen] = useState<Rec | null>(null);
  const users = core.data.users ?? [];
  const seeHours = can(user, 'core.users');
  const deptos = useMemo(() => [...new Set(users.map((u) => str(u.departamento)).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [users]);
  const ests = useMemo(() => [...new Set(users.flatMap(estamentos))].sort(), [users]);
  const words = norm(q).split(/\s+/).filter(Boolean);
  const list = users
    .filter((u) => inactive || u.status !== 'inactive')
    .filter((u) => !estamento || estamentos(u).includes(estamento))
    .filter((u) => !depto || str(u.departamento) === depto)
    .filter((u) => words.every((w) => norm(`${personName(u)} ${str(u.cargo)} ${str(u.departamento)}`).includes(w)))
    .sort((a, b) => personName(a).localeCompare(personName(b)));
  const today = todayIso();
  const upcoming = birthdaysBetween(users, today, addDays(today, 13));
  return (
    <Page title="Personal" subtitle={`${list.length} funcionario${list.length === 1 ? '' : 's'}`}>
      <Status loading={core.loading} error={core.error} onRetry={() => void core.refresh()} />
      {upcoming.length ? (
        <div className="alert info">
          <strong>Próximos cumpleaños:</strong> {upcoming.map((b) => `${personName(b.user)} (${b.date === today ? 'hoy' : birthdayLabel(b.date.slice(5))})`).join(' · ')}
        </div>
      ) : null}
      <div className="row wrap filters">
        <input type="search" placeholder="Buscar por nombre, cargo o departamento…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar funcionario" />
        <Select label="Estamento" value={estamento} onChange={setEstamento} placeholder="Todos" options={ests.map((e) => ({ value: e, label: e }))} />
        <Select label="Departamento" value={depto} onChange={setDepto} placeholder="Todos" options={deptos.map((d) => ({ value: d, label: d }))} />
        <Check label="Incluir inactivos" checked={inactive} onChange={setInactive} />
      </div>
      <Table
        head={['Nombre', 'Cargo', 'Departamento', 'Estamento', 'Cumpleaños', ...(seeHours ? ['Contrato'] : [])]}
        empty="Sin funcionarios para este filtro."
        rows={list.map((u) => [
          <button className="link" onClick={() => setOpen(u)}>
            {personName(u)}
            {u.status === 'inactive' ? (
              <>
                {' '}
                <Badge>inactivo</Badge>
              </>
            ) : null}
          </button>,
          str(u.cargo),
          str(u.departamento),
          estamentos(u).join(', '),
          birthdayLabel(u.cumpleanos),
          ...(seeHours ? [declaredHours(u)?.contrato ? `${fmtHours(declaredHours(u)!.contrato)} h` : '—'] : []),
        ])}
      />
      {open ? <Ficha u={open} blocks={g.data.schedule_blocks ?? []} courses={byId(core.data.courses ?? [])} seeHours={seeHours} onClose={() => setOpen(null)} /> : null}
    </Page>
  );
}

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];

function Ficha({ u, blocks, courses, seeHours, onClose }: { u: Rec; blocks: Rec[]; courses: Map<string, Rec>; seeHours: boolean; onClose: () => void }) {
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
