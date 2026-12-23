/** Calendario de evaluaciones por curso (compartido en el servidor; antes vivía solo en cada navegador). */
import { ChevronLeft, ChevronRight, Copy, Plus, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { byDate, calendarText, catalogCourseFor, EVALUATION_TYPES, MAX_SUMMATIVE_PER_DAY, monthGrid, monthLabel, overloadedDays, shiftMonth, subjectsForCourse, summativeCount, typeLabel, typeTone } from '../../lib/evaluaciones';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Empty, Modal, Page, Select, Status, Table, TextArea, TextInput } from '../../ui/kit';
import { PrintDoc } from '../gestion/PrintDoc';
import { OaPicker } from './CurriculoFields';
import { useCatalog, type CatalogIndex } from './useCatalog';

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];

export function Evaluaciones() {
  const { user, toast } = useApp();
  const t = useTables(['evaluations']);
  const core = useTables(['courses', 'users']);
  const { index } = useCatalog();
  const editor = can(user, 'libro.course_events');
  const myCourses = useMemo(
    () => (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (user.courses.includes('*') || user.courses.includes(c.id))).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name), 'es')),
    [core.data.courses, user.courses],
  );
  const courseName = (id: string) => str(myCourses.find((c) => c.id === id)?.name) || id;
  const subjectName = (id: string) => (index ? index.asigName(id) : id);
  const users = byId(core.data.users ?? []);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [course, setCourse] = useState('');
  const [editing, setEditing] = useState<{ rec: Rec | null; date: string } | null>(null);

  const all = t.data.evaluations ?? [];
  const inMonth = all.filter((e) => str(e.date).startsWith(month) && (!course || e.course_id === course));
  const days = byDate(inMonth);
  const overloaded = overloadedDays(inMonth);
  const canEdit = (e: Rec) => editor && (e.author_id === user.id || can(user, 'libro.edit_fichas') || user.role === 'admin');
  const list = inMonth.slice().sort((a, b) => str(a.date).localeCompare(str(b.date)) || courseName(str(a.course_id)).localeCompare(courseName(str(b.course_id)), 'es'));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(calendarText(inMonth, { month, courseName, subjectName, ...(course ? { course } : {}) }));
      toast('Calendario copiado.', 'ok');
    } catch {
      toast('No se pudo copiar. Use «Imprimir».', 'error');
    }
  };

  return (
    <Page
      title="Calendario de evaluaciones"
      subtitle={course ? courseName(course) : user.courses.includes('*') ? 'Todos los cursos' : 'Sus cursos'}
      actions={
        <>
          <button className="ghost" onClick={() => void copy()}>
            <Copy size={15} aria-hidden="true" /> Copiar texto
          </button>
          <button className="ghost" onClick={() => window.print()}>
            <Printer size={15} aria-hidden="true" /> Imprimir
          </button>
          {editor ? (
            <button onClick={() => setEditing({ rec: null, date: today() })}>
              <Plus size={15} aria-hidden="true" /> Nueva evaluación
            </button>
          ) : null}
        </>
      }
    >
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <div className="row wrap filters eva-bar">
        <Select label="Curso" value={course} onChange={setCourse} placeholder="Todos mis cursos" options={myCourses.map((c) => ({ value: c.id, label: str(c.name) }))} />
        <span className="eva-month" role="group" aria-label="Mes">
          <button className="ghost icon" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="Mes anterior">
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <strong>{monthLabel(month)}</strong>
          <button className="ghost icon" onClick={() => setMonth((m) => shiftMonth(m, 1))} aria-label="Mes siguiente">
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </span>
      </div>
      {overloaded.size ? (
        <div className="alert warn">
          Hay días con más de {MAX_SUMMATIVE_PER_DAY} evaluaciones sumativas en un mismo curso (marcados en el calendario).
        </div>
      ) : null}

      <PrintDoc title="Calendario de evaluaciones" subtitle={`${monthLabel(month)} · ${course ? courseName(course) : 'Todos los cursos'}`} printOnlyHead>
        <div className="eva-grid" role="table" aria-label={`Evaluaciones de ${monthLabel(month)}`}>
          <div className="eva-row eva-head" role="row">
            {WEEKDAYS.map((d) => (
              <div key={d} role="columnheader">
                {d}
              </div>
            ))}
          </div>
          {monthGrid(month).map((week) => (
            <div key={week[0]!.date} className="eva-row" role="row">
              {week.map((cell) => {
                const evs = cell.inMonth ? (days.get(cell.date) ?? []) : [];
                return (
                  <div key={cell.date} role="cell" className={`eva-day ${cell.inMonth ? '' : 'out'} ${cell.date === today() ? 'today' : ''} ${overloaded.has(cell.date) ? 'overloaded' : ''}`} aria-label={`${cell.day}${evs.length ? `: ${evs.length} evaluaciones` : ''}`}>
                    <div className="eva-day-head">
                      <span className="eva-num">{cell.day}</span>
                      {editor && cell.inMonth ? (
                        <button className="ghost icon small eva-add" onClick={() => setEditing({ rec: null, date: cell.date })} aria-label={`Agregar evaluación el ${cell.day}`}>
                          +
                        </button>
                      ) : null}
                    </div>
                    {evs.map((e) => (
                      <button key={e.id} className={`eva-chip ${typeTone(e.tipo)}`} onClick={() => setEditing({ rec: e, date: str(e.date) })} title={`${typeLabel(e.tipo)}: ${str(e.titulo)}`}>
                        <strong>{subjectName(str(e.asignatura))}</strong>
                        {course ? null : <span> · {courseName(str(e.course_id))}</span>}
                        <span className="eva-chip-title">{str(e.titulo)}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </PrintDoc>

      <h2 className="eva-list-title">Evaluaciones de {monthLabel(month).toLowerCase()}</h2>
      {list.length === 0 ? (
        <Empty>No hay evaluaciones registradas este mes.</Empty>
      ) : (
        <Table
          head={['Fecha', 'Curso', 'Asignatura', 'Tipo', 'Evaluación', 'Registró']}
          rows={list.map((e) => [
            `${str(e.date).slice(8, 10)}/${str(e.date).slice(5, 7)}`,
            courseName(str(e.course_id)),
            subjectName(str(e.asignatura)),
            <span className={`eva-tag ${typeTone(e.tipo)}`}>{typeLabel(e.tipo)}</span>,
            <button className="link" onClick={() => setEditing({ rec: e, date: str(e.date) })}>
              {str(e.titulo)}
            </button>,
            personName(users.get(str(e.author_id))) || '—',
          ])}
        />
      )}
      {editing ? <EvaluationEditor rec={editing.rec} date={editing.date} courses={myCourses} all={all} index={index} readOnly={editing.rec ? !canEdit(editing.rec) : !editor} defaultCourse={course || str(myCourses[0]?.id)} onClose={() => setEditing(null)} /> : null}
    </Page>
  );
}

function EvaluationEditor({ rec, date, courses, all, index, readOnly, defaultCourse, onClose }: { rec: Rec | null; date: string; courses: Rec[]; all: Rec[]; index: CatalogIndex | null; readOnly: boolean; defaultCourse: string; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({
    date: str(rec?.date) || date,
    course_id: str(rec?.course_id) || defaultCourse,
    asignatura: str(rec?.asignatura),
    tipo: str(rec?.tipo) || 'prueba',
    titulo: str(rec?.titulo),
    notas: str(rec?.notas),
    oas: Array.isArray(rec?.oas) ? (rec!.oas as string[]) : [],
  });
  const course = courses.find((c) => c.id === f.course_id);
  const subjects = index ? subjectsForCourse(index.cat, course) : [];
  const catCourse = index && f.asignatura ? catalogCourseFor(index.cat, course, f.asignatura) : '';
  const load = summativeCount(all, f.course_id, f.date, rec?.id ?? '');
  const warn = f.tipo !== 'formativa' && load >= MAX_SUMMATIVE_PER_DAY;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(f.date) && f.course_id && f.asignatura && f.titulo.trim();
  const save = async () => {
    const id = rec?.id ?? newId('evl_');
    const data = { ...(rec ?? {}), ...f, titulo: f.titulo.trim(), notas: f.notas.trim() };
    const ok = await run(() => sync.mutate([{ table: 'evaluations', op: 'upsert', id, expectedRev: rec?.rev ?? 0, data }]), 'Evaluación guardada.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!rec || !window.confirm('¿Eliminar esta evaluación del calendario?')) return;
    const ok = await run(() => sync.mutate([{ table: 'evaluations', op: 'delete', id: rec.id, expectedRev: rec.rev }]), 'Evaluación eliminada.');
    if (ok) onClose();
  };
  if (readOnly && rec) {
    return (
      <Modal title={str(rec.titulo) || 'Evaluación'} onClose={onClose}>
        <dl className="kv">
          <dt>Fecha</dt>
          <dd>{str(rec.date)}</dd>
          <dt>Curso</dt>
          <dd>{str(course?.name) || str(rec.course_id)}</dd>
          <dt>Asignatura</dt>
          <dd>{index ? index.asigName(str(rec.asignatura)) : str(rec.asignatura)}</dd>
          <dt>Tipo</dt>
          <dd>{typeLabel(rec.tipo)}</dd>
        </dl>
        {rec.notas ? <p className="small">{str(rec.notas)}</p> : null}
      </Modal>
    );
  }
  return (
    <Modal title={rec ? 'Editar evaluación' : 'Nueva evaluación'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <TextInput label="Fecha" type="date" value={f.date} onChange={(v) => setF((x) => ({ ...x, date: v }))} />
          <Select label="Curso" value={f.course_id} placeholder="Elegir curso…" onChange={(v) => setF((x) => ({ ...x, course_id: v, oas: [] }))} options={courses.map((c) => ({ value: c.id, label: str(c.name) }))} />
          <Select label="Asignatura" value={f.asignatura} placeholder="Elegir asignatura…" onChange={(v) => setF((x) => ({ ...x, asignatura: v, oas: [] }))} options={subjects.map((s) => ({ value: s.id, label: s.nombre }))} />
        </div>
        <div className="row wrap">
          <Select label="Tipo" value={f.tipo} onChange={(v) => setF((x) => ({ ...x, tipo: v }))} options={EVALUATION_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
          <TextInput label="Título" value={f.titulo} onChange={(v) => setF((x) => ({ ...x, titulo: v }))} placeholder="p. ej. Prueba de fracciones" />
        </div>
        {warn ? (
          <div className="alert warn">
            Ese día el curso ya tiene {load === 1 ? '1 evaluación sumativa' : `${load} evaluaciones sumativas`}. Considere otra fecha.
          </div>
        ) : null}
        <TextArea label="Indicaciones (contenidos, materiales; sin datos de estudiantes)" value={f.notas} onChange={(v) => setF((x) => ({ ...x, notas: v }))} rows={2} />
        {catCourse ? (
          <div className="field">
            <span className="field-label">Objetivos de Aprendizaje evaluados ({f.oas.length})</span>
            <OaPicker index={index} curso={catCourse} asignatura={f.asignatura} unidad="" value={f.oas} onChange={(oas) => setF((x) => ({ ...x, oas }))} disabled={false} />
          </div>
        ) : null}
        <div className="row between">
          {rec ? (
            <button className="ghost danger" onClick={remove}>
              Eliminar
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
