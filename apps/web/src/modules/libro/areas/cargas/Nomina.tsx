/** Nómina del SIGE: compara el archivo con las fichas y aplica solo lo que la persona deja marcado. */
import { useMemo, useState } from 'react';
import { todayIso, formatDate } from '../../../../lib/dates';
import { compararNomina, leerMatricula, MARCADA, nombreFila, opsDeshacer, opsNomina, campoLabel, type Lectura, type Novedad, type TipoNovedad } from '../../../../lib/libroCargas';
import { nombreDe, runFormato, type HojaLeida } from '../../../../lib/libroPlanillas';
import { newId, type MutateOp, type MutateResultItem, type Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Entrada, guardarLotes, Pagina, useNucleo } from './comun';

const GRUPOS: { tipo: TipoNovedad; titulo: string; nota: string }[] = [
  { tipo: 'nuevo', titulo: 'Estudiantes nuevos', nota: 'No tienen ficha: se crearán en su curso.' },
  { tipo: 'curso', titulo: 'Cambios de curso', nota: 'Su ficha quedará en el curso que indica el archivo.' },
  { tipo: 'run', titulo: 'Posible cambio de RUN', nota: 'Mismo nombre y otro RUN. Marque solo si es la misma persona: se guarda el RUN nuevo y se conserva el anterior.' },
  { tipo: 'reingreso', titulo: 'Reingresos', nota: 'Estaban retirados y vuelven a figurar en la nómina.' },
  { tipo: 'retiro', titulo: 'Retiros por confirmar', nota: 'El archivo trae su fecha de retiro. Nadie se retira sin que usted lo marque.' },
  { tipo: 'ausente', titulo: 'No figuran en el archivo', nota: 'Están activos en un curso que el archivo incluye, pero no aparecen. Marque solo a quienes se retiraron.' },
  { tipo: 'datos', titulo: 'Datos por actualizar', nota: 'Un dato vacío en el archivo nunca borra el guardado.' },
];

