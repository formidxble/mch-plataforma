/** Componentes de interfaz mínimos y accesibles (solo íconos de lucide). */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export function Page({ title, actions, children, subtitle, prev, next }: { title: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; prev?: { label: string; onClick: () => void }; next?: { label: string; onClick: () => void } }) {
  return (
    <section className="page">
      <header className="page-head">
        <div>
          <div className="title-nav">
            {prev ? (
              <button className="ghost step" aria-label={prev.label} onClick={prev.onClick}>
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
            ) : null}
            <h1>{title}</h1>
            {next ? (
              <button className="ghost step" aria-label={next.label} onClick={next.onClick}>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {subtitle ? <p className="muted">{subtitle}</p> : null}
        </div>
        {actions ? <div className="page-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function Card({ title, children, actions, className }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={`card ${className ?? ''}`}>
      {title || actions ? (
        <div className="card-head">
          {title ? <h2>{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Status({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry?: () => void }) {
  if (error)
    return (
      <div className="alert error" role="alert">
        {error}{' '}
        {onRetry ? (
          <button className="link" onClick={onRetry}>
            Reintentar
          </button>
        ) : null}
      </div>
    );
  if (loading) return <div className="sync-dot" aria-live="polite">Actualizando…</div>;
  return null;
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'info' }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

interface FieldProps {
  label: string;
  error?: string | undefined;
  hint?: string;
  children: (id: string) => ReactNode;
}

export function Field({ label, error, hint, children }: FieldProps) {
  const id = useId();
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint ? <small className="muted">{hint}</small> : null}
      {error ? <small className="error-text">{error}</small> : null}
    </div>
  );
}

export function TextInput({ label, value, onChange, type = 'text', error, required, placeholder, hint }: { label: string; value: string; onChange: (v: string) => void; type?: string; error?: string | undefined; required?: boolean; placeholder?: string; hint?: string }) {
  return (
    <Field label={label} error={error} {...(hint ? { hint } : {})}>
      {(id) => <input id={id} type={type} value={value} required={required} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

export function TextArea({ label, value, onChange, error, rows = 4 }: { label: string; value: string; onChange: (v: string) => void; error?: string | undefined; rows?: number }) {
  return <Field label={label} error={error}>{(id) => <textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />}</Field>;
}

export function Select({ label, value, onChange, options, error, placeholder }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; error?: string | undefined; placeholder?: string }) {
  return (
    <Field label={label} error={error}>
      {(id) => (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  // El contenido se monta con el diálogo ya abierto: en uno cerrado (`display: none`) `autoFocus` no tiene efecto.
  const [opened, setOpened] = useState(false);
  useLayoutEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal?.();
    setOpened(true);
    return () => d?.close?.();
  }, []);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'wide' : ''}`} onCancel={(e) => (e.preventDefault(), onClose())} aria-label={title}>
      <div className="modal-head">
        <h2>{title}</h2>
        <button className="icon" onClick={onClose} aria-label="Cerrar">
          ×
        </button>
      </div>
      <div className="modal-body">{opened ? children : null}</div>
    </dialog>
  );
}

export function Table({ head, rows, empty }: { head: ReactNode[]; rows: ReactNode[][]; empty?: string }) {
  if (rows.length === 0) return <Empty>{empty ?? 'Sin registros.'}</Empty>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Descarga un archivo base64 recibido de `files.get` sin pasar por el DOM como HTML. */
export function downloadBase64(name: string, mimeType: string, dataBase64: string): void {
  const bin = atob(dataBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Lee un archivo local como base64 (sin el prefijo `data:`). */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Solo enlaces http(s): evita `javascript:` u otros esquemas en datos ingresados por usuarios. */
export function safeUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

export function ExternalLink({ href, children }: { href: unknown; children: ReactNode }) {
  const url = safeUrl(href);
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className={t.id === value ? 'tab active' : 'tab'} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Emblema: usa `public/escudo.png` si el colegio lo agrega; si no, el monograma. */
export function Brand({ large }: { large?: boolean }) {
  const [img, setImg] = useState(true);
  return img ? (
    <img className={large ? 'brand-crest large' : 'brand-crest'} src="./escudo.png" alt="" onError={() => setImg(false)} />
  ) : (
    <span className={large ? 'brand-mark' : 'brand-mark small'} aria-hidden="true">
      MCH
    </span>
  );
}

