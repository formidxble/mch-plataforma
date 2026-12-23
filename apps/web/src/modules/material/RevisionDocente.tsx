/**
 * Revisión de material por docente (solo UTP/admin): hallazgos de calidad del material de cada docente,
 * patrones recurrentes, pauta de retroalimentación y seguimiento de lo conversado.
 */
import { Copy, ExternalLink, Highlighter } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { driveLinks } from '../../lib/banco';
import { categoryLabel, counts, docsOf, EMPTY_REVIEW_FILTERS, feedbackText, filterReviews, findingsOf, FOLLOW_UP, highlightedFor, options, plural, SEVERITY, severityOf, sortTeachers, TEACHER_SORTS, teachersSummary, type ReviewFilters, type TeacherSort, type TeacherSummary } from '../../lib/revision';
import type { Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Empty, Page, Select, Status, TextInput } from '../../ui/kit';

const SEV_FILTERS: { value: ReviewFilters['severidad']; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'errores', label: 'Con errores' },
  { value: 'critico', label: 'Críticos' },
  { value: 'moderado', label: 'Moderados' },
  { value: 'limpio', label: 'Sin errores' },
];

export function RevisionDocente() {
  const { toast } = useApp();
  const t = useTables(['material_reviews']);
  const core = useTables(['users']);
  const users = useMemo(() => byId(core.data.users ?? []), [core.data.users]);
  const nameOf = (id: string) => personName(users.get(id));
  const all = t.data.material_reviews ?? [];
  const [f, setF] = useState<ReviewFilters>(EMPTY_REVIEW_FILTERS);
  const q = useDeferredValue(f.q);
  const [sort, setSort] = useState<TeacherSort>('criticos');
  const [sel, setSel] = useState('');
  const list = useMemo(() => filterReviews(all, { ...f, q }, nameOf), [all, f, q, users]);
  const teachers = useMemo(() => sortTeachers(teachersSummary(list, nameOf), sort), [list, sort, users]);
  const k = counts(list);
  const current = teachers.find((x) => x.key === sel) ?? teachers[0];
  const set = (key: keyof ReviewFilters) => (v: string) => setF((x) => ({ ...x, [key]: v }));

  const copyFeedback = async (tt: TeacherSummary) => {
    try {
      await navigator.clipboard.writeText(feedbackText(tt, docsOf(list, tt.key)));
      toast('Pauta de retroalimentación copiada.', 'ok');
    } catch {
      toast('No se pudo copiar.', 'error');
    }
  };

  return (
    <Page title="Revisión de material por docente" subtitle="Hallazgos de calidad en el material de cada docente y su seguimiento. Visible solo para UTP.">
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      {all.length === 0 && !t.loading ? (
        <Empty>No hay revisiones registradas.</Empty>
      ) : (
        <>
          <div className="rev-kpis" role="group" aria-label="Resumen">
            <Kpi label="Documentos revisados" value={k.total} />
            <Kpi label="Con errores" value={`${k.conErrores} (${k.tasa}%)`} />
            <Kpi label="Críticos" value={k.criticos} tone="danger" />
            <Kpi label="Moderados" value={k.moderados} tone="warn" />
            <Kpi label="Sin errores" value={k.limpios} tone="ok" />
            <Kpi label="Por conversar" value={k.porConversar} />
          </div>
          <div className="row wrap filters">
            <TextInput label="Buscar" value={f.q} onChange={set('q')} placeholder="Archivo, docente, hallazgo…" />
            <Select label="Año" value={f.anio} onChange={set('anio')} placeholder="Todos" options={options(all, 'anio')} />
            <Select label="Ciclo" value={f.ciclo} onChange={set('ciclo')} placeholder="Todos" options={options(all, 'ciclo')} />
            <Select label="Asignatura" value={f.asignatura} onChange={set('asignatura')} placeholder="Todas" options={options(all, 'asignatura')} />
          </div>
          <div className="row wrap filters">
            <span className="seg-buttons" role="group" aria-label="Severidad">
              {SEV_FILTERS.map((s) => (
                <button key={s.value || 'todos'} className={`seg-btn ${f.severidad === s.value ? 'on' : ''}`} aria-pressed={f.severidad === s.value} onClick={() => setF((x) => ({ ...x, severidad: s.value }))}>
                  {s.label}
                </button>
              ))}
            </span>
            <Select label="Ordenar docentes" value={sort} onChange={(v) => setSort(v as TeacherSort)} options={TEACHER_SORTS} />
          </div>
          {teachers.length === 0 ? (
            <Empty>Ningún documento coincide con los filtros.</Empty>
          ) : (
            <div className="rev-layout">
              <nav className="rev-teachers" aria-label="Docentes">
                {teachers.map((x) => (
                  <button key={x.key} className={`rev-teacher ${x.key === current?.key ? 'on' : ''}`} aria-pressed={x.key === current?.key} onClick={() => setSel(x.key)}>
                    <span className="rev-teacher-name">{x.name}</span>
                    <span className="rev-teacher-stats small">
                      {plural(x.total, 'doc', 'docs')} · <span className="danger-text">{plural(x.criticos, 'crítico', 'críticos')}</span> · {x.tasa}%
                    </span>
                    <span className="rev-bar" aria-hidden="true">
                      <span className="b-crit" style={{ width: `${(x.criticos / x.total) * 100}%` }} />
                      <span className="b-mod" style={{ width: `${(x.moderados / x.total) * 100}%` }} />
                    </span>
                  </button>
                ))}
              </nav>
              {current ? <TeacherDetail t={current} docs={docsOf(list, current.key)} onCopy={() => void copyFeedback(current)} /> : null}
            </div>
          )}
        </>
      )}
    </Page>
  );
}

