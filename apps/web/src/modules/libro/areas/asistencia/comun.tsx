/** Datos y piezas compartidas del área Asistencia. */
import { useMemo, useState } from 'react';
import { todayIso } from '../../../../lib/dates';
import { anioEscolar, mesesDelAnio, SITUACION, type Anio, type Resumen } from '../../../../lib/libroAsistencia';
import { coincideEstudiante, nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { estaActivo } from '../../../../lib/pasoCurso';
import type { Rec } from '../../../../lib/sync';
import { byId, str, useApp, useTables } from '../../../../ui/context';
import { Badge, Select } from '../../ui';
import './asistencia.css';

export interface Datos {
  cursos: Rec[];
  estudiantes: Rec[];
  porCurso: (id: string) => Rec[];
  student: Map<string, Rec>;
  course: Map<string, Rec>;
  asistencia: Rec[];
  anio: Anio;
  meses: string[];
  suspensiones: Rec[];
  calendario: Rec | undefined;
  /** El último día de clases ya pasó. */
  cerrado: boolean;
  today: string;
  editable: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

/** Cursos del alcance, nómina activa, asistencia del año y calendario de clases. */
export function useDatos(): Datos {
  const { user, info } = useApp();
  const core = useTables(['courses', 'variables', 'libro_config']);
  const st = useTables(['students']);
  const att = useTables(['attendance']);
  const ges = useTables(['class_suspensions']);
  const today = todayIso();
  return useMemo(() => {
    const mios = user.courses.includes('*') || user.role === 'admin';
    const cursos = (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (mios || user.courses.includes(c.id))).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name)));
    const ids = new Set(cursos.map((c) => c.id));
    const estudiantes = (st.data.students ?? []).filter((x) => estaActivo(x) && ids.has(str(x.course_id))).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b), 'es'));
    const calendario = (core.data.libro_config ?? []).find((x) => x.id === 'lcf_calendario');
    const anio = anioEscolar(core.data.variables ?? [], info.activeYear, calendario);
    return {
      cursos,
      estudiantes,
      porCurso: (id: string) => estudiantes.filter((x) => x.course_id === id),
      student: byId(st.data.students ?? []),
      course: byId(core.data.courses ?? []),
      asistencia: att.data.attendance ?? [],
      anio,
      meses: mesesDelAnio(anio),
      suspensiones: ges.data.class_suspensions ?? [],
      calendario,
      cerrado: today > anio.termino,
      today,
      editable: can(user, 'libro.attendance_edit'),
      loading: att.loading || st.loading,
      error: att.error ?? st.error ?? core.error,
      refresh: async () => void (await Promise.all([att.refresh(), st.refresh()])),
    };
    // Las funciones `refresh` son estables: dependen de las mismas tablas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, info.activeYear, core.data, core.error, st.data, st.loading, st.error, att.data, att.loading, att.error, ges.data, today]);
}

/** Curso elegido, compartido entre las pestañas del área mientras la página siga abierta. */
let ultimo = '';
export function useCurso(cursos: Rec[], inicial = ''): [string, (v: string) => void] {
  const [c, set] = useState(inicial || ultimo);
  const id = cursos.some((x) => x.id === c) ? c : cursos.length === 1 ? cursos[0]!.id : '';
  return [id, (v) => set((ultimo = v))];
}

export function CursoSelect({ cursos, value, onChange, todos }: { cursos: Rec[]; value: string; onChange: (v: string) => void; todos?: boolean }) {
  return <Select label="Curso" value={value} placeholder={todos ? 'Todos los cursos' : 'Elegir curso…'} onChange={onChange} options={cursos.map((c) => ({ value: c.id, label: str(c.name) }))} />;
}

export const pctTexto = (n: number) => `${n.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

export function SituacionBadge({ r }: { r: Resumen }) {
  const x = SITUACION[r.situacion];
  return (
    <span title={x.ayuda}>
      <Badge tone={x.tone}>{x.label}</Badge>
    </span>
  );
}

/** Buscador de estudiante por nombre (o RUN, si el perfil lo recibe). */
export function BuscarEstudiante({ d, value, onChange, label = 'Estudiante', courseId }: { d: Pick<Datos, 'estudiantes' | 'student' | 'course'>; value: string; onChange: (id: string) => void; label?: string; courseId?: string }) {
  const [q, setQ] = useState('');
  const elegido = value ? d.student.get(value) : undefined;
  const hits = q.trim() ? d.estudiantes.filter((x) => (!courseId || x.course_id === courseId) && coincideEstudiante(x, q)).slice(0, 8) : [];
  if (elegido)
    return (
      <div className="field">
        <label>{label}</label>
        <div className="asis-elegido">
          <span>
            <strong>{nombreLista(elegido)}</strong> <span className="muted small">{str(d.course.get(str(elegido.course_id))?.name)}</span>
          </span>
          <button type="button" className="link" onClick={() => onChange('')}>
            Cambiar
          </button>
        </div>
      </div>
    );
  return (
    <div className="field asis-buscar">
      <label>
        {label}
        <input type="search" value={q} placeholder="Buscar por nombre…" autoComplete="off" onChange={(e) => setQ(e.target.value)} />
      </label>
      {q.trim() ? (
        <ul className="search-results">
          {hits.map((x) => (
            <li key={x.id}>
              <button type="button" className="link" onClick={() => (onChange(x.id), setQ(''))}>
                {nombreLista(x)} <span className="muted small">{str(d.course.get(str(x.course_id))?.name)}</span>
              </button>
            </li>
          ))}
          {hits.length === 0 ? <li className="muted small">Sin coincidencias.</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
