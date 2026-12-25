/**
 * Cambiar una reunión fija, taller o reforzamiento (`weekly_matrix`) desde una línea de la Semana: solo ese día
 * (quitarla o, si es reunión, reemplazarla por una actividad con su título y detalle), desde una fecha en
 * adelante o en todas las semanas. Cada cambio se guarda con `expectedRev` y se puede deshacer.
 */
import { useState } from 'react';
import { isoWeekday } from '../../lib/dates';
import { endFrom, skipDate } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Modal } from '../../ui/kit';

const DAYS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

export interface Undoable {
  table: string;
  rec: Rec;
  rev: number;
  text: string;
}

export function CambiarFija({ m, date, space, onChangeDay, onEditAll, onDone, onClose }: { m: Rec; date: string; space: string; onChangeDay: () => void; onEditAll: () => void; onDone: (u: Undoable) => void; onClose: () => void }) {
  const { sync, run } = useApp();
  const [ending, setEnding] = useState(false);
  const [from, setFrom] = useState(date);
  const meeting = m.category === 'REUNION_FIJA';
  const day = `${DAYS[isoWeekday(date)]?.toLowerCase() ?? ''} ${dayMonth(date)}`;

  const write = async (op: 'upsert' | 'delete', data: Rec | null, text: string) => {
    const res = await run(() =>
      sync.mutate([
        op === 'upsert'
          ? {
              table: 'weekly_matrix',
              op,
              id: m.id,
              expectedRev: m.rev,
              data: data!,
            }
          : { table: 'weekly_matrix', op, id: m.id, expectedRev: m.rev },
      ]),
    );
    if (!res?.[0]) return;
    onDone({ table: 'weekly_matrix', rec: m, rev: res[0].rev, text });
    onClose();
  };
  const skip = () => void write('upsert', skipDate(m, date), `Quitada solo el ${dayMonth(date)}`);
  const removeAll = () => void write('delete', null, 'Eliminada de todas las semanas');
  const end = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return;
    const next = endFrom(m, from);
    if (!next) return void write('delete', null, 'No alcanzó a hacerse: eliminada');
    void write('upsert', next, `Deja de hacerse desde el ${dayMonth(from)}; las semanas anteriores la siguen mostrando`);
  };

  if (ending)
    return (
      <Modal title={`Eliminar · ${str(m.title)}`} onClose={onClose}>
        <div className="act-form fija-info">
          <p>¿Desde cuándo deja de hacerse? Las semanas anteriores la siguen mostrando (Semana, Calendario y PDF).</p>
          <label className="fld fija-desde">
            <span className="fld-l">Deja de hacerse desde</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <p className="muted sm">«Todas las semanas» la borra también de las semanas pasadas.</p>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn del-btn" onClick={removeAll}>
            Todas las semanas
          </button>
          <span className="grow" />
          <button type="button" className="btn dark" disabled={!from} onClick={end}>
            Desde esa fecha en adelante
          </button>
        </div>
      </Modal>
    );

  return (
    <Modal title={str(m.title)} onClose={onClose}>
      <div className="fija-info">
        <p className="muted">
          {DAYS[isoWeekday(date)]} {dayMonth(date)} · {str(m.start)}–{str(m.end)}
          {space ? ` · ${space}` : ''}
        </p>
        {meeting ? (
          <p>
            Al cambiarla solo este día, la reunión de esa semana toma el <b>título</b> que escribas y sus <b>líneas</b> (detalle por horario); la reunión fija no se repite ese día.
          </p>
        ) : null}
        <p>
          <b>Quitar solo esta semana</b> la saca del {day}; las demás semanas siguen igual.
          <br />
          <b>Terminar desde este día</b> la deja de hacer desde el {day} en adelante; las semanas anteriores la conservan.
        </p>
      </div>
      <div className="modal-foot">
        <button type="button" className="btn del-btn" onClick={skip}>
          Quitar solo esta semana
        </button>
        <button type="button" className="btn del-btn" onClick={() => setEnding(true)}>
          Terminar desde este día
        </button>
        <span className="grow" />
        {meeting ? (
          <button type="button" className="btn dark" onClick={onChangeDay}>
            Cambiar solo el {day}
          </button>
        ) : null}
        <button type="button" className="btn" onClick={onEditAll}>
          {meeting ? 'Cambiar' : 'Editar'} todas las semanas
        </button>
      </div>
    </Modal>
  );
}
