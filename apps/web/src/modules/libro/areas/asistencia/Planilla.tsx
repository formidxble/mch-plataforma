/** Planilla mensual del curso: una fila por estudiante y una columna por día; se marca con un clic o con el teclado. */
import { Download, Printer } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { formatDate, isoWeekday } from '../../../../lib/dates';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { ApiError } from '../../../../lib/api';
import {
  cambiosDe,
  celda,
  choquesDe,
  diasPlanilla,
  excedente,
  filasPlanilla,
  letraCelda,
  marcar,
  nombreMes,
  opsPlanilla,
  porEstudiante,
  resolverChoques,
  resumen,
  resumenMes,
  sinFecha,
  type Borrador,
} from '../../../../lib/libroAsistencia';
import { normMonth } from '../../../../../../../backends/shared/attendance';
import { findAttendance, monthAbsences, type AttStatus } from '../../../../lib/libroDiario';
import { nombreLista } from '../../../../lib/libroRegistro';
import { chunks } from '../../../../lib/csv';
import { buildXlsx } from '../../../../lib/xlsx';
import { str, useApp } from '../../../../ui/context';
import { Card, Check, Empty, Select } from '../../ui';
import { CursoSelect, pctTexto, useCurso, type Datos } from './comun';

const PINCEL: { v: AttStatus | ''; tecla: string; label: string }[] = [
  { v: 'A', tecla: 'A', label: 'Inasistencia' },
  { v: 'T', tecla: 'T', label: 'Atraso' },
  { v: 'J', tecla: 'J', label: 'Justificada' },
  { v: 'P', tecla: 'P', label: 'Presente' },
  { v: '', tecla: '⌫', label: 'Borrar marca' },
];
const NOMBRE: Record<string, string> = { A: 'inasistencia', T: 'atraso', J: 'inasistencia justificada', P: 'presente', S: 'suspensión', '': 'sin marca' };

/** Borradores sin guardar por usuario, curso y mes: cambiar de curso no los pierde (solo en memoria). */
const borradores = new Map<string, Borrador>();

