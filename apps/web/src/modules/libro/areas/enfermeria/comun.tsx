/** Datos y piezas compartidas del área Enfermería. */
import { useMemo } from 'react';
import { todayIso } from '../../../../lib/dates';
import { atenciones, verSalud } from '../../../../lib/libroEnfermeria';
import { nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { estaActivo } from '../../../../lib/pasoCurso';
import type { Rec } from '../../../../lib/sync';
import { byId, str, useApp, useTables } from '../../../../ui/context';
import './enfermeria.css';

export interface DatosEnf {
  eventos: Rec[];
  estudiantes: Rec[];
  student: Map<string, Rec>;
  cursos: Rec[];
  course: Map<string, Rec>;
  users: Map<string, Rec>;
  evidencias: Rec[];
  today: string;
  year: number;
  salud: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useDatosEnf(): DatosEnf {
  const { user, info } = useApp();
  const core = useTables(['courses', 'users']);
  const st = useTables(['students']);
  const libro = useTables(['student_events', 'evidences']);
  const today = todayIso();
  const todo = user.courses.includes('*') || can(user, 'core.admin');
  const datos = useMemo(() => {
    const cursos = (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (todo || user.courses.includes(c.id))).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name)));
    const ids = new Set(cursos.map((c) => c.id));
    return {
      eventos: atenciones(libro.data.student_events ?? []),
      evidencias: libro.data.evidences ?? [],
      estudiantes: (st.data.students ?? []).filter((x) => estaActivo(x) && ids.has(str(x.course_id))).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b), 'es')),
      student: byId(st.data.students ?? []),
      cursos,
      course: byId(core.data.courses ?? []),
      users: byId(core.data.users ?? []),
    };
  }, [core.data, st.data, libro.data, todo, user.courses]);
  return { ...datos, today, year: info.activeYear, salud: verSalud(user), loading: libro.loading || st.loading, error: libro.error ?? st.error, refresh: async () => void (await Promise.all([libro.refresh(), st.refresh()])) };
}

export const cursoDe = (d: DatosEnf, e: Rec) => str(d.course.get(str(e.course_id))?.name);
export const horaActual = () => new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
