/** Datos de matrícula: domicilio, apoderados y correos, campo por campo. No cambia el curso de nadie. */
import { useMemo, useState } from 'react';
import { aplicarCambios, campoLabel, compararMatricula, contenido, fichaNueva, leerMatricula, nombreFila, type Lectura } from '../../../../lib/libroCargas';
import { nombreDe, runFormato, runValido, type HojaLeida } from '../../../../lib/libroPlanillas';
import { can } from '../../../../lib/nav';
import { newId, type MutateOp } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Entrada, guardarLotes, Pagina, useNucleo } from './comun';

export function Matricula() {
  const { user, sync, toast } = useApp();
  const n = useNucleo();
  const [leido, setLeido] = useState<Lectura | null>(null);
  /** Campos que la persona decide no tocar en nadie, y cambios sueltos desmarcados. */
  const [sinCampo, setSinCampo] = useState<string[]>([]);
  const [fuera, setFuera] = useState<string[]>([]);
  const [crear, setCrear] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const c = useMemo(() => (leido ? compararMatricula(leido.filas, n.students) : null), [leido, n.students]);
  const campos = [...new Set(c?.cambios.flatMap((x) => x.cambios.map((k) => k.ruta)) ?? [])];
  const vale = (id: string, ruta: string) => !sinCampo.includes(ruta) && !fuera.includes(`${id}|${ruta}`);
  const cambios = (c?.cambios ?? []).map((x) => ({ ...x, cambios: x.cambios.filter((k) => vale(x.s.id, k.ruta)) })).filter((x) => x.cambios.length);
  const total = cambios.length + crear.length;
  const puedeCrear = can(user, 'core.imports');
  const alternar = (l: string[], k: string) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]);

  const leer = (hojas: HojaLeida[]) => {
    const l = leerMatricula(hojas, n.courses);
    if (!l.filas.length) return 'No se encontraron estudiantes. La planilla debe tener una fila de títulos con RUN o nombre.';
    setSinCampo([]);
    setFuera([]);
    setCrear([]);
    setLeido(l);
  };
  const aplicar = async () => {
    setBusy(true);
    const ops: MutateOp[] = [
      ...cambios.map((x): MutateOp => ({ table: 'students', op: 'upsert', id: x.s.id, expectedRev: x.s.rev, data: aplicarCambios(contenido(x.s), x.cambios) })),
      ...c!.sinFicha.filter((f) => crear.includes(f.run)).map((f): MutateOp => ({ table: 'students', op: 'upsert', id: newId('stu_'), expectedRev: 0, data: fichaNueva(f, '') })),
    ];
    const g = await guardarLotes(sync, ops, toast);
    setBusy(false);
    if (!g?.completo) return;
    toast(`${cambios.length} ${cambios.length === 1 ? 'ficha actualizada' : 'fichas actualizadas'}${crear.length ? ` y ${crear.length} por ubicar en «Fichas sin curso»` : ''}.`, 'ok');
    setLeido(null);
  };

  return (
    <Pagina titulo="Datos de matrícula" sub="Domicilio, apoderados, teléfonos y correos." nucleo={n}>
      {!c ? (
        <Entrada ayuda="La planilla necesita títulos en la primera fila y el RUN o el nombre de cada estudiante. Reconoce los datos de madre, padre, apoderado y suplente. Un dato vacío nunca borra el guardado." onLeer={leer} listo={!n.loading || n.students.length > 0} />
      ) : (
        <>
          <div className="lib-card car-resumen">
            <span>
              <b>{c.cambios.length}</b> fichas con cambios · <b>{c.iguales}</b> iguales · <b>{c.sinFicha.length}</b> sin ficha
            </span>
            <button className="lib-btn sm" onClick={() => setLeido(null)}>
              Elegir otro archivo
            </button>
          </div>
          {!c.cambios.length && !c.sinFicha.length ? <p className="alert ok">Las fichas ya tienen estos datos.</p> : null}
          {campos.length ? (
            <fieldset className="lib-card car-campos">
              <legend className="lib-ch">Qué datos actualizar</legend>
              {campos.map((k) => (
                <label key={k} className="lib-check">
                  <input type="checkbox" checked={!sinCampo.includes(k)} onChange={() => setSinCampo(alternar(sinCampo, k))} /> {campoLabel(k)} ({c.cambios.filter((x) => x.cambios.some((y) => y.ruta === k)).length})
                </label>
              ))}
            </fieldset>
          ) : null}
          {c.cambios.length ? (
            <section className="lib-card" aria-label="Cambios por estudiante">
              <h2 className="lib-ch">Cambios por estudiante</h2>
              <ul className="car-lista">
                {c.cambios.map((x) => (
                  <li key={x.s.id}>
                    <div>
                      <b>{nombreDe(x.s)}</b> <small>{str(n.todosLosCursos.find((k) => k.id === x.s.course_id)?.name)}</small> {x.modo === 'parecido' ? <span className="reg-tag warn">Revise que sea la misma persona</span> : null}
                      <ul className="car-campo">
                        {x.cambios.map((k) => (
                          <li key={k.ruta}>
                            <label className={vale(x.s.id, k.ruta) ? '' : 'no'}>
                              <input type="checkbox" disabled={sinCampo.includes(k.ruta)} checked={vale(x.s.id, k.ruta)} onChange={() => setFuera(alternar(fuera, `${x.s.id}|${k.ruta}`))} />
                              <span>
                                {campoLabel(k.ruta)}: <s>{k.antes || 'vacío'}</s> → <b>{k.despues}</b>
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {c.sinFicha.length ? (
            <section className="lib-card" aria-label="Sin ficha en la plataforma">
              <h2 className="lib-ch">Sin ficha en la plataforma ({c.sinFicha.length})</h2>
              <p className="muted small">{puedeCrear ? 'Marque a quienes quiera crear: quedarán en «Fichas sin curso» para asignarlos después. Lo habitual es cargar primero la nómina del SIGE.' : 'Se agregan con la nómina del SIGE, que carga Administración.'}</p>
              <ul className="car-lista">
                {c.sinFicha.map((f) => (
                  <li key={f.n}>
                    <label>
                      {puedeCrear ? <input type="checkbox" disabled={!runValido(f.run)} checked={crear.includes(f.run)} onChange={() => setCrear(alternar(crear, f.run))} /> : null}
                      <span>
                        <b>{nombreFila(f) || `Fila ${f.n}`}</b>
                        <small>{f.run ? `${runFormato(f.run)}${runValido(f.run) ? '' : ' · RUN no válido'}` : 'Sin RUN'}</small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="res-pie row end">
            <button className="lib-primary" disabled={busy || !total} onClick={() => void aplicar()}>
              {busy ? 'Aplicando…' : `Actualizar ${total} ${total === 1 ? 'ficha' : 'fichas'}`}
            </button>
          </div>
        </>
      )}
    </Pagina>
  );
}
