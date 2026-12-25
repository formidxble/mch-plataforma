/**
 * Un registro del libro como en la plataforma anterior: tipo, «Sensible», fecha, estudiante, datos, acuerdos
 * (con «Marcar como cumplido»), adjuntos, marca de seguimiento, autor y las acciones Editar y Anular para quien puede.
 * Lo reservado (`restricted: true`, ya redactado por el servidor) solo muestra que existe.
 */
import { Ban, CheckCircle2, Circle, Flag, Lock, Paperclip, Pencil } from 'lucide-react';
import { useState } from 'react';
import { areaLabel, kindLabel } from '../../lib/eventForm';
import { anulado, etiquetaEvento, fechaCorta, filasEvento, nombreLista, opAcuerdo, opAnular, puedeEditarEvento, seguimientoEv, sensibleEv, tipoDeEvento } from '../../lib/libroRegistro';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { personName, str, useApp } from '../../ui/context';
import { downloadBase64 } from '../../ui/kit';
import { PedirAcceso } from './areas/entrevistas/Acceso';
import { useLibro } from './RegistroModal';

export interface CardCtx {
  students: Map<string, Rec>;
  courses: Map<string, Rec>;
  users: Map<string, Rec>;
  /** Acuerdos por `event_id`. */
  acuerdos: Map<string, Rec[]>;
  /** Archivos adjuntos (`evidences`) por `event_id`. */
  adjuntos?: Map<string, Rec[]>;
}

export function agruparAcuerdos(list: Rec[]): Map<string, Rec[]> {
  const out = new Map<string, Rec[]>();
  for (const a of list) {
    const k = str(a.event_id);
    if (!k || a.kind === 'entrevista') continue;
    out.set(k, [...(out.get(k) ?? []), a]);
  }
  return out;
}

