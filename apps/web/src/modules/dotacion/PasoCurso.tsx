/**
 * Paso de curso (Mantenimiento → Año, respaldo y plataforma): después del cierre, lleva a los estudiantes a su curso del
 * año nuevo. Se puede hacer por partes: cada curso se pasa cuando sus decisiones están listas y quien queda «por decidir»
 * se pasa otro día. El servidor valida y ejecuta; aquí se arma el pedido y se muestra su vista previa.
 */
import { ChevronDown, ChevronRight, GraduationCap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { closePlan, isDiag, type Diags } from '../../lib/cierre';
import { todayIso } from '../../lib/dates';
import { propuestaRepite, repitenciasAcordadas, repitenYaPasaron } from '../../lib/libroConsejo';
import { nombreLista } from '../../lib/libroRegistro';
import { ACCION_LABEL, armarPedido, cursoOrigen, decisionInicial, decode, destinosCercanos, EGRESADO, encode, estaActivo, POR_ESTUDIANTE, proponerDestino, yaPaso, type Accion, type Decision, type Pedido, type VistaPrevia } from '../../lib/pasoCurso';
import type { Rec } from '../../lib/sync';
import { str, useApp, useTables } from '../../ui/context';
import { Badge, Modal, Status, TextInput } from '../../ui/kit';

export function PasoCurso({ diags }: { diags: Diags }) {
  const { info } = useApp();
  const plan = closePlan(diags, todayIso());
  const core = diags.API_CORE;
  if (!plan || !isDiag(core) || !core.yearly) return null;
  const toYear = core.activeYear;
  const closed = core.yearly.DB_GESTION?.[toYear - 1] === 'congelado';
  const ready = closed && !plan.started && !plan.problems.length && info.activeYear === toYear;
  return (
    <>
      <h3 className="m-h3">
        <GraduationCap size={18} aria-hidden="true" /> Paso de curso{closed ? ` a ${toYear}` : ''}
      </h3>
      {ready ? (
        <Editor toYear={toYear} />
      ) : (
        <p className="m-muted">
          {closed && info.activeYear !== toYear ? `Recargue la plataforma en ${toYear} para hacer el paso de curso.` : plan.started ? `Complete primero el cierre de ${plan.year}.` : `Se habilita después de cerrar el año ${toYear}: cada estudiante pasa al curso siguiente, repite, egresa o se retira. Desde ya puede marcar a quienes repiten en Libro de Clases → Consejo de promoción.`}
        </p>
      )}
    </>
  );
}

const orden = (a: Rec, b: Rec) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name));

