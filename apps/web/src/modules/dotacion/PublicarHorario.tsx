/**
 * «Simular y publicar…»: muestra qué cambiaría en el horario que usan Hoy, Semana y Horarios si se publica lo
 * planificado del año, y lo publica. La comparación está en `lib/publicarHorario.ts`; se puede repetir sin duplicar.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { isClosedYear } from '../../lib/anios';
import { aplicarLotes } from '../../lib/lotes';
import { can } from '../../lib/nav';
import { planPublicar, type PlanPublicar } from '../../lib/publicarHorario';
import { useBooks } from '../../ui/books';
import { str, useApp, useTables } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { horarioCtx } from './cargaParts';
import { Note, Stat } from './parts';
import type { Staffing } from './useStaffing';

const cursosKey = (anio: number) => `mch.mant.publicar.${anio}`;
const leerCursos = (anio: number): Record<string, string> => {
  try {
    return JSON.parse(sessionStorage.getItem(cursosKey(anio)) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
};

/** Aviso plegado: título con el total y la lista completa al abrirlo. */
function Aviso({ title, items, children }: { title: string; items: string[]; children?: ReactNode }) {
  if (!items.length) return null;
  return (
    <details className="m-pub-av">
      <summary>{title}</summary>
      {children}
      <ul>
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </details>
  );
}

