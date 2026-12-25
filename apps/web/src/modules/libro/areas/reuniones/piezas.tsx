/** Piezas de la pantalla de una reunión que también usa el consejo de promoción. */
import { AlertTriangle, Check, Copy, KeyRound, Lock, LockOpen, Printer, Save, Sparkles, Trash2, UserPlus, X } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { anonymize, studentNameParts } from '../../../../lib/anonymize';
import { ApiError, friendlyError } from '../../../../lib/api';
import { formatDate, formatDateTime, todayIso } from '../../../../lib/dates';
import { isOpen } from '../../../../lib/libroDiario';
import { nombreLista } from '../../../../lib/libroRegistro';
import {
  acuerdosDe,
  agregarTexto,
  ASISTENCIA_LABEL,
  asistentes,
  cerrada,
  claveDe,
  datosDeBloque,
  KIND_LABEL,
  opAcuerdoNuevo,
  opCumplimiento,
  participante,
  participantesDe,
  rutaReunion,
  textoDatos,
  type Bloque,
  type Choque,
  type FuenteCurso,
  type Participante,
  type Permisos,
  type Sugerido,
} from '../../../../lib/libroReuniones';
import { can } from '../../../../lib/nav';
import { newId, type Rec } from '../../../../lib/sync';
import { personName, str, useApp } from '../../../../ui/context';
import { Badge, Modal, TextArea, TextInput } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import { useDatos, type Contenido } from './contenido';
import type { Base } from './datos';
import './reuniones.css';

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function Seg<T extends string>({ label, opciones, value, onChange }: { label: string; opciones: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="lib-seg" role="tablist" aria-label={label}>
      {opciones.map((o) => (
        <button key={o.id} role="tab" aria-selected={o.id === value} className={o.id === value ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const EstadoReunion = ({ e }: { e: Rec }) => (cerrada(e) ? <Badge tone="neutral">Cerrada</Badge> : <Badge tone="info">Abierta</Badge>);

// --- Texto ------------------------------------------------------------------------------------------------------------

const comoTexto = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(String).join(', ') : v === undefined || v === null ? '(vacío)' : String(v));

function Choca({ c, onResolver }: { c: Choque; onResolver: (x: 'suyo' | 'mio' | 'ambos') => void }) {
  const { toast } = useApp();
  const mio = comoTexto(c.mio);
  return (
    <div className="reu-choque" role="alert">
      <p>
        <AlertTriangle size={16} aria-hidden="true" /> Otra persona guardó este campo mientras usted escribía. Arriba está lo guardado; esto es <strong>lo que usted escribió</strong>:
      </p>
      <pre>{mio}</pre>
      <div className="row wrap">
        {typeof c.mio === 'string' && typeof c.suyo === 'string' ? (
          <button className="lib-btn sm" onClick={() => onResolver('ambos')}>
            Dejar ambos textos
          </button>
        ) : null}
        <button className="lib-btn sm" onClick={() => onResolver('mio')}>
          Usar lo mío
        </button>
        <button className="lib-btn sm" onClick={() => onResolver('suyo')}>
          Dejar lo guardado
        </button>
        <button className="lib-btn sm" onClick={() => void navigator.clipboard?.writeText(mio).then(() => toast('Texto copiado.', 'ok'))}>
          <Copy size={14} aria-hidden="true" /> Copiar
        </button>
      </div>
    </div>
  );
}

/** Campo de texto del contenido: guarda solo, muestra choques y, en modo lectura, el texto. */
export function Texto({ c, campo, label, ayuda, rows = 4, pie, oculto }: { c: Contenido; campo: string; label: string; ayuda?: string; rows?: number; pie?: ReactNode; oculto?: boolean }) {
  const id = useId();
  const choque = c.choques.find((x) => x.campo === campo);
  const v = c.texto(campo);
  return (
    <div className="reu-texto">
      <label htmlFor={c.editable ? id : undefined} className={oculto ? 'sr-only' : ''}>
        {label}
      </label>
      {c.editable ? <textarea id={id} rows={rows} value={v} placeholder={ayuda} onChange={(e) => c.poner(campo, e.target.value)} /> : <p className="pre">{v || <span className="muted">Sin texto.</span>}</p>}
      {choque ? <Choca c={choque} onResolver={(x) => c.resolver(campo, x)} /> : null}
      {pie}
    </div>
  );
}

/** Barra fija con el estado del guardado y lo que no alcanzó a guardarse. */
export function BarraGuardado({ c }: { c: Contenido }) {
  const n = c.choques.length;
  return (
    <>
      {c.perdidos ? (
        <div className="reu-choque" role="alert">
          <p>
            <AlertTriangle size={16} aria-hidden="true" /> La reunión se cerró o eliminó antes de guardar lo último que escribió. Cópielo si lo necesita:
          </p>
          <pre>
            {Object.entries(c.perdidos)
              .filter(([k]) => !k.endsWith('/student_id'))
              .map(([, v]) => comoTexto(v))
              .join('\n\n')}
          </pre>
        </div>
      ) : null}
      {c.editable ? (
        <div className="reu-barra">
          <span role="status">{n ? `${n} ${n === 1 ? 'texto por decidir' : 'textos por decidir'}` : c.guardando ? 'Guardando…' : c.pendientes ? 'Cambios sin guardar' : 'Todo guardado'}</span>
          <button className="lib-primary" disabled={!c.pendientes || c.guardando} onClick={() => void c.guardar()}>
            <Save size={16} aria-hidden="true" /> Guardar
          </button>
        </div>
      ) : null}
    </>
  );
}

// --- IA ---------------------------------------------------------------------------------------------------------------

const MAX_IA = 7600;

/** Propone un borrador: muestra lo que se enviará (sin nombres), y el resultado se corrige antes de usarlo. */
export function BorradorIA({ base, instruccion, contexto, proposito, onUsar, etiqueta = 'Proponer con IA' }: { base: Base; instruccion: string; contexto: () => string; proposito: string; onUsar: (t: string) => void; etiqueta?: string }) {
  const { call, run } = useApp();
  const [prompt, setPrompt] = useState<string | null>(null);
  const [out, setOut] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const abrir = () => {
    const nombres = [...studentNameParts(base.students), ...[...base.users.values()].flatMap((u) => [personName(u), ...personName(u).split(/\s+/)].map((value) => ({ value, tag: '[PERSONA]' })))];
    setOut(null);
    setPrompt(`${instruccion}\n\n${anonymize(contexto(), nombres)}`.slice(0, MAX_IA));
  };
  const pedir = async () => {
    setBusy(true);
    const r = await run(() => call<{ text: string }>('API_LIBRO', 'ai.complete', { prompt, anonymized: true, purpose: proposito }));
    setBusy(false);
    if (r) setOut(r.text);
  };
  return (
    <>
      <button className="lib-btn sm" onClick={abrir}>
        <Sparkles size={14} aria-hidden="true" /> {etiqueta}
      </button>
      {prompt !== null ? (
        <Modal title="Borrador con IA" onClose={() => setPrompt(null)} wide>
          <div className="form">
            {out === null ? (
              <>
                <TextArea label="Esto es lo que se enviará. Revise que no queden nombres ni datos personales." value={prompt} onChange={setPrompt} rows={12} />
                <div className="row end">
                  <button className="lib-btn" onClick={() => setPrompt(null)}>
                    Cancelar
                  </button>
                  <button className="lib-primary" disabled={busy || !prompt.trim()} onClick={() => void pedir()}>
                    {busy ? 'Escribiendo…' : 'Pedir borrador'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <TextArea label="Borrador: corríjalo antes de usarlo" value={out} onChange={setOut} rows={12} />
                <div className="row end">
                  <button className="lib-btn" onClick={() => setPrompt(null)}>
                    Descartar
                  </button>
                  <button
                    className="lib-primary"
                    disabled={!out.trim()}
                    onClick={() => {
                      onUsar(out.trim());
                      setPrompt(null);
                    }}
                  >
                    Usar este texto
                  </button>
                </div>
              </>
            )}
          </div>
        </Modal>
      ) : null}
    </>
  );
}

// --- Bloques ----------------------------------------------------------------------------------------------------------

const PEDIDO_IA: Record<NonNullable<Bloque['ia']>, string> = {
  apertura: 'Redacta la apertura del acta de una reunión escolar (máximo 10 líneas): panorama del curso, fortalezas, focos de preocupación, estado de los acuerdos anteriores y dos preguntas para conversar. Usa solo estos datos, sin inventar:',
  cierre: 'Redacta la síntesis de cierre del acta de una reunión escolar (máximo 10 líneas): ideas principales, decisiones, seguimiento y focos para la próxima reunión. Usa solo estos datos, sin inventar:',
};

export function BloqueTexto({ b, c, e, base, fuente, contextoIA }: { b: Bloque; c: Contenido; e: Rec; base: Base; fuente: FuenteCurso | null; contextoIA: () => string }) {
  const { user } = useApp();
  const campo = `bloques/${b.id}`;
  const datos = useMemo(() => (b.datos && fuente ? datosDeBloque(b.datos, fuente) : null), [b.datos, fuente]);
  const conLista = e.kind !== 'reunion_apoderados';
  const por = obj(obj(obj(e.details).bloques_por)[b.id]);
  const nombre = (id: string) => nombreLista(base.estudiantes.get(id));
  const insertar = (lista: boolean) => datos && c.poner(campo, agregarTexto(c.texto(campo), textoDatos(datos, nombre, lista)));
  return (
    <section className="lib-card reu-bloque" aria-label={b.label}>
      <h2 className="lib-h2">{b.label}</h2>
      {datos && c.editable ? (
        <div className="reu-datos">
          <dl>
            {datos.datos.map((d) => (
              <div key={d.label}>
                <dt>{d.label}</dt>
                <dd>{d.valor}</dd>
              </div>
            ))}
          </dl>
          {conLista && datos.lista.length ? (
            <details>
              <summary>
                Detalle: {datos.lista.length} {datos.lista.length === 1 ? 'estudiante' : 'estudiantes'}
              </summary>
              <ul>
                {datos.lista.map((x, i) => (
                  <li key={i}>
                    <a href={`#/estudiantes/${encodeURIComponent(x.studentId)}`}>{nombre(x.studentId)}</a>: {x.texto}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <div className="row wrap">
            <button className="lib-btn sm" onClick={() => insertar(false)}>
              Insertar cifras
            </button>
            {conLista && datos.lista.length ? (
              <button className="lib-btn sm" onClick={() => insertar(true)}>
                Insertar con detalle
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <Texto
        c={c}
        campo={campo}
        label={b.label}
        ayuda={b.ayuda}
        rows={5}
        oculto
        pie={
          <div className="reu-pie">
            {b.ia && c.editable && can(user, 'libro.create_events') ? <BorradorIA base={base} instruccion={PEDIDO_IA[b.ia]} contexto={contextoIA} proposito={`reunion_${b.ia}`} onUsar={(t) => c.poner(campo, agregarTexto(c.texto(campo), t))} /> : null}
            {por.at ? (
              <span className="muted small">
                Última edición: {personName(base.users.get(str(por.by)))} · {formatDateTime(por.at)}
              </span>
            ) : null}
          </div>
        }
      />
    </section>
  );
}

// --- Participantes y asistencia ---------------------------------------------------------------------------------------

/** Selección de participantes al programar: sugeridos con su motivo y el resto del personal. */
export function ElegirParticipantes({ sugeridos, users, value, onChange }: { sugeridos: Sugerido[]; users: Rec[]; value: Participante[]; onChange: (l: Participante[]) => void }) {
  const claves = new Set(value.map(claveDe));
  const toggle = (p: Participante) => onChange(claves.has(claveDe(p)) ? value.filter((x) => claveDe(x) !== claveDe(p)) : [...value, { ...(p.user_id ? { user_id: p.user_id } : { externo: true }), nombre: p.nombre, cargo: p.cargo }]);
  const conocidos = new Set(sugeridos.map((x) => x.user_id));
  const extra = value.filter((p) => !p.user_id || !conocidos.has(p.user_id));
  return (
    <fieldset className="reu-elegir">
      <legend>Participantes ({value.length})</legend>
      <ul>
        {sugeridos.map((p) => (
          <li key={p.user_id}>
            <label className="lib-check">
              <input type="checkbox" checked={claves.has(p.user_id)} onChange={() => toggle(p)} />
              <span>
                {p.nombre} <small className="muted">{[p.cargo, p.motivo !== p.cargo ? p.motivo : '', p.registros && !p.motivo.includes('registro') ? `${p.registros} registros` : ''].filter(Boolean).join(' · ')}</small>
              </span>
            </label>
          </li>
        ))}
        {extra.map((p) => (
          <li key={claveDe(p)}>
            <label className="lib-check">
              <input type="checkbox" checked onChange={() => toggle(p)} />
              <span>
                {p.nombre} <small className="muted">{[p.cargo, p.user_id ? '' : 'externo'].filter(Boolean).join(' · ')}</small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Invitar users={users} ya={claves} onAgregar={(p) => onChange([...value, p])} />
    </fieldset>
  );
}

function Invitar({ users, ya, onAgregar }: { users: Rec[]; ya: Set<string>; onAgregar: (p: Participante) => void }) {
  const [externo, setExterno] = useState(false);
  const [f, setF] = useState({ nombre: '', cargo: '' });
  const libres = users.filter((u) => u.status !== 'inactive' && u.status !== 'inactivo' && !ya.has(u.id)).sort((a, b) => personName(a).localeCompare(personName(b)));
  return (
    <div className="reu-invitar">
      <select
        aria-label="Agregar funcionario"
        value=""
        onChange={(e) => {
          const u = users.find((x) => x.id === e.target.value);
          if (u) onAgregar(participante(u));
        }}
      >
        <option value="">Agregar funcionario…</option>
        {libres.map((u) => (
          <option key={u.id} value={u.id}>
            {personName(u)}
          </option>
        ))}
      </select>
      {externo ? (
        <span className="row wrap">
          <input aria-label="Nombre de la persona externa" placeholder="Nombre" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
          <input aria-label="Cargo o institución" placeholder="Cargo o institución" value={f.cargo} onChange={(e) => setF({ ...f, cargo: e.target.value })} />
          <button
            type="button"
            className="lib-btn sm"
            disabled={!f.nombre.trim() || ya.has(`nombre:${f.nombre.trim().toLowerCase()}`)}
            onClick={() => {
              onAgregar({ nombre: f.nombre.trim(), cargo: f.cargo.trim(), externo: true });
              setF({ nombre: '', cargo: '' });
              setExterno(false);
            }}
          >
            Agregar
          </button>
        </span>
      ) : (
        <button type="button" className="lib-btn sm" onClick={() => setExterno(true)}>
          <UserPlus size={14} aria-hidden="true" /> Persona externa
        </button>
      )}
    </div>
  );
}

export function Asistencia({ e, base, permisos }: { e: Rec; base: Base; permisos: Permisos }) {
  const { user, call, run, sync, toast } = useApp();
  const guardar = useDatos(e);
  const [pin, setPin] = useState<{ pin: string; expiresAt: number } | null>(null);
  const [editar, setEditar] = useState(false);
  const filas = asistentes(e, base.users);
  const presentes = filas.filter((x) => x.estado === 'presente').length;
  const claves = new Set(filas.map((x) => x.clave));
  const yo = filas.find((x) => x.user_id === user.id);
  const enlace = `${window.location.origin}${window.location.pathname}#${rutaReunion(e)}/asistencia`;
  const generar = async () => {
    const r = await run(() => call<{ pin: string; expiresAt: number }>('API_LIBRO', 'course.setPin', { eventId: e.id }));
    if (r) {
      setPin(r);
      void sync.sync(['course_events']).catch(() => {});
    }
  };
  const lista = (cur: Rec) => participantesDe(cur);
  return (
    <section className="lib-card" aria-label="Participantes y asistencia">
      <div className="reu-cab">
        <h2 className="lib-h2">
          Participantes y asistencia <span className="muted small">{presentes} de {filas.length} presentes</span>
        </h2>
        {permisos.dirige ? (
          <button className="lib-btn sm" onClick={() => setEditar(!editar)}>
            {editar ? 'Listo' : 'Editar lista'}
          </button>
        ) : null}
      </div>
      {!cerrada(e) && yo && yo.estado !== 'presente' ? (
        <p>
          <a className="lib-btn" href={`#${rutaReunion(e)}/asistencia`}>
            <KeyRound size={15} aria-hidden="true" /> Marcar mi asistencia con PIN
          </a>
        </p>
      ) : null}
      {permisos.dirige ? (
        pin ? (
          <div className="reu-pin">
            <span className="muted small">PIN de asistencia</span>
            <strong data-testid="pin">{pin.pin}</strong>
            <span className="muted small">
              Vence a las {new Date(pin.expiresAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false })}. Muéstrelo en la sala: no se vuelve a mostrar.
            </span>
            <div className="row wrap">
              <button className="lib-btn sm" onClick={() => void navigator.clipboard?.writeText(enlace).then(() => toast('Enlace copiado. Envíe el PIN solo a quienes están en la reunión.', 'ok'))}>
                <Copy size={14} aria-hidden="true" /> Copiar enlace para marcar
              </button>
              <button className="lib-btn sm" onClick={() => void generar()}>
                Generar otro PIN
              </button>
            </div>
          </div>
        ) : (
          <p>
            <button className="lib-btn" onClick={() => void generar()}>
              <KeyRound size={15} aria-hidden="true" /> Generar PIN de asistencia
            </button>
          </p>
        )
      ) : null}
      <ul className="reu-asistencia">
        {filas.map((x) => (
          <li key={x.clave}>
            <span>
              <strong>{x.nombre || 'Sin nombre'}</strong>
              <small className="muted">{[x.cargo, x.externo ? 'externo' : '', x.invitado ? '' : 'marcó sin estar en la lista'].filter(Boolean).join(' · ')}</small>
            </span>
            {x.at !== undefined ? (
              <Badge tone="ok">Presente · PIN</Badge>
            ) : permisos.dirige ? (
              <select aria-label={`Asistencia de ${x.nombre}`} value={x.estado} onChange={(ev) => void guardar((cur) => ({ attendance_manual: { ...obj(cur.attendance_manual), [x.clave]: ev.target.value } }))}>
                {['', 'presente', 'justificado', 'ausente'].map((k) => (
                  <option key={k} value={k}>
                    {ASISTENCIA_LABEL[k]}
                  </option>
                ))}
              </select>
            ) : (
              <Badge tone={x.estado === 'presente' ? 'ok' : x.estado === 'ausente' ? 'warn' : 'neutral'}>{ASISTENCIA_LABEL[x.estado]}</Badge>
            )}
            {editar && permisos.dirige && x.invitado ? (
              <button className="icon" aria-label={`Quitar a ${x.nombre}`} onClick={() => void guardar((cur) => ({ participants: lista(cur).filter((p) => claveDe(p) !== x.clave) }))}>
                <X size={15} aria-hidden="true" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {filas.length === 0 ? <p className="muted">Sin participantes.</p> : null}
      {editar && permisos.dirige ? <Invitar users={[...base.users.values()]} ya={claves} onAgregar={(p) => void guardar((cur) => ({ participants: [...lista(cur), p] }))} /> : null}
    </section>
  );
}

/** Pantalla para marcar la asistencia desde el celular. Sirve también a quien fue invitado sin tener el curso asignado. */
export function MarcarAsistencia({ id, e, titulo, volver }: { id: string; e: Rec | undefined; titulo: string; volver: string }) {
  const { call, sync, user } = useApp();
  const [pin, setPin] = useState('');
  const [estado, setEstado] = useState<'' | 'enviando' | 'lista'>('');
  const [error, setError] = useState('');
  const marcada = Array.isArray(e?.attendees) && (e.attendees as unknown[]).some((x) => obj(x).user_id === user.id);
  const lista = estado === 'lista' || marcada;
  const enviar = async () => {
    setEstado('enviando');
    setError('');
    try {
      await call('API_LIBRO', 'course.checkInPin', { eventId: id, pin });
      setEstado('lista');
      void sync.sync(['course_events']).catch(() => {});
    } catch (err) {
      setEstado('');
      setPin('');
      setError(err instanceof ApiError && err.code === 'FORBIDDEN' ? err.message : friendlyError(err));
    }
  };
  return (
    <section className="lib-card reu-marcar">
      <p className="muted">{titulo}</p>
      {lista ? (
        <p className="reu-ok" role="status">
          <Check size={22} aria-hidden="true" /> Asistencia registrada
        </p>
      ) : e && cerrada(e) ? (
        <p>La reunión está cerrada.</p>
      ) : (
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            void enviar();
          }}
        >
          <label htmlFor="reu-pin">PIN de 6 dígitos</label>
          <input id="reu-pin" inputMode="numeric" autoComplete="one-time-code" autoFocus value={pin} onChange={(ev) => setPin(ev.target.value.replace(/\D/g, '').slice(0, 6))} />
          {error ? (
            <p className="error-text" role="alert">
              {error}
            </p>
          ) : null}
          <button className="lib-primary" disabled={pin.length !== 6 || estado === 'enviando'}>
            {estado === 'enviando' ? 'Enviando…' : 'Marcar mi asistencia'}
          </button>
        </form>
      )}
      <a href={`#${volver}`}>Volver</a>
    </section>
  );
}

// --- Acuerdos ---------------------------------------------------------------------------------------------------------

const ESTADOS = [
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'en_proceso', label: 'En proceso' },
  { value: 'cumplido', label: 'Realizado' },
  { value: 'no_cumplido', label: 'No realizado' },
  { value: 'reprogramado', label: 'Reprogramado' },
];
export const estadoAcuerdo = (v: unknown) => ESTADOS.find((x) => x.value === v)?.label ?? str(v);

export function ListaAcuerdos({ acuerdos, users, puede, onQuitar }: { acuerdos: Rec[]; users: Map<string, Rec>; puede: boolean; onQuitar?: (a: Rec) => void }) {
  const { user, sync, run } = useApp();
  const [mueve, setMueve] = useState<{ id: string; fecha: string } | null>(null);
  const hoy = todayIso();
  const cambia = (a: Rec, estado: string, due = '') => run(() => sync.mutate([opCumplimiento(a, estado, user.id, Date.now(), due)]), 'Acuerdo actualizado.');
  return (
    <ul className="reu-acuerdos">
      {acuerdos.map((a) => {
        const h = Array.isArray(a.history) ? a.history.map(obj) : [];
        const ultimo = h[h.length - 1];
        const vencido = isOpen(a) && !!a.due_date && str(a.due_date) < hoy;
        return (
          <li key={a.id}>
            <span>
              {str(a.text)}
              <small className={vencido ? 'reu-vencido' : 'muted'}>
                {[personName(users.get(str(a.responsible_id))) || str(a.responsible_name) || str(a.external_party) || 'Sin responsable', a.due_date ? `${vencido ? 'venció el' : 'plazo'} ${formatDate(a.due_date)}` : 'sin plazo'].join(' · ')}
                {ultimo?.at ? ` · marcado el ${formatDateTime(ultimo.at)}` : ''}
              </small>
            </span>
            {puede ? (
              <select aria-label={`Estado de «${str(a.text)}»`} value={mueve?.id === a.id ? 'reprogramado' : str(a.status)} onChange={(e) => (e.target.value === 'reprogramado' ? setMueve({ id: a.id, fecha: str(a.due_date) }) : (setMueve(null), void cambia(a, e.target.value)))}>
                {ESTADOS.map((x) => (
                  <option key={x.value} value={x.value}>
                    {x.label}
                  </option>
                ))}
              </select>
            ) : (
              <Badge tone={a.status === 'cumplido' ? 'ok' : a.status === 'no_cumplido' ? 'danger' : 'neutral'}>{estadoAcuerdo(a.status)}</Badge>
            )}
            {onQuitar ? (
              <button className="icon" aria-label={`Quitar «${str(a.text)}»`} onClick={() => onQuitar(a)}>
                <Trash2 size={15} aria-hidden="true" />
              </button>
            ) : null}
            {mueve?.id === a.id ? (
              <span className="row reu-mueve">
                <input type="date" aria-label="Nueva fecha" value={mueve.fecha} onChange={(e) => setMueve({ id: a.id, fecha: e.target.value })} />
                <button className="lib-btn sm" disabled={!mueve.fecha} onClick={() => void cambia(a, 'reprogramado', mueve.fecha).then((ok) => ok && setMueve(null))}>
                  Guardar fecha
                </button>
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function Acuerdos({ e, agreements, base, permisos, soloLectura }: { e: Rec; agreements: Rec[]; base: Base; permisos: Permisos; soloLectura: boolean }) {
  const { user, sync, run } = useApp();
  const [f, setF] = useState({ text: '', due: '', resp: '' });
  const puede = can(user, 'libro.create_events') && !soloLectura;
  const escribe = puede && permisos.escribe;
  const list = acuerdosDe(agreements, e.id);
  const gente = participantesDe(e);
  const otros = [...base.users.values()].filter((u) => !gente.some((p) => p.user_id === u.id) && u.status !== 'inactive' && u.status !== 'inactivo').sort((a, b) => personName(a).localeCompare(personName(b)));
  const agregar = async () => {
    const u = base.users.get(f.resp);
    const externo = f.resp.startsWith('nombre:') ? gente.find((p) => claveDe(p) === f.resp)?.nombre : undefined;
    const ok = await run(() => sync.mutate([opAcuerdoNuevo(e, { text: f.text, due: f.due, ...(u ? { responsible: { id: u.id, nombre: personName(u) } } : {}), ...(externo ? { externo } : {}) }, newId('agr_'))]), 'Acuerdo agregado.');
    if (ok) setF({ text: '', due: '', resp: '' });
  };
  const quitar = (a: Rec) => void run(() => sync.mutate([{ table: 'agreements', op: 'delete', id: a.id, expectedRev: a.rev }]), 'Acuerdo eliminado.');
  return (
    <section className="lib-card" aria-label="Acuerdos">
      <h2 className="lib-h2">Acuerdos</h2>
      {list.length ? <ListaAcuerdos acuerdos={list} users={base.users} puede={puede} {...(escribe ? { onQuitar: quitar } : {})} /> : <p className="muted">Todavía no hay acuerdos.</p>}
      {escribe ? (
        <div className="reu-nuevo-acuerdo">
          <TextInput label="Nuevo acuerdo" value={f.text} onChange={(text) => setF({ ...f, text })} />
          <div className="field">
            <label htmlFor="reu-resp">Responsable</label>
            <select id="reu-resp" value={f.resp} onChange={(ev) => setF({ ...f, resp: ev.target.value })}>
              <option value="">Elija…</option>
              <optgroup label="Participantes">
                {gente.map((p) => (
                  <option key={claveDe(p)} value={claveDe(p)}>
                    {p.nombre || personName(base.users.get(p.user_id ?? ''))}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Otros funcionarios">
                {otros.map((u) => (
                  <option key={u.id} value={u.id}>
                    {personName(u)}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <TextInput label="Plazo" type="date" value={f.due} onChange={(due) => setF({ ...f, due })} />
          <button className="lib-btn" disabled={!f.text.trim() || !f.resp || !f.due} onClick={() => void agregar()}>
            Agregar acuerdo
          </button>
        </div>
      ) : null}
      {cerrada(e) && puede ? <p className="muted small">La reunión está cerrada: aquí solo se marca el cumplimiento.</p> : null}
    </section>
  );
}

// --- Cabecera, cierre y edición de datos ------------------------------------------------------------------------------

export interface DatosReunion {
  title: string;
  date: string;
  time: string;
  place: string;
}
export const datosDe = (e: Rec): DatosReunion => ({ title: str(e.title), date: str(e.date), time: str(e.time), place: str(e.place) });

export function CamposReunion({ f, onChange }: { f: DatosReunion; onChange: (f: DatosReunion) => void }) {
  return (
    <>
      <TextInput label="Título" value={f.title} onChange={(title) => onChange({ ...f, title })} />
      <div className="reu-tres">
        <TextInput label="Fecha" type="date" value={f.date} onChange={(date) => onChange({ ...f, date })} />
        <TextInput label="Hora" type="time" value={f.time} onChange={(time) => onChange({ ...f, time })} />
        <TextInput label="Lugar" value={f.place} onChange={(place) => onChange({ ...f, place })} />
      </div>
    </>
  );
}

export const subtituloDe = (e: Rec, cursos: Map<string, Rec>) => [str(cursos.get(str(e.course_id))?.name), formatDate(e.date, true), str(e.time), str(e.place)].filter(Boolean).join(' · ');

/** Acciones de la cabecera: acta, editar datos, cerrar, reabrir y eliminar. */
export function AccionesReunion({ e, c, permisos, agreements, avisos, soloLectura }: { e: Rec; c: Contenido; permisos: Permisos; agreements: Rec[]; avisos: () => { impide?: string; avisa: string[] }; soloLectura: boolean }) {
  const { call, run, sync, toast } = useApp();
  const guardar = useDatos(e);
  const [modal, setModal] = useState<'' | 'editar' | 'cerrar' | 'reabrir' | 'eliminar'>('');
  const [f, setF] = useState(datosDe(e));
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const cerrarModal = () => setModal('');
  const accion = async (nombre: 'course.close' | 'course.reopen', extra: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try {
      if (c.editable && !(await c.guardar())) {
        toast('Antes de cerrar, revise los textos que quedaron por decidir o sin guardar.', 'error');
        cerrarModal();
        return;
      }
      const cur = sync.get('course_events', e.id) ?? e;
      const r = await call<{ record: Rec }>('API_LIBRO', nombre, { eventId: e.id, expectedRev: cur.rev, ...extra });
      sync.absorb('course_events', [r.record]);
      toast(ok, 'ok');
      cerrarModal();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONFLICT') {
        await sync.sync(['course_events']).catch(() => {});
        toast('Alguien guardó un cambio recién. Revise la reunión y vuelva a intentarlo.', 'error');
        cerrarModal();
      } else toast(err instanceof ApiError && err.code === 'FORBIDDEN' ? err.message : friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  const eliminar = async () => {
    const suyos = acuerdosDe(agreements, e.id);
    const cur = sync.get('course_events', e.id) ?? e;
    const ok = await run(() => sync.mutate([{ table: 'course_events', op: 'delete', id: e.id, expectedRev: cur.rev }, ...suyos.map((a) => ({ table: 'agreements', op: 'delete' as const, id: a.id, expectedRev: a.rev }))]), 'Reunión eliminada.');
    if (ok) navigate(e.kind === 'consejo_evaluacion' ? '/libro/consejo' : '/libro/reuniones');
  };
  const chequeo = modal === 'cerrar' ? avisos() : { avisa: [] as string[] };
  return (
    <>
      <a className="lib-btn" href={`#${rutaReunion(e)}/acta`}>
        <Printer size={16} aria-hidden="true" /> Acta
      </a>
      {permisos.dirige && !soloLectura ? (
        <>
          <button className="lib-btn" onClick={() => (setF(datosDe(e)), setModal('editar'))}>
            Editar datos
          </button>
          <button className="lib-primary" onClick={() => setModal('cerrar')}>
            <Lock size={16} aria-hidden="true" /> Cerrar
          </button>
        </>
      ) : null}
      {permisos.reabre && !soloLectura ? (
        <button className="lib-btn" onClick={() => setModal('reabrir')}>
          <LockOpen size={16} aria-hidden="true" /> Reabrir
        </button>
      ) : null}
      {modal === 'editar' ? (
        <Modal title="Datos de la reunión" onClose={cerrarModal}>
          <div className="form">
            <CamposReunion f={f} onChange={setF} />
            <div className="row between">
              <button className="lib-btn reu-peligro" onClick={() => setModal('eliminar')}>
                <Trash2 size={15} aria-hidden="true" /> Eliminar reunión
              </button>
              <button className="lib-primary" disabled={!f.title.trim() || !f.date} onClick={() => void guardar(() => ({ ...f, title: f.title.trim() }), 'Datos guardados.').then((ok) => ok && cerrarModal())}>
                Guardar datos
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
      {modal === 'eliminar' ? (
        <Modal title="Eliminar reunión" onClose={cerrarModal}>
          <p>Se elimina la reunión con lo escrito y sus {acuerdosDe(agreements, e.id).length} acuerdos.</p>
          <div className="row end">
            <button className="lib-btn" onClick={cerrarModal}>
              Cancelar
            </button>
            <button className="lib-primary" onClick={() => void eliminar()}>
              Eliminar
            </button>
          </div>
        </Modal>
      ) : null}
      {modal === 'cerrar' ? (
        <Modal title={`Cerrar: ${str(e.title) || KIND_LABEL[str(e.kind)]}`} onClose={cerrarModal}>
          {chequeo.impide ? (
            <p role="alert">{chequeo.impide}</p>
          ) : (
            <>
              <p>El acta queda de solo lectura. Después solo se marca el cumplimiento de los acuerdos; si hay que corregir algo, UTP o administración puede reabrirla.</p>
              {chequeo.avisa.length ? (
                <ul className="reu-avisos">
                  {chequeo.avisa.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
          <div className="row end">
            <button className="lib-btn" onClick={cerrarModal}>
              Volver
            </button>
            {chequeo.impide ? null : (
              <button className="lib-primary" disabled={busy} onClick={() => void accion('course.close', {}, 'Reunión cerrada.')}>
                Cerrar reunión
              </button>
            )}
          </div>
        </Modal>
      ) : null}
      {modal === 'reabrir' ? (
        <Modal title="Reabrir la reunión" onClose={cerrarModal}>
          <div className="form">
            <TextInput label="Motivo" value={motivo} onChange={setMotivo} hint="Queda registrado con su nombre y la hora." />
            <div className="row end">
              <button className="lib-btn" onClick={cerrarModal}>
                Cancelar
              </button>
              <button className="lib-primary" disabled={!motivo.trim() || busy} onClick={() => void accion('course.reopen', { reason: motivo.trim() }, 'Reunión reabierta.')}>
                Reabrir
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

/** Aviso con la fecha de cierre y las reaperturas. */
export function AvisoCierre({ e, base, archivada }: { e: Rec; base: Base; archivada: boolean }) {
  const re = Array.isArray(e.reopened) ? e.reopened.map(obj) : [];
  const ultima = re[re.length - 1];
  if (!cerrada(e) && !ultima && !archivada) return null;
  return (
    <p className="reu-aviso">
      {cerrada(e) ? `Cerrada el ${formatDateTime(e.closed_at)} por ${personName(base.users.get(str(e.closed_by))) || 'un funcionario'}. ` : ''}
      {ultima ? `Reabierta el ${formatDateTime(ultima.at)} por ${personName(base.users.get(str(ultima.by)))}: ${str(ultima.reason)}. ` : ''}
      {archivada ? 'Es de un año ya cerrado: solo consulta.' : ''}
    </p>
  );
}

export const usuariosActivos = (users: Map<string, Rec>) => [...users.values()].filter((u) => u.status !== 'inactive' && u.status !== 'inactivo');
