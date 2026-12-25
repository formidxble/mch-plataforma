/**
 * Lista de quienes repiten: junta lo acordado en consejos cerrados con lo marcado aquí, sin necesidad de un consejo.
 * «Paso de curso» la toma como propuesta; nada se mueve hasta que administración lo confirme allí.
 */
import { UserPlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError } from '../../../../lib/api';
import { formatDate, todayIso } from '../../../../lib/dates';
import { anioDe, opRepitencia, type RepitenciaAcordada } from '../../../../lib/libroConsejo';
import { coincideEstudiante, nombreLista } from '../../../../lib/libroRegistro';
import { newId, type Rec } from '../../../../lib/sync';
import { personName, str, useApp } from '../../../../ui/context';

const MAX_RESULTADOS = 8;

export type Marcar = (student: Rec, courseId: string, resolucion: 'promueve' | 'repite', texto?: string) => Promise<boolean>;

/** Guarda la marca en la lista del curso (libro activo) y, si alguien la cambió entretanto, la repite sobre lo vigente. */
export function useMarcar(year: number): Marcar {
  const { sync, run, user } = useApp();
  return async (student, courseId, resolucion, texto = '') =>
    !!(await run(
      async () => {
        for (let i = 0; ; i++) {
          const cur = sync.select('course_events').find((e) => e.kind === 'repitencia' && e.course_id === courseId && anioDe(e) === year);
          try {
            await sync.mutate([opRepitencia(cur, { studentId: student.id, courseId, year, hoy: todayIso(), area: user.role === 'admin' ? 'direccion' : 'utp', resolucion, texto: texto.trim() }, newId('cev_'))]);
            return true;
          } catch (err) {
            if (!(err instanceof ApiError && err.code === 'CONFLICT') || i >= 3) throw err;
          }
        }
      },
      resolucion === 'repite' ? `${nombreLista(student)}: repite.` : `${nombreLista(student)}: ya no figura como repitente.`,
    ));
}

export function Repitentes({ year, filas, acordadas, users, puede, marcar }: { year: number; filas: { course: Rec; students: Rec[] }[]; acordadas: Map<string, RepitenciaAcordada>; users: Map<string, Rec>; puede: boolean; marcar: Marcar }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const todos = filas.flatMap((x) => x.students.map((student) => ({ student, course: x.course })));
  const lista = todos.filter((x) => acordadas.has(x.student.id));
  const hallados = q.trim().length < 2 ? [] : todos.filter((x) => coincideEstudiante(x.student, q));
  const hacer = async (f: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await f();
    setBusy(false);
    return ok;
  };
  return (
    <section className="lib-card con-repiten" aria-label={`Repiten en ${year}`}>
      <h2 className="lib-h2">
        Repiten en {year} <span className="muted small">{lista.length}</span>
      </h2>
      <p className="muted small">Aquí llegan los acuerdos de los consejos cerrados. También puede marcar directamente a quien repite, sin iniciar un consejo. «Paso de curso» propone esta lista y administración la confirma.</p>
      {puede ? (
        <>
          <div className="lib-buscar">
            <input type="search" style={{ paddingLeft: 12 }} aria-label="Agregar estudiante que repite" placeholder="Agregar estudiante que repite: nombre o RUN" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {q.trim().length >= 2 ? (
            <ul className="con-lista" aria-label="Resultados">
              {hallados.slice(0, MAX_RESULTADOS).map(({ student, course }) => (
                <li key={student.id} className="con-repite">
                  <span>
                    {nombreLista(student)} <span className="muted small">{str(course.name)}</span>
                  </span>
                  {acordadas.has(student.id) ? (
                    <span className="muted small">Ya está en la lista</span>
                  ) : (
                    <button className="lib-btn sm" disabled={busy} aria-label={`Marcar que repite ${nombreLista(student)}`} onClick={() => void hacer(() => marcar(student, course.id, 'repite')).then((ok) => ok && setQ(''))}>
                      <UserPlus size={14} aria-hidden="true" /> Repite
                    </button>
                  )}
                </li>
              ))}
              {hallados.length > MAX_RESULTADOS ? <li className="muted small">Hay {hallados.length - MAX_RESULTADOS} más: escriba más del nombre.</li> : null}
              {hallados.length ? null : <li className="muted small">Sin resultados.</li>}
            </ul>
          ) : null}
        </>
      ) : null}
      {lista.length ? (
        <ul className="con-lista" aria-label="Estudiantes que repiten">
          {lista.map(({ student, course }) => {
            const a = acordadas.get(student.id)!;
            return (
              <li key={student.id} className="con-repite">
                <span>
                  <a href={`#/estudiantes/${encodeURIComponent(student.id)}`}>{nombreLista(student)}</a> <span className="muted small">{str(course.name)}</span>
                  {a.directa ? <small className="muted">Marcado directamente{users.has(a.by) ? ` por ${personName(users.get(a.by))}` : ''}</small> : <small className="muted">Consejo del {formatDate(a.date)}</small>}
                  {a.directa && puede ? <Fundamento key={a.texto} nombre={nombreLista(student)} valor={a.texto} onSave={(texto) => hacer(() => marcar(student, course.id, 'repite', texto))} /> : a.texto ? <small className="pre">{a.texto}</small> : null}
                </span>
                {puede ? (
                  <button className="lib-btn sm" disabled={busy} aria-label={`Quitar de la lista a ${nombreLista(student)}`} onClick={() => void hacer(() => marcar(student, course.id, 'promueve'))}>
                    <X size={14} aria-hidden="true" /> Quitar
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">Todavía no hay estudiantes en la lista.</p>
      )}
    </section>
  );
}

function Fundamento({ nombre, valor, onSave }: { nombre: string; valor: string; onSave: (v: string) => Promise<boolean> }) {
  const [v, setV] = useState(valor);
  useEffect(() => setV(valor), [valor]);
  return (
    <span className="con-fundamento">
      <input type="text" maxLength={2000} aria-label={`Fundamento de ${nombre}`} placeholder="Fundamento (opcional)" value={v} onChange={(e) => setV(e.target.value)} />
      {v.trim() !== valor ? (
        <button className="lib-btn sm" onClick={() => void onSave(v)}>
          Guardar
        </button>
      ) : null}
    </span>
  );
}
