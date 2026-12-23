/** Selectores curriculares compartidos (planificador y aporte de material): catálogo oficial de OA. */
import { useState } from 'react';
import { Check, Empty, Select, TextInput } from '../../ui/kit';
import type { CatalogIndex } from './useCatalog';

/** Curso, asignatura y unidad desde el catálogo oficial (conserva valores antiguos que no estén en él). */
export function CurriculoFields({ index, curso, asignatura, unidad, onChange }: { index: CatalogIndex | null; curso: string; asignatura: string; unidad: string; onChange: (p: { curso?: string; asignatura?: string; unidad?: string }) => void }) {
  if (!index) {
    return (
      <>
        <TextInput label="Curso" value={curso} onChange={(v) => onChange({ curso: v })} />
        <TextInput label="Asignatura" value={asignatura} onChange={(v) => onChange({ asignatura: v })} />
        <TextInput label="Unidad" value={unidad} onChange={(v) => onChange({ unidad: v })} />
      </>
    );
  }
  const withCurrent = (opts: { value: string; label: string }[], v: string) => (v && !opts.some((o) => o.value === v) ? [{ value: v, label: v }, ...opts] : opts);
  return (
    <>
      <Select label="Curso" value={curso} placeholder="Elegir curso…" onChange={(v) => onChange({ curso: v, asignatura: '', unidad: '' })} options={withCurrent(index.cat.cursos.map((c) => ({ value: c.id, label: c.nombre })), curso)} />
      <Select label="Asignatura" value={asignatura} placeholder="Elegir asignatura…" onChange={(v) => onChange({ asignatura: v, unidad: '' })} options={withCurrent(index.asignaturasDe(curso).map((a) => ({ value: a.id, label: a.nombre })), asignatura)} />
      <Select label="Unidad" value={unidad} placeholder="Elegir unidad…" onChange={(v) => onChange({ unidad: v })} options={withCurrent(index.unidadesDe(curso, asignatura), unidad)} />
    </>
  );
}

export function OaPicker({ index, curso, asignatura, unidad, value, onChange, disabled }: { index: CatalogIndex | null; curso: string; asignatura: string; unidad: string; value: string[]; onChange: (v: string[]) => void; disabled: boolean }) {
  const [all, setAll] = useState(false);
  if (!index) return <p className="muted">Cargando catálogo curricular…</p>;
  if (!curso || !asignatura) return <Empty>Elija curso y asignatura para ver sus Objetivos de Aprendizaje.</Empty>;
  const list = index.cat.oas.filter((o) => o.curso === curso && o.asignatura === asignatura && (all || !unidad || o.unidades.includes(unidad) || value.includes(o.id)));
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((x) => x !== id));
  return (
    <>
      {unidad ? <Check label="Mostrar todos los OA de la asignatura" checked={all} onChange={setAll} /> : null}
      <div className="oa-pick" role="group" aria-label="Objetivos de Aprendizaje">
        {list.map((o) => (
          <label key={o.id}>
            <input type="checkbox" checked={value.includes(o.id)} disabled={disabled} onChange={(e) => toggle(o.id, e.target.checked)} aria-label={`${o.codigo}: ${o.descripcion}`} />
            <span className="oa-code">{o.codigo}</span>
            <span>
              {o.descripcion}
              {o.estandares_simce.length ? <span className="muted small"> · SIMCE {o.estandares_simce.map((e) => index.std.get(e.id)?.codigo ?? e.id).join(', ')}</span> : null}
            </span>
          </label>
        ))}
        {list.length === 0 ? <p className="muted">Sin OA para esta selección.</p> : null}
      </div>
    </>
  );
}
