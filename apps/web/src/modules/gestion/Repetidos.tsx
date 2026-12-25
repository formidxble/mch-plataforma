/**
 * Eventos repetidos: hitos del calendario mensual que también están como actividad de la semana (mismo día y
 * nombre). Al unirlos queda uno solo: el hito con la hora y el detalle de la actividad semanal.
 */
import { useState } from 'react';
import { mergePair } from '../../lib/choques';
import { SECTION_LABEL } from '../../lib/detalle';
import { sectionOf } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Modal } from '../../ui/kit';

const key = ([a, b]: [Rec, Rec]) => `${a.id}|${b.id}`;

export function RepetidosModal({ pairs, onClose }: { pairs: [Rec, Rec][]; onClose: () => void }) {
  const { sync, run } = useApp();
  const [sel, setSel] = useState(() => new Set(pairs.map(key)));
  const toggle = (k: string) =>
    setSel((x) => {
      const out = new Set(x);
      if (out.has(k)) out.delete(k);
      else out.add(k);
      return out;
    });
  const chosen = pairs.filter((p) => sel.has(key(p)));
  const merge = async () => {
    if (!chosen.length) return;
    const ops = chosen.flatMap(([a, b]) => [
      {
        table: 'calendar_events',
        op: 'upsert' as const,
        id: a.id,
        expectedRev: a.rev,
        data: mergePair(a, b),
      },
      {
        table: 'calendar_events',
        op: 'delete' as const,
        id: b.id,
        expectedRev: b.rev,
      },
    ]);
    const n = chosen.length;
    const ok = await run(() => sync.mutate(ops), `${n} evento${n === 1 ? '' : 's'} unido${n === 1 ? '' : 's'}.`);
    if (ok) onClose();
  };
  const line = (e: Rec, what: string) => (
    <span className="rep-t">
      <i>{what}:</i> {str(e.title)}
      {str(e.time) ? ` · ${str(e.time)}` : ''} <i>({SECTION_LABEL[sectionOf(e)]})</i>
    </span>
  );
  return (
    <Modal title={`Eventos repetidos (${pairs.length})`} onClose={onClose} wide>
      <p className="muted">
        Cada par es un hito del calendario mensual y una actividad de la semana con el mismo nombre y día. Al unirlos queda uno solo: en el mensual se ve con el nombre del hito y en la semana lleva la hora y el detalle de la actividad. Desmarca los que no sean
        el mismo evento.
      </p>
      <div className="rep-acts">
        <button type="button" className="btn sm" onClick={() => setSel(new Set(pairs.map(key)))}>
          Marcar todos
        </button>
        <button type="button" className="btn sm" onClick={() => setSel(new Set())}>
          Desmarcar todos
        </button>
      </div>
      <div className="rep-list">
        {pairs.map((p) => (
          <label key={key(p)} className="rep-par">
            <input type="checkbox" checked={sel.has(key(p))} onChange={() => toggle(key(p))} aria-label={`Unir ${str(p[0].title)} del ${dayMonth(str(p[0].date))}`} />
            <span>
              <span className="rep-f">{dayMonth(str(p[0].date))}</span>
              {line(p[0], 'Mensual')}
              {line(p[1], 'Semana')}
            </span>
          </label>
        ))}
      </div>
      <div className="modal-foot">
        <span className="grow" />
        <button type="button" className="btn dark" disabled={!chosen.length} onClick={() => void merge()}>
          Unir marcados{chosen.length ? ` (${chosen.length})` : ''}
        </button>
      </div>
    </Modal>
  );
}
