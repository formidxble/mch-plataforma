/**
 * Revisión de datos («modo secreto» de la plataforma publicada): errores de datos, cosas por revisar y datos por
 * completar, calculados desde las tablas migradas (`lib/revisionDatos.ts`). «Ignorar» vale para esta sesión
 * del navegador (`sessionStorage`); «Corregir» lleva a la pantalla donde se edita el dato.
 */
import { AlertTriangle, Pencil } from 'lucide-react';
import { useMemo, useState } from 'react';
import { GROUPS, type Finding, type Group, reviewData, SEVERITY_LABEL, type Severity, sortFindings } from '../../lib/revisionDatos';
import { can, NAV } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { useSelectedDay } from '../../lib/vista';
import { str, useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { AbsenceEditor } from './Ausencia';
import './tramites.css';

const IGNORED_KEY = 'mch:revision-ignoradas';
/** Tipo de dato que el panel «Acciones pendientes» pide mostrar al abrir la revisión. */
export const REVIEW_GROUP_KEY = 'mch:revision-grupo';
/** Pestaña que «Corregir» abre en Datos y nóminas. */
export const DATOS_TAB_KEY = 'mch:datos-tab';

const readIgnored = (): Set<string> => {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(IGNORED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
};

/** Hallazgos de la revisión con los datos sincronizados (solo gestión los usa). */
export function useFindings(enabled = true): { findings: Finding[]; loading: boolean; error: string | null; refresh: () => void; data: { absences: Rec[]; users: Rec[] } } {
  const core = useTables(['users', 'courses', 'spaces'], { enabled });
  const g = useTables(['schedule_blocks', 'weekly_matrix', 'absences', 'calendar_events', 'school_weeks'], { enabled });
  const findings = useMemo(
    () =>
      enabled
        ? reviewData({
            users: core.data.users ?? [],
            courses: core.data.courses ?? [],
            spaces: core.data.spaces ?? [],
            blocks: g.data.schedule_blocks ?? [],
            matrix: g.data.weekly_matrix ?? [],
            absences: g.data.absences ?? [],
            events: g.data.calendar_events ?? [],
            weeks: g.data.school_weeks ?? [],
          })
        : [],
    [enabled, core.data, g.data],
  );
  return {
    findings,
    loading: core.loading || g.loading,
    error: core.error ?? g.error,
    refresh: () => void Promise.all([core.refresh(), g.refresh()]),
    data: { absences: g.data.absences ?? [], users: core.data.users ?? [] },
  };
}

const KPI: { sev: Severity; label: [string, string]; cls: string }[] = [
  { sev: 'error', label: ['Errores', 'de datos'], cls: 'err' },
  { sev: 'aviso', label: ['Cosas', 'por revisar'], cls: 'warn' },
  { sev: 'info', label: ['Datos', 'por completar'], cls: 'info' },
];
const SEV_TAG: Record<Severity, string> = { error: 'red', aviso: 'amber', info: 'blue' };

export function RevisionDatos() {
  const { user } = useApp();
  const [, setDay] = useSelectedDay();
  const r = useFindings();
  const [ignored, setIgnored] = useState(readIgnored);
  const [showIgnored, setShowIgnored] = useState(false);
  const [sev, setSev] = useState<Severity | null>(null);
  const [group, setGroup] = useState<Group | null>(() => {
    const g = sessionStorage.getItem(REVIEW_GROUP_KEY);
    sessionStorage.removeItem(REVIEW_GROUP_KEY);
    return GROUPS.includes(g as Group) ? (g as Group) : null;
  });
  const [limit, setLimit] = useState(60);
  const [absence, setAbsence] = useState<Rec | null>(null);

  const all = useMemo(() => sortFindings(r.findings), [r.findings]);
  const pool = all.filter((f) => (showIgnored ? ignored.has(f.key) : !ignored.has(f.key)));
  const bySev = pool.filter((f) => !sev || f.severity === sev);
  const shown = bySev.filter((f) => !group || f.group === group);
  const count = (s: Severity) => pool.filter((f) => f.severity === s).length;
  // Las pestañas por tipo de dato muestran siempre el total (como la plataforma publicada); la lista combina ambos filtros.
  const groupCount = (g: Group) => pool.filter((f) => f.group === g).length;

  const toggleIgnore = (f: Finding) => {
    const next = new Set(ignored);
    if (next.has(f.key)) next.delete(f.key);
    else next.add(f.key);
    setIgnored(next);
    try {
      sessionStorage.setItem(IGNORED_KEY, JSON.stringify([...next]));
    } catch {
      /* sin sessionStorage */
    }
  };

  const hasRoute = (p: string) => NAV.some((i) => i.path === p && i.visible(user));
  const toDatos = (tab: string) => {
    sessionStorage.setItem(DATOS_TAB_KEY, tab);
    navigate('/datos');
  };
  const fix = (f: Finding) => {
    if (f.table === 'absences') {
      const a = r.data.absences.find((x) => x.id === f.id);
      if (a) return setAbsence(a);
    }
    if (f.table === 'users') return can(user, 'core.users') ? navigate('/admin/usuarios') : toDatos('funcionarios');
    if (f.table === 'schedule_blocks') return hasRoute('/horarios') ? navigate('/horarios') : toDatos('funcionarios');
    if (f.table === 'courses') return toDatos('cursos');
    if (f.table === 'spaces') return toDatos('espacios');
    if (f.table === 'weekly_matrix') return toDatos('matriz');
    if (f.table === 'school_weeks') return toDatos('semanas');
    if (f.table === 'calendar_events') {
      const date = /\d{4}-\d{2}-\d{2}/.exec(f.detail)?.[0];
      if (date) setDay(date);
      return navigate(hasRoute('/calendario') ? '/calendario' : '/semana');
    }
  };

  return (
    <section className="page act tram-page rev-page">
      <header className="page-head">
        <div>
          <h1>Revisión de datos</h1>
          <p className="muted">
            Modo secreto · {showIgnored ? `${pool.length} ignorada${pool.length === 1 ? '' : 's'}` : `${pool.length} cosa${pool.length === 1 ? '' : 's'} por revisar`}
          </p>
        </div>
        <div className="row">
          <button className={`btn${showIgnored ? ' dark' : ''}`} aria-pressed={showIgnored} onClick={() => setShowIgnored((x) => !x)}>
            {showIgnored ? 'Ver pendientes' : 'Ver ignoradas'}
          </button>
          <button className="btn" onClick={() => navigate('/hoy')}>
            Salir
          </button>
        </div>
      </header>
      <Status loading={r.loading} error={r.error} onRetry={r.refresh} />
      <div className="rev-kpis">
        {KPI.map((k) => (
          <button key={k.sev} className={`rev-kpi ${k.cls}${sev === k.sev ? ' on' : ''}`} aria-pressed={sev === k.sev} onClick={() => setSev((s) => (s === k.sev ? null : k.sev))}>
            <span className="rev-ico" aria-hidden="true">
              {k.sev === 'aviso' ? <AlertTriangle size={18} /> : k.sev === 'info' ? <Pencil size={16} /> : null}
            </span>
            <span className="rev-kl">
              {k.label[0]}
              <br />
              {k.label[1]}
            </span>
            <b className="rev-kn">{count(k.sev)}</b>
          </button>
        ))}
      </div>
      <div className="pills" role="group" aria-label="Tipo de dato">
        <button className={`pill${group === null ? ' on' : ''}`} aria-pressed={group === null} onClick={() => setGroup(null)}>
          Todo <span className="cnt">{pool.length}</span>
        </button>
        {GROUPS.filter((g) => groupCount(g) > 0 || group === g).map((g) => (
          <button key={g} className={`pill${group === g ? ' on' : ''}`} aria-pressed={group === g} onClick={() => setGroup(g)}>
            {g} <span className="cnt">{groupCount(g)}</span>
          </button>
        ))}
      </div>
      <div className="card g-card rev-card">
        {shown.length === 0 ? <p className="rev-ok">✓ Nada pendiente en esta selección.</p> : null}
        <ul className="rev-l">
          {shown.slice(0, limit).map((f) => (
            <li key={f.key}>
              <span className={`tag ${SEV_TAG[f.severity]}`}>{SEVERITY_LABEL[f.severity]}</span>
              <div className="rev-t">
                <b>{f.title}</b>
                <span className="muted">{f.detail}</span>
                <small>{f.group}</small>
              </div>
              <button className="btn dark sm" onClick={() => fix(f)}>
                <Pencil size={13} aria-hidden="true" /> Corregir
              </button>
              <button className="btn sm" onClick={() => toggleIgnore(f)}>
                {showIgnored ? 'Restaurar' : 'Ignorar'}
              </button>
            </li>
          ))}
        </ul>
        {shown.length > limit ? (
          <button className="btn sm rev-more" onClick={() => setLimit((n) => n + 60)}>
            Mostrar {Math.min(60, shown.length - limit)} más (quedan {shown.length - limit})
          </button>
        ) : null}
      </div>
      {absence ? <AbsenceEditor record={absence} users={r.data.users} defaultDate={str(absence.date_from)} onClose={() => setAbsence(null)} /> : null}
    </section>
  );
}