export function RegistroCard({ e, ctx, conEstudiante, ancho }: { e: Rec; ctx: CardCtx; conEstudiante?: boolean; ancho?: boolean }) {
  const { user, sync, run, call } = useApp();
  const { editar } = useLibro();
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const tag = etiquetaEvento(e);
  const st = ctx.students.get(str(e.student_id));
  const reservado = e.restricted === true;
  const acuerdos = ctx.acuerdos.get(e.id) ?? [];
  const adjuntos = ctx.adjuntos?.get(e.id) ?? [];
  const puede = puedeEditarEvento(user, e);
  const puedeAcuerdo = can(user, 'libro.create_events') && !anulado(e);
  const autor = personName(ctx.users.get(str(e.author_id)));
  const anulacion = e.anulacion && typeof e.anulacion === 'object' ? (e.anulacion as Record<string, unknown>) : null;

  const anular = async () => {
    setBusy(true);
    try {
      const ok = await run(() => sync.mutate([opAnular(e, motivo, user.id, Date.now())]), 'Registro anulado.');
      if (ok) setAnulando(false);
    } finally {
      setBusy(false);
    }
  };
  const descargar = async (a: Rec) => {
    const res = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id: a.id }));
    if (res) downloadBase64(res.name, res.mimeType, res.dataBase64);
  };
  const toggle = (a: Rec) => void run(() => sync.mutate([opAcuerdo(a, a.status === 'cumplido' ? 'pendiente' : 'cumplido', user.id, Date.now())]), a.status === 'cumplido' ? 'Acuerdo reabierto.' : 'Acuerdo cumplido.');

  return (
    <article className={`reg ${anulado(e) ? 'is-anulado' : ''} ${ancho ? 'ancho' : ''}`}>
      <div className="reg-h">
        <span className={`reg-tag ${tag.tono}`}>{tag.label}</span>
        {sensibleEv(e) ? (
          <span className="reg-sens" title="Registro sensible">
            <Lock size={13} aria-hidden="true" /> Sensible
          </span>
        ) : null}
        {seguimientoEv(e) && !reservado ? (
          <span className="reg-seg" title="Marcado para seguimiento">
            <Flag size={13} aria-hidden="true" /> Seguimiento
          </span>
        ) : null}
        {anulado(e) ? <span className="reg-tag err">Anulado</span> : null}
        <span className="reg-f">{fechaCorta(e.date)}</span>
      </div>
      {conEstudiante && st ? (
        <a className="reg-est" href={`#/estudiantes/${encodeURIComponent(st.id)}`}>
          {nombreLista(st)} <span className="muted">· {str(ctx.courses.get(str(st.course_id))?.name)}</span>
        </a>
      ) : null}
      {reservado ? (
        <p className="reg-res">
          <strong>Registro reservado</strong>
          <span className="muted small">
            {e.confidentiality === 'area' ? ` · Del área ${areaLabel(str(e.area))}. Solo lo ven su autor y esa área.` : ` · ${kindLabel('student', str(e.kind))}. Solo lo ven su autor, las personas indicadas y el equipo de protocolos.`}
          </span>
        </p>
      ) : (
        <>
          {filasEvento(e).map((f, i) => (
            <div key={i} className={f.largo ? 'reg-campo largo' : 'reg-campo'}>
              <span>{f.label}</span>
              <p>{f.value}</p>
            </div>
          ))}
          {acuerdos.length ? (
            <ul className="reg-acuerdos">
              {acuerdos.map((a) => (
                <li key={a.id} className={a.status === 'cumplido' ? 'hecho' : ''}>
                  <button
                    type="button"
                    className="reg-check-btn"
                    disabled={!puedeAcuerdo}
                    onClick={() => toggle(a)}
                    aria-label={a.status === 'cumplido' ? 'Reabrir acuerdo' : 'Marcar como cumplido'}
                    title={a.status === 'cumplido' ? 'Reabrir acuerdo' : 'Marcar como cumplido'}
                  >
                    {a.status === 'cumplido' ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
                  </button>
                  <span>
                    {str(a.text)}
                    {a.due_date || a.responsible_name ? <small className="muted">{[str(a.responsible_name), a.due_date ? `plazo ${fechaCorta(a.due_date)}` : ''].filter(Boolean).join(' · ')}</small> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {adjuntos.length ? (
            <ul className="reg-adj">
              {adjuntos.map((a) => (
                <li key={a.id}>
                  <Paperclip size={14} aria-hidden="true" />
                  {a.restricted === true || !a.drive_id ? (
                    <span className="muted">{a.restricted === true ? 'Archivo reservado' : str(a.title) || str(a.file_name)}</span>
                  ) : (
                    <button type="button" className="link" onClick={() => void descargar(a)}>
                      {str(a.title) || str(a.file_name)}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          {anulacion ? <p className="small error-text">Anulado: {str(anulacion.motivo)}</p> : null}
          {tipoDeEvento(e) === 'entrevista' && !anulado(e) ? (
            <a className="small" href={`#/libro/entrevistas/ficha/${encodeURIComponent(e.id)}`}>
              Ficha para firmar
            </a>
          ) : null}
          {tipoDeEvento(e) === 'accidente' ? (
            <a className="small" href={`#/registro/enfermeria/seguro/${encodeURIComponent(e.id)}`}>
              Declaración del seguro escolar
            </a>
          ) : null}
        </>
      )}
      {reservado && e.kind === 'entrevista' && !anulado(e) ? <PedirAcceso e={e} /> : null}
      {reservado ? null : (
        <div className="reg-pie">
          <span className="muted small">
            {autor || 'Sin autor registrado'}
            {e.origen === 'migracion_prototipo' ? ' · traído de la versión anterior' : ''}
          </span>
          {puede && !anulando ? (
            <span className="reg-acts">
              <button type="button" className="reg-act" onClick={() => editar(e)}>
                <Pencil size={14} aria-hidden="true" /> Editar
              </button>
              <button type="button" className="reg-act" onClick={() => setAnulando(true)}>
                <Ban size={14} aria-hidden="true" /> Anular
              </button>
            </span>
          ) : null}
        </div>
      )}
      {anulando ? (
        <div className="reg-anular">
          <input autoFocus placeholder="Motivo de la anulación" aria-label="Motivo de la anulación" value={motivo} onChange={(ev) => setMotivo(ev.target.value)} />
          <button type="button" className="danger small" disabled={busy || motivo.trim().length < 5} onClick={() => void anular()}>
            Anular
          </button>
          <button type="button" className="ghost small" onClick={() => setAnulando(false)}>
            Cancelar
          </button>
        </div>
      ) : null}
    </article>
  );
}
