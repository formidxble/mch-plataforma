/** Piezas de interfaz de Mantenimiento con la estética de la plataforma anterior (clases `m-*`). */
import { Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { nameParts } from '../../lib/dotacion';
import type { Staffing } from './useStaffing';
import type { TeacherOption } from './editors';

export function MantPage({ title, lede, actions, children }: { title: string; lede?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="page mant">
      <header className="m-head">
        <div>
          <h1>{title}</h1>
          {lede ? <p className="m-lede">{lede}</p> : null}
        </div>
        {actions ? <div className="m-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** Pestañas subrayadas en dorado, como en la plataforma anterior. */
export function MTabs({ tabs, value, onChange, label }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="m-tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" className="m-tab" aria-selected={t.id === value} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Stat({ value, label }: { value: ReactNode; label: ReactNode }) {
  return (
    <div className="m-stat">
      <span className="m-stat__num">{value}</span>
      <span className="m-stat__label">{label}</span>
    </div>
  );
}

export function Note({ children, warn, className }: { children: ReactNode; warn?: boolean; className?: string }) {
  return (
    <p className={`m-note ${warn ? 'm-note--warn' : ''} ${className ?? ''}`}>
      {warn ? <TriangleAlert size={15} aria-hidden="true" /> : <Info size={15} aria-hidden="true" />}
      <span>{children}</span>
    </p>
  );
}

export type Tone = 'neutral' | 'ok' | 'warn' | 'proto' | 'plan' | 'ink' | 'pie';
export function Chip({ children, tone = 'neutral', title }: { children: ReactNode; tone?: Tone; title?: string }) {
  return (
    <span className={`m-chip m-chip--${tone}`} title={title}>
      {children}
    </span>
  );
}

/** Título de panel con ícono. */
export function PanelTitle({ icon, children, actions }: { icon: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="m-panel__head">
      <h2>
        {icon}
        {children}
      </h2>
      {actions ? <div className="m-panel__acts">{actions}</div> : null}
    </div>
  );
}

/** Docentes para elegir en una asignación («Nombre Apellido»), ordenables por apellido. */
export function teacherOptions(s: Pick<Staffing, 'teachers' | 'usersById'>): TeacherOption[] {
  return s.teachers.map((t) => {
    const p = nameParts(t, s.usersById.get(String(t.user_id ?? '')));
    return { id: t.id, label: `${p.corto}${t.vacante === true ? ' (vacante)' : ''}`, apellido: p.apellido };
  });
}

/** Lee un número de un campo (acepta coma decimal); vacío → `null`. */
export function numOrNull(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
