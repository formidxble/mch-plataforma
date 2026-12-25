/** Detalle de DIA, condiciones para la formación integral y dominio lector de un curso. */
import { useState } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { nombreDe } from '../../../../lib/libroPlanillas';
import { apoyoDia, atencionDe, CALIDAD, ejesDe, filasDe, focosCondiciones, lecturaDe, logra, media, opParche, pct, porPeriodo, periodoLabel, preguntasDe, preguntasDia, resumenLector, type Apoyo, type Columna } from '../../../../lib/libroResultados';
import type { Rec } from '../../../../lib/sync';
import { personName, str } from '../../../../ui/context';
import { Cambio, delCurso, Kpis, Logro, Quien, TablaEjes, type Datos } from './comun';

/** Filas del archivo original que no se pudieron unir a una ficha al traer los datos del sistema anterior. */
const SinVincular = ({ r }: { r: Rec }) => (Number(r.sin_vincular) > 0 ? <p className="muted small">{Number(r.sin_vincular)} {Number(r.sin_vincular) === 1 ? 'estudiante del archivo original no tiene' : 'estudiantes del archivo original no tienen'} ficha y no aparecen aquí.</p> : null);

export function ListaApoyo({ d, apoyo, titulo, vacio }: { d: Datos; apoyo: Apoyo[]; titulo: string; vacio: string }) {
  return (
    <section className="lib-card" aria-label={titulo}>
      <h2 className="lib-h2">
        {titulo} ({apoyo.length})
      </h2>
      {apoyo.length ? (
        <ul className="res-apoyo">
          {apoyo.map((a, i) => (
            <li key={i}>
              <Quien d={d} fila={a.fila} />
              <small>{a.motivos.join(' · ')}</small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{vacio}</p>
      )}
    </section>
  );
}

export function DetalleDia({ d, r, serie }: { d: Datos; r: Rec; serie: Rec[] }) {
  const filas = filasDe(r);
  const cols = Array.isArray(r.columnas) ? (r.columnas as Columna[]) : [];
  const prom = media(ejesDe(r).map((e) => e.logro));
  const apoyo = apoyoDia(r);
  const conNivel = filas.some((f) => str(f.nivel));
  const preguntas = preguntasDia(r);
  return (
    <>
      <Kpis
        items={[
          ['Promedio de los ejes', prom === null ? '—' : pct(prom), r.fecha ? formatDate(r.fecha) : periodoLabel('dia', r.periodo)],
          ['Estudiantes con resultado', filas.length || Number(r.n_estudiantes) || '—', filas.length ? '' : 'Solo hay datos del curso'],
          ['Requieren apoyo', filas.length ? apoyo.length : '—', filas.length ? 'Nivel bajo o la mitad sin lograr' : ''],
        ]}
      />
      <SinVincular r={r} />
      <TablaEjes results={serie} tipo="dia" titulo="Eje" />
      {filas.length ? <ListaApoyo d={d} apoyo={apoyo} titulo="Requieren apoyo" vacio="Nadie quedó en nivel bajo ni con la mitad de los indicadores sin lograr." /> : null}
      {preguntas.length ? (
        <section className="lib-card" aria-label="Preguntas con menor logro">
          <h2 className="lib-h2">Preguntas con menor logro</h2>
          <ul className="res-apoyo">
            {preguntas.slice(0, 5).map((p) => (
              <li key={p.n}>
                <span>
                  Pregunta {p.n} {p.eje ? <small>{p.eje}</small> : null}
                </span>
                <Logro n={p.logro} tipo="dia" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {filas.length ? (
        <details className="lib-card res-det">
          <summary>Resultados por estudiante</summary>
          <div className="res-scroll">
            <table className="lib-t res-izq">
              <thead>
                <tr>
                  <th>Estudiante</th>
                  {conNivel ? <th>Nivel</th> : null}
                  {cols.length ? <th>Logrados</th> : null}
                  {cols.map((c, i) => (
                    <th key={i} title={c.eje}>
                      {c.nombre}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filas.map((f, i) => {
                  const v = Array.isArray(f.valores) ? (f.valores as unknown[]) : [];
                  const ev = v.map(logra).filter((x) => x !== null);
                  return (
                    <tr key={i}>
                      <td className="nom">
                        <Quien d={d} fila={f} />
                      </td>
                      {conNivel ? <td>{str(f.nivel) || '—'}</td> : null}
                      {cols.length ? <td>{ev.length ? `${ev.filter((x) => x === 1).length} de ${ev.length}` : '—'}</td> : null}
                      {cols.map((_, k) => (
                        <td key={k} className={logra(v[k]) === 0 ? 'res-no' : ''}>
                          {str(v[k]) || '—'}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </>
  );
}

export function DetalleCondiciones({ r, serie }: { r: Rec; serie: Rec[] }) {
  const prom = media(ejesDe(r).map((e) => e.logro));
  const preguntas = preguntasDe(r);
  const { bajas, altas } = focosCondiciones(r);
  const lista = (l: typeof bajas) => (
    <ul className="res-apoyo">
      {l.map((p) => (
        <li key={p.n}>
          {p.texto}
          <Logro n={p.favorable} tipo="condiciones" />
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <p className="alert info">Resultados del curso completo. La plataforma no guarda ni muestra respuestas de una persona.</p>
      <Kpis
        items={[
          ['Promedio favorable', prom === null ? '—' : pct(prom), r.fecha ? formatDate(r.fecha) : ''],
          ['Estudiantes que respondieron', Number(r.n_estudiantes) || '—'],
          ['Dimensiones', ejesDe(r).length],
        ]}
      />
      <TablaEjes results={serie} tipo="condiciones" titulo="Dimensión" />
      {preguntas.length ? (
        <div className="lib-grid2">
          <section className="lib-card">
            <h2 className="lib-h2">Para priorizar</h2>
            {lista(bajas)}
          </section>
          <section className="lib-card">
            <h2 className="lib-h2">Fortalezas</h2>
            {altas.length ? lista(altas) : <p className="muted">Hay pocas preguntas para separar fortalezas.</p>}
          </section>
        </div>
      ) : null}
      {preguntas.length ? (
        <details className="lib-card res-det">
          <summary>Las {preguntas.length} preguntas</summary>
          <ul className="res-apoyo">
            {preguntas.map((p) => (
              <li key={p.n}>
                <span>
                  {p.n}. {p.texto} {p.eje ? <small>{p.eje}</small> : null}
                </span>
                <Logro n={p.favorable} tipo="condiciones" />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function Distribucion({ titulo, items, total }: { titulo: string; items: { nombre: string; n: number }[]; total: number }) {
  return (
    <section className="lib-card">
      <h2 className="lib-h2">{titulo}</h2>
      <ul className="res-dist">
        {items.map((x) => (
          <li key={x.nombre}>
            <span>{x.nombre}</span>
            <i aria-hidden="true">
              <i style={{ width: `${total ? (100 * x.n) / total : 0}%` }} />
            </i>
            <b>{x.n}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DetalleLector({ d, r, serie }: { d: Datos; r: Rec; serie: Rec[] }) {
  const s = resumenLector(r);
  const orden = serie.slice().sort(porPeriodo);
  const antes = orden[orden.findIndex((x) => x.id === r.id) - 1];
  const previo = antes ? resumenLector(antes) : null;
  const deAntes = new Map((antes ? filasDe(antes) : []).map((f) => [f.student_id, lecturaDe(f)]));
  const cambio = s.ppm !== null && previo?.ppm != null ? s.ppm - previo.ppm : null;
  return (
    <>
      <Kpis
        items={[
          ['Evaluados', `${s.evaluados} de ${s.total}`, r.fecha ? formatDate(r.fecha) : periodoLabel('lector', r.periodo)],
          ['Palabras por minuto', s.ppm === null ? '—' : Math.round(s.ppm), cambio === null ? 'Promedio de quienes leen' : `${cambio >= 0 ? '+' : '−'}${Math.abs(Math.round(cambio))} respecto de ${periodoLabel('lector', antes!.periodo).toLowerCase()}`],
          ['Lectura fluida', s.evaluados ? pct((100 * s.fluida) / s.evaluados) : '—', `${s.fluida} estudiantes`],
          ['Requieren atención', s.apoyo.length, 'Por resultado o indicación del equipo'],
        ]}
      />
      <SinVincular r={r} />
      <div className="lib-grid2">
        <Distribucion titulo="Calidad lectora" items={s.calidad} total={s.evaluados} />
        <Distribucion titulo="Velocidad lectora" items={s.velocidad} total={s.evaluados} />
      </div>
      <ListaApoyo d={d} apoyo={s.apoyo} titulo="Requieren atención" vacio="Nadie requiere atención según este resultado." />
      <Atencion d={d} r={r} />
      <details className="lib-card res-det" open>
        <summary>Resultados por estudiante</summary>
        <div className="res-scroll">
          <table className="lib-t res-izq">
            <thead>
              <tr>
                <th>Estudiante</th>
                <th>Calidad</th>
                <th>Velocidad</th>
                <th>Dificultad</th>
                <th>PPM</th>
                {antes ? <th>Cambio</th> : null}
                <th>Observaciones</th>
              </tr>
            </thead>
            <tbody>
              {filasDe(r).map((f, i) => {
                const l = lecturaDe(f);
                const a = f.student_id ? deAntes.get(f.student_id)?.ppm : null;
                return (
                  <tr key={i}>
                    <td className="nom">
                      <Quien d={d} fila={f} />
                    </td>
                    <td className={l.calidad === CALIDAD[0] || l.calidad === CALIDAD[1] ? 'res-no' : ''}>{l.calidad || '—'}</td>
                    <td>{l.velocidad || '—'}</td>
                    <td>{l.dificultad || '—'}</td>
                    <td>{l.ppm ?? '—'}</td>
                    {antes ? (
                      <td>
                        <Cambio n={a != null && l.ppm !== null ? l.ppm - a : null} unidad="palabras por minuto" />
                      </td>
                    ) : null}
                    <td>{l.obs || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

/** Estudiantes que el equipo pide mirar aunque su resultado no lo muestre, con su motivo. */
function Atencion({ d, r }: { d: Datos; r: Rec }) {
  const [quien, setQuien] = useState('');
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const lista = atencionDe(r);
  const guardar = async (atencion: object[], ok: string) => {
    setBusy(true);
    const listo = await d.guardar([opParche(r, { atencion })], ok);
    setBusy(false);
    return listo;
  };
  if (!d.puedeCargar && !lista.length) return null;
  return (
    <section className="lib-card" aria-label="Indicados por el equipo">
      <h2 className="lib-h2">Indicados por el equipo</h2>
      {lista.length ? (
        <ul className="res-apoyo">
          {lista.map((a, i) => (
            <li key={i}>
              <Quien d={d} fila={{ student_id: a.student_id }} />
              <small>{[a.motivo, personName(d.users.get(str(a.por))), a.fecha ? formatDate(a.fecha) : ''].filter(Boolean).join(' · ')}</small>
              {d.puedeCargar ? (
                <button className="link" disabled={busy} onClick={() => void guardar(lista.filter((_, k) => k !== i), 'Indicación retirada.')}>
                  Quitar
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Agregue a quien necesite atención aunque su resultado no lo muestre.</p>
      )}
      {d.puedeCargar ? (
        <div className="res-atencion">
          <select aria-label="Estudiante que requiere atención" value={quien} onChange={(e) => setQuien(e.target.value)}>
            <option value="">Elija estudiante</option>
            {delCurso(d, str(r.course_id)).map((s) => (
              <option key={s.id} value={s.id}>
                {nombreDe(s)}
              </option>
            ))}
          </select>
          <input aria-label="Motivo" placeholder="Motivo" maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <button className="lib-btn" disabled={busy || !quien || !motivo.trim()} onClick={async () => (await guardar([...lista, { student_id: quien, motivo: motivo.trim(), fecha: todayIso() }], 'Indicación agregada.')) && (setQuien(''), setMotivo(''))}>
            Agregar
          </button>
        </div>
      ) : null}
    </section>
  );
}
