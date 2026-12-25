import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { normativasDe, opConfig, USOS_NORMATIVA, type Normativa } from '../../../../lib/libroConfig';
import { newId } from '../../../../lib/sync';
import { useApp } from '../../../../ui/context';
import { ExternalLink, Modal, safeUrl, TextArea, TextInput } from '../../../../ui/kit';
import type { Base } from '../cartas/comun';

/** Un documento cabe en una celda de la planilla (límite de 50.000 caracteres para todo el registro). */
const MAX_TOTAL = 40_000;

export function Normativas({ base }: { base: Base }) {
  const { sync, run } = useApp();
  const lista = normativasDe(base.config);
  const [edita, setEdita] = useState<Normativa | null>(null);
  const guardar = (documentos: Normativa[], ok: string) => run(() => sync.mutate([opConfig(base.config, 'normativas', { documentos })]), ok);
  return (
    <section className="lib-card">
      <p className="muted small">Reglamentos, protocolos y extractos legales que se citan en cartas y actas o que orientan las propuestas con IA. No incluya datos de estudiantes.</p>
      <ul className="ca-lista">
        {lista.map((n) => (
          <li key={n.id} className="sin-marca">
            <div className="dato">
              <strong>{n.titulo}</strong>
              <span className="muted small">
                {n.usos.length ? `Se usa en: ${USOS_NORMATIVA.filter((u) => n.usos.includes(u.id)).map((u) => u.label.toLowerCase()).join(', ')}` : 'Solo de consulta'} · {n.texto.length} caracteres
              </span>
              {n.texto ? (
                <details className="small">
                  <summary>Leer</summary>
                  <div className="ca-texto">
                    <p>{n.texto}</p>
                  </div>
                </details>
              ) : null}
              <ExternalLink href={n.enlace}>Abrir documento original</ExternalLink>
            </div>
            <div className="ca-acc">
              <button type="button" className="ghost small" aria-label={`Editar ${n.titulo}`} onClick={() => setEdita(n)}>
                <Pencil size={14} aria-hidden="true" /> Editar
              </button>
              <button type="button" className="ghost danger small" aria-label={`Eliminar ${n.titulo}`} onClick={() => window.confirm(`¿Eliminar «${n.titulo}»?`) && void guardar(lista.filter((x) => x.id !== n.id), 'Normativa eliminada.')}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          </li>
        ))}
      </ul>
      {lista.length === 0 ? <p className="lib-vacio">Aún no hay normativas.</p> : null}
      <button type="button" className="lib-btn" onClick={() => setEdita({ id: newId('nor_'), titulo: '', texto: '', enlace: '', usos: ['cartas'] })}>
        <Plus size={15} aria-hidden="true" /> Agregar normativa
      </button>
      {edita ? (
        <Editor
          n={edita}
          otras={lista.filter((x) => x.id !== edita.id)}
          onClose={() => setEdita(null)}
          onSave={async (n) => !!(await guardar(lista.some((x) => x.id === n.id) ? lista.map((x) => (x.id === n.id ? n : x)) : [...lista, n], 'Normativa guardada.'))}
        />
      ) : null}
    </section>
  );
}

function Editor({ n, otras, onClose, onSave }: { n: Normativa; otras: Normativa[]; onClose: () => void; onSave: (n: Normativa) => Promise<boolean> }) {
  const [f, setF] = useState(n);
  const total = JSON.stringify([...otras, f]).length;
  const repetido = otras.some((x) => x.titulo.trim().toLowerCase() === f.titulo.trim().toLowerCase());
  const malEnlace = f.enlace.trim() !== '' && !safeUrl(f.enlace);
  return (
    <Modal title={n.titulo ? 'Editar normativa' : 'Agregar normativa'} onClose={onClose} wide>
      <TextInput label="Título" value={f.titulo} onChange={(titulo) => setF({ ...f, titulo })} error={repetido ? 'Ya existe una normativa con ese título.' : undefined} />
      <TextArea label="Texto" rows={12} value={f.texto} onChange={(texto) => setF({ ...f, texto })} error={total > MAX_TOTAL ? 'Es demasiado largo: guarde solo los extractos que se citan y deje el enlace al documento completo.' : undefined} />
      <TextInput label="Enlace al documento original (opcional)" value={f.enlace} onChange={(enlace) => setF({ ...f, enlace })} error={malEnlace ? 'Escriba un enlace que empiece con https://' : undefined} />
      <fieldset className="ca-lleno">
        <legend className="small">
          <strong>Dónde se usa</strong>
        </legend>
        <div className="ca-cursos">
          {USOS_NORMATIVA.map((u) => (
            <label key={u.id}>
              <input type="checkbox" checked={f.usos.includes(u.id)} onChange={(e) => setF({ ...f, usos: e.target.checked ? [...f.usos, u.id] : f.usos.filter((x) => x !== u.id) })} /> {u.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="ca-barra fin">
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" disabled={!f.titulo.trim() || (!f.texto.trim() && !f.enlace.trim()) || repetido || malEnlace || total > MAX_TOTAL} onClick={() => void onSave({ ...f, titulo: f.titulo.trim(), texto: f.texto.trim(), enlace: f.enlace.trim() }).then((ok) => ok && onClose())}>
          Guardar normativa
        </button>
      </div>
    </Modal>
  );
}
