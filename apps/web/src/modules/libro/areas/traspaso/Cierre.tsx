/** Sugerencias para el año siguiente y conclusión final: a mano o con un borrador de IA que se elige y corrige. */
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { areasFor } from '../../../../lib/eventForm';
import { fechaCorta } from '../../../../lib/libroRegistro';
import { AMBITOS, conclusionDe, conclusionDesdeSecciones, dataDe, esCierre, opGuardar, opsConcluir, SECCION, sugerenciasDe, type Avance, type Conclusion, type Sugerencia } from '../../../../lib/libroTraspaso';
import { datosEnTexto, type Datos } from '../../../../lib/libroTraspasoDatos';
import { leerConclusion, leerSugerencias, pedidoConclusion, pedidoSugerencias, seccionesEnTexto } from '../../../../lib/libroTraspasoIa';
import { newId, type Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Badge } from '../../ui';
import { useGuardar, useIa } from './datos';

interface Props {
  ficha: string;
  course: Rec;
  filas: ReadonlyMap<string, Rec>;
  avance: Avance;
  datos: Datos;
  hoy: string;
  nombres: { value: string; tag: string }[];
  puede: { sugerencias: boolean; conclusion: boolean };
}

const contexto = (p: Props) => {
  const sug = sugerenciasDe(p.filas.get('sugerencias')).filter((x) => x.elegida);
  return [`Datos del año:\n${datosEnTexto(p.datos)}`, seccionesEnTexto(p.filas), sug.length ? `Sugerencias elegidas: ${sug.map((x) => x.texto).join('; ')}` : ''].filter(Boolean).join('\n\n');
};