function Editor({ toYear }: { toYear: number }) {
  const { sync } = useApp();
  const t = useTables(['courses', 'students']);
  const from = toYear - 1;
  const students = t.data.students ?? [];
  const courses = useMemo(() => (t.data.courses ?? []).filter((c) => c.status !== 'inactivo').sort(orden), [t.data.courses]);
  const names = useMemo(() => new Map((t.data.courses ?? []).map((c) => [c.id, str(c.name) || c.id])), [t.data.courses]);
  const [mapEdits, setMapEdits] = useState<Record<string, string>>({});
  const [exceptions, setExceptions] = useState<Record<string, Decision | null>>({});
  const [included, setIncluded] = useState<string[]>([]);
  const [open, setOpen] = useState('');
  const [preview, setPreview] = useState<Pedido | null>(null);
  // Repitentes según los consejos cerrados y las marcas directas: se proponen, y la persona las aplica y puede cambiarlas.
  const cerrado = useTables(['course_events'], { year: from });
  const activo = useTables(['course_events']);
  const acordadas = useMemo(() => repitenciasAcordadas([...(cerrado.data.course_events ?? []), ...(activo.data.course_events ?? [])], from), [cerrado.data, activo.data, from]);
  const propuesta = propuestaRepite(acordadas, students, toYear, exceptions);
  const nPropuesta = Object.keys(propuesta).length;
  const pasaron = repitenYaPasaron(acordadas, students, toYear);
  const mapa = useMemo(() => Object.fromEntries(courses.map((c) => [c.id, mapEdits[c.id] ?? proponerDestino(c, courses)])), [courses, mapEdits]);
  const byOrigin = useMemo(() => {
    const m = new Map<string, Rec[]>();
    for (const s of students) {
      const id = cursoOrigen(s, toYear);
      if (id) m.set(id, [...(m.get(id) ?? []), s]);
    }
    for (const list of m.values()) list.sort((a, b) => nombreLista(a).localeCompare(nombreLista(b)));
    return m;
  }, [students, toYear]);
  const faltan = (id: string) => (byOrigin.get(id) ?? []).filter((s) => !yaPaso(s, toYear));
  const rows = courses.filter((c) => (byOrigin.get(c.id) ?? []).length > 0);
  const abiertos = rows.filter((c) => faltan(c.id).length > 0 && mapa[c.id]);
  const incl = included.filter((id) => abiertos.some((c) => c.id === id));
  const total = students.filter((s) => yaPaso(s, toYear)).length;
  const restan = rows.reduce((n, c) => n + faltan(c.id).length, 0);
  const destino = (v: string) => (v === EGRESADO ? 'Egresa' : v === POR_ESTUDIANTE ? 'Se decide por estudiante' : (names.get(v) ?? ''));
  const reload = () => sync.sync(['courses', 'students']);

  return (
    <div className="m-paso">
      <p className="m-p">
        Revise a qué curso pasa cada uno, abra la lista para marcar a quienes repiten, cambian de curso o se retiran, y marque los cursos que ya están listos. Puede hacerlo por partes: lo que quede por decidir se pasa otro día.
      </p>
      <Status loading={t.loading && !students.length} error={t.error} onRetry={() => void t.refresh()} />
      <p className="m-muted" data-testid="paso-avance">
        {total} con el paso hecho · {restan} todavía en su curso de {from}
      </p>
      {nPropuesta ? (
        <div className="alert" role="status">
          En la <a href="#/libro/consejo">lista de repitentes</a> {nPropuesta === 1 ? 'hay 1 estudiante por marcar' : `hay ${nPropuesta} estudiantes por marcar`}: {students.filter((s) => propuesta[s.id]).map((s) => `${nombreLista(s)} (${names.get(str(s.course_id))})`).join('; ')}.{' '}
          <button className="m-btn m-btn--sm" onClick={() => setExceptions((x) => ({ ...x, ...propuesta }))}>
            Marcar como «repite»
          </button>
        </div>
      ) : null}
      {pasaron.length ? (
        <div className="alert warn" role="status">
          Figuran como repitentes, pero ya pasaron de otra forma: {pasaron.map((s) => `${nombreLista(s)} (${names.get(cursoOrigen(s, toYear) ?? '')})`).join('; ')}. Ábralos en la lista de su curso y use «Corregir».
        </div>
      ) : null}
      <div className="m-table-wrap">
        <table className="m-table m-paso-tabla" aria-label="Cursos y su curso siguiente">
          <thead>
            <tr>
              <th>
                <label className="check">
                  <input type="checkbox" aria-label="Marcar todos los cursos" checked={abiertos.length > 0 && incl.length === abiertos.length} disabled={!abiertos.length} onChange={(e) => setIncluded(e.target.checked ? abiertos.map((c) => c.id) : [])} /> Listo
                </label>
              </th>
              <th>Curso {from}</th>
              <th>Por pasar</th>
              <th>En {toYear} pasa a</th>
              <th>Lista</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const pend = faltan(c.id);
              const nEx = pend.filter((s) => estaActivo(s) && (exceptions[s.id] === undefined ? decisionInicial(s, toYear) : exceptions[s.id])).length;
              const isOpen = open === c.id;
              const name = names.get(c.id)!;
              const near = destinosCercanos(c, courses);
              return [
                <tr key={c.id}>
                  <td>
                    <input type="checkbox" aria-label={`${name} listo para pasar`} checked={incl.includes(c.id)} disabled={!pend.length || !mapa[c.id]} onChange={(e) => setIncluded((l) => (e.target.checked ? [...l, c.id] : l.filter((x) => x !== c.id)))} />
                  </td>
                  <td>
                    <strong>{name}</strong>
                  </td>
                  <td>{pend.length ? pend.length : <Badge tone="ok">listo</Badge>}</td>
                  <td>
                    <select className="m-input" aria-label={`Curso siguiente de ${name}`} value={mapa[c.id]} disabled={!pend.length} onChange={(e) => setMapEdits((m) => ({ ...m, [c.id]: e.target.value }))}>
                      {mapa[c.id] ? null : <option value="">Elija…</option>}
                      <option value={EGRESADO}>Egresa</option>
                      <option value={POR_ESTUDIANTE}>Se decide por estudiante</option>
                      {[...near.sigue, ...near.repite.slice(1), ...near.otros].map((x) => (
                        <option key={x.id} value={x.id}>
                          {names.get(x.id)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button className="m-btn m-btn--sm" aria-expanded={isOpen} aria-label={`Lista de ${name}`} onClick={() => setOpen(isOpen ? '' : c.id)}>
                      {isOpen ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />} {nEx ? `${nEx} ${nEx === 1 ? 'excepción' : 'excepciones'}` : 'Ver lista'}
                    </button>
                  </td>
                </tr>,
                isOpen ? (
                  <tr key={`${c.id}-lista`}>
                    <td colSpan={5}>
                      <Lista course={c} students={byOrigin.get(c.id) ?? []} toYear={toYear} names={names} near={near} mapa={destino(mapa[c.id]!)} mapaId={mapa[c.id]!} exceptions={exceptions} acordadas={acordadas} onChange={(id, d) => setExceptions((x) => ({ ...x, [id]: d }))} />
                    </td>
                  </tr>
                ) : null,
              ];
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && !t.loading ? <p className="m-muted">No hay estudiantes con curso.</p> : null}
      <button className="m-btn m-btn--primary m-btn--sm" disabled={!incl.length} onClick={() => setPreview(armarPedido(toYear, incl, mapa, exceptions, students))}>
        Vista previa del paso ({incl.length} {incl.length === 1 ? 'curso' : 'cursos'})
      </button>
      {preview ? (
        <Previa
          pedido={preview}
          names={names}
          onClose={() => {
            setPreview(null);
            void reload().catch(() => {});
          }}
        />
      ) : null}
    </div>
  );
}

function Lista({ course, students, toYear, names, near, mapa, mapaId, exceptions, acordadas, onChange }: { course: Rec; students: Rec[]; toYear: number; names: Map<string, string>; near: ReturnType<typeof destinosCercanos>; mapa: string; mapaId: string; exceptions: Record<string, Decision | null>; acordadas: ReturnType<typeof repitenciasAcordadas>; onChange: (id: string, d: Decision | null) => void }) {
  const groups = (skip: string) => (
    <>
      <optgroup label="Pasa a">
        {near.sigue.filter((x) => x.id !== skip).map((x) => (
          <option key={x.id} value={`cambia:${x.id}`}>
            Pasa a {names.get(x.id)}
          </option>
        ))}
        <option value="egresa:">Egresa</option>
      </optgroup>
      <optgroup label="Repite">
        {near.repite.map((x) => (
          <option key={x.id} value={`repite:${x.id}`}>
            Repite en {names.get(x.id)}
          </option>
        ))}
      </optgroup>
      <optgroup label="Otras situaciones">
        <option value="retira:">Se retira del colegio</option>
        <option value="nuevo:">Matrícula nueva {toYear}: ya está en su curso</option>
      </optgroup>
      <optgroup label="Otro curso">
        {near.otros.filter((x) => x.id !== skip).map((x) => (
          <option key={x.id} value={`cambia:${x.id}`}>
            Pasa a {names.get(x.id)}
          </option>
        ))}
      </optgroup>
    </>
  );
  return (
    <ul className="m-paso-lista" aria-label={`Estudiantes de ${names.get(course.id)}`}>
      {students.map((s) => {
        const name = nombreLista(s);
        if (yaPaso(s, toYear)) return <Corregir key={s.id} s={s} toYear={toYear} name={name} names={names} origen={names.get(course.id)!} options={groups('')} />;
        if (!estaActivo(s))
          return (
            <li key={s.id}>
              <span>{name}</span>
              <span className="m-muted">{s.status === 'egresado' ? 'Egresado' : `Retirado durante ${toYear - 1}: queda así en su historial`}</span>
            </li>
          );
        const d = exceptions[s.id] === undefined ? decisionInicial(s, toYear) : exceptions[s.id]!;
        const retiro = (s.matricula as { estado?: unknown } | undefined)?.estado === 'retirado';
        return (
          <li key={s.id} className={d ? 'on' : ''}>
            <span>
              {name}
              {acordadas.has(s.id) ? <small className="m-muted"> · está en la lista de repitentes</small> : null}
              {retiro ? <small className="m-muted"> · en la matrícula figura como retirado</small> : null}
            </span>
            <select className="m-input" aria-label={`Situación de ${name}`} value={encode(d)} onChange={(e) => onChange(s.id, decode(e.target.value))}>
              <option value="">{mapaId === EGRESADO ? 'Egresa' : mapaId === POR_ESTUDIANTE || !mapaId ? 'Por decidir' : `Pasa a ${mapa}`}</option>
              {mapaId === POR_ESTUDIANTE || !mapaId ? null : <option value="pendiente:">Por decidir (no se mueve todavía)</option>}
              {groups(mapaId)}
            </select>
          </li>
        );
      })}
    </ul>
  );
}

/** Estudiante con el paso hecho: muestra cómo quedó y permite corregirlo o deshacerlo. */
function Corregir({ s, toYear, name, names, origen, options }: { s: Rec; toYear: number; name: string; names: Map<string, string>; origen: string; options: React.ReactNode }) {
  const { call, run, sync } = useApp();
  const paso = (s.paso_curso ?? {}) as { accion?: Accion };
  const accion = paso.accion ?? 'promueve';
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const quedo = accion === 'egresa' || accion === 'retira' ? (accion === 'egresa' ? 'Egresó' : 'Retirado') : accion === 'repite' ? `Repite en ${names.get(str(s.course_id))}` : accion === 'nuevo' ? `Matrícula nueva en ${names.get(str(s.course_id))}` : `Pasó a ${names.get(str(s.course_id))}`;
  const save = async () => {
    setBusy(true);
    const ok = await run(async () => {
      try {
        await call('API_CORE', 'admin.correctPromotion', { toYear, id: s.id, expectedRev: s.rev, ...decode(value!) });
      } finally {
        await sync.sync(['courses', 'students']).catch(() => {});
      }
      return true;
    }, `Se corrigió el paso de ${name}.`);
    setBusy(false);
    if (ok) setValue(null);
  };
  return (
    <li className="done">
      <span>
        {name} <Badge tone={accion === 'promueve' || accion === 'cambia' || accion === 'nuevo' ? 'ok' : 'info'}>{quedo}</Badge>
      </span>
      {value === null ? (
        <button className="link" onClick={() => setValue('')} aria-label={`Corregir a ${name}`}>
          Corregir
        </button>
      ) : (
        <span className="m-paso-corregir">
          <select className="m-input" aria-label={`Corrección de ${name}`} value={value} onChange={(e) => setValue(e.target.value)}>
            <option value="">Elija lo correcto…</option>
            <option value="pendiente:">
              Deshacer: vuelve a {origen} de {toYear - 1}, por decidir
            </option>
            {options}
          </select>
          <button className="m-btn m-btn--sm" disabled={!value || busy} onClick={() => void save()}>
            Guardar corrección
          </button>
          <button className="link" onClick={() => setValue(null)}>
            Cancelar
          </button>
        </span>
      )}
    </li>
  );
}

function Previa({ pedido, names, onClose }: { pedido: Pedido; names: Map<string, string>; onClose: () => void }) {
  const { call } = useApp();
  const { toYear } = pedido;
  const expected = `PASO ${toYear}`;
  const [p, setP] = useState<VistaPrevia | null>(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [done, setDone] = useState(false);
  const started = useRef(false);

  const load = async () => {
    setError('');
    setP(null);
    try {
      setP(await call<VistaPrevia>('API_CORE', 'admin.promoteStudents', { ...pedido, dryRun: true }));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  });

  const go = async () => {
    setBusy(true);
    setError('');
    let rev = p!.rev;
    let n = 0;
    try {
      for (;;) {
        const r = await call<{ promoted: number; remaining: number; rev: number }>('API_CORE', 'admin.promoteStudents', { ...pedido, expectedRev: rev });
        rev = r.rev;
        n += r.promoted;
        setSent((x) => x + r.promoted);
        if (!r.remaining) break;
      }
      setDone(true);
    } catch (err) {
      // No se sabe si el último lote alcanzó a guardarse: se vuelve a pedir la vista previa, que solo cuenta lo que falta.
      setConfirm('');
      await load();
      setError(`El paso se detuvo${n ? ` después de ${n} estudiantes` : ''}: ${(err as Error).message} Lo ya hecho quedó guardado; abajo está solo lo que falta. Revise y confirme para continuar.`);
    }
    setBusy(false);
  };

  const courses = p ? [...new Set(p.moves.map((m) => m.desde))].sort((a, b) => Object.keys(pedido.mapping).indexOf(a) - Object.keys(pedido.mapping).indexOf(b)) : [];
  const text = (m: VistaPrevia['moves'][number]) => {
    if (m.previo) return `${m.accion === 'egresa' ? 'ya egresados' : 'ya retirados'}`;
    if (m.accion === 'promueve' || m.accion === 'cambia') return `pasan a ${names.get(m.destino)}`;
    if (m.accion === 'repite') return `repiten en ${names.get(m.destino)}`;
    if (m.accion === 'nuevo') return `matrícula nueva (no se mueven)`;
    return m.accion === 'egresa' ? 'egresan' : ACCION_LABEL[m.accion].toLowerCase().replace('se retira', 'se retiran');
  };

  return (
    <Modal title={`Paso de curso a ${toYear}`} onClose={busy ? () => {} : onClose} wide>
      <div className="form">
        {error ? (
          <div className="alert error" role="alert">
            {error}
          </div>
        ) : null}
        {done ? (
          <>
            <div className="alert ok" role="status">
              <strong>Paso de curso hecho.</strong> {sent} estudiantes procesados. Si alguien quedó mal, ábralo en la lista de su curso y use «Corregir».
            </div>
            <div className="row end">
              <button onClick={onClose}>Listo</button>
            </div>
          </>
        ) : !p ? (
          error ? (
            <div className="row end">
              <button className="ghost" onClick={onClose}>
                Volver
              </button>
              <button onClick={() => void load()}>Reintentar</button>
            </div>
          ) : (
            <p className="muted">Calculando la vista previa…</p>
          )
        ) : (
          <>
            <p>
              <strong>{p.total}</strong> estudiantes cambian ahora{p.pending ? ` · ${p.pending} quedan por decidir` : ''}. Todavía no se ha guardado nada{sent ? ' de esta lista' : ''}.
            </p>
            <div className="m-table-wrap">
              <table className="m-table m-table--dense" aria-label="Por curso de origen">
                <thead>
                  <tr>
                    <th>Curso {toYear - 1}</th>
                    <th>Qué pasa</th>
                    <th>Estudiantes</th>
                  </tr>
                </thead>
                <tbody>
                  {courses.flatMap((c) =>
                    p.moves
                      .filter((m) => m.desde === c)
                      .map((m, i) => (
                        <tr key={`${c}-${m.accion}-${m.destino}-${String(m.previo)}`}>
                          <td>{i === 0 ? <strong>{names.get(c)}</strong> : ''}</td>
                          <td>{text(m)}</td>
                          <td>{m.n}</td>
                        </tr>
                      )),
                  )}
                </tbody>
              </table>
            </div>
            <div className="m-table-wrap">
              <table className="m-table m-table--dense" aria-label="Cómo quedan los cursos">
                <thead>
                  <tr>
                    <th>Curso</th>
                    <th>Matrícula {toYear}</th>
                    <th>Siguen con el curso de {toYear - 1}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...names.keys()].flatMap((id) => {
                    const r = p.result.find((x) => x.course === id);
                    return r
                      ? [
                          <tr key={id}>
                            <td>{names.get(id)}</td>
                            <td>{r.llegan}</td>
                            <td>{r.quedan || ''}</td>
                          </tr>,
                        ]
                      : [];
                  })}
                </tbody>
              </table>
            </div>
            {p.total ? (
              <>
                <TextInput label={`Escriba «${expected}» para confirmar`} value={confirm} onChange={setConfirm} />
                {busy ? <p className="muted">Guardando… {sent} listos.</p> : null}
                <div className="row end">
                  <button className="ghost" onClick={onClose} disabled={busy}>
                    Volver a revisar
                  </button>
                  <button disabled={busy || confirm !== expected} onClick={() => void go()}>
                    Pasar de curso a {p.total}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>No falta nadie por pasar con esta selección.</p>
                <div className="row end">
                  <button onClick={onClose}>Cerrar</button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
