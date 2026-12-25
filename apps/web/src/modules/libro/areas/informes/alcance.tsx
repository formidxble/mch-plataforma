import type { Alcance } from '../../../../lib/libroInformes';
import { navFor } from '../../../../lib/nav';
import type { SessionUser } from '../../../../lib/session';
import type { Rec } from '../../../../lib/sync';
import { str } from '../../../../ui/context';
import { Select } from '../../ui';

/** Alcance del informe: todos, un ciclo o un curso. Lo comparten los informes y las presentaciones. */
export function cursosDe(courses: Rec[], alcance: Alcance, ciclo: string, curso: string): { ids: string[]; texto: string; ciclo: string; curso: string } {
  const ciclos = [...new Set(courses.map((c) => str(c.ciclo)).filter(Boolean))];
  const k = ciclos.includes(ciclo) ? ciclo : (ciclos[0] ?? '');
  const c = courses.find((x) => x.id === curso) ?? courses[0];
  if (alcance === 'ciclo') return { ids: courses.filter((x) => str(x.ciclo) === k).map((x) => x.id), texto: k, ciclo: k, curso: c?.id ?? '' };
  if (alcance === 'curso') return { ids: c ? [c.id] : [], texto: str(c?.name), ciclo: k, curso: c?.id ?? '' };
  return { ids: courses.map((x) => x.id), texto: 'Todos los cursos', ciclo: k, curso: c?.id ?? '' };
}
export function ElegirCursos({ courses, alcance, ciclo, curso, onCiclo, onCurso }: { courses: Rec[]; alcance: Alcance; ciclo: string; curso: string; onCiclo: (v: string) => void; onCurso: (v: string) => void }) {
  if (alcance === 'ciclo') return <Select label="Ciclo" value={ciclo} onChange={onCiclo} options={[...new Set(courses.map((c) => str(c.ciclo)).filter(Boolean))].map((x) => ({ value: x, label: x }))} />;
  if (alcance === 'curso') return <Select label="Curso" value={curso} onChange={onCurso} options={courses.map((c) => ({ value: c.id, label: str(c.name) }))} />;
  return null;
}

/** ¿El perfil tiene en su menú el área de esta ruta? Así no se ofrecen enlaces que no podría abrir. */
export function puedeAbrir(u: SessionUser, ruta: string): boolean {
  if (ruta.startsWith('/estudiantes/') || ruta.startsWith('/cursos/')) return true;
  return navFor(u).some((i) => i.path !== '/libro' && (ruta === i.path || ruta.startsWith(`${i.path}/`)));
}
