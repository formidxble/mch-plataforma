/**
 * Plantillas y configuración del Libro (`libro.edit_fichas`), sobre `libro_config`.
 *
 * Para el integrador: aquí se agregan las pestañas de otras áreas, una línea por pestaña en `PESTANAS`:
 *   { id: 'correos', label: 'Plantillas de correos', Component: lazy(() => import('../entrevistas/PlantillasCorreos')) },
 *   { id: 'metas', label: 'Metas de entrevistas', Component: lazy(() => import('../entrevistas/MetasEntrevistas')) },
 *   { id: 'traspaso', label: 'Ficha de traspaso', Component: lazy(() => import('../traspaso/ConfigTraspaso')) },
 * (`lazy` de react; la vista ya está dentro de `Suspense`). Cada una se dibuja en su propia tarjeta y no recibe
 * propiedades obligatorias; las propias reciben `{ base }`.
 */
import { Suspense, type ComponentType } from 'react';
import { configDe, type ClaveConfig } from '../../../../lib/libroConfig';
import { can } from '../../../../lib/nav';
import { useApp } from '../../../../ui/context';
import { Empty, Page, Status } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import { Pestanas, useBase, type Base } from '../cartas/comun';
import { Firmantes } from './Firmantes';
import { Normativas } from './Normativas';
import { PlantillasCartas } from './PlantillasCartas';
import { Variables } from './Variables';

const PESTANAS: { id: string; label: string; Component: ComponentType<{ base: Base }>; clave?: ClaveConfig }[] = [
  { id: 'cartas', label: 'Plantillas de cartas', Component: PlantillasCartas },
  { id: 'firmantes', label: 'Firmantes', Component: Firmantes, clave: 'firmantes' },
  { id: 'normativas', label: 'Normativas', Component: Normativas },
  { id: 'variables', label: 'Variables del Libro', Component: Variables, clave: 'variables' },
];

export default function Configuracion({ path }: { path: string }) {
  const { user } = useApp();
  const base = useBase();
  if (!can(user, 'libro.edit_fichas'))
    return (
      <Page title="Plantillas y configuración">
        <Empty>Esta sección es de UTP y administración.</Empty>
      </Page>
    );
  const p = PESTANAS.find((x) => x.id === path.split('/')[3]) ?? PESTANAS[0]!;
  return (
    <Page title="Plantillas y configuración" subtitle="Lo que el Libro usa para cartas, firmas, planes y avisos">
      <Status loading={base.loading} error={base.error} onRetry={base.refresh} />
      <Pestanas label="Secciones de configuración" tabs={PESTANAS} value={p.id} onChange={(id) => navigate(`/libro/configuracion/${id}`)} />
      {/* `clave`: el formulario se vuelve a montar si otra persona guardó, para no pisar su cambio. */}
      {base.configLista ? (
        <Suspense fallback={<p className="muted">Cargando…</p>}>
          <p.Component key={p.clave ? configDe(base.config, p.clave)?.rev : p.id} base={base} />
        </Suspense>
      ) : null}
    </Page>
  );
}
