/** Prebásica: logro por ámbito del curso, objetivos de cada niño o niña en los dos semestres e informes para imprimir. */
import { Pencil, Printer } from 'lucide-react';
import { useState } from 'react';
import { nombreDe } from '../../../../lib/libroPlanillas';
import { cambioPrebasica, ejesDe, ejesPrebasica, filasDe, media, NIVELES, nivelAnterior, nivelesDe, opParche, pct, resumenAmbitos, sintesisPrebasica, type Fila, type Nivel, type ObjetivoNivel } from '../../../../lib/libroResultados';
import { newId, type Rec } from '../../../../lib/sync';
import { str, studentName, useApp } from '../../../../ui/context';
import { Modal, Select } from '../../../../ui/kit';
import { delCurso, Imprimir, Kpis, Logro, Quien, TablaEjes, type Datos } from './comun';

const sigla = (v: Nivel | undefined) => NIVELES.find((n) => n.id === v)?.sigla ?? '—';
const etiqueta = (v: Nivel | undefined) => NIVELES.find((n) => n.id === v)?.label ?? 'Sin dato';
const NivelTag = ({ v }: { v: Nivel | undefined }) => (
  <span className={`reg-tag ${v === 'L' ? 'ok' : v === 'M' ? 'info' : v === 'P' ? 'warn' : ''}`} title={etiqueta(v)}>
    {sigla(v)}
  </span>
);

interface Par {
  s1?: Rec | undefined;
  s2?: Rec | undefined;
}
export const parDe = (serie: Rec[]): Par => ({ s1: serie.find((r) => r.periodo === 's1'), s2: serie.find((r) => r.periodo === 's2') });
const nivelesPar = (d: Datos, p: Par, id: string): [ObjetivoNivel[], ObjetivoNivel[]] => [p.s1 ? nivelesDe(p.s1, id, d.catalogos) : [], p.s2 ? nivelesDe(p.s2, id, d.catalogos) : []];
const logroDe = (l: ObjetivoNivel[]) => resumenAmbitos(l.map((x) => ({ a: '', v: x.v })))[0]?.logro ?? null;

