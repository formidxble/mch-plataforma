/** Piezas compartidas por «Horario del docente» y «Entrega de carga»: docente elegido, impresión y guardado. */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { MutateOp, Rec } from '../../lib/sync';
import { str } from '../../ui/context';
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
