/** Datos y piezas comunes de la ficha de traspaso. */
import { useMemo } from 'react';
import { todayIso } from '../../../../lib/dates';
import { comoNuevo, cursosEnOrden, cursosNuevos, fichaNuevo, fichaTraspaso, filasDe, leerConfig, tareasDe } from '../../../../lib/libroTraspaso';
import { datosDelCurso, type Barra, type Datos } from '../../../../lib/libroTraspasoDatos';
import { can } from '../../../../lib/nav';
import { displayName } from '../../../../lib/session';
import type { MutateOp, Rec } from '../../../../lib/sync';
import { byId, personName, useApp, useTables } from '../../../../ui/context';

/** Fichas de un año con cursos, personas y plazo. */
export function useFichas(year: number) {
  const { user, info } = useApp();
  const core = useTables(['courses', 'users', 'libro_config']);
  const libro = useTables(['course_sections'], { year });
  const hoy = todayIso();
  const cerrado = year < info.activeYear;
  const utp = can(user, 'libro.edit_fichas');
  const courses = useMemo(() => cursosEnOrden(core.data.courses ?? []), [core.data.courses]);
  const rows = libro.data.course_sections ?? [];
  const filas = useMemo(() => filasDe(rows, fichaTraspaso(year)), [rows, year]);
  const config = useMemo(() => leerConfig(core.data.libro_config ?? []), [core.data.libro_config]);
  const personas = useMemo(() => byId(core.data.users ?? []), [core.data.users]);
  const nuevos = useMemo(() => cursosNuevos(rows, fichaNuevo(year + 1), courses), [rows, year, courses]);
  const mias = useMemo(
    () => [
      ...tareasDe(user.id, courses, filas, config, hoy),
      ...tareasDe(user.id, nuevos.flatMap((n) => (n.course ? [comoNuevo(n.course, `${n.nombre} (curso nuevo)`)] : [])), filasDe(rows, fichaNuevo(year + 1)), config, hoy),
    ],
    [user.id, courses, filas, config, hoy, nuevos, rows, year],
  );
  const visibles = courses.filter((c) => user.courses.includes('*') || user.role === 'admin' || user.courses.includes(c.id) || filas.has(c.id));
  return {
    year,
    hoy,
    cerrado,
    utp: utp && !cerrado,
    courses: visibles,
    todos: courses,
    rows,
    filas,
    nuevos,
    config,
    users: core.data.users ?? [],
    personas,
    nombre: (id: string) => personName(personas.get(id)) || 'Persona sin registro',
    mias,
    loading: core.loading || libro.loading,
    error: core.error ?? libro.error,
    refresh: async () => {
      await Promise.all([core.refresh(), libro.refresh()]);
    },
  };
}
/** Dirección de una ficha (`traspaso_AAAA` o `nuevo_AAAA`) del libro de `year`. */
export const rutaFicha = (courseId: string, ficha: string, year: number) => `#/libro/traspaso/${ficha.startsWith('nuevo_') ? 'nuevo' : 'curso'}/${encodeURIComponent(courseId)}/${year}`;
export type Fichas = ReturnType<typeof useFichas>;

const DETALLE = ['student_events', 'attendance', 'grades', 'agreements', 'plans', 'results', 'course_events'];
/** Registros con que se calculan los datos del curso (los mismos que ya puede ver la persona). */
export function useDetalle(year: number, enabled = true) {
  const { user } = useApp();
  const ve = can(user, 'libro.view_fichas') && enabled;
  const libro = useTables(DETALLE, { year, enabled: ve });
  const st = useTables(['students'], { enabled: ve });
  const students = st.data.students;
  const data = libro.data;
  const base = useMemo(() => {
    const t = (k: string) => data[k] ?? [];
    return {
      students: students ?? [],
      porId: byId(students ?? []),
      eventosCurso: t('course_events'),
      agreements: t('agreements'),
      datos: (courseId: string, list: Rec[], hoy: string): Datos =>
        datosDelCurso(courseId, { students: list, attendance: t('attendance'), grades: t('grades'), events: t('student_events'), agreements: t('agreements'), plans: t('plans'), results: t('results') }, year, hoy),
    };
  }, [students, data, year]);
  const loading = libro.loading || st.loading;
  const error = libro.error ?? st.error;
  return useMemo(() => ({ ...base, loading, error }), [base, loading, error]);
}
export type Detalle = ReturnType<typeof useDetalle>;

/** Guarda en tandas de 400 operaciones (el servidor admite 500 por solicitud). */
export function useGuardar() {
  const { sync, run, user } = useApp();
  return {
    por: displayName(user),
    guardar: (ops: MutateOp[], ok?: string) =>
      run(async () => {
        for (let i = 0; i < ops.length; i += 400) await sync.mutate(ops.slice(i, i + 400));
        return true;
      }, ok),
  };
}

export function useIa() {
  const { run, call } = useApp();
  return async (prompt: string, purpose: string) => (await run(() => call<{ text: string }>('API_LIBRO', 'ai.complete', { prompt, anonymized: true, purpose })))?.text ?? '';
}

export function Avance({ pct, label }: { pct: number; label?: string }) {
  return (
    <span className="tra-avance">
      <span className="tra-barra" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'Avance'}>
        <span className={pct === 100 ? 'fin' : ''} style={{ width: `${pct}%` }} />
      </span>
      <b>{pct} %</b>
    </span>
  );
}

/** Barras horizontales de una sola serie, con su valor escrito al lado. */
export function Barras({ titulo, datos, unidad = '', max }: { titulo: string; datos: Barra[]; unidad?: string; max?: number }) {
  const top = max ?? Math.max(1, ...datos.map((d) => d.valor));
  if (!datos.length) return null;
  return (
    <figure className="tra-fig">
      <figcaption>{titulo}</figcaption>
      <dl className="tra-barras">
        {datos.map((d, i) => {
          const v = `${String(Math.round(d.valor * 10) / 10).replace('.', ',')}${unidad}`;
          return (
            <div key={`${d.label}${i}`} title={`${d.label}: ${v}`}>
              <dt>{d.label}</dt>
              <dd>
                <span className="tra-b" style={{ width: `${Math.max(0, Math.min(100, (d.valor / top) * 100))}%` }} />
                <b>{v}</b>
              </dd>
            </div>
          );
        })}
      </dl>
    </figure>
  );
}
/** Columnas por mes. */
export function Columnas({ titulo, datos }: { titulo: string; datos: Barra[] }) {
  const top = Math.max(1, ...datos.map((d) => d.valor));
  if (datos.length < 2) return null;
  return (
    <figure className="tra-fig">
      <figcaption>{titulo}</figcaption>
      <div className="tra-cols">
        {datos.map((d, i) => (
          <div key={`${d.label}${i}`} title={`${d.label}: ${d.valor}`}>
            <b>{d.valor}</b>
            <span style={{ height: `${(d.valor / top) * 72}px` }} />
            <small>{d.label}</small>
          </div>
        ))}
      </div>
    </figure>
  );
}
