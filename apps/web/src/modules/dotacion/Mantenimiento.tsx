/** Pantallas de Mantenimiento (planificación del año siguiente), con carga diferida. */
import { Asignacion } from './Asignacion';
import { CursosSedes } from './CursosSedes';
import { Entrega } from './Entrega';
import { HorarioDocente } from './HorarioDocente';
import { NoLectivas } from './NoLectivas';
import { Pie } from './Pie';
import { Resumen } from './Resumen';
import './mantenimiento.css';

export const MANT_SCREENS = ['resumen', 'asignacion', 'pie', 'cursos', 'no-lectivas', 'horario-docente', 'entrega'] as const;

export default function Mantenimiento({ path }: { path: string }) {
  const screen = path.replace(/^\/mantenimiento\//, '');
  if (screen === 'asignacion') return <Asignacion />;
  if (screen === 'pie') return <Pie />;
  if (screen === 'cursos') return <CursosSedes />;
  if (screen === 'no-lectivas') return <NoLectivas />;
  if (screen === 'horario-docente') return <HorarioDocente />;
  if (screen === 'entrega') return <Entrega />;
  return <Resumen />;
}
