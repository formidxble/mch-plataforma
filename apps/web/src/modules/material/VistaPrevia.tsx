/**
 * Vista previa del material: visor de Drive o Google Docs (todas las páginas, modo editor o visor Drive),
 * encabezado interno validado, OA MINEDUC vinculados y acciones (reubicar, agregar a mi clase, abrir, descargar).
 */
import { ArrowRightLeft, BookmarkCheck, BookmarkPlus, Copy, Download, ExternalLink, FolderOpen, Layers, Printer } from 'lucide-react';
import { useState } from 'react';
import { fileKind } from '../../lib/banco';
import { boardAsigKey, cursoKey, driveUrls, OPEN_LONG } from '../../lib/bancoCiclos';
import { canAny } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import { downloadBase64 } from '../../ui/kit';
import { MtDialog, useCopy, type BancoData } from './bancoComun';
import { openCopiasWith } from './Copias';
import { courseLine, usePlanToggle } from './MaterialCard';
import { usePlan } from './usePlan';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

type Viewer = 'docs' | 'docs-edit' | 'drive';

/** Los archivos subidos a la plataforma se descargan por la API; los del banco anterior, desde Drive. */
const viaApi = (m: Rec) => Boolean(m.drive_id) && m.status !== 'cuarentena' && m.source !== 'banco_anterior';

