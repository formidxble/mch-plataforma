/** Piezas comunes del banco docente: datos ya indexados, encabezado de página, diálogo y copiar al portapapeles. */
import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { boardText, isPublished, labelsFor, versionIndex, type Labels, type VersionIndex } from '../../lib/bancoCiclos';
import type { Catalog } from '../../lib/catalog';
import type { Rec } from '../../lib/sync';
import { useApp, useTables, type TablesState } from '../../ui/context';
import { useCatalog, type CatalogIndex } from './useCatalog';
import './material.css';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));

export interface BancoData {
  t: TablesState;
  index: CatalogIndex | null;
  cat: Catalog | null;
  catError: string | null;
  /** Todo lo que el usuario puede ver (incluye pendientes propios y, para UTP, archivo y cuarentena). */
  all: Rec[];
  /** Solo lo publicado en el banco. */
  pub: Rec[];
  byId: Map<string, Rec>;
  labels: Labels;
  versions: VersionIndex;
  text: (m: Rec) => string;
  unitName: (curso: string, asig: string, unidad: string) => string;
  /** Unidad del material para mostrar («Unidad 1», «Transversal», «Formación Docente»). */
  unitOf: (m: Rec) => string;
}

export function useBanco(): BancoData {
  const t = useTables(['materials']);
  const { index, error } = useCatalog();
  const cat = index?.cat ?? null;
  const all = t.data.materials ?? [];
  const pub = useMemo(() => all.filter(isPublished), [all]);
  const byId = useMemo(() => new Map(all.map((m) => [m.id, m])), [all]);
  const labels = useMemo(() => labelsFor(all, cat), [all, cat]);
  const versions = useMemo(() => versionIndex(pub), [pub]);
  const texts = useMemo(() => new Map(pub.map((m) => [m.id, boardText(m, cat, versions)])), [pub, cat, versions]);
  const units = useMemo(() => new Map((cat?.unidades ?? []).map((u) => [`${u.curso}|${u.asignatura}|${u.unidad}`, u.etiqueta])), [cat]);
  return useMemo(() => {
    const unitName = (curso: string, asig: string, u: string) => units.get(`${curso}|${asig}|${u}`) ?? (/^\d+$/.test(u) ? `Unidad ${u}` : u);
    return {
      t,
      index,
      cat,
      catError: error,
      all,
      pub,
      byId,
      labels,
      versions,
      text: (m: Rec) => texts.get(m.id) ?? boardText(m, cat, versions),
      unitName,
      unitOf: (m: Rec) => (m.unidad ? unitName(s(m.curso), s(m.asignatura), s(m.unidad)) : s(m.unidad_label)),
    };
  }, [t, index, cat, error, all, pub, byId, labels, versions, texts, units]);
}

/** Copia un texto y avisa (si el navegador no lo permite, lo dice). */
export function useCopy(): (text: string, ok: string) => void {
  const { toast } = useApp();
  return (text, ok) => {
    const done = () => toast(ok, 'ok');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => toast('No se pudo copiar: el navegador no lo permitió.', 'error'));
    else toast('No se pudo copiar: el navegador no lo permitió.', 'error');
  };
}

/** Encabezado de página como en Clases y Material (título azul, bajada y acciones a la derecha). */
export function MtHead({ title, badge, subtitle, actions }: { title: ReactNode; badge?: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mt-head">
      <div>
        <h1>
          {title}
          {badge}
        </h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="mt-head-actions">{actions}</div> : null}
    </header>
  );
}

/** Diálogo modal con encabezado propio (vista previa, reubicar). */
export function MtDialog({ label, onClose, className, head, children }: { label: string; onClose: () => void; className?: string; head: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal?.();
    return () => d?.close?.();
  }, []);
  return (
    <dialog ref={ref} className={`mt-dialog ${className ?? ''}`} aria-label={label} onCancel={(e) => (e.preventDefault(), onClose())} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="mt-dialog-box">
        <div className="mt-dialog-head">
          <div className="mt-dialog-title">{head}</div>
          <button className="mt-btn sm icon-only" onClick={onClose} aria-label="Cerrar">
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
