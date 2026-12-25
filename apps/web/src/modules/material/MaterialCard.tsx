/** Tarjeta de material del banco: tipo de archivo, tipo, origen, año, versiones, encabezado, OA y acciones. */
import { ArrowRightLeft, BookmarkCheck, BookmarkPlus, ExternalLink, Eye, FileSpreadsheet, FileText, Globe, Layers, Presentation, School } from 'lucide-react';
import { useState } from 'react';
import { fileKind, type FileKind } from '../../lib/banco';
import { boardAsigKey, cursoKey, driveUrls, splitAsig, unitKey, FILE_BADGE, isExternal, OPEN_SHORT, origenOf, sourceClass, tipoOf } from '../../lib/bancoCiclos';
import type { Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import type { BancoData } from './bancoComun';
import { usePlan } from './usePlan';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function KindIcon({ kind, size = 12 }: { kind: FileKind; size?: number }) {
  if (kind === 'ppt') return <Presentation size={size} aria-hidden="true" />;
  if (kind === 'xls') return <FileSpreadsheet size={size} aria-hidden="true" />;
  return <FileText size={size} aria-hidden="true" />;
}

export function FileBadge({ m }: { m: Rec }) {
  const k = fileKind(m);
  return (
    <span className={`mt-file ${k}`}>
      <KindIcon kind={k} /> {FILE_BADGE[k]}
    </span>
  );
}

export function SourceBadge({ m }: { m: Rec }) {
  const origen = origenOf(m);
  const ext = isExternal(m.origen);
  return (
    <span className={`mt-badge ${sourceClass(origen)}`} title={ext ? `Material externo: ${origen}` : 'Material elaborado por docentes del Colegio Marina de Chile'}>
      {ext ? <Globe size={11} aria-hidden="true" /> : <School size={11} aria-hidden="true" />}
      {origen}
    </span>
  );
}

/** Códigos OA del material (catálogo) o, si no tiene, los del banco anterior. */
export function oaChips(m: Rec, data: BancoData): { id: string; code: string }[] {
  const ids = arr(m.oas);
  if (ids.length) return ids.map((id) => ({ id, code: data.index?.oa.get(id)?.codigo ?? id }));
  return arr(m.oas_legacy).map((c) => ({ id: '', code: c }));
}

/** «Curso · Asignatura» del material para la cabecera de la planificación. */
export const courseLine = (m: Rec, data: BancoData) => [data.labels.curso(cursoKey(m)), data.labels.asig(boardAsigKey(m))].filter(Boolean).join(' · ');

/** Agrega o quita de Mi planificación avisando con un mensaje breve. */
export function usePlanToggle(data: BancoData): (m: Rec) => void {
  const plan = usePlan();
  const { toast } = useApp();
  return (m) => (plan.toggle(m, courseLine(m, data)) ? toast(`Agregado a Mi planificación (${tipoOf(m)})`, 'ok') : toast('Quitado de Mi planificación', 'info'));
}

export function MaterialCard({ material, versions, data, onPreview, onRelocate, onClickOa, showCourse = false }: { material: Rec; versions: Rec[]; data: BancoData; onPreview: (m: Rec, versions: Rec[]) => void; onRelocate?: ((m: Rec) => void) | undefined; onClickOa?: (oaId: string) => void; showCourse?: boolean }) {
  const plan = usePlan();
  const togglePlan = usePlanToggle(data);
  const list = versions.length > 1 ? versions : [material];
  const [selected, setSelected] = useState(material.id);
  const active = list.find((v) => v.id === selected) ?? material;
  const planned = plan.has(active.id);
  const info = data.versions.get(active.id);
  const multi = list.length > 1;
  const years = info && info.years.length > 1 ? info.years.join(' / ') : s(active.anio);
  const k = fileKind(active);
  const links = driveUrls(active);
  const oas = oaChips(active, data);
  const unit = splitAsig(boardAsigKey(active)).eje ? `Unidad ${unitKey(active).replace(/^[a-z]+-/, '')}` : data.unitOf(active);
  return (
    <article className={`mt-card ${planned ? 'planned' : ''}`} aria-label={s(active.name)}>
      <div className="mt-card-body">
        <div className="mt-card-top">
          <div className="mt-badges">
            <FileBadge m={active} />
            <span className="mt-badge navy">{tipoOf(active)}</span>
            <SourceBadge m={active} />
            {multi ? (
              <span className="mt-badge versions" title={`Este material tiene ${list.length} versiones agrupadas (${years}). Use los botones de abajo para cambiar de versión.`}>
                <Layers size={11} aria-hidden="true" /> {list.length} versiones · {years}
              </span>
            ) : null}
          </div>
          <span className="mt-year">{s(active.anio)}</span>
        </div>
        <div>
          <div className="mt-title">{s(active.name) || 'Sin nombre'}</div>
          {showCourse ? <div className="mt-sub">{[courseLine(active, data), unit].filter(Boolean).join(' · ')}</div> : null}
        </div>
        {multi ? (
          <div className="mt-versions" role="group" aria-label="Seleccionar versión del material">
            <span className="mt-versions-label">Versiones:</span>
            {list.map((v, i) => (
              <button key={v.id} className={`mt-vpill ${v.id === active.id ? 'active' : ''}`} onClick={() => setSelected(v.id)} aria-pressed={v.id === active.id} title={s(v.name)}>
                {data.versions.get(v.id)?.tag ?? s(v.anio)}
                {i === 0 ? ' ★' : ''}
              </button>
            ))}
          </div>
        ) : null}
        {active.extracto ? (
          <div className="mt-excerpt" title={s(active.extracto)}>
            {s(active.extracto)}
          </div>
        ) : null}
        <div className="mt-chips">
          {oas.length ? (
            oas.map((o) =>
              o.id && onClickOa ? (
                <button key={o.code} className="mt-badge ok mono" onClick={() => onClickOa(o.id)} title={`Filtrar por ${o.code}`}>
                  {o.code}
                </button>
              ) : (
                <span key={o.code} className="mt-badge ok mono">
                  {o.code}
                </span>
              ),
            )
          ) : (
            <span className="mt-badge neutral">Sin OA etiquetado</span>
          )}
          {!showCourse && unit ? <span className="mt-badge neutral">{unit}</span> : null}
        </div>
      </div>
      <div className="mt-actions">
        <button className="mt-btn sm primary" onClick={() => onPreview(active, list)} title="Ver vista previa del documento aquí mismo">
          <Eye size={13} aria-hidden="true" /> Vista previa
        </button>
        {links ? (
          <a className="mt-btn sm" href={links.open} target="_blank" rel="noopener noreferrer" title={k === 'doc' ? 'Abrir documento completo en Google Docs (todas las páginas)' : 'Abrir archivo completo en Google Drive'}>
            <ExternalLink size={12} aria-hidden="true" /> {OPEN_SHORT[k]}
          </a>
        ) : null}
        {onRelocate ? (
          <button className="mt-btn sm" onClick={() => onRelocate(active)} title="Marcar que no corresponde aquí o reubicar en otro curso, asignatura o unidad">
            <ArrowRightLeft size={12} aria-hidden="true" /> Reubicar
          </button>
        ) : null}
        <button className={`mt-btn sm push ${planned ? 'ok' : ''}`} onClick={() => togglePlan(active)} aria-pressed={planned} title={planned ? 'Quitar de Mi planificación' : 'Agregar a Mi planificación de clase'}>
          {planned ? <BookmarkCheck size={13} aria-hidden="true" /> : <BookmarkPlus size={13} aria-hidden="true" />}
          {planned ? 'En mi clase' : 'Planificar'}
        </button>
      </div>
    </article>
  );
}