export function Nomina() {
  const { user, info, sync, toast } = useApp();
  const n = useNucleo();
  const [leido, setLeido] = useState<Lectura | null>(null);
  const [marcas, setMarcas] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [hecho, setHecho] = useState<{ ops: MutateOp[]; antes: Map<string, Rec>; res: MutateResultItem[]; texto: string } | null>(null);
  const c = useMemo(() => (leido ? compararNomina(leido.filas, n.students) : null), [leido, n.students]);
  const curso = (id: unknown) => str(n.todosLosCursos.find((x) => x.id === id)?.name) || 'Sin curso';
  const marcada = (x: Novedad) => marcas[x.key] ?? MARCADA[x.tipo];
  const elegidas = c?.novedades.filter(marcada) ?? [];
  const otroAnio = !!leido?.anio && leido.anio !== info.activeYear;
  if (!user.courses.includes('*')) return <Pagina titulo="Nómina del SIGE" sub="Cargas masivas"><p className="alert info">La nómina se compara con todo el colegio, así que solo la carga quien tiene acceso a todos los cursos.</p></Pagina>;

  const leer = (hojas: HojaLeida[]) => {
    const l = leerMatricula(hojas, n.courses);
    if (!l.filas.length) return 'No se encontraron estudiantes. El archivo debe tener RUN, nombres y curso, o ser el texto de una lista de curso.';
    setMarcas({});
    setHecho(null);
    setLeido(l);
  };
  const aplicar = async () => {
    setBusy(true);
    const ops = opsNomina(elegidas, todayIso(), newId);
    const antes = new Map(n.students.map((s) => [s.id, s]));
    const g = await guardarLotes(sync, ops, toast);
    setBusy(false);
    if (!g) return;
    const guardadas = elegidas.slice(0, g.res.length);
    const cuantos = (t: TipoNovedad[], uno: string, varios: string) => {
      const k = guardadas.filter((x) => t.includes(x.tipo)).length;
      return k ? `${k} ${k === 1 ? uno : varios}` : '';
    };
    const texto = [cuantos(['nuevo'], 'ficha nueva', 'fichas nuevas'), cuantos(['curso'], 'cambio de curso', 'cambios de curso'), cuantos(['reingreso'], 'reingreso', 'reingresos'), cuantos(['retiro', 'ausente'], 'retiro', 'retiros'), cuantos(['datos', 'run'], 'ficha actualizada', 'fichas actualizadas')].filter(Boolean).join(', ');
    setHecho({ ops, antes, res: g.res, texto });
    setLeido(null);
    if (g.completo) toast('Nómina aplicada.', 'ok');
  };
  const deshacer = async () => {
    if (!hecho) return;
    setBusy(true);
    const g = await guardarLotes(sync, opsDeshacer(hecho.ops, hecho.antes, hecho.res), toast);
    setBusy(false);
    if (!g?.completo) return;
    toast('Se deshizo la carga.', 'ok');
    setHecho(null);
  };

  return (
    <Pagina titulo="Nómina del SIGE" sub="Se compara con las fichas guardadas; usted decide qué se aplica." nucleo={n}>
      {hecho ? (
        <div className="alert ok car-hecho" role="status">
          <span>Listo: {hecho.texto}.</span>
          <button className="lib-btn sm" disabled={busy} onClick={() => void deshacer()}>
            Deshacer esta carga
          </button>
        </div>
      ) : null}
      {!c ? (
        <Entrada ayuda="Descargue la nómina del SIGE en CSV o Excel. Si solo tiene la lista de curso en PDF, ábrala, copie todo el texto y péguelo." onLeer={leer} listo={!n.loading || n.students.length > 0} />
      ) : (
        <>
          <div className="lib-card car-resumen">
            <span>
              <b>{leido!.filas.length}</b> estudiantes en el archivo · <b>{c.cursos.length}</b> {c.cursos.length === 1 ? 'curso' : 'cursos'} · <b>{c.iguales}</b> sin cambios
            </span>
            <button className="lib-btn sm" onClick={() => setLeido(null)}>
              Elegir otro archivo
            </button>
          </div>
          {otroAnio ? <p className="alert error">El archivo es de {leido!.anio} y la plataforma está en {info.activeYear}. No se puede aplicar una nómina de otro año: revise el archivo o haga primero el cambio de año en Mantenimiento.</p> : null}
          {!c.novedades.length ? <p className="alert ok">La nómina coincide con las fichas: no hay nada que cambiar.</p> : null}
          {GRUPOS.map((g) => {
            const l = c.novedades.filter((x) => x.tipo === g.tipo);
            if (!l.length) return null;
            const todas = l.every(marcada);
            return (
              <section key={g.tipo} className="lib-card" aria-label={g.titulo}>
                <div className="car-grupo">
                  <h2 className="lib-ch">
                    {g.titulo} ({l.length})
                  </h2>
                  {/* Los retiros se confirman de a uno. */}
                  {g.tipo === 'ausente' || g.tipo === 'retiro' || g.tipo === 'run' ? null : (
                    <label className="lib-check">
                      <input type="checkbox" checked={todas} onChange={() => setMarcas({ ...marcas, ...Object.fromEntries(l.map((x) => [x.key, !todas])) })} /> Marcar todo
                    </label>
                  )}
                </div>
                <p className="muted small">{g.nota}</p>
                <ul className="car-lista">
                  {l.map((x) => {
                    const nombre = x.s ? nombreDe(x.s) : nombreFila(x.f!);
                    return (
                      <li key={x.key}>
                        <label>
                          <input type="checkbox" checked={marcada(x)} onChange={(e) => setMarcas({ ...marcas, [x.key]: e.target.checked })} />
                          <span>
                            <b>{nombre}</b>
                            <small>
                              {x.tipo === 'curso' ? `${curso(x.s!.course_id)} → ${curso(x.courseId)}` : curso(x.courseId)}
                              {x.tipo === 'nuevo' ? ` · ${runFormato(x.f!.run)}` : ''}
                              {x.tipo === 'run' ? ` · ${str(x.s!.rut)} → ${runFormato(x.f!.run)}` : ''}
                              {x.tipo === 'retiro' ? ` · retiro el ${formatDate(x.f!.retiro)}` : ''}
                            </small>
                            {x.cambios.map((k) => (
                              <small key={k.ruta}>
                                {campoLabel(k.ruta)}: <s>{k.antes || 'vacío'}</s> → {k.despues}
                              </small>
                            ))}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
          {c.revisar.length ? (
            <section className="lib-card" aria-label="No se aplican">
              <h2 className="lib-ch">No se aplican ({c.revisar.length})</h2>
              <p className="muted small">Corrija estas filas en el archivo y vuelva a cargarlo.</p>
              <ul className="car-lista">
                {c.revisar.map(({ f, motivo }) => (
                  <li key={f.n}>
                    <span>
                      <b>{nombreFila(f) || `Fila ${f.n}`}</b>
                      <small>
                        Fila {f.n}: {motivo}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="res-pie row end">
            <button className="lib-primary" disabled={busy || !elegidas.length || otroAnio} onClick={() => void aplicar()}>
              {busy ? 'Aplicando…' : `Aplicar ${elegidas.length} ${elegidas.length === 1 ? 'cambio' : 'cambios'}`}
            </button>
          </div>
        </>
      )}
    </Pagina>
  );
}
