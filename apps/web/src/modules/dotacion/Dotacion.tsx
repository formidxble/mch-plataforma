/** Planificación de dotación (carga diferida): «Docentes y carga» tipo hoja de cálculo con SR / SEP / PIE. */
import { Printer, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  BOARD_FILTERS,
  boardRow,
  contractTotal,
  coursesLabel,
  filterAndSort,
  fmtN,
  HOUR_TYPES,
  hoursOf,
  NUMERIC_SORTS,
  staffCourses,
  STAFF_SUBJECTS,
  statusChips,
  subjectShort,
  table6535,
  teacherAssignments,
  totals,
  type BoardFilter,
  type BoardRow,
  type BoardSort,
  type HourKey,
  type HourType,
  type StaffCourse,
} from '../../lib/dotacion';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp, useTables } from '../../ui/context';
import { Check, Empty, Modal, Page, Select, Status, TextArea, TextInput } from '../../ui/kit';
import { PrintDoc } from '../gestion/PrintDoc';

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const DOT: Record<HourType, string> = { SR: 'dot-sr', SEP: 'dot-sep', PIE: 'dot-pie' };

function Dot({ type }: { type: HourType }) {
  return <span className={`hdot ${DOT[type]}`} aria-hidden="true" />;
}

export default function Dotacion() {
  const t = useTables(['staffing_config', 'staffing_teachers', 'staffing_assignments', 'users']);
  const configs = t.data.staffing_config ?? [];
  const teachersAll = t.data.staffing_teachers ?? [];
  const assignmentsAll = t.data.staffing_assignments ?? [];
  const years = useMemo(() => [...new Set([...configs, ...teachersAll].map((r) => Number(r.anio)).filter(Number.isInteger))].sort((a, b) => b - a), [configs, teachersAll]);
  const [yearSel, setYearSel] = useState<number | null>(null);
  const anio = yearSel ?? years[0] ?? new Date().getFullYear() + 1;
  const cfg = configs.find((c) => Number(c.anio) === anio);
  const courses = useMemo(() => staffCourses(cfg), [cfg]);
  const tbl = table6535(cfg);
  const teachers = useMemo(() => teachersAll.filter((x) => Number(x.anio) === anio), [teachersAll, anio]);
  const assignments = useMemo(() => assignmentsAll.filter((x) => Number(x.anio) === anio), [assignmentsAll, anio]);
  const users = useMemo(() => new Map((t.data.users ?? []).map((u) => [u.id, u])), [t.data.users]);

  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<BoardFilter>('');
  const [sort, setSort] = useState<BoardSort>('apellido');
  const [dir, setDir] = useState<1 | -1>(1);
  const [pop, setPop] = useState<{ id: string; x: number; y: number } | null>(null);
  const [editTeacher, setEditTeacher] = useState<Rec | 'new' | null>(null);
  const [editAssignment, setEditAssignment] = useState<{ rec: Rec | null; docente_id: string } | null>(null);

  const rows = useMemo(() => teachers.map((x) => boardRow(x, assignments, courses, tbl, users.get(str(x.user_id)))), [teachers, assignments, courses, tbl, users]);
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
    <Page
      title={`Docentes y carga ${anio}`}
      subtitle="Clic en un encabezado para ordenar, o en Hrs. Ped. / Req. SR para ver las asignaturas. En Estado, SR usa la tabla 65/35 y las horas SEP figuran siempre disponibles."
      actions={
        <>
          {years.length > 1 ? <Select label="Año" value={String(anio)} onChange={(v) => setYearSel(Number(v))} options={years.map((y) => ({ value: String(y), label: String(y) }))} /> : null}
          <button className="ghost" onClick={() => window.print()}>
            <Printer size={15} aria-hidden="true" /> Imprimir
          </button>
          <button onClick={() => setEditTeacher('new')}>
            <UserPlus size={15} aria-hidden="true" /> Nuevo docente
          </button>
        </>
      }
    >
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <div className="row wrap filters">
        <input type="search" placeholder="Nombre, departamento o ciclo" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar docente" />
        <span className="seg-buttons" role="group" aria-label="Filtro">
          {BOARD_FILTERS.map((f) => (
            <button key={f.value || 'todos'} className={`seg-btn ${filter === f.value ? 'on' : ''}`} aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>
              {f.label}
            </button>
          ))}
        </span>
        <span className="seg-buttons" role="group" aria-label="Orden por nombre">
          {(['apellido', 'nombre'] as const).map((o) => (
            <button key={o} className={`seg-btn ${sort === o ? 'on' : ''}`} aria-pressed={sort === o} onClick={() => sortBy(o)}>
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
      {editTeacher ? <TeacherEditor anio={anio} record={editTeacher === 'new' ? null : editTeacher} users={t.data.users ?? []} onClose={() => setEditTeacher(null)} /> : null}
      {editAssignment ? <AssignmentEditor anio={anio} record={editAssignment.rec} docenteId={editAssignment.docente_id} teachers={rows} courses={courses} onClose={() => setEditAssignment(null)} /> : null}
    </Page>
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

const HOUR_LABEL: Record<HourKey, string> = { sr_tit: 'SR titular', sr_cta: 'SR contrata', sep_tit: 'SEP titular', sep_cta: 'SEP contrata', pie_tit: 'PIE titular', pie_cta: 'PIE contrata' };

function TeacherEditor({ anio, record, users, onClose }: { anio: number; record: Rec | null; users: Rec[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const h0 = record ? hoursOf(record) : null;
  const [f, setF] = useState({
    nombre: str(record?.nombre),
    user_id: str(record?.user_id),
    depto: str(record?.depto),
    ciclo: str(record?.ciclo),
    vacante: record?.vacante === true,
    obs: str(record?.obs),
    otras: str(record?.otras),
    horas: Object.fromEntries(Object.keys(HOUR_LABEL).map((k) => [k, h0 ? fmtN(h0[k as HourKey]).replace(/^0$/, '') : ''])) as Record<HourKey, string>,
  });
  const parse = (v: string) => (v.trim() === '' ? 0 : Number(v.replace(',', '.')));
  const horas = Object.fromEntries(Object.entries(f.horas).map(([k, v]) => [k, parse(v)])) as Record<HourKey, number>;
  const hoursOk = Object.values(horas).every((n) => Number.isFinite(n) && n >= 0 && n <= 44);
  const totalOk = contractTotal({ id: 'x', rev: 0, horas }) <= 60;
  const total = contractTotal({ id: 'x', rev: 0, horas });
  const teachers = users.filter((u) => u.status !== 'inactive').sort((a, b) => `${str(a.apellidos)} ${str(a.nombres)}`.localeCompare(`${str(b.apellidos)} ${str(b.nombres)}`, 'es'));
  const linkUser = (id: string) => {
    const u = users.find((x) => x.id === id);
    setF((x) => ({ ...x, user_id: id, nombre: u && !x.nombre ? `${str(u.nombres)} ${str(u.apellidos)}`.trim() : x.nombre }));
  };
  const save = async () => {
    const id = record?.id ?? newId('stt_');
    const data = { ...(record ?? {}), anio, nombre: f.nombre.trim(), user_id: f.user_id, depto: f.depto.trim(), ciclo: f.ciclo.trim(), vacante: f.vacante, obs: f.obs, otras: f.otras, horas };
    const ok = await run(() => sync.mutate([{ table: 'staffing_teachers', op: 'upsert', id, expectedRev: record?.rev ?? 0, data }]), 'Docente guardado.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Quitar a este docente de la dotación del año? Sus asignaciones quedan sin docente.')) return;
    const ok = await run(() => sync.mutate([{ table: 'staffing_teachers', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Docente quitado.');
    if (ok) onClose();
  };
  return (
    <Modal title={record ? 'Ficha del docente' : 'Nuevo docente'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <TextInput label="Nombre" value={f.nombre} onChange={(v) => setF((x) => ({ ...x, nombre: v }))} />
          <Select label="Cuenta en la plataforma" value={f.user_id} placeholder="Sin cuenta" onChange={linkUser} options={teachers.map((u) => ({ value: u.id, label: `${str(u.apellidos)} ${str(u.nombres)}`.trim() || str(u.email) }))} />
        </div>
        <div className="row wrap">
          <TextInput label="Departamento" value={f.depto} onChange={(v) => setF((x) => ({ ...x, depto: v }))} />
          <TextInput label="Ciclo" value={f.ciclo} onChange={(v) => setF((x) => ({ ...x, ciclo: v }))} />
        </div>
        <Check label="Cargo vacante" checked={f.vacante} onChange={(v) => setF((x) => ({ ...x, vacante: v }))} />
        <fieldset className="hours-grid">
          <legend>Horas de contrato (total {fmtN(total)} de 44)</legend>
          {(Object.keys(HOUR_LABEL) as HourKey[]).map((k) => (
            <TextInput key={k} label={HOUR_LABEL[k]} value={f.horas[k]} onChange={(v) => setF((x) => ({ ...x, horas: { ...x.horas, [k]: v } }))} />
          ))}
        </fieldset>
        {!hoursOk || !totalOk ? <div className="alert warn">Cada tipo de hora debe estar entre 0 y 44, y el total no puede superar 60.</div> : total > 44 ? <div className="alert warn">El contrato total supera las 44 horas semanales: revise la ficha.</div> : null}
        <TextArea label="Otras funciones" value={f.otras} onChange={(v) => setF((x) => ({ ...x, otras: v }))} rows={2} />
        <TextArea label="Observaciones" value={f.obs} onChange={(v) => setF((x) => ({ ...x, obs: v }))} rows={2} />
        <div className="row between">
          {record ? (
            <button className="ghost danger" onClick={remove}>
              Quitar de la dotación
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={save} disabled={!f.nombre.trim() || !hoursOk || !totalOk}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function AssignmentEditor({ anio, record, docenteId, teachers, courses, onClose }: { anio: number; record: Rec | null; docenteId: string; teachers: BoardRow[]; courses: StaffCourse[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({
    asignatura: str(record?.asignatura) || 'len',
    nombre: str(record?.nombre),
    tipo: (str(record?.tipo) || 'SR') as HourType,
    horas: record ? fmtN(Number(record.horas) || 0) : '',
    cursos: arr(record?.cursos),
    docente_id: record ? str(record.docente_id) : docenteId,
    franja: str(record?.franja),
  });
  const horas = Number(f.horas.replace(',', '.'));
  const valid = f.cursos.length > 0 && Number.isFinite(horas) && horas > 0 && horas <= 44;
  const ciclos = [...new Set(courses.map((c) => c.ciclo))];
  const toggle = (id: string) => setF((x) => ({ ...x, cursos: x.cursos.includes(id) ? x.cursos.filter((c) => c !== id) : [...x.cursos, id] }));
  const save = async () => {
    const id = record?.id ?? newId('sta_');
    const data = { ...(record ?? {}), anio, asignatura: f.asignatura, nombre: f.nombre.trim(), tipo: f.tipo, horas, cursos: f.cursos, docente_id: f.docente_id, franja: f.franja.trim() };
    const ok = await run(() => sync.mutate([{ table: 'staffing_assignments', op: 'upsert', id, expectedRev: record?.rev ?? 0, data }]), 'Asignación guardada.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!record) return;
    const ok = await run(() => sync.mutate([{ table: 'staffing_assignments', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Asignación eliminada.');
    if (ok) onClose();
  };
  return (
    <Modal title={record ? 'Editar asignación' : 'Nueva asignación'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <Select label="Asignatura" value={f.asignatura} onChange={(v) => setF((x) => ({ ...x, asignatura: v }))} options={STAFF_SUBJECTS.map((s) => ({ value: s.id, label: s.nombre }))} />
          <TextInput label="Nombre (electivo o taller, opcional)" value={f.nombre} onChange={(v) => setF((x) => ({ ...x, nombre: v }))} />
        </div>
        <div className="row wrap">
          <TextInput label="Horas" value={f.horas} onChange={(v) => setF((x) => ({ ...x, horas: v }))} />
          <div className="field">
            <span className="field-label">Tipo de hora</span>
            <span className="seg-buttons" role="group" aria-label="Tipo de hora">
              {HOUR_TYPES.map((ty) => (
                <button key={ty} className={`seg-btn ${f.tipo === ty ? 'on' : ''}`} aria-pressed={f.tipo === ty} onClick={() => setF((x) => ({ ...x, tipo: ty }))}>
                  <Dot type={ty} />
                  {ty}
                </button>
              ))}
            </span>
          </div>
          <Select label="Docente" value={f.docente_id} placeholder="Sin docente" onChange={(v) => setF((x) => ({ ...x, docente_id: v }))} options={teachers.slice().sort((a, b) => a.name.apellido.localeCompare(b.name.apellido, 'es')).map((r) => ({ value: r.teacher.id, label: r.name.corto }))} />
        </div>
        <div className="field">
          <span className="field-label">Cursos ({f.cursos.length})</span>
          {courses.length === 0 ? <p className="small muted">Este año aún no tiene cursos configurados.</p> : null}
          {ciclos.map((ci) => (
            <div key={ci || 'sin-ciclo'} className="chips-row" role="group" aria-label={ci || 'Cursos'}>
              {courses
                .filter((c) => c.ciclo === ci)
                .map((c) => (
                  <button key={c.id} className={`chip ${f.cursos.includes(c.id) ? 'active' : ''}`} aria-pressed={f.cursos.includes(c.id)} onClick={() => toggle(c.id)}>
                    {c.nombre}
                  </button>
                ))}
            </div>
          ))}
        </div>
        <TextInput label="Franja (electivos o grupos que van a la misma hora, opcional)" value={f.franja} onChange={(v) => setF((x) => ({ ...x, franja: v }))} />
        <div className="row between">
          {record ? (
            <button className="ghost danger" onClick={remove}>
              Eliminar asignación
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={save} disabled={!valid}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
