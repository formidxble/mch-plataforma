/**
 * Horarios (Actividades → Organización académica), como en la plataforma publicada: vistas Por curso,
 * Por docente / PIE y Sábana, con la semana elegida y los bloques sin docente achurados.
 */
import { CalendarX } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { BLOQUES, type CoverageData, coverLabel } from '../../lib/cobertura';
import { addDays, isoWeekday, todayIso } from '../../lib/dates';
import {
  type Absent,
  absentBlocks,
  blockKind,
  cellsOf,
  cicloOf,
  ciclosOf,
  contractHours,
  courseJornada,
  courseSuspensions,
  DIAS,
  dayNum,
  hoursOf,
  isElectiveMark,
  LEGEND,
  peopleGroups,
  rowsFor,
  slotsOf,
  sortCourses,
  weekLabel,
  weekOf,
  weekRange,
  type BlockRow,
} from '../../lib/horarios';
import { can } from '../../lib/nav';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { useSelectedDay } from '../../lib/vista';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { shortName } from '../../lib/semana';
import { DateNav, PHead, Pill } from './PHead';
import { SuspensionEditor } from './SinClases';

type Tab = 'curso' | 'docente' | 'sabana';

function readView<T extends string>(key: string, fallback: T): T {
  try {
    return (sessionStorage.getItem(key) as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
function useView<T extends string>(key: string, fallback: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => readView(key, fallback));
  return [
    v,
    (x: T) => {
      setV(x);
      try {
        sessionStorage.setItem(key, x);
      } catch {
        /* sin sessionStorage */
      }
    },
  ];
}

export function Horarios() {
  const { user } = useApp();
  const core = useTables(['users', 'courses', 'spaces']);
  const g = useTables(['schedule_blocks', 'absences', 'class_suspensions', 'school_weeks', 'calendar_events', 'weekly_matrix', 'space_bookings']);
  const [date, setDate] = useSelectedDay();
  const [tab, setTab] = useView<Tab>('mch:hor-tab', 'curso');
  const [newSusp, setNewSusp] = useState(false);
  const data: CoverageData = useMemo(
    () => ({
      users: core.data.users ?? [],
      blocks: g.data.schedule_blocks ?? [],
      courses: core.data.courses ?? [],
      absences: g.data.absences ?? [],
      suspensions: g.data.class_suspensions ?? [],
      matrix: g.data.weekly_matrix ?? [],
      bookings: g.data.space_bookings ?? [],
    }),
    [core.data, g.data],
  );
  const days = weekOf(date);
  const weekKey = days.join();
  const absent = useMemo(() => weekKey.split(',').map((d) => absentBlocks(data, d)), [data, weekKey]);
  const users = byId(data.users);
  const nameOf = (id: string) => shortName(users.get(id));
  const gestion = can(user, 'core.gestion_edit');
  const sub = [weekLabel(g.data.school_weeks ?? [], days[0]!), weekRange(days)].filter(Boolean).join(' · ');

  return (
    <section className="page org">
      <PHead
        title="Horarios"
        sub={sub}
        actions={
          <>
            {gestion ? (
              <button className="btn sm" onClick={() => setNewSusp(true)}>
                <CalendarX size={15} aria-hidden="true" /> Sin clases
              </button>
            ) : null}
            <DateNav label="Semana actual" prevLabel="Semana anterior" nextLabel="Semana siguiente" onPrev={() => setDate(addDays(date, -7))} onNext={() => setDate(addDays(date, 7))} onToday={() => setDate(todayIso())} />
          </>
        }
      />
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <div className="vbar">
        <div className="pills" role="group" aria-label="Vista">
          <Pill on={tab === 'curso'} onClick={() => setTab('curso')}>
            Por curso
          </Pill>
          <Pill on={tab === 'docente'} onClick={() => setTab('docente')}>
            Por docente / PIE
          </Pill>
          <Pill on={tab === 'sabana'} onClick={() => setTab('sabana')}>
            Sábana
          </Pill>
        </div>
      </div>
      {tab === 'curso' ? <PorCurso data={data} days={days} absent={absent} nameOf={nameOf} spaces={byId(core.data.spaces ?? [])} events={g.data.calendar_events ?? []} /> : null}
      {tab === 'docente' ? <PorDocente data={data} days={days} absent={absent} nameOf={nameOf} /> : null}
      {tab === 'sabana' ? <Sabana data={data} days={days} date={date} absent={absent} nameOf={nameOf} /> : null}
      {newSusp ? <SuspensionEditor record={null} courses={data.courses} onClose={() => setNewSusp(false)} /> : null}
    </section>
  );
}

interface GridProps {
  days: string[];
  absent: Map<string, Absent>[];
  nameOf: (id: string) => string;
}

/** Marca de ausencia: «Ausente · sin cubrir» o «↪ quien cubre». */
function AbsentMark({ x, nameOf }: { x: Absent; nameOf: (id: string) => string }) {
  const who = coverLabel(x.cover, nameOf);
  return <em>{who ? `↪ ${who}` : 'Ausente · sin cubrir'}</em>;
}

/** Grilla de la semana: bloques M1–T7 en filas y lunes a viernes en columnas. */
function Grid({ rows, cells, days, render }: { rows: BlockRow[]; cells: Map<string, Rec[]>; days: string[]; render: (b: Rec, dayIdx: number) => ReactNode }) {
  const today = todayIso();
  return (
    <div className="hg" role="table" aria-label="Horario semanal">
      <div className="hg-c" />
      {days.map((d, i) => (
        <div key={d} className={d === today ? 'hg-d today' : 'hg-d'} role="columnheader">
          <b>{DIAS[i + 1]}</b>
          <span>{dayMonth(d)}</span>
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
          {days.map((_, i) => {
            const list = (cells.get(`${r.code}|${i + 1}`) ?? []).slice().sort((a, b) => Number(a.type !== 'clase') - Number(b.type !== 'clase'));
            return (
              <div key={i} className="hg-cell" role="cell">
                {list.map((b) => render(b, i))}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function PorCurso({ data, days, absent, nameOf, spaces, events }: GridProps & { data: CoverageData; spaces: Map<string, Rec>; events: Rec[] }) {
  const courses = sortCourses(data.courses);
  const ciclos = ciclosOf(courses);
  const [courseId, setCourseId] = useView('mch:hor-curso', courses[0]?.id ?? '');
  const course = courses.find((c) => c.id === courseId) ?? courses[0];
  const ciclo = cicloOf(course);
  if (!course) return <p className="muted">No hay cursos cargados.</p>;
  const blocks = data.blocks.filter((b) => b.course_id === course.id && (b.type === 'clase' || b.type === 'codocencia'));
  const used = blocks.filter((b) => b.type === 'clase').flatMap((b) => slotsOf(b.start, b.end));
  const rows = rowsFor(used, courseJornada(course));
  const cells = cellsOf(blocks);
  const team = [...new Set([...(Array.isArray(course.equipo_pie_ids) ? (course.equipo_pie_ids as string[]) : [])])].filter((id) => id && id !== course.profesor_pie_id);
  const susp = courseSuspensions(data, course.id, days);
  const evs = days.flatMap((d) => events.filter((e) => e.date === d && Array.isArray(e.courses) && (e.courses as string[]).includes(course.id)));
  const sala = str(spaces.get(str(course.sala_id))?.name);

  return (
    <>
      <div className="pills scroll" role="group" aria-label="Ciclo">
        {ciclos.map((c) => (
          <Pill key={c} on={c === ciclo} onClick={() => setCourseId(courses.find((x) => cicloOf(x) === c)?.id ?? '')}>
            {c}
          </Pill>
        ))}
      </div>
      <div className="pills scroll" role="group" aria-label="Curso">
        {courses
          .filter((x) => cicloOf(x) === ciclo)
          .map((x) => (
            <Pill key={x.id} on={x.id === course.id} onClick={() => setCourseId(x.id)}>
              {str(x.name) || x.id}
            </Pill>
          ))}
      </div>
      {susp.length || evs.length ? (
        <div className="alerts">
          {susp.map(({ date, s }) => (
            <div key={`${s.id}${date}`} className="alert warn">
              <b>
                {DIAS[isoWeekday(date)]} {dayMonth(date)}
              </b>{' '}
              Sin clases{str(s.jornada) && str(s.jornada) !== 'ambas' ? ` (${str(s.jornada) === 'tarde' ? 'tarde' : 'mañana'})` : ''}: {str(s.reason)}
            </div>
          ))}
          {evs.map((e) => (
            <div key={e.id} className="alert info">
              <b>
                {DIAS[isoWeekday(str(e.date))]} {dayMonth(str(e.date))}
                {e.time ? ` · ${str(e.time)}` : ''}
              </b>{' '}
              {str(e.title)}
            </div>
          ))}
        </div>
      ) : null}
      <div className="card sel">
        <div className="stat grow2">
          <b>{str(course.name) || course.id}</b>
          <small>
            {sala || 'Sala por definir'} · Jornada {courseJornada(course) === 'tarde' ? 'tarde' : 'mañana'}
          </small>
        </div>
        <div className="stat grow">
          <b>{nameOf(str(course.profesor_jefe_id)) || '—'}</b>
          <small>Profesor/a jefe</small>
        </div>
        <div className="stat grow">
          <b>{nameOf(str(course.profesor_pie_id)) || '—'}</b>
          <small>Profesor/a PIE</small>
        </div>
        <div className="stat grow">
          <b className="sm">{team.map(nameOf).filter(Boolean).join(', ') || '—'}</b>
          <small>Equipo PIE</small>
        </div>
      </div>
      <div className="card nopad scrollx">
        <Grid
          rows={rows}
          cells={cells}
          days={days}
          render={(b, i) => {
            if (b.type !== 'clase')
              return (
                <div key={b.id} className="hb mini" title={`${blockKind(b.type).label} · ${str(b.start)}–${str(b.end)}`}>
                  PIE · {nameOf(str(b.user_id))}
                </div>
              );
            const x = absent[i]?.get(b.id);
            return (
              <div key={b.id} className={x ? 'hb aus' : 'hb blue'} title={`${blockKind(b.type).label} · ${str(b.start)}–${str(b.end)}`}>
                <b>{str(b.subject)}</b>
                <small>{isElectiveMark(b) ? 'ver electivos' : nameOf(str(b.user_id))}</small>
                {x ? <AbsentMark x={x} nameOf={nameOf} /> : null}
              </div>
            );
          }}
        />
      </div>
    </>
  );
}

function PorDocente({ data, days, absent, nameOf }: GridProps & { data: CoverageData }) {
  const groups = peopleGroups(data.users);
  const first = groups[0]?.users[0]?.id ?? '';
  const [uid, setUid] = useView('mch:hor-func', first);
  const u = data.users.find((x) => x.id === uid) ?? groups[0]?.users[0];
  if (!u) return <p className="muted">No hay funcionarios cargados.</p>;
  const courses = byId(data.courses);
  const blocks = data.blocks.filter((b) => b.user_id === u.id);
  const rows = rowsFor(
    blocks.flatMap((b) => slotsOf(b.start, b.end)),
    'ambas',
  );
  const jef = data.courses.filter((c) => c.profesor_jefe_id === u.id).map((c) => str(c.name));
  const pie = data.courses.filter((c) => c.profesor_pie_id === u.id).map((c) => str(c.name));
  const detail = [str(u.cargo) || str(u.estamento), jef.length ? `Jefatura ${jef.join(', ')}` : '', pie.length ? `Prof. PIE ${pie.join(', ')}` : ''].filter(Boolean).join(' · ');

  return (
    <>
      <div className="card sel">
        <label className="fld grow">
          <span>Funcionario/a</span>
          <select value={u.id} onChange={(e) => setUid(e.target.value)}>
            {groups.map((gr) => (
              <optgroup key={gr.label} label={gr.label}>
                {gr.users.map((x) => (
                  <option key={x.id} value={x.id}>
                    {shortName(x)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="stat">
          <b>{hoursOf(blocks, ['clase'])} h</b>
          <small>lectivas</small>
        </div>
        <div className="stat">
          <b>{hoursOf(blocks, ['no_lectivo'])} h</b>
          <small>no lectivas</small>
        </div>
        <div className="stat">
          <b>{contractHours(u)}</b>
          <small>contrato</small>
        </div>
        <div className="stat grow2">
          <b>{str(u.departamento) || '—'}</b>
          <small>{detail}</small>
        </div>
      </div>
      <div className="card nopad scrollx">
        <Grid
          rows={rows}
          cells={cellsOf(blocks)}
          days={days}
          render={(b, i) => {
            const k = blockKind(b.type);
            const x = b.type === 'clase' ? absent[i]?.get(b.id) : undefined;
            const course = courses.get(str(b.course_id));
            return (
              <div key={b.id} className={`hb ${k.cls} ${x ? 'aus' : ''}`} title={`${k.label} · ${str(b.start)}–${str(b.end)}`}>
                <b>{course ? str(course.name) : k.label}</b>
                <small>{course ? str(b.subject) : str(b.subject) || str(b.detail)}</small>
                {x ? <AbsentMark x={x} nameOf={nameOf} /> : null}
              </div>
            );
          }}
        />
      </div>
      <div className="legend">
        {LEGEND.map(([label, cls]) => (
          <span key={label}>
            <i className={`hb ${cls}`} aria-hidden="true" />
            {label}
          </span>
        ))}
      </div>
    </>
  );
}

function Sabana({ data, days, date, absent, nameOf }: GridProps & { data: CoverageData; date: string }) {
  const [dayIdx, setDayIdx] = useState(() => Math.min(isoWeekday(date), 5));
  const [jor, setJor] = useView<'M' | 'T'>('mch:hor-sab-j', 'M');
  const rows = BLOQUES.filter((r) => r.code.startsWith(jor));
  const day = days[dayIdx - 1]!;
  const abs = absent[dayIdx - 1];
  const byCell = new Map<string, Rec[]>();
  for (const b of data.blocks) {
    if (dayNum(b.day) !== dayIdx || b.type !== 'clase' || !b.course_id) continue;
    for (const c of slotsOf(b.start, b.end)) byCell.set(`${str(b.course_id)}|${c}`, [...(byCell.get(`${str(b.course_id)}|${c}`) ?? []), b]);
  }
  const courses = sortCourses(data.courses);
  let ciclo = '';
  return (
    <>
      <div className="pills scroll" role="group" aria-label="Día">
        {days.map((d, i) => (
          <Pill key={d} on={i + 1 === dayIdx} onClick={() => setDayIdx(i + 1)}>
            {DIAS[i + 1]} {Number(d.slice(8, 10))}
          </Pill>
        ))}
        <span className="sep" aria-hidden="true" />
        <Pill on={jor === 'M'} onClick={() => setJor('M')}>
          Mañana
        </Pill>
        <Pill on={jor === 'T'} onClick={() => setJor('T')}>
          Tarde
        </Pill>
      </div>
      <div className="card nopad scrollx">
        <table className="sab" aria-label={`Sábana del ${DIAS[dayIdx]?.toLowerCase()} ${dayMonth(day)}`}>
          <thead>
            <tr>
              <th>Curso</th>
              {rows.map((r) => (
                <th key={r.code}>
                  {r.code}
                  <small>{r.start}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {courses.flatMap((c) => {
              const out: ReactNode[] = [];
              if (cicloOf(c) !== ciclo) {
                ciclo = cicloOf(c);
                out.push(
                  <tr key={`g-${ciclo}`} className="grp">
                    <td colSpan={rows.length + 1}>{ciclo}</td>
                  </tr>,
                );
              }
              out.push(
                <tr key={c.id}>
                  <th scope="row">{str(c.name) || c.id}</th>
                  {rows.map((r) => {
                    const b = byCell.get(`${c.id}|${r.code}`)?.[0];
                    if (!b)
                      return (
                        <td key={r.code} className="vac">
                          ·
                        </td>
                      );
                    const x = abs?.get(b.id);
                    const who = x ? coverLabel(x.cover, nameOf) : '';
                    return (
                      <td key={r.code} className={x ? (who ? 'cub' : 'desc') : ''}>
                        <b>{str(b.subject)}</b>
                        <small>{x ? (who ? `↪ ${who}` : 'SIN DOCENTE') : isElectiveMark(b) ? 'ver electivos' : nameOf(str(b.user_id))}</small>
                      </td>
                    );
                  })}
                </tr>,
              );
              return out;
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
