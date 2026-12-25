/**
 * «Preparar año» (Datos y nóminas): deja listo el libro del año activo después del cierre. Tres partes que se pueden
 * repetir sin duplicar: semanas lectivas desde las fechas del colegio, actividades permanentes del año anterior y
 * tareas PME que ya estaban planificadas para este año. Las reglas están en `lib/prepararAnio.ts`.
 */
import { Check, Plus, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { DIAS, MATRIX_CATS, dayNum } from '../../lib/horarios';
import { aplicarLotes } from '../../lib/lotes';
import { can } from '../../lib/nav';
import { copiarPermanente, erroresFechas, esFinDeSemana, fechasDe, planSemanas, pmePendiente, vigenteAlCierre, type FechasAnio, type Receso } from '../../lib/prepararAnio';
import { dayMonth } from '../../lib/semanas';
import type { MutateOp, Rec } from '../../lib/sync';
import { useBooks, YearNotice, type Books } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { Fld } from './ActForm';
import './preparar.css';

const TABLES = ['school_weeks', 'weekly_matrix', 'pme_projects', 'pme_tasks'];
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function PrepararAnio() {
  const { user, info } = useApp();
  const active = info.activeYear;
  const archived = [...(info.archivedYears ?? [])].sort((a, b) => b - a);
  const [origen, setOrigen] = useState(archived[0] ?? 0);
  const core = useTables(['spaces']);
  const g = useBooks(TABLES, [`${active}-06-15`, ...(origen ? [`${origen}-06-15`] : [])]);
  return (
    <div className="prep">
      <div className="alert info">
        <span>
          Se prepara el año activo, <b>{active}</b>. Para preparar {active + 1}, primero se cierra {active} en Mantenimiento → «Año, respaldo y plataforma». Todo se puede repetir: lo que ya está no se duplica.
        </span>
      </div>
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      {g.status(active) === 'ok' ? <Semanas key={active} g={g} origen={origen} /> : null}
      {origen ? (
        <>
          <section className="card g-card prep-sec">
            <div className="g-ch">
              <h3>2. Copiar del año anterior</h3>
              {archived.length > 1 ? (
                <label className="prep-orig">
                  Desde{' '}
                  <select value={origen} onChange={(e) => setOrigen(Number(e.target.value))}>
                    {archived.map((y) => (
                      <option key={y}>{y}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="tag gray">Desde {origen}</span>
              )}
            </div>
            {g.status(origen) === 'ok' && g.status(active) === 'ok' ? (
              <>
                <Permanentes key={origen} g={g} origen={origen} spaces={core.data.spaces ?? []} />
                {can(user, 'core.pme_edit') ? <Pme g={g} origen={origen} /> : null}
              </>
            ) : (
              <YearNotice g={g} />
            )}
          </section>
          <section className="card g-card prep-sec">
            <h3>3. Lo que sigue</h3>
            <ul className="prep-next">
              <li>El horario de cursos y docentes se trae desde Mantenimiento → «Horarios por curso», botón «Simular y publicar…».</li>
              <li>Ausencias, reservas y actividades del calendario que se registraron en {origen} con fecha de {active} ya se ven: no hay que copiarlas.</li>
            </ul>
          </section>
        </>
      ) : (
        <section className="card g-card prep-sec">
          <h3>2. Copiar del año anterior</h3>
          <p className="muted sm">Todavía no hay un año cerrado desde el cual copiar. Aparece aquí después del cierre de {active}.</p>
        </section>
      )}
    </div>
  );
}

/** Envía por lotes con el avance y deja el resultado a la vista. */
function useEnvio(g: Books) {
  const { sync, run } = useApp();
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<ReactNode>('');
  const enviar = async (ops: MutateOp[], eliminados: 'restaurar' | 'omitir', done: (omitidos: number) => ReactNode) => {
    setMsg('');
    setBusy(`Guardando 0 de ${ops.length}…`);
    let sent = 0;
    const res = await run(() =>
      aplicarLotes(sync, ops, {
        eliminados,
        onSent: (n) => {
          sent = n;
          setBusy(`Guardando ${n} de ${ops.length}…`);
        },
      }),
    );
    setBusy('');
    if (res) setMsg(done(res.length));
    else {
      setMsg(`Quedó a medias: se guardaron ${sent} de ${ops.length}. Pulsa el botón otra vez para completar lo que falta.`);
      void g.refresh();
    }
  };
  return { busy, msg, enviar };
}

function Semanas({ g, origen }: { g: Books; origen: number }) {
  const year = g.active;
  const actuales = g.book('school_weeks', year);
  const [f, setF] = useState<FechasAnio>(() => fechasDe(actuales));
  const [quitar, setQuitar] = useState(false);
  const { busy, msg, enviar } = useEnvio(g);
  const set = (k: 'inicio' | 'termino' | 'semestre2') => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const receso = (i: number, patch: Partial<Receso>) => setF((x) => ({ ...x, recesos: x.recesos.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const vacio = !f.inicio && !f.termino && !f.semestre2 && !f.recesos.length;
  const errores = erroresFechas(f, year);
  const plan = errores.length ? null : planSemanas(f, actuales);
  const ops = plan ? [...plan.crear, ...plan.cambiar, ...(quitar ? plan.quitar : [])] : [];
  const lectivas = plan?.semanas.filter((w) => w.tipo === 'lectiva').length ?? 0;
  const before = origen && g.status(origen) === 'ok' ? fechasDe(g.book('school_weeks', origen)) : null;
  let n = 0;
  return (
    <section className="card g-card prep-sec" aria-label="Semanas lectivas">
      <div className="g-ch">
        <h3>1. Semanas lectivas de {year}</h3>
        <span className={actuales.length ? 'tag green' : 'tag amber'}>{actuales.length ? plural(actuales.length, 'semana guardada', 'semanas guardadas') : 'Sin semanas'}</span>
      </div>
      <p className="muted sm">
        Escribe las fechas del calendario escolar oficial de {year}. Después cada semana se puede corregir en la pestaña «Semanas lectivas».
        {before?.inicio ? ` Como referencia, ${origen} fue del ${dayMonth(before.inicio)} al ${dayMonth(before.termino)}.` : ''}
      </p>
      <div className="prep-row">
        <Fld label="Primer día de clases">{(id) => <input id={id} type="date" value={f.inicio} onChange={(e) => set('inicio')(e.target.value)} />}</Fld>
        <Fld label="Inicio del segundo semestre">{(id) => <input id={id} type="date" value={f.semestre2} onChange={(e) => set('semestre2')(e.target.value)} />}</Fld>
        <Fld label="Último día de clases">{(id) => <input id={id} type="date" value={f.termino} onChange={(e) => set('termino')(e.target.value)} />}</Fld>
      </div>
      {f.recesos.map((r, i) => (
        <div key={i} className="prep-row prep-rec" role="group" aria-label={`Receso ${i + 1}`}>
          <Fld label="Receso">{(id) => <input id={id} value={r.nombre} placeholder="Ej.: Receso de invierno" onChange={(e) => receso(i, { nombre: e.target.value })} />}</Fld>
          <Fld label="Desde">{(id) => <input id={id} type="date" value={r.desde} onChange={(e) => receso(i, { desde: e.target.value })} />}</Fld>
          <Fld label="Hasta">{(id) => <input id={id} type="date" value={r.hasta} onChange={(e) => receso(i, { hasta: e.target.value })} />}</Fld>
          <button type="button" className="ibtn sm" aria-label={`Quitar receso ${i + 1}`} onClick={() => setF((x) => ({ ...x, recesos: x.recesos.filter((_, j) => j !== i) }))}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ))}
      <button type="button" className="btn sm" onClick={() => setF((x) => ({ ...x, recesos: [...x.recesos, { nombre: '', desde: '', hasta: '' }] }))}>
        <Plus size={14} aria-hidden="true" /> Receso
      </button>
      {errores.length && !vacio ? (
        <ul className="prep-err">
          {errores.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}
      {plan ? (
        <>
          {[f.inicio, f.termino].some(esFinDeSemana) ? <p className="prep-err">El primer o el último día de clases cae en fin de semana. Revisa la fecha.</p> : null}
          <p>
            <b>{plural(lectivas, 'semana de clases', 'semanas de clases')}</b> y {plural(plan.semanas.length - lectivas, 'de receso', 'de receso')}: {plural(plan.crear.length, 'nueva', 'nuevas')}, {plural(plan.cambiar.length, 'cambia', 'cambian')}, {plan.iguales} sin cambios
            {plan.quitar.length ? `, ${plural(plan.quitar.length, 'queda', 'quedan')} fuera de las fechas` : ''}.
          </p>
          <details className="prep-det">
            <summary>Ver las semanas</summary>
            <table className="adm-tbl">
              <thead>
                <tr>
                  <th>N°</th>
                  <th>Lunes</th>
                  <th>Viernes</th>
                  <th>Tipo</th>
                  <th>Sem.</th>
                </tr>
              </thead>
              <tbody>
                {plan.semanas.map((w) => (
                  <tr key={w.inicio}>
                    <td>{w.tipo === 'lectiva' ? ++n : '—'}</td>
                    <td>{dayMonth(w.inicio)}</td>
                    <td>{dayMonth(w.fin)}</td>
                    <td>{w.tipo === 'lectiva' ? 'Clases' : w.etiqueta}</td>
                    <td>{w.semestre}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          {plan.quitar.length ? (
            <label className="pchk">
              <input type="checkbox" checked={quitar} onChange={(e) => setQuitar(e.target.checked)} />
              <span>Quitar {plural(plan.quitar.length, 'semana guardada que queda', 'semanas guardadas que quedan')} fuera de estas fechas</span>
            </label>
          ) : null}
        </>
      ) : null}
      <div className="prep-foot">
        <span className="muted sm" role="status">
          {busy || msg}
        </span>
        <button type="button" className="btn dark" disabled={!ops.length || !!busy} onClick={() => void enviar(ops, 'restaurar', () => 'Semanas guardadas.')}>
          <Check size={15} aria-hidden="true" /> {plan && !ops.length ? 'Semanas al día' : `Guardar ${ops.length ? plural(ops.length, 'semana', 'semanas') : 'semanas'}`}
        </button>
      </div>
    </section>
  );
}

function Permanentes({ g, origen, spaces }: { g: Books; origen: number; spaces: Rec[] }) {
  const year = g.active;
  const all = g.book('weekly_matrix', origen);
  const ya = useMemo(() => new Set(g.book('weekly_matrix', year).map((m) => m.id)), [g, year]);
  const pend = all.filter((m) => !ya.has(m.id));
  const [sel, setSel] = useState<Set<string>>(() => new Set(all.filter((m) => vigenteAlCierre(m, origen)).map((m) => m.id)));
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const { busy, msg, enviar } = useEnvio(g);
  const lugar = byId(spaces);
  const elegidas = pend.filter((m) => sel.has(m.id));
  const mark = (ids: string[], on: boolean) => setSel((s) => new Set(on ? [...s, ...ids] : [...s].filter((x) => !ids.includes(x))));
  const mal = !!desde && !!hasta && hasta < desde;
  const cats = [...MATRIX_CATS, ...[...new Set(pend.map((m) => str(m.category)))].filter((c) => !MATRIX_CATS.some(([k]) => k === c)).map((c) => [c, c || 'Otras'] as const)];
  return (
    <div className="prep-sub" role="group" aria-label="Actividades permanentes">
      <h4>Actividades permanentes (matriz fija)</h4>
      <p className="muted sm">
        {plural(all.length, 'actividad', 'actividades')} en {origen}; {all.length - pend.length} ya {all.length - pend.length === 1 ? 'está' : 'están'} en {year}.{pend.length ? ' Marca las que siguen; las que habían terminado antes de diciembre vienen sin marcar.' : ''}
      </p>
      {cats.map(([k, name]) => {
        const list = pend.filter((m) => str(m.category) === k).sort((a, b) => dayNum(a.day) - dayNum(b.day) || str(a.start).localeCompare(str(b.start)));
        if (!list.length) return null;
        const on = list.filter((m) => sel.has(m.id)).length;
        return (
          <details key={k} className="prep-det">
            <summary>
              <label className="pchk" onClick={(e) => e.stopPropagation()}>
                <input type="checkbox" aria-label={`Copiar ${name}`} checked={on === list.length} ref={(el) => void (el && (el.indeterminate = on > 0 && on < list.length))} onChange={(e) => mark(list.map((m) => m.id), e.target.checked)} />
              </label>
              {name} · {on} de {list.length}
            </summary>
            <ul className="prep-list">
              {list.map((m) => (
                <li key={m.id}>
                  <label className="pchk">
                    <input type="checkbox" checked={sel.has(m.id)} onChange={(e) => mark([m.id], e.target.checked)} />
                    <span>
                      <b>{str(m.title)}</b> {DIAS[dayNum(m.day)]} {str(m.start)}–{str(m.end)}
                      <small className="muted">
                        {[str(m.group), str(lugar.get(str(m.space_id))?.name) || (m.space_id ? 'su espacio ya no existe: se copia sin lugar' : ''), vigenteAlCierre(m, origen) ? '' : `terminó el ${dayMonth(str(m.valid_to))}`].filter(Boolean).join(' · ')}
                      </small>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
      {pend.length ? (
        <div className="prep-row">
          <Fld label={`Se hacen desde (opcional)`} hint={`Vacío: todas las semanas de clases de ${year}.`}>
            {(id) => <input id={id} type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />}
          </Fld>
          <Fld label="Hasta (opcional)" hint={mal ? 'Debe ser posterior a «desde».' : ''}>
            {(id) => <input id={id} type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />}
          </Fld>
        </div>
      ) : null}
      <div className="prep-foot">
        <span className="muted sm" role="status">
          {busy || msg}
        </span>
        {pend.length ? (
          <button
            type="button"
            className="btn dark"
            disabled={!elegidas.length || mal || !!busy}
            onClick={() =>
              void enviar(
                elegidas.map((m) => copiarPermanente(m, { origen, desde, hasta, espacios: new Set(spaces.filter((x) => !x.deleted_at).map((x) => x.id)) })),
                'omitir',
                (o) => `Actividades copiadas a ${year}.${o ? ` ${plural(o, 'no se copió porque ya se había eliminado', 'no se copiaron porque ya se habían eliminado')} en ${year}.` : ''}`,
              )
            }
          >
            <Check size={15} aria-hidden="true" /> Copiar {plural(elegidas.length, 'actividad', 'actividades')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Pme({ g, origen }: { g: Books; origen: number }) {
  const year = g.active;
  const { busy, msg, enviar } = useEnvio(g);
  const de = (y: number) => ({ projects: g.book('pme_projects', y), tasks: g.book('pme_tasks', y) });
  const p = pmePendiente(de(origen), de(year), year, origen);
  if (!p.tareas && !msg && !busy) return null;
  return (
    <div className="prep-sub" role="group" aria-label="Tareas PME">
      <h4>Tareas PME de {year}</h4>
      <p className="muted sm">{p.tareas ? `${plural(p.tareas, 'tarea', 'tareas')} de ${year} se planificaron en el libro ${origen}. Se copian con sus proyectos.` : 'Todas las tareas están en el año activo.'}</p>
      <div className="prep-foot">
        <span className="muted sm" role="status">
          {busy || msg}
        </span>
        {p.tareas ? (
          <button type="button" className="btn dark" disabled={!!busy} onClick={() => void enviar(p.ops, 'omitir', () => 'Tareas PME copiadas.')}>
            <Check size={15} aria-hidden="true" /> Copiar {plural(p.tareas, 'tarea', 'tareas')}
          </button>
        ) : null}
      </div>
    </div>
  );
}
