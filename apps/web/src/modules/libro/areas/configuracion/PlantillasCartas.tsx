import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { bloques, camposDesconocidos, CAMPOS_CARTA, CRITERIOS, FIRMAS_CARTA, PLANTILLAS_BASE, plantillasDe, type Criterio, type PlantillaCarta } from '../../../../lib/libroCartas';
import { normativasDe, opConfig } from '../../../../lib/libroConfig';
import { newId } from '../../../../lib/sync';
import { useApp } from '../../../../ui/context';
import { Modal, Select, TextArea, TextInput } from '../../../../ui/kit';
import type { Base } from '../cartas/comun';
import { HojaCarta } from '../cartas/HojaCarta';

export function PlantillasCartas({ base }: { base: Base }) {
  const { sync, run } = useApp();
  const lista = plantillasDe(base.config);
  const [edita, setEdita] = useState<PlantillaCarta | null>(null);
  const guardar = (plantillas: PlantillaCarta[], ok: string) => run(() => sync.mutate([opConfig(base.config, 'plantillas_cartas', { plantillas })]), ok);
  const faltanBase = PLANTILLAS_BASE.filter((b) => !lista.some((p) => p.id === b.id));
  return (
    <section className="lib-card">
      <p className="muted small">Los campos entre llaves se completan solos con los datos de cada estudiante. Cambiar una plantilla no modifica las cartas ya guardadas.</p>
      <ul className="ca-lista">
        {lista.map((p) => (
          <li key={p.id} className="sin-marca">
            <div className="dato">
              <strong>{p.nombre}</strong>
              <span className="muted small">{p.descripcion}</span>
              <span className="muted small">Firman: {p.firmas.map((f) => FIRMAS_CARTA.find((x) => x.id === f)?.label ?? f).join(', ') || 'nadie'}</span>
            </div>
            <div className="ca-acc">
              <button type="button" className="ghost small" aria-label={`Editar ${p.nombre}`} onClick={() => setEdita(p)}>
                <Pencil size={14} aria-hidden="true" /> Editar
              </button>
              <button type="button" className="ghost danger small" aria-label={`Eliminar ${p.nombre}`} onClick={() => window.confirm(`¿Eliminar la plantilla «${p.nombre}»? Las cartas ya guardadas se conservan.`) && void guardar(lista.filter((x) => x.id !== p.id), 'Plantilla eliminada.')}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="ca-barra">
        <button type="button" className="lib-btn" onClick={() => setEdita({ id: newId('pla_'), nombre: '', descripcion: '', titulo: '', cuerpo: 'Concepción, {{fecha}}\n\nEstimada familia de {{estudiante}}, {{curso}}:\n\n', firmas: ['apoderado', 'profesor_jefe'], criterio: '' })}>
          <Plus size={15} aria-hidden="true" /> Nueva plantilla
        </button>
        {faltanBase.length ? (
          <button type="button" className="ghost small" onClick={() => void guardar([...lista, ...faltanBase], 'Plantillas de base recuperadas.')}>
            Recuperar las de base ({faltanBase.length})
          </button>
        ) : null}
      </div>
      {edita ? <Editor p={edita} base={base} onClose={() => setEdita(null)} onSave={async (p) => !!(await guardar(lista.some((x) => x.id === p.id) ? lista.map((x) => (x.id === p.id ? p : x)) : [...lista, p], 'Plantilla guardada.'))} /> : null}
    </section>
  );
}

function Editor({ p, base, onClose, onSave }: { p: PlantillaCarta; base: Base; onClose: () => void; onSave: (p: PlantillaCarta) => Promise<boolean> }) {
  const [f, setF] = useState(p);
  const texto = useRef<HTMLDivElement>(null);
  const set = (x: Partial<PlantillaCarta>) => setF((v) => ({ ...v, ...x }));
  const malos = camposDesconocidos(`${f.titulo}\n${f.cuerpo}`, base.config);
  const normas = normativasDe(base.config, 'cartas');
  const insertar = (campo: string) => {
    const ta = texto.current?.querySelector('textarea');
    const i = ta?.selectionStart ?? f.cuerpo.length;
    set({ cuerpo: `${f.cuerpo.slice(0, i)}{{${campo}}}${f.cuerpo.slice(ta?.selectionEnd ?? i)}` });
  };
  return (
    <Modal title={p.nombre ? 'Editar plantilla' : 'Nueva plantilla'} onClose={onClose} wide>
      <div className="ca-amplio">
        <div className="ca-dos">
          <div>
            <TextInput label="Nombre" value={f.nombre} onChange={(nombre) => set({ nombre })} />
            <TextInput label="Para qué se usa" value={f.descripcion} onChange={(descripcion) => set({ descripcion })} />
            <TextInput label="Título de la carta" value={f.titulo} onChange={(titulo) => set({ titulo })} />
            <Select label="Sugerir estudiantes con" value={f.criterio} onChange={(v) => set({ criterio: v as Criterio })} options={CRITERIOS} />
            <div ref={texto}>
              <TextArea label="Texto" rows={16} value={f.cuerpo} onChange={(cuerpo) => set({ cuerpo })} />
            </div>
            <select aria-label="Insertar campo" value="" onChange={(e) => e.target.value && insertar(e.target.value)}>
              <option value="">Insertar un campo…</option>
              {CAMPOS_CARTA.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
              {normas.map((n) => (
                <option key={n.id} value={`normativa:${n.titulo}`}>
                  Normativa: {n.titulo}
                </option>
              ))}
            </select>
            <p className="muted small">«## » al inicio de una línea crea un subtítulo y «- », una lista.</p>
            {malos.length ? <p className="ca-aviso">Estos campos no existen y quedarían en blanco: {malos.map((m) => `{{${m}}}`).join(', ')}.</p> : null}
            <fieldset className="ca-lleno">
              <legend className="small">
                <strong>Quiénes firman</strong>
              </legend>
              <div className="ca-cursos">
                {FIRMAS_CARTA.map((x) => (
                  <label key={x.id}>
                    <input type="checkbox" checked={f.firmas.includes(x.id)} onChange={(e) => set({ firmas: e.target.checked ? [...f.firmas, x.id] : f.firmas.filter((y) => y !== x.id) })} /> {x.label}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="ca-previa" aria-label="Vista previa">
            {bloques(f.cuerpo).length ? <HojaCarta titulo={f.titulo || f.nombre || 'Título'} cuerpo={f.cuerpo} firmas={f.firmas.map((id) => ({ funcion: id, cargo: FIRMAS_CARTA.find((x) => x.id === id)?.label ?? id, nombre: '' }))} /> : <p className="muted">La vista previa aparece al escribir.</p>}
          </div>
        </div>
        <div className="ca-barra fin">
          <button type="button" className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" disabled={!f.nombre.trim() || !f.cuerpo.trim()} onClick={() => void onSave({ ...f, nombre: f.nombre.trim(), titulo: f.titulo.trim() || f.nombre.trim() }).then((ok) => ok && onClose())}>
            Guardar plantilla
          </button>
        </div>
      </div>
    </Modal>
  );
}
