/** Partes del acta propias del consejo de promoción. */
import { CRITERIOS, D67, fmtNota, fmtPct, medidaLabel, RESOLUCION_LABEL, textoBrecha, textoDias, type Brecha, type Caso, type Dias } from '../../../../lib/libroConsejo';
import { str } from '../../../../ui/context';

/** Marco normativo y tabla con las resoluciones. */
export function MarcoActa({ dias, casos, nombre }: { dias: Dias; casos: Caso[]; nombre: (id: string) => string }) {
  return (
    <>
      <section>
        <h3>Marco normativo</h3>
        <p>
          Decreto 67 de 2018 del Ministerio de Educación, artículos 10 y 11. Requisitos de promoción: asignaturas aprobadas, o promedio final mínimo de {fmtNota(D67.promedioCon1)} con una reprobada y de {fmtNota(D67.promedioCon2)} con dos, y asistencia mínima de {D67.asistencia} % (calculada con {textoDias(dias)}). La situación de quienes no los cumplen se analizó en forma deliberativa y con criterio pedagógico.
        </p>
      </section>
      <section>
        <h3>Resoluciones</h3>
        <table>
          <thead>
            <tr>
              <th>Estudiante</th>
              <th>Promedio</th>
              <th>Asistencia</th>
              <th>Resolución</th>
            </tr>
          </thead>
          <tbody>
            {casos.map((c) => (
              <tr key={c.student_id}>
                <td>{nombre(c.student_id)}</td>
                <td>{fmtNota(c.promedio ?? null)}</td>
                <td>{fmtPct(c.asistencia ?? null)}</td>
                <td>{RESOLUCION_LABEL[c.resolucion ?? '']}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

export function CasoActa({ caso, nombre, brechas }: { caso: Caso; nombre: string; brechas: Brecha[] }) {
  const medidas = [...(caso.medidas ?? []).map(medidaLabel), ...str(caso.medidas_texto).split('\n').map((x) => x.trim())].filter(Boolean);
  const fila = (label: string, v: string) =>
    v.trim() ? (
      <p key={label} className="pre">
        <strong>{label}:</strong> {v}
      </p>
    ) : null;
  return (
    <section className="acta-caso">
      <h3>{nombre}</h3>
      {fila('Motivo del análisis', (caso.motivos ?? []).join('. '))}
      {CRITERIOS.map((x) => fila(x.label, str(caso[x.id]) || (x.id === 'brecha' ? textoBrecha(brechas) : '')))}
      {fila('Visión del estudiante', str(caso.vision_estudiante))}
      {fila('Visión del apoderado', str(caso.vision_apoderado))}
      {fila('Fuentes consideradas', str(caso.fuentes))}
      {fila('Resolución', RESOLUCION_LABEL[caso.resolucion ?? ''] ?? '')}
      {fila('Fundamento', str(caso.texto))}
      {medidas.length ? (
        <>
          <p>
            <strong>Medidas de acompañamiento:</strong>
          </p>
          <ul>
            {medidas.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