export function PublicarHorario({ s, onClose }: { s: Staffing; onClose: () => void }) {
  const { sync, user, info, toast } = useApp();
  const { anio } = s;
  const core = useTables(['courses', 'spaces']);
  const g = useBooks(['schedule_blocks'], [`${anio}-06-15`]);
  const [cursoManual, setCursoManual] = useState(() => leerCursos(anio));
  const [noLectivos, setNoLectivos] = useState(true);
  const [pisarCambiados, setPisar] = useState(false);
  const [quitarManuales, setQuitar] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');

  const estado = g.status(anio);
  const listo = !s.loading && !core.loading && !core.error && (estado === 'ok' || estado === 'none');
  const { book } = g;
  const actuales = useMemo(() => book('schedule_blocks', anio), [book, anio]);
  const courses = core.data.courses ?? [];
  const spaces = core.data.spaces ?? [];
  const busy = sent !== null;
  const plan = useMemo(
    () => (listo && !busy ? planPublicar({ ctx: horarioCtx(s), courses, spaces, users: s.users, actuales, cursoManual, noLectivos, pisarCambiados, quitarManuales }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listo, busy, s.plan, s.units, s.sessions, s.teachers, s.actividades, s.users, courses, spaces, actuales, cursoManual, noLectivos, pisarCambiados, quitarManuales],
  );
  /** Mientras se publica se muestra la simulación confirmada: recalcularla en cada lote confundiría y es lento. */
  const [enviado, setEnviado] = useState<PlanPublicar | null>(null);
  const p = plan ?? enviado;
  // Primero lo que se quita: así un horario a medio publicar no muestra dos veces el mismo bloque.
  const ops = plan ? [...plan.quitar, ...plan.cambiar, ...plan.crear] : [];
  const cerrado = isClosedYear(anio, info.activeYear);
  const freno = cerrado
    ? `${anio} está cerrado: se puede simular, pero no publicar.`
    : estado === 'none'
      ? `El libro de ${anio} se crea al cerrar ${info.activeYear}. Por ahora solo se puede simular: después del cierre, vuelva aquí y publique.`
      : !can(user, 'core.gestion_edit')
        ? 'Su cuenta puede simular, pero no publicar: se necesita permiso para editar los horarios de Actividades.'
        : '';

  const elegirCurso = (id: string, curso: string) => {
    const next = { ...cursoManual, [id]: curso };
    sessionStorage.setItem(cursosKey(anio), JSON.stringify(next));
    setCursoManual(next);
  };
  const publicar = async () => {
    setProblem('');
    setDone('');
    setEnviado(plan);
    setSent(0);
    const total = ops.length;
    try {
      await aplicarLotes(sync, ops, { year: anio, eliminados: 'restaurar', onSent: setSent });
      setDone(`Horario ${anio} publicado: ${total} ${total === 1 ? 'cambio guardado' : 'cambios guardados'}.`);
      toast('Horario publicado.', 'ok');
    } catch (err) {
      setProblem(`Se detuvo: ${(err as Error).message} Lo ya enviado quedó guardado. Reintente: solo se envía lo que falta.`);
      await g.refresh();
    } finally {
      setSent(null);
    }
  };

  const a = p?.avisos;
  const n = (v: number, uno: string, varios: string) => `${v} ${v === 1 ? uno : varios}`;
  return (
    <Modal title={`Simular y publicar el horario ${anio}`} onClose={busy ? () => {} : onClose} wide>
      <div className="form m-pub">
        <Status loading={!listo && !core.error && estado !== 'error'} error={s.error ?? core.error ?? (estado === 'error' ? (g.error ?? `No se pudo consultar el horario de ${anio}.`) : null)} onRetry={() => void Promise.all([s.refresh(), core.refresh(), g.refresh()])} />
        {freno && listo ? <div className="alert warn">{freno}</div> : null}
        {p && a ? (
          <>
            <p>Lo planificado aquí pasa al horario que se ve en Hoy, Semana y Horarios. Nada cambia hasta pulsar «Publicar».</p>
            <div className="m-stats m-stats--4" role="group" aria-label="Resultado de la simulación">
              <Stat value={p.crear.length} label="Bloques nuevos" />
              <Stat value={p.cambiar.length} label="Cambian" />
              <Stat value={p.quitar.length} label="Se quitan" />
              <Stat value={p.iguales} label="Sin cambios" />
            </div>
            {!p.clases ? <Note warn>No hay clases ubicadas en {anio} que se puedan publicar.</Note> : null}
            {a.sinCurso.length ? (
              <div className="alert warn m-pub-cursos">
                <strong>{n(a.sinCurso.length, 'curso planificado no tiene', 'cursos planificados no tienen')} un curso con el mismo nombre en la plataforma</strong>
                <p>Sus clases no se publican hasta elegir a cuál corresponden, o crearlo en Datos y nóminas.</p>
                {a.sinCurso.map((c) => (
                  <label key={c.id} className="m-field">
                    <span className="m-field__label">{c.nombre}</span>
                    <select className="m-input" value={cursoManual[c.id] ?? ''} disabled={busy} onChange={(e) => elegirCurso(c.id, e.target.value)}>
                      <option value="">No publicar</option>
                      {courses
                        .filter((x) => x.status !== 'inactivo')
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {str(x.name)}
                          </option>
                        ))}
                    </select>
                  </label>
                ))}
              </div>
            ) : null}
            <Elegidos s={s} manual={cursoManual} courses={courses} disabled={busy} onClear={(id) => elegirCurso(id, '')} />
            <Aviso title={n(a.sinCuenta.length, 'docente sin cuenta vinculada', 'docentes sin cuenta vinculada')} items={a.sinCuenta.map((x) => `${x.nombre}: ${x.motivo} (${n(x.bloques, 'bloque', 'bloques')})`)}>
              <p>Sus clases se publican «sin docente» y sus horas no lectivas no se publican. Vincule la cuenta en «Dotación docente» y publique otra vez.</p>
            </Aviso>
            <Aviso title={n(a.vacantes.length, 'asignación sin docente o vacante', 'asignaciones sin docente o vacantes')} items={a.vacantes.map((x) => `${x.texto}: ${n(x.bloques, 'bloque', 'bloques')}`)}>
              <p>Se publican «sin docente» para que el curso vea su clase.</p>
            </Aviso>
            <Aviso title={n(a.choques.length, 'bloque con choque', 'bloques con choque')} items={a.choques}>
              <p>Se publican igual. Conviene resolverlos antes en la grilla.</p>
            </Aviso>
            <Aviso title={`${n(a.sinUbicar.reduce((t, x) => t + x.horas, 0), 'hora sin ubicar', 'horas sin ubicar')}`} items={a.sinUbicar.map((x) => `${x.texto}: ${x.horas} h`)}>
              <p>No están en el horario: no se publican.</p>
            </Aviso>
            <Aviso title={n(a.cruces.length, 'bloque creado a mano se cruza', 'bloques creados a mano se cruzan')} items={a.cruces}>
              <p>Se conservan junto a lo publicado, salvo que marque quitarlos.</p>
            </Aviso>
            <Aviso title={n(a.sinSala.length, 'sala sin su par en Espacios', 'salas sin su par en Espacios')} items={a.sinSala}>
              <p>Esas clases se publican sin sala. Use el mismo nombre en Datos y nóminas → Espacios.</p>
            </Aviso>
            <Aviso title={n(a.cursosVacios.length, 'curso de la plataforma queda sin clases publicadas', 'cursos de la plataforma quedan sin clases publicadas')} items={a.cursosVacios} />
            {a.compartidas ? <Note>{n(a.compartidas, 'bloque es', 'bloques son')} de varios cursos a la vez (electivos o grupos): se ven en el horario del docente con los cursos en el nombre.</Note> : null}
            <label className="m-check">
              <input type="checkbox" checked={noLectivos} disabled={busy} onChange={(e) => setNoLectivos(e.target.checked)} /> Incluir horas no lectivas y reuniones de cada docente ({p.noLectivos})
            </label>
            {p.cambiadosAMano || pisarCambiados ? (
              <label className="m-check">
                <input type="checkbox" checked={pisarCambiados} disabled={busy} onChange={(e) => setPisar(e.target.checked)} /> Reemplazar también lo que se cambió a mano en Horarios después de publicar{p.cambiadosAMano ? ` (${p.cambiadosAMano})` : ''}
              </label>
            ) : null}
            {p.manuales ? (
              <label className="m-check">
                <input type="checkbox" checked={quitarManuales} disabled={busy} onChange={(e) => setQuitar(e.target.checked)} /> Quitar {n(p.manuales, 'bloque creado', 'bloques creados')} a mano en Horarios
              </label>
            ) : null}
          </>
        ) : null}
        {problem ? (
          <div className="alert error" role="alert">
            {problem}
          </div>
        ) : null}
        <div className="row between">
          <span role="status">{busy ? `Publicando: ${sent} registros guardados…` : done || (p && !ops.length && !freno ? 'El horario publicado está al día.' : '')}</span>
          <div className="row">
            <button className="ghost" onClick={onClose} disabled={busy}>
              Cerrar
            </button>
            <button onClick={() => void publicar()} disabled={busy || !!freno || !ops.length}>
              {problem ? 'Reintentar' : `Publicar${ops.length ? ` ${n(ops.length, 'cambio', 'cambios')}` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Cursos emparejados a mano, para poder deshacer la elección. */
function Elegidos({ s, manual, courses, disabled, onClear }: { s: Staffing; manual: Record<string, string>; courses: { id: string; name?: unknown }[]; disabled: boolean; onClear: (id: string) => void }) {
  const list = s.plan.cursos.filter((c) => courses.some((x) => x.id === manual[c.id]));
  if (!list.length) return null;
  return (
    <p className="m-p">
      {list.map((c) => (
        <span key={c.id}>
          {c.nombre} se publica como {str(courses.find((x) => x.id === manual[c.id])?.name)}.{' '}
          <button type="button" className="m-link" disabled={disabled} onClick={() => onClear(c.id)}>
            Cambiar {c.nombre}
          </button>{' '}
        </span>
      ))}
    </p>
  );
}
