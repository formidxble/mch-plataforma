import { Empty, Page } from '../ui';

/** Marcador de la rama de integración: no debe quedar ninguno al llegar a `main`. */
export function PorConstruir({ titulo }: { titulo: string }) {
  return (
    <Page title={titulo}>
      <Empty>Esta sección se está construyendo.</Empty>
    </Page>
  );
}
