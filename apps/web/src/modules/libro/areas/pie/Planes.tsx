/** Planes de un estudiante o de un curso: lista con lo que falta y vence, y el editor. Se usa en las fichas y en «PIE y planes». */
import { FileText, Plus } from 'lucide-react';
import { useState } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { areaLabel } from '../../../../lib/eventForm';
import { variablesDe } from '../../../../lib/libroConfig';
import { avance, ESTADOS_PLAN, faltaPlan, leerPlan, logro, nombrePlan, participaEnPlan, puedeEditarPlan, tiposPosibles, vencePlan } from '../../../../lib/libroPlanes';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Badge } from '../../../../ui/kit';
import { useBase, type Base } from '../cartas/comun';
import { EditorPlan, type TitularPlan } from './EditorPlan';

export function FilaPlan({ plan, base, titular, onOpen }: { plan: Rec; base: Base; titular?: string; onOpen: () => void }) {
  const { user } = useApp();
  if (plan.restricted === true)
    return (
      <li className="sin-marca">
        <div className="dato">
          {titular ? <strong>{titular}</strong> : null}
          <span className="linea1">Plan reservado · {areaLabel(str(plan.area))}</span>
        </div>
      </li>
    );
  const d = leerPlan(plan);
  const falta = faltaPlan(d);
  const vence = vencePlan(d, todayIso(), variablesDe(base.config).dias_aviso);
  const a = avance(d.actions);
  const pct = logro(d.evaluation);
  const activo = puedeEditarPlan(user, plan) || participaEnPlan(user, plan);
  return (
    <li className="sin-marca">
      <div className="dato">
        <strong>{titular ? `${titular} · ${nombrePlan(plan)}` : nombrePlan(plan)}</strong>
        <span className="linea1">
          <Badge tone={d.status === 'vigente' ? 'ok' : d.status === 'borrador' ? 'warn' : 'neutral'}>{ESTADOS_PLAN.find((e) => e.value === d.status)?.label}</Badge>
          {d.approval?.estado === 'aprobado' ? <Badge tone="ok">Aprobado</Badge> : null}
          {d.approval?.estado === 'observado' ? <Badge tone="warn">Con observaciones</Badge> : null}
          {[formatDate(d.desde), formatDate(d.hasta)].filter(Boolean).join(' al ')}
          {a.total ? ` · ${a.cumplidas} de ${a.total} acciones cumplidas` : ''}
          {pct !== null ? ` · logro ${pct} %` : ''}
        </span>
        {d.objective ? <span className="small">{d.objective}</span> : null}
        {vence.map((v, i) => (
          <span key={i} className="linea1">
            <Badge tone={v.tono}>{v.texto}</Badge>
          </span>
        ))}
        {falta.length ? <span className="muted small">Falta: {falta.join(', ').toLowerCase()}</span> : null}
      </div>
      <div className="ca-acc">
        <button type="button" className="ghost small" onClick={onOpen}>
          <FileText size={14} aria-hidden="true" /> {activo ? 'Abrir' : 'Ver'}
        </button>
      </div>
    </li>
  );
}

export function PlanesDe({ titular, plans }: { titular: TitularPlan; plans: Rec[] }) {
  const { user } = useApp();
  const base = useBase();
  const [abierto, setAbierto] = useState<Rec | 'nuevo' | null>(null);
  const lista = plans.slice().sort((a, b) => Number(/cerrad|finaliz/i.test(str(a.status))) - Number(/cerrad|finaliz/i.test(str(b.status))) || b.rev - a.rev);
  return (
    <>
      <ul className="ca-lista">
        {lista.map((p) => (
          <FilaPlan key={p.id} plan={p} base={base} onOpen={() => setAbierto(p)} />
        ))}
      </ul>
      {lista.length === 0 ? <p className="lib-vacio">Sin planes registrados.</p> : null}
      {tiposPosibles(user, titular.scope).length ? (
        <button type="button" className="lib-btn" onClick={() => setAbierto('nuevo')}>
          <Plus size={15} aria-hidden="true" /> Nuevo plan
        </button>
      ) : null}
      {abierto ? <EditorPlan base={base} plan={abierto === 'nuevo' ? null : abierto} titular={titular} onClose={() => setAbierto(null)} /> : null}
    </>
  );
}
