/** Datos y piezas comunes de las pantallas de entrevistas. */
import { useMemo, type ReactNode } from 'react';
import { acuerdoReservado, eventosReservados } from '../../../../lib/libroEntrevistas';
import { nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { estaActivo } from '../../../../lib/pasoCurso';
import type { SessionUser } from '../../../../lib/session';
import type { Rec } from '../../../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../../../ui/context';
import './entrevistas.css';

export const BASE = '/libro/entrevistas';
export const ruta = (...partes: string[]) => [BASE, ...partes.map(encodeURIComponent)].join('/');
export const href = (...partes: string[]) => `#${ruta(...partes)}`;

export const enAlcance = (u: Pick<SessionUser, 'courses'>, courseId: string) => u.courses.includes('*') || u.courses.includes(courseId);
/** Ve las entrevistas de todas las personas en los informes; el resto, solo las propias. */
export const veTodas = (u: SessionUser) => can(u, 'libro.reports') || can(u, 'libro.edit_fichas');

const VACIO: Rec[] = [];

export interface Datos {
  events: Rec[];
  agreements: Rec[];
  evidences: Rec[];
  results: Rec[];
  /** Todos los estudiantes visibles, también egresados y retirados (para los nombres). */
  studentsById: Map<string, Rec>;
  /** Activos y de los cursos del usuario, por apellido. */
  students: Rec[];
  courses: Rec[];
  coursesById: Map<string, Rec>;
  users: Map<string, Rec>;
  /** Funcionarios activos, por nombre. */
  staff: Rec[];
  config: Rec[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
  curso: (id: unknown) => string;
  estudiante: (id: unknown) => string;
  persona: (id: unknown) => string;
}

export function useDatos(): Datos {
  const { user } = useApp();
  const libro = useTables(['student_events', 'agreements', 'evidences', 'results']);
  const st = useTables(['students']);
  const core = useTables(['courses', 'users', 'libro_config']);
  const events = libro.data.student_events ?? VACIO;
  const all = st.data.students ?? VACIO;
  const cs = core.data.courses ?? VACIO;
  const us = core.data.users ?? VACIO;
  const base = useMemo(() => {
    const studentsById = byId(all);
    const coursesById = byId(cs);
    const users = byId(us);
    return {
      studentsById,
      coursesById,
      users,
      students: all.filter((x) => estaActivo(x) && enAlcance(user, str(x.course_id))).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b))),
      courses: cs.filter((c) => c.status !== 'inactivo' && enAlcance(user, c.id)).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name))),
      staff: us.filter((u) => u.status === 'active').sort((a, b) => personName(a).localeCompare(personName(b))),
      curso: (id: unknown) => str(coursesById.get(str(id))?.name),
      estudiante: (id: unknown) => nombreLista(studentsById.get(str(id))) || 'Estudiante',
      persona: (id: unknown) => personName(users.get(str(id))),
    };
  }, [all, cs, us, user]);
  return {
    ...base,
    events,
    agreements: libro.data.agreements ?? VACIO,
    evidences: libro.data.evidences ?? VACIO,
    results: libro.data.results ?? VACIO,
    config: core.data.libro_config ?? VACIO,
    loading: libro.loading || st.loading || core.loading,
    error: libro.error ?? st.error ?? core.error,
    refresh: () => void Promise.all([libro.refresh(), st.refresh(), core.refresh()]),
  };
}

/** Texto de un acuerdo, o que es reservado si nació de un registro que esta persona no puede leer. */
export function useTextoAcuerdo(events: Rec[]): (a: Rec) => string {
  const { user } = useApp();
  const ocultos = useMemo(() => eventosReservados(events), [events]);
  return (a) => (acuerdoReservado(a, ocultos, user.id) ? 'Acuerdo de un registro reservado' : str(a.text));
}

export function EnlaceEstudiante({ d, id }: { d: Datos; id: unknown }) {
  return (
    <a href={`#/estudiantes/${encodeURIComponent(str(id))}`}>
      {d.estudiante(id)} <span className="muted small">{d.curso(d.studentsById.get(str(id))?.course_id)}</span>
    </a>
  );
}

export function SelectCurso({ d, value, onChange, todos = 'Todos los cursos' }: { d: Datos; value: string; onChange: (v: string) => void; todos?: string }) {
  return (
    <select aria-label="Curso" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{todos}</option>
      {d.courses.map((c) => (
        <option key={c.id} value={c.id}>
          {str(c.name)}
        </option>
      ))}
    </select>
  );
}

/** Elige funcionarios uno a uno y los muestra como fichas que se pueden quitar. */
export function ElegirPersonas({ label, d, value, onChange, excluir = [] }: { label: string; d: Datos; value: string[]; onChange: (v: string[]) => void; excluir?: string[] }) {
  return (
    <div className="field">
      <span className="ent-lbl">{label}</span>
      <div className="ent-chips">
        {value.map((id) => (
          <span key={id} className="reg-chip">
            {d.persona(id) || id}
            <button type="button" aria-label={`Quitar a ${d.persona(id)}`} onClick={() => onChange(value.filter((x) => x !== id))}>
              ×
            </button>
          </span>
        ))}
        <select aria-label={label} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
          <option value="">Agregar…</option>
          {d.staff
            .filter((u) => !value.includes(u.id) && !excluir.includes(u.id))
            .map((u) => (
              <option key={u.id} value={u.id}>
                {personName(u)}
              </option>
            ))}
        </select>
      </div>
    </div>
  );
}

export function Barra({ pct, children }: { pct: number; children?: ReactNode }) {
  const v = Math.max(0, Math.min(100, pct));
  return (
    <div className="ent-barra">
      <span className="ent-barra-riel" role="img" aria-label={`${v} %`}>
        <span className={v >= 100 ? 'lista' : ''} style={{ width: `${v}%` }} />
      </span>
      <strong>{v} %</strong>
      {children}
    </div>
  );
}
