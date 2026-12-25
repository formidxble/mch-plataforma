/**
 * Formulario de una actividad del calendario (`calendar_events`), igual en Hoy, Semana y Calendario:
 * actividad, fecha, horario, sección, si es hito del mes, página web y el detalle por líneas y subsecciones.
 */
import { AlertTriangle, CalendarDays, ChevronDown, ChevronUp, Plus, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { isClosedDate } from '../../lib/anios';
import { evaluationClashes, placeClashes, shortList } from '../../lib/choques';
import { addDays, isoWeekday, sameWeekday } from '../../lib/dates';
import { parseDetail, SECTION_LABEL } from '../../lib/detalle';
import { canAny } from '../../lib/nav';
import { isMonthly, SECTION_IDS, sectionOf, serializeDetail, shortName, type DetailRow } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import { newId, type Rec } from '../../lib/sync';
import { useBooks } from '../../ui/books';
import { str, useApp, useTables } from '../../ui/context';
import { Modal } from '../../ui/kit';
import './semana.css';

export interface ActividadDefaults {
  date: string;
  section?: string;
  monthly?: boolean;
  title?: string;
  time?: string;
  /** Campos extra de una actividad nueva (p. ej. `fixed_override_id` al cambiar una reunión fija solo ese día). */
  extra?: Record<string, unknown>;
}

const CLASH_TABLES = ['calendar_events', 'weekly_matrix', 'schedule_blocks', 'space_bookings', 'class_suspensions', 'school_weeks'];
const DAY_NAMES = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/** Control segmentado accesible (grupo de radios), como el de la plataforma publicada. */
export function Seg({ label, value, options, onChange, hint }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; hint?: string }) {
  const name = useId();
  return (
    <div className="fld" role="radiogroup" aria-label={label}>
      <span className="fld-l">{label}</span>
      <div className="seg">
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {hint ? <small className="fld-h">{hint}</small> : null}
    </div>
  );
}

