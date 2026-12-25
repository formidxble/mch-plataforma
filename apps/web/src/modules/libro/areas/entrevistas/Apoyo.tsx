/** Resumen del estudiante para tener a la vista durante la entrevista. Lo reservado solo se cuenta. */
import { useMemo, useState, type ReactNode } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { apoderadoDe, apoyoEntrevista, entrevistadorDe, historialAcuerdo } from '../../../../lib/libroEntrevistas';
import type { Rec } from '../../../../lib/sync';
import { str, useApp, useTables } from '../../../../ui/context';
import { href, type Datos } from './datos';

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function Bloque({ titulo, n, abierto, children }: { titulo: string; n?: number; abierto?: boolean; children: ReactNode }) {
  return (
    <details open={abierto} className="ent-bloque">
      <summary>
        {titulo}
        {n === undefined ? null : <span className="lib-pill">{n}</span>}
      </summary>
      {children}
    </details>
  );
}

export function ApoyoPanel({ student, d }: { student: Rec; d: Datos }) {
  const { user } = useApp();
  const t = useTables(['plans', 'grades', 'attendance']);
  const [todas, setTodas] = useState(false);
  const plans = t.data.plans;
  const grades = t.data.grades;
  const attendance = t.data.attendance;
  const a = useMemo(() => apoyoEntrevista(student.id, { events: d.events, agreements: d.agreements, plans: plans ?? [], grades: grades ?? [], attendance: attendance ?? [] }), [student.id, d.events, d.agreements, plans, grades, attendance]);
  const hoy = todayIso();
  const ap = apoderadoDe(student);
  const flags = obj(student.flags);
  const neg = a.anotaciones.filter((e) => obj(e.details).polaridad === 'negativa').length;
  const entrevistas = todas ? a.entrevistas : a.entrevistas.slice(0, 3);
  return (
    <aside className="lib-card ent-apoyo" aria-label="Resumen del estudiante">
      <h2 className="lib-h2">Resumen del estudiante</h2>
      <p>
        <a href={`#/estudiantes/${encodeURIComponent(student.id)}`} target="_blank" rel="noopener noreferrer">
          {d.estudiante(student.id)}
        </a>{' '}
        <span className="muted">{d.curso(student.course_id)}</span>
      </p>
      <p className="small">
        {[ap.nombre ? `Apoderado(a): ${ap.nombre}` : '', ap.telefono].filter(Boolean).join(' · ')}
      </p>
      <div className="ent-chips">
        {flags.pie ? <span className="lib-pill">PIE</span> : null}
        {flags.riesgo_repitencia ? <span className="lib-pill">Riesgo de repitencia</span> : null}
        {a.reservados ? <span className="lib-pill">{a.reservados === 1 ? '1 registro reservado' : `${a.reservados} registros reservados`}</span> : null}
      </div>
      <Bloque titulo="Acuerdos abiertos" n={a.acuerdos.length} abierto>
        {a.acuerdos.length ? (
          <ul className="ent-mini">
            {a.acuerdos.map((x) => (
              <li key={x.id}>
                {str(x.text)}
                <small className={str(x.due_date) && str(x.due_date) < hoy ? 'error-text' : 'muted'}>
                  {[str(x.responsible_name), x.due_date ? `plazo ${formatDate(x.due_date)}` : '', historialAcuerdo(x, d.users).some((h) => h.texto.startsWith('Cambió')) ? 'reprogramado' : ''].filter(Boolean).join(' · ')}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Sin acuerdos abiertos.</p>
        )}
      </Bloque>
      <Bloque titulo="Entrevistas del año" n={a.entrevistas.length} abierto>
        <ul className="ent-mini">
          {entrevistas.map((e) => (
            <li key={e.id}>
              <strong>{formatDate(e.date)}</strong> {str(obj(e.details).motivo)}
              <p className="ent-extracto">{str(e.summary)}</p>
              <small className="muted">{[d.persona(entrevistadorDe(e)), str(obj(e.details).participantes)].filter(Boolean).join(' · ')}</small>
            </li>
          ))}
        </ul>
        {a.entrevistas.length > 3 ? (
          <button type="button" className="link" onClick={() => setTodas(!todas)}>
            {todas ? 'Ver menos' : `Ver las ${a.entrevistas.length}`}
          </button>
        ) : null}
        {a.entrevistas.length ? (
          <a className="small" href={href('historial', student.id)} target="_blank" rel="noopener noreferrer">
            Historial para imprimir
          </a>
        ) : (
          <p className="muted small">Sin entrevistas visibles este año.</p>
        )}
      </Bloque>
      <Bloque titulo="Anotaciones" n={a.anotaciones.length}>
        <p className="small">
          {a.anotaciones.length - neg} positivas · {neg} negativas
        </p>
        <ul className="ent-mini">
          {a.anotaciones.slice(0, 5).map((e) => (
            <li key={e.id}>
              <strong>{formatDate(e.date)}</strong> {obj(e.details).polaridad === 'negativa' ? 'Negativa' : 'Positiva'}: {str(e.summary)}
            </li>
          ))}
        </ul>
      </Bloque>
      <Bloque titulo="Notas">
        {a.notas.length ? (
          <>
            <p className="small">
              Promedio general <strong>{a.promedio || '—'}</strong> <span className="muted">{a.periodo}</span>
            </p>
            <ul className="ent-notas">
              {a.notas.map((x) => (
                <li key={x.asignatura}>
                  <span>{x.asignatura}</span> <strong className={x.baja ? 'error-text' : ''}>{x.final || '—'}</strong>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="muted small">Sin notas cargadas.</p>
        )}
      </Bloque>
      <Bloque titulo="Asistencia">
        <p className="small">
          {a.ausentes} inasistencias{a.justificados ? ` (${a.justificados} justificadas)` : ''} · {a.atrasos} atrasos
        </p>
      </Bloque>
      <Bloque titulo="Planes de apoyo" n={a.planes.length}>
        {a.planes.length ? (
          <ul className="ent-mini">
            {a.planes.map((p) => (
              <li key={p.id}>{str(p.objective) || str(p.type)}</li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Sin planes vigentes.</p>
        )}
      </Bloque>
      {str(obj(student.salud).resumen) && user.perms.includes('libro.view_fichas') ? (
        <Bloque titulo="Salud">
          <p className="small">{str(obj(student.salud).resumen)}</p>
        </Bloque>
      ) : null}
    </aside>
  );
}
