/** Resultados DIA en Material: la misma vista del Libro, para quien puede ver los resultados de sus cursos. */
import { can } from '../../lib/nav';
import { useApp } from '../../ui/context';
import { Empty, Page } from '../../ui/kit';
import { Resultados } from '../libro/areas/resultados';

export function ResultadosDia() {
  const { user } = useApp();
  if (can(user, 'libro.view_fichas')) return <Resultados tipo="dia" />;
  return (
    <Page title="Resultados DIA" subtitle="Diagnóstico Integral de Aprendizajes">
      <Empty>Los resultados de los cursos los ven quienes tienen acceso a las fichas del Libro. Si los necesita, pídalo a administración.</Empty>
    </Page>
  );
}
