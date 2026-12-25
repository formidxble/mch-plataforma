/**
 * PIE (decreto 170): reemplaza las hojas «PIE», «PIE sin JEC» y «Carga PIE». Con la matrícula NEET y NEEP de
 * cada curso se calculan las horas requeridas, las del docente diferencial, el contrato y otros profesionales.
 */
import { Pencil, Scale, UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { fmtN } from '../../lib/dotacion';
import { maxAula, otherPieTeachers, pieLoads, pieTotals, pieWithoutJec, type PieCurso, type PieRow, type PlanConfig } from '../../lib/mantenimiento';
import { newId, type MutateOp, type Rec } from '../../lib/sync';
import { str } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { TeacherEditor } from './editors';
import { Chip, MantPage, MTabs, Note, Stat } from './parts';
import { useStaffing, type Staffing } from './useStaffing';

const n2 = (n: number) => n.toLocaleString('es-CL', { maximumFractionDigits: 2 });
const TABS = [
  { id: 'cursos', label: 'Horas por curso (decreto 170)' },
  { id: 'carga', label: 'Carga de docentes PIE' },
];

export function Pie() {
  const s = useStaffing();
  const { plan, assignments } = s;
  const [tab, setTab] = useState('cursos');
  const [newPie, setNewPie] = useState(false);
  const [editTeacher, setEditTeacher] = useState<Rec | null>(null);
  const [assign, setAssign] = useState<PieRow | null>(null);
  const T = useMemo(() => pieTotals(plan, assignments), [plan, assignments]);

  const setCourse = (cid: string, patch: Partial<PieCurso>) => s.saveConfig((p) => ({ ...p, pie: { ...p.pie, cursos: { ...p.pie.cursos, [cid]: { ...p.pie.cursos[cid], ...patch } } } }));
  const setCoord = (patch: Partial<PlanConfig['pie']['coord']>) => s.saveConfig((p) => ({ ...p, pie: { ...p.pie, coord: { ...p.pie.coord, ...patch } } }));
  const applyRule = () => {
    if (!window.confirm('Se quitarán las bases y horas por NEET distintas de la regla que venían de la planilla. ¿Continuar?')) return;
    void s.saveConfig((p) => ({ ...p, pie: { ...p.pie, cursos: Object.fromEntries(Object.entries(p.pie.cursos).map(([k, v]) => [k, { ...v, base: null, h_neet: null }])) } }), 'Regla aplicada a todos los cursos.');
  };

  return (
    <MantPage
      title="PIE (decreto 170)"
      lede={`Reemplaza las hojas "PIE ${s.anio}", "PIE sin JEC" y "Carga PIE". Ingrese la matrícula NEET y NEEP de cada curso: las horas requeridas, las del docente diferencial y el contrato (tabla 65/35) se calculan solas. Las horas de apoyo en aula se asignan al docente PIE y suman en su carga y en la entrega.`}
      actions={
        <button className="m-btn" onClick={() => setNewPie(true)}>
          <UserPlus size={16} aria-hidden="true" /> Docente PIE
        </button>
      }
    >
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      <MTabs tabs={TABS} value={tab} onChange={setTab} label="Vista PIE" />
      <div className="m-stats m-stats--4">
        <Stat value={`${fmtN(T.neet)} / ${fmtN(T.neep)}`} label="estudiantes NEET / NEEP" />
        <Stat value={fmtN(T.ped)} label={`horas pedagógicas docente diferencial (${fmtN(T.asignadas)} asignadas)`} />
        <Stat value={fmtN(T.contratoTotal)} label="horas de contrato (incluye coordinación)" />
        <Stat value={T.prof.toLocaleString('es-CL', { maximumFractionDigits: 1 })} label="horas cronológicas de otros profesionales" />
      </div>
      {tab === 'carga' ? (
        <CargaPie s={s} onEdit={setEditTeacher} />
      ) : (
        <section className="m-panel">
          {plan.cursos.length === 0 ? (
            <p className="m-empty">Agregue los cursos del año en «Cursos, sedes y bloques».</p>
          ) : (
            <div className="m-table-wrap">
              <table className="m-table m-table--dense m-pie">
                <thead>
                  <tr>
                    <th>Curso</th>
                    <th>PIE</th>
                    <th>JEC</th>
                    <th>NEET</th>
                    <th>NEEP</th>
                    <th className="t-num" title={`Base + NEEP × ${plan.pie_reglas.por_neep}`}>
                      Hrs. requeridas
                    </th>
                    <th className="t-num" title="Horas del profesor PIE por los NEET">
                      Prof. x NEET
                    </th>
                    <th className="t-num">Prof. x NEEP</th>
                    <th className="t-num">Hrs. ped. doc. dif.</th>
                    <th className="t-num">Hrs. crono.</th>
                    <th className="t-num">Contrato</th>
                    <th className="t-num" title="Horas requeridas − horas cronológicas del docente diferencial">
                      Otros prof.
                    </th>
                    <th>Docente PIE asignado</th>
                  </tr>
                </thead>
                <tbody>
                  {T.rows.map((f) => {
                    const falta = f.ped - f.asignadas;
                    return (
                      <tr key={f.curso.id} className={f.activo ? '' : 'is-muted'}>
                        <td>
                          <strong>{f.curso.nombre}</strong>
                        </td>
                        <td>
                          <input type="checkbox" aria-label={`${f.curso.nombre}: curso con PIE`} checked={f.activo} onChange={(e) => void setCourse(f.curso.id, { activo: e.target.checked })} />
                        </td>
                        <td>
                          <input type="checkbox" aria-label={`${f.curso.nombre}: con JEC`} checked={f.jec} onChange={(e) => void setCourse(f.curso.id, { jec: e.target.checked })} />
                        </td>
                        <td>
                          <NumInput label={`${f.curso.nombre}: NEET`} value={f.data.neet} onSave={(v) => setCourse(f.curso.id, { neet: v })} />
                        </td>
                        <td>
                          <NumInput label={`${f.curso.nombre}: NEEP`} value={f.data.neep} onSave={(v) => setCourse(f.curso.id, { neep: v })} />
                        </td>
                        <td className="t-num">
                          {fmtN(f.req)}
                          {f.base !== f.baseRegla ? (
                            <>
                              {' '}
                              <Chip tone="warn" title={`Base distinta a la regla (${fmtN(f.baseRegla)})`}>
                                base {fmtN(f.base)}
                              </Chip>
                            </>
                          ) : null}
                        </td>
                        <td className="t-num">
                          {fmtN(f.hN)}
                          {f.hNeet !== f.hNeetRegla ? (
                            <>
                              {' '}
                              <Chip tone="warn" title={`Distinto a la regla (${fmtN(f.hNeetRegla)})`}>
                                ≠
                              </Chip>
                            </>
                          ) : null}
                        </td>
                        <td className="t-num">{fmtN(f.hP)}</td>
                        <td className="t-num">
                          <strong>{fmtN(f.ped)}</strong>
                        </td>
                        <td className="t-num">{n2(f.crono)}</td>
                        <td className="t-num">{f.contrato === null ? '¿?' : fmtN(f.contrato)}</td>
                        <td className="t-num">{n2(f.prof)}</td>
                        <td className="m-pie__doc">
                          {f.asigs.map((a, i) => (
                            <span key={a.id}>
                              {i ? <br /> : null}
                              {str(s.teacherById.get(str(a.docente_id))?.nombre) || 'Sin docente'} ({fmtN(Number(a.horas) || 0)} h)
                            </span>
                          ))}
                          {!f.asigs.length && f.ped ? <span className="small muted">Sin docente</span> : null}
                          {f.ped && f.asigs.length && Math.abs(falta) > 0.01 ? (
                            <>
                              {' '}
                              <Chip tone="proto">{falta > 0 ? `faltan ${fmtN(falta)} h` : `sobran ${fmtN(-falta)} h`}</Chip>
                            </>
                          ) : null}{' '}
                          <button className="m-icon-btn" aria-label={`Asignar docente PIE en ${f.curso.nombre}`} onClick={() => setAssign(f)}>
                            <Pencil size={14} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  <tr>
                    <td>
                      <strong>Coordinación PIE</strong>
                    </td>
                    <td colSpan={9} />
                    <td>
                      <NumInput label="Horas de coordinación PIE" value={plan.pie.coord.horas} onSave={(v) => setCoord({ horas: v ?? 0 })} />
                    </td>
                    <td />
                    <td>
                      <select className="m-input m-input--sm" aria-label="Coordinador/a PIE" value={plan.pie.coord.docente} onChange={(e) => void setCoord({ docente: e.target.value })}>
                        <option value="">Sin asignar</option>
                        {s.teachers
                          .slice()
                          .sort((a, b) => str(a.nombre).localeCompare(str(b.nombre), 'es'))
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {str(t.nombre)}
                            </option>
                          ))}
                      </select>
                    </td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr>
                    <th>Total</th>
                    <th />
                    <th />
                    <th className="t-num-l">{fmtN(T.neet)}</th>
                    <th className="t-num-l">{fmtN(T.neep)}</th>
                    <th className="t-num">{fmtN(T.req)}</th>
                    <th />
                    <th />
                    <th className="t-num">{fmtN(T.ped)}</th>
                    <th className="t-num">{n2(T.crono)}</th>
                    <th className="t-num">{fmtN(T.contratoTotal)}</th>
                    <th className="t-num">{n2(T.prof)}</th>
                    <th />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          <Note>
            Regla: horas requeridas = {fmtN(plan.pie_reglas.base_jec)} (con JEC) o {fmtN(plan.pie_reglas.base_sin_jec)} (sin JEC) + {fmtN(plan.pie_reglas.por_neep)} por cada NEEP. Profesor PIE por NEET: {fmtN(plan.pie_reglas.neet_jec)} h con JEC, {fmtN(plan.pie_reglas.neet_sin_jec)} h sin JEC. Contrato según la tabla 65/35 (editable en{' '}
            <button className="m-link" onClick={() => navigate('/admin/sistema')}>
              "Año, respaldo y plataforma"
            </button>
            ). Lo marcado en amarillo viene distinto de la regla en la planilla importada:{' '}
            {T.overrides ? (
              <button className="m-link" onClick={applyRule}>
                aplicar la regla a todos
              </button>
            ) : (
              'no hay diferencias'
            )}
            .
          </Note>
          <JecComparison plan={plan} totals={T} />
        </section>
      )}
      {newPie ? <TeacherEditor anio={s.anio} record={null} users={s.users} preset={{ depto: 'PIE' }} title="Nuevo docente PIE" onClose={() => setNewPie(false)} /> : null}
      {editTeacher ? <TeacherEditor anio={s.anio} record={editTeacher} users={s.users} onClose={() => setEditTeacher(null)} /> : null}
      {assign ? <AssignPie s={s} row={assign} onClose={() => setAssign(null)} /> : null}
    </MantPage>
  );
}

function JecComparison({ plan, totals }: { plan: PlanConfig; totals: ReturnType<typeof pieTotals> }) {
  const c = pieWithoutJec(plan, totals);
  if (!c) return null;
  return (
    <p className="m-note">
      <Scale size={15} aria-hidden="true" />
      <span>
        Si los {c.cursos} cursos marcados con JEC quedaran sin JEC: {fmtN(c.req)} horas requeridas menos, {fmtN(c.ped)} horas pedagógicas menos del docente diferencial y {fmtN(c.contrato)} horas de contrato menos.
      </span>
    </p>
  );
}

/** Campo numérico que guarda al salir (no en cada tecla). */
function NumInput({ label, value, onSave }: { label: string; value: number | undefined | null; onSave: (v: number | undefined) => unknown }) {
  const shown = value === undefined || value === null ? '' : String(value);
  return (
    <input
      key={shown}
      className="m-input m-input--sm m-input--num"
      type="number"
      min={0}
      step={1}
      aria-label={label}
      defaultValue={shown}
      onBlur={(e) => {
        const t = e.target.value.trim();
        const v = t === '' ? undefined : Number(t);
        if (t === shown || (v !== undefined && (!Number.isFinite(v) || v < 0))) return;
        void onSave(v);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function CargaPie({ s, onEdit }: { s: Staffing; onEdit: (t: Rec) => void }) {
  const { plan, teachers, assignments } = s;
  const loads = useMemo(() => pieLoads(plan, teachers, assignments), [plan, teachers, assignments]);
  const others = otherPieTeachers(loads, teachers);
  const name = (id: string) => plan.cursos.find((c) => c.id === id)?.nombre ?? id;
  if (!loads.length)
    return (
      <section className="m-panel">
        <p className="m-empty">No hay docentes PIE. Importe la DOTACIÓN (hojas PIE y Carga PIE) o agréguelos con "Docente PIE".</p>
      </section>
    );
  const tbl = Object.keys(plan.tabla6535).length ? plan.tabla6535 : undefined;
  return (
    <section className="m-panel">
      <div className="m-table-wrap">
        <table className="m-table m-table--dense">
          <thead>
            <tr>
              <th>Docente</th>
              <th>Cursos (horas de apoyo)</th>
              <th className="t-num">Aula PIE</th>
              <th className="t-num" title="Contrato según tabla 65/35 para esas horas de aula, más coordinación">
                Contrato necesario
              </th>
              <th className="t-num">PIE titular</th>
              <th className="t-num">PIE contrata</th>
              <th className="t-num">Otras horas</th>
              <th className="t-num">Diferencia</th>
              <th>Observaciones</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {loads.map((f) => (
              <tr key={f.teacher.id}>
                <td>
                  <strong>{str(f.teacher.nombre) || f.teacher.id}</strong>
                  {f.teacher.vacante === true ? (
                    <>
                      {' '}
                      <Chip tone="warn">vacante</Chip>
                    </>
                  ) : null}
                </td>
                <td className="small">
                  {[...f.asigs.map((a) => `${(Array.isArray(a.cursos) ? (a.cursos as string[]) : []).map(name).join(', ')} (${fmtN(Number(a.horas) || 0)})`), ...(f.coordH ? [`Coordinación (${fmtN(f.coordH)})`] : [])].join(' · ') || 'Sin cursos'}
                </td>
                <td className="t-num">{fmtN(f.aula)}</td>
                <td className="t-num">{f.excede ? <Chip tone="proto">excede</Chip> : fmtN(f.necesario ?? 0)}</td>
                <td className="t-num">{f.tit ? fmtN(f.tit) : ''}</td>
                <td className="t-num">{f.cta ? fmtN(f.cta) : ''}</td>
                <td className="t-num">{f.otras ? fmtN(f.otras) : ''}</td>
                <td className="t-num">{f.dif === null ? '' : f.dif ? <Chip tone={f.dif < 0 ? 'proto' : 'warn'}>{`${f.dif > 0 ? '+' : ''}${fmtN(f.dif)}`}</Chip> : <Chip tone="ok">0</Chip>}</td>
                <td className="small">{str(f.teacher.obs)}</td>
                <td>
                  {f.teacher.rev ? (
                    <button className="m-icon-btn" aria-label={`Editar docente ${str(f.teacher.nombre)}`} onClick={() => onEdit(f.teacher)}>
                      <Pencil size={14} aria-hidden="true" />
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {loads.some((f) => f.excede) ? <Note warn>"Excede": las horas de apoyo asignadas superan el máximo de aula de un contrato de 44 h ({maxAula(44, tbl)} h según la tabla 65/35). Reparta los cursos entre más docentes.</Note> : null}
      {others.length ? (
        <Note>
          Además, {others.length} docentes de otras asignaturas tienen horas PIE en su contrato ({fmtN(others.reduce((t, d) => t + pieHours(d), 0))} h en total): {others.map((d) => `${s.codes.get(d.id) ?? str(d.nombre)} (${fmtN(pieHours(d))})`).join(', ')}.
        </Note>
      ) : null}
      <Note>Diferencia = (PIE titular + PIE contrata) − contrato necesario. Negativa: faltan horas de contrato; positiva: quedan horas por asignar. Las horas de contrato se editan en la ficha del docente.</Note>
    </section>
  );
}

const pieHours = (t: Rec) => {
  const h = (t.horas ?? {}) as Record<string, unknown>;
  return (Number(h.pie_tit) || 0) + (Number(h.pie_cta) || 0);
};

/** Asigna uno o dos docentes PIE a un curso (co-docencia: suma en su carga, no ocupa bloques del horario). */
function AssignPie({ s, row, onClose }: { s: Staffing; row: PieRow; onClose: () => void }) {
  const initial = row.asigs.length ? row.asigs.map((a) => ({ id: a.id, docente: str(a.docente_id), horas: String(Number(a.horas) || '') })) : [{ id: '', docente: '', horas: row.ped ? String(row.ped) : '' }];
  while (initial.length < 2) initial.push({ id: '', docente: '', horas: '' });
  const [rows, setRows] = useState(initial);
  const isPie = (t: Rec) => str(t.depto).toLowerCase() === 'pie' || pieHours(t) > 0;
  const sorted = s.teachers.slice().sort((a, b) => str(a.nombre).localeCompare(str(b.nombre), 'es'));
  const save = async () => {
    const ops: MutateOp[] = [];
    for (const r of rows) {
      const h = Number(r.horas.replace(',', '.'));
      const prev = r.id ? row.asigs.find((a) => a.id === r.id) : undefined;
      if (!r.docente || !(h > 0)) {
        if (prev) ops.push({ table: 'staffing_assignments', op: 'delete', id: prev.id, expectedRev: prev.rev });
        continue;
      }
      const { id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...rest } = prev ?? ({} as Rec);
      ops.push({ table: 'staffing_assignments', op: 'upsert', id: prev?.id ?? newId('sta_'), expectedRev: prev?.rev ?? 0, data: { ...rest, anio: s.anio, asignatura: 'pie', cursos: [row.curso.id], docente_id: r.docente, horas: h, tipo: 'PIE' } });
    }
    if (await s.mutate(ops, 'Apoyo PIE guardado.')) onClose();
  };
  return (
    <Modal title={`Apoyo PIE · ${row.curso.nombre}`} onClose={onClose} wide>
      <p>
        El curso requiere <strong>{fmtN(row.ped)} horas pedagógicas</strong> del docente diferencial ({fmtN(row.hN)} por NEET + {fmtN(row.hP)} por NEEP).
      </p>
      {rows.map((r, i) => (
        <div key={i} className="m-grid-2 m-grid-2--form">
          <label className="m-field">
            <span className="m-field__label">{i ? 'Segundo docente (opcional)' : 'Docente PIE'}</span>
            <select className="m-input" value={r.docente} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, docente: e.target.value } : y)))}>
              <option value="">Sin docente</option>
              <optgroup label="Docentes PIE">
                {sorted.filter(isPie).map((t) => (
                  <option key={t.id} value={t.id}>
                    {str(t.nombre)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Otros">
                {sorted
                  .filter((t) => !isPie(t))
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {str(t.nombre)}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
          <label className="m-field">
            <span className="m-field__label">Horas</span>
            <input className="m-input m-input--num" type="number" min={0} step={1} value={r.horas} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, horas: e.target.value } : y)))} />
          </label>
        </div>
      ))}
      <Note>Se guardan como asignaciones "Apoyo PIE en aula" de tipo PIE: suman en la carga del docente y aparecen en la entrega de carga, pero no ocupan bloques en el horario del curso.</Note>
      <div className="row end">
        <button className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button onClick={() => void save()}>Guardar</button>
      </div>
    </Modal>
  );
}
