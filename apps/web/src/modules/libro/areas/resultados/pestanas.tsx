/** «Resultados» dentro de la ficha del curso y del estudiante. */
import { useState } from 'react';
import { formatDate } from '../../../../lib/dates';
import { esBasica, esPrebasica } from '../../../../lib/libroPlanillas';
import { atencionDe, filasDe, lecturaDe, logra, periodoLabel, porPeriodo, TIPOS, type Tipo } from '../../../../lib/libroResultados';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Status } from '../../../../ui/kit';
import { DelCurso } from './index';
import { Seg, useDatos } from './comun';
import { Importar, type Abrir } from './Importar';
import { FichaPre } from './Prebasica';
import './resultados.css';

export function ResultadosCurso({ course }: { course: Rec; students: Rec[] }) {
  const { info } = useApp();
  const d = useDatos(info.activeYear);
  const tipos = TIPOS.filter((t) => (t.id === 'prebasica' ? esPrebasica(course) : t.id === 'lector' ? esBasica(course) : !esPrebasica(course)));
  const [tipo, setTipo] = useState<Tipo>(tipos[0]!.id);
  const [abrir, setAbrir] = useState<Abrir | null>(null);
  return (
    <>
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      {tipos.length > 1 ? <Seg label="Tipo de resultado" tabs={tipos} value={tipo} onChange={(t) => setTipo(t as Tipo)} /> : null}
      <DelCurso key={tipo} d={d} course={course} tipo={tipo} abrir={setAbrir} />
      {abrir ? <Importar abrir={abrir} d={d} onClose={() => setAbrir(null)} /> : null}
    </>
  );
}

export function ResultadosEstudiante({ student }: { student: Rec }) {
  const { info } = useApp();
  const years = [...new Set([info.activeYear, ...(info.archivedYears ?? [])])].sort((a, b) => b - a);
  const [year, setYear] = useState(info.activeYear);
  const d = useDatos(year);
  const mios = d.results.filter((r) => filasDe(r).some((f) => f.student_id === student.id) || atencionDe(r).some((a) => a.student_id === student.id)).sort(porPeriodo);
  const de = (k: Tipo) => mios.filter((r) => r.kind === k);
  const filaDe = (r: Rec) => filasDe(r).find((f) => f.student_id === student.id);
  const pre = de('prebasica');
  const indicaciones = mios.flatMap((r) => atencionDe(r).filter((a) => a.student_id === student.id));
  return (
    <div className="res-curso">
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      {years.length > 1 ? (
        <div className="lib-filtros">
          <select aria-label="Año de los resultados" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </div>
      ) : null}
      {!mios.length && !d.loading ? (
        <div className="lib-card">
          <p className="lib-vacio">Sin resultados individuales en {year}. Las condiciones para la formación integral solo existen por curso.</p>
        </div>
      ) : null}
      {de('dia').length ? (
        <section className="lib-card nopad res-scroll" aria-label="DIA">
          <table className="lib-t res-izq">
            <thead>
              <tr>
                <th>DIA</th>
                <th>Período</th>
                <th>Nivel</th>
                <th>Indicadores logrados</th>
              </tr>
            </thead>
            <tbody>
              {de('dia').map((r) => {
                const f = filaDe(r);
                const ev = (Array.isArray(f?.valores) ? (f.valores as unknown[]) : []).map(logra).filter((x) => x !== null);
                return (
                  <tr key={r.id}>
                    <td className="nom">{str(r.asignatura)}</td>
                    <td>{periodoLabel('dia', r.periodo)}</td>
                    <td>{str(f?.nivel) || '—'}</td>
                    <td>{ev.length ? `${ev.filter((x) => x === 1).length} de ${ev.length}` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : null}
      {de('lector').length ? (
        <section className="lib-card nopad res-scroll" aria-label="Dominio lector">
          <table className="lib-t res-izq">
            <thead>
              <tr>
                <th>Dominio lector</th>
                <th>Calidad</th>
                <th>Velocidad</th>
                <th>Dificultad</th>
                <th>PPM</th>
                <th>Observaciones</th>
              </tr>
            </thead>
            <tbody>
              {de('lector').map((r) => {
                const f = filaDe(r);
                const l = lecturaDe(f ?? { student_id: '' });
                return (
                  <tr key={r.id}>
                    <td className="nom">
                      {periodoLabel('lector', r.periodo)} {r.fecha ? <small className="muted">{formatDate(r.fecha)}</small> : null}
                    </td>
                    <td>{l.calidad || '—'}</td>
                    <td>{l.velocidad || '—'}</td>
                    <td>{l.dificultad || '—'}</td>
                    <td>{l.ppm ?? '—'}</td>
                    <td>{l.obs || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : null}
      {indicaciones.length ? (
        <section className="lib-card">
          <h2 className="lib-h2">Atención pedida por el equipo</h2>
          <ul className="res-apoyo">
            {indicaciones.map((a, i) => (
              <li key={i}>
                {a.motivo}
                <small>{a.fecha ? formatDate(a.fecha) : ''}</small>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {pre.length ? (
        <section className="lib-card" aria-label="Prebásica">
          <h2 className="lib-h2">Evaluación de Prebásica</h2>
          <FichaPre key={year} d={d} id={student.id} serie={pre} r={pre.at(-1)!} />
        </section>
      ) : null}
    </div>
  );
}
