import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { opConfig } from '../../../../lib/libroConfig';
import { firmantesPorFuncion, FUNCIONES_FIRMA, type FirmanteAsignado } from '../../../../lib/libroFirmantes';
import { personName, str, useApp } from '../../../../ui/context';
import type { Base } from '../cartas/comun';

/** Quién firma por cada función: para todo el colegio o solo para algunos cursos. */
export function Firmantes({ base }: { base: Base }) {
  const { sync, run } = useApp();
  const [f, setF] = useState<Record<string, FirmanteAsignado[]>>(() => firmantesPorFuncion(base.config));
  const [cambios, setCambios] = useState(false);
  const set = (id: string, list: FirmanteAsignado[]) => (setF((v) => ({ ...v, [id]: list })), setCambios(true));
  const patch = (id: string, i: number, p: Partial<FirmanteAsignado>) => set(id, (f[id] ?? []).map((x, j) => (j === i ? { ...x, ...p } : x)));
  const guardar = async () => {
    const funciones = Object.fromEntries(Object.entries(f).map(([k, l]) => [k, l.filter((x) => x.nombre.trim() || x.course_ids.length).map((x) => ({ ...x, nombre: x.nombre.trim(), cargo: x.cargo.trim() }))]));
    if (await run(() => sync.mutate([opConfig(base.config, 'firmantes', { funciones })]), 'Firmantes guardados.')) setCambios(false);
  };
  return (
    <section className="lib-card">
      <p className="muted small">Se usan en cartas, actas, planes e informes. Quien firma por un curso tiene prioridad sobre quien firma por todo el colegio. El profesor jefe se toma del curso.</p>
      {FUNCIONES_FIRMA.map((fn) => (
        <section key={fn.id} aria-label={fn.label}>
          <h2 className="lib-h2">{fn.label}</h2>
          {(f[fn.id] ?? []).map((x, i) => (
            <div key={i} className="ca-item">
              <div className="ca-fila">
                <select
                  aria-label={`Persona de ${fn.label} ${i + 1}`}
                  value={x.user_id || (x.nombre ? '_' : '')}
                  onChange={(e) => e.target.value !== '_' && patch(fn.id, i, { user_id: e.target.value, nombre: personName(base.users.get(e.target.value)) })}
                >
                  <option value="">Elija una persona…</option>
                  {x.nombre && !x.user_id ? <option value="_">{x.nombre}</option> : null}
                  {base.staff.map((u) => (
                    <option key={u.id} value={u.id}>
                      {personName(u)}
                    </option>
                  ))}
                </select>
                <input aria-label={`Cargo de ${fn.label} ${i + 1}`} placeholder={fn.cargo} value={x.cargo} onChange={(e) => patch(fn.id, i, { cargo: e.target.value })} />
                <button type="button" className="icon" aria-label={`Quitar firmante ${i + 1} de ${fn.label}`} onClick={() => set(fn.id, f[fn.id]!.filter((_, j) => j !== i))}>
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>
              <details open={x.course_ids.length > 0}>
                <summary className="small">{x.course_ids.length ? `Firma en ${x.course_ids.length} ${x.course_ids.length === 1 ? 'curso' : 'cursos'}` : 'Firma en todo el colegio (elegir cursos)'}</summary>
                <div className="ca-cursos">
                  {base.courses.map((c) => (
                    <label key={c.id}>
                      <input type="checkbox" checked={x.course_ids.includes(c.id)} onChange={(e) => patch(fn.id, i, { course_ids: e.target.checked ? [...x.course_ids, c.id] : x.course_ids.filter((y) => y !== c.id) })} /> {str(c.name)}
                    </label>
                  ))}
                </div>
              </details>
            </div>
          ))}
          <button type="button" className="ghost small" aria-label={`Agregar firmante de ${fn.label}`} onClick={() => set(fn.id, [...(f[fn.id] ?? []), { user_id: '', nombre: '', cargo: '', course_ids: [] }])}>
            <Plus size={14} aria-hidden="true" /> Agregar persona
          </button>
        </section>
      ))}
      <div className="ca-barra fin">
        <button type="button" className="lib-primary" disabled={!cambios} onClick={() => void guardar()}>
          Guardar firmantes
        </button>
      </div>
    </section>
  );
}
