/**
 * Revisión docente (solo UTP/admin), como en la plataforma anterior: auditoría del material por ciclo y docente,
 * patrones de error consolidados y fichas por documento con objetivo declarado, contenido detectado, hallazgos y
 * sugerencia; más el seguimiento de lo conversado con cada docente.
 */
import { AlertCircle, ClipboardCopy, Download, ExternalLink, Eye, OctagonAlert, Printer, Search, Users } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { driveLinks } from '../../lib/banco';
import { CATEGORY_LABEL, CATEGORY_SHORT, categoryLabel, counts, docsOf, EMPTY_REVIEW_FILTERS, feedbackText, filterReviews, findingsOf, FOLLOW_UP, highlightedFor, options, plural, SEVERITY, severityOf, sortTeachers, TEACHER_SORTS, teacherKeys, teachersSummary, type ReviewFilters, type TeacherSort, type TeacherSummary } from '../../lib/revision';
import type { Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { MtPills, useCopy } from './bancoComun';

const CICLOS_REV = ['1° Ciclo', '2° Ciclo', 'Enseñanza Media'];
const TEACHERS_SHOWN = 11;
const PAGE = 60;
const SEV_OPTIONS: { value: ReviewFilters['severidad']; label: string }[] = [
  { value: 'errores', label: 'Con errores (Críticos + Moderados)' },
  { value: 'critico', label: 'Solo Críticos' },
  { value: 'moderado', label: 'Solo Moderados' },
  { value: 'limpio', label: 'Sin errores relevantes' },
  { value: '', label: 'Todos los documentos' },
];
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export function RevisionDocente() {
  const copy = useCopy();
  const t = useTables(['material_reviews']);
  const core = useTables(['users']);
  const users = useMemo(() => byId(core.data.users ?? []), [core.data.users]);
  const nameOf = (id: string) => personName(users.get(id));
  const all = t.data.material_reviews ?? [];
  const [f, setF] = useState<ReviewFilters>({ ...EMPTY_REVIEW_FILTERS, severidad: 'errores' });
  const q = useDeferredValue(f.q);
  const [ciclo, setCiclo] = useState('');
  const [curso, setCurso] = useState('');
  const [cat, setCat] = useState('');
  const [teacherQ, setTeacherQ] = useState('');
  const [sort, setSort] = useState<TeacherSort>('criticos');
  const [sel, setSel] = useState('');
  const [allTeachers, setAllTeachers] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const inCiclo = useMemo(() => all.filter((r) => !ciclo || r.ciclo === ciclo), [all, ciclo]);
  const teachers = useMemo(() => sortTeachers(teachersSummary(inCiclo, nameOf), sort), [inCiclo, sort, users]);
  const teacherList = teachers.filter((x) => !teacherQ.trim() || x.name.toLowerCase().includes(teacherQ.trim().toLowerCase()));
  const current = teachers.find((x) => x.key === sel) ?? null;
  const docs = useMemo(() => {
    const base = filterReviews(inCiclo, { ...f, q }, nameOf).filter((r) => (!curso || r.curso === curso) && (!cat || (Array.isArray(r.categories) && r.categories.includes(cat))));
    return current ? docsOf(base, current.key) : sortDocs(base);
  }, [inCiclo, f, q, curso, cat, current, users]);
  const k = counts(all);
  const kc = counts(inCiclo);
  const anios = options(all, 'anio');
  const catCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of inCiclo) for (const c of Array.isArray(r.categories) ? (r.categories as string[]) : []) m.set(c, (m.get(c) ?? 0) + 1);
    return m;
  }, [inCiclo]);
  /** Tono de cada categoría según la severidad que más se repite en sus hallazgos (como los colores de la plataforma anterior). */
  const catTone = useMemo(() => {
    const crit = new Map<string, number>();
    const all = new Map<string, number>();
    for (const r of inCiclo)
      for (const x of findingsOf(r)) {
        all.set(x.categoria, (all.get(x.categoria) ?? 0) + 1);
        if (x.severidad === 'critico') crit.set(x.categoria, (crit.get(x.categoria) ?? 0) + 1);
      }
    return (c: string): 'err' | 'warn' => ((crit.get(c) ?? 0) * 2 > (all.get(c) ?? 0) ? 'err' : 'warn');
  }, [inCiclo]);
  const teachersIn = (c: string) => new Set(all.filter((r) => r.ciclo === c).flatMap(teacherKeys)).size;
  const set = (key: keyof ReviewFilters) => (v: string) => (setF((x) => ({ ...x, [key]: v })), setLimit(PAGE));

  const meeting = () => {
    const list = current ? [current] : teachers.slice(0, 10);
    copy(list.map((tt) => feedbackText(tt, docsOf(inCiclo, tt.key))).join('\n\n———\n\n'), 'Pauta de reunión copiada.');
  };
  const exportCsv = () => {
    const head = ['Archivo', 'Docentes', 'Año', 'Ciclo', 'Curso', 'Asignatura', 'Tipo', 'Severidad', 'Categorías', 'Seguimiento'];
    const rows = docs.map((r) => [str(r.name), teacherKeys(r).map((x) => (x.startsWith('nombre:') ? x.slice(7) : nameOf(x))).join('; '), r.anio, str(r.ciclo), str(r.curso), str(r.asignatura), str(r.tipo), SEVERITY[severityOf(r.severity)].label, (Array.isArray(r.categories) ? (r.categories as string[]) : []).map(categoryLabel).join('; '), FOLLOW_UP.find((x) => x.value === (r.follow_up || 'pendiente'))?.label ?? '']);
    const blob = new Blob([`\ufeff${[head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'revision-docente.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (all.length === 0 && !t.loading) {
    return (
      <section className="mt-page" aria-label="Revisión docente">
        <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
        <div className="mt-panel mt-empty">
          <p className="strong">No hay revisiones registradas.</p>
          <p>Cuando UTP cargue la auditoría del material docente, aparecerá aquí por ciclo y docente.</p>
        </div>
      </section>
    );
  }
  const years = anios.map((a) => a.value).sort();

  return (
    <section className="mt-page" aria-label="Revisión docente">
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <div className="mt-panel mt-rev-top">
        <div className="mt-badges">
          <span className="mt-rev-kicker">
            <OctagonAlert size={14} aria-hidden="true" /> Auditoría Curricular UTP{years.length ? ` · ${years.join('–')}` : ''}
          </span>
          <span className="mt-badge navy">
            {plural(teachers.length, 'docente', 'docentes')} · {plural(k.total, 'documento auditado', 'documentos auditados')}
          </span>
          <span className="mt-badge warn">
            {k.conErrores} con hallazgos ({plural(k.criticos, 'crítico', 'críticos')} · {plural(k.moderados, 'moderado', 'moderados')})
          </span>
        </div>
        <h2 className="mt-rev-title">Revisión Exhaustiva de Material Docente — Coherencia OA y Calidad Técnica</h2>
        <p className="mt-rev-desc">Evaluación documento por documento del material pedagógico por ciclo y docente, contrastado contra el catálogo oficial de OA MINEDUC. Los documentos con hallazgos tienen una copia destacada para conversar con cada docente, sin mover los originales.</p>
        <div className="mt-head-actions no-print">
          <button className="mt-btn sm" onClick={meeting}>
            <ClipboardCopy size={14} aria-hidden="true" /> Copiar pauta reunión
          </button>
          <button className="mt-btn sm" onClick={exportCsv}>
            <Download size={14} aria-hidden="true" /> Exportar CSV
          </button>
          <button className="mt-btn sm" onClick={() => window.print()}>
            <Printer size={14} aria-hidden="true" /> Imprimir
          </button>
        </div>
        <div className="mt-rev-kpis" role="group" aria-label="Resumen">
          <span>
            Documentos revisados <strong>{kc.total}</strong>
          </span>
          <span>
            Con errores <strong>{`${kc.conErrores} (${kc.tasa}%)`}</strong>
          </span>
          <span className="err">
            Críticos <strong>{kc.criticos}</strong>
          </span>
          <span className="warn">
            Moderados <strong>{kc.moderados}</strong>
          </span>
          <span className="ok">
            Sin errores <strong>{kc.limpios}</strong>
          </span>
          <span>
            Por conversar <strong>{kc.porConversar}</strong>
          </span>
        </div>
        <MtPills
          label="Ciclo"
          value={ciclo}
          onChange={(v) => (setCiclo(v), setSel(''), setLimit(PAGE))}
          options={[{ value: '', label: `Todos los ciclos (${all.length})` }, ...CICLOS_REV.map((c) => ({ value: c, label: `${c} (${teachersIn(c)} prof. · ${all.filter((r) => r.ciclo === c).length} docs)` }))]}
        />
        <div className="mt-rev-teacher-tools">
          <label className="mt-search">
            <Search size={15} aria-hidden="true" />
            <input type="search" value={teacherQ} onChange={(e) => setTeacherQ(e.target.value)} placeholder="Filtrar docente..." aria-label="Filtrar docente" />
          </label>
          <select aria-label="Ordenar docentes" value={sort} onChange={(e) => setSort(e.target.value as TeacherSort)}>
            {TEACHER_SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                Ordenar: {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className="mt-rev-grid" role="group" aria-label="Docentes">
          <button className={`mt-rev-card all ${!current ? 'active' : ''}`} aria-pressed={!current} onClick={() => setSel('')}>
            <span className="mt-rev-card-top">
              <strong>
                <Users size={13} aria-hidden="true" /> Vista consolidada ({teachers.length} doc.)
              </strong>
              <span className="mt-badge navy">{plural(kc.total, 'doc', 'docs')}</span>
            </span>
            <span className="mt-badges">
              <span className="mt-badge err">{plural(kc.criticos, 'crítico', 'críticos')}</span>
              <span className="mt-badge warn">{plural(kc.moderados, 'moderado', 'moderados')}</span>
              <span className="mt-badge ok">{plural(kc.limpios, 'limpio', 'limpios')}</span>
            </span>
            <span className="mt-muted small">{kc.tasa}% con observaciones (incluye trabajos en dupla)</span>
          </button>
          {(allTeachers ? teacherList : teacherList.slice(0, TEACHERS_SHOWN)).map((x) => (
            <TeacherCard key={x.key} t={x} docs={docsOf(inCiclo, x.key)} active={current?.key === x.key} onClick={() => (setSel(current?.key === x.key ? '' : x.key), setLimit(PAGE))} />
          ))}
        </div>
        {teacherList.length > TEACHERS_SHOWN ? (
          <button className="mt-btn sm mt-center" onClick={() => setAllTeachers((v) => !v)}>
            {allTeachers ? 'Ver menos docentes' : `Ver todos los docentes (${teacherList.length})`}
          </button>
        ) : null}
      </div>

      <div className="mt-panel mt-rev-patterns">
        <div className="mt-panel-head">
          <h2 className="mt-panel-title">Patrones de error detectados — {current ? current.name : `Consolidado (${plural(teachers.length, 'docente', 'docentes')})`}</h2>
          <span className="mt-summary">
            {years.map((y) => {
              const c = counts(inCiclo.filter((r) => String(r.anio) === y));
              return (
                <span key={y} className="mt-rev-year">
                  <strong>{y}:</strong> {c.total} docs ({c.criticos} crít. · {c.moderados} mod. · {c.tasa}%)
                </span>
              );
            })}
          </span>
        </div>
        <MtPills label="Categoría" value={cat} onChange={(v) => (setCat(v), setLimit(PAGE))} options={[{ value: '', label: 'Todas las categorías' }, ...Object.keys(CATEGORY_LABEL).filter((c) => catCounts.get(c)).map((c) => ({ value: c, tone: catTone(c), label: (
                <>
                  {CATEGORY_LABEL[c]} <strong>({catCounts.get(c)})</strong>
                </>
              ) }))]} />
      </div>

      <div className="mt-panel mt-form-panel">
        <label className="mt-search big">
          <Search size={16} aria-hidden="true" />
          <input type="search" value={f.q} onChange={(e) => set('q')(e.target.value)} placeholder="Buscar por archivo, docente, OA, tema o palabra clave del error..." aria-label="Buscar en la revisión" />
        </label>
        <div className="mt-form-grid c5">
          <select aria-label="Severidad" value={f.severidad} onChange={(e) => set('severidad')(e.target.value)}>
            {SEV_OPTIONS.map((o) => (
              <option key={o.value || 'todos'} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select aria-label="Ciclo de los documentos" value={ciclo} onChange={(e) => (setCiclo(e.target.value), setSel(''))}>
            <option value="">Todos los ciclos</option>
            {CICLOS_REV.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select aria-label="Año" value={f.anio} onChange={(e) => set('anio')(e.target.value)}>
            <option value="">Todos los años</option>
            {anios.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
          <select aria-label="Curso" value={curso} onChange={(e) => (setCurso(e.target.value), setLimit(PAGE))}>
            <option value="">Todos los cursos</option>
            {[...new Set(inCiclo.map((r) => str(r.curso)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select aria-label="Asignatura" value={f.asignatura} onChange={(e) => set('asignatura')(e.target.value)}>
            <option value="">Todas las asignaturas</option>
            {options(inCiclo, 'asignatura').map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
        </div>
        <p className="mt-muted small" role="status">
          Mostrando <strong>{Math.min(limit, docs.length)}</strong> de <strong>{docs.length}</strong> documentos que cumplen los filtros{current ? ` · ${current.name}` : ''}.
        </p>
        {current ? (
          <button className="mt-btn sm" onClick={() => copy(feedbackText(current, docsOf(inCiclo, current.key)), 'Pauta de retroalimentación copiada.')}>
            <ClipboardCopy size={14} aria-hidden="true" /> Copiar pauta de retroalimentación de {current.name}
          </button>
        ) : null}
      </div>

      <div className="mt-rev-docs" role="region" aria-label={current ? `Material de ${current.name}` : 'Documentos revisados'}>
        {docs.length === 0 ? <p className="mt-muted center">Ningún documento coincide con los filtros.</p> : null}
        {docs.slice(0, limit).map((r) => (
          <ReviewCard key={r.id} r={r} teacherKey={current?.key ?? teacherKeys(r)[0] ?? ''} nameOf={nameOf} />
        ))}
        {docs.length > limit ? (
          <button className="mt-btn mt-center" onClick={() => setLimit((n) => n + PAGE)}>
            Mostrar más documentos ({docs.length - limit} restantes)
          </button>
        ) : null}
      </div>
    </section>
  );
}

function sortDocs(list: Rec[]): Rec[] {
  const rank = { critico: 0, moderado: 1, limpio: 2 } as const;
  return list.slice().sort((a, b) => rank[severityOf(a.severity)] - rank[severityOf(b.severity)] || Number(b.anio ?? 0) - Number(a.anio ?? 0) || str(a.name).localeCompare(str(b.name), 'es'));
}

function TeacherCard({ t, docs, active, onClick }: { t: TeacherSummary; docs: Rec[]; active: boolean; onClick: () => void }) {
  const years = [...new Set(docs.map((r) => String(r.anio ?? '')).filter(Boolean))].sort();
  const ciclos = [...new Set(docs.map((r) => str(r.ciclo)).filter(Boolean))];
  return (
    <button className={`mt-rev-card ${active ? 'active' : ''}`} aria-pressed={active} onClick={onClick}>
      <span className="mt-rev-card-top">
        <strong>{t.name}</strong>
        <span className="mt-badge navy">{plural(t.total, 'doc', 'docs')}</span>
      </span>
      <span className="mt-badges">
        <span className="mt-badge err">{plural(t.criticos, 'crítico', 'críticos')}</span>
        <span className="mt-badge warn">{plural(t.moderados, 'moderado', 'moderados')}</span>
        <span className="mt-badge ok">{plural(t.limpios, 'limpio', 'limpios')}</span>
      </span>
      <span className="mt-rev-bar" aria-hidden="true">
        <span className="crit" style={{ width: `${(t.criticos / t.total) * 100}%` }} />
        <span className="mod" style={{ width: `${(t.moderados / t.total) * 100}%` }} />
      </span>
      <span className="small">
        <strong>{t.tasa}%</strong> con hallazgos{years.length ? ` · ${years.map((y) => `${y} (${docs.filter((r) => String(r.anio) === y).length})`).join(' / ')}` : ''}
      </span>
      <span className="mt-rev-tags">
        {t.categories.slice(0, 3).map(([c, n]) => (
          <span key={c} className="mt-rev-tag">
            {CATEGORY_SHORT[c] ?? categoryLabel(c)} ({n})
          </span>
        ))}
      </span>
      <span className="mt-rev-tags">
        {ciclos.map((c) => (
          <span key={c} className="mt-rev-tag navy">
            {c}
          </span>
        ))}
      </span>
    </button>
  );
}

function ReviewCard({ r, teacherKey, nameOf }: { r: Rec; teacherKey: string; nameOf: (id: string) => string }) {
  const { sync, run } = useApp();
  const sev = severityOf(r.severity);
  const fs = findingsOf(r);
  const open = driveLinks(r)?.open;
  const hl = highlightedFor(r, teacherKey);
  const [note, setNote] = useState(str(r.follow_note));
  const [showPreview, setShowPreview] = useState(false);
  const save = (follow_up: string, follow_note = note) => run(() => sync.mutate([{ table: 'material_reviews', op: 'upsert', id: r.id, expectedRev: r.rev, data: { ...r, follow_up, follow_note } }]), 'Seguimiento guardado.');
  const names = teacherKeys(r).map((k) => (k.startsWith('nombre:') ? k.slice(7) : nameOf(k) || k));
  const hlUrl = hl ? `https://drive.google.com/file/d/${hl}/view` : '';
  return (
    <article className={`mt-panel mt-rev-doc sev-${sev}`} aria-label={str(r.name)}>
      <header className="mt-rev-doc-head">
        <div>
          <div className="mt-badges">
            <span className={`mt-badge ${sev === 'critico' ? 'err' : sev === 'moderado' ? 'warn' : 'ok'}`}>
              {sev === 'limpio' ? null : <AlertCircle size={11} aria-hidden="true" />} {SEVERITY[sev].label}
            </span>
            {names.map((n) => (
              <span key={n} className="mt-badge navy">
                {n}
              </span>
            ))}
            {[r.anio ? String(r.anio) : '', str(r.curso), str(r.asignatura), str(r.tipo)].filter(Boolean).map((x) => (
              <span key={x} className="mt-rev-meta">
                {x}
              </span>
            ))}
            {r.code ? <span className="mt-rev-meta mono">{str(r.code)}</span> : null}
          </div>
          <h4 className="mt-rev-doc-name">{str(r.name)}</h4>
        </div>
        <div className="mt-row-actions no-print">
          {hl ? (
            <button className="mt-btn sm primary" onClick={() => setShowPreview((v) => !v)} aria-pressed={showPreview}>
              <Eye size={14} aria-hidden="true" /> Vista previa (destacado)
            </button>
          ) : null}
          {open ? (
            <a className="mt-btn sm" href={open} target="_blank" rel="noopener noreferrer">
              Original <ExternalLink size={12} aria-hidden="true" />
            </a>
          ) : null}
          {hl ? (
            <a className="mt-btn sm" href={hlUrl} target="_blank" rel="noopener noreferrer">
              Destacado en Drive <ExternalLink size={12} aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </header>
      {showPreview && hl ? <iframe className="mt-rev-frame" src={`https://drive.google.com/file/d/${hl}/preview`} title={`Copia destacada de ${str(r.name)}`} /> : null}
      {r.objetivo_declarado || r.contenido_real ? (
        <div className="mt-rev-compare">
          <div>
            <span className="mt-tier-label">Objetivo / OA declarado en el documento</span>
            <p>{str(r.objetivo_declarado) || '—'}</p>
          </div>
          <div>
            <span className="mt-tier-label">Contenido / ítems reales detectados</span>
            <p>{str(r.contenido_real) || '—'}</p>
          </div>
        </div>
      ) : null}
      {fs.length ? (
        <ul className="mt-rev-findings">
          {fs.map((x, i) => (
            <li key={i} className={x.severidad === 'critico' ? 'crit' : 'mod'}>
              <span className="mt-rev-cat">{categoryLabel(x.categoria)}</span> <strong>{x.titulo}</strong>
              {x.evidencia ? <span className="block">{x.evidencia}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {r.recomendacion ? (
        <div className="mt-rev-rec">
          <strong>Sugerencia de retroalimentación:</strong> {str(r.recomendacion)}
        </div>
      ) : null}
      {sev !== 'limpio' ? (
        <footer className="mt-rev-follow no-print">
          <label className="small">
            Seguimiento{' '}
            <select value={str(r.follow_up) || 'pendiente'} onChange={(e) => void save(e.target.value)} aria-label={`Seguimiento de ${str(r.name)}`}>
              {FOLLOW_UP.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
          <input value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== str(r.follow_note) && void save(str(r.follow_up) || 'pendiente', note)} placeholder="Nota (sin datos de estudiantes)" aria-label={`Nota de seguimiento de ${str(r.name)}`} />
        </footer>
      ) : null}
    </article>
  );
}
