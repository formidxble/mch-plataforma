/** Una sección de la ficha: lectura y edición. Se usa en la ficha y en la página única de cada persona. */
import { CircleHelp, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { fechaCorta, nombreLista } from '../../../../lib/libroRegistro';
import { dataDe, encargados, ESTADO, estadoDe, faltaPara, guiaDe, itemsDe, opGuardar, porRevisar, RITMOS, textoPlazo, type Config, type Estado, type Item, type SeccionDef } from '../../../../lib/libroTraspaso';
import type { MutateOp, Rec } from '../../../../lib/sync';
import { str } from '../../../../ui/context';
import { Badge } from '../../ui';

export interface SeccionProps {
  ficha: string;
  courseId: string;
  def: SeccionDef;
  fila: Rec | undefined;
  config: Config;
  hoy: string;
  plazo: string;
  students: Rec[];
  porId: Map<string, Rec>;
  nombre: (id: string) => string;
  puede: boolean;
  por: string;
  guardar: (ops: MutateOp[], ok?: string) => Promise<boolean | undefined>;
  /** Texto de un borrador hecho con los datos del curso (vacío si no aplica). */
  borrador?: string;
  redactar?: ((def: SeccionDef, texto: string) => Promise<string>) | undefined;
  acciones?: ReactNode;
  panel?: ReactNode;
  /** Abre la edición de inmediato (página «Mis secciones»). */
  abierta?: boolean;
  titulo?: ReactNode;
}

export function Seccion(p: SeccionProps) {
  const { def, fila } = p;
  const estado = estadoDe(fila);
  const [edita, setEdita] = useState(false);
  const editando = p.puede && (edita || (p.abierta === true && estado !== 'lista'));
  const quien = encargados(fila);
  const v = estado !== 'lista' ? textoPlazo(p.plazo, p.hoy) : null;
  const firma = dataDe(fila).firma as { fecha?: string; por?: string } | undefined;
  return (
    <section className="lib-card tra-sec" id={`sec-${p.courseId}-${def.key}`} aria-label={def.titulo}>
      <header>
        <div>
          <h3>{p.titulo ?? def.titulo}</h3>
          <p className="muted small">{def.ayuda}</p>
        </div>
        <div className="tra-sec-est">
          <Badge tone={ESTADO[estado].tone}>{ESTADO[estado].label}</Badge>
          {porRevisar(fila) ? <Badge tone="info">Borrador por revisar</Badge> : null}
          {v && quien.length ? <Badge tone={v.vencido ? 'danger' : 'neutral'}>{v.texto}</Badge> : null}
        </div>
      </header>
      {p.panel ? <div className="tra-panel">{p.panel}</div> : null}
      {editando ? <Editor {...p} onCerrar={() => setEdita(false)} /> : <Lectura {...p} />}
      <footer>
        <span className="muted small">
          {quien.length ? `A cargo: ${quien.map(p.nombre).join(', ')}` : p.puede ? 'Sin asignar' : ''}
          {firma?.fecha ? `${quien.length ? ' · ' : ''}Guardó ${str(firma.por)} el ${fechaCorta(firma.fecha)}` : ''}
        </span>
        <span className="tra-acts">
          {p.acciones}
          {p.puede && !editando ? (
            <button className="lib-btn sm" onClick={() => setEdita(true)}>
              <Pencil size={14} aria-hidden="true" /> {estado === 'lista' ? 'Reabrir' : estado === 'pendiente' ? 'Completar' : 'Editar'}
            </button>
          ) : null}
        </span>
      </footer>
    </section>
  );
}

export function Lectura({ def, fila, porId }: Pick<SeccionProps, 'def' | 'fila' | 'porId'>) {
  const d = dataDe(fila);
  const items = itemsDe(fila);
  const ritmo = RITMOS.find((r) => r.value === d.ritmo);
  if (def.tipo === 'foco')
    return items.length ? (
      <ul className="tra-foco">
        {items.map((i, n) => (
          <li key={i.student_id ?? n}>
            {i.student_id ? <strong>{nombreLista(porId.get(i.student_id)) || 'Estudiante fuera de su alcance'}</strong> : null}
            <span>{i.texto}</span>
          </li>
        ))}
      </ul>
    ) : (
      <p className={d.ninguno === true ? '' : 'muted'}>{d.ninguno === true ? 'No hay estudiantes a focalizar.' : 'Sin contenido.'}</p>
    );
  return (
    <>
      {ritmo ? <p><strong>{ritmo.label}</strong></p> : null}
      {str(fila?.texto) ? <p className="tra-texto">{str(fila?.texto)}</p> : ritmo ? null : <p className="muted">Sin contenido.</p>}
    </>
  );
}

function Editor(p: SeccionProps & { onCerrar: () => void }) {
  const { def, fila } = p;
  const [base, setBase] = useState(fila?.rev ?? 0);
  const inicial = () => ({ texto: str(fila?.texto), items: itemsDe(fila), ninguno: dataDe(fila).ninguno === true, ritmo: str(dataDe(fila).ritmo) });
  const [f, setF] = useState(inicial);
  const [guia, setGuia] = useState(false);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState('');
  const [propia, setPropia] = useState(false);
  const rev = fila?.rev ?? 0;
  // Tras guardar, se sigue desde la revisión propia; un cambio de otra persona se avisa.
  if (propia && rev !== base) {
    setPropia(false);
    setBase(rev);
  }
  const g = guiaDe(def.key, p.config);
  const ajeno = rev !== base && !propia && ocupado === '';
  const ya = new Set(f.items.map((i) => i.student_id));
  const data = { ...(def.tipo === 'foco' ? { ninguno: f.ninguno && f.items.length === 0 } : {}), ...(def.tipo === 'ritmo' ? { ritmo: f.ritmo } : {}) };

  const guardar = async (status: Estado) => {
    const falta = status === 'lista' ? faltaPara(def, { texto: f.texto, items: f.items, data }) : '';
    setError(falta);
    if (falta) return;
    setOcupado(status);
    const ok = await p.guardar([opGuardar(p.ficha, p.courseId, def.key, fila, { ...(def.tipo === 'foco' ? { items: f.items } : { texto: f.texto }), data }, status, { hoy: p.hoy, por: p.por })], status === 'lista' ? 'Sección lista.' : 'Avance guardado.');
    setOcupado('');
    if (!ok) return;
    setPropia(true);
    p.onCerrar();
  };
  const redactar = async () => {
    if (!p.redactar) return;
    setOcupado('ia');
    const t = await p.redactar(def, f.texto);
    setOcupado('');
    if (t) setF((x) => ({ ...x, texto: x.texto.trim() ? `${x.texto.trim()}\n\n${t}` : t }));
  };

  if (ajeno)
    return (
      <div className="alert warn">
        <p>Esta sección cambió mientras la editaba. Lo guardado ahora es:</p>
        <Lectura def={def} fila={fila} porId={p.porId} />
        <div className="row wrap">
          <button className="lib-btn sm" onClick={() => (setBase(rev), setF(inicial()))}>Usar lo guardado</button>
          <button className="lib-btn sm" onClick={() => setBase(rev)}>Seguir con mi texto</button>
        </div>
      </div>
    );
  return (
    <div className="tra-editor">
      {g.preguntas.length || g.ejemplo ? (
        <>
          <button type="button" className="link" aria-expanded={guia} onClick={() => setGuia((x) => !x)}>
            <CircleHelp size={15} aria-hidden="true" /> ¿Qué considerar?
          </button>
          {guia ? (
            <div className="tra-guia">
              {g.preguntas.length ? <ul>{g.preguntas.map((q) => <li key={q}>{q}</li>)}</ul> : null}
              {g.ejemplo ? <p className="muted">Ejemplo: {g.ejemplo}</p> : null}
              {def.tipo !== 'foco' && g.preguntas.length ? (
                <button type="button" className="lib-btn sm" onClick={() => setF((x) => ({ ...x, texto: [x.texto.trim(), ...g.preguntas.map((q) => `${q}\n`)].filter(Boolean).join('\n') }))}>
                  Usar las preguntas como pauta
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
      {def.tipo === 'ritmo' ? (
        <select aria-label="Ritmo de trabajo del curso" value={f.ritmo} onChange={(e) => setF((x) => ({ ...x, ritmo: e.target.value }))}>
          <option value="">Elegir ritmo…</option>
          {RITMOS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      ) : null}
      {def.tipo === 'foco' ? (
        <>
          <ul className="tra-foco edit">
            {f.items.map((i, n) => (
              <li key={i.student_id ?? `x${n}`}>
                <strong>{i.student_id ? nombreLista(p.porId.get(i.student_id)) || 'Estudiante' : 'Sin ficha asociada'}</strong>
                <input aria-label={`Motivo: ${i.student_id ? nombreLista(p.porId.get(i.student_id)) : n + 1}`} placeholder="Motivo, en pocas palabras" value={i.texto} onChange={(e) => setF((x) => ({ ...x, items: x.items.map((y, m) => (m === n ? { ...y, texto: e.target.value } : y)) }))} />
                <button type="button" className="icon" aria-label="Quitar de la lista" onClick={() => setF((x) => ({ ...x, items: x.items.filter((_, m) => m !== n) }))}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <select aria-label="Agregar estudiante" value="" onChange={(e) => e.target.value && setF((x) => ({ ...x, ninguno: false, items: [...x.items, { student_id: e.target.value, texto: '' } as Item] }))}>
            <option value="">Agregar estudiante…</option>
            {p.students.filter((x) => !ya.has(x.id)).map((x) => <option key={x.id} value={x.id}>{nombreLista(x)}</option>)}
          </select>
          {f.items.length === 0 ? (
            <label className="check">
              <input type="checkbox" checked={f.ninguno} onChange={(e) => setF((x) => ({ ...x, ninguno: e.target.checked }))} /> No hay estudiantes a focalizar
            </label>
          ) : null}
        </>
      ) : (
        <textarea aria-label={def.titulo} rows={6} maxLength={11_500} value={f.texto} onChange={(e) => setF((x) => ({ ...x, texto: e.target.value }))} />
      )}
      {error ? <p className="error-text" role="alert">{error}</p> : null}
      <div className="tra-acts">
        <button className="lib-primary" disabled={ocupado !== ''} onClick={() => void guardar('lista')}>Marcar como lista</button>
        <button className="lib-btn" disabled={ocupado !== ''} onClick={() => void guardar('en_proceso')}>Guardar avance</button>
        {p.borrador && def.tipo === 'texto' ? <button className="lib-btn" disabled={ocupado !== ''} onClick={() => setF((x) => ({ ...x, texto: x.texto.trim() ? `${x.texto.trim()}\n\n${p.borrador}` : p.borrador! }))}>Usar los datos</button> : null}
        {p.redactar && def.tipo === 'texto' ? (
          <button className="lib-btn" disabled={ocupado !== ''} onClick={() => void redactar()}>
            <Sparkles size={15} aria-hidden="true" /> {ocupado === 'ia' ? 'Redactando…' : 'Redactar con IA'}
          </button>
        ) : null}
        <button className="ghost" onClick={() => (setF(inicial()), p.onCerrar())}>Cancelar</button>
      </div>
      {p.redactar && def.tipo === 'texto' ? <p className="muted small">La IA recibe el texto sin nombres y propone un párrafo: revíselo antes de guardar.</p> : null}
    </div>
  );
}
