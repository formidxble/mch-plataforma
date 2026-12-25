/**
 * Buscador global del banco: texto libre (tema, OA, encabezado, curso o tipo), curso, asignatura, tipo y más
 * filtros, en tarjetas o tabla, con las versiones agrupadas y páginas. Desde aquí se aporta material nuevo.
 */
import { ArrowRightLeft, BookmarkCheck, BookmarkPlus, ExternalLink, Eye, LayoutGrid, Layers, List, Search, SlidersHorizontal, Upload } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { fileKind } from '../../lib/banco';
import { boardAsigKey, CICLOS, cicloOf, courseOptions, cursoKey, driveUrls, EMPTY_BOARD_FILTERS, filterBoard, groupForDisplay, isExternal, origenOf, tipoOf, unitKey, type BoardFilters } from '../../lib/bancoCiclos';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import { Status } from '../../ui/kit';
import { MtHead, useBanco } from './bancoComun';
import { CardGrid } from './BancoCiclo';
import { FileBadge, oaChips, SourceBadge, usePlanToggle } from './MaterialCard';
import { ReubicarModal } from './ReubicarModal';
import { AportarMaterial } from './AportarMaterial';
import { usePlan } from './usePlan';
import { VistaPrevia } from './VistaPrevia';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const fmt = (n: number) => n.toLocaleString('es-CL');
const STATUS_LABEL: Record<string, string> = { pendiente: 'Por revisar', archivado: 'Archivado', cuarentena: 'Cuarentena' };