function Kpi({ label, value, tone }: { label: string; value: number | string; tone?: 'danger' | 'warn' | 'ok' }) {
  return (
    <div className={`rev-kpi ${tone ? `t-${tone}` : ''}`}>
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function TeacherDetail({ t, docs, onCopy }: { t: TeacherSummary; docs: Rec[]; onCopy: () => void }) {
  return (
    <section className="rev-detail" aria-label={`Material de ${t.name}`}>
      <div className="row between wrap">
        <div>
          <h2 className="rev-title">{t.name}</h2>
          <p className="muted small">
            {plural(t.total, 'documento', 'documentos')} · {plural(t.criticos, 'crítico', 'críticos')} · {plural(t.moderados, 'moderado', 'moderados')} · {t.limpios} sin errores · {t.porConversar} por conversar
          </p>
        </div>
        <button className="ghost" onClick={onCopy}>
          <Copy size={15} aria-hidden="true" /> Copiar pauta de retroalimentación
        </button>
      </div>
      {t.categories.length ? (
        <div className="chips-row" aria-label="Patrones recurrentes">
          {t.categories.map(([c, n]) => (
            <span key={c} className="chip static">
              {categoryLabel(c)} · {n}
            </span>
          ))}
        </div>
      ) : null}
      <div className="rev-docs">
        {docs.map((r) => (
          <ReviewCard key={r.id} r={r} teacherKey={t.key} />
        ))}
      </div>
    </section>
  );
}

function ReviewCard({ r, teacherKey }: { r: Rec; teacherKey: string }) {
  const { sync, run } = useApp();
  const sev = severityOf(r.severity);
  const fs = findingsOf(r);
  const open = driveLinks(r)?.open;
  const hl = highlightedFor(r, teacherKey);
  const [note, setNote] = useState(str(r.follow_note));
  const save = (follow_up: string, follow_note = note) => run(() => sync.mutate([{ table: 'material_reviews', op: 'upsert', id: r.id, expectedRev: r.rev, data: { ...r, follow_up, follow_note } }]), 'Seguimiento guardado.');
  return (
    <article className={`rev-doc sev-${sev}`} aria-label={str(r.name)}>
      <header className="rev-doc-head">
        <span>
          <strong>{str(r.name)}</strong>
          <span className="muted small block">{[str(r.curso), str(r.asignatura), str(r.tipo), r.anio ? String(r.anio) : ''].filter(Boolean).join(' · ')}</span>
        </span>
        <Badge tone={SEVERITY[sev].tone}>{SEVERITY[sev].label}</Badge>
      </header>
      {fs.length ? (
        <ul className="rev-findings">
          {fs.map((x, i) => (
            <li key={i} className={x.severidad === 'critico' ? 'crit' : ''}>
              <span className="rev-cat">{categoryLabel(x.categoria)}</span> {x.titulo}
              {x.evidencia ? <span className="block muted small">{x.evidencia}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {r.objetivo_declarado || r.contenido_real || r.recomendacion ? (
        <details className="rev-more">
          <summary>Objetivo declarado, contenido y sugerencia</summary>
          <dl className="kv">
            {r.objetivo_declarado ? (
              <>
                <dt>Objetivo declarado</dt>
                <dd>{str(r.objetivo_declarado)}</dd>
              </>
            ) : null}
            {r.contenido_real ? (
              <>
                <dt>Contenido del documento</dt>
                <dd>{str(r.contenido_real)}</dd>
              </>
            ) : null}
            {r.recomendacion ? (
              <>
                <dt>Sugerencia</dt>
                <dd>{str(r.recomendacion)}</dd>
              </>
            ) : null}
          </dl>
        </details>
      ) : null}
      <footer className="row wrap between rev-doc-foot">
        <span className="row wrap">
          {open ? (
            <a className="button-like ghost small" href={open} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={13} aria-hidden="true" /> Abrir original
            </a>
          ) : null}
          {hl ? (
            <a className="button-like ghost small" href={`https://drive.google.com/file/d/${hl}/view`} target="_blank" rel="noopener noreferrer">
              <Highlighter size={13} aria-hidden="true" /> Copia con hallazgos
            </a>
          ) : null}
        </span>
        {sev !== 'limpio' ? (
          <span className="row wrap rev-follow">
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
            <input className="rev-note" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== str(r.follow_note) && void save(str(r.follow_up) || 'pendiente', note)} placeholder="Nota (sin datos de estudiantes)" aria-label={`Nota de seguimiento de ${str(r.name)}`} />
          </span>
        ) : null}
      </footer>
    </article>
  );
}
