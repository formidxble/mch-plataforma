/** Área Asistencia del Libro: planilla mensual, panel, justificaciones, suspensiones y control. */
import { can } from '../../../../lib/nav';
import { useApp } from '../../../../ui/context';
import { navigate } from '../../../../ui/router';
import { Page, Status, Tabs } from '../../ui';
import { useDatos } from './comun';
import { Control } from './Control';
import { Justificaciones } from './Justificaciones';
import { Panel } from './Panel';
import { Planilla } from './Planilla';
import { Suspensiones } from './Suspensiones';

const BASE = '/libro/asistencia';

export default function Area({ path }: { path: string }) {
  const { user } = useApp();
  const d = useDatos();
  const fichas = can(user, 'libro.view_fichas');
  const tabs = [
    { id: 'planilla', label: 'Planilla' },
    { id: 'panel', label: 'Panel' },
    ...(fichas || d.editable ? [{ id: 'justificaciones', label: 'Justificaciones' }] : []),
    ...(fichas ? [{ id: 'suspensiones', label: 'Suspensiones' }] : []),
    { id: 'control', label: 'Control' },
  ];
  const [, , , seg, id] = path.split('/');
  const tab = tabs.some((t) => t.id === seg) ? seg! : d.editable ? 'planilla' : 'panel';
  return (
    <Page title="Asistencia" subtitle={d.editable ? 'Planilla del mes, justificaciones y control del 85 %' : 'Consulta de la asistencia de sus cursos'}>
      <div className="asis-np">
        <Tabs tabs={tabs} value={tab} onChange={(t) => navigate(`${BASE}/${t}`)} />
      </div>
      <Status loading={d.loading} error={d.error} onRetry={() => void d.refresh()} />
      {tab === 'planilla' ? <Planilla d={d} /> : null}
      {tab === 'panel' ? <Panel d={d} studentId={id ? decodeURIComponent(id) : ''} /> : null}
      {tab === 'justificaciones' ? <Justificaciones d={d} /> : null}
      {tab === 'suspensiones' ? <Suspensiones d={d} /> : null}
      {tab === 'control' ? <Control d={d} /> : null}
    </Page>
  );
}
