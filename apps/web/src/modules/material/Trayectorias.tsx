/**
 * Trayectorias SIMCE, como en la plataforma anterior: malla interactiva de OA curso a curso, mapa de trayectorias
 * hacia cada estándar, escalera longitudinal 2° básico → 2° medio y ruta para subir de nivel. Todo sale del catálogo
 * oficial; los conteos de material, del banco publicado.
 */
import { ArrowRight, Compass, Copy, GitBranch, Layers, LayoutGrid, Rocket, Search, Sparkles, TrendingUp } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { CatEstandar, CatOa, Vinculo } from '../../lib/catalog';
import { insuficienteText, NIVEL_BADGE, nivelMinimo, norm, type NivelMinimo } from '../../lib/estandares';
import { mallaColumns, oaLine, oaStandards, relations, scopeColumns } from '../../lib/malla';
import { descriptor, ladder, levelJump, lineLabel, lineOf, materialsPerOa, NIVEL_LABEL, pruebas, route, SALTOS, trajectoryText, type Alcance, type Nivel, type Prueba, type Salto } from '../../lib/trayectorias';
import { useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { MtHead, MtPills, MtTabs, useCopy } from './bancoComun';
import { openBancoWith } from './BancoCiclo';
import { useCatalog, type CatalogIndex } from './useCatalog';

type Tab = 'malla' | 'mapa' | 'escalera' | 'nivel';
const SUBJECT_LABEL = (a: string) => (a.startsWith('Historia') ? 'Historia, Geografía y Cs. Sociales' : a);
const LINE_COLOR: Record<string, string> = { LOC: '#1d4ed8', INT: '#047857', REF: '#7c3aed', NUM: '#1e40af', ALG: '#c2410c', GEO: '#0f766e', MED: '#7c3aed', DAT: '#be123c' };
const lineColor = (l: string) => LINE_COLOR[l] ?? '#64748b';
const VINCULO_CORTO: Record<Vinculo, string> = { directo: 'Directo', progresion: 'Progresión a Directo', indirecto: 'Indirecto' };
const testName = (p: Prueba, index: CatalogIndex) => `SIMCE ${index.cursoName(p.curso)}`;

interface Shared {
  index: CatalogIndex;
  all: Prueba[];
  perOa: Map<string, number>;
  subject: string;
  setSubject: (s: string) => void;
  subjects: string[];
}

export function Trayectorias() {
  const { index, error } = useCatalog();
  const t = useTables(['materials']);
  const perOa = useMemo(() => materialsPerOa(t.data.materials ?? []), [t.data.materials]);
  const all = useMemo(() => (index ? pruebas(index.cat) : []), [index]);
  const subjects = useMemo(() => [...new Set(all.map((p) => p.asignatura))], [all]);
  const [tab, setTab] = useState<Tab>('malla');
  const [subjectSel, setSubject] = useState('Matemática');
  const subject = subjects.includes(subjectSel) ? subjectSel : (subjects[0] ?? '');
  const [goal, setGoal] = useState<{ prueba: string; std: string }>({ prueba: '', std: '' });
  const [line, setLine] = useState('');
  const toMapa = (p: Prueba, s?: CatEstandar) => (setSubject(p.asignatura), setGoal({ prueba: p.id, std: s?.id ?? '' }), setTab('mapa'));
  const toEscalera = (s: CatEstandar) => (setLine(lineOf(s)), setTab('escalera'));

  return (
    <section className="mt-page mt-tray-page" aria-label="Trayectorias SIMCE">
      <div className="mt-tray-bar" role="tablist" aria-label="Vistas de Trayectorias SIMCE">
        {(
          [
            ['malla', 'Malla Interactiva', <LayoutGrid key="i" size={15} aria-hidden="true" />],
            ['mapa', 'Mapa de Trayectorias', <Compass key="i" size={15} aria-hidden="true" />],
            ['escalera', 'Escalera 2°B → 2°M', <TrendingUp key="i" size={15} aria-hidden="true" />],
            ['nivel', 'Subir de Nivel', <Rocket key="i" size={15} aria-hidden="true" />],
          ] as [Tab, string, ReactNode][]
        ).map(([id, label, icon]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {icon} {label}
          </button>
        ))}
      </div>
      <Status loading={t.loading} error={t.error ?? error} onRetry={() => void t.refresh()} />
      {!index || !all.length ? (
        !error ? <p className="mt-muted">Cargando catálogo curricular…</p> : null
      ) : (
        (() => {
          const shared: Shared = { index, all, perOa, subject, setSubject, subjects };
          if (tab === 'malla') return <Malla {...shared} />;
          if (tab === 'mapa') return <Mapa {...shared} goal={goal} setGoal={setGoal} onEscalera={toEscalera} />;
          if (tab === 'escalera') return <Escalera {...shared} line={line} setLine={setLine} onMapa={toMapa} />;
          return <SubirNivel {...shared} goal={goal} setGoal={setGoal} />;
        })()
      )}
      {index ? <p className="mt-muted small">Fuente: Estándares de Aprendizaje de la Agencia de Calidad de la Educación y Bases Curriculares (catálogo {index.cat.catalog_version}).</p> : null}
    </section>
  );
}

function SubjectSeg({ subject, subjects, setSubject }: Pick<Shared, 'subject' | 'subjects' | 'setSubject'>) {
  return <MtTabs label="Asignatura" value={subject} onChange={setSubject} tabs={subjects.map((s) => ({ id: s, label: SUBJECT_LABEL(s) }))} />;
}

function TestCards({ list, value, onChange, meta, index }: { list: Prueba[]; value: string; onChange: (id: string) => void; meta: (p: Prueba) => string; index: CatalogIndex }) {
  return (
    <div className="mt-test-cards" role="group" aria-label="Hito SIMCE">
      {list.map((p) => (
        <button key={p.id} className={`mt-test-card ${p.id === value ? 'active' : ''}`} aria-pressed={p.id === value} onClick={() => onChange(p.id)}>
          <strong>{testName(p, index)}</strong>
          <span>{meta(p)}</span>
        </button>
      ))}
    </div>
  );
}

const recBadge = (n: number) => (n ? <span className="mt-badge ok">{n} rec.</span> : <span className="mt-badge warn">Brecha</span>);

/* ---------- Malla interactiva ---------- */

function Malla({ index, all, perOa, subject, setSubject, subjects }: Shared) {
  const stds = index.std;
  const columns = useMemo(() => mallaColumns(index.cat, subject, all), [index, subject, all]);
  const tests = all.filter((p) => p.asignatura === subject);
  const [scope, setScope] = useState('');
  const scoped = tests.find((p) => p.id === scope) ?? null;
  const cols = scopeColumns(columns, scoped);
  const target = scoped ?? tests[0] ?? null;
  const lines = [...new Set(columns.flatMap((c) => c.oas.map((o) => oaLine(o, stds, subject))).filter(Boolean))];
  const [line, setLine] = useState('');
  const [stdId, setStd] = useState('');
  const [q, setQ] = useState('');
  const [arrows, setArrows] = useState(true);
  const [gaps, setGaps] = useState(false);
  const [focusId, setFocus] = useState('');
  const words = norm(q).split(/\s+/).filter(Boolean);
  const visible = (o: CatOa) => (!line || oaLine(o, stds, subject) === line) && words.every((w) => norm(`${o.codigo} ${o.descripcion} ${o.eje}`).includes(w));
  const focus = cols.flatMap((c) => c.oas).find((o) => o.id === focusId) ?? null;
  const rel = focus && arrows ? relations(cols, focus, stds, subject) : { before: new Set<string>(), after: new Set<string>() };
  const required = new Set(stdId ? index.oasDeEstandar(stdId).map((o) => o.id) : []);
  const gapCount = columns.flatMap((c) => c.oas).filter((o) => oaStandards(o, stds, subject).length && !perOa.get(o.id)).length;
  const shown = cols.reduce((n, c) => n + c.oas.filter(visible).length, 0);

  return (
    <>
      <MtHead
        title="Malla Interactiva de Progresión Curricular"
        subtitle={
          <>
            Explora los <strong>Objetivos de Aprendizaje (OA)</strong> organizados curso a curso al estilo de una <strong>malla curricular interactiva</strong>. Haz clic en cualquier OA para iluminar en <strong className="mt-blue">azul lo que se construye antes</strong> y en <strong className="mt-green">verde lo que proyecta después</strong>, o elige un <strong>Estándar SIMCE</strong> para ver su ruta exacta de OA requeridos.
          </>
        }
      />
      <div className="mt-panel mt-form-panel">
        <div className="mt-tray-controls">
          <div>
            <div className="mt-step">1. Asignatura</div>
            <SubjectSeg subject={subject} subjects={subjects} setSubject={(s) => (setSubject(s), setScope(''), setLine(''), setStd(''), setFocus(''))} />
          </div>
          <div>
            <div className="mt-step">2. Alcance de la malla</div>
            <MtTabs
              label="Alcance de la malla"
              value={scope}
              onChange={(v) => (setScope(v), setStd(''))}
              tabs={[{ id: '', label: `Malla completa (${columns[0] ? index.cursoName(columns[0].curso).replace(' Básico', 'B') : ''}–${columns.at(-1) ? index.cursoName(columns.at(-1)!.curso).replace(' Medio', 'M').replace(' Básico', 'B') : ''})`, icon: <LayoutGrid size={14} aria-hidden="true" /> }, ...tests.map((p) => ({ id: p.id, label: index.cursoName(p.curso) }))]}
            />
          </div>
        </div>
        <div>
          <div className="mt-step">3. Filtrar por línea de progresión (opcional — simplifica la vista)</div>
          <MtPills label="Línea de progresión" value={line} onChange={setLine} options={[{ value: '', label: `Todas las líneas (${lines.length})` }, ...lines.map((l) => ({ value: l, label: lineLabel(l), dot: lineColor(l) }))]} />
        </div>
        <div className="mt-tray-tools">
          {target ? (
            <label className="mt-inline-field">
              <span>Iluminar Estándar ({testName(target, index)}):</span>
              <select value={stdId} onChange={(e) => setStd(e.target.value)}>
                <option value="">— Selecciona un estándar para ver sus OA requeridos —</option>
                {target.standards.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.codigo} · {s.tema} ({s.nivel_minimo})
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="mt-search">
            <Search size={15} aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar OA o tema…" aria-label="Buscar OA o tema" />
          </label>
          <label className="mt-check mt-check-pill">
            <input type="checkbox" checked={arrows} onChange={(e) => setArrows(e.target.checked)} /> Relaciones de progresión
          </label>
          <label className="mt-check mt-check-pill">
            <input type="checkbox" checked={gaps} onChange={(e) => setGaps(e.target.checked)} /> Brechas ({gapCount})
          </label>
        </div>
      </div>
      <div className="mt-panel mt-malla-legend">
        <div className="mt-legend">
          <span>
            <i className="lg focus" /> OA en foco
          </span>
          <span>
            <i className="lg before" /> Base previa (lograr antes)
          </span>
          <span>
            <i className="lg after" /> Progresión posterior (después)
          </span>
          <span>
            <i className="lg direct" /> Directo al Estándar SIMCE
          </span>
        </div>
        <p className="mt-muted small" role="status">
          Mostrando <strong>{shown} OA</strong> en <strong>{cols.length} cursos</strong> · Haz clic en cualquier OA para fijar su ruta
        </p>
      </div>
      <div className="mt-panel mt-malla-wrap">
        <div className="mt-malla" role="list" aria-label="Malla curricular">
          {cols.map((c) => {
            const list = c.oas.filter(visible);
            return (
              <div key={c.curso} className="mt-malla-col" role="listitem" aria-label={c.nombre}>
                <div className={`mt-malla-head ${c.prueba ? 'simce' : ''}`}>
                  <div>
                    <strong>{c.nombre}</strong>
                    <span className="mt-malla-count tabular">{c.oas.length}</span>
                  </div>
                  {c.prueba ? <span className="mt-badge warn">SIMCE {c.nombre}</span> : <span className="mt-muted small">Base curricular</span>}
                </div>
                {list.map((o) => {
                  const st = oaStandards(o, stds, subject);
                  const l = st[0] ? lineOf(st[0]) : '';
                  const cls = [o.id === focusId ? 'focus' : '', rel.before.has(o.id) ? 'before' : '', rel.after.has(o.id) ? 'after' : '', required.has(o.id) ? 'direct' : '', (focus || stdId) && o.id !== focusId && !rel.before.has(o.id) && !rel.after.has(o.id) && !required.has(o.id) ? 'dim' : '', gaps && st.length && !perOa.get(o.id) ? 'gap' : ''].join(' ');
                  return (
                    <button key={o.id} className={`mt-malla-oa ${cls}`} style={{ borderLeftColor: lineColor(l) }} aria-pressed={o.id === focusId} title={o.descripcion} onClick={() => setFocus(o.id === focusId ? '' : o.id)}>
                      <span className="mt-malla-oa-top">
                        <strong className="mono">{o.codigo}</strong>
                        <span className={`mt-malla-dot ${perOa.get(o.id) ? 'ok' : st.length ? 'gap' : ''}`} aria-label={perOa.get(o.id) ? 'Con material' : 'Sin material'} />
                      </span>
                      <span className="mt-malla-desc">{o.descripcion}</span>
                      <span className="mt-malla-foot">
                        <span>{l ? lineLabel(l) : 'Sin estándar'}</span>
                        {st.length ? <span className="mono">{st.length} est.</span> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-panel mt-help">
        <LayoutGrid size={20} aria-hidden="true" />
        <div>
          <strong>¿Cómo usar esta Malla Interactiva?</strong>
          <p>
            Haz clic sobre cualquier tarjeta de <strong>OA</strong> para ver en <strong className="mt-blue">azul sus prerrequisitos (cursos previos)</strong> y en <strong className="mt-green">verde su progresión posterior (cursos siguientes)</strong>: son los OA que aportan a los mismos estándares. También puedes seleccionar un <strong>Estándar SIMCE</strong> arriba para iluminar todos los OA que requiere.
          </p>
        </div>
      </div>
    </>
  );
}

/* ---------- Mapa de trayectorias ---------- */

const NIVEL_SELECT: { value: '' | NivelMinimo; label: string }[] = [
  { value: '', label: 'Nivel: Todos' },
  { value: 'elemental', label: 'Exigidos desde Elemental' },
  { value: 'adecuado', label: 'Exigidos desde Adecuado' },
  { value: 'expectativa', label: 'Solo Expectativa Curricular' },
];
const W = 100;
const H = 30;
const GAP = 6;
const COL = W + 24;
const SW = 140;
const SH = 36;
const TOP = 40;

function Mapa({ index, all, perOa, subject, setSubject, subjects, goal, setGoal, onEscalera }: Shared & { goal: { prueba: string; std: string }; setGoal: (g: { prueba: string; std: string }) => void; onEscalera: (s: CatEstandar) => void }) {
  const copy = useCopy();
  const tests = all.filter((p) => p.asignatura === subject);
  const prueba = tests.find((p) => p.id === goal.prueba) ?? tests[0]!;
  const [alcance, setAlcance] = useState<Alcance>('completo');
  const [eje, setEje] = useState('');
  const [nivel, setNivel] = useState<'' | NivelMinimo>('');
  const [gaps, setGaps] = useState(false);
  const ejes = [...new Set(prueba.standards.map((s) => s.eje))];
  const stdList = prueba.standards.filter((s) => (!eje || s.eje === eje) && (!nivel || nivelMinimo(s) === nivel));
  const std = prueba.standards.find((s) => s.id === goal.std) ?? stdList[0] ?? prueba.standards[0]!;
  const steps = route(index.cat, index.oasDeEstandar(std.id), std.id, alcance);
  const allSteps = (a: Alcance) => new Set(prueba.standards.flatMap((s) => route(index.cat, index.oasDeEstandar(s.id), s.id, a).map((x) => x.curso)));
  const coursesCompleto = allSteps('completo');
  const coursesInmediato = allSteps('inmediato');
  const columns = mallaColumns(index.cat, subject, all).filter((c) => (alcance === 'completo' ? coursesCompleto : coursesInmediato).has(c.curso));
  const stepOas = new Map(steps.flatMap((s) => s.oas.map((o) => [o.id, o.estandares_simce.find((e) => e.id === std.id)?.vinculo ?? 'indirecto'] as const)));
  const totalOas = new Set(prueba.standards.flatMap((s) => index.oasDeEstandar(s.id).filter((o) => columns.some((c) => c.curso === o.curso)).map((o) => o.id))).size;
  const gapCount = new Set(prueba.standards.flatMap((s) => index.oasDeEstandar(s.id)).filter((o) => !perOa.get(o.id)).map((o) => o.id)).size;
  const routeTotal = steps.reduce((n, s) => n + s.oas.length, 0);
  const pick = (patch: Partial<{ prueba: string; std: string }>) => setGoal({ prueba: prueba.id, std: std.id, ...patch });

  const maxRows = Math.max(1, ...columns.map((c) => c.oas.length));
  const height = TOP + Math.max(maxRows * (H + GAP), stdList.length * (SH + GAP)) + 8;
  const stdX = columns.length * COL + 20;
  const width = stdX + SW;
  const pos = new Map<string, { x: number; y: number }>();
  columns.forEach((c, ci) => c.oas.forEach((o, i) => pos.set(o.id, { x: ci * COL, y: TOP + i * (H + GAP) })));
  const stdY = (TOP + Math.max(0, stdList.findIndex((s) => s.id === std.id)) * (SH + GAP)) + SH / 2;

  return (
    <>
      <MtHead
        title="Mapa de Trayectorias hacia cada SIMCE"
        subtitle={
          <>
            Explora cómo convergen los <strong>Objetivos de Aprendizaje (OA)</strong> año a año hasta alcanzar cada <strong>Estándar de Aprendizaje SIMCE</strong>. Haz clic en cualquier estándar u OA para iluminar su ruta completa.
          </>
        }
      />
      <div className="mt-panel mt-form-panel">
        <div className="mt-tray-controls">
          <div>
            <div className="mt-step">1. Asignatura</div>
            <SubjectSeg subject={subject} subjects={subjects} setSubject={(s) => (setSubject(s), setGoal({ prueba: '', std: '' }), setEje(''))} />
          </div>
          <div>
            <div className="mt-step">3. Alcance de la trayectoria</div>
            <MtTabs
              label="Alcance de la trayectoria"
              value={alcance}
              onChange={setAlcance}
              tabs={[
                { id: 'completo', label: `Cobertura completa (${coursesCompleto.size} cursos)`, icon: <GitBranch size={14} aria-hidden="true" /> },
                { id: 'inmediato', label: `Tramo inmediato (${coursesInmediato.size} cursos)`, icon: <Layers size={14} aria-hidden="true" /> },
              ]}
            />
          </div>
        </div>
        <div>
          <div className="mt-step">2. Meta SIMCE objetivo</div>
          <TestCards list={tests} value={prueba.id} onChange={(id) => (setGoal({ prueba: id, std: '' }), setEje(''))} meta={(p) => `${p.standards.length} est. · Adecuado ≥ ${p.cutAdecuado ?? '—'} pts`} index={index} />
        </div>
        <div className="mt-std-filters">
          <span className="mt-muted small">Eje SIMCE:</span>
          <MtPills label="Eje SIMCE" value={eje} onChange={setEje} options={[{ value: '', label: `Todos (${prueba.standards.length})` }, ...ejes.map((e) => ({ value: e, label: e }))]} />
        </div>
        <div className="mt-tray-tools">
          <select aria-label="Nivel mínimo" value={nivel} onChange={(e) => setNivel(e.target.value as '' | NivelMinimo)}>
            {NIVEL_SELECT.map((n) => (
              <option key={n.value} value={n.value}>
                {n.label}
              </option>
            ))}
          </select>
          <label className="mt-check mt-check-pill">
            <input type="checkbox" checked={gaps} onChange={(e) => setGaps(e.target.checked)} /> Resaltar brechas sin material ({gapCount})
          </label>
        </div>
      </div>
      <div className="mt-map-layout">
        <div className="mt-panel mt-map-panel">
          <div className="mt-map-head">
            <strong>
              <Compass size={15} aria-hidden="true" /> {prueba.standards[0]!.documento}
            </strong>
            <span className="mt-badge neutral">
              {totalOas} OA → {prueba.standards.length} estándares
            </span>
            <div className="mt-legend">
              <span>
                <i className="lg okdot" /> OA con material
              </span>
              <span>
                <i className="lg gapdot" /> OA sin material
              </span>
              <span>
                <i className="lg solid" /> Vínculo directo
              </span>
              <span>
                <i className="lg dashed" /> Progresión previa
              </span>
            </div>
          </div>
          <div className="mt-map-scroll">
            <div className="mt-map" style={{ width, height }}>
              <svg width={width} height={height} aria-hidden="true">
                {[...stepOas.entries()].map(([id, v]) => {
                  const p = pos.get(id);
                  if (!p) return null;
                  const x1 = p.x + W;
                  const y1 = p.y + H / 2;
                  const mid = (x1 + stdX) / 2;
                  return <path key={id} d={`M${x1},${y1} C${mid},${y1} ${mid},${stdY} ${stdX},${stdY}`} className={`mt-map-link ${v === 'directo' ? '' : 'dashed'}`} />;
                })}
              </svg>
              {columns.map((c, ci) => {
                const step = steps.find((s) => s.curso === c.curso);
                return (
                  <div key={c.curso} className="mt-map-colhead" style={{ left: ci * COL, width: W }}>
                    <strong>{c.nombre}</strong> <span className="tabular">{c.oas.length} OA</span>
                    <span className="mt-map-colmeta">{step ? VINCULO_CORTO[step.vinculo] : '—'}</span>
                  </div>
                );
              })}
              {columns.flatMap((c) =>
                c.oas.map((o) => {
                  const p = pos.get(o.id)!;
                  const on = stepOas.has(o.id);
                  const n = perOa.get(o.id) ?? 0;
                  const firstStd = o.estandares_simce.find((e) => prueba.standards.some((s) => s.id === e.id));
                  return (
                    <button key={o.id} className={`mt-map-oa ${on ? 'on' : ''} ${gaps && !n ? 'gap' : ''}`} style={{ left: p.x, top: p.y, width: W, height: H }} title={o.descripcion} onClick={() => firstStd && pick({ std: firstStd.id })} aria-label={`${c.nombre} ${o.codigo}`}>
                      <span className="mt-map-oa-top">
                        <i className={n ? 'okdot' : 'gapdot'} aria-hidden="true" />
                        <strong className="mono">{o.codigo}</strong>
                        <span className={n ? 'ok' : 'warn'}>{n ? `${n} rec.` : 'Brecha'}</span>
                      </span>
                      <span className="mt-map-oa-desc">{o.descripcion}</span>
                    </button>
                  );
                }),
              )}
              <div className="mt-map-colhead goal" style={{ left: stdX, width: SW }}>
                <strong>Meta: {testName(prueba, index)}</strong>
                <span className="mt-map-colmeta">
                  Elem. {prueba.cutElemental ?? '—'} · Adec. ≥ {prueba.cutAdecuado ?? '—'}
                </span>
              </div>
              {stdList.map((s, i) => (
                <button key={s.id} className={`mt-map-std ${s.id === std.id ? 'on' : ''}`} style={{ left: stdX, top: TOP + i * (SH + GAP), width: SW, height: SH }} aria-pressed={s.id === std.id} onClick={() => pick({ std: s.id })} aria-label={`${s.codigo} ${s.tema}`}>
                  <strong className="mono">{s.codigo}</strong>
                  <span>{s.tema}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <section className="mt-panel mt-map-detail" aria-label={`Estándar ${std.codigo}`}>
          <div className="mt-std-card-head">
            <div className="mt-badges">
              <span className="mt-badge navy mono">{std.codigo}</span>
              <span className="mt-badge neutral">{std.eje}</span>
            </div>
            <button className="mt-btn sm primary" onClick={() => copy(trajectoryText({ prueba, std, steps, cursoName: index.cursoName, asigName: index.asigName, perOa }), 'Trayectoria copiada.')}>
              <Copy size={13} aria-hidden="true" /> Copiar ruta
            </button>
          </div>
          <h2 className="mt-map-title">{std.tema}</h2>
          <p className="mt-muted small">
            {std.documento} · Nivel mínimo: <strong>{std.nivel_minimo}</strong>
          </p>
          <button className="mt-btn sm" onClick={() => onEscalera(std)}>
            Ver escalera 2°B→2°M: {lineLabel(lineOf(std), std.eje)} <ArrowRight size={13} aria-hidden="true" />
          </button>
          <div className="mt-step">Desempeño esperado en el SIMCE (3 niveles)</div>
          <div className="mt-tier elem">
            <span className="mt-tier-label">Elemental ({prueba.puntajeElemental})</span>
            <p>{std.descriptor_elemental || <span className="mt-muted">No se describe en este nivel.</span>}</p>
          </div>
          <div className="mt-tier adec">
            <span className="mt-tier-label">Adecuado ({prueba.puntajeAdecuado})</span>
            <p>{std.descriptor_adecuado || <span className="mt-muted">No se describe en este nivel.</span>}</p>
          </div>
          <div className="mt-tier adv">
            <span className="mt-tier-label">Sobre adecuado / Expectativa curricular</span>
            <p>{std.descriptor_sobre_adecuado || <span className="mt-muted">No se describe en este nivel.</span>}</p>
          </div>
          <div className="mt-step">Trayectoria de OA hacia este estándar ({routeTotal} OA)</div>
          {steps.length === 0 ? (
            <p className="mt-muted">El catálogo no vincula OA a este estándar.</p>
          ) : (
            <ol className="mt-timeline">
              {steps.map((st) => (
                <li key={st.curso} className="mt-timeline-step">
                  <div className="mt-badges">
                    <strong>{index.cursoName(st.curso)}</strong>
                    <span className={`mt-badge ${st.vinculo === 'directo' ? 'ok' : 'navy'}`}>{VINCULO_CORTO[st.vinculo]}</span>
                    <span className="mt-badge neutral">{st.oas.length} OA</span>
                  </div>
                  {st.oas.map((o) => (
                    <div key={o.id} className="mt-route-oa">
                      <div className="mt-std-oa-head">
                        <strong className="mono">{o.codigo}</strong>
                        <span className="mt-muted small">{index.asigName(o.asignatura)}</span>
                        <span className="push">{recBadge(perOa.get(o.id) ?? 0)}</span>
                      </div>
                      <p>{o.descripcion}</p>
                      <button className="mt-link small" onClick={() => openBancoWith({ curso: o.curso, asignatura: o.asignatura, oa: o.id })}>
                        Ver en el banco
                      </button>
                    </div>
                  ))}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}

/* ---------- Escalera longitudinal ---------- */

type Lente = Nivel | 'todos';

function CutBar({ p, index }: { p: Prueba; index: CatalogIndex }) {
  const min = 160;
  const max = 360;
  const e = p.cutElemental ?? min;
  const a = p.cutAdecuado ?? max;
  const pct = (v: number) => `${((v - min) / (max - min)) * 100}%`;
  return (
    <div className="mt-cut">
      <div className="mt-cut-top">
        <strong>{testName(p, index)}</strong>
        <span className="mono">≥ {a}</span>
      </div>
      <div className="mt-cut-bar" aria-label={`Insuficiente bajo ${e}, Elemental ${e} a ${a - 1}, Adecuado desde ${a}`}>
        <span className="ins" style={{ width: pct(e) }} />
        <span className="ele" style={{ width: `calc(${pct(a)} - ${pct(e)})` }} />
        <span className="ade" />
      </div>
      <div className="mt-cut-legend tabular">
        <span>&lt;{e}</span>
        <span>
          {e}–{a - 1}
        </span>
        <span>≥{a}</span>
      </div>
    </div>
  );
}

function Escalera({ index, all, perOa, subject, setSubject, subjects, line, setLine, onMapa }: Shared & { line: string; setLine: (l: string) => void; onMapa: (p: Prueba, s?: CatEstandar) => void }) {
  const copy = useCopy();
  const [lente, setLente] = useState<Lente>('adecuado');
  const [reading, setReading] = useState('');
  const { columns, rows } = useMemo(() => ladder(all, subject), [all, subject]);
  const row = rows.find((r) => r.line === line) ?? rows[0];
  const peldaños = row ? columns.map((p, i) => ({ p, stds: row.cells[i]! })).filter((x) => x.stds.length) : [];
  const niveles: Nivel[] = lente === 'todos' ? ['elemental', 'adecuado', 'sobre'] : [lente];
  const ladderText = () =>
    [
      `Escalera longitudinal de estándares — ${SUBJECT_LABEL(subject)}`,
      ...rows.flatMap((r) => ['', r.label, ...columns.flatMap((p, i) => r.cells[i]!.map((s) => `  ${testName(p, index)} · ${s.codigo} ${s.tema}: ${niveles.map((n) => `${NIVEL_LABEL[n]}: ${descriptor(s, n) || '—'}`).join(' | ')}`))]),
    ].join('\n');

  return (
    <>
      <MtHead
        title="Escalera Longitudinal de Estándares"
        subtitle={
          <>
            Observa cómo escala la exigencia de una misma habilidad o eje desde <strong>2° Básico hasta 2° Medio</strong>, comparando niveles de logro y los OA que sostienen cada peldaño.
          </>
        }
        actions={
          <button className="mt-btn primary" onClick={() => copy(ladderText(), 'Escalera copiada.')}>
            <Copy size={14} aria-hidden="true" /> Copiar Escalera Completa
          </button>
        }
      />
      <div className="mt-panel mt-form-panel">
        <div className="mt-tray-controls">
          <div>
            <div className="mt-step">Asignatura</div>
            <SubjectSeg subject={subject} subjects={subjects} setSubject={(s) => (setSubject(s), setLine(''))} />
          </div>
          <div>
            <div className="mt-step">Lente de nivel a comparar</div>
            <MtTabs
              label="Lente de nivel"
              value={lente}
              onChange={setLente}
              tabs={[
                { id: 'adecuado', label: 'Nivel Adecuado' },
                { id: 'elemental', label: 'Nivel Elemental' },
                { id: 'sobre', label: 'Sobre Adecuado' },
                { id: 'todos', label: 'Los 3 niveles' },
              ]}
            />
          </div>
        </div>
        <div className="mt-cuts-head">
          <div className="mt-step">Umbrales oficiales de puntaje SIMCE por hito (escala 160–360 pts)</div>
          <div className="mt-cuts-legend" aria-hidden="true">
            <span>
              <i style={{ background: '#ef4444' }} />
              Insuficiente
            </span>
            <span>
              <i style={{ background: '#eab308' }} />
              Elemental
            </span>
            <span>
              <i style={{ background: '#047857' }} />
              Adecuado
            </span>
          </div>
        </div>
        <div className="mt-cuts">
          {columns.map((p) => (
            <CutBar key={p.id} p={p} index={index} />
          ))}
        </div>
      </div>
      <div className="mt-ladder-layout">
        <nav className="mt-lines" aria-label="Líneas de progresión">
          <div className="mt-step">Líneas de progresión ({rows.length})</div>
          {rows.map((r) => (
            <button key={r.line} className={`mt-line-card ${r.line === row?.line ? 'active' : ''}`} style={{ borderLeftColor: lineColor(r.line) }} aria-pressed={r.line === row?.line} onClick={() => setLine(r.line)}>
              <span className="mt-line-kicker">{SUBJECT_LABEL(subject)}</span>
              <span className="mt-line-name">{r.label}</span>
            </button>
          ))}
        </nav>
        {row ? (
          <div className="mt-ladder-main">
            <div className="mt-panel mt-line-head">
              <div className="mt-badges">
                <TrendingUp size={16} aria-hidden="true" />
                <span className="mt-badge neutral">{SUBJECT_LABEL(subject)}</span>
                <span className="mt-badge navy">{peldaños.length} hitos SIMCE</span>
              </div>
              <h2>{row.label}</h2>
              <p className="mt-muted">Estándares de esta línea en {peldaños.map((x) => testName(x.p, index).replace('SIMCE ', '')).join(', ')}.</p>
            </div>
            <div className="mt-rungs">
              {peldaños.map(({ p, stds }, i) => {
                const steps = stds.flatMap((s) => route(index.cat, index.oasDeEstandar(s.id), s.id, 'completo'));
                const byCourse = new Map<string, CatOa[]>();
                for (const st of steps) byCourse.set(st.curso, [...new Map([...(byCourse.get(st.curso) ?? []), ...st.oas].map((o) => [o.id, o])).values()].sort((a, b) => a.numero - b.numero));
                const open = [...byCourse.values()].flat().find((o) => o.id === reading);
                return (
                  <article key={p.id} className="mt-panel mt-rung" aria-label={`Peldaño ${i + 1}: ${testName(p, index)}`}>
                    <div className="mt-std-card-head">
                      <span className="mt-badge navy mono">Peldaño {i + 1}</span>
                      <button className="mt-btn xs" onClick={() => onMapa(p, stds[0])}>
                        <Compass size={12} aria-hidden="true" /> Mapa <ArrowRight size={12} aria-hidden="true" />
                      </button>
                    </div>
                    <h3>{testName(p, index)}</h3>
                    <p className="mt-muted small">
                      {p.tramo} · Adecuado ≥ <strong>{p.cutAdecuado ?? '—'}</strong>
                    </p>
                    {stds.map((s) => (
                      <div key={s.id} className="mt-rung-std">
                        <span className="mt-badge navy mono">{s.codigo}</span>
                        <strong>{s.tema}</strong>
                        {niveles.map((n) => (
                          <div key={n} className={`mt-tier ${n === 'elemental' ? 'elem' : n === 'adecuado' ? 'adec' : 'adv'}`}>
                            <span className="mt-tier-label">{NIVEL_LABEL[n]}</span>
                            <p>{descriptor(s, n) || <span className="mt-muted">No se describe en este nivel.</span>}</p>
                          </div>
                        ))}
                      </div>
                    ))}
                    <div className="mt-rung-oas">
                      <div className="mt-step">OA que construyen este peldaño (clic para leer):</div>
                      {[...byCourse.entries()].map(([curso, oas]) => (
                        <div key={curso}>
                          <span className="mt-rung-course">{index.cursoName(curso)}:</span>
                          <div className="mt-oa-chips">
                            {oas.map((o) => (
                              <button key={o.id} className={`mt-oa-chip ${perOa.get(o.id) ? 'v-directo' : 'gap'} ${reading === o.id ? 'active' : ''}`} aria-pressed={reading === o.id} onClick={() => setReading(reading === o.id ? '' : o.id)} aria-label={`${index.cursoName(curso)} ${o.codigo}`}>
                                {o.codigo}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                      {open ? (
                        <div className="mt-oa-read">
                          <strong>
                            {index.cursoName(open.curso)} · {open.codigo}
                          </strong>{' '}
                          {open.descripcion}{' '}
                          <button className="mt-link small" onClick={() => openBancoWith({ curso: open.curso, asignatura: open.asignatura, oa: open.id })}>
                            Ver en el banco
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="mt-muted center">Esta asignatura no tiene líneas de progresión en el catálogo.</p>
        )}
      </div>
    </>
  );
}

/* ---------- Subir de nivel ---------- */

const SALTO_INFO: Record<Salto, { from: string; to: string; title: string; text: (p: Prueba) => string }> = {
  'ins-ele': { from: 'Insuficiente', to: 'Elemental', title: 'Salto 1 · Nivelación y piso mínimo', text: (p) => `Qué habilidades básicas instalar con andamiaje para superar ${p.cutElemental ?? '—'} puntos.` },
  'ele-ade': { from: 'Elemental', to: 'Adecuado', title: 'Salto 2 · Consolidación de meta SIMCE', text: (p) => `El salto de autonomía, inferencia y selección de datos para alcanzar ≥ ${p.cutAdecuado ?? '—'} puntos.` },
  'ade-sob': { from: 'Adecuado', to: 'Expectativa Curricular', title: 'Salto 3 · Desafío y problemas no rutinarios', text: () => 'Contenidos complejos y transferencia para superar significativamente el corte Adecuado.' },
};

function SubirNivel({ index, all, perOa, subject, setSubject, subjects, goal, setGoal }: Shared & { goal: { prueba: string; std: string }; setGoal: (g: { prueba: string; std: string }) => void }) {
  const copy = useCopy();
  const tests = all.filter((p) => p.asignatura === subject);
  const prueba = tests.find((p) => p.id === goal.prueba) ?? tests[0]!;
  const [salto, setSalto] = useState<Salto>('ele-ade');
  const [eje, setEje] = useState('');
  const res = levelJump(index.cat, prueba, index.oasDeEstandar, salto, perOa);
  const items = res.items.filter((it) => !eje || it.std.eje === eje);
  const ejes = [...new Set(prueba.standards.map((s) => s.eje))];
  const info = SALTO_INFO[salto];
  const idx = SALTOS.findIndex((s) => s.value === salto);
  const fromNivel: Nivel | null = idx > 0 ? SALTOS[idx - 1]!.target : null;
  const fromRange = salto === 'ins-ele' ? insuficienteText(prueba.puntajeElemental).toLowerCase() : salto === 'ele-ade' ? prueba.puntajeElemental : prueba.puntajeAdecuado;
  const toRange = salto === 'ins-ele' ? prueba.puntajeElemental : salto === 'ele-ade' ? prueba.puntajeAdecuado : 'sobre el corte Adecuado';
  const planText = () =>
    [
      `Plan de salto ${info.from} → ${info.to} · ${testName(prueba, index)}`,
      ...items.flatMap((it) => ['', `${it.std.codigo} · ${it.std.tema}`, fromNivel && descriptor(it.std, fromNivel) ? `  Punto de partida: ${descriptor(it.std, fromNivel)}` : '', `  Meta: ${it.target}`, `  OA clave: ${it.bridge.map((o) => `${index.cursoName(o.curso)} ${o.codigo}${perOa.get(o.id) ? '' : ' (sin material)'}`).join(', ')}`].filter(Boolean)),
    ].join('\n');

  return (
    <>
      <MtHead
        title="Ruta para Subir de Nivel SIMCE"
        subtitle={
          <>
            Identifica exactamente qué salto cognitivo separa a los estudiantes entre <strong>Insuficiente → Elemental → Adecuado → Expectativa Curricular</strong> y qué OA del ciclo debes reforzar en guías y nivelación.
          </>
        }
        actions={
          <button className="mt-btn primary" onClick={() => copy(planText(), 'Plan de salto copiado.')}>
            <Copy size={14} aria-hidden="true" /> Copiar Plan de Salto ({items.length} indicadores)
          </button>
        }
      />
      <div className="mt-panel mt-form-panel">
        <div>
          <div className="mt-step">1. Asignatura</div>
          <SubjectSeg subject={subject} subjects={subjects} setSubject={(s) => (setSubject(s), setGoal({ prueba: '', std: '' }), setEje(''))} />
        </div>
        <div className="mt-std-filters">
          <span className="mt-muted small">Eje:</span>
          <MtPills label="Eje" value={eje} onChange={setEje} options={[{ value: '', label: 'Todos' }, ...ejes.map((e) => ({ value: e, label: e }))]} />
        </div>
        <div>
          <div className="mt-step">2. Hito SIMCE</div>
          <TestCards list={tests} value={prueba.id} onChange={(id) => (setGoal({ prueba: id, std: '' }), setEje(''))} meta={(p) => `Elem. ${p.cutElemental ?? '—'} · Adec. ${p.cutAdecuado ?? '—'}`} index={index} />
        </div>
      </div>
      <div className="mt-saltos" role="group" aria-label="Salto de nivel">
        {SALTOS.map((s) => {
          const x = SALTO_INFO[s.value];
          return (
            <button key={s.value} className={`mt-salto ${salto === s.value ? 'active' : ''}`} aria-pressed={salto === s.value} onClick={() => setSalto(s.value)}>
              <span className="mt-badges">
                <span className={`mt-badge ${s.value === 'ins-ele' ? 'err' : s.value === 'ele-ade' ? 'warn' : 'ok'}`}>{x.from}</span>
                <ArrowRight size={13} aria-hidden="true" />
                <span className={`mt-badge ${s.value === 'ins-ele' ? 'warn' : s.value === 'ele-ade' ? 'ok' : 'adv'}`}>{x.to}</span>
              </span>
              <strong>{x.title}</strong>
              <span className="mt-muted small">{x.text(prueba)}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-summary" role="status">
        <strong>{items.length}</strong> estándares describen este salto · <strong>{res.bridgeTotal}</strong> OA clave · <strong>{res.gapTotal}</strong> sin material en el banco
      </p>
      {items.length === 0 ? <p className="mt-muted center">Los estándares de esta prueba no describen ese nivel.</p> : null}
      {items.map((it) => {
        const conMat = it.bridge.length - it.gaps.length;
        const from = fromNivel ? descriptor(it.std, fromNivel) : '';
        return (
          <article key={it.std.id} className="mt-panel mt-jump" aria-label={`${it.std.codigo} ${it.std.tema}`}>
            <div className="mt-std-card-head">
              <div className="mt-badges">
                <span className="mt-badge navy mono">{it.std.codigo}</span>
                <strong className="mt-std-tema">{it.std.tema}</strong>
                <span className="mt-badge neutral">{it.std.eje}</span>
              </div>
              <div className="mt-badges">
                <span className="mt-badge ok">
                  {conMat}/{it.bridge.length} OA con material
                </span>
                {it.gaps.length ? <span className="mt-badge warn">{it.gaps.length === 1 ? '1 brecha' : `${it.gaps.length} brechas`}</span> : null}
              </div>
            </div>
            <div className="mt-jump-grid">
              <div className="mt-tier elem">
                <span className="mt-tier-label">
                  Punto de partida · {info.from} ({fromRange})
                </span>
                <p>{from || (salto === 'ins-ele' ? 'Aún no logra lo descrito en el nivel Elemental.' : nivelMinimo(it.std) === 'expectativa' ? 'No exigido aún como mínimo: requiere instalar el aprendizaje base antes de consolidar el nivel siguiente.' : '—')}</p>
              </div>
              <ArrowRight size={18} aria-hidden="true" className="mt-jump-arrow" />
              <div className="mt-tier adec">
                <span className="mt-tier-label">
                  Meta del salto · {info.to} ({toRange})
                </span>
                <p>{it.target}</p>
              </div>
            </div>
            <div className="mt-oa-chips">
              <span className="mt-muted small">
                <Sparkles size={12} aria-hidden="true" /> OA clave para trabajar este salto:
              </span>
              {it.bridge.map((o) => (
                <button key={o.id} className={`mt-oa-chip ${perOa.get(o.id) ? 'v-progresion' : 'gap'}`} title={o.descripcion} aria-label={`${index.cursoName(o.curso)} · ${o.codigo}${perOa.get(o.id) ? '' : ' · sin material'}`} onClick={() => openBancoWith({ curso: o.curso, asignatura: o.asignatura, oa: o.id })}>
                  {index.cursoName(o.curso)} · {o.codigo}
                </button>
              ))}
            </div>
            <span className="sr-only">{NIVEL_BADGE[nivelMinimo(it.std)].label}</span>
          </article>
        );
      })}
    </>
  );
}
