/** Acuerdos propios o de los cursos: por plazo, con marcado rápido, reprogramación e historial de cambios. */
import { CheckCircle2, Circle } from 'lucide-react';
import { useState } from 'react';
import { formatDate, formatDateTime, todayIso } from '../../../../lib/dates';
import { isOpen } from '../../../../lib/libroDiario';
import { esCita, ESTADO_ACUERDO, FECHA, grupoAcuerdo, GRUPOS_ACUERDO, historialAcuerdo, opEstadoAcuerdo, opReprogramar, type EstadoAcuerdo } from '../../../../lib/libroEntrevistas';
import { coincideEstudiante } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Badge, Empty, Page, Status, TextInput } from '../../../../ui/kit';
import { EnlaceEstudiante, SelectCurso, useDatos, useTextoAcuerdo, type Datos } from './datos';

const TONO: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = { pendiente: 'warn', en_proceso: 'info', cumplido: 'ok', no_cumplido: 'danger' };
const POR_GRUPO = 50;

export function Acuerdos({ d }: { d: Datos }) {
  const { user } = useApp();
  const hoy = todayIso();
  const [mios, setMios] = useState(true);
  const [estado, setEstado] = useState('abiertos');
  const [curso, setCurso] = useState('');
  const [q, setQ] = useState('');
  const [ampliado, setAmpliado] = useState<string[]>([]);
  const lista = d.agreements
    .filter((a) => !esCita(a) && (!mios || a.responsible_id === user.id) && (!curso || a.course_id === curso || a.scope_id === curso))
    .filter((a) => (estado === 'abiertos' ? isOpen(a) : estado === 'todos' || a.status === estado))
    .filter((a) => {
      if (!q.trim()) return true;
      const st = d.studentsById.get(str(a.scope_id));
      return !!st && coincideEstudiante(st, q);
    })
    .sort((a, b) => (str(a.due_date) || '9999').localeCompare(str(b.due_date) || '9999'));
  return (
    <>
      <div className="lib-filtros filters">
        <label className="lib-check">
          <input type="checkbox" checked={mios} onChange={(e) => setMios(e.target.checked)} /> Solo los que están a mi cargo
        </label>
        <select aria-label="Estado" value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="abiertos">Abiertos</option>
          <option value="cumplido">Cumplidos</option>
          <option value="no_cumplido">No cumplidos</option>
          <option value="todos">Todos</option>
        </select>
        <SelectCurso d={d} value={curso} onChange={setCurso} />
        <input type="search" aria-label="Buscar estudiante" placeholder="Buscar estudiante" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!lista.length && !d.loading ? <Empty>No hay acuerdos con estos filtros.</Empty> : null}
      {GRUPOS_ACUERDO.map((g) => {
        const l = lista.filter((a) => grupoAcuerdo(a, hoy) === g.id);
        if (g.id === 'cerrados') l.reverse();
        if (!l.length) return null;
        const todo = ampliado.includes(g.id);
        return (
          <section key={g.id} className="lib-card ent-sep-b" aria-label={g.label}>
            <h2 className={`lib-h2 ${g.id === 'vencidos' ? 'error-text' : ''}`}>
              {g.label} ({l.length})
            </h2>
            <ul className="ent-lista">
              {(todo ? l : l.slice(0, POR_GRUPO)).map((a) => (
                <Acuerdo key={a.id} a={a} d={d} />
              ))}
            </ul>
            {l.length > POR_GRUPO && !todo ? (
              <button className="lib-btn" onClick={() => setAmpliado([...ampliado, g.id])}>
                Mostrar los {l.length}
              </button>
            ) : null}
          </section>
        );
      })}
    </>
  );
}

function Acuerdo({ a, d }: { a: Rec; d: Datos }) {
  const { user, sync, run } = useApp();
  const texto = useTextoAcuerdo(d.events);
  const [mover, setMover] = useState(false);
  const [plazo, setPlazo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const puede = can(user, 'libro.create_events');
  const abierto = isOpen(a);
  const hist = historialAcuerdo(a, d.users);
  const guardar = async (fn: () => ReturnType<typeof opEstadoAcuerdo>, ok: string) => {
    setBusy(true);
    try {
      return await run(() => sync.mutate([fn()]), ok);
    } finally {
      setBusy(false);
    }
  };
  const marcar = (to: EstadoAcuerdo, ok: string) => void guardar(() => opEstadoAcuerdo(a, to, user.id, Date.now(), todayIso()), ok);
  return (
    <li className="ent-cita ent-acu">
      <button type="button" className="reg-check-btn" disabled={!puede || busy} aria-label={abierto ? 'Marcar como cumplido' : 'Reabrir acuerdo'} title={abierto ? 'Marcar como cumplido' : 'Reabrir acuerdo'} onClick={() => (abierto ? marcar('cumplido', 'Acuerdo cumplido.') : marcar('pendiente', 'Acuerdo reabierto.'))}>
        {a.status === 'cumplido' ? <CheckCircle2 size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}
      </button>
      <div>
        <p>
          {texto(a)} {a.status === 'pendiente' ? null : <Badge tone={TONO[str(a.status)] ?? 'neutral'}>{ESTADO_ACUERDO[str(a.status)] ?? str(a.status)}</Badge>}
        </p>
        <p className="muted small">
          {a.scope_type === 'course' ? d.curso(a.scope_id) : <EnlaceEstudiante d={d} id={a.scope_id} />}
          {[a.due_date ? ` · plazo ${formatDate(a.due_date)}` : ' · sin plazo', str(a.responsible_name) ? ` · ${str(a.responsible_name)}` : '', a.cerrado_el ? ` · cerrado el ${formatDate(a.cerrado_el)}` : ''].join('')}
        </p>
        {puede && abierto ? (
          <div className="ent-acciones">
            {a.status === 'pendiente' ? (
              <button className="ghost small" disabled={busy} onClick={() => marcar('en_proceso', 'Acuerdo en proceso.')}>
                En proceso
              </button>
            ) : null}
            <button className="ghost small" disabled={busy} onClick={() => marcar('no_cumplido', 'Acuerdo marcado como no cumplido.')}>
              No cumplido
            </button>
            <button className="ghost small" onClick={() => setMover(!mover)}>
              Cambiar plazo
            </button>
          </div>
        ) : null}
        {mover ? (
          <div className="row wrap">
            <TextInput label="Nuevo plazo" type="date" value={plazo} onChange={setPlazo} />
            <TextInput label="Motivo (opcional)" value={motivo} onChange={setMotivo} />
            <button disabled={busy || !FECHA.test(plazo) || plazo === a.due_date} onClick={() => void guardar(() => opReprogramar(a, plazo, motivo, user.id, Date.now()), 'Plazo actualizado.').then((ok) => ok && setMover(false))}>
              Guardar plazo
            </button>
          </div>
        ) : null}
        {hist.length ? (
          <details className="ent-hist">
            <summary>Historial ({hist.length})</summary>
            <ul>
              {hist.map((h, i) => (
                <li key={i}>
                  {h.texto} <span className="muted">· {[h.quien, formatDateTime(h.at)].filter(Boolean).join(', ')}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </li>
  );
}

/** Página `/acuerdos` del menú. */
export default function PaginaAcuerdos() {
  const d = useDatos();
  return (
    <Page title="Acuerdos" subtitle="Compromisos con fecha de estudiantes y cursos">
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <Acuerdos d={d} />
    </Page>
  );
}
