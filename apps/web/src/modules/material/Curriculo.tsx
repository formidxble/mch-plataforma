/**
 * Estándares SIMCE × OA, como en la plataforma anterior: plan anual por estándares de un curso y asignatura,
 * detalle por curso y unidad, y lectura de cada documento oficial de Estándares de Aprendizaje.
 */
import { Award, BookOpen, CalendarRange, ChevronDown, Copy, Download, FileText, Layers, Printer, Search, Sparkles, Target } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CICLOS } from '../../lib/bancoCiclos';
import type { CatEstandar, CatOa } from '../../lib/catalog';
import { annualPlan, annualPlanText, cursoMeta, docShort, filterPlan, insuficienteText, NIVEL_BADGE, NIVEL_FILTROS, nivelMinimo, norm, simceAsignaturas, simceCursos, standardText, tramoOas, unitOas, unitTabs, unitText, VINCULO_CORTO, type NivelMinimo } from '../../lib/estandares';
import { courseRank, materialsPerOa, pruebas } from '../../lib/trayectorias';
import { useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { MtHead, MtPills, MtTabs, useCopy } from './bancoComun';
import { openBancoWith } from './BancoCiclo';
import { useCatalog, type CatalogIndex } from './useCatalog';

type Tab = 'plan' | 'unidad' | 'documento';
const fmtN = (n: number) => n.toLocaleString('es-CL');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function Curriculo() {
  const { index, error } = useCatalog();
  const t = useTables(['materials']);
  const perOa = useMemo(() => materialsPerOa(t.data.materials ?? []), [t.data.materials]);
  return (
    <section className="mt-page" aria-label="Estándares SIMCE">
      <Status loading={t.loading} error={t.error ?? error} onRetry={() => void t.refresh()} />
      {!index ? !error ? <p className="mt-muted">Cargando catálogo curricular…</p> : null : <Estandares index={index} perOa={perOa} />}
    </section>
  );
}

function Estandares({ index, perOa }: { index: CatalogIndex; perOa: Map<string, number> }) {
  const { cat } = index;
  const copy = useCopy();
  const cursos = useMemo(() => simceCursos(cat), [cat]);
  const docs = useMemo(() => {
    const rank = courseRank(cat);
    return pruebas(cat).sort((a, b) => rank(a.curso) - rank(b.curso) || docShort(a.standards[0]!).localeCompare(docShort(b.standards[0]!), 'es'));
  }, [cat]);
  const [tab, setTab] = useState<Tab>('plan');
  const [ciclo, setCiclo] = useState(cursos[0]?.ciclo ?? '1° Ciclo');
  const enCiclo = cursos.filter((c) => c.ciclo === ciclo);
  const [cursoSel, setCurso] = useState('');
  const curso = enCiclo.find((c) => c.curso === cursoSel) ?? enCiclo.filter((c) => c.directo).at(-1) ?? enCiclo[0];
  const asigs = curso ? simceAsignaturas(cat, curso.curso) : [];
  const [asigSel, setAsig] = useState('');
  const asig = asigs.find((a) => a.id === asigSel) ?? asigs.find((a) => a.vinculo === 'directo' && a.id === 'matematica') ?? asigs.find((a) => a.vinculo === 'directo') ?? asigs[0];
  const plan = useMemo(() => (curso && asig ? annualPlan(cat, curso.curso, asig.id, perOa) : null), [cat, curso, asig, perOa]);
  const title = curso && asig ? `${curso.nombre} · ${asig.nombre}` : '';
  const openPlan = (oa: CatOa) => {
    const c = cursos.find((x) => x.curso === oa.curso);
    if (!c) return;
    setCiclo(c.ciclo);
    setCurso(c.curso);
    setAsig(oa.asignatura);
    setTab('plan');
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      <MtHead
        title="Estándares de Aprendizaje SIMCE × Objetivos de Aprendizaje"
        subtitle={
          <>
            Organiza el año completo por <strong>Estándares de Aprendizaje</strong> (viendo qué OA involucra cada estándar) o revisa el detalle por unidad y por documento oficial.
          </>
        }
      />
      <details className="mt-menu no-print">
        <summary className="mt-btn sm">
          <Download size={14} aria-hidden="true" /> Exportar y Fuentes <ChevronDown size={13} aria-hidden="true" />
        </summary>
        <div className="mt-menu-list">
          <button disabled={!plan} onClick={() => plan && copy(annualPlanText(plan, title, index.cursoName), 'Plan anual copiado.')}>
            <Copy size={14} aria-hidden="true" /> Copiar plan anual ({title || 'sin curso'})
          </button>
          <button onClick={() => window.print()}>
            <Printer size={14} aria-hidden="true" /> Imprimir / PDF
          </button>
          <p className="mt-muted small">
            Fuente: {cat.fuente}. Catálogo {cat.catalog_version}, actualizado {cat.actualizado}.
          </p>
        </div>
      </details>

      <div className="mt-panel mt-std-top">
        <MtTabs
          label="Vista"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'plan', label: 'Plan Anual', icon: <CalendarRange size={14} aria-hidden="true" /> },
            { id: 'unidad', label: 'Por Curso y Unidad', icon: <Target size={14} aria-hidden="true" /> },
            { id: 'documento', label: `Por Documento (${docs.length} PDFs)`, icon: <FileText size={14} aria-hidden="true" /> },
          ]}
        />
        <div className="mt-badges">
          <span className="mt-badge warn">Elemental: Nivelación (25–30%)</span>
          <span className="mt-badge ok">Adecuado: Meta (50–55%)</span>
          <span className="mt-badge adv">Expectativa Curricular: Desafío (15–25%)</span>
        </div>
      </div>

      {tab === 'documento' ? (
        <PorDocumento index={index} docs={docs} onOa={openPlan} />
      ) : (
        <>
          <div className="mt-selector mt-std-selector">
            <div>
              <div className="mt-step">1. Ciclo</div>
              <div className="mt-pills">
                {CICLOS.map((c) => (
                  <button key={c.id} className={`mt-cycle ${ciclo === c.id ? 'active' : ''}`} aria-pressed={ciclo === c.id} onClick={() => (setCiclo(c.id), setCurso(''), setAsig(''))}>
                    {c.id}
                  </button>
                ))}
              </div>
            </div>
            {enCiclo.length === 0 ? (
              <p className="mt-muted">{ciclo === 'Profesores' ? 'El banco de Profesores no tiene estándares SIMCE asociados.' : 'Este ciclo no tiene cursos con estándares SIMCE.'}</p>
            ) : (
              <>
                <div>
                  <div className="mt-step">2. Curso</div>
                  <div className="mt-tiles">
                    {enCiclo.map((c) => (
                      <button key={c.curso} className={`mt-tile ${curso?.curso === c.curso ? 'active' : ''}`} aria-pressed={curso?.curso === c.curso} onClick={() => (setCurso(c.curso), setAsig(''))}>
                        <span className="mt-tile-name">{c.nombre}</span>
                        <span className="mt-tile-meta">{cursoMeta(c)}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mt-step">3. Asignatura con estándares SIMCE</div>
                  <div className="mt-pills">
                    {asigs.map((a) => (
                      <button key={a.id} className={`mt-subject ${asig?.id === a.id ? 'active' : ''}`} aria-pressed={asig?.id === a.id} onClick={() => setAsig(a.id)}>
                        <span>{a.nombre}</span>
                        <span className="mt-subject-count">{a.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
          {curso && asig && plan ? tab === 'plan' ? <PlanAnual index={index} plan={plan} title={title} curso={curso.curso} perOa={perOa} /> : <PorUnidad key={`${curso.curso}|${asig.id}`} index={index} curso={curso.curso} asig={asig.id} title={title} plan={plan} perOa={perOa} /> : null}
        </>
      )}
    </>
  );
}

/* ---------- Niveles de un estándar ---------- */

function Tiers({ std, doc = false }: { std: CatEstandar; doc?: boolean }) {
  const exp = nivelMinimo(std) === 'expectativa';
  const items = [
    { cls: 'elem', label: doc ? 'Nivel elemental' : 'Nivel elemental · Inicio / nivelación', text: std.descriptor_elemental, empty: exp ? 'No se exige como mínimo en Elemental: es expectativa curricular.' : '—' },
    { cls: 'adec', label: doc ? 'Nivel adecuado' : 'Nivel adecuado · Meta de guía / prueba', text: std.descriptor_adecuado, empty: exp ? 'Se evalúa sobre el corte Adecuado.' : '—' },
    { cls: 'adv', label: doc ? 'Sobre adecuado / Expectativa curricular' : 'Sobre adecuado · Desafío / profundización', text: std.descriptor_sobre_adecuado, empty: doc ? 'Sin descripción oficial en este nivel.' : 'Transferir el indicador a contextos nuevos, textos menos familiares o problemas de mayor autonomía.' },
  ];
  return (
    <div className="mt-tiers">
      {items.map((i) => (
        <div key={i.cls} className={`mt-tier ${i.cls}`}>
          <span className="mt-tier-label">{i.label}</span>
          <p>{i.text.trim() || (i.cls === 'adv' && !doc ? i.empty : <span className="mt-muted">{i.empty}</span>)}</p>
        </div>
      ))}
    </div>
  );
}

function StdBadge({ std }: { std: CatEstandar }) {
  const b = NIVEL_BADGE[nivelMinimo(std)];
  return <span className={`mt-badge ${b.tone}`}>{b.label}</span>;
}

function Puntajes({ elemental, adecuado }: { elemental: string; adecuado: string }) {
  return (
    <>
      {insuficienteText(elemental) ? <span className="mt-badge err">Insuficiente: {insuficienteText(elemental)}</span> : null}
      <span className="mt-badge warn">Elemental: {elemental}</span>
      <span className="mt-badge ok">Adecuado: {adecuado}</span>
    </>
  );
}

const recursos = (n: number, enBanco = false) => (n ? <span className="mt-badge ok">{plural(n, 'recurso', 'recursos')}{enBanco ? ' en banco' : ''}</span> : <span className="mt-badge warn">Sin material</span>);

/* ---------- Plan anual ---------- */

function PlanAnual({ index, plan, title, curso, perOa }: { index: CatalogIndex; plan: NonNullable<ReturnType<typeof annualPlan>>; title: string; curso: string; perOa: Map<string, number> }) {
  const copy = useCopy();
  const [eje, setEje] = useState('');
  const [nivel, setNivel] = useState<'' | NivelMinimo>('');
  const [q, setQ] = useState('');
  const shown = filterPlan(plan, { eje, nivel, q });
  const unitLabel = (o: CatOa) => (o.unidades.length ? `U${o.unidades.join(', U')}` : '—');
  return (
    <>
    <div className="mt-panel mt-std-plan">
      <div className="mt-std-plan-head">
        <div>
          <h2 className="mt-panel-title">
            <CalendarRange size={17} aria-hidden="true" /> Plan Anual por Estándares — {title} <span className={`mt-badge ${plan.vinculo === 'directo' ? 'ok' : 'navy'}`}>{VINCULO_CORTO[plan.vinculo]}</span>
          </h2>
          <p className="mt-muted">
            Referente: <strong>{plan.documento}</strong> · Curso evaluado por Estándares {plan.documento.replace(/^Estándares de Aprendizaje\s*[—-]\s*/, '')} · Cobertura oficial: {plan.tramo.replace(/\.?$/, '.')}
          </p>
        </div>
        <div className="mt-head-actions no-print">
          <button className="mt-btn sm primary" onClick={() => copy(annualPlanText(plan, title, index.cursoName), 'Plan anual copiado.')}>
            <Copy size={14} aria-hidden="true" /> Copiar Plan Anual
          </button>
          <button className="mt-btn sm" onClick={() => window.print()}>
            <Printer size={14} aria-hidden="true" /> Imprimir / PDF
          </button>
        </div>
      </div>
      <div className="mt-badges">
        <span className="mt-badge navy">{plural(plan.standards, 'estándar único', 'estándares únicos')} en el año</span>
        <span className="mt-badge ok">
          {plan.oaIds.length} OA del curso integrados ({plan.oaConMaterial} con material en banco)
        </span>
      </div>
      <div className="mt-badges">
        <Puntajes elemental={plan.puntajeElemental} adecuado={plan.puntajeAdecuado} />
      </div>
      <div className="mt-eje-grid" role="group" aria-label="Ejes">
        <button className={`mt-eje-card ${!eje ? 'active' : ''}`} aria-pressed={!eje} onClick={() => setEje('')}>
          <span className="mt-eje-name">Año completo (Todos los ejes)</span>
          <span className="mt-eje-meta">
            {plural(plan.standards, 'estándar', 'estándares')} · {plan.oaIds.length} OA únicos
          </span>
        </button>
        {plan.ejes.map((e, i) => (
          <button key={e.eje} className={`mt-eje-card ${eje === e.eje ? 'active' : ''}`} aria-pressed={eje === e.eje} onClick={() => setEje(e.eje)}>
            <span className="mt-eje-name">
              {i + 1}. {e.eje}
            </span>
            <span className="mt-eje-meta">
              {plural(e.standards.length, 'estándar', 'estándares')} · {e.oaIds.length} OA involucrados
            </span>
          </button>
        ))}
      </div>
    </div>
      <div className="mt-std-filters">
        <span className="mt-muted small">Nivel mínimo del estándar:</span>
        <MtPills label="Nivel mínimo del estándar" value={nivel} onChange={setNivel} options={NIVEL_FILTROS.map((n) => ({ value: n.value, label: n.value ? n.label : `Todos (${plan.standards})` }))} />
        <label className="mt-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar estándar, tema o código OA..." aria-label="Buscar estándar, tema o código OA" />
        </label>
      </div>
      {shown.length === 0 ? <p className="mt-muted center">Ningún estándar coincide con los filtros.</p> : null}
      {shown.map((e) => (
        <section key={e.eje} className="mt-eje-section" aria-label={e.eje}>
          <h2 className="mt-eje-head">
            <span className="mt-eje-num">{plan.ejes.findIndex((x) => x.eje === e.eje) + 1}</span> {e.eje} <span className="mt-badge neutral">{plural(e.standards.length, 'estándar', 'estándares')}</span>
          </h2>
          {e.standards.map((p) => (
            <article key={p.std.id} className="mt-std-card accent" aria-label={`${p.std.codigo} ${p.std.tema}`}>
              <div className="mt-std-card-head">
                <div>
                  <div className="mt-badges">
                    <span className="mt-badge navy mono">{p.std.codigo}</span>
                    <strong className="mt-std-tema">{p.std.tema}</strong>
                    <StdBadge std={p.std} />
                  </div>
                  <p className="mt-muted small">
                    Involucra <strong>{plural(p.oas.length, 'OA', 'OA')} del curso</strong> ({p.conMaterial}/{p.oas.length} con material disponible en el banco)
                  </p>
                </div>
                <button className="mt-btn sm primary no-print" onClick={() => copy(standardText(p.std, p.oas, index.cursoName), 'Estándar copiado.')}>
                  <Copy size={13} aria-hidden="true" /> Copiar Estándar + {p.oas.length} OA
                </button>
              </div>
              <Tiers std={p.std} />
              <div className="mt-std-oas">
                <div className="mt-step">
                  Objetivos de Aprendizaje (OA) de {index.cursoName(curso)} que involucra este estándar ({p.oas.length})
                </div>
                {p.oas.map((o) => (
                  <div key={o.id} className="mt-std-oa">
                    <div className="mt-std-oa-head">
                      <strong className="mono">{o.codigo}</strong>
                      <span className="mt-badge neutral">{o.eje}</span>
                      {recursos(perOa.get(o.id) ?? 0)}
                      <span className="mt-badge neutral">Ref. MINEDUC: {unitLabel(o)}</span>
                      <span className="mt-row-actions push no-print">
                        <button className="mt-btn xs" onClick={() => copy(`${index.cursoName(o.curso)} ${o.codigo}: ${o.descripcion}`, 'OA copiado.')} aria-label={`Copiar ${o.codigo}`}>
                          <Copy size={12} aria-hidden="true" /> OA
                        </button>
                        <button className="mt-btn xs" onClick={() => openBancoWith({ curso: o.curso, asignatura: o.asignatura, oa: o.id })} aria-label={`Recursos de ${o.codigo}`}>
                          <BookOpen size={12} aria-hidden="true" /> Recursos
                        </button>
                      </span>
                    </div>
                    <p>{o.descripcion}</p>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </section>
      ))}
    </>
  );
}

/* ---------- Por curso y unidad ---------- */

function PorUnidad({ index, curso, asig, title, plan, perOa }: { index: CatalogIndex; curso: string; asig: string; title: string; plan: NonNullable<ReturnType<typeof annualPlan>>; perOa: Map<string, number> }) {
  const copy = useCopy();
  const tabs = unitTabs(index.cat, curso, asig);
  const [unidadSel, setUnidad] = useState('');
  const unidad = tabs.find((u) => u.unidad === unidadSel) ?? tabs[0];
  const [q, setQ] = useState('');
  const items = unidad ? unitOas(index.cat, curso, asig, unidad.unidad, q) : [];
  const indicadores = new Set(items.flatMap((u) => u.standards.map((s) => s.id))).size;
  if (!unidad) return <p className="mt-muted center">El programa no asigna unidades a los OA vinculados de este curso.</p>;
  return (
    <>
      <div className="mt-unitbar">
        <div className="mt-units" role="group" aria-label="Unidades">
          {tabs.map((u) => (
            <button key={u.unidad} className={`mt-unit ${u.unidad === unidad.unidad ? 'active' : ''}`} aria-pressed={u.unidad === unidad.unidad} onClick={() => setUnidad(u.unidad)}>
              <Layers size={14} aria-hidden="true" /> {u.etiqueta} <span className="tabular dim">({u.oas} OA)</span>
            </button>
          ))}
        </div>
        <label className="mt-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar OA o descriptor..." aria-label="Filtrar OA o descriptor" />
        </label>
      </div>
      <div className="mt-panel mt-std-unit-head">
        <div>
          <h2 className="mt-panel-title">
            <Award size={17} aria-hidden="true" /> {plan.documento} <span className={`mt-badge ${plan.vinculo === 'directo' ? 'ok' : 'navy'}`}>{VINCULO_CORTO[plan.vinculo]}</span>
          </h2>
          <p className="mt-muted">
            Curso evaluado por Estándares {plan.documento.replace(/^Estándares de Aprendizaje\s*[—-]\s*/, '')} · Cobertura oficial: <strong>{plan.tramo}</strong>
          </p>
          <div className="mt-badges">
            <Puntajes elemental={plan.puntajeElemental} adecuado={plan.puntajeAdecuado} />
            <span className="mt-badge neutral">
              {items.length} OA vinculados · {plural(indicadores, 'indicador único', 'indicadores únicos')} en {unidad.etiqueta}
            </span>
          </div>
        </div>
        <div className="mt-head-actions no-print">
          <button className="mt-btn sm primary" onClick={() => copy(unitText(title, unidad.etiqueta, items), 'Pauta de la unidad copiada.')}>
            <Copy size={14} aria-hidden="true" /> Copiar Pauta de la Unidad
          </button>
          <button className="mt-btn sm" onClick={() => openBancoWith({ curso, asignatura: asig, unidad: unidad.unidad })}>
            <BookOpen size={14} aria-hidden="true" /> Ver recursos en el banco
          </button>
        </div>
      </div>
      {items.length === 0 ? <p className="mt-muted center">Ningún OA coincide con el filtro.</p> : null}
      {items.map(({ oa, standards }) => (
        <article key={oa.id} className="mt-panel mt-unit-oa" aria-label={`${oa.codigo} de ${unidad.etiqueta}`}>
          <div className="mt-std-card-head">
            <div>
              <div className="mt-badges">
                <strong className="mono">{oa.codigo}</strong>
                <span className="mt-badge neutral">{oa.eje}</span>
                {recursos(perOa.get(oa.id) ?? 0, true)}
                <span className="mt-badge neutral">{plural(standards.length, 'estándar asociado', 'estándares asociados')}</span>
              </div>
              <p className="mt-oa-text">{oa.descripcion}</p>
            </div>
            <button className="mt-btn sm primary no-print" onClick={() => copy([`${oa.codigo}: ${oa.descripcion}`, ...standards.map((s) => standardText(s, [], index.cursoName))].join('\n\n'), 'OA y estándares copiados.')}>
              <Copy size={13} aria-hidden="true" /> Copiar OA + Estándares
            </button>
          </div>
          {standards.map((s) => (
            <div key={s.id} className="mt-std-block">
              <div className="mt-badges">
                <span className="mt-badge navy mono">{s.codigo}</span>
                <strong className="mt-std-tema">{s.tema}</strong>
                <span className="mt-badge neutral">{s.eje}</span>
              </div>
              <Tiers std={s} />
            </div>
          ))}
        </article>
      ))}
      <p className="mt-muted small">
        <Sparkles size={12} aria-hidden="true" /> Las orientaciones para preparar guías por OA de la plataforma anterior aún no están en el catálogo.
      </p>
    </>
  );
}

/* ---------- Por documento ---------- */

function PorDocumento({ index, docs, onOa }: { index: CatalogIndex; docs: ReturnType<typeof pruebas>; onOa: (oa: CatOa) => void }) {
  const [docId, setDoc] = useState(docs.find((d) => d.curso === '4b' && d.asignatura === 'Matemática')?.id ?? docs[0]?.id ?? '');
  const doc = docs.find((d) => d.id === docId) ?? docs[0];
  const [eje, setEje] = useState('');
  const [q, setQ] = useState('');
  if (!doc) return <p className="mt-muted center">El catálogo no trae documentos de estándares.</p>;
  const ejes = [...new Set(doc.standards.map((s) => s.eje))];
  const words = norm(q).split(/\s+/).filter(Boolean);
  const list = doc.standards.filter((s) => (!eje || s.eje === eje) && words.every((w) => norm(`${s.codigo} ${s.tema} ${s.descriptor_elemental} ${s.descriptor_adecuado} ${s.descriptor_sobre_adecuado}`).includes(w)));
  const first = doc.standards[0]!;
  return (
    <>
      <div className="mt-selector">
        <div className="mt-step">Selecciona uno de los {docs.length} documentos oficiales de estándares SIMCE</div>
        <div className="mt-pills mt-doc-pills">
          {docs.map((d) => (
            <button key={d.id} className={`mt-subject ${d.id === doc.id ? 'active' : ''}`} aria-pressed={d.id === doc.id} onClick={() => (setDoc(d.id), setEje(''))}>
              <span>{docShort(d.standards[0]!)}</span>
              <span className="mt-subject-count tabular">{d.standards.length}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-panel mt-std-doc-head">
        <h2 className="mt-panel-title">{first.documento}</h2>
        <p className="mt-muted">
          Cobertura oficial: <strong>{doc.tramo}</strong>
        </p>
        <div className="mt-tiers four">
          <div className="mt-tier ins">
            <span className="mt-tier-label">Insuficiente ({insuficienteText(doc.puntajeElemental).toLowerCase()})</span>
            <p>No alcanza los aprendizajes del nivel Elemental.</p>
          </div>
          <div className="mt-tier elem">
            <span className="mt-tier-label">Elemental ({doc.puntajeElemental})</span>
            <p>Logra parcialmente los aprendizajes del tramo.</p>
          </div>
          <div className="mt-tier adec">
            <span className="mt-tier-label">Adecuado ({doc.puntajeAdecuado})</span>
            <p>Logra lo exigido en el currículo para el tramo.</p>
          </div>
          <div className="mt-tier adv">
            <span className="mt-tier-label">Sobre adecuado / Expectativa curricular</span>
            <p>Supera lo exigido: transfiere a situaciones nuevas y menos familiares.</p>
          </div>
        </div>
      </div>
      <div className="mt-std-filters">
        <MtPills label="Eje" value={eje} onChange={setEje} options={[{ value: '', label: `Todos los ejes (${doc.standards.length})` }, ...ejes.map((e) => ({ value: e, label: e }))]} />
        <label className="mt-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar indicador..." aria-label="Buscar indicador" />
        </label>
      </div>
      {list.length === 0 ? <p className="mt-muted center">Ningún indicador coincide con los filtros.</p> : null}
      {list.map((s) => {
        const oas = tramoOas(index.cat, s.id);
        return (
          <article key={s.id} className="mt-panel mt-std-card" aria-label={`${s.codigo} ${s.tema}`}>
            <div className="mt-badges">
              <span className="mt-badge navy mono">{s.codigo}</span>
              <strong className="mt-std-tema">{s.tema}</strong>
              <span className="mt-badge neutral">{s.eje}</span>
              <span className="mt-badge ok">{oas.length} OA involucrados en el tramo</span>
            </div>
            <Tiers std={s} doc />
            {oas.length ? (
              <div className="mt-std-oas">
                <div className="mt-step">OA involucrados en los cursos del tramo (clic para abrir el plan anual del curso):</div>
                <div className="mt-oa-chips">
                  {oas.map(({ oa, vinculo }) => (
                    <button key={oa.id} className={`mt-oa-chip v-${vinculo}`} title={oa.descripcion} onClick={() => onOa(oa)}>
                      {index.cursoName(oa.curso)} · {oa.codigo}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </article>
        );
      })}
      <p className="mt-muted small">{fmtN(docs.reduce((n, d) => n + d.standards.length, 0))} indicadores en los documentos oficiales de la Agencia de Calidad de la Educación.</p>
    </>
  );
}
