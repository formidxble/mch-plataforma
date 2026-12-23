/** Banco de material: búsqueda visual en tarjetas, vista previa en Drive, cesta de clase, aportes y revisión UTP. */
import { Download, Eye, ExternalLink, File, FileImage, FileSpreadsheet, FileText, LayoutGrid, List, Presentation, Printer, ShoppingBasket, type LucideIcon } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { displayName, driveLinks, EMPTY_FILTERS, FILE_KIND_LABEL, fileKind, filterMaterials, kindName, MATERIAL_KINDS, oaCode, searchText, sortMaterials, curriculumLabels, type BancoFilters, type FileKind } from '../../lib/banco';
import { can, canAny } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, downloadBase64, Empty, fileToBase64, MAX_UPLOAD_BYTES, Modal, Page, Select, Status, Table, Tabs, TextArea, TextInput } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { openCopiasWith } from './Copias';
import { CurriculoFields, OaPicker } from './CurriculoFields';
import { useBasket } from './useBasket';
import { useCatalog, type CatalogIndex } from './useCatalog';

const PAGE = 60;

/** Filtros con que abrir el banco desde otra página (p. ej. «Ver material» de un OA en Cobertura). */
let pendingFilters: Partial<BancoFilters> | null = null;
export function openBancoWith(f: Partial<BancoFilters>): void {
  pendingFilters = f;
  navigate('/banco');
}
const STATUS_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = { activo: 'ok', pendiente: 'warn', archivado: 'neutral', cuarentena: 'danger' };
const STATUS_LABEL: Record<string, string> = { activo: 'Publicado', pendiente: 'Por revisar', archivado: 'Archivado', cuarentena: 'Cuarentena' };
const FILE_ICON: Record<FileKind, LucideIcon> = { pdf: FileText, doc: FileText, ppt: Presentation, xls: FileSpreadsheet, img: FileImage, file: File };

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
/** Solo los archivos subidos a la plataforma se descargan por la API; los del banco anterior se abren en Drive. */
const downloadable = (m: Rec) => Boolean(m.drive_id) && m.status !== 'cuarentena' && m.source !== 'banco_anterior';

