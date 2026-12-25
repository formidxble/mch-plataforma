/**
 * Horarios por curso: grilla de la jornada, asignaciones por ubicar (la grilla muestra dónde caben y por qué no),
 * mover, fijar o quitar bloques, bloques sin clases, generación automática, Excel y publicación al horario de Actividades.
 */
import { ChevronLeft, ChevronRight, Eraser, FileSpreadsheet, Lock, Send, Sparkles, SquareSlash, WandSparkles } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import type { ImportPlan } from '../../lib/cargas';
import { downloadBytes, XLSX_MIME } from '../../lib/descarga';
import { DIAS, type Sesion } from '../../lib/horarioDocente';
import { calcularSinClases, choques, contiguous, courseCells, disponibilidad, generarHorario, periodsOf, placedByUnit, slotKey, unitRooms, type CeldaCurso, type Disponibilidad, type Generado } from '../../lib/horariosCurso';
import { courseUnitHours, jefeCurso, jornadaOf, jornadaRows, type Curso, type Unit } from '../../lib/mantenimiento';
import { buildXlsx, type Cell } from '../../lib/xlsx';
import { str } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { borrarSesionOp, fileName, horarioCtx, sesionOp, useCambiarSesiones } from './cargaParts';
import { FileButton, ImportDialog, planDeArchivo } from './Importar';
import { Chip, MantPage, Note } from './parts';
import { PublicarHorario } from './PublicarHorario';
import { teacherName, useStaffing, type Staffing } from './useStaffing';

const CURSO_KEY = 'mch.mant.curso';
const COLOR: Record<string, string> = {
  ori: '#15803d', len: '#1d4ed8', ing: '#7c3aed', mat: '#be123c', geo: '#be123c', cie: '#15803d', bio: '#15803d', fis: '#0e7490', qui: '#a16207', cci: '#15803d',
  his: '#b45309', eci: '#b45309', fil: '#6d28d9', tec: '#475569', rel: '#0e7490', art: '#c2410c', mus: '#c2410c', efi: '#15803d',
};
const color = (u: Unit) => ({ '--asig': (!u.franja && COLOR[str(u.miembros[0]?.asignatura)]) || '#475569' }) as CSSProperties;

/** Lo elegido para ubicar: una unidad (`len` bloques seguidos) o un bloque que se mueve. */
interface Seleccion {
  unidad: string;
  len: number;
  mover?: Sesion;
}

