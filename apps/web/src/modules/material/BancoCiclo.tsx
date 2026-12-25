/**
 * Banco docente por ciclo (Todos los ciclos, 1° Ciclo, 2° Ciclo, Enseñanza Media y Profesores): selector
 * Ciclo · Curso · Asignatura con conteos y % de OA, selector visual, pestañas de unidad, búsqueda, filtros,
 * panel de OA MINEDUC con estándares SIMCE y tarjetas de material.
 */
import { Award, BookMarked, ChevronDown, ChevronUp, Copy, ExternalLink, FolderOpen, LayoutGrid, Layers, Search, SlidersHorizontal, Sparkles, Target, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { activeFilterCount, boardAsigKey, CICLOS, cicloCounts, cicloOf, cicloPath, courseOptions, cursoKey, defaultsForCiclo, defaultsForCurso, EMPTY_BOARD_FILTERS, filterBoard, groupForDisplay, isExternal, oaInAsig, origenOf, splitAsig, subjectOptions, tipoOf, unitInAsig, unitKey, unitTabs, type BoardFilters, type Selection } from '../../lib/bancoCiclos';
import { VINCULO_LABEL, type CatOa, type Vinculo } from '../../lib/catalog';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import { Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { MtHead, useBanco, useCopy, type BancoData } from './bancoComun';
import { MaterialCard } from './MaterialCard';
import { ReubicarModal } from './ReubicarModal';
import { VistaPrevia } from './VistaPrevia';

const PAGE = 60;
const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const fmt = (n: number) => n.toLocaleString('es-CL');

/** Selección con que abrir el banco desde otra página (Cobertura, Trayectorias, Estándares). */
let pending: (Partial<Selection> & { oa?: string }) | null = null;

/** Abre el banco en el curso, asignatura, unidad u OA indicados (ids del catálogo). */
export function openBancoWith(f: { curso?: string; asignatura?: string; unidad?: string; oa?: string }): void {
  pending = { ...(f.curso ? { curso: f.curso } : {}), ...(f.asignatura ? { asig: f.asignatura } : {}), unidad: f.unidad ?? '', ...(f.oa ? { oa: f.oa } : {}) };
  navigate('/banco');
}

export function BancoCiclo({ ciclo: cicloRuta }: { ciclo: string }) {
  const { user } = useApp();
  const data = useBanco();
  const { pub, labels, cat, index } = data;
  const curator = can(user, 'material.relocate');
  const copy = useCopy();
  const [init] = useState(() => {
    const p = pending;
    pending = null;
    return p;
  });
  const [sel, setSel] = useState<Selection>(() => (init?.curso ? { ciclo: cicloRuta, curso: init.curso, asig: init.asig ?? '', unidad: init.unidad ?? '' } : { ciclo: cicloRuta, curso: '', asig: '', unidad: '' }));
  const [f, setF] = useState<BoardFilters>(() => ({ ...EMPTY_BOARD_FILTERS, oa: init?.oa ?? '' }));
  const [visual, setVisual] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [oaOpen, setOaOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [preview, setPreview] = useState<{ m: Rec; versions: Rec[] } | null>(null);
  const [relocating, setRelocating] = useState<Rec | null>(null);
  const q = useDeferredValue(f.q);
  const ciclo = sel.ciclo;

  // Al entrar al ciclo (o cuando llega el material) se elige el primer curso y asignatura, como antes.
  useEffect(() => {
    if (!pub.length) return;
    if (!sel.curso || !pub.some((m) => (!ciclo || cicloOf(m) === ciclo) && cursoKey(m) === sel.curso)) setSel(defaultsForCiclo(pub, ciclo, labels));
    else if (!sel.asig) setSel(defaultsForCurso(pub, ciclo, sel.curso, labels));
  }, [pub, ciclo, sel.curso, sel.asig, labels]);

  const counts = useMemo(() => cicloCounts(pub), [pub]);
  const courses = useMemo(() => courseOptions(pub, ciclo, labels), [pub, ciclo, labels]);
  const subjects = useMemo(() => subjectOptions(pub, ciclo, sel.curso, labels, cat), [pub, ciclo, sel.curso, labels, cat]);
  // Desde Cobertura, Estándares o Trayectorias llega «Ciencias Naturales»: se abre Biología, Física o Química según la unidad o el OA.
  useEffect(() => {
    if (!sel.asig || splitAsig(sel.asig).eje || subjects.some((x) => x.key === sel.asig)) return;
    const split = subjects.filter((x) => splitAsig(x.key).asignatura === sel.asig);
    if (!split.length) return;
    const u = sel.unidad || index?.oa.get(f.oa)?.unidades[0] || '';
    setSel((x) => ({ ...x, asig: (u && split.find((o) => unitInAsig(u, o.key))?.key) || split[0]!.key }));
  }, [subjects, sel.asig, sel.unidad, f.oa, index]);
  const asigBase = splitAsig(sel.asig).asignatura;
  const subjectMats = useMemo(() => pub.filter((m) => (!ciclo || cicloOf(m) === ciclo) && cursoKey(m) === sel.curso && boardAsigKey(m) === sel.asig), [pub, ciclo, sel.curso, sel.asig]);
  const tabs = useMemo(() => unitTabs(cat, sel.curso, sel.asig, subjectMats), [cat, sel.curso, sel.asig, subjectMats]);
  const unitCounts = useMemo(() => {
    const out = new Map<string, number>();
    for (const m of subjectMats) out.set(unitKey(m), (out.get(unitKey(m)) ?? 0) + 1);
    return out;
  }, [subjectMats]);
  const inUnit = useMemo(() => (sel.unidad ? subjectMats.filter((m) => unitKey(m) === sel.unidad) : subjectMats), [subjectMats, sel.unidad]);
  const visible = useMemo(() => filterBoard(inUnit, { ...f, q }, data.versions, data.text), [inUnit, f, q, data]);
  const groups = useMemo(() => groupForDisplay(visible, data.versions, data.byId, f.agrupar), [visible, data, f.agrupar]);
  const tipos = useMemo(() => [...new Set(inUnit.map(tipoOf))].sort((a, b) => a.localeCompare(b, 'es')), [inUnit]);
  const origenes = useMemo(() => [...new Set(inUnit.map(origenOf))].sort((a, b) => a.localeCompare(b, 'es')), [inUnit]);
  const subject = subjects.find((x) => x.key === sel.asig);
  const cursoName = labels.curso(sel.curso);
  const asigName = labels.asig(sel.asig);
  const unitLabel = tabs.find((t) => t.key === sel.unidad)?.label ?? 'Todas';

  // OA del catálogo para el curso, asignatura y unidad, con su material y sus estándares SIMCE.
  const oaCards = useMemo(() => {
    if (!index || sel.curso === 'Transversal' || sel.curso === 'Profesores') return [] as { oa: CatOa; count: number; unidad: string }[];
    const per = new Map<string, number>();
    for (const m of inUnit) for (const id of Array.isArray(m.oas) ? (m.oas as string[]) : []) per.set(id, (per.get(id) ?? 0) + 1);
    return index.cat.oas
      .filter((o) => oaInAsig(o, sel.curso, sel.asig) && (!sel.unidad || sel.curso === 'hc' || o.unidades.includes(sel.unidad)))
      .sort((a, b) => a.numero - b.numero)
      .map((oa) => ({ oa, count: per.get(oa.id) ?? 0, unidad: sel.unidad || oa.unidades.find((u) => unitInAsig(u, sel.asig)) || '' }));
  }, [index, inUnit, sel.curso, sel.asig, sel.unidad]);
  const covered = oaCards.filter((x) => x.count > 0).length;
  const vinculo = useMemo((): Vinculo | null => {
    const all = oaCards.flatMap((x) => x.oa.estandares_simce.map((e) => e.vinculo));
    return all.includes('directo') ? 'directo' : all.includes('progresion') ? 'progresion' : all.includes('indirecto') ? 'indirecto' : null;
  }, [oaCards]);

  /** Carpeta de Drive más frecuente del material de la unidad elegida. */
  const folder = useMemo(() => {
    const n = new Map<string, number>();
    for (const m of inUnit) if (/^[A-Za-z0-9_-]{10,120}$/.test(s(m.folder_id))) n.set(s(m.folder_id), (n.get(s(m.folder_id)) ?? 0) + 1);
    const best = [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return best ? `https://drive.google.com/drive/folders/${best}` : '';
  }, [inUnit]);

  const resetFilters = () => setF((x) => ({ ...EMPTY_BOARD_FILTERS, q: x.q }));
  const pickCiclo = (c: string) => {
    if (c === cicloRuta) setSel(defaultsForCiclo(pub, c, labels));
    else navigate(cicloPath(c));
    setF({ ...EMPTY_BOARD_FILTERS });
    setShown(PAGE);
  };
  const pickCurso = (c: string) => {
    setSel(defaultsForCurso(pub, ciclo, c, labels));
    setF((x) => ({ ...x, tipo: '', oa: '' }));
    setShown(PAGE);
  };
  const pickAsig = (a: string) => {
    setSel((x) => ({ ...x, asig: a, unidad: x.curso === 'Transversal' ? 'Transversal' : '' }));
    setF((x) => ({ ...x, tipo: '', oa: '' }));
    setShown(PAGE);
  };
  const pickUnit = (u: string) => {
    setSel((x) => ({ ...x, unidad: u }));
    setF((x) => ({ ...x, oa: '' }));
    setShown(PAGE);
  };
  const setFilter = (patch: Partial<BoardFilters>) => {
    setF((x) => ({ ...x, ...patch }));
    setShown(PAGE);
  };

  const nFilters = activeFilterCount(f);
  const oaName = (id: string) => index?.oa.get(id)?.codigo ?? id;
  const stdOf = (oa: CatOa) => oa.estandares_simce.map((e) => index?.std.get(e.id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  const guia = (oa: CatOa) => {
    const std = stdOf(oa);
    return [
      `PAUTA PARA GUÍA — ${cursoName} · ${asigName} · ${data.unitName(sel.curso, asigBase, oa.unidades[0] ?? '')}`,
      `${oa.codigo} (${oa.eje}): ${oa.descripcion}`,
      ...(std.length
        ? ['', 'ESTÁNDARES SIMCE ASOCIADOS:', ...std.flatMap((e) => [`${e.codigo} · ${e.tema}`, e.descriptor_elemental ? `  Elemental: ${e.descriptor_elemental}` : '', e.descriptor_adecuado ? `  Adecuado: ${e.descriptor_adecuado}` : '', e.descriptor_sobre_adecuado ? `  Avanzado: ${e.descriptor_sobre_adecuado}` : ''].filter(Boolean))]
        : []),
      '',
      'Sugerencia: una actividad por nivel (Elemental, Adecuado y desafío) y una pregunta de cierre por indicador.',
    ].join('\n');
  };

  return (
    <section className="mt-page" aria-label="Banco docente por curso y unidad">
      <MtHead
        title={sel.curso ? `${cursoName} · ${asigName}` : 'Banco docente'}
        subtitle="Explora recursos por unidad junto a los OA MINEDUC y Estándares SIMCE."
        actions={
          folder ? (
            <a className="mt-btn sm" href={folder} target="_blank" rel="noopener noreferrer">
              <FolderOpen size={14} aria-hidden="true" /> Abrir en Drive <ExternalLink size={11} aria-hidden="true" />
            </a>
          ) : null
        }
      />
      <Status loading={data.t.loading && !pub.length} error={data.t.error} onRetry={() => void data.t.refresh()} />

      <div className="mt-selector">
        <div className="mt-selector-row">
          <label className="mt-cfield">
            <span className="mt-clabel">Ciclo</span>
            <select className="w-ciclo" aria-label="Filtrar por ciclo" value={ciclo} onChange={(e) => pickCiclo(e.target.value)}>
              <option value="">Todos ({fmt(pub.length)})</option>
              {CICLOS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id} ({fmt(counts.get(c.id) ?? 0)})
                </option>
              ))}
            </select>
          </label>
          <label className="mt-cfield">
            <span className="mt-clabel">Curso</span>
            <select className="w-curso" aria-label="Elegir curso" value={sel.curso} onChange={(e) => pickCurso(e.target.value)}>
              {courses.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label} ({c.count})
                </option>
              ))}
            </select>
          </label>
          <label className="mt-cfield grow">
            <span className="mt-clabel">Asignatura</span>
            <select aria-label="Elegir asignatura" value={sel.asig} onChange={(e) => pickAsig(e.target.value)}>
              {subjects.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label} ({a.count}
                  {a.pct !== null && a.pct !== undefined ? ` · ${a.pct}% OA` : ''})
                </option>
              ))}
            </select>
          </label>
          {subject && subject.pct !== null && subject.pct !== undefined ? (
            <span className="mt-badge ok tabular" title="Porcentaje de OA MINEDUC cubiertos en esta asignatura">
              {subject.pct}% OA
            </span>
          ) : null}
          <button className={`mt-btn sm ${visual ? 'primary' : ''}`} onClick={() => setVisual((v) => !v)} aria-expanded={visual}>
            <LayoutGrid size={13} aria-hidden="true" /> {visual ? 'Ocultar mapa' : 'Selector visual'}
            {visual ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
          </button>
        </div>
        {visual ? (
          <div className="mt-visual">
            <div>
              <div className="mt-step">1. Ciclo</div>
              <div className="mt-pills">
                <button className={`mt-cycle ${!ciclo ? 'active' : ''}`} onClick={() => pickCiclo('')} aria-pressed={!ciclo}>
                  <span>Todos</span>
                  <span className="tabular dim">{fmt(pub.length)}</span>
                </button>
                {CICLOS.map((c) => (
                  <button key={c.id} className={`mt-cycle ${ciclo === c.id ? 'active' : ''}`} onClick={() => pickCiclo(c.id)} aria-pressed={ciclo === c.id}>
                    <span>{c.id}</span>
                    <span className="tabular dim">{fmt(counts.get(c.id) ?? 0)}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mt-step">2. Curso o Electivo</div>
              <div className="mt-pills">
                {courses.map((c) => (
                  <button key={c.key} className={`mt-course ${sel.curso === c.key ? 'active' : ''}`} onClick={() => pickCurso(c.key)} aria-pressed={sel.curso === c.key}>
                    <span>{c.label}</span>
                    <span className="tabular dim">{c.count}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mt-step">
                3. Asignatura
                {sel.curso === '3m' || sel.curso === '4m' ? <span className="mt-badge navy">Basales FG</span> : null}
                {sel.curso === 'hc' ? <span className="mt-badge ok">Plan Diferenciado HC</span> : null}
              </div>
              <div className="mt-pills">
                {subjects.map((a) => (
                  <button key={a.key} className={`mt-subject ${sel.asig === a.key ? 'active' : ''}`} onClick={() => pickAsig(a.key)} aria-pressed={sel.asig === a.key}>
                    <span>{a.label}</span>
                    <span className="mt-subject-count tabular">{a.count}</span>
                    {a.pct !== null && a.pct !== undefined ? (
                      <span className="mono tabular dim" title="Porcentaje de OA MINEDUC cubiertos">
                        {a.pct}% OA
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-unitbar">
        <div className="mt-units" role="group" aria-label="Unidades">
          {tabs.map((u) => (
            <button key={u.key || 'todas'} className={`mt-unit ${sel.unidad === u.key ? 'active' : ''}`} onClick={() => pickUnit(u.key)} aria-pressed={sel.unidad === u.key}>
              <Layers size={13} aria-hidden="true" />
              {u.label}
              <span className="tabular dim">({u.key ? (unitCounts.get(u.key) ?? 0) : subjectMats.length})</span>
            </button>
          ))}
        </div>
        <div className="mt-unitbar-tools">
          <label className="mt-search">
            <Search size={14} aria-hidden="true" />
            <input type="search" placeholder={`Buscar en ${asigName || 'la asignatura'}...`} value={f.q} onChange={(e) => setFilter({ q: e.target.value })} aria-label="Buscar en la asignatura" />
          </label>
          <button className={`mt-btn sm ${filtersOpen || nFilters ? 'primary' : ''}`} onClick={() => setFiltersOpen((v) => !v)} aria-expanded={filtersOpen}>
            <SlidersHorizontal size={13} aria-hidden="true" /> Filtros
            {nFilters ? <span className="mt-dot tabular">{nFilters}</span> : null}
          </button>
        </div>
      </div>

      {filtersOpen ? (
        <div className="mt-drawer">
          <div className="mt-drawer-grid">
            {tipos.length > 1 ? (
              <label className="mt-field">
                <span className="mt-step">Tipo de material</span>
                <select value={f.tipo} onChange={(e) => setFilter({ tipo: e.target.value })} aria-label="Filtrar por tipo de material">
                  <option value="">Todos los tipos</option>
                  {tipos.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {origenes.length > 1 ? (
              <label className="mt-field">
                <span className="mt-step">Origen</span>
                <select value={f.origen} onChange={(e) => setFilter({ origen: e.target.value })} aria-label="Filtrar por origen">
                  <option value="">Todos los orígenes</option>
                  <option value="Docentes Colegio">Docentes Colegio</option>
                  {origenes.some(isExternal) ? <option value="__EXT__">Solo Externos</option> : null}
                  {origenes
                    .filter((o) => o !== 'Docentes Colegio')
                    .map((o) => (
                      <option key={o} value={o}>
                        ↳ {o}
                      </option>
                    ))}
                </select>
              </label>
            ) : null}
            <label className="mt-field">
              <span className="mt-step">Año / Versiones</span>
              <select value={f.anio} onChange={(e) => setFilter({ anio: e.target.value })} aria-label="Filtrar por año o versiones">
                <option value="">Todos los años</option>
                <option value="2026">Solo 2026</option>
                <option value="2025">Solo 2025</option>
                <option value="__CROSS__">Versiones 2025 + 2026</option>
                <option value="__MULTI__">Con varias versiones</option>
              </select>
            </label>
            <div className="mt-drawer-end">
              <label className="mt-check">
                <input type="checkbox" checked={f.agrupar} onChange={(e) => setFilter({ agrupar: e.target.checked })} /> Agrupar versiones
              </label>
              {nFilters || f.oa || f.q ? (
                <button className="mt-btn sm" onClick={() => setFilter({ ...EMPTY_BOARD_FILTERS })}>
                  Limpiar
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {f.tipo || f.origen || f.anio || f.oa || !f.agrupar ? (
        <div className="mt-active-chips">
          {f.oa ? (
            <button className="mt-fchip" onClick={() => setFilter({ oa: '' })}>
              OA: {oaName(f.oa)} <X size={11} aria-hidden="true" />
            </button>
          ) : null}
          {f.tipo ? (
            <button className="mt-fchip" onClick={() => setFilter({ tipo: '' })}>
              Tipo: {f.tipo} <X size={11} aria-hidden="true" />
            </button>
          ) : null}
          {f.origen ? (
            <button className="mt-fchip" onClick={() => setFilter({ origen: '' })}>
              Origen: {f.origen === '__EXT__' ? 'Solo Externos' : f.origen} <X size={11} aria-hidden="true" />
            </button>
          ) : null}
          {f.anio ? (
            <button className="mt-fchip" onClick={() => setFilter({ anio: '' })}>
              Año: {f.anio === '__CROSS__' ? '2025+2026' : f.anio === '__MULTI__' ? 'Multi-versión' : f.anio} <X size={11} aria-hidden="true" />
            </button>
          ) : null}
          {!f.agrupar ? (
            <button className="mt-fchip" onClick={() => setFilter({ agrupar: true })}>
              Versiones sueltas <X size={11} aria-hidden="true" />
            </button>
          ) : null}
          <button className="mt-btn sm" onClick={resetFilters}>
            Limpiar todo
          </button>
        </div>
      ) : null}

      {oaCards.length ? (
        <div className="mt-oa-panel">
          <div className="mt-collapsible" role="button" tabIndex={0} aria-expanded={oaOpen} onClick={() => setOaOpen((v) => !v)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOaOpen((v) => !v))}>
            <div className="mt-badges">
              <BookMarked size={15} aria-hidden="true" className="navy" />
              <strong>Objetivos de Aprendizaje MINEDUC</strong>
              <span className="mt-badge ok tabular">
                {covered}/{oaCards.length} con material
              </span>
              {vinculo ? (
                <span className="mt-badge navy">
                  <Award size={11} aria-hidden="true" /> SIMCE {VINCULO_LABEL[vinculo]}
                </span>
              ) : null}
            </div>
            <div className="mt-badges">
              {vinculo ? (
                <button className="mt-btn sm" onClick={(e) => (e.stopPropagation(), navigate('/curriculo'))}>
                  <Target size={12} aria-hidden="true" /> Pauta SIMCE
                </button>
              ) : null}
              <span className="mt-btn sm">
                {oaOpen ? 'Ocultar OA' : 'Ver OA y Estándares'}
                {oaOpen ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
              </span>
            </div>
          </div>
          {oaOpen ? (
            <div className="mt-oa-grid">
              {oaCards.map(({ oa, count, unidad }) => {
                const std = stdOf(oa);
                const isSel = f.oa === oa.id;
                const open = expanded === oa.id;
                return (
                  <div key={oa.id} className={`mt-oa-box ${isSel ? 'selected' : ''}`}>
                    <div>
                      <div className="mt-oa-box-head">
                        <span className="mt-badges">
                          <strong className="mono navy">{oa.codigo}</strong>
                          {!sel.unidad && unidad ? <span className="mt-badge neutral">{data.unitName(sel.curso, asigBase, unidad)}</span> : null}
                        </span>
                        <span className={`mt-badge ${count ? 'ok' : 'warn'} tabular`}>{count ? `${count} recurso${count > 1 ? 's' : ''}` : 'Sin material (brecha)'}</span>
                      </div>
                      <div className="mt-oa-desc" title={oa.descripcion}>
                        {oa.descripcion}
                      </div>
                      {std.length ? (
                        <div className="mt-chips std">
                          {std.map((e) => (
                            <span key={e.id} className={`mt-badge mono ${e.nivel_minimo.includes('Expectativa') ? 'adv' : 'navy'}`} title={`${e.codigo} (${e.eje}): ${e.tema}`}>
                              {e.codigo}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {open ? (
                        <div className="mt-std-drawer">
                          {std.map((e) => (
                            <div key={e.id} className="mt-std-item">
                              <div className="mt-std-title">
                                <span className="mono">{e.codigo}</span> · {e.tema}
                              </div>
                              {e.descriptor_elemental ? (
                                <div className="warn">
                                  <strong>Elemental:</strong> {e.descriptor_elemental}
                                </div>
                              ) : null}
                              {e.descriptor_adecuado ? (
                                <div className="ok">
                                  <strong>Adecuado:</strong> {e.descriptor_adecuado}
                                </div>
                              ) : null}
                              {e.descriptor_sobre_adecuado ? (
                                <div className="adv">
                                  <strong>Avanzado:</strong> {e.descriptor_sobre_adecuado}
                                </div>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="mt-oa-box-foot">
                      <div className="mt-badges">
                        <button className="mt-btn xs" onClick={() => copy(`${oa.codigo}: ${oa.descripcion}`, `${oa.codigo} copiado para tu guía o prueba`)} title="Copiar la redacción oficial MINEDUC para el encabezado de tu documento">
                          <Copy size={11} aria-hidden="true" /> Copiar OA
                        </button>
                        {std.length ? (
                          <>
                            <button className="mt-btn xs" onClick={() => setExpanded(open ? null : oa.id)} aria-expanded={open}>
                              {open ? <ChevronUp size={11} aria-hidden="true" /> : <ChevronDown size={11} aria-hidden="true" />}
                              {open ? 'Ocultar' : `Estándares (${std.length})`}
                            </button>
                            <button className="mt-btn xs okb" onClick={() => copy(guia(oa), `Pauta ${oa.codigo} + Estándares copiada para tu guía`)} title="Copiar el OA con los niveles Elemental, Adecuado y desafío">
                              <Copy size={11} aria-hidden="true" /> Guía
                            </button>
                          </>
                        ) : null}
                      </div>
                      {count ? (
                        <button className={`mt-btn xs ${isSel ? 'primary' : ''}`} onClick={() => setFilter({ oa: isSel ? '' : oa.id })}>
                          <Sparkles size={11} aria-hidden="true" /> {isSel ? 'Quitar filtro' : 'Ver recursos'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {sel.curso && !groups.length && pub.length ? (
        <div className="mt-panel mt-empty">
          <p className="strong">
            No hay materiales con estos filtros en {cursoName} · {asigName} ({unitLabel}).
          </p>
          <p>Prueba seleccionar «Todas» las unidades o limpiar el filtro de tipo u OA.</p>
          <button
            className="mt-btn"
            onClick={() => {
              pickUnit(sel.curso === 'Transversal' ? 'Transversal' : '');
              setFilter({ ...EMPTY_BOARD_FILTERS });
            }}
          >
            Ver todo el material de {asigName}
          </button>
        </div>
      ) : (
        <CardGrid groups={groups.slice(0, shown)} data={data} onPreview={(m, versions) => setPreview({ m, versions })} onRelocate={curator ? setRelocating : undefined} onClickOa={(id) => setFilter({ oa: f.oa === id ? '' : id })} />
      )}
      {groups.length > shown ? (
        <div className="mt-more">
          <button className="mt-btn" onClick={() => setShown((n) => n + PAGE)}>
            Mostrar más ({fmt(groups.length - shown)} restantes)
          </button>
        </div>
      ) : null}

      {preview ? <VistaPrevia material={preview.m} versions={preview.versions} data={data} onClose={() => setPreview(null)} onRelocate={curator ? setRelocating : undefined} /> : null}
      {relocating ? <ReubicarModal material={relocating} data={data} onClose={() => setRelocating(null)} /> : null}
    </section>
  );
}

export function CardGrid({ groups, data, onPreview, onRelocate, onClickOa, showCourse }: { groups: { primary: Rec; versions: Rec[] }[]; data: BancoData; onPreview: (m: Rec, versions: Rec[]) => void; onRelocate?: ((m: Rec) => void) | undefined; onClickOa?: (id: string) => void; showCourse?: boolean }) {
  return (
    <div className="mt-grid">
      {groups.map(({ primary, versions }) => (
        <MaterialCard key={primary.id} material={primary} versions={versions} data={data} onPreview={onPreview} onRelocate={onRelocate} {...(onClickOa ? { onClickOa } : {})} {...(showCourse ? { showCourse } : {})} />
      ))}
    </div>
  );
}
