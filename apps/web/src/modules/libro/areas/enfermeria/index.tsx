/** Área Enfermería del Libro: atenciones, accidentes escolares con su declaración y estadísticas. */
import { verAtenciones } from '../../../../lib/libroEnfermeria';
import { useApp } from '../../../../ui/context';
import { navigate } from '../../../../ui/router';
import { Page, Status, Tabs } from '../../ui';
import { Accidentes } from './Accidentes';
import { Atenciones } from './Atenciones';
import { useDatosEnf } from './comun';
import { Estadisticas } from './Estadisticas';
import { Seguro } from './Seguro';

const BASE = '/libro/enfermeria';

export default function Area({ path }: { path: string }) {
  const { user } = useApp();
  const d = useDatosEnf();
  const detalle = verAtenciones(user);
  const tabs = [
    ...(detalle
      ? [
          { id: 'atenciones', label: 'Atenciones' },
          { id: 'accidentes', label: 'Accidentes' },
        ]
      : []),
    { id: 'estadisticas', label: 'Estadísticas' },
  ];
  const [, , , seg, id] = path.split('/');
  const seguro = detalle && seg === 'seguro' && id ? decodeURIComponent(id) : '';
  const tab = tabs.some((t) => t.id === seg) ? seg! : tabs[0]!.id;
  return (
    <Page title={seguro ? 'Seguro escolar' : 'Enfermería'} subtitle={seguro ? 'Declaración de accidente escolar para imprimir y firmar' : 'Atenciones, accidentes escolares y estadísticas'}>
      {seguro ? null : (
        <div className="asis-np">
          <Tabs tabs={tabs} value={tab} onChange={(t) => navigate(t === 'atenciones' ? BASE : `${BASE}/${t}`)} />
        </div>
      )}
      <Status loading={d.loading} error={d.error} onRetry={() => void d.refresh()} />
      {seguro ? <Seguro key={seguro} d={d} id={seguro} /> : null}
      {!seguro && tab === 'atenciones' ? <Atenciones d={d} /> : null}
      {!seguro && tab === 'accidentes' ? <Accidentes d={d} /> : null}
      {!seguro && tab === 'estadisticas' ? <Estadisticas d={d} /> : null}
    </Page>
  );
}
