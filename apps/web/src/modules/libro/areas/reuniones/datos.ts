/** Lectura de una reunión y de los datos del curso que se muestran junto a ella. */
import { useEffect, useMemo } from 'react';
import { anioDe, diasDeClases, type Dias, estudiantesDelCurso, situaciones } from '../../../../lib/libroConsejo';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { byId, str, useApp, useTables } from '../../../../ui/context';

const TABLAS = ['course_events', 'student_events', 'agreements', 'attendance', 'grades', 'plans', 'evidences'];
const REFRESCO_MS = 45_000;
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export const enAlcance = (courses: string[], id: string) => courses.includes('*') || courses.includes(id);
export const ordenCurso = (a: Rec, b: Rec) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name));

export const tablasDe = (u: Parameters<typeof can>[0]) => (can(u, 'libro.view_fichas') ? TABLAS : ['course_events']);

export function useBase() {
  const { user } = useApp();
  const core = useTables(['courses', 'users', 'variables', 'libro_config']);
  const st = useTables(['students'], { enabled: can(user, 'libro.view_fichas') });
  const courses = useMemo(() => (core.data.courses ?? []).filter((c) => enAlcance(user.courses, c.id)).sort(ordenCurso), [core.data.courses, user.courses]);
  const users = useMemo(() => byId(core.data.users ?? []), [core.data.users]);
  const cursos = useMemo(() => byId(core.data.courses ?? []), [core.data.courses]);
  const students = st.data.students ?? [];
  const estudiantes = useMemo(() => byId(students), [students]);
  return { courses, cursos, users, students, estudiantes, dias: diasDeClases(core.data.variables ?? [], core.data.libro_config), loading: core.loading || st.loading, error: core.error ?? st.error };
}
export type Base = ReturnType<typeof useBase>;

/** La reunión, en el libro activo o, si no está, en el del año recién cerrado (solo consulta). */
export function useReunion(id: string) {
  const { user, info, sync } = useApp();
  const active = info.activeYear;
  const prev = active - 1;
  const tablas = tablasDe(user);
  const a = useTables(tablas);
  const aqui = (a.data.course_events ?? []).find((x) => x.id === id);
  const hayPrev = (info.archivedYears ?? []).includes(prev);
  const buscar = !aqui && hayPrev && sync.isSynced('course_events');
  const p = useTables(tablas, { year: prev, enabled: buscar });
  const alla = buscar ? (p.data.course_events ?? []).find((x) => x.id === id) : undefined;
  const e = aqui ?? alla;
  const anio = e ? anioDe(e) : active;
  const otro = !!aqui && anio !== active && (info.archivedYears ?? []).includes(anio);
  const f = useTables(tablas, { year: anio, enabled: otro });
  const libro = aqui ? a.data : p.data;

  // Mientras la reunión está abierta en pantalla, se traen seguido los cambios de los demás.
  useEffect(() => {
    if (!aqui) return;
    const t = setInterval(() => document.visibilityState === 'visible' && void sync.sync(['course_events']).catch(() => {}), REFRESCO_MS);
    return () => clearInterval(t);
  }, [sync, !!aqui]);

  const esperando = !e && (!sync.isSynced('course_events') || (hayPrev && !sync.isSynced('course_events', prev)));
  return { e, anio, archivada: !!alla && !aqui, libro, fuente: otro ? f.data : libro, activo: a.data, loading: a.loading || p.loading || f.loading || esperando, error: a.error ?? p.error ?? f.error, refresh: a.refresh };
}
export type Reunion = ReturnType<typeof useReunion>;

/** Estudiantes del curso y su situación, con los datos del año de la reunión. */
export function useCurso(base: Base, courseId: string, anio: number, fuente: Record<string, Rec[]>, dias: Dias) {
  const { info } = useApp();
  return useMemo(() => {
    const students = estudiantesDelCurso(base.students, courseId, anio, info.activeYear).sort((a, b) => orden(a).localeCompare(orden(b)));
    const ids = new Set(students.map((x) => x.id));
    const de = (t: string) => (fuente[t] ?? []).filter((r) => ids.has(str(r.student_id)));
    return { students, sit: situaciones(students, de('grades'), de('attendance'), dias), attendance: de('attendance'), events: de('student_events') };
  }, [base.students, courseId, anio, info.activeYear, fuente, dias.n, dias.forzar]);
}
export type Curso = ReturnType<typeof useCurso>;

const orden = (x: Rec) => `${str(x.apellido_paterno)} ${str(x.apellido_materno)} ${str(x.nombres)}`;

/** Días de clases con que se calculó este consejo, o los del colegio. */
export function diasDe(e: Rec | undefined, base: Base): Dias {
  const b = obj(obj(e?.details).base);
  return { n: Number(b.dias) || base.dias, forzar: b.forzado === true };
}
