/** Piezas compartidas por las pantallas de horarios y carga: docente elegido, grilla semanal, impresión y guardado. */
import { CalendarX, ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DIAS, sessionsOf, weekRows, type DocItem, type Sesion } from '../../lib/horarioDocente';
import { diffSesiones, type HorarioCtx, type NuevoBloque } from '../../lib/horariosCurso';
import { chunks } from '../../lib/csv';
import { fmtMin } from '../../lib/mantenimiento';
import { newId, type MutateOp, type Rec, type SyncClient } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import type { Staffing } from './useStaffing';

const TEACHER_KEY = 'mch.mant.docente';

/** Docentes ordenados como en la planilla (por nombre). */
export function sortedTeachers(s: Pick<Staffing, 'teachers'>): Rec[] {
  return s.teachers.slice().sort((a, b) => str(a.nombre).localeCompare(str(b.nombre), 'es', { sensitivity: 'base' }));
}

/** Docente elegido, compartido entre el horario y la entrega durante la sesión. */
export function useSelectedTeacher(list: Rec[]): [Rec | undefined, (id: string) => void, (delta: number) => void] {
  const [id, setId] = useState(() => sessionStorage.getItem(TEACHER_KEY) ?? '');
  const current = list.find((t) => t.id === id) ?? list[0];
  const choose = useCallback((v: string) => {
    sessionStorage.setItem(TEACHER_KEY, v);
    setId(v);
  }, []);
  const move = useCallback(
    (delta: number) => {
      if (!list.length) return;
      const i = Math.max(0, list.findIndex((t) => t.id === current?.id));
      choose(list[(i + delta + list.length) % list.length]!.id);
    },
    [list, current, choose],
  );
  return [current, choose, move];
}

export const rememberTeacher = (id: string) => sessionStorage.setItem(TEACHER_KEY, id);

