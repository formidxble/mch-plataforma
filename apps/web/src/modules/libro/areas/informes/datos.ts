/** Datos de los informes: el libro del año elegido, según lo que cada perfil puede leer, y la matrícula de ese año. */
import { useMemo } from 'react';
import { todayIso } from '../../../../lib/dates';
import { anioEscolar } from '../../../../lib/libroAsistencia';
import { diasDeClases, estudiantesDelCurso } from '../../../../lib/libroConsejo';
import type { FuentesPresentacion } from '../../../../lib/libroPresentaciones';
import { catalogosDe, normalizar } from '../../../../lib/libroResultados';
import { can } from '../../../../lib/nav';
import { byId, useApp, useTables } from '../../../../ui/context';
import { enAlcance, ordenCurso } from '../reuniones/datos';

export function useFuentes(year: number) {
  const { user, info } = useApp();
  const fichas = can(user, 'libro.view_fichas');
  const rapido = !fichas && user.perms.includes('libro.quick_only');
  const tablas = fichas ? ['student_events', 'course_events', 'agreements', 'attendance', 'grades', 'plans', 'evidences', 'results', 'course_sections'] : rapido ? ['student_events', 'attendance', 'evidences'] : ['course_events', 'course_sections'];
  const core = useTables(['courses', 'users', 'variables', 'libro_config']);
  const ges = useTables(['class_suspensions']);
  const st = useTables(['students'], { enabled: fichas || rapido });
  const libro = useTables(tablas, { year });
  const hoy = todayIso();
  const fuentes = useMemo((): FuentesPresentacion => {
    const t = (k: string) => libro.data[k] ?? [];
    const c = (k: string) => core.data[k] ?? [];
    const config = c('libro_config');
    const variables = c('variables');
    const courses = c('courses').filter((x) => x.status !== 'inactivo' && (user.role === 'admin' || enAlcance(user.courses, x.id))).sort(ordenCurso);
    const todos = st.data.students ?? [];
    const cat = catalogosDe(config);
    return {
      year,
      activeYear: info.activeYear,
      hoy,
      // Cada estudiante, en el curso que tenía ese año.
      students: courses.flatMap((k) => estudiantesDelCurso(todos, k.id, year, info.activeYear).map((x) => ({ ...x, course_id: k.id }))),
      todos: byId(todos),
      courses,
      users: byId(c('users')),
      events: t('student_events'),
      courseEvents: t('course_events'),
      agreements: t('agreements'),
      attendance: t('attendance'),
      grades: t('grades'),
      plans: t('plans'),
      evidences: t('evidences'),
      results: t('results').map((r) => normalizar(r, cat)),
      sections: t('course_sections'),
      suspensiones: ges.data.class_suspensions ?? [],
      config,
      anio: anioEscolar(variables, year, config.find((x) => x.id === 'lcf_calendario')),
      dias: { n: diasDeClases(variables, config) },
    };
  }, [core.data, ges.data, st.data, libro.data, year, info.activeYear, hoy, user]);
  const cursos = useMemo(() => (core.data.courses ?? []).filter((x) => x.status !== 'inactivo').sort(ordenCurso), [core.data.courses]);
  return {
    f: fuentes,
    /** Todos los cursos vigentes, también fuera del alcance: se puede tener a cargo una sección de otro curso. */
    cursos,
    loading: core.loading || ges.loading || st.loading || libro.loading,
    error: core.error ?? ges.error ?? st.error ?? libro.error,
    refresh: () => void Promise.all([core.refresh(), ges.refresh(), st.refresh(), libro.refresh()]),
  };
}
