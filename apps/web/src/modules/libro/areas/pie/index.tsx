/** PIE y planes: por curso, quién tiene planes, documentos y atenciones PIE, qué falta y qué vence; y todos los planes. */
import { Printer, Search } from 'lucide-react';
import { useState } from 'react';
import { formatDate, longDate, todayIso } from '../../../../lib/dates';
import { variablesDe } from '../../../../lib/libroConfig';
import { estadoPlan, ESTADOS_PLAN, faltaPlan, filasPie, leerPlan, TIPO_PLAN, TIPOS_PLAN, tipoPlan, tiposPosibles, vencePlan, type FilaPie } from '../../../../lib/libroPlanes';
import { coincideEstudiante, nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { str, useApp, useTables } from '../../../../ui/context';
import { Badge, Modal, Page, Status } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import { ElegirEstudiantes, Membrete, Pestanas, SelectCurso, useBase, useImprimir, type Base } from '../cartas/comun';
import Documentos from './Documentos';
import { datosTitular, EditorPlan, type TitularPlan } from './EditorPlan';
import { HojaPlan } from './HojaPlan';
import { FilaPlan } from './Planes';

const SIN: Rec[] = [];
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
type Abierto = { plan: Rec | null; titular: TitularPlan };
const titularDe = (p: Rec): TitularPlan => (p.scope_type === 'course' ? { scope: 'course', id: str(p.scope_id), courseId: str(p.scope_id) } : { scope: 'student', id: str(p.student_id) || str(p.scope_id), courseId: str(p.course_id) });

export default function Pie({ path }: { path: string }) {
  const { user } = useApp();
  const base = useBase();
  const libro = useTables(['plans', 'evidences', 'student_events'], { enabled: can(user, 'libro.view_fichas') });
  const { plans = SIN, evidences = SIN, student_events: events = SIN } = libro.data;
  const [abierto, setAbierto] = useState<Abierto | null>(null);
  const tab = path.split('/')[3] === 'planes' ? 'planes' : 'curso';
  return (
    <Page title="PIE y planes" subtitle="Apoyos, documentos y atenciones por curso">
      <Status loading={libro.loading || base.loading} error={libro.error ?? base.error} onRetry={() => (void libro.refresh(), base.refresh())} />
      <Pestanas
        label="Secciones de PIE y planes"
        value={tab}
        onChange={(t) => navigate(t === 'planes' ? '/libro/pie/planes' : '/libro/pie')}
        tabs={[
          { id: 'curso', label: 'PIE por curso' },
          { id: 'planes', label: 'Todos los planes' },
        ]}
      />
      {tab === 'curso' ? <PorCurso base={base} plans={plans} evidences={evidences} events={events} abrir={setAbierto} /> : <TodosLosPlanes base={base} plans={plans} abrir={setAbierto} />}
      {abierto ? <EditorPlan base={base} plan={abierto.plan} titular={abierto.titular} onClose={() => setAbierto(null)} /> : null}
    </Page>
  );
}

function PorCurso({ base, plans, evidences, events, abrir }: { base: Base; plans: Rec[]; evidences: Rec[]; events: Rec[]; abrir: (a: Abierto) => void }) {
  const { user, sync, run } = useApp();
  const [curso, setCurso] = useState('');
  const [pendientes, setPendientes] = useState(false);
  const [docs, setDocs] = useState<Rec | null>(null);
  const [nodo, imprimir] = useImprimir();
  const hoy = todayIso();
  const courseId = curso || base.courses[0]?.id || '';
  const course = base.courseById.get(courseId);
  const marca = can(user, 'libro.edit_fichas');
  const filas = filasPie(
    base.students.filter((s) => s.course_id === courseId),
    { plans, evidences, events },
    hoy,
    variablesDe(base.config).dias_aviso,
  );
  const lista = pendientes ? filas.filter((f) => f.falta.length || f.vence.length) : filas;
  const marcar = (s: Rec, k: 'pie' | 'riesgo_repitencia', v: boolean) => {
    const { id, rev, ...data } = s;
    void run(() => sync.mutate([{ table: 'students', op: 'upsert', id, expectedRev: rev, data: { ...data, flags: { ...obj(s.flags), [k]: v } } }]), 'Ficha actualizada.');
  };
  const nuevoTipo = tiposPosibles(user, 'student').length > 0;
  const corto = (p: Rec) => (p.restricted === true ? 'Reservado' : `${TIPO_PLAN[tipoPlan(p)].corto} (${ESTADOS_PLAN.find((e) => e.value === estadoPlan(p))?.label.toLowerCase()})`);
  const ultima = (f: FilaPie) => formatDate(f.atenciones.map((e) => str(e.date)).sort().at(-1));

  return (
    <section className="lib-card">
      <div className="lib-filtros">
        <SelectCurso courses={base.courses} value={courseId} todos="Elija un curso" onChange={setCurso} />
        <label className="lib-check">
          <input type="checkbox" checked={pendientes} onChange={(e) => setPendientes(e.target.checked)} /> Solo con pendientes
        </label>
        <span className="muted small">
          {filas.filter((f) => f.pie).length} con PIE · {filas.filter((f) => f.falta.length || f.vence.length).length} con pendientes
        </span>
        <button
          type="button"
          className="lib-btn"
          disabled={!lista.length}
          onClick={() =>
            imprimir([
              <article key="r" className="ca-doc">
                <Membrete titulo={`Apoyos y PIE · ${str(course?.name)}`} detalle={longDate(hoy)} />
                <table>
                  <thead>
                    <tr>
                      <th>Estudiante</th>
                      <th>PIE</th>
                      <th>Planes</th>
                      <th>Documentos</th>
                      <th>Atenciones</th>
                      <th>Falta</th>
                      <th>Vence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.map((f) => (
                      <tr key={f.student.id}>
                        <td>{nombreLista(f.student)}</td>
                        <td>{f.pie ? 'Sí' : ''}</td>
                        <td>{f.planes.map(corto).join(', ')}</td>
                        <td>{f.documentos.length || ''}</td>
                        <td>{f.atenciones.length || ''}</td>
                        <td>{f.falta.join('; ')}</td>
                        <td>{f.vence.map((v) => v.texto).join('; ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </article>,
            ])
          }
        >
          <Printer size={15} aria-hidden="true" /> Imprimir
        </button>
      </div>
      {lista.length ? (
        <table className="lib-t ca-pie-t ca-apilada">
          <thead>
            <tr>
              <th>Estudiante</th>
              <th>Planes</th>
              <th>Documentos</th>
              <th>Atenciones</th>
              <th>Qué falta</th>
              <th>Qué vence</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((f) => (
              <tr key={f.student.id}>
                <td className="nom">
                  <a href={`#/estudiantes/${encodeURIComponent(f.student.id)}`}>{nombreLista(f.student)}</a>
                  <div className="ca-chips">
                    {marca ? (
                      <>
                        <label className="lib-check">
                          <input type="checkbox" checked={f.pie} onChange={(e) => marcar(f.student, 'pie', e.target.checked)} /> PIE
                        </label>
                        <label className="lib-check">
                          <input type="checkbox" checked={obj(f.student.flags).riesgo_repitencia === true} onChange={(e) => marcar(f.student, 'riesgo_repitencia', e.target.checked)} /> Riesgo de repitencia
                        </label>
                      </>
                    ) : (
                      <>
                        {f.pie ? <Badge tone="info">PIE</Badge> : null}
                        {obj(f.student.flags).riesgo_repitencia === true ? <Badge tone="warn">Riesgo de repitencia</Badge> : null}
                      </>
                    )}
                  </div>
                </td>
                <td data-l="Planes">
                  <div className="ca-chips">
                    {f.planes.map((p) =>
                      p.restricted === true ? (
                        <span key={p.id} className="muted small">
                          Reservado
                        </span>
                      ) : (
                        <button key={p.id} type="button" className="ghost small" onClick={() => abrir({ plan: p, titular: titularDe(p) })}>
                          {corto(p)}
                        </button>
                      ),
                    )}
                    {nuevoTipo ? (
                      <button type="button" className="ghost small" aria-label={`Nuevo plan para ${nombreLista(f.student)}`} onClick={() => abrir({ plan: null, titular: { scope: 'student', id: f.student.id, courseId } })}>
                        + Nuevo
                      </button>
                    ) : null}
                  </div>
                </td>
                <td data-l="Documentos">
                  <button type="button" className="ghost small" aria-label={`Documentos PIE de ${nombreLista(f.student)}`} onClick={() => setDocs(f.student)}>
                    {f.documentos.length}
                  </button>
                </td>
                <td data-l="Atenciones">
                  {f.atenciones.length ? (
                    <>
                      {f.atenciones.length} <small className="muted">última {ultima(f)}</small>
                    </>
                  ) : (
                    '0'
                  )}
                </td>
                <td data-l="Qué falta">{f.falta.length ? <ul>{f.falta.map((x) => <li key={x}>{x}</li>)}</ul> : ''}</td>
                <td data-l="Qué vence">
                  <div className="ca-chips">
                    {f.vence.map((v, i) => (
                      <Badge key={i} tone={v.tono}>
                        {v.texto}
                      </Badge>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="lib-vacio">{pendientes ? 'Sin pendientes en este curso.' : 'Ningún estudiante del curso tiene marca PIE, planes ni atenciones PIE.'}</p>
      )}
      {filas.some((f) => f.reservados) ? <p className="muted small">Los registros reservados se cuentan, pero su contenido solo lo ve su equipo.</p> : null}
      {marca ? (
        <div style={{ marginTop: 14 }}>
          <strong className="small">Marcar como PIE a otro estudiante del curso</strong>
          <ElegirEstudiantes
            base={base}
            ids={[]}
            soloCurso={courseId}
            label="Estudiante que ingresa al PIE"
            onChange={([id]) => {
              const s = id ? base.studentById.get(id) : undefined;
              if (s && obj(s.flags).pie !== true) marcar(s, 'pie', true);
            }}
          />
        </div>
      ) : null}
      {nodo}
      {docs ? (
        <Modal title={`Documentos PIE · ${nombreLista(docs)}`} onClose={() => setDocs(null)} wide>
          <Documentos studentId={docs.id} courseId={str(docs.course_id)} evidences={evidences} soloArea="pie" />
        </Modal>
      ) : null}
    </section>
  );
}

function TodosLosPlanes({ base, plans, abrir }: { base: Base; plans: Rec[]; abrir: (a: Abierto) => void }) {
  const [curso, setCurso] = useState('');
  const [tipo, setTipo] = useState('');
  const [estado, setEstado] = useState('abiertos');
  const [q, setQ] = useState('');
  const [nodo, imprimir] = useImprimir();
  const hoy = todayIso();
  const dias = variablesDe(base.config).dias_aviso;
  const titular = (p: Rec) => (p.scope_type === 'course' ? str(base.courseById.get(str(p.scope_id))?.name) : `${nombreLista(base.studentById.get(titularDe(p).id)) || 'Estudiante'} · ${str(base.courseById.get(str(p.course_id))?.name)}`);
  const visibles = plans.filter((p) => p.restricted !== true);
  const reservados = plans.length - visibles.length;
  const lista = visibles
    .filter((p) => {
      const t = titularDe(p);
      const s = base.studentById.get(t.id);
      const e = estadoPlan(p);
      const d = leerPlan(p);
      return (
        (!curso || t.courseId === curso) &&
        (!tipo || tipoPlan(p) === tipo) &&
        (estado === 'todos' || (estado === 'abiertos' ? e !== 'cerrado' : estado === 'aprobar' ? e !== 'cerrado' && d.approval?.estado !== 'aprobado' : estado === 'vence' ? vencePlan(d, hoy, dias).length > 0 : estado === 'incompletos' ? faltaPlan(d).length > 0 : e === estado)) &&
        (!q.trim() || (t.scope === 'student' ? !!s && coincideEstudiante(s, q) : titular(p).toLowerCase().includes(q.trim().toLowerCase())))
      );
    })
    .sort((a, b) => titular(a).localeCompare(titular(b)));
  return (
    <section className="lib-card">
      <div className="lib-filtros">
        <div className="lib-buscar">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Nombre, RUN o curso" aria-label="Buscar plan" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <SelectCurso courses={base.courses} value={curso} onChange={setCurso} />
        <select aria-label="Tipo de plan" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="">Todos los tipos</option>
          {TIPOS_PLAN.map((t) => (
            <option key={t.id} value={t.id}>
              {t.corto}
            </option>
          ))}
        </select>
        <select aria-label="Estado del plan" value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="abiertos">Abiertos</option>
          <option value="aprobar">Por aprobar</option>
          <option value="vence">Vencidos o por vencer</option>
          <option value="incompletos">Incompletos</option>
          {ESTADOS_PLAN.map((e) => (
            <option key={e.value} value={e.value}>
              {e.label}
            </option>
          ))}
          <option value="todos">Todos</option>
        </select>
        <span className="muted small">
          {lista.length} {lista.length === 1 ? 'plan' : 'planes'}
        </span>
        <button
          type="button"
          className="lib-btn"
          disabled={!lista.length}
          onClick={() =>
            imprimir(
              lista.map((p) => {
                const q = datosTitular(base, titularDe(p));
                return <HojaPlan key={p.id} d={leerPlan(p)} titular={q.nombre} subtitulo={q.detalle} />;
              }),
            )
          }
        >
          <Printer size={15} aria-hidden="true" /> Imprimir estos planes
        </button>
      </div>
      <ul className="ca-lista">
        {lista.slice(0, 200).map((p) => (
          <FilaPlan key={p.id} plan={p} base={base} titular={titular(p)} onOpen={() => abrir({ plan: p, titular: titularDe(p) })} />
        ))}
      </ul>
      {lista.length === 0 ? <p className="lib-vacio">No hay planes con estos filtros.</p> : null}
      {reservados ? <p className="muted small">{reservados === 1 ? 'Hay 1 plan reservado' : `Hay ${reservados} planes reservados`} que no puede ver.</p> : null}
      {nodo}
    </section>
  );
}