export function TeacherPicker({ list, current, onChoose, onMove }: { list: Rec[]; current: Rec | undefined; onChoose: (id: string) => void; onMove: (d: number) => void }) {
  return (
    <div className="m-picker">
      <button className="m-btn m-btn--square" aria-label="Anterior" title="Anterior" onClick={() => onMove(-1)} disabled={list.length < 2}>
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <select className="m-input m-picker__sel" aria-label="Docente" value={current?.id ?? ''} onChange={(e) => onChoose(e.target.value)}>
        {list.map((t) => (
          <option key={t.id} value={t.id}>
            {str(t.nombre) || t.id}
          </option>
        ))}
      </select>
      <button className="m-btn m-btn--square" aria-label="Siguiente" title="Siguiente" onClick={() => onMove(1)} disabled={list.length < 2}>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Cambio de un docente conservando sus demás campos (sobre su revisión vigente). */
export function teacherOp(t: Rec, patch: Record<string, unknown>): MutateOp {
  const { id, rev, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...rest } = t;
  return { table: 'staffing_teachers', op: 'upsert', id, expectedRev: rev, data: { ...rest, ...patch } };
}

/**
 * Impresión de una o varias hojas: se arman fuera de pantalla (`m-print-only`) y se llama a `window.print()`.
 * Devuelve el contenido a insertar y la función que imprime.
 */
export function usePrintSheets<T>(render: (item: T) => ReactNode): [ReactNode, (items: T[]) => void] {
  const [items, setItems] = useState<T[] | null>(null);
  useEffect(() => {
    if (!items) return;
    const done = () => setItems(null);
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => {
      window.print();
      // Algunos navegadores no emiten `afterprint` en pruebas automatizadas.
      setTimeout(done, 500);
    }, 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [items]);
  const node = useMemo(
    () =>
      items ? (
        <div className="m-print-only">
          {items.map((it, i) => (
            <div key={i} className="m-print-page">
              {render(it)}
            </div>
          ))}
        </div>
      ) : null,
    [items, render],
  );
  return [node, setItems];
}

/** Encabezado institucional de los documentos (escudo, nombre, RBD y unidad). */
export function DocHeader({ nombre, rbd, comuna }: { nombre: string; rbd: string; comuna: string }) {
  return (
    <header className="m-doc__head">
      <img src="./escudo.png" alt="" className="m-doc__crest" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />
      <div className="m-doc__school">
        <h2>{nombre}</h2>
        <p>
          RBD {rbd} · {comuna}
        </p>
        <p>Unidad Técnico Pedagógica</p>
      </div>
    </header>
  );
}

/** Nombre de archivo seguro («Horario docente 2027.xlsx»). */
export const fileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();

function cellClass(i: DocItem) {
  if (i.tipo === 'clase') return 'is-clase';
  if (i.tipo === 'actividad') return 'is-act';
  if (i.tipo === 'COLACION') return 'is-col';
  if (i.tipo === 'bloqueo') return 'is-bloq';
  return 'is-nl';
}

/** Grilla semanal por franjas (horario del docente, ocupación de un espacio). */
export function WeekGrid({ items, onBlock }: { items: DocItem[]; onBlock?: (id: string) => void }) {
  const rows = weekRows(items);
  return rows.length ? (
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
      );
}

/** Datos del año para revisar y generar horarios. */
export const horarioCtx = (s: Staffing): HorarioCtx => ({ plan: s.plan, units: s.units, sessions: s.sessions, teachers: s.teachers, actividades: s.actividades, codes: s.codes, fet: s.fet });

/** Envía los lotes en orden y avisa cuántos registros van confirmados. */
export async function enviarLotes(sync: SyncClient, lots: MutateOp[][], onSent: (registros: number) => void) {
  for (const lot of lots) {
    await sync.mutate(lot);
    onSent(lot.length);
  }
}

export const sesionOp = (anio: number, b: NuevoBloque & { fijo?: boolean }, actual?: Pick<Sesion, 'id' | 'rev'>): MutateOp => ({
  table: 'staffing_sessions',
  op: 'upsert',
  id: actual?.id ?? newId('sts_'),
  expectedRev: actual?.rev ?? 0,
  data: { anio, unidad: b.unidad, dia: b.dia, p: b.p, len: b.len, fijo: b.fijo === true },
});
export const borrarSesionOp = (x: Pick<Sesion, 'id' | 'rev'>): MutateOp => ({ table: 'staffing_sessions', op: 'delete', id: x.id, expectedRev: x.rev });

/**
 * Cambia muchos bloques de una vez (generar, traer de FET). `plan` recibe lo vigente, recién sincronizado, y dice qué
 * bloques se reemplazan (`actual`) por cuáles (`meta`). Solo se envía la diferencia: si se corta, repetir completa.
 */
export function useCambiarSesiones(anio: number) {
  const { sync, run } = useApp();
  const [problem, setProblem] = useState('');
  const cambiar = useCallback(
    (plan: (vigentes: Sesion[]) => { actual: Sesion[]; meta: NuevoBloque[] }) =>
      run(async () => {
        setProblem('');
        let sent = 0;
        let total: number | null = null;
        try {
          await sync.sync(['staffing_sessions']);
          const { actual, meta } = plan(sessionsOf(sync.select('staffing_sessions'), anio));
          const d = diffSesiones(actual, meta);
          const rev = new Map(actual.map((x) => [x.id, x.rev]));
          const con = (id: string) => ({ id, rev: rev.get(id) ?? 0 });
          const ops = [...d.borrar.map((x) => borrarSesionOp(con(x.id))), ...d.mover.map((x) => sesionOp(anio, { ...x.a, fijo: x.de.fijo }, con(x.de.id))), ...d.crear.map((x) => sesionOp(anio, x))];
          total = ops.length;
          await enviarLotes(sync, chunks(ops, 400), (n) => (sent += n));
          return true;
        } catch (err) {
          setProblem(total === null ? 'No se cambió nada: no se pudo leer el horario desde el servidor. Puede reintentar.' : `El horario quedó a medio guardar: se confirmaron ${sent} de ${total} cambios. Presione «Reintentar» para completar lo que falta.`);
          throw err;
        }
      }),
    [sync, run, anio],
  );
  return { cambiar, problem };
}