export function FileTile({ m }: { m: Rec }) {
  const k = fileKind(m);
  const Icon = FILE_ICON[k];
  return (
    <span className={`file-tile f-${k}`} title={FILE_KIND_LABEL[k]}>
      <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

function OaCodes({ m, index, max = 4 }: { m: Rec; index: CatalogIndex | null; max?: number }) {
  const ids = arr(m.oas);
  const legacy = ids.length ? [] : arr(m.oas_legacy);
  const codes = [...ids.map((id) => oaCode(id, index?.cat ?? null)), ...legacy];
  if (!codes.length) return null;
  return (
    <span className="mat-oas">
      {codes.slice(0, max).map((c) => (
        <span key={c} className="oa-code">
          {c}
        </span>
      ))}
      {codes.length > max ? <span className="muted small">+{codes.length - max}</span> : null}
    </span>
  );
}

export function Banco() {
  const { user, call, run } = useApp();
  const t = useTables(['materials']);
  const core = useTables(['users']);
  const { index } = useCatalog();
  const basket = useBasket();
  const users = byId(core.data.users ?? []);
  const curator = can(user, 'material.relocate');
  const canPropose = can(user, 'material.plan_edit') || curator;
  const [tab, setTab] = useState('banco');
  const [f, setF] = useState<BancoFilters>(() => {
    const init = { ...EMPTY_FILTERS, ...(pendingFilters ?? {}) };
    pendingFilters = null;
    return init;
  });
  const [view, setView] = useState<'tarjetas' | 'lista'>('tarjetas');
  const [shown, setShown] = useState(PAGE);
  const [uploading, setUploading] = useState(false);
  const [relocating, setRelocating] = useState<Rec | null>(null);
  const [preview, setPreview] = useState<Rec | null>(null);
  const [basketOpen, setBasketOpen] = useState(false);
  const q = useDeferredValue(f.q);
  const all = t.data.materials ?? [];
  const cat = index?.cat ?? null;

  const texts = useMemo(() => new Map(all.map((m) => [m.id, searchText(m, cat)])), [all, cat]);
  const inTab = useMemo(
    () => all.filter((m) => (tab === 'banco' ? m.status === 'activo' : tab === 'pendientes' ? m.status === 'pendiente' : tab === 'mios' ? m.author_id === user.id : m.status === 'archivado' || m.status === 'cuarentena')),
    [all, tab, user.id],
  );
  const filtered = useMemo(() => sortMaterials(filterMaterials(inTab, { ...f, q }, cat, (m) => texts.get(m.id) ?? '')), [inTab, f, q, cat, texts]);

  const label = (id: string, kind: 'curso' | 'asignatura'): string => (index ? (kind === 'curso' ? index.cursoName(id) : index.asigName(id)) : id);
  const cursoOpts = useMemo(() => {
    const ids = new Set(inTab.map((m) => str(m.curso)).filter(Boolean));
    const order = new Map((cat?.cursos ?? []).map((c, i) => [c.id, i]));
    return [...ids].sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999) || a.localeCompare(b)).map((id) => ({ value: id, label: label(id, 'curso') }));
  }, [inTab, cat, index]);
  const asigOpts = useMemo(() => {
    const ids = new Set(inTab.filter((m) => !f.curso || m.curso === f.curso).map((m) => str(m.asignatura)).filter(Boolean));
    return [...ids].map((id) => ({ value: id, label: label(id, 'asignatura') })).sort((a, b) => a.label.localeCompare(b.label, 'es'));
  }, [inTab, f.curso, index]);
  const unitOpts = useMemo(() => {
    if (!f.curso || !f.asignatura) return [];
    const used = new Set(inTab.filter((m) => m.curso === f.curso && m.asignatura === f.asignatura).map((m) => str(m.unidad)));
    return (index?.unidadesDe(f.curso, f.asignatura) ?? []).filter((u) => used.has(u.value));
  }, [inTab, f.curso, f.asignatura, index]);
  const yearOpts = useMemo(() => [...new Set(inTab.map((m) => String(m.anio ?? '')).filter((y) => /^\d{4}$/.test(y)))].sort().reverse().map((y) => ({ value: y, label: y })), [inTab]);
  const oaName = f.oa ? `${oaCode(f.oa, cat)} · ${label(index?.oa.get(f.oa)?.curso ?? '', 'curso')}` : '';

  const setFilter = (patch: Partial<BancoFilters>) => {
    setF((x) => ({ ...x, ...patch }));
    setShown(PAGE);
  };
  const changeTab = (id: string) => {
    setTab(id);
    setShown(PAGE);
  };
  const active = f.q || f.curso || f.asignatura || f.unidad || f.kind || f.oa || f.anio;
  const pendingCount = all.filter((m) => m.status === 'pendiente').length;
  const visible = filtered.slice(0, shown);

  const download = async (m: Rec) => {
    const res = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_MATERIAL', 'files.get', { id: m.id }));
    if (res) downloadBase64(res.name, res.mimeType, res.dataBase64);
  };

  const tabs = [
    { id: 'banco', label: 'Banco' },
    { id: 'mios', label: 'Mis aportes' },
    ...(curator ? [{ id: 'pendientes', label: `Por revisar (${pendingCount})` }, { id: 'archivo', label: 'Archivo y cuarentena' }] : []),
  ];

  const author = (m: Rec) => (tab !== 'banco' ? <span className="muted small">Aporte de {personName(users.get(str(m.author_id))) || '—'}</span> : null);
  const basketBtn = (m: Rec) =>
    m.status === 'activo' ? (
      <button className={`ghost small ${basket.has(m.id) ? 'in-basket' : ''}`} onClick={() => basket.toggle(m.id)} aria-pressed={basket.has(m.id)} aria-label={`${basket.has(m.id) ? 'Quitar de' : 'Agregar a'} la cesta: ${displayName(m)}`}>
        <ShoppingBasket size={14} aria-hidden="true" /> {basket.has(m.id) ? 'En la cesta' : 'Cesta'}
      </button>
    ) : null;
  const curatorBtn = (m: Rec) =>
    curator ? (
      <button className="ghost small" onClick={() => setRelocating(m)}>
        Mover
      </button>
    ) : null;

  return (
    <Page
      title="Banco de material"
      subtitle={`${inTab.length.toLocaleString('es-CL')} materiales`}
      actions={
        <>
          <button className="ghost" onClick={() => setBasketOpen(true)}>
            <ShoppingBasket size={15} aria-hidden="true" /> Cesta ({basket.ids.length})
          </button>
          {canPropose ? <button onClick={() => setUploading(true)}>Aportar material</button> : null}
        </>
      }
    >
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <Tabs tabs={tabs} value={tab} onChange={changeTab} />
      <div className="row wrap filters">
        <input type="search" placeholder="Buscar por nombre, OA o contenido…" value={f.q} onChange={(e) => setFilter({ q: e.target.value })} aria-label="Buscar material" />
        <Select label="Curso" value={f.curso} onChange={(v) => setFilter({ curso: v, asignatura: '', unidad: '' })} placeholder="Todos" options={cursoOpts} />
        <Select label="Asignatura" value={f.asignatura} onChange={(v) => setFilter({ asignatura: v, unidad: '' })} placeholder="Todas" options={asigOpts} />
        {unitOpts.length ? <Select label="Unidad" value={f.unidad} onChange={(v) => setFilter({ unidad: v })} placeholder="Todas" options={unitOpts} /> : null}
        <Select label="Tipo" value={f.kind} onChange={(v) => setFilter({ kind: v })} placeholder="Todos" options={MATERIAL_KINDS} />
        {yearOpts.length > 1 ? <Select label="Año" value={f.anio} onChange={(v) => setFilter({ anio: v })} placeholder="Todos" options={yearOpts} /> : null}
      </div>
      <div className="row between banco-bar">
        <span className="muted small">
          {filtered.length.toLocaleString('es-CL')} resultado{filtered.length === 1 ? '' : 's'}
          {f.oa ? (
            <>
              {' '}
              · <span className="oa-code">{oaName}</span>
            </>
          ) : null}
          {active ? (
            <button className="link small" onClick={() => setFilter(EMPTY_FILTERS)}>
              Limpiar filtros
            </button>
          ) : null}
        </span>
        <span className="seg-buttons" role="group" aria-label="Vista">
          <button className={`seg-btn ${view === 'tarjetas' ? 'on' : ''}`} onClick={() => setView('tarjetas')} aria-pressed={view === 'tarjetas'} aria-label="Ver como tarjetas">
            <LayoutGrid size={15} aria-hidden="true" />
          </button>
          <button className={`seg-btn ${view === 'lista' ? 'on' : ''}`} onClick={() => setView('lista')} aria-pressed={view === 'lista'} aria-label="Ver como lista">
            <List size={15} aria-hidden="true" />
          </button>
        </span>
      </div>

      {view === 'tarjetas' ? (
        filtered.length === 0 ? (
          <Empty>No hay material con esos filtros.</Empty>
        ) : (
          <div className="mat-grid">
            {visible.map((m) => {
              const l = curriculumLabels(m, cat);
              return (
                <article key={m.id} className="mat-card" aria-label={displayName(m)}>
                  <div className="mat-head">
                    <FileTile m={m} />
                    <span className="mat-kind">{kindName(m.kind)}</span>
                    {m.anio ? <span className="muted small">{String(m.anio)}</span> : null}
                    {tab !== 'banco' ? <Badge tone={STATUS_TONE[str(m.status)] ?? 'neutral'}>{STATUS_LABEL[str(m.status)] ?? str(m.status)}</Badge> : null}
                  </div>
                  <button className="mat-title" onClick={() => setPreview(m)} title={str(m.name)}>
                    {displayName(m) || 'Sin nombre'}
                  </button>
                  <span className="mat-meta">{[l.curso, l.asignatura].filter(Boolean).join(' · ') || 'Sin curso asignado'}</span>
                  {l.unidad ? <span className="muted small">{l.unidad}</span> : null}
                  <OaCodes m={m} index={index} />
                  {author(m)}
                  <div className="mat-actions">
                    <button className="ghost small" onClick={() => setPreview(m)}>
                      <Eye size={14} aria-hidden="true" /> Vista previa
                    </button>
                    {basketBtn(m)}
                    {curatorBtn(m)}
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : (
        <Table
          head={['Material', 'Curso', 'Asignatura', 'Unidad', 'Tipo', '']}
          empty="No hay material con esos filtros."
          rows={visible.map((m) => {
            const l = curriculumLabels(m, cat);
            return [
              <span className="mat-row">
                <FileTile m={m} />
                <span>
                  <button className="link" onClick={() => setPreview(m)}>
                    {displayName(m) || 'Sin nombre'}
                  </button>
                  <OaCodes m={m} index={index} max={6} />
                  {author(m)}
                </span>
              </span>,
              l.curso,
              l.asignatura,
              l.unidad,
              tab === 'banco' ? kindName(m.kind) : <Badge tone={STATUS_TONE[str(m.status)] ?? 'neutral'}>{STATUS_LABEL[str(m.status)] ?? str(m.status)}</Badge>,
              <div className="row">
                {basketBtn(m)}
                {curatorBtn(m)}
              </div>,
            ];
          })}
        />
      )}
      {filtered.length > shown ? (
        <div className="more-row">
          <button className="ghost" onClick={() => setShown((n) => n + PAGE)}>
            Mostrar más ({(filtered.length - shown).toLocaleString('es-CL')} restantes)
          </button>
        </div>
      ) : null}

      {preview ? <PreviewModal material={preview} index={index} onClose={() => setPreview(null)} onDownload={downloadable(preview) ? () => void download(preview) : undefined} /> : null}
      {basketOpen ? <BasketModal all={all} index={index} onClose={() => setBasketOpen(false)} onPreview={(m) => (setBasketOpen(false), setPreview(m))} /> : null}
      {uploading ? <UploadForm index={index} onClose={() => setUploading(false)} /> : null}
      {relocating ? <Relocate material={relocating} onClose={() => setRelocating(null)} /> : null}
    </Page>
  );
}

/** Vista previa del archivo en Drive (se abre con la cuenta institucional del usuario) y su ficha curricular. */
export function PreviewModal({ material: m, index, onClose, onDownload }: { material: Rec; index: CatalogIndex | null; onClose: () => void; onDownload?: (() => void) | undefined }) {
  const { user } = useApp();
  const basket = useBasket();
  const links = m.status === 'cuarentena' ? null : driveLinks(m);
  const l = curriculumLabels(m, index?.cat ?? null);
  const oas = arr(m.oas);
  return (
    <Modal title={displayName(m) || 'Material'} onClose={onClose} wide>
      <div className="mat-preview">
        {links ? (
          <iframe className="preview-frame" src={links.preview} title={`Vista previa: ${displayName(m)}`} loading="lazy" allow="autoplay" referrerPolicy="no-referrer" />
        ) : (
          <Empty>{m.status === 'cuarentena' ? 'El material está en cuarentena: no se muestra.' : 'Este material no tiene archivo en Drive.'}</Empty>
        )}
        <div className="preview-info">
          <div className="row wrap">
            <FileTile m={m} />
            <Badge tone="info">{kindName(m.kind)}</Badge>
            {m.status !== 'activo' ? <Badge tone={STATUS_TONE[str(m.status)] ?? 'neutral'}>{STATUS_LABEL[str(m.status)] ?? str(m.status)}</Badge> : null}
            {m.anio ? <span className="muted small">{String(m.anio)}</span> : null}
          </div>
          <dl className="kv">
            <dt>Curso</dt>
            <dd>{l.curso || '—'}</dd>
            <dt>Asignatura</dt>
            <dd>{l.asignatura || '—'}</dd>
            <dt>Unidad</dt>
            <dd>{l.unidad || '—'}</dd>
            {m.origen ? (
              <>
                <dt>Origen</dt>
                <dd>{str(m.origen)}</dd>
              </>
            ) : null}
          </dl>
          {oas.length ? (
            <ul className="oa-list compact">
              {oas.map((id) => {
                const o = index?.oa.get(id);
                return (
                  <li key={id} className="oa-item">
                    <span className="oa-code">{o?.codigo ?? id}</span>
                    <span className="small">{o?.descripcion ?? ''}</span>
                  </li>
                );
              })}
            </ul>
          ) : arr(m.oas_legacy).length ? (
            <p className="small muted">OA: {arr(m.oas_legacy).join(', ')}</p>
          ) : null}
          {m.extracto ? <p className="small muted preview-extract">{str(m.extracto)}</p> : null}
          <p className="small muted">Si la vista previa no carga, ábralo en Drive con su cuenta institucional.</p>
          <div className="row wrap">
            {links ? (
              <a className="button-like ghost" href={links.open} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={14} aria-hidden="true" /> Abrir en Drive
              </a>
            ) : null}
            {onDownload ? (
              <button className="ghost" onClick={onDownload}>
                <Download size={14} aria-hidden="true" /> Descargar
              </button>
            ) : null}
            {m.status === 'activo' ? (
              <button className={basket.has(m.id) ? 'ghost' : ''} onClick={() => basket.toggle(m.id)}>
                <ShoppingBasket size={14} aria-hidden="true" /> {basket.has(m.id) ? 'Quitar de la cesta' : 'Agregar a la cesta'}
              </button>
            ) : null}
            {m.status === 'activo' && canAny(user, ['material.plan_edit', 'material.copies']) ? (
              <button className="ghost" onClick={() => (onClose(), openCopiasWith([m.id]))}>
                <Printer size={14} aria-hidden="true" /> Solicitar copias
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </Modal>
  );
}

interface LessonLike {
  numero?: number;
  objetivo?: string;
  material_ids?: string[];
  [k: string]: unknown;
}

/** Cesta de clase: revisar lo elegido y llevarlo a una clase de una planificación. */
function BasketModal({ all, index, onClose, onPreview }: { all: Rec[]; index: CatalogIndex | null; onClose: () => void; onPreview: (m: Rec) => void }) {
  const { user, sync, run } = useApp();
  const basket = useBasket();
  const plans = useTables(['unit_plannings']);
  const curator = can(user, 'material.relocate');
  const canPlan = can(user, 'material.plan_edit') || curator;
  const items = basket.ids.map((id) => all.find((m) => m.id === id)).filter((m): m is Rec => Boolean(m));
  const mine = (plans.data.unit_plannings ?? []).filter((p) => p.author_id === user.id || curator).sort((a, b) => str(a.title).localeCompare(str(b.title), 'es'));
  const [planId, setPlanId] = useState('');
  const [lesson, setLesson] = useState('nueva');
  const plan = mine.find((p) => p.id === planId);
  const lessons = (Array.isArray(plan?.lessons) ? plan!.lessons : []) as LessonLike[];

  const add = async () => {
    if (!plan || !items.length) return;
    const ids = items.map((m) => m.id);
    const next: LessonLike[] =
      lesson === 'nueva'
        ? [...lessons, { numero: lessons.length + 1, fecha_estimada: '', objetivo: '', actividades: '', evaluacion: '', material_ids: ids }]
        : lessons.map((l, i) => (String(i) === lesson ? { ...l, material_ids: [...new Set([...(l.material_ids ?? []), ...ids])] } : l));
    const ok = await run(() => sync.mutate([{ table: 'unit_plannings', op: 'upsert', id: plan.id, expectedRev: plan.rev, data: { ...plan, lessons: next } }]), 'Material agregado a la clase.');
    if (ok) {
      basket.clear();
      onClose();
      navigate(`/planificador/${encodeURIComponent(plan.id)}`);
    }
  };

  return (
    <Modal title={`Cesta de clase (${items.length})`} onClose={onClose} wide>
      {items.length === 0 ? (
        <Empty>La cesta está vacía. Use «Cesta» en las tarjetas del banco para reunir el material de una clase.</Empty>
      ) : (
        <ul className="basket-list">
          {items.map((m) => {
            const l = curriculumLabels(m, index?.cat ?? null);
            return (
              <li key={m.id}>
                <FileTile m={m} />
                <span>
                  <button className="link" onClick={() => onPreview(m)}>
                    {displayName(m)}
                  </button>
                  <span className="muted small block">{[l.curso, l.asignatura, l.unidad].filter(Boolean).join(' · ')}</span>
                </span>
                <button className="ghost small" onClick={() => basket.remove(m.id)} aria-label={`Quitar ${displayName(m)} de la cesta`}>
                  Quitar
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {items.length && canPlan ? (
        <div className="form basket-to-plan">
          <h3>Agregar a una clase</h3>
          {mine.length === 0 ? (
            <p className="muted small">
              Aún no tiene planificaciones. <a href={`#/planificador/${newId('upl_')}`}>Crear una unidad</a>
            </p>
          ) : (
            <div className="row wrap">
              <Select label="Planificación" value={planId} placeholder="Elegir unidad…" onChange={(v) => (setPlanId(v), setLesson('nueva'))} options={mine.map((p) => ({ value: p.id, label: `${str(p.title) || 'Sin título'} · ${index ? index.cursoName(str(p.curso)) : str(p.curso)}` }))} />
              {plan ? (
                <Select label="Clase" value={lesson} onChange={setLesson} options={[...lessons.map((l, i) => ({ value: String(i), label: `Clase ${i + 1}${l.objetivo ? `: ${String(l.objetivo).slice(0, 50)}` : ''}` })), { value: 'nueva', label: '+ Nueva clase' }]} />
              ) : null}
            </div>
          )}
          <div className="row end">
            <button className="ghost" onClick={() => basket.clear()}>
              Vaciar cesta
            </button>
            <button className="ghost" onClick={() => (onClose(), openCopiasWith(items.map((m) => m.id)))}>
              <Printer size={14} aria-hidden="true" /> Solicitar copias
            </button>
            <button onClick={add} disabled={!plan}>
              Agregar a la clase
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

function UploadForm({ index, onClose }: { index: CatalogIndex | null; onClose: () => void }) {
  const { call, run, sync } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ curso: '', asignatura: '', unidad: '', kind: 'guia', oas: [] as string[], extracto: '', anio: String(new Date().getFullYear()) });
  const [busy, setBusy] = useState(false);
  const tooBig = (file?.size ?? 0) > MAX_UPLOAD_BYTES;
  const submit = async () => {
    if (!file || tooBig) return;
    setBusy(true);
    try {
      const dataBase64 = await fileToBase64(file);
      const res = await run(
        () =>
          call<{ record: Rec }>('API_MATERIAL', 'files.upload', {
            id: newId('mat_'),
            name: file.name,
            mimeType: file.type,
            dataBase64,
            curso: f.curso.trim(),
            asignatura: f.asignatura.trim(),
            unidad: f.unidad.trim(),
            kind: f.kind,
            oas: f.oas,
            extracto: f.extracto.trim(),
            ...(/^\d{4}$/.test(f.anio) ? { anio: Number(f.anio) } : {}),
          }),
        'Material enviado a revisión.',
      );
      if (res?.record) {
        sync.absorb('materials', [res.record]);
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Aportar material" onClose={onClose} wide>
      <div className="form">
        <div className="field">
          <label htmlFor="mat-file">Archivo (PDF, imagen u Office, máx. 10 MB)</label>
          <input id="mat-file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx,.pptx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {tooBig ? <small className="error-text">Supera los 10 MB</small> : null}
        </div>
        <div className="row wrap">
          <CurriculoFields index={index} curso={f.curso} asignatura={f.asignatura} unidad={f.unidad} onChange={(p) => setF((x) => ({ ...x, ...p, ...(p.curso !== undefined || p.asignatura !== undefined ? { oas: [] } : {}) }))} />
        </div>
        <div className="row wrap">
          <Select label="Tipo" value={f.kind} onChange={(v) => setF((x) => ({ ...x, kind: v }))} options={MATERIAL_KINDS} />
          <TextInput label="Año" value={f.anio} onChange={(v) => setF((x) => ({ ...x, anio: v.replace(/\D/g, '').slice(0, 4) }))} />
        </div>
        <div className="field">
          <span className="field-label">Objetivos de Aprendizaje ({f.oas.length})</span>
          <OaPicker index={index} curso={f.curso} asignatura={f.asignatura} unidad={f.unidad} value={f.oas} onChange={(oas) => setF((x) => ({ ...x, oas }))} disabled={false} />
        </div>
        <TextArea label="Descripción breve (sin datos de estudiantes)" value={f.extracto} onChange={(v) => setF((x) => ({ ...x, extracto: v }))} rows={2} />
        <p className="muted small">El material queda pendiente hasta que UTP lo revise y lo publique en el banco.</p>
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={submit} disabled={!file || tooBig || busy}>
            {busy ? 'Subiendo…' : 'Enviar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Relocate({ material, onClose }: { material: Rec; onClose: () => void }) {
  const { call, run, sync } = useApp();
  const [destino, setDestino] = useState(material.status === 'activo' ? 'archivo' : 'banco');
  const [reason, setReason] = useState('');
  const submit = async () => {
    const res = await run(() => call<{ record: Rec }>('API_MATERIAL', 'files.relocate', { id: material.id, expectedRev: material.rev, destino, reason }), 'Material actualizado.');
    if (res?.record) {
      sync.absorb('materials', [res.record]);
      onClose();
    } else void sync.sync(['materials']).catch(() => {});
  };
  return (
    <Modal title={`Mover «${displayName(material)}»`} onClose={onClose}>
      <div className="form">
        <Select
          label="Destino"
          value={destino}
          onChange={setDestino}
          options={[
            { value: 'banco', label: 'Publicar en el banco' },
            { value: 'archivo', label: 'Archivar' },
            { value: 'cuarentena', label: 'Cuarentena (contiene datos personales)' },
          ]}
        />
        {destino === 'cuarentena' ? <TextArea label="Motivo (sin copiar los datos personales)" value={reason} onChange={setReason} rows={2} /> : null}
        <div className="row end">
          <button onClick={submit} disabled={destino === 'cuarentena' && !reason.trim()}>
            Confirmar
          </button>
        </div>
      </div>
    </Modal>
  );
}