export function VistaPrevia({ material, versions, data, onClose, onRelocate }: { material: Rec; versions?: Rec[]; data: BancoData; onClose: () => void; onRelocate?: ((m: Rec) => void) | undefined }) {
  const { user, call, run } = useApp();
  const [m, setM] = useState(material);
  const k = fileKind(m);
  const isWord = k === 'doc';
  const [viewer, setViewer] = useState<Viewer>(isWord ? 'docs' : 'drive');
  const plan = usePlan();
  const togglePlan = usePlanToggle(data);
  const copy = useCopy();
  const planned = plan.has(m.id);
  const links = driveUrls(m);
  const list = versions && versions.length > 1 ? versions : null;
  const info = data.versions.get(m.id);
  const curso = data.labels.curso(cursoKey(m));
  const asig = data.labels.asig(boardAsigKey(m));
  const unit = data.unitOf(m);
  const openLabel = OPEN_LONG[k];
  const src = !links ? '' : isWord && viewer === 'docs' && links.docsPreview ? links.docsPreview : isWord && viewer === 'docs-edit' && links.docsEdit ? links.docsEdit : links.drivePreview;
  const linked = arr(m.oas).map((id) => ({ id, oa: data.index?.oa.get(id) }));
  const legacy = linked.length ? [] : arr(m.oas_legacy);

  const pick = (v: Rec) => {
    setM(v);
    setViewer(fileKind(v) === 'doc' ? 'docs' : 'drive');
  };
  const download = async () => {
    const res = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_MATERIAL', 'files.get', { id: m.id }));
    if (res) downloadBase64(res.name, res.mimeType, res.dataBase64);
  };

  return (
    <MtDialog
      label="Vista previa del material"
      className="mt-preview"
      onClose={onClose}
      head={
        <>
          <div className="mt-preview-title">
            <div className="mt-badges">
              {m.legacy_id ? <span className="mt-badge navy mono">{s(m.legacy_id)}</span> : null}
              {curso ? <span className="mt-badge neutral">{curso}</span> : null}
              {asig ? <span className="mt-badge neutral">{asig}</span> : null}
              {unit ? <span className="mt-badge neutral">{unit}</span> : null}
              {list && info ? (
                <span className="mt-badge versions">
                  <Layers size={11} aria-hidden="true" /> {list.length} versiones ({info.years.join(' / ')})
                </span>
              ) : null}
            </div>
            <h2>{s(m.name) || 'Material'}</h2>
            {list ? (
              <div className="mt-versions inline">
                <span className="mt-versions-label">Cambiar versión:</span>
                {list.map((v, i) => (
                  <button key={v.id} className={`mt-vpill ${v.id === m.id ? 'active' : ''}`} onClick={() => pick(v)} aria-pressed={v.id === m.id} title={s(v.name)}>
                    {data.versions.get(v.id)?.tag ?? s(v.anio)}
                    {i === 0 ? ' ★' : ''}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <div className="mt-preview-actions">
            {onRelocate ? (
              <button className="mt-btn sm" onClick={() => (onClose(), onRelocate(m))} title="Marcar que no corresponde aquí o reubicar en otra carpeta">
                <ArrowRightLeft size={13} aria-hidden="true" /> No corresponde / Reubicar
              </button>
            ) : null}
            {m.status === 'activo' || !m.status ? (
              <button className={`mt-btn sm ${planned ? 'ok' : 'primary'}`} onClick={() => togglePlan(m)} aria-pressed={planned}>
                {planned ? <BookmarkCheck size={14} aria-hidden="true" /> : <BookmarkPlus size={14} aria-hidden="true" />}
                {planned ? 'En mi planificación' : 'Agregar a mi clase'}
              </button>
            ) : null}
            {links ? (
              <a className="mt-btn sm" href={links.open} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={13} aria-hidden="true" /> {openLabel}
              </a>
            ) : null}
            {links && viaApi(m) ? (
              <button className="mt-btn sm" onClick={() => void download()} title="Descargar archivo original completo">
                <Download size={13} aria-hidden="true" /> Descargar
              </button>
            ) : links ? (
              <a className="mt-btn sm" href={links.download} target="_blank" rel="noopener noreferrer" title="Descargar archivo original completo">
                <Download size={13} aria-hidden="true" /> Descargar
              </a>
            ) : null}
          </div>
        </>
      }
    >
      <div className="mt-preview-body">
        <div className="mt-preview-frame">
          {isWord && links ? (
            <div className="mt-viewer-bar">
              <div className="mt-viewer-tabs" role="tablist" aria-label="Modo de visualización del documento Word">
                {(
                  [
                    ['docs', 'Google Docs (todas las páginas)'],
                    ['docs-edit', 'Modo editor'],
                    ['drive', 'Visor Drive'],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} role="tab" aria-selected={viewer === id} className={`mt-viewer-tab ${viewer === id ? 'active' : ''}`} onClick={() => setViewer(id)}>
                    {label}
                  </button>
                ))}
              </div>
              <span className="mt-viewer-hint">Documento íntegro en Drive · cambia de visor si tu navegador restringe cookies</span>
            </div>
          ) : null}
          {links ? (
            <iframe key={`${m.id}-${viewer}`} src={src} title={`Vista previa de ${s(m.name)}`} allow="autoplay" referrerPolicy="no-referrer" />
          ) : (
            <div className="mt-noframe">{m.status === 'cuarentena' ? 'El material está en cuarentena: no se muestra.' : 'Este material no tiene archivo en Drive.'}</div>
          )}
          {links ? (
            <div className="mt-frame-foot">
              <span>
                {isWord ? (
                  <>
                    Si ves solo la primera página o pide acceso por cookies de terceros, abre con{' '}
                    <a href={links.open} target="_blank" rel="noopener noreferrer">
                      {openLabel}
                    </a>{' '}
                    o{' '}
                    <a href={links.download} target="_blank" rel="noopener noreferrer">
                      descarga el .docx completo
                    </a>
                    .
                  </>
                ) : (
                  <>
                    Si tu cuenta institucional no tiene sesión activa en este navegador, usa <strong>{openLabel}</strong>.
                  </>
                )}
              </span>
              {links.folder ? (
                <a href={links.folder} target="_blank" rel="noopener noreferrer" className="mt-folder-link">
                  <FolderOpen size={12} aria-hidden="true" /> Ir a la carpeta
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="mt-preview-meta">
          <div>
            <div className="mt-step">Encabezado interno validado</div>
            <div className="mt-excerpt full">{s(m.extracto) || 'Documento visual o escaneado sin extracto de texto.'}</div>
          </div>
          <div>
            <div className="mt-step">Objetivos de Aprendizaje MINEDUC vinculados</div>
            {linked.length ? (
              <div className="mt-oa-linked">
                {linked.map(({ id, oa }) => (
                  <div key={id} className="mt-oa-card">
                    <div className="mt-oa-card-head">
                      <strong className="mono">
                        {oa?.codigo ?? id}
                        {oa?.eje ? ` · ${oa.eje}` : ''}
                      </strong>
                      {oa ? (
                        <button className="mt-btn xs" onClick={() => copy(`${oa.codigo}: ${oa.descripcion}`, `${oa.codigo} copiado`)}>
                          <Copy size={11} aria-hidden="true" /> Copiar
                        </button>
                      ) : null}
                    </div>
                    <div>{oa?.descripcion ?? 'Objetivo oficial del Programa de Estudio MINEDUC.'}</div>
                  </div>
                ))}
              </div>
            ) : legacy.length ? (
              <p className="mt-muted">OA declarados en el archivo: {legacy.join(', ')}.</p>
            ) : (
              <p className="mt-muted">Este archivo no trae un código de OA explícito en su encabezado. Puedes revisar los OA de {unit || 'la unidad'} en el panel del banco.</p>
            )}
          </div>
          <div className="mt-preview-foot">
            {(m.status === 'activo' || !m.status) && canAny(user, ['material.plan_edit', 'material.copies']) ? (
              <button className="mt-btn" onClick={() => (onClose(), openCopiasWith([m.id]))}>
                <Printer size={13} aria-hidden="true" /> Solicitar copias
              </button>
            ) : null}
            {links ? (
              <button className="mt-btn" onClick={() => copy(`${s(m.name)} (${[courseLine(m, data), unit].filter(Boolean).join(' · ')})\n${links.open}`, 'Enlace copiado para compartir')}>
                <Copy size={13} aria-hidden="true" /> Copiar enlace para Classroom / colegas
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </MtDialog>
  );
}
