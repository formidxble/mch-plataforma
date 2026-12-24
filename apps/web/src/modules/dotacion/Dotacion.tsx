/**
 * «Docentes y carga» (carga diferida), como en la plataforma anterior: planilla de docentes con SR / SEP / PIE,
 * tabla 65/35, filtros, orden y la ventana de asignaturas de cada docente.
 */
import { Printer, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  BOARD_FILTERS,
  boardRow,
  coursesLabel,
  filterAndSort,
  fmtN,
  HOUR_TYPES,
  NUMERIC_SORTS,
  statusChips,
  subjectShort,
  teacherAssignments,
  totals,
  type BoardFilter,
  type BoardRow,
  type BoardSort,
  type HourType,
  type StaffCourse,
} from '../../lib/dotacion';
import type { Rec } from '../../lib/sync';
import { str } from '../../ui/context';
import { Empty, Status } from '../../ui/kit';
import { PrintDoc } from '../gestion/PrintDoc';
import { AssignmentEditor, Dot, TeacherEditor } from './editors';
import { MantPage, teacherOptions } from './parts';
import { useStaffing } from './useStaffing';
import './mantenimiento.css';

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export default function Dotacion() {
  const s = useStaffing();
  const { anio, courses, tbl, teachers, assignments, usersById } = s;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<BoardFilter>('');
  const [sort, setSort] = useState<BoardSort>('apellido');
  const [dir, setDir] = useState<1 | -1>(1);
  const [pop, setPop] = useState<{ id: string; x: number; y: number } | null>(null);
  const [editTeacher, setEditTeacher] = useState<Rec | 'new' | null>(null);
  const [editAssignment, setEditAssignment] = useState<{ rec: Rec | null; docente_id: string } | null>(null);

  const rows = useMemo(() => teachers.map((x) => boardRow(x, assignments, courses, tbl, usersById.get(str(x.user_id)))), [teachers, assignments, courses, tbl, usersById]);
  const list = useMemo(() => filterAndSort(rows, { q, filter, sort, dir }), [rows, q, filter, sort, dir]);
  const tot = totals(list);
  const yy = String(anio).slice(2);

  const sortBy = (col: BoardSort) => {
    if (sort === col) setDir((d) => (d === 1 ? -1 : 1));
    else {
      setSort(col);
      setDir(NUMERIC_SORTS.includes(col) ? -1 : 1);
    }
  };
  const arrow = (col: BoardSort) => (sort === col ? (dir === 1 ? ' ▲' : ' ▼') : '');
  const ariaSort = (col: BoardSort) => (sort === col ? (dir === 1 ? 'ascending' : 'descending') : 'none');
  const th = (col: BoardSort, label: ReactNode, title: string, className = '') => (
    <th className={className} aria-sort={ariaSort(col)}>
      <button className="th-sort" onClick={() => sortBy(col)} title={title}>
        {label}
        {arrow(col)}
      </button>
    </th>
  );
  const closePop = useCallback(() => setPop(null), []);
  const openPop = (id: string, e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setPop({ id, x: r.left, y: r.bottom });
  };
  const popRow = pop ? rows.find((r) => r.teacher.id === pop.id) : undefined;
  const subtitle = [BOARD_FILTERS.find((f) => f.value === filter && f.value)?.label, q.trim() ? `«${q.trim()}»` : ''].filter(Boolean).join(' · ');

  return (
    <MantPage
      title="Docentes y carga"
      lede={
        <>
          Haga clic en cualquier encabezado para ordenar, o en <strong>Hrs. Ped.</strong> / <strong>Req. SR</strong> para ver las asignaturas. En <strong>Estado</strong>, SR usa la tabla 65/35 y las horas SEP son siempre disponibles.
        </>
      }
      actions={
        <>
          {s.years.length > 1 ? (
            <select className="m-input m-input--auto" aria-label="Año" value={String(anio)} onChange={(e) => s.setYear(Number(e.target.value))}>
              {s.years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          ) : null}
          <button className="m-btn" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Imprimir
          </button>
          <button className="m-btn m-btn--primary" onClick={() => setEditTeacher('new')}>
            <UserPlus size={16} aria-hidden="true" /> Nuevo docente
          </button>
        </>
      }
    >
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      <section className="m-panel">
        <div className="m-toolbar">
          <label className="m-field m-search">
            <span className="m-field__label">Buscar</span>
            <input className="m-input" type="search" placeholder="Nombre, departamento, ciclo" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar docente" />
          </label>
          <span className="m-segs" role="group" aria-label="Filtro">
            {BOARD_FILTERS.map((f) => (
              <button key={f.value || 'todos'} className="m-seg" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>
                {f.label}
              </button>
            ))}
          </span>
          <span className="m-segs" role="group" aria-label="Orden por nombre">
            {(['apellido', 'nombre'] as const).map((o) => (
              <button key={o} className="m-seg" aria-pressed={sort === o} onClick={() => sortBy(o)}>
                {o === 'apellido' ? 'Por apellido' : 'Por nombre'}
                {arrow(o)}
              </button>
            ))}
          </span>
        </div>

        <PrintDoc title={`Docentes y carga ${anio}`} subtitle={`${subtitle ? `${subtitle} · ` : ''}${list.length} docentes`} landscape printOnlyHead>
          {list.length === 0 ? (
            <Empty>{teachers.length ? 'Ningún docente coincide con el filtro.' : 'Aún no hay docentes en la dotación de este año.'}</Empty>
          ) : (
            <div className="sheet-wrap">
              <table className="staff-sheet">
                <thead>
                  <tr>
                    {th(sort === 'nombre' ? 'nombre' : 'apellido', 'Docente', 'Ordenar por apellido o nombre', 'c-name')}
                    {th('ped', 'Hrs. Ped.', 'Ordenar por horas pedagógicas', 'num c-ped')}
                    {th('req', 'Req. SR', 'Ordenar por horas requeridas SR', 'num c-req')}
                    {th('sr', <><Dot type="SR" />SR</>, 'Ordenar por contrato SR', 'num c-sr')}
                    {th('sep', <><Dot type="SEP" />SEP</>, 'Ordenar por contrato SEP', 'num c-sep')}
                    {th('pie', <><Dot type="PIE" />PIE</>, 'Ordenar por contrato PIE', 'num c-pie')}
                    {th('total', 'Total', 'Ordenar por contrato total', 'num')}
                    {th('depto', 'Depto. · ciclo', 'Ordenar por departamento y ciclo')}
                    {th('jef', `Jef. ${yy}`, 'Ordenar por jefatura (según Orientación)')}
                    {th('estado', 'Estado', 'Ordenar por estado SR / SEP')}
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.teacher.id} className={r.vacante ? 'is-vacant' : ''}>
                      <td className="c-name">
                        <button className="link" onClick={() => setEditTeacher(r.teacher)} title={str(r.teacher.nombre)}>
                          {r.name.corto || 'Sin nombre'}
                        </button>
                      </td>
                      <td className="num c-ped">
                        <button className="cell-btn" onClick={(e) => openPop(r.teacher.id, e)} aria-label={`Asignaturas de ${r.name.corto}: ${fmtN(r.load.aula)} horas pedagógicas`}>
                          {r.load.aula ? <strong>{fmtN(r.load.aula)}</strong> : <span className="muted">0</span>}
                        </button>
                      </td>
                      <td className={`num c-req ${r.excede ? 'is-high' : ''}`}>
                        <button className="cell-btn" onClick={(e) => openPop(r.teacher.id, e)} aria-label={`Asignaturas de ${r.name.corto}: requiere ${fmtN(r.req)} horas SR`}>
                          {r.req ? (r.excede ? `>${fmtN(r.req)}` : fmtN(r.req)) : <span className="muted">0</span>}
                        </button>
                      </td>
                      <td className="num c-sr">{r.load.sr ? fmtN(r.load.sr) : ''}</td>
                      <td className="num c-sep">{r.load.sep ? fmtN(r.load.sep) : ''}</td>
                      <td className="num c-pie">{r.load.pie ? fmtN(r.load.pie) : ''}</td>
                      <td className="num">
                        <strong>{r.load.contrato ? fmtN(r.load.contrato) : ''}</strong>
                      </td>
                      <td className="small">{r.depto}</td>
                      <td className="small">{r.jef}</td>
                      <td>
                        <StatusCell row={r} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th className="c-name">Total ({list.length})</th>
                    <th className="num c-ped">{fmtN(tot.aula)}</th>
                    <th className="num c-req">{fmtN(tot.req)}</th>
                    <th className="num c-sr">{fmtN(tot.sr)}</th>
                    <th className="num c-sep">{fmtN(tot.sep)}</th>
                    <th className="num c-pie">{fmtN(tot.pie)}</th>
                    <th className="num">{fmtN(tot.contrato)}</th>
                    <th colSpan={2} />
                    <th>
                      <span className="st-wrap">
                        {tot.dispSr ? (
                          <span className="st-chip st-sr">
                            <Dot type="SR" />
                            {fmtN(tot.dispSr)} SR
                          </span>
                        ) : null}
                        {tot.dispSep ? (
                          <span className="st-chip st-sep">
                            <Dot type="SEP" />
                            {fmtN(tot.dispSep)} SEP
                          </span>
                        ) : null}
                      </span>
                    </th>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </PrintDoc>
      </section>

      {pop && popRow ? (
        <HoursPopover
          row={popRow}
          courses={courses}
          x={pop.x}
          y={pop.y}
          onClose={closePop}
          onEditAssignment={(a) => (setPop(null), setEditAssignment({ rec: a, docente_id: popRow.teacher.id }))}
          onNewAssignment={() => (setPop(null), setEditAssignment({ rec: null, docente_id: popRow.teacher.id }))}
          onEditTeacher={() => (setPop(null), setEditTeacher(popRow.teacher))}
        />
      ) : null}
      {editTeacher ? <TeacherEditor anio={anio} record={editTeacher === 'new' ? null : editTeacher} users={s.users} onClose={() => setEditTeacher(null)} /> : null}
      {editAssignment ? (
        <AssignmentEditor anio={anio} record={editAssignment.rec} preset={{ docente_id: editAssignment.docente_id }} teachers={teacherOptions(s)} courses={s.plan.cursos} subjects={s.plan.asignaturas} spaces={s.plan.espacios} onClose={() => setEditAssignment(null)} />
      ) : null}
    </MantPage>
  );
}

function StatusCell({ row }: { row: BoardRow }) {
  return (
    <span className="st-wrap">
      {statusChips(row).map((c) => (
        <span key={c.text} className={`st-chip st-${c.tone}`} title={c.title}>
          {c.type ? <Dot type={c.type} /> : null}
          {c.text}
        </span>
      ))}
    </span>
  );
}

/** Ventana junto a la celda con las asignaturas del docente (curso, asignatura con su tipo y horas). */
function HoursPopover({ row, courses, x, y, onClose, onEditAssignment, onNewAssignment, onEditTeacher }: { row: BoardRow; courses: StaffCourse[]; x: number; y: number; onClose: () => void; onEditAssignment: (a: Rec) => void; onNewAssignment: () => void; onEditTeacher: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number }>({ left: x, top: y + 4 });
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = Math.min(380, window.innerWidth - 16);
    const left = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    const h = el.offsetHeight;
    setPos(window.innerHeight - y < h + 12 && y > h ? { left, bottom: window.innerHeight - y + 40 } : { left, top: y + 4 });
    el.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    const onDown = (e: Event) => !el.contains(e.target as Node) && close.current();
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [x, y]);
  const list = teacherAssignments(row.load, courses);
  return (
    <div ref={ref} className="hours-pop" role="dialog" aria-label={`Asignaturas de ${row.name.corto}`} tabIndex={-1} style={pos}>
      <div className="hours-pop-head">
        <div>
          <strong>{row.name.corto}</strong>
          <div className="small muted">
            {fmtN(row.load.aula)} h ped. · {row.excede ? `>${fmtN(row.req)}` : fmtN(row.req)} h req. SR
          </div>
        </div>
        <button className="icon" onClick={onClose} aria-label="Cerrar">
          ×
        </button>
      </div>
      {list.length ? (
        <table className="hours-pop-table">
          <thead>
            <tr>
              <th>Curso</th>
              <th>Asignatura</th>
              <th className="num">Hrs</th>
            </tr>
          </thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.id} onClick={() => onEditAssignment(a)} title="Clic para editar la asignación">
                <td>{coursesLabel(arr(a.cursos), courses)}</td>
                <td>
                  <Dot type={(HOUR_TYPES.includes(a.tipo as HourType) ? a.tipo : 'SR') as HourType} />
                  {subjectShort(str(a.asignatura))}
                  {a.nombre ? ` · ${str(a.nombre)}` : ''}
                </td>
                <td className="num">
                  <strong>{fmtN(Number(a.horas) || 0)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="small muted">Sin asignaturas asignadas.</p>
      )}
      <div className="hours-pop-foot">
        <button className="link small" onClick={onEditTeacher}>
          Editar ficha
        </button>
        <button className="link small" onClick={onNewAssignment}>
          + Asignatura
        </button>
      </div>
    </div>
  );
}

