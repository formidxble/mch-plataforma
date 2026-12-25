/** Riesgos de un curso: riesgos académicos y de convivencia con su evidencia, y medidas que quedan como acuerdos. */
import { ListChecks, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { AMBITO, contextoNivel, fichaRiesgos, leerRiesgos, NIVEL, nivelGeneral, nivelMayor, opsGuardarRiesgos, pedidoRiesgos, riesgosDe, riesgosPorDatos, type Ambito, type Borrador, type Nivel, type Riesgo } from '../../../../lib/libroRiesgos';
import { fechaCorta } from '../../../../lib/libroRegistro';
import { asignables, dataDe } from '../../../../lib/libroTraspaso';
import { can } from '../../../../lib/nav';
import { newId, type Rec } from '../../../../lib/sync';
import { byId, personName, str, useApp } from '../../../../ui/context';
import { Badge, Modal } from '../../ui';
import { useGuardar, useIa, type Detalle, type Fichas } from '../traspaso/datos';
import { Panel } from '../traspaso/Panel';
import '../traspaso/traspaso.css';

interface Edicion {
  academico: Riesgo[];
  convivencia: Riesgo[];
  resumen: string;
  nivel: Nivel | '';
  ia: boolean;
}
const NIVELES = (Object.keys(NIVEL) as Nivel[]).map((v) => ({ value: v, label: NIVEL[v].label }));
const ESTADO_ACUERDO: Record<string, string> = { pendiente: 'Pendiente', cumplido: 'Cumplido', anulado: 'Anulado' };

export function RiesgosCurso({ t, det, course, students, filas }: { t: Fichas; det: Detalle; course: Rec; students: Rec[]; filas: ReadonlyMap<string, Rec> }) {
  const { user } = useApp();
  const { guardar, por } = useGuardar();
  const ia = useIa();
  const ficha = fichaRiesgos(t.year);
  const [e, setE] = useState<Edicion | null>(null);
  const [propuesta, setPropuesta] = useState<{ ia: boolean; resumen: string; academico: Borrador[]; convivencia: Borrador[] } | null>(null);
  const [ocupado, setOcupado] = useState('');
  const acuerdos = useMemo(() => byId(det.agreements), [det.agreements]);
  const datos = useMemo(() => det.datos(course.id, students, t.hoy), [det, course.id, students, t.hoy]);
  const puede = !t.cerrado && can(user, 'libro.course_events') && (user.role === 'admin' || user.courses.includes('*') || user.courses.includes(course.id));
  const sin = filas.get('sintesis');
  const actual: Edicion = { academico: riesgosDe(filas.get('academico')), convivencia: riesgosDe(filas.get('convivencia')), resumen: str(sin?.texto), nivel: (str(dataDe(sin).nivel_general) as Nivel) || '', ia: false };
  const x = e ?? actual;
  const general = e ? e.nivel || nivelMayor([...e.academico, ...e.convivencia]) : nivelGeneral(filas);
  const revisado = dataDe(sin).revisado as { fecha?: string; por?: string } | undefined;
  const gente = asignables(t.users, course.id);
  const vacio = !x.academico.length && !x.convivencia.length && !x.resumen;
  const set = (c: Partial<Edicion>) => setE({ ...x, ...c });
  const cambia = (k: Ambito, id: string, c: Partial<Riesgo>) => set({ [k]: x[k].map((r) => (r.id === id ? { ...r, ...c } : r)) });
  const nuevo = (b?: Borrador): Riesgo => ({ texto: '', nivel: 'medio', evidencia: '', seguimiento: '', responsable: '', ia: false, medidas: [], ...b, id: newId('r') });

  const proponerIa = async () => {
    setOcupado('ia');
    const text = await ia(pedidoRiesgos(course, datos), 'riesgos_curso');
    setOcupado('');
    if (text) setPropuesta({ ia: true, ...leerRiesgos(text) });
  };
  const guarda = async () => {
    setOcupado('guardar');
    const limpio = (l: Riesgo[]) => l.filter((r) => r.texto.trim());
    const ops = opsGuardarRiesgos(ficha, course, filas, { ...x, academico: limpio(x.academico), convivencia: limpio(x.convivencia) }, acuerdos, { hoy: t.hoy, por, userId: user.id, now: Date.now(), nombre: t.nombre }, newId);
    const ok = await guardar(ops, 'Riesgos guardados y revisados.');
    setOcupado('');
    if (ok) setE(null);
  };

  return (
    <>
      <div className="lib-card tra-cab">
        <div>
          <span className="tra-etq">
            Nivel general: {general ? <Badge tone={NIVEL[general].tone}>{NIVEL[general].label}</Badge> : <Badge>Sin definir</Badge>}
            {e ? <Badge tone="warn">Sin guardar</Badge> : null}
          </span>
          <p className="muted small">{revisado?.fecha ? `Revisado por ${str(revisado.por)} el ${fechaCorta(revisado.fecha)}` : 'Todavía no se revisa.'}</p>
          <p className="muted small">{contextoNivel(course)}</p>
        </div>
        {puede ? (
          <div className="tra-acts">
            {e ? (
              <>
                <button className="ghost" onClick={() => setE(null)}>Descartar</button>
                <button className="lib-primary" disabled={ocupado !== ''} onClick={() => void guarda()}>Guardar y marcar como revisado</button>
              </>
            ) : (
              <button className="lib-btn" onClick={() => setE(actual)}>{vacio ? 'Escribir riesgos' : 'Editar'}</button>
            )}
            <button className="lib-btn" onClick={() => setPropuesta({ ia: false, resumen: '', ...riesgosPorDatos(datos) })}>
              <ListChecks size={15} aria-hidden="true" /> Proponer con los datos
            </button>
            <button className="lib-btn" disabled={ocupado !== ''} onClick={() => void proponerIa()}>
              <Sparkles size={15} aria-hidden="true" /> {ocupado === 'ia' ? 'Analizando…' : 'Proponer con IA'}
            </button>
          </div>
        ) : null}
      </div>
      <details className="lib-card tra-sec">
        <summary>Datos del curso</summary>
        <div className="tra-panel"><Panel clave="notas" d={datos} nombre={() => 'Estudiante'} /></div>
        <div className="tra-panel"><Panel clave="asistencia" d={datos} nombre={() => 'Estudiante'} /></div>
        <div className="tra-panel"><Panel clave="disciplina" d={datos} nombre={() => 'Estudiante'} /></div>
        <div className="tra-panel"><Panel clave="convivencia" d={datos} nombre={() => 'Estudiante'} /></div>
      </details>
      <section className="lib-card tra-sec">
        <h3>Síntesis</h3>
        {e ? (
          <div className="tra-editor">
            <textarea aria-label="Síntesis de los riesgos" rows={4} maxLength={6000} value={x.resumen} onChange={(ev) => set({ resumen: ev.target.value })} />
            <label className="field">
              <span>Nivel general del curso</span>
              <select value={x.nivel} onChange={(ev) => set({ nivel: ev.target.value as Nivel | '' })}>
                <option value="">Según el riesgo más alto</option>
                {NIVELES.map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}
              </select>
            </label>
          </div>
        ) : x.resumen ? <p className="tra-texto">{x.resumen}</p> : <p className="muted">Sin síntesis.</p>}
      </section>
      {(Object.keys(AMBITO) as Ambito[]).map((k) => (
        <section key={k} className="lib-card tra-sec" aria-label={`Riesgos: ${AMBITO[k]}`}>
          <h3>{k === 'academico' ? 'Riesgos académicos' : 'Riesgos de convivencia'}</h3>
          {x[k].length === 0 ? <p className="muted">Sin riesgos registrados.</p> : null}
          {x[k].map((r) => (e ? <Editar key={r.id} r={r} gente={gente} acuerdos={acuerdos} onChange={(c) => cambia(k, r.id, c)} onQuitar={() => set({ [k]: x[k].filter((y) => y.id !== r.id) })} /> : <Leer key={r.id} r={r} acuerdos={acuerdos} nombre={t.nombre} />))}
          {e ? <p><button className="lib-btn sm" onClick={() => set({ [k]: [...x[k], nuevo()] })}><Plus size={14} aria-hidden="true" /> Agregar riesgo</button></p> : null}
        </section>
      ))}
      {propuesta ? (
        <Elegir
          p={propuesta}
          onClose={() => setPropuesta(null)}
          onUsar={(a, c) => {
            set({ academico: [...x.academico, ...a.map(nuevo)], convivencia: [...x.convivencia, ...c.map(nuevo)], resumen: x.resumen || propuesta.resumen, ia: x.ia || propuesta.ia });
            setPropuesta(null);
          }}
        />
      ) : null}
    </>
  );
}

export function Leer({ r, acuerdos, nombre }: { r: Riesgo; acuerdos: Map<string, Rec>; nombre: (id: string) => string }) {
  return (
    <div className="rie-item">
      <h4>{r.texto} <Badge tone={NIVEL[r.nivel].tone}>{NIVEL[r.nivel].label}</Badge></h4>
      {r.evidencia ? <p><strong>Evidencia:</strong> {r.evidencia}</p> : null}
      {r.medidas.length ? (
        <ul className="rie-medidas">
          {r.medidas.map((m) => (
            <li key={m.id}>
              {m.texto}
              <span className="muted small">
                {m.responsable_id ? ` · ${nombre(m.responsable_id)}` : ''}{m.plazo ? ` · ${fechaCorta(m.plazo)}` : ''}{m.agreement_id ? ` · Acuerdo: ${(ESTADO_ACUERDO[str(acuerdos.get(m.agreement_id)?.status)] ?? 'registrado').toLowerCase()}` : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {r.seguimiento || r.responsable ? <p className="muted small">{[r.seguimiento && `Seguimiento: ${r.seguimiento}`, r.responsable && `Responsable: ${r.responsable}`].filter(Boolean).join(' · ')}</p> : null}
    </div>
  );
}

function Editar({ r, gente, acuerdos, onChange, onQuitar }: { r: Riesgo; gente: Rec[]; acuerdos: Map<string, Rec>; onChange: (c: Partial<Riesgo>) => void; onQuitar: () => void }) {
  const medida = (i: number, c: Partial<Riesgo['medidas'][number]>) => onChange({ medidas: r.medidas.map((m, n) => (n === i ? { ...m, ...c } : m)) });
  return (
    <div className="rie-item" role="group" aria-label={r.texto || 'Riesgo nuevo'}>
      <div className="rie-cab">
        <input aria-label="Riesgo" placeholder="Riesgo, en una frase" value={r.texto} onChange={(e) => onChange({ texto: e.target.value })} />
        <select aria-label="Nivel" value={r.nivel} onChange={(e) => onChange({ nivel: e.target.value as Nivel })}>
          {NIVELES.map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}
        </select>
        <button className="icon" aria-label="Quitar riesgo" onClick={onQuitar}><Trash2 size={16} aria-hidden="true" /></button>
      </div>
      <textarea aria-label="Evidencia" rows={2} placeholder="Evidencia: qué dato lo muestra (sin nombres)" value={r.evidencia} onChange={(e) => onChange({ evidencia: e.target.value })} />
      {r.medidas.map((m, i) => (
        <div key={m.id} className="rie-medida">
          <input aria-label="Medida" placeholder="Medida" value={m.texto} onChange={(e) => medida(i, { texto: e.target.value })} />
          <select aria-label="Responsable" value={m.responsable_id} onChange={(e) => medida(i, { responsable_id: e.target.value })}>
            <option value="">Responsable…</option>
            {gente.map((u) => <option key={u.id} value={u.id}>{personName(u)}</option>)}
          </select>
          <input aria-label="Plazo" type="date" value={m.plazo} onChange={(e) => medida(i, { plazo: e.target.value })} />
          <button className="icon" aria-label="Quitar medida" title={m.agreement_id && acuerdos.has(m.agreement_id) ? 'Al guardar se anula su acuerdo' : undefined} onClick={() => onChange({ medidas: r.medidas.filter((_, n) => n !== i) })}><Trash2 size={16} aria-hidden="true" /></button>
        </div>
      ))}
      <div className="tra-acts">
        <button className="lib-btn sm" onClick={() => onChange({ medidas: [...r.medidas, { id: newId('m'), texto: '', responsable_id: '', plazo: '', agreement_id: '' }] })}><Plus size={14} aria-hidden="true" /> Agregar medida</button>
        <span className="muted small">Con responsable y plazo, la medida queda como acuerdo del curso.</span>
      </div>
      <input aria-label="Seguimiento" placeholder="Cómo se verá el avance" value={r.seguimiento} onChange={(e) => onChange({ seguimiento: e.target.value })} />
    </div>
  );
}

function Elegir({ p, onClose, onUsar }: { p: { ia: boolean; resumen: string; academico: Borrador[]; convivencia: Borrador[] }; onClose: () => void; onUsar: (a: Borrador[], c: Borrador[]) => void }) {
  const [no, setNo] = useState<string[]>([]);
  const nada = !p.academico.length && !p.convivencia.length;
  const quedan = (k: Ambito) => p[k].filter((_, i) => !no.includes(`${k}${i}`));
  return (
    <Modal title={p.ia ? 'Propuesta de la IA' : 'Propuesta según los datos'} onClose={onClose} wide>
      <p className="muted">Elija lo que corresponde. Después puede corregirlo antes de guardar.</p>
      {p.resumen ? <p className="tra-texto">{p.resumen}</p> : null}
      {nada ? <p>{p.ia ? 'La respuesta no trajo una lista de riesgos; puede usar el texto como síntesis.' : 'Los datos cargados no muestran riesgos con las reglas de la plataforma.'}</p> : null}
      {(Object.keys(AMBITO) as Ambito[]).map((k) =>
        p[k].map((r, i) => (
          <div key={`${k}${i}`} className="rie-item">
            <h4>
              <label className="check">
                <input type="checkbox" checked={!no.includes(`${k}${i}`)} onChange={(e) => setNo((l) => (e.target.checked ? l.filter((x) => x !== `${k}${i}`) : [...l, `${k}${i}`]))} /> {r.texto}
              </label>
              <Badge tone={NIVEL[r.nivel].tone}>{NIVEL[r.nivel].label}</Badge> <Badge>{AMBITO[k]}</Badge>
            </h4>
            <p className="small">{r.evidencia}</p>
            {r.medidas.length ? <p className="muted small">Medidas: {r.medidas.map((m) => m.texto).join('; ')}</p> : null}
          </div>
        )),
      )}
      <div className="row end">
        <button className="ghost" onClick={onClose}>Cancelar</button>
        <button disabled={nada && !p.resumen} onClick={() => onUsar(quedan('academico'), quedan('convivencia'))}>Usar lo elegido</button>
      </div>
    </Modal>
  );
}
