/** Pantallas de Mantenimiento (planificación del año siguiente), con carga diferida. */
import { Asignacion } from './Asignacion';
import { CursosSedes } from './CursosSedes';
import { Pie } from './Pie';
import { Resumen } from './Resumen';
import './mantenimiento.css';

export const MANT_SCREENS = ['resumen', 'asignacion', 'pie', 'cursos'] as const;

export default function Mantenimiento({ path }: { path: string }) {
  const screen = path.replace(/^\/mantenimiento\//, '');
  if (screen === 'asignacion') return <Asignacion />;
  if (screen === 'pie') return <Pie />;
  if (screen === 'cursos') return <CursosSedes />;
  return <Resumen />;
}
