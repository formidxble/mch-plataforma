/**
 * Editor de un plan (docs/09): antecedentes, acciones, seguimiento y evaluación, firmas y familia. Quien no lo edita pero
 * tiene acciones a su cargo o integra el equipo actualiza solo lo suyo. El servidor vuelve a imponer cada regla.
 */
import { BadgeCheck, Plus, Printer, Sparkles, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { anonymize, studentNameParts } from '../../../../lib/anonymize';
import { formatDate, todayIso } from '../../../../lib/dates';
import { areaLabel } from '../../../../lib/eventForm';
import { notaTxt, situacionDe } from '../../../../lib/libroCartas';
import { contextoNormativo, variablesDe } from '../../../../lib/libroConfig';
import { firmantesDe, FUNCIONES_FIRMA } from '../../../../lib/libroFirmantes';
import {
  accionVencida,
  antecedentes,
  areaPlan,
  ESCALA,
  ESTADOS_ACCION,
  ESTADOS_PLAN,
  faltaPlan,
  leerPlan,
  leerPropuesta,
  logro,
  NIVELES_LOGRO,
  opParticipante,
  opPlan,
  participaEnPlan,
  planDeAula,
  planSensible,
  planNuevo,
  promptEvaluacion,
  promptPropuesta,
  puedeAprobar,
  puedeEditarPlan,
  TIPO_PLAN,
  tiposPosibles,
  type Accion,
  type Antecedente,
  type EstadoAccion,
  type EstadoPlan,
  type PlanDatos,
  type TipoPlanId,
} from '../../../../lib/libroPlanes';
import { nombreLista } from '../../../../lib/libroRegistro';
import { newId, type Rec } from '../../../../lib/sync';
import { personName, str, useApp, useTables } from '../../../../ui/context';
import { Badge, Check, Modal, Select, TextArea, TextInput } from '../../../../ui/kit';
import { Pestanas, useImprimir, type Base } from '../cartas/comun';
import { HojaPlan } from './HojaPlan';

export interface TitularPlan {
  scope: 'student' | 'course';
  id: string;
  courseId: string;
}

export function datosTitular(base: Base, t: TitularPlan): { nombre: string; detalle: string } {
  const curso = str(base.courseById.get(t.courseId)?.name);
  if (t.scope === 'course') return { nombre: curso, detalle: '' };
  const s = base.studentById.get(t.id);
  return { nombre: nombreLista(s), detalle: [curso, s?.rut ? `RUN ${str(s.rut)}` : ''].filter(Boolean).join(' · ') };
}

/** Rellena los nombres conocidos de las líneas de firma. */
function firmasIniciales(base: Base, t: TitularPlan, d: PlanDatos): PlanDatos {
  const s = t.scope === 'student' ? base.studentById.get(t.id) : undefined;
  const contacto = s?.contacto && typeof s.contacto === 'object' ? (s.contacto as { titular?: { nombre?: unknown } }) : {};
  const nombre = (cargo: string) => {
    if (/apoderado/i.test(cargo)) return str(contacto.titular?.nombre);
    if (/^estudiante/i.test(cargo)) return nombreLista(s);
    if (/jefe$/i.test(cargo)) return personName(base.users.get(str(base.courseById.get(t.courseId)?.profesor_jefe_id)));
    const f = FUNCIONES_FIRMA.find((x) => x.cargo === cargo || (x.id === 'convivencia' && /convivencia/i.test(cargo)));
    return f ? (firmantesDe(base.config, t.courseId, f.id)[0]?.nombre ?? '') : '';
  };
  return { ...d, signatures: d.signatures.map((f) => ({ ...f, nombre: nombre(f.cargo) })) };
}

type Seccion = 'plan' | 'acciones' | 'seguimiento' | 'firmas';

export function EditorPlan({ base, plan, titular, onClose }: { base: Base; plan: Rec | null; titular: TitularPlan; onClose: () => void }) {
  const { user, sync, run, call } = useApp();
  const hoy = todayIso();
  const tipos = tiposPosibles(user, titular.scope);
  const inicial = tipos.find((t) => t.id === (user.role === 'pie' ? 'pai' : 'apoyo')) ?? tipos[0];
  const nuevo = (type: TipoPlanId) => firmasIniciales(base, titular, planNuevo(type, areaPlan(user, type), hoy));
  const [d, setD] = useState<PlanDatos>(() => (plan ? leerPlan(plan) : nuevo(inicial?.id ?? 'apoyo')));
  const [tocado, setTocado] = useState(false);
  const [sec, setSec] = useState<Seccion>('plan');
  const [busy, setBusy] = useState(false);
  const [notaApr, setNotaApr] = useState('');
  const [nodo, imprimir] = useImprimir();
  const edita = plan ? puedeEditarPlan(user, plan) : true;
  const participa = !!plan && !edita && participaEnPlan(user, plan);
  const conDatos = d.type === 'dec67' && titular.scope === 'student' && edita;
  const libro = useTables(['grades', 'attendance'], { enabled: conDatos });
  const t = TIPO_PLAN[d.type];
  const quien = datosTitular(base, titular);
  const set = (patch: Partial<PlanDatos>) => (setTocado(true), setD((v) => ({ ...v, ...patch })));
  const item = <K extends 'actions' | 'seguimiento' | 'signatures' | 'asignaturas' | 'evaluation'>(k: K, i: number, patch: Partial<PlanDatos[K][number]>) => set({ [k]: d[k].map((x, j) => (j === i ? { ...x, ...patch } : x)) } as Partial<PlanDatos>);
  const quitar = (k: 'actions' | 'seguimiento' | 'signatures' | 'asignaturas' | 'evaluation' | 'strategies', i: number) => set({ [k]: (d[k] as unknown[]).filter((_, j) => j !== i) } as Partial<PlanDatos>);
  const persona = (id: string) => personName(base.users.get(id));
  const cerrar = () => (!tocado || window.confirm('Hay cambios sin guardar. ¿Cerrar de todos modos?')) && onClose();

  const guardar = async () => {
    setBusy(true);
    const op = participa ? opParticipante(plan!, d, user.id) : opPlan(plan, d, { scope: titular.scope, id: titular.id, courseId: titular.courseId }, plan?.id ?? newId('pln_'));
    const ok = await run(() => sync.mutate([op]), 'Plan guardado.');
    setBusy(false);
    if (ok) onClose();
  };
  const eliminar = async () => {
    if (!plan || !window.confirm('¿Eliminar este plan? Para dejarlo en el historial, ciérrelo en vez de eliminarlo.')) return;
    if (await run(() => sync.mutate([{ table: 'plans', op: 'delete', id: plan.id, expectedRev: plan.rev }]), 'Plan eliminado.')) onClose();
  };
  const ia = async (prompt: string): Promise<string> => {
    setBusy(true);
    const nombres = [...studentNameParts([...base.studentById.values()]), ...[...base.users.values()].map((u) => ({ value: personName(u), tag: '[PERSONA]' }))];
    const res = await run(() => call<{ text: string }>('API_LIBRO', 'ai.complete', { prompt: anonymize(prompt, nombres), anonymized: true, purpose: 'plan_apoyo' }));
    setBusy(false);
    return res?.text ?? '';
  };
  const proponer = async () => {
    const texto = await ia(promptPropuesta(d, contextoNormativo(base.config)));
    if (!texto) return;
    const p = leerPropuesta(texto);
    const vacia = !p.objective && !p.strategies.length && !p.actions.length;
    set(
      vacia
        ? { strategies: [...d.strategies, texto.trim()] }
        : { objective: d.objective.trim() || p.objective, strategies: [...d.strategies, ...p.strategies], actions: [...d.actions, ...p.actions.map((a): Accion => ({ ...a, responsable_id: '', responsable: '', plazo: '', estado: 'pendiente', bitacora: [] }))] },
    );
  };
  const traerSituacion = () => {
    const v = variablesDe(base.config);
    const x = situacionDe(titular.id, { grades: libro.data.grades ?? [], attendance: libro.data.attendance ?? [], variables: v, fecha: hoy });
    const ya = new Set(d.asignaturas.map((a) => a.nombre));
    const resumen = [
      x.academico.promedio !== null ? `Promedio general: ${notaTxt(x.academico.promedio)}` : '',
      x.asistencia.porcentaje !== null ? `Asistencia estimada: ${notaTxt(x.asistencia.porcentaje)} %` : '',
      ...x.motivos,
    ].filter(Boolean);
    set({
      asignaturas: [...d.asignaturas, ...x.academico.riesgo.filter((a) => !ya.has(a.nombre)).map((a) => ({ nombre: a.nombre, nota: notaTxt(a.nota) }))],
      details: { ...d.details, situacion: d.details.situacion?.trim() || resumen.join('\n') },
    });
  };
  const aprobar = (estado: 'aprobado' | 'observado') => (set({ approval: { estado, nombre: persona(user.id), fecha: hoy, nota: notaApr.trim(), by: user.id }, ...(estado === 'aprobado' && d.status === 'borrador' ? { status: 'vigente' as EstadoPlan } : {}) }), setNotaApr(''));

  const previos = plan ? antecedentes(plan) : [];
  const falta = faltaPlan(d);
  const pct = logro(d.evaluation);
  const staff = (extra: { id: string; nombre: string }) => [...(extra.nombre && !extra.id ? [{ value: '_', label: extra.nombre }] : []), ...base.staff.map((u) => ({ value: u.id, label: personName(u) }))];
  /** Bloque editable solo para quien edita el plan completo. */
  const Bloque = (hijos: ReactNode) => (
    <fieldset className="ca-lleno" disabled={!edita}>
      {hijos}
    </fieldset>
  );
  const mia = (a: Accion) => edita || a.responsable_id === user.id;

  return (
    <Modal title={plan ? t.label : 'Nuevo plan'} onClose={cerrar} wide>
      <div className="ca-amplio">
        <p className="ca-barra">
          <strong>{quien.nombre}</strong>
          <span className="muted small">{quien.detalle}</span>
          <Badge tone={d.status === 'vigente' ? 'ok' : 'neutral'}>{ESTADOS_PLAN.find((e) => e.value === d.status)?.label}</Badge>
          {d.approval ? <Badge tone={d.approval.estado === 'aprobado' ? 'ok' : 'warn'}>{d.approval.estado === 'aprobado' ? 'Aprobado' : 'Con observaciones'}</Badge> : null}
          <span className="muted small">{areaLabel(d.area)}</span>
        </p>
        {falta.length ? <p className="ca-aviso">Falta: {falta.join(', ').toLowerCase()}.</p> : null}
        {participa ? <p className="muted small">Puede actualizar el avance de sus acciones y su valoración en la evaluación.</p> : null}
        <Pestanas
          label="Secciones del plan"
          value={sec}
          onChange={(v) => setSec(v as Seccion)}
          tabs={[
            { id: 'plan', label: 'Plan' },
            { id: 'acciones', label: `Acciones (${d.actions.length})` },
            { id: 'seguimiento', label: 'Seguimiento y evaluación' },
            { id: 'firmas', label: 'Firmas y familia' },
          ]}
        />

        {sec === 'plan'
          ? Bloque(
              <>
                <div className="ca-form">
                  <Select
                    label="Tipo de plan"
                    value={d.type}
                    onChange={(v) => {
                      const base2 = nuevo(v as TipoPlanId);
                      if (!plan && !tocado) setD(base2);
                      else set({ type: base2.type, area: base2.area, confidentiality: planSensible(base2.area) && d.confidentiality === 'normal' ? 'area' : d.confidentiality, signatures: d.signatures.some((f) => f.fecha) ? d.signatures : base2.signatures, evaluation: d.evaluation.some((c) => Object.keys(c.valores).length) ? d.evaluation : base2.evaluation });
                    }}
                    options={(tipos.some((x) => x.id === d.type) ? tipos : [t, ...tipos]).map((x) => ({ value: x.id, label: x.label }))}
                  />
                  <Select label="Estado" value={d.status} onChange={(v) => set({ status: v as EstadoPlan })} options={ESTADOS_PLAN} />
                  <TextInput label="Desde" type="date" value={d.desde} onChange={(desde) => set({ desde })} />
                  <TextInput label="Hasta" type="date" value={d.hasta} onChange={(hasta) => set({ hasta })} />
                  <Select label="Responsable del plan" value={d.responsible_id} placeholder="Sin asignar" onChange={(responsible_id) => set({ responsible_id })} options={staff({ id: d.responsible_id, nombre: '' })} />
                  <TextArea label="Objetivo" rows={3} value={d.objective} onChange={(objective) => set({ objective })} />
                  {t.campos.map((c) => (
                    <TextArea key={c.key} label={c.label} rows={3} value={d.details[c.key] ?? ''} onChange={(v) => set({ details: { ...d.details, [c.key]: v } })} />
                  ))}
                </div>
                {conDatos ? (
                  <button type="button" className="ghost small" disabled={libro.loading} onClick={traerSituacion}>
                    Traer notas y asistencia del estudiante
                  </button>
                ) : null}
                {t.asignaturas ? (
                  <>
                    <h3 className="lib-h2">Por asignatura</h3>
                    {d.asignaturas.length ? (
                      <table className="ca-tabla-form ca-apilada">
                        <thead>
                          <tr>
                            <th>Asignatura</th>
                            {t.asignaturas.map((c) => (
                              <th key={c.key}>{c.label}</th>
                            ))}
                            <th aria-label="Quitar" />
                          </tr>
                        </thead>
                        <tbody>
                          {d.asignaturas.map((a, i) => (
                            <tr key={i}>
                              <td data-l="Asignatura">
                                <input aria-label={`Asignatura ${i + 1}`} value={a.nombre ?? ''} onChange={(e) => item('asignaturas', i, { nombre: e.target.value })} />
                              </td>
                              {t.asignaturas!.map((c) => (
                                <td key={c.key} data-l={c.label}>
                                  {c.key === 'nota' ? (
                                    <input aria-label={`${c.label} ${i + 1}`} value={a[c.key] ?? ''} onChange={(e) => item('asignaturas', i, { [c.key]: e.target.value })} />
                                  ) : (
                                    <textarea aria-label={`${c.label} ${i + 1}`} value={a[c.key] ?? ''} onChange={(e) => item('asignaturas', i, { [c.key]: e.target.value })} />
                                  )}
                                </td>
                              ))}
                              <td>
                                <Quitar label={`Quitar asignatura ${i + 1}`} onClick={() => quitar('asignaturas', i)} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    <Agregar label="Agregar asignatura" onClick={() => set({ asignaturas: [...d.asignaturas, { nombre: '' }] })} />
                  </>
                ) : null}
                <h3 className="lib-h2">Estrategias</h3>
                {d.strategies.map((x, i) => (
                  <div key={i} className="ca-fila">
                    <textarea aria-label={`Estrategia ${i + 1}`} rows={2} value={x} onChange={(e) => set({ strategies: d.strategies.map((y, j) => (j === i ? e.target.value : y)) })} />
                    <Quitar label={`Quitar estrategia ${i + 1}`} onClick={() => quitar('strategies', i)} />
                  </div>
                ))}
                <div className="ca-barra">
                  <Agregar label="Agregar estrategia" onClick={() => set({ strategies: [...d.strategies, ''] })} />
                  {edita ? (
                    <button type="button" className="ghost small" disabled={busy} onClick={() => void proponer()}>
                      <Sparkles size={14} aria-hidden="true" /> {busy ? 'Un momento…' : 'Proponer con IA'}
                    </button>
                  ) : null}
                </div>
                {edita ? <p className="muted small">La IA recibe el texto sin nombres, RUN ni contactos. Revise y corrija la propuesta antes de guardar.</p> : null}
                {previos.length ? (
                  <details>
                    <summary>Antecedentes de la plataforma anterior ({previos.length})</summary>
                    <Antecedentes list={previos} />
                  </details>
                ) : null}
                <h3 className="lib-h2">Quién lo ve</h3>
                <Select
                  label="Acceso"
                  value={d.confidentiality}
                  onChange={(v) => set({ confidentiality: v as PlanDatos['confidentiality'] })}
                  options={[
                    ...(planSensible(d.area) ? [] : [{ value: 'normal', label: 'Quienes atienden al curso' }]),
                    { value: 'area', label: planDeAula(d.type) ? `Quienes atienden al curso lo leen; lo edita ${areaLabel(d.area)}` : `Solo ${areaLabel(d.area)}, el equipo del plan y protocolos` },
                    { value: 'restricted', label: 'Reservado: autor, equipo del plan y protocolos' },
                  ]}
                />
                <strong className="small">Equipo del plan</strong>
                <p className="muted small">Ve el plan aunque sea reservado y valora su evaluación. Los responsables de acciones también.</p>
                <Personas base={base} ids={d.participantes} onChange={(participantes) => set({ participantes })} />
              </>,
            )
          : null}

        {sec === 'acciones' ? (
          <>
            {d.actions.map((a, i) => (
              <section key={i} className={`ca-item ${accionVencida(a, hoy) ? 'vencida' : ''}`} aria-label={`Acción ${i + 1}`}>
                <header>
                  <strong>
                    Acción {i + 1} {accionVencida(a, hoy) ? <Badge tone="danger">Fuera de plazo</Badge> : null}
                  </strong>
                  {edita ? <Quitar label={`Quitar acción ${i + 1}`} onClick={() => quitar('actions', i)} /> : null}
                </header>
                {Bloque(
                  <div className="ca-form">
                    <TextArea label="Qué se hará" rows={2} value={a.texto} onChange={(texto) => item('actions', i, { texto })} />
                    <TextInput label="Indicador de logro" value={a.indicador} onChange={(indicador) => item('actions', i, { indicador })} />
                    <Select label="Responsable" value={a.responsable_id || (a.responsable ? '_' : '')} placeholder="Sin asignar" onChange={(v) => v !== '_' && item('actions', i, { responsable_id: v, responsable: persona(v) })} options={staff({ id: a.responsable_id, nombre: a.responsable })} />
                    <TextInput label="Plazo" type="date" value={a.plazo} onChange={(plazo) => item('actions', i, { plazo })} />
                  </div>,
                )}
                <fieldset className="ca-lleno" disabled={!mia(a)}>
                  <Select label="Estado de la acción" value={a.estado} onChange={(v) => item('actions', i, { estado: v as EstadoAccion })} options={ESTADOS_ACCION} />
                  {a.bitacora.map((b, j) => (
                    <p key={j} className="small">
                      <span className="muted">{formatDate(b.fecha)}</span> {b.texto}
                    </p>
                  ))}
                  {mia(a) ? <NuevaNota onAdd={(texto) => item('actions', i, { bitacora: [...a.bitacora, { fecha: hoy, texto }] })} /> : null}
                </fieldset>
              </section>
            ))}
            {d.actions.length === 0 ? <p className="lib-vacio">Sin acciones.</p> : null}
            {edita ? <Agregar label="Agregar acción" onClick={() => set({ actions: [...d.actions, { texto: '', indicador: '', responsable_id: '', responsable: '', plazo: '', estado: 'pendiente', bitacora: [] }] })} /> : null}
          </>
        ) : null}

        {sec === 'seguimiento' ? (
          <>
            {Bloque(
              <>
                <h3 className="lib-h2">Seguimiento por asignatura</h3>
                {d.seguimiento.map((x, i) => (
                  <div key={i} className="ca-item">
                    <div className="ca-form">
                      <TextInput label="Asignatura" value={x.asignatura} onChange={(asignatura) => item('seguimiento', i, { asignatura })} />
                      <TextInput label="Fecha" type="date" value={x.fecha} onChange={(fecha) => item('seguimiento', i, { fecha })} />
                      <Select label="Avance" value={x.nivel} placeholder="Sin indicar" onChange={(nivel) => item('seguimiento', i, { nivel })} options={NIVELES_LOGRO} />
                      <TextInput label="Observación" value={x.observacion} onChange={(observacion) => item('seguimiento', i, { observacion })} />
                    </div>
                    <div>
                      <Quitar label={`Quitar seguimiento ${i + 1}`} onClick={() => quitar('seguimiento', i)} />
                    </div>
                  </div>
                ))}
                <Agregar label="Agregar seguimiento" onClick={() => set({ seguimiento: [...d.seguimiento, { fecha: hoy, asignatura: '', nivel: '', observacion: '' }] })} />
              </>,
            )}
            <h3 className="lib-h2">Evaluación del equipo{pct !== null ? ` · logro ${pct} %` : ''}</h3>
            <p className="muted small">Cada integrante valora de 1 (nada) a 5 (totalmente). El resultado es el promedio de todos.</p>
            {d.evaluation.map((c, i) => (
              <div key={i} className="ca-item">
                {edita ? (
                  <div className="ca-fila">
                    <input aria-label={`Criterio ${i + 1}`} value={c.criterio} onChange={(e) => item('evaluation', i, { criterio: e.target.value })} />
                    <Quitar label={`Quitar criterio ${i + 1}`} onClick={() => quitar('evaluation', i)} />
                  </div>
                ) : (
                  <strong className="small">{c.criterio}</strong>
                )}
                <fieldset className="ca-lleno ca-escala" disabled={!edita && !participa}>
                  <legend className="small muted">Mi valoración{Object.keys(c.valores).length ? ` (${Object.keys(c.valores).length} en total)` : ''}</legend>
                  {ESCALA.map((e) => (
                    <label key={e.value}>
                      <input type="radio" name={`cri-${i}`} checked={c.valores[user.id] === e.value} onChange={() => item('evaluation', i, { valores: { ...c.valores, [user.id]: e.value } })} /> {e.value} {e.label}
                    </label>
                  ))}
                </fieldset>
              </div>
            ))}
            {edita ? <Agregar label="Agregar criterio" onClick={() => set({ evaluation: [...d.evaluation, { criterio: '', valores: {} }] })} /> : null}
            {Bloque(<TextArea label="Evaluación final" rows={5} value={d.evaluacion_final} onChange={(evaluacion_final) => set({ evaluacion_final })} />)}
            {edita ? (
              <button type="button" className="ghost small" disabled={busy} onClick={() => void ia(promptEvaluacion(d)).then((x) => x && set({ evaluacion_final: x.trim() }))}>
                <Sparkles size={14} aria-hidden="true" /> {busy ? 'Un momento…' : 'Redactar con IA'}
              </button>
            ) : null}
          </>
        ) : null}

        {sec === 'firmas' ? (
          <>
            {Bloque(
              <>
                <h3 className="lib-h2">Socialización con la familia</h3>
                <TextInput label="Fecha en que se socializó" type="date" value={d.socializado_el} onChange={(socializado_el) => set({ socializado_el })} />
                <h3 className="lib-h2">Firmas</h3>
                {d.signatures.map((f, i) => (
                  <div key={i} className="ca-item">
                    <div className="ca-form">
                      <TextInput label="Cargo" value={f.cargo} onChange={(cargo) => item('signatures', i, { cargo })} />
                      <TextInput label="Nombre" value={f.nombre} onChange={(nombre) => item('signatures', i, { nombre })} />
                    </div>
                    <div className="ca-barra">
                      <Check label={f.fecha ? `Firmado en papel el ${formatDate(f.fecha)}` : 'Firmado en papel'} checked={!!f.fecha} onChange={(v) => item('signatures', i, { fecha: v ? hoy : '' })} disabled={!edita} />
                      <Quitar label={`Quitar firma ${i + 1}`} onClick={() => quitar('signatures', i)} />
                    </div>
                  </div>
                ))}
                <Agregar label="Agregar firma" onClick={() => set({ signatures: [...d.signatures, { cargo: '', nombre: '', fecha: '' }] })} />
              </>,
            )}
            <h3 className="lib-h2">Aprobación</h3>
            {d.approval ? (
              <p>
                {d.approval.estado === 'aprobado' ? 'Aprobado' : 'Con observaciones'} por {d.approval.nombre || persona(d.approval.by)} el {formatDate(d.approval.fecha)}
                {d.approval.nota ? `: ${d.approval.nota}` : '.'}
              </p>
            ) : (
              <p className="muted">Pendiente. La da UTP o administración (en un plan reservado, primero súmelos al equipo); si después otra persona cambia el contenido, vuelve a quedar pendiente.</p>
            )}
            {puedeAprobar(user) ? (
              <>
                <TextInput label="Nota (opcional)" value={notaApr} onChange={setNotaApr} />
                <div className="ca-barra">
                  <button type="button" className="lib-btn" onClick={() => aprobar('aprobado')}>
                    <BadgeCheck size={16} aria-hidden="true" /> Aprobar
                  </button>
                  <button type="button" className="lib-btn" onClick={() => aprobar('observado')}>
                    Devolver con observaciones
                  </button>
                </div>
              </>
            ) : null}
          </>
        ) : null}

        <div className="ca-barra fin">
          {plan && edita ? (
            <button type="button" className="ghost danger" style={{ marginRight: 'auto' }} disabled={busy} onClick={() => void eliminar()}>
              Eliminar
            </button>
          ) : null}
          <button type="button" className="ghost" onClick={() => imprimir([<HojaPlan key="p" d={d} titular={quien.nombre} subtitulo={quien.detalle} />])}>
            <Printer size={15} aria-hidden="true" /> Imprimir
          </button>
          <button type="button" className="ghost" onClick={cerrar}>
            {edita || participa ? 'Cancelar' : 'Cerrar'}
          </button>
          {edita || participa ? (
            <button type="button" disabled={busy || !tocado || (!plan && !d.objective.trim())} onClick={() => void guardar()}>
              Guardar plan
            </button>
          ) : null}
        </div>
        {nodo}
      </div>
    </Modal>
  );
}

function Antecedentes({ list }: { list: Antecedente[] }) {
  return (
    <div className="ca-texto small">
      {list.map((a) => (
        <section key={a.titulo}>
          <strong>{a.titulo}</strong>
          {a.lineas.map((x, i) => (
            <p key={i}>{x}</p>
          ))}
        </section>
      ))}
    </div>
  );
}

function Agregar({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="ghost small" onClick={onClick}>
      <Plus size={14} aria-hidden="true" /> {label}
    </button>
  );
}

function Quitar({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="icon" aria-label={label} onClick={onClick}>
      <Trash2 size={15} aria-hidden="true" />
    </button>
  );
}

function NuevaNota({ onAdd }: { onAdd: (t: string) => void }) {
  const [v, setV] = useState('');
  return (
    <div className="ca-fila">
      <input aria-label="Avance de la acción" placeholder="Qué se avanzó" value={v} onChange={(e) => setV(e.target.value)} />
      <button type="button" className="ghost small" disabled={!v.trim()} onClick={() => (onAdd(v.trim()), setV(''))}>
        Anotar avance
      </button>
    </div>
  );
}

function Personas({ base, ids, onChange }: { base: Base; ids: string[]; onChange: (ids: string[]) => void }) {
  return (
    <div className="ca-chips">
      {ids.map((id) => (
        <span key={id} className="reg-chip">
          {personName(base.users.get(id)) || 'Funcionario'}
          <button type="button" aria-label={`Quitar a ${personName(base.users.get(id))}`} onClick={() => onChange(ids.filter((x) => x !== id))}>
            ×
          </button>
        </span>
      ))}
      <select aria-label="Agregar al equipo" value="" onChange={(e) => e.target.value && onChange([...ids, e.target.value])}>
        <option value="">Agregar persona…</option>
        {base.staff
          .filter((u) => !ids.includes(u.id))
          .map((u) => (
            <option key={u.id} value={u.id}>
              {personName(u)}
            </option>
          ))}
      </select>
    </div>
  );
}
