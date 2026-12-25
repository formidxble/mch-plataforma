import { formatDate } from '../../../../lib/dates';
import { ESTADOS_ACCION, ESTADOS_PLAN, logro, NIVELES_LOGRO, TIPO_PLAN, type PlanDatos } from '../../../../lib/libroPlanes';
import { LineasFirma, Membrete } from '../cartas/comun';

/** Impresión formal de un plan. `titular` es el estudiante o el curso; `subtitulo`, el curso y el RUN. */
export function HojaPlan({ d, titular, subtitulo }: { d: PlanDatos; titular: string; subtitulo: string }) {
  const t = TIPO_PLAN[d.type];
  const pct = logro(d.evaluation);
  const columnas = t.asignaturas ?? [];
  const media = (v: Record<string, number>) => {
    const x = Object.values(v);
    return x.length ? (x.reduce((a, b) => a + b, 0) / x.length).toFixed(1).replace('.', ',') : '';
  };
  return (
    <article className="ca-doc">
      <Membrete titulo={t.label} detalle={[titular, subtitulo].filter(Boolean).join(' · ')} />
      <table>
        <tbody>
          <tr>
            <th>Vigencia</th>
            <td>{[formatDate(d.desde), formatDate(d.hasta)].filter(Boolean).join(' al ') || '—'}</td>
            <th>Estado</th>
            <td>
              {ESTADOS_PLAN.find((e) => e.value === d.status)?.label}
              {d.approval?.estado === 'aprobado' ? ` · Aprobado por ${d.approval.nombre} el ${formatDate(d.approval.fecha)}` : ''}
            </td>
          </tr>
        </tbody>
      </table>
      {d.objective.trim() ? (
        <>
          <h2>Objetivo</h2>
          <p>{d.objective}</p>
        </>
      ) : null}
      {t.campos
        .filter((c) => d.details[c.key]?.trim())
        .map((c) => (
          <section key={c.key}>
            <h2>{c.label}</h2>
            <p>{d.details[c.key]}</p>
          </section>
        ))}
      {d.asignaturas.length ? (
        <>
          <h2>Apoyos por asignatura</h2>
          <table>
            <thead>
              <tr>
                <th>Asignatura</th>
                {columnas.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.asignaturas.map((a, i) => (
                <tr key={i}>
                  <td>{a.nombre}</td>
                  {columnas.map((c) => (
                    <td key={c.key}>{a[c.key]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
      {d.strategies.length ? (
        <>
          <h2>Estrategias</h2>
          <ul>
            {d.strategies.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </>
      ) : null}
      {d.actions.length ? (
        <>
          <h2>Acciones</h2>
          <table>
            <thead>
              <tr>
                <th>Acción</th>
                <th>Indicador</th>
                <th>Responsable</th>
                <th>Plazo</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {d.actions.map((a, i) => (
                <tr key={i}>
                  <td>{a.texto}</td>
                  <td>{a.indicador}</td>
                  <td>{a.responsable}</td>
                  <td>{formatDate(a.plazo)}</td>
                  <td>{ESTADOS_ACCION.find((e) => e.value === a.estado)?.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
      {d.seguimiento.length ? (
        <>
          <h2>Seguimiento por asignatura</h2>
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Asignatura</th>
                <th>Avance</th>
                <th>Observación</th>
              </tr>
            </thead>
            <tbody>
              {d.seguimiento.map((x, i) => (
                <tr key={i}>
                  <td>{formatDate(x.fecha)}</td>
                  <td>{x.asignatura}</td>
                  <td>{NIVELES_LOGRO.find((n) => n.value === x.nivel)?.label}</td>
                  <td>{x.observacion}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
      {pct !== null || d.evaluacion_final.trim() ? (
        <>
          <h2>Evaluación{pct !== null ? ` (logro ${pct} %)` : ''}</h2>
          {pct !== null ? (
            <table>
              <tbody>
                {d.evaluation.map((c, i) => (
                  <tr key={i}>
                    <td>{c.criterio}</td>
                    <td>{media(c.valores)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {d.evaluacion_final.trim() ? <p>{d.evaluacion_final}</p> : null}
        </>
      ) : null}
      {d.socializado_el ? <p>Socializado con la familia el {formatDate(d.socializado_el)}.</p> : null}
      <LineasFirma firmas={d.signatures.map((f) => ({ ...f, fecha: f.fecha ? `Firmado el ${formatDate(f.fecha)}` : '' }))} />
    </article>
  );
}
