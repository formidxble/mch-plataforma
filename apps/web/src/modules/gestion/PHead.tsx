/** Encabezado de página de Organización académica (título azul, bajada y acciones a la derecha) y navegación por fecha. */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import './horarios.css';

export function PHead({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="phead">
      <div>
        <h1>{title}</h1>
        {sub ? <p className="sub">{sub}</p> : null}
      </div>
      {actions ? <div className="pacts">{actions}</div> : null}
    </header>
  );
}

/** «‹ Semana actual ›»: paso anterior y siguiente con un botón al centro para volver. */
export function DateNav({ label, onPrev, onNext, onToday, prevLabel, nextLabel }: { label: string; onPrev: () => void; onNext: () => void; onToday: () => void; prevLabel: string; nextLabel: string }) {
  return (
    <div className="datenav">
      <button className="dn-ib" aria-label={prevLabel} onClick={onPrev}>
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <button className="dn-pill" onClick={onToday}>
        {label}
      </button>
      <button className="dn-ib" aria-label={nextLabel} onClick={onNext}>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Píldora de filtro (`.pill`), con conteo opcional. */
export function Pill({ on, onClick, children, count, dot }: { on: boolean; onClick: () => void; children: ReactNode; count?: number; dot?: string }) {
  return (
    <button className={on ? 'pill on' : 'pill'} aria-pressed={on} onClick={onClick}>
      {dot ? <span className={`dot ${dot}`} aria-hidden="true" /> : null}
      {children}
      {count !== undefined ? <i>{count}</i> : null}
    </button>
  );
}
