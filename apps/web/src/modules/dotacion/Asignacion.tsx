/**
 * Asignación de profesores (reemplaza la hoja SR): por ciclo, cada celda es una asignatura del curso con su
 * docente y horas; aparte, las franjas (electivos y grupos que van a la misma hora).
 */
import { Layers, LayoutGrid, Pencil, Plus, Printer, Shuffle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { fmtN } from '../../lib/dotacion';
import { asignacionTabs, assignmentText, cicloGrid, distributeElectives, FRANJAS_TAB, franjaGroups, longElectives, multiWithoutFranja, summarizeCourses, type CicloGrid, type FranjaGroup } from '../../lib/mantenimiento';
import type { MutateOp, Rec } from '../../lib/sync';
import { str } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { AssignmentEditor, type AssignmentPreset } from './editors';
import { Chip, MantPage, Note, teacherOptions } from './parts';
import { useStaffing, type Staffing } from './useStaffing';

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const TAB_KEY = 'mch.mant.asignacion';
const readTab = () => {
  try {
    return sessionStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
};

/** Datos de una asignación para reescribirla (sin columnas del motor). */
export function assignmentData(a: Rec): Record<string, unknown> {
  const { id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...rest } = a;
  return rest;
}

export function Asignacion() {
  const s = useStaffing();
  const { plan, assignments, units } = s;
  const { tabs, initial } = asignacionTabs(plan);
  const [tabSel, setTab] = useState<string | null>(readTab);
  const tab = tabSel && tabs.includes(tabSel) ? tabSel : initial;
  const [edit, setEdit] = useState<{ rec: Rec | null; preset?: AssignmentPreset } | null>(null);
  const [printing, setPrinting] = useState<'one' | 'all' | null>(null);
  const choose = (t: string) => {
    setTab(t);
    try {
      sessionStorage.setItem(TAB_KEY, t);
    } catch {
      /* sin almacenamiento de sesión */
    }
  };
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  const ciclos = tabs.filter((t) => t !== FRANJAS_TAB);
  const printList = printing === 'all' ? tabs : [tab];

  return (
    <MantPage
      title="Asignación de profesores"
      lede='Reemplaza la hoja SR: cada celda es una asignatura del curso con su docente y horas. Haga clic para editar; use "+" para dividir entre dos docentes o agregar horas SEP/PIE.'
    >
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      <div className="m-actions m-actions--left">
        <button className="m-btn" onClick={() => setPrinting('one')}>
          <Printer size={16} aria-hidden="true" /> Imprimir {tab === FRANJAS_TAB ? 'franjas' : 'ciclo'} (Oficio)
        </button>
        <button className="m-btn" onClick={() => setPrinting('all')}>
          <Printer size={16} aria-hidden="true" /> Imprimir todos los ciclos
        </button>
        <button className="m-btn m-btn--primary" onClick={() => setEdit({ rec: null })}>
          <Plus size={16} aria-hidden="true" /> Nueva asignación
        </button>
      </div>
      <div className="m-tabs" role="tablist" aria-label="Ciclo">
        {tabs.map((t) => (
          <button key={t} role="tab" className="m-tab" aria-selected={t === tab} onClick={() => choose(t)}>
            {t}
          </button>
        ))}
      </div>

      <div className="m-screen-only">{tab === FRANJAS_TAB ? <Franjas s={s} onEdit={(rec, preset) => setEdit({ rec, ...(preset ? { preset } : {}) })} /> : <Grid s={s} grid={cicloGrid(tab, plan, assignments, units)} onEdit={(rec, preset) => setEdit({ rec, ...(preset ? { preset } : {}) })} />}</div>

      {printing ? (
        <div className="m-print-only">
          <style>{'@page { size: legal landscape; margin: 8mm; }'}</style>
          {printList.map((t) => (
            <div key={t} className="m-print-page">
              <h2>
                Asignación de profesores {s.anio} · {t}
              </h2>
              {t === FRANJAS_TAB ? <PrintFranjas s={s} /> : <PrintGrid s={s} grid={cicloGrid(t, plan, assignments, units)} />}
            </div>
          ))}
        </div>
      ) : null}

      {edit ? <AssignmentEditor anio={s.anio} record={edit.rec} {...(edit.preset ? { preset: edit.preset } : {})} teachers={teacherOptions(s)} courses={plan.cursos} subjects={plan.asignaturas} spaces={plan.espacios} onClose={() => setEdit(null)} /> : null}
      {ciclos.length === 0 && !s.loading ? <p className="m-empty">Agregue los cursos del año en «Cursos, sedes y bloques» para ver la hoja por ciclo.</p> : null}
    </MantPage>
  );
}

function cellLabel(s: Staffing, a: Rec): { code: string; vac: boolean; sin: boolean } {
  const doc = str(a.docente_id);
  const t = doc ? s.teacherById.get(doc) : undefined;
  return { code: doc ? (s.codes.get(doc) ?? '¿?') : 'Sin doc.', vac: t?.vacante === true, sin: !doc };
}

function Grid({ s, grid, onEdit }: { s: Staffing; grid: CicloGrid; onEdit: (rec: Rec | null, preset?: AssignmentPreset) => void }) {
  const { plan } = s;
  if (!grid.cursos.length) return null;
  return (
    <section className="m-panel">
      <div className="m-table-wrap m-sr-wrap">
        <table className="m-table m-sr">
          <thead>
            <tr>
              <th className="m-sr__curso">Curso</th>
              {grid.cols.map((c) => (
                <th key={c.id}>{c.corto || c.nombre}</th>
              ))}
              <th>Franjas</th>
              <th className="t-num">Total</th>
              <th className="t-num">Plan</th>
            </tr>
          </thead>
          <tbody>
            {grid.cursos.map((c) => {
              const total = grid.total(c.id);
              return (
                <tr key={c.id}>
                  <th className="m-sr__curso">{c.nombre}</th>
                  {grid.cols.map((col) => (
                    <td key={col.id} className="m-sr__c">
                      {grid.cell(c.id, col.id).map((a) => {
                        const l = cellLabel(s, a);
                        const comp = arr(a.cursos).length > 1;
                        const sub = [comp ? 'comp.' : '', str(a.nombre)].filter(Boolean).join(' · ');
                        return (
                          <button key={a.id} className={`m-sr__a ${l.sin ? 'is-sin' : ''} ${l.vac ? 'is-vac' : ''}`} onClick={() => onEdit(a)} title={assignmentText(a, plan.cursos, plan.asignaturas)}>
                            <span className="m-sr__doc">{l.code}</span>
                            <span className="m-sr__h">
                              {fmtN(Number(a.horas) || 0)}
                              {str(a.tipo) && a.tipo !== 'SR' ? ` ${str(a.tipo)}` : ''}
                            </span>
                            {sub ? <span className="m-sr__n">{sub}</span> : null}
                          </button>
                        );
                      })}
                      <button className="m-sr__mas" aria-label={`Agregar ${col.nombre} en ${c.nombre}`} title={`Agregar ${col.nombre} en ${c.nombre}`} onClick={() => onEdit(null, { cursos: [c.id], asignatura: col.id })}>
                        +
                      </button>
                    </td>
                  ))}
                  <td className="small">
                    {grid.franjas(c.id).map((f) => (
                      <Chip key={f} tone="plan">
                        {f}
                      </Chip>
                    ))}
                  </td>
                  <td className="t-num">
                    <strong>{fmtN(total)}</strong>
                  </td>
                  <td className={`t-num ${c.horas_plan && total !== c.horas_plan ? 'is-high' : ''}`}>{fmtN(c.horas_plan)}</td>
                </tr>
              );
            })}
            <tr className="is-muted">
              <th className="m-sr__curso">Total</th>
              {grid.cols.map((col) => (
                <td key={col.id} className="t-num-l">
                  {fmtN(grid.colTotal(col.id))}
                </td>
              ))}
              <td />
              <td className="t-num">
                <strong>{fmtN(grid.grandTotal)}</strong>
              </td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      {grid.extra.length ? (
        <div className="m-actions m-actions--left m-extra">
          <span className="small muted">Agregar otra asignatura a este ciclo:</span>
          {grid.extra.slice(0, 12).map((a) => (
            <button key={a.id} className="m-chip-btn" onClick={() => onEdit(null, { cursos: grid.cursos[0] ? [grid.cursos[0].id] : [], asignatura: a.id })}>
              {a.corto || a.nombre}
            </button>
          ))}
        </div>
      ) : null}
      <Note>Rojo en "Plan": el total no coincide con las horas del plan de estudio del curso (se editan en Cursos). Celdas amarillas: sin docente; grises: docente vacante.</Note>
    </section>
  );
}

function PrintGrid({ s, grid }: { s: Staffing; grid: CicloGrid }) {
  return (
    <table className="m-print-table">
      <thead>
        <tr>
          <th>Curso</th>
          {grid.cols.map((c) => (
            <th key={c.id}>{c.corto || c.nombre}</th>
          ))}
          <th>Franjas</th>
          <th>Total</th>
          <th>Plan</th>
        </tr>
      </thead>
      <tbody>
        {grid.cursos.map((c) => (
          <tr key={c.id}>
            <th>{c.nombre}</th>
            {grid.cols.map((col) => (
              <td key={col.id}>
                {grid.cell(c.id, col.id).map((a) => (
                  <div key={a.id}>
                    {cellLabel(s, a).code} {fmtN(Number(a.horas) || 0)}
                    {str(a.nombre) ? <small> {str(a.nombre)}</small> : null}
                  </div>
                ))}
              </td>
            ))}
            <td>{grid.franjas(c.id).join(', ')}</td>
            <td>{fmtN(grid.total(c.id))}</td>
            <td>{fmtN(c.horas_plan)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PrintFranjas({ s }: { s: Staffing }) {
  const groups = franjaGroups(s.assignments, s.units);
  return (
    <>
      {groups.map((g) => (
        <table key={g.nombre} className="m-print-table">
          <caption>
            {g.nombre} · {summarizeCourses(g.cursos, s.plan.cursos)} · {g.horasHorario} h en el horario
          </caption>
          <tbody>
            {g.miembros.map((a) => (
              <tr key={a.id}>
                <td>{str(a.nombre) || s.plan.asignaturas.find((x) => x.id === a.asignatura)?.nombre}</td>
                <td>{str(s.teacherById.get(str(a.docente_id))?.nombre) || 'Sin docente'}</td>
                <td>{fmtN(Number(a.horas) || 0)} h</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </>
  );
}

const NEW_FRANJA = '__nueva';
const NO_FRANJA = '__sin';

function Franjas({ s, onEdit }: { s: Staffing; onEdit: (rec: Rec | null, preset?: AssignmentPreset) => void }) {
  const { plan, assignments, units } = s;
  const groups = useMemo(() => franjaGroups(assignments, units), [assignments, units]);
  const multi = multiWithoutFranja(assignments);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [distribute, setDistribute] = useState<'reorganizar' | 'repartir' | null>(null);
  const cursos34 = plan.cursos.filter((c) => /^[34]\s*°?\s*medio/i.test(c.nombre) || /^[34]M/i.test(c.id)).map((c) => c.id);
  const names = groups.map((g) => g.nombre);

  const move = async (a: Rec, dest: string) => {
    if (!dest) return;
    let franja = dest;
    if (dest === NEW_FRANJA) {
      const n = window.prompt('Nombre de la nueva franja', `Electivo ${names.length + 1}`);
      if (!n?.trim()) return;
      franja = n.trim();
    }
    if (dest === NO_FRANJA) franja = '';
    await s.mutate([{ table: 'staffing_assignments', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...assignmentData(a), franja, horas_franja: franja ? (a.horas_franja ?? null) : null } }], 'Asignación movida.');
  };

  return (
    <>
      <section className="m-panel">
        <Note>
          Una <strong>franja</strong> agrupa asignaciones que ocurren a la misma hora para un grupo de cursos (electivos de 3° y 4° medio, Artes/Música, Religión/Taller). En el horario es un solo bloque que ocupa a todos sus docentes y cursos.
        </Note>
        <div className="m-actions m-actions--left">
          <button className="m-btn m-btn--sm m-btn--primary" onClick={() => setDistribute('reorganizar')}>
            <LayoutGrid size={15} aria-hidden="true" /> Reorganizar Electivos {s.anio} (7 + 7 + 7)
          </button>
          <button className="m-btn m-btn--sm" onClick={() => onEdit(null, { asignatura: 'ele', cursos: cursos34, franja: 'Electivo 1', horas: 6 })}>
            <Plus size={15} aria-hidden="true" /> Agregar electivo
          </button>
          <button className="m-btn m-btn--sm" onClick={() => setDistribute('repartir')}>
            <Shuffle size={15} aria-hidden="true" /> Repartir electivos automáticamente
          </button>
        </div>
      </section>
      {groups.length ? (
        groups.map((g) => <FranjaCard key={g.nombre} s={s} g={g} others={names.filter((n) => n !== g.nombre)} onRename={() => setRenaming(g.nombre)} onMove={move} onEdit={onEdit} />)
      ) : (
        <section className="m-panel">
          <p className="m-empty">No hay franjas todavía. Al importar la DOTACIÓN, los electivos se reparten en franjas automáticamente.</p>
        </section>
      )}
      {multi.length ? (
        <section className="m-panel">
          <h2 className="m-h2">Asignaciones de varios cursos sin franja</h2>
          <ul className="m-list">
            {multi.map((a) => (
              <li key={a.id}>
                <button className="m-link" onClick={() => onEdit(a)}>
                  {assignmentText(a, plan.cursos, plan.asignaturas)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {renaming ? <RenameFranja s={s} name={renaming} onClose={() => setRenaming(null)} /> : null}
      {distribute ? <DistributeElectives s={s} mode={distribute} onClose={() => setDistribute(null)} /> : null}
    </>
  );
}

function FranjaCard({ s, g, others, onRename, onMove, onEdit }: { s: Staffing; g: FranjaGroup; others: string[]; onRename: () => void; onMove: (a: Rec, dest: string) => void; onEdit: (rec: Rec) => void }) {
  const { plan } = s;
  const unequal = g.horas.length > 1 && !g.miembros.some((a) => a.horas_franja !== null && a.horas_franja !== undefined);
  return (
    <section className="m-panel" aria-label={g.nombre}>
      <div className="m-panel__head">
        <h2>
          <Layers size={18} aria-hidden="true" />
          {g.nombre}
        </h2>
        <div className="m-panel__acts">
          <Chip>
            {g.miembros.length} {g.miembros.length === 1 ? 'opción' : 'opciones'}
          </Chip>
          <Chip tone="ink">{summarizeCourses(g.cursos, plan.cursos)}</Chip>
          <Chip tone={unequal ? 'proto' : 'neutral'}>{g.horas.map((h) => String(h)).join(' / ')} h c/u</Chip>
          <Chip tone="plan">{g.horasHorario} h en el horario</Chip>
          {g.repetidos.length ? <Chip tone="proto">Docente repetido: {g.repetidos.map((d) => s.codes.get(d) ?? d).join(', ')}</Chip> : null}
          <button className="m-btn m-btn--sm m-btn--ghost" onClick={onRename}>
            <Pencil size={15} aria-hidden="true" /> Renombrar
          </button>
        </div>
      </div>
      <div className="m-table-wrap">
        <table className="m-table">
          <thead>
            <tr>
              <th>Electivo / asignatura</th>
              <th>Docente</th>
              <th className="t-num">Horas</th>
              <th>Sala</th>
              <th>Cursos</th>
              <th>Mover a</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {g.miembros.map((a) => (
              <tr key={a.id}>
                <td>{str(a.nombre) || plan.asignaturas.find((x) => x.id === a.asignatura)?.nombre || str(a.asignatura)}</td>
                <td>{str(a.docente_id) ? str(s.teacherById.get(str(a.docente_id))?.nombre) || '¿?' : 'Sin docente'}</td>
                <td className="t-num">{fmtN(Number(a.horas) || 0)}</td>
                <td className="small">{plan.espacios.find((e) => e.id === a.espacio)?.nombre ?? ''}</td>
                <td className="small">{summarizeCourses(arr(a.cursos), plan.cursos)}</td>
                <td>
                  <select className="m-input m-input--sm" aria-label={`Mover ${str(a.nombre) || 'asignación'} a otra franja`} value="" onChange={(e) => onMove(a, e.target.value)}>
                    <option value="">—</option>
                    {others.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                    <option value={NEW_FRANJA}>Nueva franja…</option>
                    <option value={NO_FRANJA}>Sin franja</option>
                  </select>
                </td>
                <td>
                  <button className="m-icon-btn" aria-label="Editar" onClick={() => onEdit(a)}>
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RenameFranja({ s, name, onClose }: { s: Staffing; name: string; onClose: () => void }) {
  const [v, setV] = useState(name);
  const save = async () => {
    const n = v.trim();
    if (!n || n === name) return onClose();
    const ops: MutateOp[] = s.assignments.filter((a) => a.franja === name).map((a) => ({ table: 'staffing_assignments', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...assignmentData(a), franja: n } }));
    if (await s.mutate(ops, 'Franja renombrada.')) onClose();
  };
  return (
    <Modal title="Renombrar franja" onClose={onClose}>
      <label className="m-field">
        <span className="m-field__label">Nombre</span>
        <input className="m-input" value={v} onChange={(e) => setV(e.target.value)} autoFocus />
      </label>
      <div className="row end">
        <button className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button onClick={() => void save()}>Guardar</button>
      </div>
    </Modal>
  );
}

/**
 * «Reorganizar (7 + 7 + 7)»: los electivos de 6 h en 3 franjas parejas; «Repartir»: todos los electivos en las
 * franjas que se indiquen. En ambos casos sin repetir docente dentro de una franja.
 */
function DistributeElectives({ s, mode, onClose }: { s: Staffing; mode: 'reorganizar' | 'repartir'; onClose: () => void }) {
  const pool = mode === 'reorganizar' ? longElectives(s.assignments) : s.assignments.filter((a) => a.asignatura === 'ele');
  const [n, setN] = useState(3);
  const plan = useMemo(() => distributeElectives(pool, mode === 'reorganizar' ? 3 : n), [pool, n, mode]);
  const byFranja = new Map<string, Rec[]>();
  for (const a of pool) {
    const f = plan.get(a.id)!;
    byFranja.set(f, [...(byFranja.get(f) ?? []), a]);
  }
  const apply = async () => {
    const ops: MutateOp[] = pool.filter((a) => a.franja !== plan.get(a.id)).map((a) => ({ table: 'staffing_assignments', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...assignmentData(a), franja: plan.get(a.id)! } }));
    if (await s.mutate(ops, `Electivos repartidos en ${byFranja.size} franjas.`)) onClose();
  };
  return (
    <Modal title={mode === 'reorganizar' ? `Reorganizar Electivos ${s.anio} (7 + 7 + 7)` : 'Repartir electivos'} onClose={onClose} wide>
      {pool.length === 0 ? (
        <p className="m-empty">No hay electivos (asignatura «Electivo»{mode === 'reorganizar' ? ' de 4 h o más' : ''}).</p>
      ) : (
        <>
          {mode === 'repartir' ? (
            <label className="m-field m-field--inline">
              <span className="m-field__label">Cantidad de franjas</span>
              <input className="m-input m-input--num" type="number" min={1} max={8} value={n} onChange={(e) => setN(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} />
            </label>
          ) : null}
          <Note>
            Se reparten {pool.length} electivos {mode === 'reorganizar' ? 'de 6 h en 3 franjas parejas' : `en ${n} franjas`} sin repetir docente en una misma franja. Revise el resultado antes de aplicar; luego puede moverlos uno a uno con «Mover a».
          </Note>
          <div className="m-grid-3">
            {[...byFranja.entries()]
              .sort((a, b) => a[0].localeCompare(b[0], 'es', { numeric: true }))
              .map(([f, xs]) => (
                <div key={f} className="m-mini">
                  <strong>
                    {f} · {xs.length} opciones
                  </strong>
                  <ul>
                    {xs.map((a) => (
                      <li key={a.id}>
                        {str(a.nombre) || 'Electivo'} <span className="muted">({s.codes.get(str(a.docente_id)) || 'sin docente'})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        </>
      )}
      <div className="row end">
        <button className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button onClick={() => void apply()} disabled={!pool.length}>
          Aplicar
        </button>
      </div>
    </Modal>
  );
}
