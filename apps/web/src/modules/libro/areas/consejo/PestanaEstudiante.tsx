/** Pestaña de la ficha del estudiante: reuniones y consejos en que se trató su situación, con la resolución. */
import { formatDate } from '../../../../lib/dates';
import { medidaLabel, RESOLUCION_LABEL } from '../../../../lib/libroConsejo';
import { cerrada, KIND_LABEL, reunionesDeEstudiante, rutaReunion } from '../../../../lib/libroReuniones';
import type { Rec } from '../../../../lib/sync';
import { str, useTables } from '../../../../ui/context';
import { Badge, Status } from '../../../../ui/kit';

export default function PestanaEstudiante({ student }: { student: Rec }) {
  const t = useTables(['course_events']);
  const list = reunionesDeEstudiante(t.data.course_events ?? [], student.id);
  return (
    <section className="lib-card">
      <h2 className="lib-h2">Reuniones y consejo de promoción</h2>
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      {list.length === 0 && !t.loading ? <p className="muted">Su situación no se ha tratado en reuniones este año.</p> : null}
      {list.map(({ e, caso }) => (
        <div key={e.id} style={{ marginBottom: 16 }}>
          <p style={{ margin: 0 }}>
            <a href={e.kind === 'repitencia' ? '#/libro/consejo' : `#${rutaReunion(e)}`}>{str(e.title) || KIND_LABEL[str(e.kind)]}</a> <span className="muted small">{formatDate(e.date)}</span>{' '}
            {e.kind === 'consejo_evaluacion' || e.kind === 'repitencia' ? <Badge tone={caso.resolucion === 'promueve' ? 'ok' : caso.resolucion === 'repite' ? 'danger' : 'neutral'}>{RESOLUCION_LABEL[str(caso.resolucion)] + (cerrada(e) || e.kind === 'repitencia' || !caso.resolucion ? '' : ' (sin cerrar)')}</Badge> : null}
          </p>
          {str(caso.texto) ? <p className="pre">{str(caso.texto)}</p> : null}
          {Array.isArray(caso.medidas) && caso.medidas.length ? <p className="muted small">Medidas: {caso.medidas.map((m) => medidaLabel(str(m))).join(', ')}</p> : null}
        </div>
      ))}
    </section>
  );
}
