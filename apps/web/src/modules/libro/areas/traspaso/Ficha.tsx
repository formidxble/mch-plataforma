/** Ficha de un curso por grupos de secciones, con los datos de la plataforma al lado. Sirve también para un curso nuevo. */
import { Download, Printer, RotateCcw, UserPlus, Wand } from 'lucide-react';
import { useMemo, useState } from 'react';
import { avanceDe, dataDe, encargados, esCierre, GRUPOS, opBorrador, plazoDe, SECCION, seccionesDe, tieneContenido, type Grupo, type SeccionDef } from '../../../../lib/libroTraspaso';
import { borradorDatos, datosEnTexto } from '../../../../lib/libroTraspasoDatos';
import { nombresOcultos, pedidoSeccion } from '../../../../lib/libroTraspasoIa';
import type { MutateOp, Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { AsignarSeccion } from './Asignar';
import { ConclusionFinal, Sugerencias } from './Cierre';
import { Avance, useGuardar, useIa, type Detalle, type Fichas } from './datos';
import { descargarFicha } from './exportar';
import { Panel } from './Panel';
import { Reiniciar } from './Reiniciar';
import { Seccion } from './Seccion';

/** Cierre registrado de la ficha: por su id o, si la fila se rehízo, por el nombre de la ficha. */
export function eventoDe(eventos: Rec[], courseId: string, ficha: string, filas: ReadonlyMap<string, Rec>): Rec | undefined {
  const id = str(dataDe(filas.get('conclusion')).evento_id);
  return eventos.find((e) => e.id === id) ?? eventos.find((e) => e.kind === 'cierre_traspaso' && e.course_id === courseId && (e.details as { ficha?: string } | undefined)?.ficha === ficha);
}

export function Ficha({ t, det, course, ficha, filas, students, titulo }: { t: Fichas; det: Detalle; course: Rec; ficha: string; filas: ReadonlyMap<string, Rec>; students: Rec[]; titulo: string }) {
  const { user } = useApp();
  const { guardar: escribir, por } = useGuardar();
  const ia = useIa();
  const [grupo, setGrupo] = useState<Grupo>(1);
  const [asigna, setAsigna] = useState<SeccionDef | null>(null);
  const [reinicia, setReinicia] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const nuevo = ficha.startsWith('nuevo_');
  const datos = useMemo(() => det.datos(nuevo ? '' : course.id, students, t.hoy), [det, students, course.id, nuevo, t.hoy]);
  const nombres = useMemo(() => nombresOcultos(det.students, t.users), [det.students, t.users]);
  const nombreEst = (id: string) => {
    const s = det.porId.get(id);
    return s ? `${str(s.apellido_paterno)} ${str(s.nombres).split(' ')[0]}`.trim() : 'Estudiante';
  };
  const avance = avanceDe(course, filas);
  const defs = seccionesDe(course, filas);
  const grupos = ([1, 2, 3, 4, 5] as Grupo[]).filter((g) => defs.some((d) => d.grupo === g));
  const puede = (key: string) => !t.cerrado && (t.utp || encargados(filas.get(key)).includes(user.id));
  const evento = eventoDe(det.eventosCurso, course.id, ficha, filas);
  // Una sección nueva de un curso por armar la puede leer quien lo recibirá.
  const lectores = filas.get('curso_nuevo')?.lector_ids;
  const guardar = (ops: MutateOp[], ok?: string) => escribir(nuevo && lectores ? ops.map((o) => (o.table === 'course_sections' && o.expectedRev === 0 ? { ...o, data: { ...o.data, lector_ids: lectores } } : o)) : ops, ok);
  const conDatos = defs.filter((d) => d.tipo === 'texto' && !tieneContenido(filas.get(d.key)) && puede(d.key) && borradorDatos(d.key, datos));
  const completar = async () => {
    setOcupado(true);
    await guardar(conDatos.map((d) => opBorrador(ficha, course.id, d.key, filas.get(d.key), { texto: borradorDatos(d.key, datos) }, 'datos', t.hoy)), `${conDatos.length} secciones con borrador. Revise cada una y márquela como lista.`);
    setOcupado(false);
  };
  const redactar = (def: SeccionDef, texto: string) => ia(pedidoSeccion(def.titulo, def.ayuda, `Datos del año:\n${datosEnTexto(datos)}\n\nApuntes para la sección:\n${texto || '(sin apuntes)'}`, nombres), 'traspaso_seccion');

  const activo = grupos.includes(grupo) ? grupo : grupos[0]!;
  const comun = { ficha, course, filas, avance, datos, hoy: t.hoy, nombres, puede: { sugerencias: puede('sugerencias'), conclusion: puede('conclusion') } };
  return (
    <>
      <div className="lib-card tra-cab">
        <div>
          <Avance pct={avance.pct} label={`Avance de ${titulo}`} />
          <p className="muted small">
            {avance.listas} de {avance.total} secciones listas{avance.sinAsignar.length ? ` · ${avance.sinAsignar.length} sin asignar` : ''}{avance.concluida ? ' · Concluida' : ''}
          </p>
        </div>
        <div className="tra-acts">
          {conDatos.length ? (
            <button className="lib-btn sm" disabled={ocupado} onClick={() => void completar()}>
              <Wand size={15} aria-hidden="true" /> Completar con los datos ({conDatos.length})
            </button>
          ) : null}
          <a className="lib-btn sm" href={`#/libro/traspaso/imprimir/${course.id}/${ficha}`}>
            <Printer size={15} aria-hidden="true" /> Imprimir
          </a>
          <button className="lib-btn sm" onClick={() => descargarFicha(titulo, course, filas, det.porId, t.nombre)}>
            <Download size={15} aria-hidden="true" /> Excel
          </button>
          {t.utp && [...filas.keys()].some((k) => SECCION[k]) ? (
            <button className="lib-btn sm" onClick={() => setReinicia(true)}>
              <RotateCcw size={15} aria-hidden="true" /> Reiniciar
            </button>
          ) : null}
        </div>
      </div>
      {t.cerrado ? <p className="alert info">Ficha de {t.year}: el año está cerrado y solo se consulta.</p> : null}
      {esCierre(course) && !nuevo ? <p className="alert info">Cierre de ciclo: el curso egresa, así que la ficha pide menos secciones y su conclusión resume toda la trayectoria.</p> : null}
      <div className="lib-seg tra-grupos" role="group" aria-label="Grupos de la ficha">
        {grupos.map((g) => (
          <button key={g} className={g === activo ? 'on' : ''} aria-pressed={g === activo} onClick={() => setGrupo(g)}>
            {GRUPOS[g].titulo}
          </button>
        ))}
      </div>
      <p className="muted">{GRUPOS[activo].ayuda}</p>
      <div className="tra-lista">
        {activo === 5 ? (
          <>
            {defs.some((d) => d.key === 'sugerencias') ? <Sugerencias key={`s${filas.get('sugerencias')?.rev ?? 0}`} {...comun} /> : null}
            <ConclusionFinal {...comun} evento={evento} />
            {t.utp ? (
              <div className="tra-acts">
                {(['sugerencias', 'conclusion'] as const).filter((k) => defs.some((d) => d.key === k)).map((k) => (
                  <button key={k} className="lib-btn sm" onClick={() => setAsigna(SECCION[k]!)}>
                    <UserPlus size={14} aria-hidden="true" /> Asignar {k === 'conclusion' ? 'conclusión' : 'sugerencias'}
                    {encargados(filas.get(k)).length ? ` (${encargados(filas.get(k)).map(t.nombre).join(', ')})` : ''}
                  </button>
                ))}
              </div>
            ) : null}
          </>
        ) : (
          defs
            .filter((d) => d.grupo === activo)
            .map((def) => (
              <Seccion
                key={`${def.key}`}
                ficha={ficha}
                courseId={course.id}
                def={def}
                fila={filas.get(def.key)}
                config={t.config}
                hoy={t.hoy}
                plazo={t.cerrado ? '' : plazoDe(t.config, course.id, filas.get(def.key))}
                students={students}
                porId={det.porId}
                nombre={t.nombre}
                puede={puede(def.key)}
                por={por}
                guardar={guardar}
                borrador={borradorDatos(def.key, datos)}
                redactar={redactar}
                panel={def.panel ? <Panel clave={def.panel} d={datos} nombre={nombreEst} /> : null}
                acciones={
                  t.utp ? (
                    <button className="lib-btn sm" onClick={() => setAsigna(def)}>
                      <UserPlus size={14} aria-hidden="true" /> Asignar
                    </button>
                  ) : null
                }
              />
            ))
        )}
      </div>
      {asigna ? <AsignarSeccion t={t} course={course} def={asigna} fila={filas.get(asigna.key)} ficha={ficha} onClose={() => setAsigna(null)} /> : null}
      {reinicia ? <Reiniciar course={course} filas={filas} evento={evento} hoy={t.hoy} onClose={() => setReinicia(false)} onDescargar={() => descargarFicha(titulo, course, filas, det.porId, t.nombre)} /> : null}
    </>
  );
}
