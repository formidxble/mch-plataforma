/** Piezas comunes de Cartas, PIE y Configuración: datos, pestañas, selector de estudiantes e impresión en hojas. */
import { X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { coincideEstudiante, nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { estaActivo } from '../../../../lib/pasoCurso';
import type { Rec } from '../../../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../../../ui/context';
import './cartas.css';

const SIN: Rec[] = [];

/** Cursos y estudiantes dentro del alcance del usuario, funcionarios y configuración del Libro. */
export function useBase() {
  const { user } = useApp();
  const core = useTables(['courses', 'users']);
  const st = useTables(['students'], { enabled: can(user, 'libro.view_fichas') });
  const conf = useTables(['libro_config']);
  const { courses: cs = SIN, users: us = SIN } = core.data;
  const todos = st.data.students ?? SIN;
  const config = conf.data.libro_config ?? SIN;
  const base = useMemo(() => {
    const ve = (id: string) => user.courses.includes('*') || user.courses.includes(id);
    const courses = cs.filter((c) => c.status !== 'inactivo' && ve(c.id)).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name)));
    const students = todos.filter((s) => estaActivo(s) && ve(str(s.course_id))).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b)));
    const staff = us.filter((u) => u.status === 'active').sort((a, b) => personName(a).localeCompare(personName(b)));
    return { courses, students, staff, users: byId(us), courseById: byId(cs), studentById: byId(todos) };
  }, [cs, us, todos, user.courses]);
  return { ...base, config, configLista: !conf.loading || config.length > 0, loading: core.loading || st.loading, error: core.error ?? st.error ?? conf.error, refresh: () => void Promise.all([core.refresh(), st.refresh(), conf.refresh()]) };
}
export type Base = ReturnType<typeof useBase>;

export function Pestanas({ tabs, value, onChange, label }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="lib-seg" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={t.id === value} className={t.id === value ? 'on' : ''} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function SelectCurso({ courses, value, onChange, todos = 'Todos los cursos' }: { courses: Rec[]; value: string; onChange: (id: string) => void; todos?: string }) {
  return (
    <select aria-label="Curso" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{todos}</option>
      {courses.map((c) => (
        <option key={c.id} value={c.id}>
          {str(c.name)}
        </option>
      ))}
    </select>
  );
}

/** Buscador con fichas: agrega estudiantes de a uno hasta `max`. */
export function ElegirEstudiantes({ base, ids, onChange, max = 45, soloCurso, label = 'Buscar estudiante' }: { base: Base; ids: string[]; onChange: (ids: string[]) => void; max?: number; soloCurso?: string; label?: string }) {
  const [q, setQ] = useState('');
  const resultados = q.trim().length < 2 ? [] : base.students.filter((s) => !ids.includes(s.id) && (!soloCurso || s.course_id === soloCurso) && coincideEstudiante(s, q)).slice(0, 8);
  return (
    <div className="ca-elegir">
      {ids.length ? (
        <div className="reg-chips">
          {ids.map((id) => {
            const s = base.studentById.get(id);
            const n = nombreLista(s) || 'Estudiante';
            return (
              <span key={id} className="reg-chip">
                {n} <small>{str(base.courseById.get(str(s?.course_id))?.name)}</small>
                <button type="button" onClick={() => onChange(ids.filter((x) => x !== id))} aria-label={`Quitar a ${n}`}>
                  <X size={13} aria-hidden="true" />
                </button>
              </span>
            );
          })}
        </div>
      ) : null}
      {ids.length < max ? (
        <div className="reg-busca">
          <input placeholder="Nombre o RUN…" aria-label={label} value={q} onChange={(e) => setQ(e.target.value)} />
          {resultados.length ? (
            <ul className="reg-sug">
              {resultados.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => (onChange([...ids, s.id]), setQ(''))}>
                    {nombreLista(s)} <small>{str(base.courseById.get(str(s.course_id))?.name)}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Imprime hojas armadas fuera de pantalla (una por página). El PDF lo genera el navegador. */
export function useImprimir(): [ReactNode, (hojas: ReactNode[]) => void] {
  const [hojas, setHojas] = useState<ReactNode[] | null>(null);
  useEffect(() => {
    if (!hojas) return;
    const listo = () => setHojas(null);
    window.addEventListener('afterprint', listo, { once: true });
    const t = setTimeout(() => {
      window.print();
      // Algunos navegadores no emiten `afterprint`.
      setTimeout(listo, 800);
    }, 80);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', listo);
    };
  }, [hojas]);
  const imprimir = useCallback((h: ReactNode[]) => h.length && setHojas(h), []);
  const nodo = hojas
    ? createPortal(
        <div className="ca-hojas" aria-hidden="true">
          {hojas.map((h, i) => (
            <div key={i} className="ca-hoja">
              {h}
            </div>
          ))}
        </div>,
        document.body,
      )
    : null;
  return [nodo, imprimir];
}

export function Membrete({ titulo, detalle }: { titulo: string; detalle?: string }) {
  return (
    <header className="ca-membrete">
      <img src="./escudo.png" alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
      <div>
        <strong>Colegio Marina de Chile</strong>
        <span>Concepción</span>
      </div>
      <h1>{titulo}</h1>
      {detalle ? <p>{detalle}</p> : null}
    </header>
  );
}

export function LineasFirma({ firmas }: { firmas: { cargo: string; nombre: string; fecha?: string }[] }) {
  return (
    <div className="ca-firmas">
      {firmas.map((f, i) => (
        <div key={i}>
          <span className="linea" />
          <strong>{f.nombre || ' '}</strong>
          <span>{f.cargo}</span>
          {f.fecha ? <small>{f.fecha}</small> : null}
        </div>
      ))}
    </div>
  );
}
