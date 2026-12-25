/** Horario del docente con el formato «Horarios de docentes»: contrato, 65/35, clases, no lectivas y jornada. */
import { CalendarX, FilePenLine, FileSpreadsheet, Pencil, Plus, Printer, Sparkles, Trash2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { contractByType, fmtN, hoursOf, teacherLoad, type HourType } from '../../lib/dotacion';
import {
  autocompletarNoLectivas,
  BLOQUE_TIPOS,
  DIAS,
  fmtHM,
  horarioDocente,
  jefaturasDe,
  noLectivas,
  placedClassHours,
  resumenJornada,
  teacherBlocks,
  weekRows,
  type BloqueTipo,
  type DocItem,
  type TeacherBlock,
} from '../../lib/horarioDocente';
import { fmtMin, shortId } from '../../lib/mantenimiento';
import type { Rec } from '../../lib/sync';
import { downloadBytes, XLSX_MIME } from '../../lib/descarga';
import { buildXlsx, type Cell } from '../../lib/xlsx';
import { str } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { DocHeader, fileName, sortedTeachers, teacherOp, TeacherPicker, usePrintSheets, useSelectedTeacher } from './cargaParts';
import { TeacherEditor } from './editors';
import { MantPage } from './parts';
import { useStaffing, type Staffing } from './useStaffing';

const TYPES: HourType[] = ['SR', 'SEP', 'PIE'];
const TYPE_LABEL: Record<HourType, string> = {
  SR: 'S.R. (subvención regular)',
  SEP: 'SEP',
  PIE: 'PIE',
};

/** Todo lo que muestra la hoja de un docente. */
function docData(s: Staffing, t: Rec) {
  const items = horarioDocente(t, {
    plan: s.plan,
    units: s.units,
    sessions: s.sessions,
    actividades: s.actividades,
  });
  const load = teacherLoad(t, s.assignments, s.tbl);
  const nl = noLectivas(t, s.assignments, s.est, s.tbl);
  const jor = resumenJornada(items);
  const h = hoursOf(t);
  const horas = TYPES.map((ty) => {
    const k = ty.toLowerCase() as 'sr' | 'sep' | 'pie';
    return {
      ty,
      tit: h[`${k}_tit`],
      cta: h[`${k}_cta`],
      total: contractByType(t, ty),
    };
  });
  return {
    items,
    load,
    nl,
    jor,
    horas,
    jef: jefaturasDe(t.id, s.plan.cursos, s.assignments),
    ubicadas: placedClassHours(items, s.plan),
  };
}

export function HorarioDocente() {
  const s = useStaffing();
  const list = useMemo(() => sortedTeachers(s), [s.teachers]); // eslint-disable-line react-hooks/exhaustive-deps
  const [t, choose, move] = useSelectedTeacher(list);
  const [blockEdit, setBlockEdit] = useState<TeacherBlock | 'new' | null>(null);
  const [editTeacher, setEditTeacher] = useState(false);
  const render = useCallback((x: Rec) => <HorarioSheet s={s} t={x} />, [s]);
  const [printNode, print] = usePrintSheets(render);

  const autocompletar = async () => {
    if (!t) return;
    const d = docData(s, t);
    const existing = teacherBlocks(t);
    const nuevos = autocompletarNoLectivas(d.items, d.nl, existing, s.plan, () => shortId('b', [...existing.map((b) => b.id)]));
    // Ids distintos entre sí (el generador no conoce los recién creados).
    const ids = new Set(existing.map((b) => b.id));
    for (const b of nuevos) {
      while (ids.has(b.id)) b.id = shortId('b', [...ids]);
      ids.add(b.id);
    }
    if (!nuevos.length) {
      window.alert('No hay bloques libres que agregar: el horario ya cubre las no lectivas o el docente no tiene días con clases.');
      return;
    }
    await s.mutate([teacherOp(t, { bloques: [...existing, ...nuevos] })], `${nuevos.length} bloques no lectivos agregados.`);
  };

  const excel = () => {
    const sheets = list.map((x) => ({
      name: str(x.nombre) || x.id,
      rows: sheetRows(s, x),
    }));
    downloadBytes(fileName(`Horarios docentes ${s.anio}.xlsx`), buildXlsx(sheets), XLSX_MIME);
  };

  return (
    <MantPage
      title="Horario del docente"
      lede='Formato "Horarios de docentes": horas de contrato, distribución 65/35, clases, bloques no lectivos (preparación, colaboración, colación) y cálculo de entrada, salida y horas trabajadas.'
      actions={
        <>
          <button className="m-btn" onClick={() => t && print([t])} disabled={!t}>
            <Printer size={16} aria-hidden="true" /> Imprimir
          </button>
          <button className="m-btn" onClick={() => print(list)} disabled={!list.length}>
            <Printer size={16} aria-hidden="true" /> Imprimir todos
          </button>
          <button className="m-btn m-btn--primary" onClick={excel} disabled={!list.length}>
            <FileSpreadsheet size={16} aria-hidden="true" /> Exportar Excel (1 hoja/docente)
          </button>
        </>
      }
    >
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      <section className="m-panel">
        {t ? (
          <>
            <TeacherPicker list={list} current={t} onChoose={choose} onMove={move} />
            <div className="m-actions m-actions--left m-doc-acts">
              <button className="m-btn m-btn--primary" onClick={() => setBlockEdit('new')}>
                <Plus size={16} aria-hidden="true" /> Bloque no lectivo / colación
              </button>
              <button className="m-btn" onClick={() => void autocompletar()}>
                <Sparkles size={16} aria-hidden="true" /> Autocompletar no lectivas
              </button>
              <button className="m-btn" onClick={() => setEditTeacher(true)}>
                <Pencil size={16} aria-hidden="true" /> Editar docente
              </button>
              <button className="m-btn" onClick={() => navigate('/mantenimiento/entrega')}>
                <FilePenLine size={16} aria-hidden="true" /> Entrega de carga
              </button>
            </div>
            <div className="m-doc-bg">
              <HorarioSheet s={s} t={t} onBlock={(id) => setBlockEdit(teacherBlocks(t).find((b) => b.id === id) ?? null)} />
            </div>
          </>
        ) : (
          <div className="m-blank">
            <CalendarX size={28} aria-hidden="true" />
            <p>No hay docentes en la dotación {s.anio}. Agréguelos en Docentes y carga o impórtelos.</p>
          </div>
        )}
      </section>
      {printNode}
      {blockEdit && t ? <BlockEditor s={s} t={t} record={blockEdit === 'new' ? null : blockEdit} onClose={() => setBlockEdit(null)} /> : null}
      {editTeacher && t ? <TeacherEditor anio={s.anio} record={t} users={s.users} onClose={() => setEditTeacher(false)} /> : null}
    </MantPage>
  );
}

function cellClass(i: DocItem) {
  if (i.tipo === 'clase') return 'is-clase';
  if (i.tipo === 'actividad') return 'is-act';
  if (i.tipo === 'COLACION') return 'is-col';
  if (i.tipo === 'bloqueo') return 'is-bloq';
  return 'is-nl';
}

export function HorarioSheet({ s, t, onBlock }: { s: Staffing; t: Rec; onBlock?: (id: string) => void }) {
  const d = docData(s, t);
  const rows = weekRows(d.items);
  const nlBase = s.est.base_no_lectivas === 'total' ? 'total' : 'S.R.';
  return (
    <article className="m-doc" aria-label={`Horario de ${str(t.nombre)}`}>
      <DocHeader nombre={s.est.nombre} rbd={s.est.rbd} comuna={s.est.comuna} />
      <h1 className="m-doc__title m-doc__title--center">HORARIO DOCENTE {s.anio}</h1>
      <table className="m-doc-t m-doc-t--info">
        <tbody>
          <tr>
            <th>Nombre</th>
            <td colSpan={3}>
              <strong>{str(t.nombre)}</strong>
            </td>
          </tr>
          <tr>
            <th>RUT</th>
            <td />
            <th>Departamento</th>
            <td>{str(t.depto)}</td>
          </tr>
          <tr>
            <th>Jefatura</th>
            <td>{d.jef.join(', ') || '—'}</td>
            <th>Ciclo</th>
            <td>{str(t.ciclo)}</td>
          </tr>
        </tbody>
      </table>
      <div className="m-doc-2">
        <table className="m-doc-t m-doc-t--hours">
          <thead>
            <tr>
              <th>Horas de contrato</th>
              <th>Titular</th>
              <th>Contrata</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {d.horas.map((r) => (
              <tr key={r.ty}>
                <th>{TYPE_LABEL[r.ty]}</th>
                <td>{fmtN(r.tit)}</td>
                <td>{fmtN(r.cta)}</td>
                <td>
                  <strong>{fmtN(r.total)}</strong>
                </td>
              </tr>
            ))}
            <tr>
              <th>Total</th>
              <td>{fmtN(d.horas.reduce((x, r) => x + r.tit, 0))}</td>
              <td>{fmtN(d.horas.reduce((x, r) => x + r.cta, 0))}</td>
              <td>
                <strong>{fmtN(d.load.contrato)}</strong>
              </td>
            </tr>
            {Number(t.sep_funciones) > 0 ? (
              <tr>
                <th>Horas SEP (dotación)</th>
                <td colSpan={2} />
                <td>{fmtN(Number(t.sep_funciones))}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
        <table className="m-doc-t m-doc-t--dist">
          <thead>
            <tr>
              <th colSpan={2}>
                Distribución de la base {nlBase} ({fmtN(d.nl.base)} h)
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Horas de clase (pedagógicas)</td>
              <td>{fmtN(d.nl.aulaPed)}</td>
            </tr>
            <tr>
              <td>Horas de clase (cronológicas)</td>
              <td>{fmtHM(d.nl.clasesMin)}</td>
            </tr>
            <tr>
              <td>Recreos</td>
              <td>{fmtHM(d.nl.recreoMin)}</td>
            </tr>
            <tr>
              <td>Preparación de la enseñanza ({fmtN(s.est.prep_pct)} %)</td>
              <td>{fmtHM(d.nl.prepMin)}</td>
            </tr>
            <tr>
              <td>Trabajo colaborativo y otras ({fmtN(100 - s.est.prep_pct)} %)</td>
              <td>{fmtHM(d.nl.colabMin)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <h4 className="m-doc__h4">Horario semanal</h4>
      {rows.length ? (
        <table className="m-doc-t m-doc-t--week">
          <thead>
            <tr>
              <th>Hora</th>
              {DIAS.map((dia) => (
                <th key={dia}>{dia}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.ini}-${r.fin}`}>
                <th>
                  {fmtMin(r.ini)}–{fmtMin(r.fin)}
                </th>
                {r.cells.map((cell, di) =>
                  cell ? (
                    <td key={di} rowSpan={cell.span > 1 ? cell.span : undefined}>
                      {cell.items.map((i, k) => {
                        const body = (
                          <>
                            <span className="m-cell__t">{i.titulo}</span>
                            {i.tipo === 'clase' || i.tipo === 'actividad' ? <span className="m-cell__d">{i.detalle}</span> : null}
                            {i.sala ? <span className="m-cell__d">{i.sala}</span> : null}
                          </>
                        );
                        return i.bloqueId && onBlock ? (
                          <button key={k} className={`m-cell ${cellClass(i)}`} onClick={() => onBlock(i.bloqueId!)} title="Editar bloque">
                            {body}
                          </button>
                        ) : (
                          <div key={k} className={`m-cell ${cellClass(i)}`}>
                            {body}
                          </div>
                        );
                      })}
                    </td>
                  ) : null,
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="m-blank m-blank--doc">
          <CalendarX size={26} aria-hidden="true" />
          <p>No hay bloques en este horario todavía.</p>
        </div>
      )}
      <table className="m-doc-t m-doc-t--jornada">
        <thead>
          <tr>
            <th />
            {DIAS.map((dia) => (
              <th key={dia}>{dia}</th>
            ))}
            <th>Semana</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>Entrada</th>
            {d.jor.dias.map((x, i) => (
              <td key={i}>{x ? fmtMin(x.entrada) : ''}</td>
            ))}
            <td />
          </tr>
          <tr>
            <th>Salida</th>
            {d.jor.dias.map((x, i) => (
              <td key={i}>{x ? fmtMin(x.salida) : ''}</td>
            ))}
            <td />
          </tr>
          <tr>
            <th>Colación</th>
            {d.jor.dias.map((x, i) => (
              <td key={i}>{x && x.colacion ? fmtHM(x.colacion) : ''}</td>
            ))}
            <td>{fmtHM(d.jor.colacion)}</td>
          </tr>
          <tr>
            <th>Horas trabajadas</th>
            {d.jor.dias.map((x, i) => (
              <td key={i}>{x ? fmtHM(x.trabajadas) : ''}</td>
            ))}
            <td>
              <strong>{fmtHM(d.jor.trabajadas)}</strong>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="m-doc__nota">
        Horas de clase en el horario: {fmtN(d.ubicadas)} de {fmtN(d.load.aula)} pedagógicas asignadas. Contrato: {fmtN(d.load.contrato)} h cronológicas ({fmtHM(d.load.contrato * 60)} semanales).
        {d.ubicadas < d.load.aula && d.ubicadas > 0 ? ' Hay horas asignadas que todavía no están en el horario.' : ''}
        {d.ubicadas > d.load.aula ? ' El horario incluye franjas compartidas (por ejemplo, electivos), por eso supera las horas asignadas.' : ''}
      </p>
      <div className="m-doc__firmas">
        <div>
          <span />
          Docente
        </div>
        <div>
          <span />
          {s.est.firma1}
        </div>
      </div>
    </article>
  );
}

/** Filas de la hoja Excel de un docente (mismo contenido que la hoja impresa). */
function sheetRows(s: Staffing, t: Rec): Cell[][] {
  const d = docData(s, t);
  const rows: Cell[][] = [
    [s.est.nombre],
    [`RBD ${s.est.rbd} · ${s.est.comuna} · Unidad Técnico Pedagógica`],
    [`HORARIO DOCENTE ${s.anio}`],
    [],
    ['Nombre', str(t.nombre)],
    ['Departamento', str(t.depto), 'Ciclo', str(t.ciclo)],
    ['Jefatura', d.jef.join(', ') || '—'],
    [],
    ['Horas de contrato', 'Titular', 'Contrata', 'Total'],
    ...d.horas.map((r) => [TYPE_LABEL[r.ty], r.tit, r.cta, r.total]),
    ['Total', d.horas.reduce((x, r) => x + r.tit, 0), d.horas.reduce((x, r) => x + r.cta, 0), d.load.contrato],
    [],
    [`Distribución de la base (${fmtN(d.nl.base)} h)`],
    ['Horas de clase (pedagógicas)', d.nl.aulaPed],
    ['Horas de clase (cronológicas)', fmtHM(d.nl.clasesMin)],
    ['Recreos', fmtHM(d.nl.recreoMin)],
    [`Preparación de la enseñanza (${fmtN(s.est.prep_pct)} %)`, fmtHM(d.nl.prepMin)],
    [`Trabajo colaborativo y otras (${fmtN(100 - s.est.prep_pct)} %)`, fmtHM(d.nl.colabMin)],
    [],
    ['Hora', ...DIAS],
    ...weekRows(d.items).map((r) => [
      `${fmtMin(r.ini)}–${fmtMin(r.fin)}`,
      ...r.cells.map((c) => (c?.items ?? []).map((i) => [i.titulo, i.tipo === 'clase' ? i.detalle : '', i.sala].filter(Boolean).join(' · ')).join(' / ')),
    ]),
    [],
    ['', ...DIAS, 'Semana'],
    ['Entrada', ...d.jor.dias.map((x) => (x ? fmtMin(x.entrada) : ''))],
    ['Salida', ...d.jor.dias.map((x) => (x ? fmtMin(x.salida) : ''))],
    ['Colación', ...d.jor.dias.map((x) => (x && x.colacion ? fmtHM(x.colacion) : '')), fmtHM(d.jor.colacion)],
    ['Horas trabajadas', ...d.jor.dias.map((x) => (x ? fmtHM(x.trabajadas) : '')), fmtHM(d.jor.trabajadas)],
  ];
  return rows;
}

function BlockEditor({ s, t, record, onClose }: { s: Staffing; t: Rec; record: TeacherBlock | null; onClose: () => void }) {
  const [f, setF] = useState({
    dia: String(record?.dia ?? 0),
    ini: record?.ini ?? '',
    fin: record?.fin ?? '',
    tipo: (record?.tipo ?? 'NOLECT') as BloqueTipo,
    titulo: record?.titulo ?? '',
    sala: record?.sala ?? '',
  });
  const ok = /^\d{2}:\d{2}$/.test(f.ini) && /^\d{2}:\d{2}$/.test(f.fin) && f.fin > f.ini;
  const blocks = teacherBlocks(t);
  const save = async () => {
    const b: TeacherBlock = {
      id:
        record?.id ??
        shortId(
          'b',
          blocks.map((x) => x.id),
        ),
      dia: Number(f.dia),
      ini: f.ini,
      fin: f.fin,
      tipo: f.tipo,
      titulo: f.titulo.trim(),
      sala: f.sala,
    };
    const next = record ? blocks.map((x) => (x.id === record.id ? b : x)) : [...blocks, b];
    if (await s.mutate([teacherOp(t, { bloques: next })], record ? 'Bloque guardado.' : 'Bloque agregado.')) onClose();
  };
  const remove = async () => {
    if (record && (await s.mutate([teacherOp(t, { bloques: blocks.filter((x) => x.id !== record.id) })], 'Bloque quitado.'))) onClose();
  };
  const pick = (tipo: BloqueTipo) =>
    setF((x) => ({
      ...x,
      tipo,
      ...(tipo === 'COLACION' && !x.ini ? { ini: '13:30', fin: '14:00' } : {}),
    }));
  return (
    <Modal title={record ? 'Bloque no lectivo' : 'Bloque no lectivo / colación'} onClose={onClose}>
      <div className="form">
        <p className="muted small">{str(t.nombre)}</p>
        <div className="row wrap">
          <div className="field">
            <label htmlFor="bl-tipo">Tipo</label>
            <select id="bl-tipo" value={f.tipo} onChange={(e) => pick(e.target.value as BloqueTipo)}>
              {BLOQUE_TIPOS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bl-dia">Día</label>
            <select id="bl-dia" value={f.dia} onChange={(e) => setF((x) => ({ ...x, dia: e.target.value }))}>
              {DIAS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="row wrap">
          <div className="field">
            <label htmlFor="bl-ini">Desde</label>
            <input id="bl-ini" type="time" value={f.ini} onChange={(e) => setF((x) => ({ ...x, ini: e.target.value }))} />
          </div>
          <div className="field">
            <label htmlFor="bl-fin">Hasta</label>
            <input id="bl-fin" type="time" value={f.fin} onChange={(e) => setF((x) => ({ ...x, fin: e.target.value }))} />
          </div>
        </div>
        <div className="row wrap">
          <div className="field">
            <label htmlFor="bl-titulo">Texto en el horario (opcional)</label>
            <input id="bl-titulo" value={f.titulo} placeholder={BLOQUE_TIPOS.find((o) => o.value === f.tipo)?.label} onChange={(e) => setF((x) => ({ ...x, titulo: e.target.value }))} />
          </div>
          <div className="field">
            <label htmlFor="bl-sala">Sala (opcional)</label>
            <select id="bl-sala" value={f.sala} onChange={(e) => setF((x) => ({ ...x, sala: e.target.value }))}>
              <option value="">Sin sala</option>
              {s.plan.espacios.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>
        {f.ini && f.fin && !ok ? <div className="alert error">La hora de término debe ser posterior a la de inicio.</div> : null}
        <div className="row end">
          {record ? (
            <button className="ghost danger" onClick={() => void remove()}>
              <Trash2 size={15} aria-hidden="true" /> Quitar
            </button>
          ) : null}
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={() => void save()} disabled={!ok}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}