export function Planilla({ d }: { d: Datos }) {
  const { user, sync, run, toast } = useApp();
  const [curso, setCurso] = useCurso(d.cursos);
  const [mesElegido, setMes] = useState('');
  // Por defecto, el mes en curso si ya tiene asistencia; si no (año terminado), el último con datos.
  const mesInicial = useMemo(() => {
    const hoy = d.today.slice(0, 7);
    const con = new Set(d.asistencia.map((r) => normMonth(r.month)));
    return con.has(hoy) ? hoy : (d.meses.filter((m) => m <= hoy && con.has(m)).at(-1) ?? (d.meses.includes(hoy) ? hoy : d.meses.at(-1)!));
  }, [d.asistencia, d.meses, d.today]);
  const mes = mesElegido || mesInicial;
  const [pincel, setPincel] = useState<AttStatus | ''>('A');
  const [descontar, setDescontar] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [, pintar] = useState(0);
  const tabla = useRef<HTMLTableElement>(null);
  const clave = `${user.id}|${curso}|${mes}`;
  const b = borradores.get(clave) ?? {};
  const setB = (x: Borrador) => {
    if (cambiosDe(x)) borradores.set(clave, x);
    else borradores.delete(clave);
    pintar((n) => n + 1);
  };

  const students = d.porCurso(curso);
  const regs = useMemo(() => d.asistencia.filter((r) => r.course_id === curso || students.some((x) => x.id === r.student_id)), [d.asistencia, curso, students]);
  const porEst = useMemo(() => porEstudiante(regs), [regs]);
  const dias = useMemo(() => diasPlanilla(mes, d.anio, d.suspensiones, curso, regs), [mes, d.anio, d.suspensiones, curso, regs]);
  const cursoRec = d.course.get(curso);
  const n = cambiosDe(b);
  const choques = choquesDe(b, regs, mes);
  const sinDetalle = students.reduce((t, x) => t + sinFecha(findAttendance(porEst.get(x.id) ?? [], x.id, mes)).ausentes, 0);
  const conExcedente = students.flatMap((x) => excedente(findAttendance(porEst.get(x.id) ?? [], x.id, mes)).map((dia) => `${nombreLista(x)}, día ${Number(dia)}`));
  const pendientes = [...borradores.entries()].filter(([k]) => k.startsWith(`${user.id}|`) && k !== clave).map(([k]) => k.split('|'));

  const valor = (studentId: string, dia: string) => {
    const c = celda(findAttendance(porEst.get(studentId) ?? [], studentId, mes), dia);
    const x = b[studentId]?.[dia];
    return x ? { txt: x.v as string, st: x.v, note: '', guardado: c.st, sucio: true } : { txt: letraCelda(c), st: c.st, note: c.note, guardado: c.st, sucio: false };
  };
  const poner = (studentId: string, dia: string, v: AttStatus | '', alternar = false) => {
    const cur = valor(studentId, dia);
    setB(marcar(b, studentId, dia, alternar && cur.st === v ? '' : v, cur.guardado));
  };
  const restoPresente = (dia: string) => {
    let x = b;
    for (const s of students) {
      const cur = valor(s.id, dia);
      if (!cur.st) x = marcar(x, s.id, dia, 'P', cur.guardado);
    }
    setB(x);
  };
  const tecla = (e: React.KeyboardEvent, fila: number, col: number, studentId: string, dia: string) => {
    const mover: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const m = mover[e.key];
    if (m) {
      e.preventDefault();
      tabla.current?.querySelector<HTMLElement>(`[data-c="${fila + m[0]}-${col + m[1]}"]`)?.focus();
      return;
    }
    if (!d.editable || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toUpperCase();
    if (['A', 'T', 'J', 'P'].includes(k)) poner(studentId, dia, k as AttStatus);
    else if (e.key === 'Delete' || e.key === 'Backspace') poner(studentId, dia, '');
    else if (e.key === 'Enter' || e.key === ' ') poner(studentId, dia, pincel, true);
    else return;
    e.preventDefault();
  };

  const guardar = async () => {
    if (choques.length) return toast('Primero resuelva las celdas que otra persona cambió.', 'error');
    const ops = opsPlanilla(regs, curso, mes, b, descontar);
    setGuardando(true);
    try {
      for (const lote of chunks(ops, 200)) await sync.mutate(lote);
      setB({});
      toast(`Asistencia guardada (${n} ${n === 1 ? 'cambio' : 'cambios'}).`, 'ok');
    } catch (err) {
      // En un 409 el cliente ya trajo lo vigente: el borrador se conserva y se muestran las celdas en conflicto.
      if (err instanceof ApiError && err.code === 'CONFLICT') toast('Otra persona cambió la planilla mientras usted marcaba. Sus marcas siguen aquí: revise y guarde de nuevo.', 'error');
      else await run(() => Promise.reject(err));
    } finally {
      setGuardando(false);
    }
  };
  const excel = () =>
    downloadBytes(
      `asistencia-${str(cursoRec?.name).replace(/[^\p{L}\d]+/gu, '-')}-${mes}.xlsx`,
      buildXlsx([{ name: `${str(cursoRec?.name)} ${nombreMes(mes)}`, rows: filasPlanilla({ curso: str(cursoRec?.name), month: mes, dias, students: students.map((x) => ({ id: x.id, nombre: nombreLista(x) })), attendance: regs, anio: d.anio }) }]),
      XLSX_MIME,
    );

  return (
    <div className="asis-planilla-hoja">
      <div className="row wrap filters">
        <CursoSelect cursos={d.cursos} value={curso} onChange={setCurso} />
        <Select label="Mes" value={mes} onChange={setMes} options={d.meses.map((m) => ({ value: m, label: nombreMes(m) }))} />
        {curso ? (
          <>
            <button type="button" className="lib-btn" onClick={excel} disabled={n > 0} title={n ? 'Guarde los cambios antes de descargar' : undefined}>
              <Download size={16} aria-hidden="true" /> Excel
            </button>
            <button type="button" className="lib-btn" onClick={() => window.print()} disabled={n > 0} title={n ? 'Guarde los cambios antes de imprimir' : undefined}>
              <Printer size={16} aria-hidden="true" /> Imprimir
            </button>
          </>
        ) : null}
      </div>
      {pendientes.length ? (
        <div className="alert warn asis-np">
          Tiene marcas sin guardar en{' '}
          {pendientes.map(([, c, m], i) => (
            <button key={`${c}${m}`} type="button" className="link" onClick={() => (setCurso(c!), setMes(m!))}>
              {i ? ', ' : ''}
              {str(d.course.get(c!)?.name)} · {nombreMes(m!)}
            </button>
          ))}
          .
        </div>
      ) : null}
      {!curso ? <Empty>Elija un curso para ver su planilla.</Empty> : null}
      {curso && students.length === 0 ? <Empty>Sin estudiantes en este curso.</Empty> : null}
      {curso && students.length ? (
        <Card className="asis-card">
          <h2 className="asis-solo-impresion">
            Asistencia · {str(cursoRec?.name)} · {nombreMes(mes)} {mes.slice(0, 4)}
          </h2>
          {d.editable ? (
            <div className="asis-barra asis-np">
              <div className="asis-pinceles" role="radiogroup" aria-label="Marca que se pone al hacer clic">
                {PINCEL.map((p) => (
                  <button key={p.label} type="button" role="radio" aria-checked={pincel === p.v} className={`asis-pincel ${pincel === p.v ? 'on' : ''}`} onClick={() => setPincel(p.v)}>
                    <b className={`asis-m m-${p.v || 'x'}`}>{p.tecla}</b> {p.label}
                  </button>
                ))}
              </div>
              <span className="asis-guardar">
                <span className="muted small" role="status">
                  {n ? `${n} ${n === 1 ? 'cambio sin guardar' : 'cambios sin guardar'}` : 'Sin cambios'}
                </span>
                {n ? (
                  <button type="button" className="lib-btn sm" onClick={() => setB({})}>
                    Descartar
                  </button>
                ) : null}
                <button type="button" className="lib-primary" disabled={!n || guardando || choques.length > 0} onClick={() => void guardar()}>
                  {guardando ? 'Guardando…' : 'Guardar'}
                </button>
              </span>
            </div>
          ) : (
            <p className="muted small asis-np">Su perfil puede ver la asistencia, pero no marcarla.</p>
          )}
          {choques.length ? (
            <div className="alert warn asis-np" role="alert">
              <strong>Otra persona cambió {choques.length === 1 ? 'una celda' : `${choques.length} celdas`} que usted también marcó:</strong>{' '}
              {choques
                .slice(0, 6)
                .map((c) => `${nombreLista(d.student.get(c.studentId))}, día ${Number(c.d)} (guardado: ${NOMBRE[c.guardado]}; suyo: ${NOMBRE[c.mio]})`)
                .join(' · ')}
              {choques.length > 6 ? '…' : ''}
              <span className="row">
                <button type="button" className="lib-btn sm" onClick={() => setB(resolverChoques(b, choques, true))}>
                  Mantener lo mío
                </button>
                <button type="button" className="lib-btn sm" onClick={() => setB(resolverChoques(b, choques, false))}>
                  Dejar lo guardado
                </button>
              </span>
            </div>
          ) : null}
          {sinDetalle > 0 ? (
            <div className="alert info asis-np">
              Este mes tiene {sinDetalle} {sinDetalle === 1 ? 'inasistencia' : 'inasistencias'} sin fecha (vienen como total del mes, columna «s/f»).
              {d.editable ? <Check label="Al marcar una inasistencia, descontarla de ese total para no contarla dos veces" checked={descontar} onChange={setDescontar} /> : null}
            </div>
          ) : null}
          {conExcedente.length ? (
            <details className="alert info asis-np">
              <summary>
                La planilla anterior marcaba {conExcedente.length} {conExcedente.length === 1 ? 'día que no cabe' : 'días que no caben'} en el total del mes
              </summary>
              Se conserva el total registrado. Si corresponde, márquelos: {conExcedente.join(' · ')}.
            </details>
          ) : null}
          <div className="asis-scroll">
            <table className="asis-grid" ref={tabla} role="grid" aria-label={`Asistencia de ${str(cursoRec?.name)}, ${nombreMes(mes)}`}>
              <thead>
                <tr>
                  <th className="nom">Estudiante</th>
                  {dias.map((x) => (
                    <th key={x.d} className={`dia ${x.sin ? 'sin' : ''} ${isoWeekday(x.date) === 1 ? 'lunes' : ''} ${x.date === d.today ? 'hoy' : ''}`} title={x.sin || formatDate(x.date, true)}>
                      {d.editable && !x.sin && x.date <= d.today ? (
                        <button type="button" aria-label={`Marcar presentes a quienes no tienen marca el ${Number(x.d)}`} title={`${formatDate(x.date, true)} · clic: el resto presente`} onClick={() => restoPresente(x.d)}>
                          <small>{x.letra}</small>
                          {Number(x.d)}
                        </button>
                      ) : (
                        <>
                          <small>{x.letra}</small>
                          {Number(x.d)}
                        </>
                      )}
                    </th>
                  ))}
                  <th className="tot" title="Inasistencias del mes">
                    Ina.
                  </th>
                  <th className="tot" title="Justificadas">
                    Jus.
                  </th>
                  <th className="tot" title="Atrasos">
                    Atr.
                  </th>
                  {sinDetalle ? (
                    <th className="tot" title="Inasistencias del mes sin fecha">
                      s/f
                    </th>
                  ) : null}
                  <th className="tot" title="Asistencia del año, sobre los días de clases">
                    Año
                  </th>
                </tr>
              </thead>
              <tbody>
                {students.map((x, fila) => {
                  const propios = porEst.get(x.id) ?? [];
                  const r = findAttendance(propios, x.id, mes);
                  const m = r ? resumenMes(r) : null;
                  const cambios = Object.fromEntries(Object.entries(b[x.id] ?? {}).map(([k, v]) => [k, v.v]));
                  const guardadas = m?.ausentes ?? 0;
                  const nuevas = monthAbsences(r, cambios) - guardadas;
                  const total = guardadas + (descontar && nuevas > 0 ? Math.max(0, nuevas - (m?.sinFecha ?? 0)) : nuevas);
                  return (
                    <tr key={x.id}>
                      <th scope="row" className="nom">
                        <a href={`#/libro/asistencia/panel/${encodeURIComponent(x.id)}`}>{nombreLista(x)}</a>
                      </th>
                      {dias.map((dia, col) => {
                        const c = valor(x.id, dia.d);
                        const activa = d.editable && (!dia.sin || !!c.st);
                        return (
                          <td
                            key={dia.d}
                            role="gridcell"
                            data-c={`${fila}-${col}`}
                            tabIndex={fila === 0 && col === 0 ? 0 : -1}
                            aria-label={`${nombreLista(x)}, ${Number(dia.d)}: ${dia.sin && !c.txt ? dia.sin : NOMBRE[c.txt]}${c.note ? ` (${c.note})` : ''}`}
                            title={c.note || (dia.sin && !c.txt ? dia.sin : undefined)}
                            className={`${dia.sin ? 'sin' : ''} ${isoWeekday(dia.date) === 1 ? 'lunes' : ''} ${activa ? 'act' : ''} ${c.sucio ? 'sucio' : ''}`}
                            onClick={activa ? () => poner(x.id, dia.d, pincel, true) : undefined}
                            onKeyDown={(e) => tecla(e, fila, col, x.id, dia.d)}
                          >
                            {c.txt ? <b className={`asis-m m-${c.txt}`}>{c.txt}</b> : dia.sin ? '–' : ''}
                          </td>
                        );
                      })}
                      <td className="tot">{total || (m ? 0 : '')}</td>
                      <td className="tot">{m?.justificados || ''}</td>
                      <td className="tot">{m?.atrasos || ''}</td>
                      {sinDetalle ? <td className="tot">{m?.sinFecha || ''}</td> : null}
                      <td className="tot">{pctTexto(resumen(propios, d.anio).real)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            P presente · A inasistencia · T atraso · J justificada · S suspensión · – sin clases.
            <span className="asis-np"> Con el teclado: flechas para moverse y A, T, J, P o Supr para marcar.{d.editable ? ' Clic en el número del día: el resto queda presente.' : ''}</span>
          </p>
          <p className="asis-solo-impresion">Firma profesor(a) jefe: ______________________________ &nbsp;&nbsp; Inspectoría: ______________________________</p>
        </Card>
      ) : null}
    </div>
  );
}
