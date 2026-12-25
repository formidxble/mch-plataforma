import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { opConfig, variablesDe } from '../../../../lib/libroConfig';
import { TIPOS_DOCUMENTO } from '../../../../lib/libroDocumentos';
import { newId } from '../../../../lib/sync';
import { useApp } from '../../../../ui/context';
import { TextInput } from '../../../../ui/kit';
import type { Base } from '../cartas/comun';

const CAMPOS = [
  { k: 'asistencia_minima', label: 'Asistencia mínima (%)', hint: 'Bajo este porcentaje se sugiere la carta de asistencia.', min: 1, max: 100 },
  { k: 'nota_riesgo', label: 'Nota de riesgo', hint: 'Bajo esta nota una asignatura necesita apoyo.', min: 4, max: 7 },
  { k: 'dias_aviso', label: 'Avisar vencimientos con (días)', hint: 'Planes y documentos por vencer.', min: 0, max: 180 },
] as const;

export function Variables({ base }: { base: Base }) {
  const { sync, run } = useApp();
  const v = variablesDe(base.config);
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(CAMPOS.map((c) => [c.k, String(v[c.k]).replace('.', ',')])));
  const [tipos, setTipos] = useState(v.tipos_documento);
  const num = (k: string) => Number((f[k] ?? '').replace(',', '.') || NaN);
  const mal = (c: (typeof CAMPOS)[number]) => !(num(c.k) >= c.min && num(c.k) <= c.max);
  const guardar = () =>
    run(
      () => sync.mutate([opConfig(base.config, 'variables', { ...Object.fromEntries(CAMPOS.map((c) => [c.k, num(c.k)])), tipos_documento: tipos.map((t) => ({ ...t, label: t.label.trim() })).filter((t) => t.label) })]),
      'Variables guardadas.',
    );
  return (
    <section className="lib-card">
      <div className="ca-form">
        {CAMPOS.map((c) => (
          <TextInput key={c.k} label={c.label} value={f[c.k] ?? ''} onChange={(x) => setF((y) => ({ ...y, [c.k]: x }))} hint={c.hint} error={mal(c) ? `Entre ${c.min} y ${c.max}.` : undefined} />
        ))}
      </div>
      <p className="muted small">
        El porcentaje de asistencia se calcula sobre {v.dias_clases} días de clases. Se cambian en <a href="#/libro/asistencia/control">Asistencia → Control</a>.
      </p>
      <h2 className="lib-h2">Tipos de documento</h2>
      <p className="muted small">Además de los predeterminados: {TIPOS_DOCUMENTO.map((t) => t.label.toLowerCase()).join(', ')}.</p>
      {tipos.map((t, i) => (
        <div key={t.id} className="ca-fila">
          <input aria-label={`Tipo de documento ${i + 1}`} value={t.label} onChange={(e) => setTipos(tipos.map((x) => (x.id === t.id ? { ...x, label: e.target.value } : x)))} />
          <button type="button" className="icon" aria-label={`Quitar tipo ${t.label || i + 1}`} onClick={() => setTipos(tipos.filter((x) => x.id !== t.id))}>
            <Trash2 size={15} aria-hidden="true" />
          </button>
        </div>
      ))}
      <button type="button" className="ghost small" onClick={() => setTipos([...tipos, { id: newId('tdo_'), label: '' }])}>
        <Plus size={14} aria-hidden="true" /> Agregar tipo
      </button>
      <div className="ca-barra fin">
        <button type="button" className="lib-primary" disabled={CAMPOS.some(mal)} onClick={() => void guardar()}>
          Guardar variables
        </button>
      </div>
    </section>
  );
}