export function Sugerencias(p: Props) {
  const fila = p.filas.get('sugerencias');
  const { guardar, por } = useGuardar();
  const ia = useIa();
  const [l, setL] = useState<Sugerencia[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const list = l ?? sugerenciasDe(fila);
  const puede = p.puede.sugerencias;
  const cambia = (i: number, x: Partial<Sugerencia>) => setL(list.map((s, n) => (n === i ? { ...s, ...x } : s)));
  const proponer = async () => {
    setOcupado(true);
    const text = await ia(pedidoSugerencias(contexto(p), p.nombres), 'traspaso_sugerencias');
    setOcupado(false);
    if (text) setL([...list, ...leerSugerencias(text)]);
  };
  const guarda = async () => {
    const items = list.filter((x) => x.texto.trim()).map((x) => ({ ...x, texto: x.texto.trim(), detalle: x.detalle.trim() }));
    if (await guardar([opGuardar(p.ficha, p.course.id, 'sugerencias', fila, { items }, items.some((x) => x.elegida) ? 'lista' : 'en_proceso', { hoy: p.hoy, por })], 'Sugerencias guardadas.')) setL(null);
  };
  return (
    <section className="lib-card tra-sec" id={`sec-${p.course.id}-sugerencias`} aria-label="Sugerencias para el año siguiente">
      <header>
        <div>
          <h3>{SECCION.sugerencias!.titulo}</h3>
          <p className="muted small">{SECCION.sugerencias!.ayuda}</p>
        </div>
        {l ? <Badge tone="warn">Sin guardar</Badge> : null}
      </header>
      {list.length === 0 ? <p className="muted">Sin sugerencias.</p> : null}
      <ul className="tra-sug">
        {list.map((x, i) =>
          puede ? (
            <li key={i} className={x.elegida ? 'on' : ''}>
              <input type="checkbox" aria-label={`Elegir: ${x.texto || 'sugerencia'}`} checked={x.elegida} onChange={(e) => cambia(i, { elegida: e.target.checked })} />
              <div>
                <input aria-label="Sugerencia" placeholder="Acción concreta" value={x.texto} onChange={(e) => cambia(i, { texto: e.target.value })} />
                <textarea aria-label="Detalle" rows={2} placeholder="Cómo y cuándo (opcional)" value={x.detalle} onChange={(e) => cambia(i, { detalle: e.target.value })} />
                <div className="tra-acts">
                  <select aria-label="Ámbito" value={x.ambito} onChange={(e) => cambia(i, { ambito: e.target.value })}>
                    <option value="">Ámbito…</option>
                    {[...new Set([...AMBITOS, x.ambito].filter(Boolean))].map((a) => <option key={a}>{a}</option>)}
                  </select>
                  {x.origen === 'ia' ? <Badge tone="info">Propuesta de IA</Badge> : null}
                </div>
              </div>
              <button className="icon" aria-label="Quitar sugerencia" onClick={() => setL(list.filter((_, n) => n !== i))}>
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </li>
          ) : x.elegida ? (
            <li key={i}>
              <div>
                <strong>{x.texto}</strong>
                {x.detalle ? <p>{x.detalle}</p> : null}
              </div>
            </li>
          ) : null,
        )}
      </ul>
      {puede ? (
        <div className="tra-acts">
          {l ? <button className="lib-primary" onClick={() => void guarda()}>Guardar sugerencias</button> : null}
          <button className="lib-btn" onClick={() => setL([...list, { texto: '', detalle: '', ambito: '', elegida: true, origen: 'propia' }])}>
            <Plus size={15} aria-hidden="true" /> Agregar una propia
          </button>
          <button className="lib-btn" disabled={ocupado} onClick={() => void proponer()}>
            <Sparkles size={15} aria-hidden="true" /> {ocupado ? 'Proponiendo…' : 'Proponer con IA'}
          </button>
        </div>
      ) : null}
    </section>
  );
}

export function ConclusionFinal(p: Props & { evento: Rec | undefined }) {
  const { user } = useApp();
  const fila = p.filas.get('conclusion');
  const { guardar, por } = useGuardar();
  const ia = useIa();
  const [f, setF] = useState<Conclusion | null>(null);
  const [conIa, setConIa] = useState(false);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState('');
  const c = f ?? conclusionDe(fila);
  const cierre = esCierre(p.course);
  const cerrada = p.avance.concluida && !f;
  const set = (x: Partial<Conclusion>) => setF({ ...c, ...x });
  // Solo se completa lo vacío: un borrador nunca pisa lo escrito.
  const completar = (b: Conclusion) => setF({ texto: c.texto || b.texto, fortalezas: c.fortalezas || b.fortalezas, desafios: c.desafios || b.desafios, recomendaciones: c.recomendaciones || b.recomendaciones });
  const conBorrador = async () => {
    setOcupado('ia');
    const text = await ia(pedidoConclusion(contexto(p), cierre, p.nombres), 'traspaso_conclusion');
    setOcupado('');
    if (!text) return;
    setConIa(true);
    completar(leerConclusion(text));
  };
  const usoIa = conIa || Object.keys((dataDe(fila).ia as object | undefined) ?? {}).length > 0;
  const avance = async () => {
    setOcupado('avance');
    const en = (v: string) => v.split('\n').map((x) => x.trim()).filter(Boolean);
    const data = { fortalezas: en(c.fortalezas), desafios: en(c.desafios), recomendaciones: en(c.recomendaciones), ...(conIa ? { ia: { fecha: p.hoy, por } } : {}) };
    if (await guardar([opGuardar(p.ficha, p.course.id, 'conclusion', fila, { texto: c.texto, data }, 'en_proceso', { hoy: p.hoy, por })], 'Avance guardado.')) setF(null);
    setOcupado('');
  };
  const cerrar = async () => {
    const falta = !c.texto.trim() || !c.fortalezas.trim() || !c.desafios.trim() || !c.recomendaciones.trim();
    setError(falta ? 'Complete la conclusión, las fortalezas, los desafíos y las recomendaciones.' : '');
    if (falta) return;
    setOcupado('cerrar');
    const areas = areasFor(user, 'course');
    const ok = await guardar(opsConcluir(p.ficha, p.course, p.filas, c, p.evento, { hoy: p.hoy, por, ia: usoIa, area: areas.includes('utp') ? 'utp' : (areas[0] ?? 'docente'), idEvento: newId('cev_') }), cierre ? 'Cierre de ciclo registrado.' : 'Traspaso concluido.');
    setOcupado('');
    if (ok) setF(null);
  };
  const campos: [keyof Conclusion, string, number][] = [['texto', 'Conclusión', 7], ['fortalezas', 'Fortalezas (una por línea)', 4], ['desafios', 'Desafíos (uno por línea)', 4], ['recomendaciones', 'Recomendaciones (una por línea)', 4]];
  return (
    <section className="lib-card tra-sec" id={`sec-${p.course.id}-conclusion`} aria-label="Conclusión final">
      <header>
        <div>
          <h3>{cierre ? 'Conclusión del ciclo' : 'Conclusión final'}</h3>
          <p className="muted small">{SECCION.conclusion!.ayuda}</p>
        </div>
        <div className="tra-sec-est">{cerrada ? <Badge tone="ok">Concluida{p.evento ? ` el ${fechaCorta(p.evento.date)}` : ''}</Badge> : <Badge tone={c.texto ? 'warn' : 'neutral'}>{c.texto ? 'En proceso' : 'Sin comenzar'}</Badge>}</div>
      </header>
      {p.puede.conclusion && !cerrada && p.avance.faltan.length ? <p className="alert info">Faltan {p.avance.faltan.length} secciones por marcar como listas. Puede concluir igual.</p> : null}
      {cerrada || !p.puede.conclusion ? (
        <>
          {campos.map(([k, label]) => (c[k] ? <div key={k}><h4>{label.replace(/ \(.*/, '')}</h4><p className="tra-texto">{c[k]}</p></div> : null))}
          {!c.texto ? <p className="muted">Todavía no hay conclusión.</p> : null}
          {cerrada && p.puede.conclusion ? <button className="lib-btn sm" onClick={() => setF(c)}>Corregir</button> : null}
        </>
      ) : (
        <div className="tra-editor">
          <div className="tra-acts">
            <button className="lib-btn" onClick={() => completar(conclusionDesdeSecciones(p.filas))}>Traer lo escrito en la ficha</button>
            <button className="lib-btn" disabled={ocupado !== ''} onClick={() => void conBorrador()}>
              <Sparkles size={15} aria-hidden="true" /> {ocupado === 'ia' ? 'Redactando…' : 'Borrador con IA'}
            </button>
          </div>
          {campos.map(([k, label, rows]) => (
            <label key={k} className="field">
              <span>{label}</span>
              <textarea aria-label={label} rows={rows} maxLength={k === 'texto' ? 9000 : 4000} value={c[k]} onChange={(e) => set({ [k]: e.target.value })} />
            </label>
          ))}
          {error ? <p className="error-text" role="alert">{error}</p> : null}
          <div className="tra-acts">
            <button className="lib-primary" disabled={ocupado !== ''} onClick={() => void cerrar()}>{cierre ? 'Registrar cierre de ciclo' : 'Concluir traspaso'}</button>
            <button className="lib-btn" disabled={ocupado !== ''} onClick={() => void avance()}>Guardar avance</button>
          </div>
          <p className="muted small">El borrador de IA recibe la ficha sin nombres ni registros reservados. Lo que quede escrito es responsabilidad de quien concluye.</p>
        </div>
      )}
    </section>
  );
}