export function ActividadForm({ record, defaults, onClose }: { record: Rec | null; defaults: ActividadDefaults; onClose: () => void }) {
  const { user, info, sync, run } = useApp();
  const core = useTables(['courses', 'spaces', 'users']);
  const ev = useTables(['evaluations'], { enabled: canAny(user, ['libro.course_events', 'libro.view_fichas']) });
  const [f, setF] = useState(() => ({
    title: str(record?.title) || str(defaults.title),
    date: str(record?.date) || defaults.date,
    time: str(record?.time) || (record ? '' : str(defaults.time)),
    section: record ? sectionOf(record) : defaults.section && (SECTION_IDS as readonly string[]).includes(defaults.section) ? defaults.section : 'ESTUDIANTES',
    monthly: record ? isMonthly(record) : !!defaults.monthly,
    web: record?.web === true || record?.web === 'true',
    public_detail: str(record?.public_detail),
  }));
  // Los choques se revisan con el horario del año de la fecha elegida.
  const g = useBooks(CLASH_TABLES, [f.date]);
  const [rows, setRows] = useState<DetailRow[]>(() => parseDetail(record?.detail_lines));
  const [hours, setHours] = useState(false);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const courses = useMemo(() => (core.data.courses ?? []).slice().sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0)), [core.data.courses]);
  const ciclos = useMemo(() => [...new Set(courses.map((c) => str(c.ciclo)).filter(Boolean))], [courses]);
  const courseOptions = f.section === 'ESTUDIANTES' || f.section === 'INFO' ? [...courses.map((c) => str(c.name) || c.id), 'Todos los cursos', ...ciclos] : [...ciclos, 'Todos los ciclos'];
  const places = (core.data.spaces ?? []).map((x) => str(x.name)).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const listId = useId();

  const data = () => ({
    ...(record ?? defaults.extra ?? {}),
    title: f.title.trim(),
    date: f.date,
    time: f.time.trim(),
    section: f.section,
    monthly: f.monthly,
    web: f.web,
    public_detail: f.web ? f.public_detail.trim() : str(record?.public_detail),
    detail_lines: serializeDetail(rows),
  });
  const draftKey = JSON.stringify({ id: record?.id ?? '', rev: record?.rev ?? 0, ...data() });
  const clashes = useMemo(() => {
    const input = {
      events: g.data.calendar_events ?? [],
      matrix: g.data.weekly_matrix ?? [],
      blocks: g.data.schedule_blocks ?? [],
      bookings: g.data.space_bookings ?? [],
      suspensions: g.data.class_suspensions ?? [],
      weeks: g.data.school_weeks ?? [],
      evaluations: ev.data.evaluations ?? [],
      spaces: core.data.spaces ?? [],
      courses: core.data.courses ?? [],
    };
    const e = JSON.parse(draftKey) as Rec;
    return { place: placeClashes(e, input), evals: evaluationClashes(e, input) };
  }, [draftKey, g.data, ev.data, core.data]);
  const closed = isClosedDate(f.date, info.activeYear);
  const valid = f.title.trim() !== '' && !closed && /^\d{4}-\d{2}-\d{2}$/.test(f.date);
  const save = async () => {
    setTried(true);
    if (!valid) return;
    const ok = await run(() => sync.mutate([{ table: 'calendar_events', op: 'upsert', id: record?.id ?? newId('cal_'), expectedRev: record?.rev ?? 0, data: data() }]), record ? 'Actividad guardada.' : 'Actividad agregada.');
    if (ok) onClose();
  };
  const duplicate = async () => {
    if (!valid) return;
    const ok = await run(() => sync.mutate([{ table: 'calendar_events', op: 'upsert', id: newId('cal_'), expectedRev: 0, data: { ...data(), date: addDays(f.date, 7) } }]), `Duplicada para el ${dayMonth(addDays(f.date, 7))}.`);
    if (ok) onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Eliminar esta actividad?')) return;
    const ok = await run(() => sync.mutate([{ table: 'calendar_events', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Actividad eliminada.');
    if (ok) onClose();
  };
  const row = (i: number, patch: Partial<{ hora: string; curso: string; act: string; lugar: string; sub: string }>) => setRows((rs) => rs.map((r, j) => (j === i ? ({ ...r, ...patch } as DetailRow) : r)));
  const move = (i: number, d: -1 | 1) =>
    setRows((rs) => {
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      const out = rs.slice();
      [out[i], out[j]] = [out[j]!, out[i]!];
      return out;
    });

  return (
    <Modal title={record ? 'Editar evento' : 'Nuevo evento'} onClose={onClose} wide>
      <div className="act-form">
        <label className="fld">
          <span className="fld-l">Actividad</span>
          <input autoFocus value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Ej.: Ensayo SIMCE 4° básicos" aria-invalid={tried && !f.title.trim()} />
          {tried && !f.title.trim() ? <small className="error-text">Obligatorio</small> : null}
        </label>
        <div className="fld-2">
          <label className="fld">
            <span className="fld-l">Fecha</span>
            <input type="date" name="fecha" value={f.date} aria-invalid={closed} onChange={(e) => set('date', e.target.value)} />
            {closed ? <small className="error-text">{f.date.slice(0, 4)} está cerrado: elige una fecha de {info.activeYear}.</small> : null}
          </label>
          <div className="fld">
            <label className="fld-l" htmlFor={`${listId}-h`}>
              Horario
            </label>
            <input id={`${listId}-h`} value={f.time} maxLength={20} onChange={(e) => set('time', e.target.value)} placeholder="09:00-10:30 (vacío = sin hora)" />
            <button type="button" className="lnk-hor" onClick={() => setHours(true)} title="Ver el horario de cada curso ese día">
              <CalendarDays size={14} aria-hidden="true" /> Horarios de los cursos
            </button>
          </div>
        </div>
        <Seg
          label="Sección"
          value={f.section}
          onChange={(v) => set('section', v)}
          options={SECTION_IDS.map((id) => ({ value: id, label: SECTION_LABEL[id] ?? id }))}
          hint="Define el color de la tarjeta (y su fila cuando no se usa orden cronológico). Información: plazos, feriados y cambios de horario (en rojo bajo la fecha). UTP, PIE, Colegio (convivencia, ACLE y dirección) y Externa son actividades con funcionarios."
        />
        <Seg
          label="¿Aparece en el calendario mensual?"
          value={f.monthly ? 'SI' : 'NO'}
          onChange={(v) => set('monthly', v === 'SI')}
          options={[
            { value: 'SI', label: 'Sí, es un hito del mes' },
            { value: 'NO', label: 'No, solo en la semana' },
          ]}
        />
        <div className="fld">
          <span className="fld-l">Página web</span>
          <label className="webchk">
            <input type="checkbox" name="web" checked={f.web} onChange={(e) => set('web', e.target.checked)} />
            <span>Publicar en la página web del colegio</span>
          </label>
          <small className="fld-h">Marca la actividad para la página web; el sitio del colegio toma solo el título, la fecha y el detalle público.</small>
          {f.web ? (
            <label className="fld">
              <span className="fld-l">Detalle público (sin datos personales)</span>
              <textarea rows={2} value={f.public_detail} onChange={(e) => set('public_detail', e.target.value)} />
            </label>
          ) : null}
        </div>
        <div className="detedit">
          <div className="dhead">
            <b>Detalles</b>
            <span className="muted">Cada línea: hora, curso o ciclo, actividad y lugar (elige de la lista o escribe). Si cada curso o ciclo tiene su propio horario, deja vacío el Horario de arriba y agrega una subsección por ciclo.</span>
          </div>
          {rows.length ? (
            <div className="drows">
              {rows.map((r, i) => (
                <div key={i} className={'sub' in r ? 'drow dsubrow' : 'drow'}>
                  <span className="dmv">
                    <button type="button" className="ibtn sm" aria-label="Subir" title="Subir" onClick={() => move(i, -1)}>
                      <ChevronUp size={13} aria-hidden="true" />
                    </button>
                    <button type="button" className="ibtn sm" aria-label="Bajar" title="Bajar" onClick={() => move(i, 1)}>
                      <ChevronDown size={13} aria-hidden="true" />
                    </button>
                  </span>
                  {'sub' in r ? (
                    <input value={r.sub} onChange={(e) => row(i, { sub: e.target.value })} placeholder="Subsección (ej.: E. Media, Primer ciclo)" aria-label="Subsección" />
                  ) : (
                    <>
                      <input className="dh" value={r.hora} onChange={(e) => row(i, { hora: e.target.value })} placeholder="Hora" aria-label="Hora" />
                      <input list={`${listId}-c`} value={r.curso} onChange={(e) => row(i, { curso: e.target.value })} placeholder="Curso o ciclo" aria-label="Curso o ciclo" autoComplete="off" />
                      <input value={r.act} onChange={(e) => row(i, { act: e.target.value })} placeholder="Actividad" aria-label="Actividad del detalle" />
                      <input list={`${listId}-l`} value={r.lugar} onChange={(e) => row(i, { lugar: e.target.value })} placeholder="Lugar" aria-label="Lugar" autoComplete="off" />
                    </>
                  )}
                  <button type="button" className="ibtn sm" aria-label="Quitar" title="Quitar" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                    <X size={13} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <div className="row-btns">
            <button type="button" className="btn sm" onClick={() => setRows((rs) => [...rs, { hora: '', curso: '', act: '', lugar: '' }])}>
              <Plus size={14} aria-hidden="true" /> Línea
            </button>
            <button type="button" className="btn sm" onClick={() => setRows((rs) => [...rs, { sub: '' }])}>
              <Plus size={14} aria-hidden="true" /> Subsección
            </button>
          </div>
          <datalist id={`${listId}-c`}>
            {courseOptions.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <datalist id={`${listId}-l`}>
            {places.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </div>
        {clashes.place.length || clashes.evals.length ? (
          <div className="act-colis" role="alert">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <b className="pr-t">Cosas por resolver</b>
              {(
                [
                  ['Lugar ocupado', clashes.place],
                  ['Curso con evaluación ese día', clashes.evals],
                ] as const
              ).map(([title, list]) =>
                list.length ? (
                  <div key={title} className="colis-g">
                    <b>{title}</b>
                    <ul>
                      {shortList(list).map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                ) : null,
              )}
            </div>
          </div>
        ) : null}
      </div>
      <div className="modal-foot">
        {record ? (
          <>
            <button type="button" className="btn del-btn" onClick={remove}>
              Eliminar
            </button>
            <button type="button" className="btn" onClick={duplicate}>
              Duplicar +7 días
            </button>
          </>
        ) : null}
        <span className="grow" />
        <button type="button" className="btn dark" onClick={save}>
          Guardar
        </button>
      </div>
      {hours ? <HorariosCursos date={f.date} time={f.time} onClose={() => setHours(false)} /> : null}
    </Modal>
  );
}

const toMin = (v: unknown) => {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(str(v).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** Horario de cada curso del ciclo ese día, con los bloques que cruzan la actividad resaltados. */
function HorariosCursos({ date, time, onClose }: { date: string; time: string; onClose: () => void }) {
  const core = useTables(['courses', 'users']);
  const g = useBooks(['schedule_blocks'], [date]);
  const courses = (core.data.courses ?? []).slice().sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0));
  const ciclos = [...new Set(courses.map((c) => str(c.ciclo) || 'Cursos'))];
  const [ciclo, setCiclo] = useState(ciclos[0] ?? '');
  const users = new Map((core.data.users ?? []).map((u) => [u.id, u]));
  const list = courses.filter((c) => (str(c.ciclo) || 'Cursos') === ciclo);
  const ids = new Set(list.map((c) => c.id));
  const blocks = (g.data.schedule_blocks ?? []).filter((b) => ids.has(str(b.course_id)) && sameWeekday(b.day, date));
  const slots = [...new Map(blocks.map((b) => [`${str(b.start)}-${str(b.end)}`, { start: str(b.start), end: str(b.end) }])).values()].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const [ta, tb] = time.split(/\s*[-–a]\s*/).map(toMin);
  const cross = (x: { start: string; end: string }) => ta !== undefined && !Number.isNaN(ta) && toMin(x.start) < (tb !== undefined && !Number.isNaN(tb) ? tb : ta + 1) && toMin(x.end) > ta;
  const weekend = isoWeekday(date) > 5;
  return (
    <Modal title={`Horarios de los cursos · ${DAY_NAMES[isoWeekday(date)]} ${dayMonth(date)}`} onClose={onClose} wide>
      {ciclos.length > 1 ? (
        <div className="seg ph-seg" role="tablist" aria-label="Ciclo">
          {ciclos.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={c === ciclo} className={c === ciclo ? 'on' : ''} onClick={() => setCiclo(c)}>
              {c}
            </button>
          ))}
        </div>
      ) : null}
      {slots.length && !weekend ? (
        <>
          {slots.some(cross) ? <p className="muted sm">Resaltados los bloques que cruzan la actividad ({time}).</p> : null}
          <div className="ph-wrap">
            <table className="ph-hor">
              <thead>
                <tr>
                  <th />
                  {list.map((c) => (
                    <th key={c.id}>{str(c.name) || c.id}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {slots.map((x) => (
                  <tr key={`${x.start}-${x.end}`} className={cross(x) ? 'cruza' : ''}>
                    <th>
                      <small>
                        {x.start}–{x.end}
                      </small>
                    </th>
                    {list.map((c) => {
                      const bs = blocks.filter((b) => b.course_id === c.id && str(b.start) === x.start && str(b.end) === x.end);
                      const subjects = [...new Set(bs.map((b) => str(b.subject) || str(b.type)).filter(Boolean))];
                      const teachers = [...new Set(bs.map((b) => shortName(users.get(str(b.user_id)))).filter(Boolean))];
                      return (
                        <td key={c.id}>
                          {subjects.length ? <b>{subjects.join(' / ')}</b> : null}
                          {teachers.length ? <small>{teachers.join(', ')}</small> : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="muted sm">{weekend ? 'No hay clases este día.' : 'Este ciclo no tiene clases cargadas este día.'}</p>
      )}
    </Modal>
  );
}
