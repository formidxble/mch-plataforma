/**
 * Piezas de formulario de Actividades con el aspecto de la plataforma publicada: campo con rótulo arriba,
 * control segmentado (Estado, Tramo) y pie del modal con la acción principal a la derecha.
 */
import { useId, type ReactNode } from 'react';
import './tramites.css';

export function Fld({ label, hint, w, children }: { label: string; hint?: string; w?: 'half' | 'third'; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={`tf-fld ${w ?? ''}`}>
      {label ? <label htmlFor={id}>{label}</label> : null}
      {children(id)}
      {hint ? <small className="tf-hint">{hint}</small> : null}
    </div>
  );
}

export function Seg({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <div className="tf-fld">
      <span className="tf-l" id={`seg-${label}`}>
        {label}
      </span>
      <div className="seg-act" role="radiogroup" aria-labelledby={`seg-${label}`}>
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Pie del modal: acciones secundarias a la izquierda y la principal a la derecha. */
export function ModalFoot({ left, children }: { left?: ReactNode; children: ReactNode }) {
  return (
    <div className="tf-foot">
      {left}
      <span className="grow" />
      {children}
    </div>
  );
}