export function DetallePrebasica({ d, r, serie, course }: { d: Datos; r: Rec; serie: Rec[]; course: Rec }) {
  const [abierto, setAbierto] = useState('');
  const [imprime, setImprime] = useState<string[] | null>(null);
  const par = parDe(serie);
  const ids = [...new Set(serie.flatMap((x) => filasDe(x).map((f) => f.student_id)).filter(Boolean))].sort((a, b) => nombreDe(d.porId.get(a)).localeCompare(nombreDe(d.porId.get(b)), 'es'));
  const faltan = d.puedeEditar(r) ? delCurso(d, course.id).filter((s) => !filasDe(r).some((f) => f.student_id === s.id)) : [];
  const sinFicha = filasDe(r).filter((f) => !f.student_id);
  const prom = media(ejesDe(r).map((e) => e.logro));
  const catalogo = d.catalogos[str(r.catalogo)] ?? [];
  const vincular = (i: number, student_id: string) => {
    const pendientes = sinFicha[i]!;
    void d.guardar([opParche(r, { filas: filasDe(r).map((f) => (f === pendientes ? { ...f, student_id, nombre: undefined } : f)) })], 'Estudiante vinculado.');
  };
  return (
    <>
      <Kpis
        items={[
          ['Objetivos logrados', prom === null ? '—' : pct(prom), 'Promedio de los ámbitos, sobre lo evaluado'],
          ['Niños y niñas evaluados', filasDe(r).length],
          ['Objetivos de la pauta', catalogo.length || '—'],
        ]}
      />
      {!catalogo.length ? <p className="alert warn">No se encontró la pauta de este resultado. Cargue de nuevo la planilla para recuperar los objetivos.</p> : null}
      <TablaEjes results={serie} tipo="prebasica" titulo="Ámbito" />
      {sinFicha.length ? (
        <section className="lib-card">
          <h2 className="lib-h2">Sin ficha en la plataforma</h2>
          <ul className="res-apoyo">
            {sinFicha.map((f, i) => (
              <li key={i}>
                {str(f.nombre)}
                {d.puedeEditar(r) ? (
                  <select aria-label={`Ficha de ${str(f.nombre)}`} value="" onChange={(e) => vincular(i, e.target.value)}>
                    <option value="">Vincular con…</option>
                    {faltan.map((s) => (
                      <option key={s.id} value={s.id}>
                        {nombreDe(s)}
                      </option>
                    ))}
                  </select>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="lib-card" aria-label="Niños y niñas">
        <div className="lib-docs-head">
          <h2 className="lib-ch">Niños y niñas ({ids.length})</h2>
          <button className="lib-btn sm" disabled={!ids.length} onClick={() => setImprime(ids)}>
            <Printer size={15} aria-hidden="true" /> Imprimir informes del curso
          </button>
        </div>
        <div className="res-scroll">
          <table className="lib-t res-izq">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>1° semestre</th>
                <th>2° semestre</th>
                <th>Objetivos que avanzan</th>
                <th>Informe</th>
              </tr>
            </thead>
            <tbody>
              {ids.map((id) => {
                const [a, b] = nivelesPar(d, par, id);
                const c = cambioPrebasica(a, b);
                return (
                  <tr key={id}>
                    <td className="nom">
                      <Quien d={d} fila={{ student_id: id }} />
                    </td>
                    <td>
                      <Logro n={logroDe(a)} tipo="prebasica" />
                    </td>
                    <td>
                      <Logro n={logroDe(b)} tipo="prebasica" />
                    </td>
                    <td>{c ? `${c.avanza} avanzan · ${c.baja} bajan` : '—'}</td>
                    <td>
                      <button className="lib-btn sm" onClick={() => setAbierto(id)}>
                        Ver objetivos
                      </button>
                    </td>
                  </tr>
                );
              })}
              {faltan.map((s) => (
                <tr key={s.id}>
                  <td className="nom">{studentName(s)}</td>
                  <td colSpan={3} className="muted">
                    Sin evaluación
                  </td>
                  <td>
                    <button className="lib-btn sm" disabled={!catalogo.length} onClick={() => setAbierto(s.id)}>
                      Evaluar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {abierto ? (
        <Modal title={studentName(d.porId.get(abierto))} onClose={() => setAbierto('')} wide>
          <FichaPre key={`${abierto}${r.id}`} d={d} id={abierto} serie={serie} r={r} />
        </Modal>
      ) : null}
      {imprime ? (
        <Imprimir onDone={() => setImprime(null)}>
          <InformeCurso d={d} serie={serie} course={course} ids={imprime} />
          {imprime.map((id) => (
            <InformePre key={id} d={d} id={id} serie={serie} course={course} />
          ))}
        </Imprimir>
      ) : null}
    </>
  );
}

/** Objetivos de una persona agrupados por ámbito; quien cargó el resultado puede corregir niveles y escribir el comentario. */
export function FichaPre({ d, id, serie, r }: { d: Datos; id: string; serie: Rec[]; r: Rec }) {
  const par = parDe(serie);
  const course = d.courses.find((c) => c.id === r.course_id);
  const [s1, s2] = nivelesPar(d, par, id);
  const cat = d.catalogos[str(r.catalogo)] ?? [];
  const fila = filasDe(r).find((f) => f.student_id === id);
  const [edita, setEdita] = useState(!fila && d.puedeEditar(r));
  const [niveles, setNiveles] = useState(() => cat.map((_, i) => (typeof fila?.valores === 'string' ? (fila.valores[i] ?? 'N') : 'N')).join(''));
  const [comentario, setComentario] = useState(str(fila?.comentario));
  const [imprime, setImprime] = useState(false);
  const [busy, setBusy] = useState(false);
  const guardar = async () => {
    setBusy(true);
    const nueva: Fila = { ...fila, student_id: id, valores: niveles, ...(comentario.trim() ? { comentario: comentario.trim() } : { comentario: '' }) };
    const filas = fila ? filasDe(r).map((f) => (f.student_id === id ? nueva : f)) : [...filasDe(r), nueva];
    if (await d.guardar([opParche(r, { filas, ejes: ejesPrebasica(filas, cat) })], 'Evaluación guardada.')) setEdita(false);
    setBusy(false);
  };
  const sem = r.periodo === 's2' ? '2° semestre' : '1° semestre';
  const items: ObjetivoNivel[] = edita ? cat.map((o, i) => ({ ...o, v: niveles[i] as Nivel })) : s2.length ? s2 : s1;
  const comentarios = serie.flatMap((x) => {
    const c = str(filasDe(x).find((f) => f.student_id === id)?.comentario);
    return c ? [[x.periodo === 's2' ? '2° semestre' : '1° semestre', c]] : [];
  });
  return (
    <div className="res-form">
      <p className="muted">{sintesisPrebasica(s1, s2) || 'Aún no tiene objetivos evaluados.'}</p>
      {!edita ? (
        <div className="lib-rapidos">
          {d.puedeEditar(r) && cat.length ? (
            <button className="lib-btn sm" onClick={() => setEdita(true)}>
              <Pencil size={14} aria-hidden="true" /> Editar {sem}
            </button>
          ) : null}
          <button className="lib-btn sm" onClick={() => setImprime(true)}>
            <Printer size={15} aria-hidden="true" /> Imprimir informe
          </button>
        </div>
      ) : (
        <p className="alert info">Editando el {sem}. L: logrado · ML: medianamente logrado · PL: por lograr · NE: no evaluado.</p>
      )}
      {[...new Set(items.map((x) => x.a))].map((a) => (
        <section key={a}>
          <h2 className="lib-h2">{a}</h2>
          <ul className="res-obj">
            {items.map((x, i) =>
              x.a !== a ? null : (
                <li key={i}>
                  <span>
                    {[x.o, x.i].filter(Boolean).join(' · ')}
                    {x.n ? <small>{x.n}</small> : null}
                  </span>
                  {edita ? (
                    <span className="lib-seg" role="group" aria-label={`Nivel de ${x.o || x.i}`}>
                      {NIVELES.map((n) => (
                        <button key={n.id} title={n.label} aria-pressed={x.v === n.id} className={x.v === n.id ? 'on' : ''} onClick={() => setNiveles(niveles.slice(0, i) + n.id + niveles.slice(i + 1))}>
                          {n.sigla}
                        </button>
                      ))}
                    </span>
                  ) : (
                    <span className="res-paso">
                      {s2.length && s1.length ? (
                        <>
                          <NivelTag v={nivelAnterior(s1, x)} /> →{' '}
                        </>
                      ) : null}
                      <NivelTag v={x.v} />
                    </span>
                  )}
                </li>
              ),
            )}
          </ul>
        </section>
      ))}
      {edita ? (
        <>
          <label className="reg-fld">
            <span>Comentario para la familia (opcional)</span>
            <textarea rows={3} maxLength={2000} value={comentario} onChange={(e) => setComentario(e.target.value)} />
          </label>
          <div className="row end">
            <button className="lib-btn" onClick={() => setEdita(false)}>
              Cancelar
            </button>
            <button className="lib-primary" disabled={busy} onClick={() => void guardar()}>
              Guardar evaluación
            </button>
          </div>
        </>
      ) : (
        comentarios.map(([s, c]) => (
          <div key={s} className="reg-campo">
            <span>Comentario {s}</span>
            <p>{c}</p>
          </div>
        ))
      )}
      {imprime ? (
        <Imprimir onDone={() => setImprime(false)}>
          <InformePre d={d} id={id} serie={serie} course={course} />
        </Imprimir>
      ) : null}
    </div>
  );
}

function InformeCurso({ d, serie, course, ids }: { d: Datos; serie: Rec[]; course: Rec; ids: string[] }) {
  return (
    <article>
      <h1>Evaluación de Prebásica · {str(course.name)}</h1>
      <p>
        Año {d.year} · {ids.length} niños y niñas evaluados
      </p>
      <TablaEjes results={serie} tipo="prebasica" titulo="Ámbito" />
    </article>
  );
}

function InformePre({ d, id, serie, course }: { d: Datos; id: string; serie: Rec[]; course: Rec | undefined }) {
  const { info } = useApp();
  const [s1, s2] = nivelesPar(d, parDe(serie), id);
  const base = s2.length ? s2 : s1;
  const ambitos = (l: ObjetivoNivel[]) => new Map(resumenAmbitos(l).map((x) => [x.ambito, x.logro]));
  const [m1, m2] = [ambitos(s1), ambitos(s2)];
  return (
    <article>
      <p>{info.appName}</p>
      <h1>Informe de evaluación · Educación Parvularia</h1>
      <p>
        <b>{studentName(d.porId.get(id))}</b> · {str(course?.name)} · {d.year}
      </p>
      <p>{sintesisPrebasica(s1, s2)}</p>
      <table>
        <thead>
          <tr>
            <th>Ámbito, núcleo y objetivo</th>
            <th>1° sem.</th>
            <th>2° sem.</th>
          </tr>
        </thead>
        <tbody>
          {[...new Set(base.map((x) => x.a))].flatMap((a) => [
            <tr key={a} className="ambito">
              <th>{a}</th>
              <th>{m1.get(a) == null ? '' : pct(m1.get(a)!)}</th>
              <th>{m2.get(a) == null ? '' : pct(m2.get(a)!)}</th>
            </tr>,
            ...base
              .filter((x) => x.a === a)
              .map((x, i) => (
                <tr key={`${a}${i}`}>
                  <td>{[x.n, x.o, x.i].filter(Boolean).join(' · ')}</td>
                  <td>{sigla(s2.length ? nivelAnterior(s1, x) : x.v)}</td>
                  <td>{s2.length ? sigla(x.v) : '—'}</td>
                </tr>
              )),
          ])}
        </tbody>
      </table>
      <p className="nota">{NIVELES.map((n) => `${n.sigla}: ${n.label.toLowerCase()}`).join(' · ')}</p>
      {serie.map((r) => {
        const c = str(filasDe(r).find((f) => f.student_id === id)?.comentario);
        return c ? <p key={r.id}>{c}</p> : null;
      })}
      <div className="firmas">
        <span>Educadora de párvulos</span>
        <span>Apoderado o apoderada</span>
      </div>
    </article>
  );
}

/** Parte una evaluación sin planilla: usa una pauta ya guardada y se completa niño por niño. */
export function NuevaPrebasica({ d, courseId, onClose }: { d: Datos; courseId: string; onClose: () => void }) {
  const existentes = d.results.filter((r) => r.kind === 'prebasica' && r.course_id === courseId);
  const claves = Object.keys(d.catalogos);
  const [periodo, setPeriodo] = useState(existentes.some((r) => r.periodo === 's1') ? 's2' : 's1');
  const [catalogo, setCatalogo] = useState(str(existentes[0]?.catalogo) || (claves[0] ?? ''));
  const ya = existentes.some((r) => r.periodo === periodo);
  return (
    <Modal title="Evaluar sin planilla · Prebásica" onClose={onClose}>
      {claves.length ? (
        <div className="res-form">
          <p className="muted">Use una pauta ya guardada; después abra a cada niño o niña para marcar sus niveles.</p>
          <Select label="Semestre" value={periodo} onChange={setPeriodo} options={[{ value: 's1', label: '1° semestre' }, { value: 's2', label: '2° semestre' }]} />
          <Select label="Pauta" value={catalogo} onChange={setCatalogo} options={claves.map((k) => ({ value: k, label: `${d.catalogos[k]!.length} objetivos · ${[...new Set(d.catalogos[k]!.map((o) => o.a))].slice(0, 3).join(', ')}` }))} />
          {ya ? <p className="alert warn">Ese semestre ya tiene evaluación en este curso.</p> : null}
          <div className="row end">
            <button className="lib-btn" onClick={onClose}>
              Cancelar
            </button>
            <button
              className="lib-primary"
              disabled={ya || !catalogo}
              onClick={async () => (await d.guardar([{ table: 'results', op: 'upsert', id: newId('res_'), expectedRev: 0, data: { kind: 'prebasica', course_id: courseId, asignatura: 'Prebásica', periodo, fecha: '', catalogo, ejes: [], filas: [] } }], 'Evaluación creada: marque los niveles de cada niño o niña.')) && onClose()}
            >
              Crear evaluación
            </button>
          </div>
        </div>
      ) : (
        <p>Aún no hay ninguna pauta guardada. Cargue primero la planilla de un curso: sus ámbitos y objetivos quedan disponibles para los demás.</p>
      )}
    </Modal>
  );
}

