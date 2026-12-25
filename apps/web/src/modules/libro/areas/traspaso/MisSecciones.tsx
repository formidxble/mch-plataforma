/** Una sola página con todo lo que la persona tiene a cargo, aunque sea de varios cursos. */
import { useMemo, useState } from 'react';
import { fechaCorta } from '../../../../lib/libroRegistro';
import { estudiantesDe, textoPlazo, type Tarea } from '../../../../lib/libroTraspaso';
import { borradorDatos, datosEnTexto } from '../../../../lib/libroTraspasoDatos';
import { nombresOcultos, pedidoSeccion } from '../../../../lib/libroTraspasoIa';
import { str, useApp } from '../../../../ui/context';
import { Empty } from '../../ui';
import { Avance, rutaFicha, useGuardar, useIa, type Detalle, type Fichas } from './datos';
import { Panel } from './Panel';
import { Seccion } from './Seccion';

const esNuevo = (x: Tarea) => str(x.fila.ficha).startsWith('nuevo_');
const clave = (x: Tarea) => `${str(x.fila.ficha)}|${x.course.id}`;

export function MisSecciones({ t, det }: { t: Fichas; det: Detalle }) {
  const { info } = useApp();
  const { guardar, por } = useGuardar();
  const ia = useIa();
  const [solo, setSolo] = useState(true);
  // Lo que se termina en esta visita sigue a la vista: si desapareciera al guardar, se perdería el hilo.
  const [inicio] = useState(() => new Set(t.mias.filter((x) => x.estado === 'lista').map((x) => x.fila.id)));
  const listas = t.mias.filter((x) => x.estado === 'lista').length;
  const faltan = t.mias.length - listas;
  const nombres = useMemo(() => nombresOcultos(det.students, t.users), [det.students, t.users]);
  const cursos = useMemo(() => {
    const out = new Map<string, { students: ReturnType<typeof estudiantesDe>; datos: ReturnType<Detalle['datos']> }>();
    for (const x of t.mias) {
      const id = clave(x);
      if (out.has(id)) continue;
      const elegidos = esNuevo(x) ? new Set(t.nuevos.find((n) => n.course?.id === x.course.id)?.studentIds) : null;
      const students = (elegidos ? det.students.filter((e) => elegidos.has(e.id)) : estudiantesDe(det.students, x.course.id, t.year, info.activeYear)).sort((a, b) => str(a.apellido_paterno).localeCompare(str(b.apellido_paterno), 'es'));
      out.set(id, { students, datos: det.datos(elegidos ? '' : x.course.id, students, t.hoy) });
    }
    return out;
  }, [t.mias, t.nuevos, det, t.year, t.hoy, info.activeYear]);
  if (!t.mias.length) return <Empty>{t.loading ? 'Cargando…' : 'No tiene secciones a su cargo. UTP las asigna en la ficha de cada curso.'}</Empty>;
  const proximo = t.mias.filter((x) => x.estado !== 'lista' && x.plazo).map((x) => x.plazo).sort()[0];
  const v = proximo ? textoPlazo(proximo, t.hoy) : null;
  const ver = t.mias.filter((x) => !solo || !inicio.has(x.fila.id));
  return (
    <>
      <div className="lib-card tra-cab">
        <div>
          <Avance pct={Math.round((listas / t.mias.length) * 100)} label="Mi avance" />
          <p className="muted small">
            {faltan ? `Le ${faltan === 1 ? 'falta 1 sección' : `faltan ${faltan} secciones`}` : 'Terminó todas sus secciones'}
            {v && faltan ? <span className={v.vencido ? 'error-text' : ''}> · Plazo {fechaCorta(proximo)} ({v.texto.toLowerCase()})</span> : null}
          </p>
        </div>
        <label className="check">
          <input type="checkbox" checked={solo} onChange={(e) => setSolo(e.target.checked)} /> Solo lo pendiente
        </label>
      </div>
      <div className="tra-lista">
        {ver.map((x, i) => {
          const c = cursos.get(clave(x))!;
          const nombreEst = (id: string) => str(det.porId.get(id)?.apellido_paterno) || 'Estudiante';
          return (
            <div key={`${clave(x)}${x.def.key}`}>
              {i === 0 || clave(ver[i - 1]!) !== clave(x) ? (
                <h2 className="lib-ch tra-curso-h">
                  <a href={rutaFicha(x.course.id, str(x.fila.ficha), t.year)}>{str(x.course.name)}</a>
                </h2>
              ) : null}
              {x.def.grupo === 5 ? (
                <section className="lib-card tra-sec">
                  <h3>{x.def.titulo}</h3>
                  <p className="muted small">{x.def.ayuda}</p>
                  <p><a className="lib-btn sm" href={rutaFicha(x.course.id, str(x.fila.ficha), t.year)}>Abrir la ficha para completarla</a></p>
                </section>
              ) : (
                <Seccion
                  ficha={str(x.fila.ficha)}
                  courseId={x.course.id}
                  def={x.def}
                  fila={x.fila}
                  config={t.config}
                  hoy={t.hoy}
                  plazo={x.plazo}
                  students={c.students}
                  porId={det.porId}
                  nombre={t.nombre}
                  puede={!t.cerrado}
                  por={por}
                  guardar={guardar}
                  borrador={borradorDatos(x.def.key, c.datos)}
                  redactar={(def, texto) => ia(pedidoSeccion(def.titulo, def.ayuda, `Datos del año:\n${datosEnTexto(c.datos)}\n\nApuntes para la sección:\n${texto || '(sin apuntes)'}`, nombres), 'traspaso_seccion')}
                  panel={x.def.panel ? <details><summary>Ver datos del curso</summary><Panel clave={x.def.panel} d={c.datos} nombre={nombreEst} /></details> : null}
                  abierta
                />
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