export function Buscador() {
  const { user } = useApp();
  const data = useBanco();
  const { pub, labels } = data;
  const curator = can(user, 'material.relocate');
  const canPropose = can(user, 'material.plan_edit') || curator;
  const plan = usePlan();
  const togglePlan = usePlanToggle(data);
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [f, setF] = useState<BoardFilters>({ ...EMPTY_BOARD_FILTERS });
  const [ciclo, setCiclo] = useState('');
  const [curso, setCurso] = useState('');
  const [asig, setAsig] = useState('');
  const [unidad, setUnidad] = useState('');
  const [mine, setMine] = useState(false);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<{ m: Rec; versions: Rec[] } | null>(null);
  const [relocating, setRelocating] = useState<Rec | null>(null);
  const [uploading, setUploading] = useState(false);
  const q = useDeferredValue(f.q);
  const pageSize = view === 'cards' ? 24 : 35;

  const base = useMemo(() => (mine ? data.all.filter((m) => m.author_id === user.id) : pub), [mine, data.all, pub, user.id]);
  const cursoOpts = useMemo(() => courseOptions(base, ciclo, labels), [base, ciclo, labels]);
  const asigOpts = useMemo(() => [...new Set(base.filter((m) => (!ciclo || cicloOf(m) === ciclo) && (!curso || cursoKey(m) === curso)).map(boardAsigKey).filter(Boolean))].map((k) => ({ key: k, label: labels.asig(k) })).sort((a, b) => a.label.localeCompare(b.label, 'es')), [base, ciclo, curso, labels]);
  const tipoOpts = useMemo(() => [...new Set(base.map(tipoOf))].sort((a, b) => a.localeCompare(b, 'es')), [base]);
  const origenCounts = useMemo(() => {
    const n = new Map<string, number>();
    for (const m of base) n.set(origenOf(m), (n.get(origenOf(m)) ?? 0) + 1);
    return n;
  }, [base]);
  const extTotal = [...origenCounts.entries()].filter(([o]) => isExternal(o)).reduce((a, [, n]) => a + n, 0);

  const scoped = useMemo(() => base.filter((m) => (!ciclo || cicloOf(m) === ciclo) && (!curso || cursoKey(m) === curso) && (!asig || boardAsigKey(m) === asig) && (!unidad || unitKey(m) === unidad || data.unitOf(m) === unidad)), [base, ciclo, curso, asig, unidad, data]);
  const filtered = useMemo(() => filterBoard(scoped, { ...f, q }, data.versions, data.text), [scoped, f, q, data]);
  const grouped = useMemo(() => groupForDisplay(filtered, data.versions, data.byId, f.agrupar), [filtered, data, f.agrupar]);
  const multi = grouped.filter((g) => g.versions.length > 1).length;
  const pages = Math.max(1, Math.ceil(grouped.length / pageSize));
  const cur = Math.min(page, pages);
  const items = grouped.slice((cur - 1) * pageSize, cur * pageSize);
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <section className="mt-page" aria-label="Buscador global del banco">
      <MtHead
        title={`Buscador Rápido (${fmt(pub.length)} recursos)`}
        subtitle={
          <>
            Busca por tema, OA (ej. <span className="mono">OA 3</span>), contenido del encabezado, curso o tipo de evaluación en todo el colegio.
          </>
        }
        actions={
          <>
            {canPropose ? (
              <button className="mt-btn sm" onClick={() => setUploading(true)}>
                <Upload size={13} aria-hidden="true" /> Aportar material
              </button>
            ) : null}
            <div className="mt-seg" role="group" aria-label="Vista">
              <button className={view === 'cards' ? 'active' : ''} onClick={() => reset(() => setView('cards'))} aria-pressed={view === 'cards'}>
                <LayoutGrid size={14} aria-hidden="true" /> Tarjetas
              </button>
              <button className={view === 'table' ? 'active' : ''} onClick={() => reset(() => setView('table'))} aria-pressed={view === 'table'}>
                <List size={14} aria-hidden="true" /> Tabla
              </button>
            </div>
          </>
        }
      />
      <Status loading={data.t.loading && !pub.length} error={data.t.error} onRetry={() => void data.t.refresh()} />
      <div className="mt-panel mt-search-panel">
        <div className="mt-search-row">
          <label className="mt-search big">
            <Search size={15} aria-hidden="true" />
            <input type="search" placeholder="Ej. fracciones, fotosíntesis, comprensión lectora, OA 4, rúbrica..." value={f.q} onChange={(e) => reset(() => setF((x) => ({ ...x, q: e.target.value })))} aria-label="Buscar material" />
          </label>
          <select value={curso} onChange={(e) => reset(() => (setCurso(e.target.value), setAsig('')))} aria-label="Curso">
            <option value="">Curso: Todos</option>
            {cursoOpts.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <select className="w-asig" value={asig} onChange={(e) => reset(() => setAsig(e.target.value))} aria-label="Asignatura">
            <option value="">Asignatura: Todas</option>
            {asigOpts.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
          <select value={f.tipo} onChange={(e) => reset(() => setF((x) => ({ ...x, tipo: e.target.value })))} aria-label="Tipo">
            <option value="">Tipo: Todos</option>
            {tipoOpts.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <button className={`mt-btn sm ${more ? 'primary' : ''}`} onClick={() => setMore((v) => !v)} aria-expanded={more}>
            <SlidersHorizontal size={13} aria-hidden="true" /> Más filtros
          </button>
        </div>
        {more ? (
          <div className="mt-drawer-grid more">
            <select value={ciclo} onChange={(e) => reset(() => (setCiclo(e.target.value), setCurso(''), setAsig('')))} aria-label="Ciclo">
              <option value="">Ciclo: Todos</option>
              {CICLOS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id}
                </option>
              ))}
            </select>
            <select value={unidad} onChange={(e) => reset(() => setUnidad(e.target.value))} aria-label="Unidad">
              <option value="">Unidad: Todas</option>
              {['1', '2', '3', '4'].map((u) => (
                <option key={u} value={u}>
                  Unidad {u}
                </option>
              ))}
              <option value="Transversal">Transversal</option>
            </select>
            <select value={f.origen} onChange={(e) => reset(() => setF((x) => ({ ...x, origen: e.target.value })))} aria-label="Filtrar por origen del material">
              <option value="">Origen: Todos</option>
              <option value="Docentes Colegio">Docentes Colegio ({fmt(origenCounts.get('Docentes Colegio') ?? 0)})</option>
              <option value="__EXT__">Solo Externos ({fmt(extTotal)})</option>
              {[...origenCounts.entries()]
                .filter(([o]) => isExternal(o))
                .sort((a, b) => b[1] - a[1])
                .map(([o, n]) => (
                  <option key={o} value={o}>
                    ↳ {o} ({n})
                  </option>
                ))}
            </select>
            <select value={f.anio} onChange={(e) => reset(() => setF((x) => ({ ...x, anio: e.target.value })))} aria-label="Año o versiones">
              <option value="">Año / Versiones: Todos</option>
              <option value="2026">Solo 2026</option>
              <option value="2025">Solo 2025</option>
              <option value="__CROSS__">Versiones 2025 + 2026</option>
              <option value="__MULTI__">Todos con varias versiones</option>
            </select>
            <label className="mt-check">
              <input type="checkbox" checked={f.agrupar} onChange={(e) => reset(() => setF((x) => ({ ...x, agrupar: e.target.checked })))} /> Agrupar versiones
            </label>
            {canPropose ? (
              <label className="mt-check">
                <input type="checkbox" checked={mine} onChange={(e) => reset(() => setMine(e.target.checked))} /> Solo mis aportes
              </label>
            ) : null}
          </div>
        ) : null}
        <div className="mt-summary tabular">
          <strong>{fmt(grouped.length)}</strong> {f.agrupar ? 'materiales únicos' : 'archivos'} encontrados
          {f.agrupar && filtered.length > grouped.length ? (
            <>
              {' '}
              (<strong>{fmt(multi)}</strong> con múltiples versiones · {fmt(filtered.length)} archivos totales)
            </>
          ) : null}{' '}
          · Página {cur} de {pages}
        </div>
      </div>

      {view === 'cards' ? (
        <CardGrid groups={items} data={data} onPreview={(m, versions) => setPreview({ m, versions })} onRelocate={curator ? setRelocating : undefined} showCourse />
      ) : (
        <div className="mt-panel mt-table-wrap">
          <table className="mt-table">
            <thead>
              <tr>
                <th>Archivo y encabezado</th>
                <th>Curso / Asignatura</th>
                <th>Unidad / OA</th>
                <th>Tipo / Origen / Año</th>
                <th className="right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {items.map(({ primary: m, versions }) => {
                const links = driveUrls(m);
                const planned = plan.has(m.id);
                const info = data.versions.get(m.id);
                return (
                  <tr key={m.id}>
                    <td>
                      <div className="mt-badges">
                        <FileBadge m={m} />
                        <strong className="mt-title sm">{s(m.name)}</strong>
                        {versions.length > 1 && info ? (
                          <span className="mt-badge versions">
                            <Layers size={11} aria-hidden="true" /> {versions.length} versiones ({info.years.join(' / ')})
                          </span>
                        ) : null}
                        {STATUS_LABEL[s(m.status)] ? <span className="mt-badge warn">{STATUS_LABEL[s(m.status)]}</span> : null}
                      </div>
                      {versions.length > 1 ? (
                        <div className="mt-versions inline">
                          {versions.map((v) => (
                            <button key={v.id} className={`mt-vpill ${v.id === m.id ? 'active' : ''}`} onClick={() => setPreview({ m: v, versions })} title={`Abrir vista previa de ${s(v.name)}`}>
                              {data.versions.get(v.id)?.tag ?? s(v.anio)}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      {m.extracto ? <div className="mt-muted small">{s(m.extracto).slice(0, 125)}</div> : null}
                    </td>
                    <td>
                      <strong>{labels.curso(cursoKey(m))}</strong>
                      <div className="mt-muted small">{labels.asig(boardAsigKey(m))}</div>
                    </td>
                    <td>
                      <div className="mt-chips">
                        {data.unitOf(m) ? <span className="mt-badge neutral">{data.unitOf(m)}</span> : null}
                        {oaChips(m, data).map((o) => (
                          <span key={o.code} className="mt-badge ok mono">
                            {o.code}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      <div className="mt-chips">
                        <span className="mt-badge navy">{tipoOf(m)}</span>
                        <SourceBadge m={m} />
                      </div>
                      <div className="mt-muted small mono">{s(m.anio)}</div>
                    </td>
                    <td>
                      <div className="mt-row-actions">
                        <button className="mt-btn sm primary" onClick={() => setPreview({ m, versions })}>
                          <Eye size={12} aria-hidden="true" /> Ver
                        </button>
                        {curator ? (
                          <button className="mt-btn sm" onClick={() => setRelocating(m)} title="Reubicar o marcar que no corresponde" aria-label={`Reubicar ${s(m.name)}`}>
                            <ArrowRightLeft size={12} aria-hidden="true" />
                          </button>
                        ) : null}
                        {links ? (
                          <a className="mt-btn sm" href={links.open} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${s(m.name)} (${fileKind(m) === 'doc' ? 'Docs' : 'Drive'})`}>
                            <ExternalLink size={12} aria-hidden="true" />
                          </a>
                        ) : null}
                        <button className={`mt-btn sm ${planned ? 'ok' : ''}`} onClick={() => togglePlan(m)} aria-pressed={planned} aria-label={planned ? 'Quitar de Mi planificación' : 'Agregar a Mi planificación'}>
                          {planned ? <BookmarkCheck size={12} aria-hidden="true" /> : <BookmarkPlus size={12} aria-hidden="true" />}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!items.length ? <p className="mt-muted center">No hay material con esos filtros.</p> : null}
        </div>
      )}
      {view === 'cards' && !items.length && pub.length ? <div className="mt-panel mt-empty">No hay material con esos filtros.</div> : null}

      {pages > 1 ? (
        <div className="mt-pager">
          <button className="mt-btn" disabled={cur <= 1} onClick={() => setPage(cur - 1)}>
            Anterior
          </button>
          <span className="tabular">
            {cur} / {pages}
          </span>
          <button className="mt-btn" disabled={cur >= pages} onClick={() => setPage(cur + 1)}>
            Siguiente
          </button>
        </div>
      ) : null}

      {preview ? <VistaPrevia material={preview.m} versions={preview.versions} data={data} onClose={() => setPreview(null)} onRelocate={curator ? setRelocating : undefined} /> : null}
      {relocating ? <ReubicarModal material={relocating} data={data} onClose={() => setRelocating(null)} /> : null}
      {uploading ? <AportarMaterial index={data.index} onClose={() => setUploading(false)} /> : null}
    </section>
  );
}
