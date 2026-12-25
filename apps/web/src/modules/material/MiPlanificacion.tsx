/**
 * Mi planificación de clase: los materiales elegidos con «Planificar», ordenados por momento de la clase,
 * con sus OA MINEDUC reunidos automáticamente, para copiar a Classroom, descargar o imprimir. Se puede
 * llevar a una clase del Planificador de unidades (guardado en el servidor).
 */
import { Copy, Download, ExternalLink, Eye, NotebookPen, Printer, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { boardAsigKey, cursoKey, driveUrls, tipoOf } from '../../lib/bancoCiclos';
import { MOMENTS, planShareText, type Moment, type PlanOa } from '../../lib/miPlanificacion';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp, useTables } from '../../ui/context';
import { Modal, Select } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { MtHead, useBanco, useCopy } from './bancoComun';
import { VistaPrevia } from './VistaPrevia';
import { usePlan } from './usePlan';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function MiPlanificacion() {
  const { user, toast } = useApp();
  const data = useBanco();
  const { plan, update, clear } = usePlan();
  const copy = useCopy();
  const [preview, setPreview] = useState<Rec | null>(null);
  const [toUnit, setToUnit] = useState(false);
  const canPlan = can(user, 'material.plan_edit') || can(user, 'material.relocate');

  const items = useMemo(() => plan.items.map((it) => ({ ...it, m: data.byId.get(it.materialId) })).filter((x): x is typeof x & { m: Rec } => Boolean(x.m)), [plan.items, data.byId]);
  const oas = useMemo((): PlanOa[] => {
    const seen = new Map<string, PlanOa>();
    for (const { m } of items) {
      const curso = data.labels.curso(cursoKey(m));
      const asig = data.labels.asig(boardAsigKey(m));
      for (const id of arr(m.oas)) {
        const o = data.index?.oa.get(id);
        if (!seen.has(id)) seen.set(id, { curso, asig, codigo: o?.codigo ?? id, descripcion: o?.descripcion ?? 'Objetivo oficial del Programa de Estudio MINEDUC.' });
      }
    }
    return [...seen.values()];
  }, [items, data]);
  const text = () => planShareText(plan, oas, items.map(({ m, moment, note }) => ({ name: s(m.name), detail: [tipoOf(m), data.unitOf(m)].filter(Boolean).join(' · '), url: driveUrls(m)?.open ?? '', note, moment })));
  const download = () => {
    const blob = new Blob([text()], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'planificacion_clase_marina_de_chile.md';
    a.click();
    URL.revokeObjectURL(url);
  };
  const setItem = (id: string, patch: { moment?: Moment; note?: string }) => update({ items: plan.items.map((x) => (x.materialId === id ? { ...x, ...patch } : x)) });
  const empty = items.length === 0;

  return (
    <section className="mt-page mt-plan" aria-label="Mi planificación de clase">
      <MtHead title="Mi Planificación de Clase" subtitle="Organiza tus materiales elegidos por momento de la clase, reúne automáticamente sus OA MINEDUC oficiales e imprime o comparte tu secuencia." />
      <div className="mt-toolbar no-print">
        <button className="mt-btn" disabled={empty} onClick={() => copy(text(), 'Planificación copiada para Classroom o correo')}>
          <Copy size={14} aria-hidden="true" /> Copiar para Classroom
        </button>
        <button className="mt-btn" disabled={empty} onClick={download}>
          <Download size={14} aria-hidden="true" /> Descargar Ficha
        </button>
        <button className="mt-btn primary" disabled={empty} onClick={() => window.print()}>
          <Printer size={14} aria-hidden="true" /> Imprimir / Guardar PDF
        </button>
        {!empty && canPlan ? (
          <button className="mt-btn" onClick={() => setToUnit(true)}>
            <NotebookPen size={14} aria-hidden="true" /> Llevar al Planificador
          </button>
        ) : null}
        {!empty ? (
          <button
            className="mt-btn"
            onClick={() => {
              clear();
              toast('Planificación vaciada', 'info');
            }}
          >
            <Trash2 size={14} aria-hidden="true" /> Vaciar
          </button>
        ) : null}
      </div>

      <div className="mt-panel mt-plan-head">
        <div className="mt-plan-fields">
          {(
            [
              ['title', 'Título de la clase o secuencia', 'Ej. Secuencia Unidad 2 — Funciones y Gráficos'],
              ['courseLabel', 'Curso y Asignatura', 'Ej. 2° Medio A-B · Matemática'],
              ['teacher', 'Docente', 'Tu nombre'],
              ['dateRange', 'Fechas / Semanas', 'Ej. Semanas 1 y 2 de Mayo'],
            ] as const
          ).map(([key, label, ph]) => (
            <label key={key} className="mt-field">
              <span className="mt-step">{label}</span>
              <input placeholder={ph} value={plan[key]} onChange={(e) => update({ [key]: e.target.value })} />
            </label>
          ))}
        </div>
        <label className="mt-field">
          <span className="mt-step">Notas metodológicas, estrategias DUA o recordatorios</span>
          <textarea rows={2} placeholder="Anota aquí orientaciones de inicio, trabajo colaborativo, tiempos o materiales complementarios..." value={plan.methodNotes} onChange={(e) => update({ methodNotes: e.target.value })} />
        </label>
      </div>

      {empty ? (
        <div className="mt-panel mt-plan-empty">
          <h2>Tu bandeja de planificación está vacía</h2>
          <p>
            Mientras exploras el <strong>Banco Docente</strong> o el <strong>Buscador Global</strong>, haz clic en <strong>"Planificar"</strong> en cualquier guía, presentación, lectura o prueba para armar tu clase aquí (se guarda automáticamente en esta pestaña del navegador).
          </p>
          <button className="mt-btn primary" onClick={() => navigate('/banco')}>
            Explorar Banco Docente
          </button>
        </div>
      ) : (
        <>
          {oas.length ? (
            <div className="mt-panel mt-plan-oas">
              <div className="mt-step">Objetivos de Aprendizaje MINEDUC cubiertos en esta planificación ({oas.length})</div>
              <div className="mt-plan-oa-list">
                {oas.map((o) => (
                  <div key={`${o.curso}-${o.asig}-${o.codigo}`} className="mt-oa-card">
                    <strong className="mono">{o.codigo}</strong> <span className="mt-muted">({o.curso} · {o.asig})</span>
                    <div>{o.descripcion}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          <div className="mt-moments">
            {MOMENTS.map((mom) => {
              const list = items.filter((x) => x.moment === mom.id);
              return (
                <div key={mom.id} className="mt-moment">
                  <div>
                    <div className="mt-moment-title">
                      {mom.title} ({list.length})
                    </div>
                    <div className="mt-muted small">{mom.subtitle}</div>
                  </div>
                  {list.length === 0 ? <div className="mt-moment-empty">Sin recursos asignados a este momento.</div> : null}
                  {list.map(({ m, note }) => {
                    const links = driveUrls(m);
                    return (
                      <div key={m.id} className="mt-moment-item">
                        <div className="mt-chips">
                          <span className="mt-badge navy">{tipoOf(m)}</span>
                          {data.unitOf(m) ? <span className="mt-badge neutral">{data.unitOf(m)}</span> : null}
                        </div>
                        <div className="mt-title sm">{s(m.name)}</div>
                        <div className="mt-muted small">
                          {data.labels.curso(cursoKey(m))} · {data.labels.asig(boardAsigKey(m))}
                        </div>
                        <input className="no-print" placeholder="Nota para este recurso (ej. 20 min en parejas)..." value={note} onChange={(e) => setItem(m.id, { note: e.target.value })} aria-label={`Nota para ${s(m.name)}`} />
                        {note ? <div className="mt-moment-note print-only">Nota: {note}</div> : null}
                        <div className="mt-row-actions no-print">
                          <select value={mom.id} onChange={(e) => setItem(m.id, { moment: e.target.value as Moment })} aria-label="Cambiar momento de clase">
                            {MOMENTS.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.short}
                              </option>
                            ))}
                          </select>
                          <button className="mt-btn sm" onClick={() => setPreview(m)}>
                            <Eye size={12} aria-hidden="true" /> Ver
                          </button>
                          {links ? (
                            <a className="mt-btn sm" href={links.open} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${s(m.name)} en Drive`}>
                              <ExternalLink size={12} aria-hidden="true" />
                            </a>
                          ) : null}
                          <button className="mt-btn sm" onClick={() => update({ items: plan.items.filter((x) => x.materialId !== m.id) })} aria-label={`Quitar ${s(m.name)}`}>
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </>
      )}
      {preview ? <VistaPrevia material={preview} data={data} onClose={() => setPreview(null)} /> : null}
      {toUnit ? <LlevarAlPlanificador ids={items.map((x) => x.m.id)} onClose={() => setToUnit(false)} /> : null}
    </section>
  );
}

interface LessonLike {
  numero?: number;
  objetivo?: string;
  material_ids?: string[];
  [k: string]: unknown;
}

/** Lleva los materiales de Mi planificación a una clase (nueva o existente) de una unidad del Planificador. */
function LlevarAlPlanificador({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const plans = useTables(['unit_plannings']);
  const data = useBanco();
  const curator = can(user, 'material.relocate');
  const mine = (plans.data.unit_plannings ?? []).filter((p) => p.author_id === user.id || curator).sort((a, b) => str(a.title).localeCompare(str(b.title), 'es'));
  const [planId, setPlanId] = useState('');
  const [lesson, setLesson] = useState('nueva');
  const unit = mine.find((p) => p.id === planId);
  const lessons = (Array.isArray(unit?.lessons) ? unit!.lessons : []) as LessonLike[];
  const add = async () => {
    if (!unit) return;
    const next: LessonLike[] = lesson === 'nueva' ? [...lessons, { numero: lessons.length + 1, fecha_estimada: '', objetivo: '', actividades: '', evaluacion: '', material_ids: ids }] : lessons.map((l, i) => (String(i) === lesson ? { ...l, material_ids: [...new Set([...(l.material_ids ?? []), ...ids])] } : l));
    const ok = await run(() => sync.mutate([{ table: 'unit_plannings', op: 'upsert', id: unit.id, expectedRev: unit.rev, data: { ...unit, lessons: next } }]), 'Material agregado a la clase.');
    if (ok) {
      onClose();
      navigate(`/planificador/${encodeURIComponent(unit.id)}`);
    }
  };
  return (
    <Modal title={`Llevar al Planificador (${ids.length})`} onClose={onClose} wide>
      <div className="form">
        {mine.length === 0 ? (
          <p className="muted small">
            Aún no tiene planificaciones. <a href={`#/planificador/${newId('upl_')}`}>Crear una unidad</a>
          </p>
        ) : (
          <div className="row wrap">
            <Select label="Planificación" value={planId} placeholder="Elegir unidad…" onChange={(v) => (setPlanId(v), setLesson('nueva'))} options={mine.map((p) => ({ value: p.id, label: `${str(p.title) || 'Sin título'} · ${data.labels.curso(str(p.curso))}` }))} />
            {unit ? <Select label="Clase" value={lesson} onChange={setLesson} options={[...lessons.map((l, i) => ({ value: String(i), label: `Clase ${i + 1}${l.objetivo ? `: ${String(l.objetivo).slice(0, 50)}` : ''}` })), { value: 'nueva', label: '+ Nueva clase' }]} /> : null}
          </div>
        )}
        <div className="row end">
          <button className="ghost" onClick={() => navigate('/planificador')}>
            Ver mis unidades
          </button>
          <button onClick={() => void add()} disabled={!unit}>
            Agregar a la clase
          </button>
        </div>
      </div>
    </Modal>
  );
}
