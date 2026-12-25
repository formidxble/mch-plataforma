/** Para quien recibe un curso: qué ficha del año anterior le corresponde y cómo consultarla según su acceso. */
import { cursosDeOrigen, cursosNuevos, fichaNuevo, fichaTraspaso, filasDe, tieneContenido } from '../../../../lib/libroTraspaso';
import { str, useApp, useTables } from '../../../../ui/context';
import { rutaFicha, type Detalle, type Fichas } from './datos';

export function Recibe({ t, det }: { t: Fichas; det: Detalle }) {
  const { user, info } = useApp();
  const antes = info.activeYear - 1;
  const hay = t.year === info.activeYear && (info.archivedYears ?? []).includes(antes);
  const libro = useTables(['course_sections'], { year: antes, enabled: hay });
  if (!hay || user.courses.includes('*') || user.role === 'admin') return null;
  const filas = filasDe(libro.data.course_sections ?? [], fichaTraspaso(antes));
  const nuevos = cursosNuevos(libro.data.course_sections ?? [], fichaNuevo(info.activeYear), t.todos);
  const porCurso = new Map(t.todos.map((c) => [c.id, c]));
  const mios = t.todos.filter((c) => user.courses.includes(c.id) || nuevos.some((n) => n.course?.id === c.id)).map((c) => ({ c, origen: cursosDeOrigen(det.students, c.id, antes, porCurso), nuevo: nuevos.find((n) => n.course?.id === c.id) }));
  if (!mios.some((m) => m.origen.length || m.nuevo)) return null;
  return (
    <section className="lib-card tra-recibe">
      <h2 className="lib-h2">Cómo termina {antes} cada curso que recibe</h2>
      <ul>
        {mios.map(({ c, origen, nuevo }) =>
          origen.length || nuevo ? (
            <li key={c.id}>
              <strong>{str(c.name)}</strong>
              {nuevo ? <> · <a href={rutaFicha(c.id, fichaNuevo(info.activeYear), antes)}>Proyección del curso nuevo</a></> : null}
              {origen.map((o) => {
                const ve = [...(filas.get(o.courseId)?.values() ?? [])].some(tieneContenido);
                const jefe = str(o.course?.profesor_jefe_id);
                return (
                  <p key={o.courseId} className="small">
                    {o.n} {o.n === 1 ? 'estudiante viene' : 'estudiantes vienen'} de {str(o.course?.name) || 'otro curso'}.{' '}
                    {ve ? <a href={rutaFicha(o.courseId, fichaTraspaso(antes), antes)}>Ver su ficha {antes}</a> : <span className="muted">Su ficha {antes} está en el libro cerrado, que solo abren quienes tenían ese curso y el equipo directivo. Pídala impresa o en PDF a UTP{jefe ? ` o a ${t.nombre(jefe)}` : ''}.</span>}
                  </p>
                );
              })}
            </li>
          ) : null,
        )}
      </ul>
    </section>
  );
}