export function HorariosCurso() {
  const s = useStaffing();
  const { plan, units, sessions } = s;
  const [cursoId, setCursoId] = useState(() => sessionStorage.getItem(CURSO_KEY) ?? '');
  const [sel, setSel] = useState<Seleccion | null>(null);
  const [editSin, setEditSin] = useState(false);
  const [bloque, setBloque] = useState<Sesion | null>(null);
  const [generar, setGenerar] = useState(false);
  const [publicar, setPublicar] = useState(false);
  const [plan2, setPlan2] = useState<ImportPlan | null>(null);
  const [busy, setBusy] = useState(false);

  const ctx = useMemo(() => horarioCtx(s), [plan, units, sessions, s.teachers, s.actividades, s.codes, s.fet]); // eslint-disable-line react-hooks/exhaustive-deps
  const conflictos = useMemo(() => choques(ctx), [ctx]);
  const placed = useMemo(() => placedByUnit(sessions), [sessions]);
  const i = Math.max(0, plan.cursos.findIndex((c) => c.id === cursoId));
  const curso = plan.cursos[i];
  const cells = useMemo(() => (curso ? courseCells(curso, ctx) : new Map<string, CeldaCurso[]>()), [curso, ctx]);
  const unit = sel ? units.find((u) => u.key === sel.unidad) : undefined;

  const elegir = (id: string) => {
    sessionStorage.setItem(CURSO_KEY, id);
    setCursoId(id);
    setSel(null);
    setEditSin(false);
  };
  const paso = (d: number) => elegir(plan.cursos[(i + d + plan.cursos.length) % plan.cursos.length]!.id);

  /** Disponibilidad de cada inicio posible. `p` se guarda según la jornada del primer curso de la unidad. */
  const slots = useMemo(() => {
    const m = new Map<string, Disponibilidad & { p: number }>();
    if (!sel || !unit || !curso) return m;
    const per = periodsOf(plan, curso);
    const base = periodsOf(plan, plan.cursos.find((c) => c.id === unit.cursos[0]));
    for (let d = 0; d < 5; d++)
      per.forEach((x, k) => {
        const p = base.findIndex((y) => y[0] === x[0]);
        m.set(slotKey(d, k), p < 0 ? { nivel: 'no', motivo: 'Ese bloque no calza con la jornada de los demás cursos.', p } : { ...disponibilidad(unit, d, p, sel.len, ctx, sel.mover?.id), p });
      });
    return m;
  }, [sel, unit, curso, plan, ctx]);

  const guardar = async (ops: Parameters<Staffing['mutate']>[0], ok: string) => {
    setBusy(true);
    const r = await s.mutate(ops, ok);
    setBusy(false);
    return r;
  };
  const ubicar = async (dia: number, p: number) => {
    if (!sel || !unit || busy) return;
    const b = { unidad: unit.key, dia, p, len: sel.len };
    const ok = await guardar([sel.mover ? sesionOp(s.anio, { ...b, fijo: sel.mover.fijo }, sel.mover) : sesionOp(s.anio, b)], sel.mover ? 'Bloque movido.' : 'Bloque ubicado.');
    if (!ok) return;
    const faltan = sel.mover ? 0 : unit.horas - (placed.get(unit.key) ?? 0) - sel.len;
    setSel(faltan > 0 ? { ...sel, len: Math.min(sel.len, faltan) } : null);
  };
  const setSinClases = (change: (actual: string[]) => string[], ok?: string) => curso && s.saveConfig((p) => ({ ...p, cursos: p.cursos.map((c) => (c.id === curso.id ? { ...c, sin_clases: change(c.sin_clases) } : c)) }), ok);

  const calcular = () => {
    if (!curso) return;
    const libres = calcularSinClases(curso, plan, units, new Set(cells.keys()));
    if (!libres.length) window.alert(`${curso.nombre} no tiene bloques sobrantes: sus horas de clase llenan la jornada.`);
    else void setSinClases(() => libres, `${libres.length} bloques sin clases en ${curso.nombre}.`);
  };
  const vaciar = async () => {
    if (!curso) return;
    const propias = sessions.filter((x) => !x.fijo && units.find((u) => u.key === x.unidad)?.cursos.includes(curso.id));
    if (!propias.length) window.alert(`${curso.nombre} no tiene bloques que quitar (los fijados no se tocan).`);
    else if (window.confirm(`¿Quitar ${propias.length} bloques de ${curso.nombre}? Los fijados se conservan. Los que comparte con otros cursos (electivos, grupos) también se quitan de ellos.`)) {
      setSel(null);
      await guardar(propias.map(borrarSesionOp), 'Horario vaciado.');
    }
  };
  const excel = (oficial: boolean) => downloadBytes(fileName(`Horarios ${s.anio} ${oficial ? 'oficial' : 'UTP'}.xlsx`), buildXlsx(plan.cursos.map((c) => ({ name: c.nombre, rows: hojaCurso(s, c, oficial) }))), XLSX_MIME);

  const propias = curso ? units.filter((u) => u.cursos.includes(curso.id)) : [];
  const pendientes = propias.filter((u) => u.horas !== (placed.get(u.key) ?? 0));
  const horas = curso ? courseUnitHours(units, curso.id) : 0;
  const ubicadas = propias.reduce((t, u) => t + Math.min(u.horas, placed.get(u.key) ?? 0), 0);
  const jefe = curso ? jefeCurso(curso, s.assignments) : '';
  const sala = curso ? plan.espacios.find((e) => e.id === curso.sala)?.nombre : '';
  const conChoque = curso ? sessions.filter((x) => conflictos.has(x.id) && units.find((u) => u.key === x.unidad)?.cursos.includes(curso.id)).length : 0;

  return (
    <MantPage title="Horarios por curso" lede="Elija una asignación por ubicar y la grilla le muestra dónde cabe. Haga clic en un bloque para moverlo, fijarlo o quitarlo.">
      <div className="m-actions m-actions--left m-hc-top">
        <button className="m-btn" onClick={() => setGenerar(true)} disabled={!units.length}>
          <WandSparkles size={16} aria-hidden="true" /> Generar automáticamente
        </button>
        <FileButton label="Importar horarios (CSV o JSON)" accept=".json,.csv,.txt,.xlsx,.xls" onText={(text, name) => setPlan2(planDeArchivo(text, name, ['staffing_sessions'], 'staffing_sessions'))} />
        <button className="m-btn" onClick={() => excel(false)} disabled={!curso}>
          <FileSpreadsheet size={16} aria-hidden="true" /> Excel UTP
        </button>
        <button className="m-btn m-btn--primary" onClick={() => excel(true)} disabled={!curso}>
          <FileSpreadsheet size={16} aria-hidden="true" /> Excel Oficial
        </button>
        <button className="m-btn" onClick={() => setPublicar(true)} disabled={!curso}>
          <Send size={16} aria-hidden="true" /> Simular y publicar…
        </button>
      </div>
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      {!curso ? (
        <section className="m-panel">
          <p className="m-p">Todavía no hay cursos en {s.anio}. Créelos en «Cursos, sedes y bloques».</p>
        </section>
      ) : (
        <section className="m-panel">
          <div className="m-hc-head">
            <div className="m-picker">
              <button className="m-btn m-btn--square" aria-label="Curso anterior" title="Curso anterior" onClick={() => paso(-1)}>
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <select className="m-input m-picker__sel" aria-label="Curso" value={curso.id} onChange={(e) => elegir(e.target.value)}>
                {plan.cursos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
              <button className="m-btn m-btn--square" aria-label="Curso siguiente" title="Curso siguiente" onClick={() => paso(1)}>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="m-hc-chips">
              <Chip>{jornadaOf(plan, curso.jornada)?.nombre ?? 'Sin jornada'}</Chip>
              <Chip tone={sala ? 'neutral' : 'warn'}>Sala: {sala || 'sin sala'}</Chip>
              <Chip tone={jefe ? 'neutral' : 'warn'}>Jefatura: {jefe ? teacherName(s, jefe) : 'sin jefatura'}</Chip>
              <Chip tone={ubicadas >= horas ? 'ok' : 'warn'}>
                {ubicadas} de {horas} h ubicadas
              </Chip>
              {conChoque ? <Chip tone="proto">{conChoque === 1 ? '1 choque' : `${conChoque} choques`}</Chip> : null}
            </div>
          </div>
          <div className="m-actions m-actions--left m-hc-acts">
            <button
              className={`m-btn m-btn--sm ${editSin ? 'm-btn--primary' : ''}`}
              aria-pressed={editSin}
              onClick={() => {
                setSel(null);
                setEditSin(!editSin);
              }}
            >
              <SquareSlash size={15} aria-hidden="true" /> Bloques sin clases
            </button>
            <button className="m-btn m-btn--sm" onClick={calcular}>
              <Sparkles size={15} aria-hidden="true" /> Calcular sin clases
            </button>
            <button className="m-btn m-btn--sm m-btn--ghost" onClick={() => void vaciar()} disabled={busy}>
              <Eraser size={15} aria-hidden="true" /> Vaciar
            </button>
          </div>
          <div className="m-hc">
            <div className="m-hc__grid m-scroll">
              <table className="m-hc-t" aria-label={`Horario de ${curso.nombre}`}>
                <thead>
                  <tr>
                    <th scope="col">Bloque</th>
                    {DIAS.map((d) => (
                      <th key={d} scope="col">
                        {d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {jornadaRows(periodsOf(plan, curso)).map((r) =>
                    r.kind === 'pausa' ? (
                      <tr key={`pausa-${r.desde}`} className="m-hc-t__pausa">
                        <td colSpan={6}>
                          {r.label.split(' /')[0]} {r.desde}–{r.hasta}
                        </td>
                      </tr>
                    ) : (
                      <tr key={r.idx}>
                        <th scope="row">
                          <strong>{r.idx + 1}</strong>
                          <span>
                            {r.ini}–{r.fin}
                          </span>
                        </th>
                        {DIAS.map((dia, d) => {
                          const key = slotKey(d, r.idx);
                          const slot = slots.get(key);
                          const sin = curso.sin_clases.includes(key);
                          const aqui = cells.get(key) ?? [];
                          const donde = `${dia}, bloque ${r.idx + 1}`;
                          return (
                            <td key={d} className={`${slot ? `is-${slot.nivel}` : ''} ${sin ? 'is-sin' : ''}`} title={slot?.motivo}>
                              {aqui.map((c) => (
                                <BloqueCelda key={c.s.id} c={c} codes={s.codes} motivo={conflictos.get(c.s.id)} disabled={!!sel || editSin} onOpen={() => setBloque(sessions.find((x) => x.id === c.s.id) ?? null)} />
                              ))}
                              {slot ? (
                                <button className="m-hc-t__slot" disabled={slot.nivel === 'no' || busy} aria-label={`${donde}: ${slot.motivo}`} onClick={() => void ubicar(d, slot.p)} />
                              ) : editSin && !aqui.length ? (
                                <button className="m-hc-t__slot" aria-pressed={sin} aria-label={`${donde}: sin clases`} onClick={() => void setSinClases((v) => (v.includes(key) ? v.filter((x) => x !== key) : [...v, key]))} />
                              ) : null}
                              {sin && !aqui.length ? <span className="m-hc-t__sin">Sin clases</span> : null}
                            </td>
                          );
                        })}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
            <aside className="m-hc__side" aria-label="Por ubicar">
              <h3 className="m-h3">Por ubicar</h3>
              {sel?.mover ? (
                <Note>
                  Elija dónde mover {unit?.etiqueta}.{' '}
                  <button className="m-link" onClick={() => setSel(null)}>
                    Cancelar
                  </button>
                </Note>
              ) : null}
              {pendientes.map((u) => {
                const faltan = u.horas - (placed.get(u.key) ?? 0);
                const activa = sel?.unidad === u.key && !sel.mover;
                const per = periodsOf(plan, plan.cursos.find((c) => c.id === u.cursos[0]));
                const largos = [1, 2, 3].filter((n) => n <= faltan && per.some((_, p) => contiguous(per, p, n)));
                const pref = plan.asignaturas.find((a) => a.id === str(u.miembros[0]?.asignatura))?.bloque || 2;
                return (
                  <div key={u.key} className={`m-hc-u ${activa ? 'is-on' : ''}`} style={color(u)}>
                    <button
                      className="m-hc-u__main"
                      aria-pressed={activa}
                      disabled={faltan < 0 || !largos.length}
                      onClick={() => {
                        setEditSin(false);
                        setSel(activa ? null : { unidad: u.key, len: Math.max(...largos.filter((n) => n <= pref)) });
                      }}
                    >
                      <span className="m-hc-u__top">
                        <strong>{u.etiqueta}</strong>
                        <span className="m-hc-u__doc">{u.docentes.map((d) => s.codes.get(d)).join(', ') || 'sin docente'}</span>
                      </span>
                      <Chip tone={faltan < 0 ? 'proto' : 'warn'}>{faltan < 0 ? `sobran ${-faltan} h` : `faltan ${faltan} h`}</Chip>
                    </button>
                    {activa && largos.length > 1 ? (
                      <div className="m-hc-u__len" role="group" aria-label="Tamaño del bloque">
                        {largos.map((n) => (
                          <button key={n} className={`m-btn m-btn--sm ${sel.len === n ? 'm-btn--primary' : ''}`} aria-pressed={sel.len === n} onClick={() => setSel({ ...sel, len: n })}>
                            {n} h
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {propias.length && !pendientes.length ? <p className="m-p">Todas las horas de {curso.nombre} están ubicadas.</p> : null}
              {!propias.length ? <p className="m-p">{curso.nombre} no tiene asignaciones que ubicar.</p> : null}
              <Note>{editSin ? 'Haga clic en un bloque libre para marcarlo o desmarcarlo como sin clases.' : 'Verde: disponible. Amarillo: disponible, pero ya hay un bloque de esa asignatura ese día. Rojo: pase el mouse para ver el motivo.'}</Note>
            </aside>
          </div>
        </section>
      )}
      {bloque ? (
        <BloqueDialog
          s={s}
          x={bloque}
          motivo={conflictos.get(bloque.id)}
          onClose={() => setBloque(null)}
          onMove={() => {
            setSel({ unidad: bloque.unidad, len: bloque.len, mover: bloque });
            setBloque(null);
          }}
        />
      ) : null}
      {generar && curso ? <GenerarDialog s={s} curso={curso} onClose={() => setGenerar(false)} /> : null}
      {publicar ? <PublicarHorario s={s} onClose={() => setPublicar(false)} /> : null}
      {plan2 ? <ImportDialog title="Importar horarios por curso" plan={plan2} onClose={() => setPlan2(null)} /> : null}
    </MantPage>
  );
}

function BloqueCelda({ c, codes, motivo, disabled, onOpen }: { c: CeldaCurso; codes: Map<string, string>; motivo: string | undefined; disabled: boolean; onOpen: () => void }) {
  return (
    <button className={`m-hc-b ${motivo ? 'is-choque' : ''}`} style={color(c.unit)} disabled={disabled} title={motivo} onClick={onOpen}>
      <strong>{c.unit.etiqueta}</strong>
      <span>{c.unit.docentes.map((d) => codes.get(d)).join(', ')}</span>
      {c.s.fijo ? <Lock size={11} aria-label="Fijado" /> : null}
      {motivo ? <span className="m-hc-b__mal">Choque</span> : null}
    </button>
  );
}

function BloqueDialog({ s, x, motivo, onClose, onMove }: { s: Staffing; x: Sesion; motivo: string | undefined; onClose: () => void; onMove: () => void }) {
  const [busy, setBusy] = useState(false);
  const u = s.units.find((y) => y.key === x.unidad);
  const guardar = async (op: Parameters<Staffing['mutate']>[0][number], ok: string) => {
    setBusy(true);
    const r = await s.mutate([op], ok);
    setBusy(false);
    if (r) onClose();
  };
  const salas = u ? unitRooms(u, s.plan).map((r) => s.plan.espacios.find((e) => e.id === r)?.nombre ?? r) : [];
  return (
    <Modal title={u?.etiqueta ?? 'Bloque'} onClose={onClose}>
      <div className="form">
        <p>
          {DIAS[x.dia]}, bloque {x.p + 1}
          {x.len > 1 ? ` al ${x.p + x.len}` : ''} · {u?.cursos.map((c) => s.plan.cursos.find((y) => y.id === c)?.nombre ?? c).join(', ')}
          {u?.docentes.length ? ` · ${u.docentes.map((d) => teacherName(s, d)).join(', ')}` : ''}
          {salas.length ? ` · ${salas.join(', ')}` : ''}
        </p>
        {motivo ? <div className="alert warn">{motivo}</div> : null}
        <div className="row between">
          <button className="ghost danger" disabled={busy} onClick={() => void guardar(borrarSesionOp(x), 'Bloque quitado.')}>
            Quitar
          </button>
          <div className="row">
            <button className="ghost" disabled={busy} onClick={() => void guardar(sesionOp(s.anio, { ...x, fijo: !x.fijo }, x), x.fijo ? 'Bloque liberado.' : 'Bloque fijado.')}>
              {x.fijo ? 'Soltar' : 'Fijar'}
            </button>
            <button disabled={busy} onClick={onMove}>
              Mover
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function GenerarDialog({ s, curso, onClose }: { s: Staffing; curso: Curso; onClose: () => void }) {
  const { cambiar, problem } = useCambiarSesiones(s.anio);
  const [todos, setTodos] = useState(true);
  const [rehacer, setRehacer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Generado | null>(null);
  const go = async () => {
    setBusy(true);
    let out: Generado | null = null;
    const ids = todos ? undefined : [curso.id];
    const enAlcance = new Set(s.units.filter((u) => todos || u.cursos.includes(curso.id)).map((u) => u.key));
    const ok = await cambiar((vigentes) => {
      const actual = rehacer ? vigentes.filter((x) => !x.fijo && enAlcance.has(x.unidad)) : [];
      out = generarHorario({ ...horarioCtx(s), sessions: vigentes.filter((x) => !actual.includes(x)) }, ids);
      return { actual, meta: out.nuevos };
    });
    setBusy(false);
    if (ok) setRes(out);
  };
  return (
    <Modal title="Generar automáticamente" onClose={onClose} wide>
      <div className="form">
        {res ? (
          <>
            <p>
              Se ubicaron <strong>{res.nuevos.length}</strong> bloques ({res.nuevos.reduce((t, b) => t + b.len, 0)} h).
            </p>
            {res.sinUbicar.length ? (
              <div className="alert warn">
                <strong>No cupieron {res.sinUbicar.reduce((t, x) => t + x.horas, 0)} h</strong>
                <ul>
                  {res.sinUbicar.slice(0, 15).map((x) => {
                    const u = s.units.find((y) => y.key === x.unidad)!;
                    return (
                      <li key={x.unidad}>
                        {u.etiqueta} · {u.cursos.map((c) => s.plan.cursos.find((y) => y.id === c)?.nombre ?? c).join(', ')}: {x.horas} h
                      </li>
                    );
                  })}
                </ul>
                {res.sinUbicar.length > 15 ? <p>Y {res.sinUbicar.length - 15} asignaciones más: están en «Por ubicar» de cada curso.</p> : null}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <p>Ubica las horas que faltan sin choques de curso, docente ni sala, y respeta los bloques sin clases, las actividades no lectivas y las condiciones de cada docente. Para reglas más exigentes, use FET.</p>
            <label className="m-field">
              <span className="m-field__label">Cursos</span>
              <select className="m-input" value={todos ? 'todos' : 'curso'} disabled={busy} onChange={(e) => setTodos(e.target.value === 'todos')}>
                <option value="todos">Todos los cursos</option>
                <option value="curso">Solo {curso.nombre}</option>
              </select>
            </label>
            <label className="m-check">
              <input type="checkbox" checked={rehacer} disabled={busy} onChange={(e) => setRehacer(e.target.checked)} /> Rehacer también los bloques ya ubicados que no están fijados
            </label>
          </>
        )}
        {problem ? (
          <div className="alert error" role="alert">
            {problem}
          </div>
        ) : null}
        <div className="row end">
          <button className="ghost" onClick={onClose} disabled={busy}>
            {res ? 'Cerrar' : 'Cancelar'}
          </button>
          {res ? null : (
            <button onClick={() => void go()} disabled={busy}>
              {problem ? 'Reintentar' : 'Generar'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Hoja de un curso: la de UTP lleva docente y sala; la oficial, solo las asignaturas, con jefatura y establecimiento. */
function hojaCurso(s: Staffing, curso: Curso, oficial: boolean): Cell[][] {
  const cells = courseCells(curso, s);
  const jefe = jefeCurso(curso, s.assignments);
  const texto = (c: CeldaCurso) => {
    if (oficial) return c.unit.franja || (s.plan.asignaturas.find((a) => a.id === str(c.unit.miembros[0]?.asignatura))?.nombre ?? c.unit.etiqueta);
    const salas = unitRooms(c.unit, s.plan).map((r) => s.plan.espacios.find((e) => e.id === r)?.nombre ?? r);
    return [c.unit.etiqueta, c.unit.docentes.map((d) => s.codes.get(d)).join(', '), salas.join(', ')].filter(Boolean).join(' · ');
  };
  return [
    [`${curso.nombre} · Horario ${s.anio}`],
    ...(oficial ? [[s.est.nombre, `RBD ${s.est.rbd}`, s.est.comuna]] : []),
    ['Jornada', jornadaOf(s.plan, curso.jornada)?.nombre ?? ''],
    ['Profesor/a jefe', jefe ? teacherName(s, jefe) : ''],
    [],
    ['Bloque', 'Hora', ...DIAS],
    ...jornadaRows(periodsOf(s.plan, curso)).map((r): Cell[] =>
      r.kind === 'pausa'
        ? ['', `${r.desde}–${r.hasta}`, r.label.split(' /')[0]!]
        : [r.idx + 1, `${r.ini}–${r.fin}`, ...DIAS.map((_, d) => (cells.get(slotKey(d, r.idx)) ?? []).map(texto).join(' / ') || (curso.sin_clases.includes(slotKey(d, r.idx)) ? 'Sin clases' : ''))],
    ),
  ];
}
