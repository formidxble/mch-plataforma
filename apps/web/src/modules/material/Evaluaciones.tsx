/**
 * Calendario Evaluaciones: se agenda en el formulario superior y se revisa en «Evaluaciones agendadas» como lista
 * o calendario del mes. A diferencia de la plataforma anterior (que lo guardaba en cada navegador), queda en el
 * servidor y lo ven UTP y los docentes del curso.
 */
import { CalendarDays, ChevronLeft, ChevronRight, Copy, Info, Plus, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { byDate, calendarText, catalogCourseFor, EVALUATION_TYPES, MAX_SUMMATIVE_PER_DAY, monthGrid, monthLabel, overloadedDays, shiftMonth, subjectsForCourse, summativeCount, typeLabel, typeTone } from '../../lib/evaluaciones';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Modal, Select, Status, TextArea, TextInput } from '../../ui/kit';
import { PrintDoc } from '../gestion/PrintDoc';
import { MtField, MtHead, MtTabs, useCopy } from './bancoComun';
import { OaPicker } from './CurriculoFields';
import { useCatalog, type CatalogIndex } from './useCatalog';

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const ddmm = (d: unknown) => `${str(d).slice(8, 10)}/${str(d).slice(5, 7)}`;

export function Evaluaciones() {
  const { user } = useApp();
  const copy = useCopy();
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
  const [view, setView] = useState<'lista' | 'calendario'>('lista');
  const [month, setMonth] = useState('');
  const [course, setCourse] = useState('');
  const [editing, setEditing] = useState<Rec | null>(null);

  const all = t.data.evaluations ?? [];
  const byCourse = all.filter((e) => !course || e.course_id === course);
  const months = [...new Set([today().slice(0, 7), ...all.map((e) => str(e.date).slice(0, 7)).filter(Boolean)])].sort();
  const shown = byCourse.filter((e) => !month || str(e.date).startsWith(month));
  const calMonth = month || today().slice(0, 7);
  const inCalMonth = byCourse.filter((e) => str(e.date).startsWith(calMonth));
  const overloaded = overloadedDays(view === 'lista' ? shown : inCalMonth);
  const days = byDate(inCalMonth);
  const canEdit = (e: Rec) => editor && (e.author_id === user.id || can(user, 'libro.edit_fichas') || user.role === 'admin');
  const list = shown.slice().sort((a, b) => str(a.date).localeCompare(str(b.date)) || courseName(str(a.course_id)).localeCompare(courseName(str(b.course_id)), 'es'));

  return (
    <section className="mt-page" aria-label="Calendario Evaluaciones">
      <MtHead
        title="Calendario Evaluaciones"
        subtitle="Agenda fechas de pruebas, trabajos y controles por curso y asignatura."
        actions={
          <>
            <button className="mt-btn sm" onClick={() => copy(calendarText(inCalMonth, { month: calMonth, courseName, subjectName, ...(course ? { course } : {}) }), 'Calendario copiado.')}>
              <Copy size={14} aria-hidden="true" /> Copiar texto
            </button>
            <button className="mt-btn sm" onClick={() => window.print()}>
              <Printer size={14} aria-hidden="true" /> Imprimir
            </button>
          </>
        }
      />
      <div className="mt-infobox">
        <Info size={16} aria-hidden="true" />
        <span>Guardado en la plataforma: UTP y los docentes del curso ven las mismas fechas. Se advierte cuando un curso tiene más de {MAX_SUMMATIVE_PER_DAY} evaluaciones sumativas el mismo día.</span>
      </div>
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />

      {editor ? <Agendar courses={myCourses} all={all} index={index} /> : null}

      <div className="mt-panel mt-eva-list">
        <div className="mt-panel-head">
          <h2 className="mt-panel-title">
            <CalendarDays size={17} aria-hidden="true" /> Evaluaciones agendadas ({view === 'lista' ? list.length : inCalMonth.length})
          </h2>
          <div className="mt-panel-tools">
            <MtTabs
              label="Vista"
              value={view}
              onChange={setView}
              tabs={[
                { id: 'lista', label: 'Lista' },
                { id: 'calendario', label: 'Calendario' },
              ]}
            />
            <select aria-label="Curso de las evaluaciones" value={course} onChange={(e) => setCourse(e.target.value)}>
              <option value="">Todos los cursos</option>
              {myCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {str(c.name)}
                </option>
              ))}
            </select>
            <select aria-label="Mes de las evaluaciones" value={month} onChange={(e) => setMonth(e.target.value)}>
              <option value="">Todos los meses</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </div>
        </div>
        {overloaded.size ? <div className="mt-warnbox mt-eva-warn">Hay días con más de {MAX_SUMMATIVE_PER_DAY} evaluaciones sumativas en un mismo curso{view === 'calendario' ? ' (marcados en el calendario)' : ''}.</div> : null}

        {view === 'lista' ? (
          list.length === 0 ? (
            <p className="mt-muted center">Aún no hay evaluaciones registradas para este filtro.{editor ? ' Usa el formulario superior para agregar la primera.' : ''}</p>
          ) : (
            <div className="mt-table-wrap">
              <table className="mt-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Curso</th>
                    <th>Asignatura</th>
                    <th>Tipo</th>
                    <th>Título / OA evaluado</th>
                    <th>Registró</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((e) => (
                    <tr key={e.id} className={overloaded.has(str(e.date)) ? 'mt-row-warn' : ''}>
                      <td className="tabular">{ddmm(e.date)}</td>
                      <td>{courseName(str(e.course_id))}</td>
                      <td>{subjectName(str(e.asignatura))}</td>
                      <td>
                        <span className={`eva-tag ${typeTone(e.tipo)}`}>{typeLabel(e.tipo)}</span>
                      </td>
                      <td>
                        <button className="mt-link" onClick={() => setEditing(e)}>
                          {str(e.titulo)}
                        </button>
                        {e.notas ? <span className="mt-muted small block">{str(e.notas)}</span> : null}
                      </td>
                      <td className="small">{personName(users.get(str(e.author_id))) || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="mt-eva-cal">
            <div className="mt-eva-month" role="group" aria-label="Mes">
              <button className="mt-btn sm" onClick={() => setMonth(shiftMonth(calMonth, -1))} aria-label="Mes anterior">
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <strong>{monthLabel(calMonth)}</strong>
              <button className="mt-btn sm" onClick={() => setMonth(shiftMonth(calMonth, 1))} aria-label="Mes siguiente">
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
            <PrintDoc title="Calendario de evaluaciones" subtitle={`${monthLabel(calMonth)} · ${course ? courseName(course) : 'Todos los cursos'}`} printOnlyHead>
              <div className="eva-grid" role="table" aria-label={`Evaluaciones de ${monthLabel(calMonth)}`}>
                <div className="eva-row eva-head" role="row">
                  {WEEKDAYS.map((d) => (
                    <div key={d} role="columnheader">
                      {d}
                    </div>
                  ))}
                </div>
                {monthGrid(calMonth).map((week) => (
                  <div key={week[0]!.date} className="eva-row" role="row">
                    {week.map((cell) => {
                      const evs = cell.inMonth ? (days.get(cell.date) ?? []) : [];
                      return (
                        <div key={cell.date} role="cell" className={`eva-day ${cell.inMonth ? '' : 'out'} ${cell.date === today() ? 'today' : ''} ${overloaded.has(cell.date) ? 'overloaded' : ''}`} aria-label={`${cell.day}${evs.length ? `: ${evs.length} evaluaciones` : ''}`}>
                          <div className="eva-day-head">
                            <span className="eva-num">{cell.day}</span>
                          </div>
                          {evs.map((e) => (
                            <button key={e.id} className={`eva-chip ${typeTone(e.tipo)}`} onClick={() => setEditing(e)} title={`${typeLabel(e.tipo)}: ${str(e.titulo)}`}>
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
          </div>
        )}
      </div>
      {editing ? <EvaluationEditor rec={editing} courses={myCourses} all={all} index={index} readOnly={!canEdit(editing)} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}

const blank = (course: string) => ({ date: today(), course_id: course, asignatura: '', tipo: 'prueba', titulo: '', notas: '', oas: [] as string[] });

/** Formulario superior «Agendar nueva evaluación». */
function Agendar({ courses, all, index }: { courses: Rec[]; all: Rec[]; index: CatalogIndex | null }) {
  const { sync, run } = useApp();
  const [f, setF] = useState(() => blank(str(courses[0]?.id)));
  const courseId = f.course_id || str(courses[0]?.id);
  const course = courses.find((c) => c.id === courseId);
  const subjects = index ? subjectsForCourse(index.cat, course) : [];
  const catCourse = index && f.asignatura ? catalogCourseFor(index.cat, course, f.asignatura) : '';
  const load = summativeCount(all, courseId, f.date, '');
  const warn = f.tipo !== 'formativa' && load >= MAX_SUMMATIVE_PER_DAY;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(f.date) && courseId && f.asignatura && f.titulo.trim();
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const save = async () => {
    const data = { ...f, course_id: courseId, titulo: f.titulo.trim(), notas: f.notas.trim() };
    const ok = await run(() => sync.mutate([{ table: 'evaluations', op: 'upsert', id: newId('evl_'), expectedRev: 0, data }]), 'Evaluación guardada.');
    if (ok) setF({ ...blank(courseId), date: f.date });
  };
  return (
    <div className="mt-panel mt-form-panel">
      <div className="mt-step">Agendar nueva evaluación</div>
      <div className="mt-form-grid c4">
        <MtField label="Fecha">
          <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} />
        </MtField>
        <MtField label="Curso">
          <select value={courseId} onChange={(e) => set({ course_id: e.target.value, asignatura: '', oas: [] })}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {str(c.name)}
              </option>
            ))}
          </select>
        </MtField>
        <MtField label="Asignatura">
          <select value={f.asignatura} onChange={(e) => set({ asignatura: e.target.value, oas: [] })}>
            <option value="">Elegir asignatura…</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </MtField>
        <MtField label="Tipo">
          <select value={f.tipo} onChange={(e) => set({ tipo: e.target.value })}>
            {EVALUATION_TYPES.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
        </MtField>
      </div>
      <div className="mt-form-grid mt-eva-row2">
        <MtField label="Título / OA evaluado">
          <input value={f.titulo} onChange={(e) => set({ titulo: e.target.value })} maxLength={160} placeholder="Ej.: Prueba Unidad 1 — Potencias (OA 02)" />
        </MtField>
        <MtField label="Observaciones (opcional)">
          <input value={f.notas} onChange={(e) => set({ notas: e.target.value })} maxLength={300} placeholder="Ej.: Traer calculadora / rúbrica impresa" />
        </MtField>
        <button className="mt-btn primary mt-eva-add" onClick={() => void save()} disabled={!valid}>
          <Plus size={15} aria-hidden="true" /> Agendar
        </button>
      </div>
      {warn ? (
        <div className="mt-warnbox">
          Ese día el curso ya tiene {load === 1 ? '1 evaluación sumativa' : `${load} evaluaciones sumativas`}. Considere otra fecha.
        </div>
      ) : null}
      {catCourse ? (
        <details className="mt-eva-oas">
          <summary>Vincular Objetivos de Aprendizaje del catálogo (opcional){f.oas.length ? ` · ${f.oas.length} elegidos` : ''}</summary>
          <OaPicker index={index} curso={catCourse} asignatura={f.asignatura} unidad="" value={f.oas} onChange={(oas) => set({ oas })} disabled={false} />
        </details>
      ) : null}
      <p className="mt-muted small">Sin datos de estudiantes en el título ni en las observaciones.</p>
    </div>
  );
}

function EvaluationEditor({ rec, courses, all, index, readOnly, onClose }: { rec: Rec; courses: Rec[]; all: Rec[]; index: CatalogIndex | null; readOnly: boolean; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({
    date: str(rec.date),
    course_id: str(rec.course_id),
    asignatura: str(rec.asignatura),
    tipo: str(rec.tipo) || 'prueba',
    titulo: str(rec.titulo),
    notas: str(rec.notas),
    oas: Array.isArray(rec.oas) ? (rec.oas as string[]) : [],
  });
  const course = courses.find((c) => c.id === f.course_id);
  const subjects = index ? subjectsForCourse(index.cat, course) : [];
  const catCourse = index && f.asignatura ? catalogCourseFor(index.cat, course, f.asignatura) : '';
  const load = summativeCount(all, f.course_id, f.date, rec.id);
  const warn = f.tipo !== 'formativa' && load >= MAX_SUMMATIVE_PER_DAY;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(f.date) && f.course_id && f.asignatura && f.titulo.trim();
  const save = async () => {
    const data = { ...rec, ...f, titulo: f.titulo.trim(), notas: f.notas.trim() };
    const ok = await run(() => sync.mutate([{ table: 'evaluations', op: 'upsert', id: rec.id, expectedRev: rec.rev ?? 0, data }]), 'Evaluación guardada.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!window.confirm('¿Eliminar esta evaluación del calendario?')) return;
    const ok = await run(() => sync.mutate([{ table: 'evaluations', op: 'delete', id: rec.id, expectedRev: rec.rev }]), 'Evaluación eliminada.');
    if (ok) onClose();
  };
  if (readOnly) {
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
    <Modal title="Editar evaluación" onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <TextInput label="Fecha" type="date" value={f.date} onChange={(v) => setF((x) => ({ ...x, date: v }))} />
          <Select label="Curso" value={f.course_id} placeholder="Elegir curso…" onChange={(v) => setF((x) => ({ ...x, course_id: v, oas: [] }))} options={courses.map((c) => ({ value: c.id, label: str(c.name) }))} />
          <Select label="Asignatura" value={f.asignatura} placeholder="Elegir asignatura…" onChange={(v) => setF((x) => ({ ...x, asignatura: v, oas: [] }))} options={subjects.map((s) => ({ value: s.id, label: s.nombre }))} />
        </div>
        <div className="row wrap">
          <Select label="Tipo" value={f.tipo} onChange={(v) => setF((x) => ({ ...x, tipo: v }))} options={EVALUATION_TYPES.map((x) => ({ value: x.value, label: x.label }))} />
          <TextInput label="Título / OA evaluado" value={f.titulo} onChange={(v) => setF((x) => ({ ...x, titulo: v }))} />
        </div>
        {warn ? (
          <div className="alert warn">
            Ese día el curso ya tiene {load === 1 ? '1 evaluación sumativa' : `${load} evaluaciones sumativas`}. Considere otra fecha.
          </div>
        ) : null}
        <TextArea label="Observaciones (sin datos de estudiantes)" value={f.notas} onChange={(v) => setF((x) => ({ ...x, notas: v }))} rows={2} />
        {catCourse ? (
          <div className="field">
            <span className="field-label">Objetivos de Aprendizaje evaluados ({f.oas.length})</span>
            <OaPicker index={index} curso={catCourse} asignatura={f.asignatura} unidad="" value={f.oas} onChange={(oas) => setF((x) => ({ ...x, oas }))} disabled={false} />
          </div>
        ) : null}
        <div className="row between">
          <button className="ghost danger" onClick={() => void remove()}>
            Eliminar
          </button>
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={() => void save()} disabled={!valid}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
