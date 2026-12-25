/** Pedir acceso a una entrevista reservada y responder las solicitudes. El servidor decide quién puede compartir. */
import { useState } from 'react';
import { formatDate, formatDateTime } from '../../../../lib/dates';
import { solicitudesDe, type Solicitud } from '../../../../lib/libroEntrevistas';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Badge, Empty } from '../../../../ui/kit';
import { ElegirPersonas, EnlaceEstudiante, href, type Datos } from './datos';

const ESTADO: Record<string, string> = { pendiente: 'Solicitud enviada. Quien registró la verá al entrar al Libro.', compartida: 'Acceso concedido.', rechazada: 'Su solicitud no fue aceptada.' };

export function PedirAcceso({ e }: { e: Rec }) {
  const { call, run, sync } = useApp();
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const estado = str(e.solicitud);
  if (e.restricted !== true) return null;
  const enviar = async () => {
    setBusy(true);
    try {
      const r = await run(() => call('API_LIBRO', 'event.requestAccess', { id: e.id, motivo: motivo.trim() }), 'Solicitud enviada.');
      if (!r) return;
      setAbierto(false);
      await run(() => sync.sync(['student_events']));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ent-acceso">
      {estado ? <p className="small muted">{ESTADO[estado] ?? ''}</p> : null}
      {estado === 'pendiente' ? null : abierto ? (
        <div className="row wrap">
          <input aria-label="Por qué necesita leerla" placeholder="Por qué necesita leerla" maxLength={500} value={motivo} onChange={(x) => setMotivo(x.target.value)} />
          <button type="button" className="small" disabled={busy || motivo.trim().length < 5} onClick={() => void enviar()}>
            Enviar
          </button>
          <button type="button" className="ghost small" onClick={() => setAbierto(false)}>
            Cancelar
          </button>
        </div>
      ) : (
        <button type="button" className="ghost small" onClick={() => setAbierto(true)}>
          {estado === 'rechazada' ? 'Volver a pedir acceso' : 'Pedir acceso'}
        </button>
      )}
    </div>
  );
}

export function Solicitudes({ d }: { d: Datos }) {
  const { user, call, run, sync } = useApp();
  const [busy, setBusy] = useState('');
  const lista = solicitudesDe(d.events);
  const pendientes = lista.filter((x) => x.estado === 'pendiente');
  const resueltas = lista.filter((x) => x.estado !== 'pendiente');
  const mias = d.events.filter((e) => e.kind === 'entrevista' && e.author_id === user.id && e.restricted !== true && e.status !== 'anulado' && str(e.confidentiality) !== 'normal' && str(e.confidentiality) !== '').sort((a, b) => str(b.date).localeCompare(str(a.date)));

  const decidir = async (ev: Rec, userId: string, allow: boolean) => {
    setBusy(`${ev.id}${userId}`);
    try {
      const ok = await run(() => call('API_LIBRO', 'event.setAccess', { id: ev.id, user_id: userId, allow }), allow ? 'Acceso concedido.' : 'Acceso denegado.');
      if (ok) await run(() => sync.sync(['student_events', 'evidences']));
    } finally {
      setBusy('');
    }
  };
  const fila = (x: Solicitud) => (
    <li key={`${x.ev.id}${x.userId}`} className="ent-cita">
      <div className="ent-cita-h">
        <strong>{d.persona(x.userId) || 'Funcionario'}</strong>
        <Badge tone={x.estado === 'pendiente' ? 'warn' : x.estado === 'compartida' ? 'ok' : 'neutral'}>{x.estado === 'pendiente' ? 'Pendiente' : x.estado === 'compartida' ? 'Con acceso' : 'No aceptada'}</Badge>
        <span className="muted small">{formatDateTime(x.at)}</span>
      </div>
      <p>
        <a href={href('ficha', x.ev.id)}>Registro del {formatDate(x.ev.date)}</a> · <EnlaceEstudiante d={d} id={x.ev.student_id} />
      </p>
      <p className="small">Motivo: {x.motivo}</p>
      <div className="ent-acciones">
        {x.estado !== 'compartida' ? (
          <button className="small" disabled={busy !== ''} onClick={() => void decidir(x.ev, x.userId, true)}>
            Dar acceso
          </button>
        ) : null}
        {x.estado !== 'rechazada' ? (
          <button className="ghost small" disabled={busy !== ''} onClick={() => void decidir(x.ev, x.userId, false)}>
            {x.estado === 'compartida' ? 'Quitar acceso' : 'No aceptar'}
          </button>
        ) : null}
      </div>
    </li>
  );
  return (
    <>
      <section className="lib-card">
        <h2 className="lib-h2">Solicitudes por responder ({pendientes.length})</h2>
        {pendientes.length ? <ul className="ent-lista">{pendientes.map(fila)}</ul> : <Empty>No hay solicitudes pendientes.</Empty>}
      </section>
      <section className="lib-card ent-sep">
        <h2 className="lib-h2">Mis entrevistas reservadas ({mias.length})</h2>
        {mias.length ? (
          <ul className="ent-lista">
            {mias.map((e) => (
              <li key={e.id} className="ent-cita">
                <p>
                  <a href={href('ficha', e.id)}>{formatDate(e.date)}</a> · <EnlaceEstudiante d={d} id={e.student_id} />
                </p>
                <ElegirPersonas
                  label="Pueden leerla"
                  d={d}
                  excluir={[user.id]}
                  value={Array.isArray(e.shared_with) ? (e.shared_with as string[]) : []}
                  onChange={(v) => {
                    const antes = Array.isArray(e.shared_with) ? (e.shared_with as string[]) : [];
                    const nueva = v.find((x) => !antes.includes(x));
                    const quitada = antes.find((x) => !v.includes(x));
                    if (busy === '' && (nueva || quitada)) void decidir(e, (nueva ?? quitada)!, !!nueva);
                  }}
                />
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No tiene entrevistas reservadas.</Empty>
        )}
      </section>
      {resueltas.length ? (
        <section className="lib-card ent-sep">
          <h2 className="lib-h2">Respondidas</h2>
          <ul className="ent-lista">{resueltas.slice(0, 40).map(fila)}</ul>
        </section>
      ) : null}
    </>
  );
}
