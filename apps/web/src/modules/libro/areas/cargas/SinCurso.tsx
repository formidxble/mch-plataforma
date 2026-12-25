/** Fichas activas que no están en ningún curso vigente: se ubican en su curso o se retiran con fecha y motivo. */
import { useState } from 'react';
import { todayIso } from '../../../../lib/dates';
import { contenido, retirar, sinCurso } from '../../../../lib/libroCargas';
import { nombreDe, ordenCurso } from '../../../../lib/libroPlanillas';
import type { MutateOp } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { TextInput } from '../../../../ui/kit';
import { guardarLotes, Pagina, useNucleo } from './comun';

const RETIRO = 'retirar';

export function SinCurso() {
  const { user, sync, toast } = useApp();
  const n = useNucleo();
  const [destino, setDestino] = useState<Record<string, string>>({});
  const [fecha, setFecha] = useState(todayIso());
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user.courses.includes('*')) return <Pagina titulo="Fichas sin curso" sub="Cargas masivas"><p className="alert info">Solo las ve quien tiene acceso a todos los cursos.</p></Pagina>;
  const lista = sinCurso(n.students, n.todosLosCursos);
  const elegidas = lista.filter((s) => destino[s.id]);
  const retiros = elegidas.filter((s) => destino[s.id] === RETIRO).length;
  const cursos = n.courses.slice().sort(ordenCurso);
  const guardar = async () => {
    setBusy(true);
    const g = await guardarLotes(
      sync,
      elegidas.map((s): MutateOp => ({ table: 'students', op: 'upsert', id: s.id, expectedRev: s.rev, data: destino[s.id] === RETIRO ? retirar(s, fecha, motivo.trim()) : { ...contenido(s), course_id: destino[s.id] } })),
      toast,
    );
    setBusy(false);
    if (!g?.completo) return;
    setDestino({});
    toast(`${elegidas.length} ${elegidas.length === 1 ? 'ficha resuelta' : 'fichas resueltas'}.`, 'ok');
  };
  return (
    <Pagina titulo="Fichas sin curso" sub="Estudiantes activos que no están en ningún curso vigente." nucleo={n}>
      {!lista.length && !n.loading ? <p className="alert ok">Todas las fichas activas tienen curso.</p> : null}
      {lista.length ? (
        <>
          <section className="lib-card">
            <ul className="car-lista">
              {lista.map((s) => (
                <li key={s.id} className="car-destino">
                  <span>
                    <b>{nombreDe(s) || 'Sin nombre'}</b>
                    <small>{str(s.rut) || 'Sin RUN'}</small>
                  </span>
                  <select aria-label={`Destino de ${nombreDe(s)}`} value={destino[s.id] ?? ''} onChange={(e) => setDestino({ ...destino, [s.id]: e.target.value })}>
                    <option value="">Dejar así</option>
                    {cursos.map((c) => (
                      <option key={c.id} value={c.id}>
                        {str(c.name)}
                      </option>
                    ))}
                    <option value={RETIRO}>Se retiró del colegio</option>
                  </select>
                </li>
              ))}
            </ul>
          </section>
          {retiros ? (
            <section className="lib-card res-campos">
              <TextInput label="Fecha de retiro" type="date" value={fecha} onChange={setFecha} />
              <TextInput label="Motivo del retiro" value={motivo} onChange={setMotivo} />
            </section>
          ) : null}
          <div className="res-pie row end">
            <button className="lib-primary" disabled={busy || !elegidas.length || (retiros > 0 && (!fecha || !motivo.trim()))} onClick={() => void guardar()}>
              {busy ? 'Guardando…' : `Guardar ${elegidas.length}`}
            </button>
          </div>
        </>
      ) : null}
    </Pagina>
  );
}
