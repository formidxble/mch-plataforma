/** Fichas para imprimir (o guardar en PDF desde el navegador), una por curso y en orden. */
import { useState } from 'react';
import { fechaCorta } from '../../../../lib/libroRegistro';
import { comoNuevo, conclusionDe, encargados, esCierre, estudiantesDe, filasCurso, filasDe, GRUPOS, SECCION, seccionesDe, sugerenciasDe, tieneContenido, type Grupo } from '../../../../lib/libroTraspaso';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { PrintDoc } from '../../../gestion/PrintDoc';
import { Check, Empty } from '../../ui';
import type { Detalle, Fichas } from './datos';
import { eventoDe } from './Ficha';
import { hayDatos, Panel } from './Panel';
import { Lectura } from './Seccion';

export function Imprimir({ t, det, courseId, ficha }: { t: Fichas; det: Detalle; courseId: string; ficha: string }) {
  const { info } = useApp();
  const [datos, setDatos] = useState(true);
  const [focos, setFocos] = useState(true);
  const [vacias, setVacias] = useState(false);
  const nuevo = ficha.startsWith('nuevo_');
  const filas = filasDe(t.rows, ficha);
  const cursos: Rec[] = nuevo ? t.nuevos.flatMap((n) => (n.course ? [comoNuevo(n.course, n.nombre)] : [])) : t.courses;
  const list = cursos.filter((c) => (courseId === 'todos' ? filas.has(c.id) : c.id === courseId));
  const nombreEst = (id: string) => {
    const s = det.porId.get(id);
    return s ? `${str(s.apellido_paterno)} ${str(s.nombres).split(' ')[0]}`.trim() : 'Estudiante';
  };
  return (
    <>
      <div className="lib-card tra-opciones">
        <Check label="Incluir datos y gráficos" checked={datos} onChange={setDatos} />
        <Check label="Incluir estudiantes a focalizar" checked={focos} onChange={setFocos} />
        <Check label="Incluir secciones sin contenido" checked={vacias} onChange={setVacias} />
        <button className="lib-primary" disabled={!list.length} onClick={() => window.print()}>Imprimir {list.length > 1 ? `${list.length} fichas` : ''}</button>
      </div>
      {list.length === 0 ? <Empty>{t.loading ? 'Cargando…' : 'No hay fichas para imprimir.'}</Empty> : null}
      {list.map((c) => {
        const f = filasCurso(filas, c.id);
        const elegidos = nuevo ? new Set(t.nuevos.find((n) => n.course?.id === c.id)?.studentIds) : null;
        const students = elegidos ? det.students.filter((x) => elegidos.has(x.id)) : estudiantesDe(det.students, c.id, t.year, info.activeYear);
        const d = det.datos(nuevo ? '' : c.id, students, t.hoy);
        const con = conclusionDe(f.get('conclusion'));
        const sug = sugerenciasDe(f.get('sugerencias')).filter((x) => x.elegida);
        const ev = eventoDe(det.eventosCurso, c.id, ficha, f);
        const defs = seccionesDe(c, f).filter((x) => x.grupo !== 5 && (vacias || tieneContenido(f.get(x.key)) || (datos && x.grupo === 4 && hayDatos(x.panel, d))) && (focos || x.tipo !== 'foco'));
        return (
          <div key={c.id} className="tra-hoja">
            <PrintDoc title={`${nuevo ? 'Proyección de curso nuevo' : esCierre(c) ? 'Cierre de ciclo' : 'Ficha de traspaso'} · ${str(c.name)}`} subtitle={nuevo ? `Año ${t.year + 1}` : `Año ${t.year}${str(c.profesor_jefe_id) ? ` · Profesor jefe: ${t.nombre(str(c.profesor_jefe_id))}` : ''}`} right={`${students.length} estudiantes`}>
              {([1, 2, 3, 4] as Grupo[]).map((g) => {
                const del = defs.filter((x) => x.grupo === g);
                return del.length ? (
                  <section key={g} className="tra-doc-g">
                    <h3>{GRUPOS[g].titulo}</h3>
                    {del.map((x) => (
                      <div key={x.key} className="tra-doc-s">
                        <h4>{x.titulo}</h4>
                        {datos && x.panel && g === 4 && hayDatos(x.panel, d) ? <Panel clave={x.panel} d={d} nombre={focos ? nombreEst : () => 'Estudiante'} /> : null}
                        {tieneContenido(f.get(x.key)) || vacias ? <Lectura def={x} fila={f.get(x.key)} porId={det.porId} /> : null}
                        {encargados(f.get(x.key)).length ? <small className="muted">{encargados(f.get(x.key)).map(t.nombre).join(', ')}</small> : null}
                      </div>
                    ))}
                  </section>
                ) : null;
              })}
              {sug.length ? (
                <section className="tra-doc-g">
                  <h3>{SECCION.sugerencias!.titulo}</h3>
                  <ol>{sug.map((x, i) => <li key={i}><strong>{x.texto}</strong>{x.detalle ? `: ${x.detalle}` : ''}</li>)}</ol>
                </section>
              ) : null}
              {con.texto ? (
                <section className="tra-doc-g">
                  <h3>Conclusión{ev ? ` (${fechaCorta(ev.date)})` : ''}</h3>
                  <p className="tra-texto">{con.texto}</p>
                  {([['Fortalezas', con.fortalezas], ['Desafíos', con.desafios], ['Recomendaciones', con.recomendaciones]] as const).map(([k, v]) => (v ? <div key={k}><h4>{k}</h4><p className="tra-texto">{v}</p></div> : null))}
                </section>
              ) : null}
              <div className="tra-firmas"><span>Entrega</span><span>Recibe</span><span>UTP</span></div>
            </PrintDoc>
          </div>
        );
      })}
    </>
  );
}
