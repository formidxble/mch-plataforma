/** Aviso al entrar al Libro con lo propio por atender. Al cerrarlo no vuelve en la sesión. */
import { Bell, X } from 'lucide-react';
import { useState } from 'react';
import { todayIso } from '../../../../lib/dates';
import { avisoEntrada, hayAviso } from '../../../../lib/libroEntrevistas';
import { can } from '../../../../lib/nav';
import { useApp, useTables } from '../../../../ui/context';
import { BASE, href } from './datos';

const clave = (id: string) => `mch.libro.aviso.${id}`;
const leido = (id: string) => {
  try {
    return sessionStorage.getItem(clave(id)) === '1';
  } catch {
    return false;
  }
};
const n = (x: number, uno: string, varios: string) => `${x} ${x === 1 ? uno : varios}`;

export function AvisoLibro({ path }: { path: string }) {
  const { user } = useApp();
  const [cerrado, setCerrado] = useState(() => leido(user.id));
  const enabled = !cerrado && can(user, 'libro.view_fichas');
  const t = useTables(['student_events', 'agreements'], { enabled });
  if (!enabled || path === '/acuerdos' || path.startsWith(BASE)) return null;
  const a = avisoEntrada(t.data.agreements ?? [], t.data.student_events ?? [], user.id, todayIso());
  if (!hayAviso(a)) return null;
  const cerrar = () => {
    try {
      sessionStorage.setItem(clave(user.id), '1');
    } catch {
      /* sin sessionStorage: solo se cierra en esta vista */
    }
    setCerrado(true);
  };
  return (
    <aside className="ent-aviso" aria-label="Por atender">
      <Bell size={18} aria-hidden="true" />
      <ul>
        {a.vencidos.length ? (
          <li>
            <a href={href('acuerdos')} className="error-text">
              {n(a.vencidos.length, 'acuerdo vencido', 'acuerdos vencidos')}
            </a>
          </li>
        ) : null}
        {a.porVencer.length ? (
          <li>
            <a href={href('acuerdos')}>{n(a.porVencer.length, 'acuerdo vence', 'acuerdos vencen')} en 7 días</a>
          </li>
        ) : null}
        {a.citasHoy.length ? (
          <li>
            <a href={href()}>{n(a.citasHoy.length, 'entrevista', 'entrevistas')} hoy</a>
          </li>
        ) : null}
        {a.citasPorCerrar.length ? (
          <li>
            <a href={href()}>{n(a.citasPorCerrar.length, 'entrevista pasada', 'entrevistas pasadas')} sin cerrar</a>
          </li>
        ) : null}
        {a.solicitudes ? (
          <li>
            <a href={href('solicitudes')}>{n(a.solicitudes, 'solicitud', 'solicitudes')} para leer una entrevista reservada</a>
          </li>
        ) : null}
      </ul>
      <button type="button" className="icon" aria-label="Cerrar aviso" onClick={cerrar}>
        <X size={18} aria-hidden="true" />
      </button>
    </aside>
  );
}
