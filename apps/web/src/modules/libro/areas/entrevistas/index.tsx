/** Área «Entrevistas» del Libro (docs/09): `/libro/entrevistas[/<sección>[/<id>]]`. */
import { ClipboardPlus, Printer } from 'lucide-react';
import { solicitudesDe } from '../../../../lib/libroEntrevistas';
import { can } from '../../../../lib/nav';
import { useApp } from '../../../../ui/context';
import { Page, Status } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import { Solicitudes } from './Acceso';
import { Acuerdos } from './Acuerdos';
import { Agenda } from './Agenda';
import { href, ruta, useDatos } from './datos';
import { FichaEnBlanco, FichaEntrevista, HistorialEstudiante } from './Ficha';
import { Firmadas } from './Firmadas';
import { Jefes } from './Jefes';
import { MetasEntrevistas } from './MetasEntrevistas';
import { PlantillasCorreos } from './PlantillasCorreos';
import { Registrar } from './Registrar';
import { Registro } from './Registro';

export default function Area({ path }: { path: string }) {
  const [, , , seccion = '', id = ''] = path.split('/').map(decodeURIComponent);
  if (seccion === 'registrar') return <Registrar studentId={id} />;
  if (seccion === 'cita') return <Registrar citaId={id} />;
  if (seccion === 'ficha') return <FichaEntrevista id={id} />;
  if (seccion === 'ficha-en-blanco') return <FichaEnBlanco studentId={id} />;
  if (seccion === 'historial') return <HistorialEstudiante studentId={id} />;
  return <Secciones seccion={seccion} id={id} />;
}

function Secciones({ seccion, id }: { seccion: string; id: string }) {
  const { user } = useApp();
  const d = useDatos();
  const pendientes = solicitudesDe(d.events).filter((x) => x.estado === 'pendiente').length;
  const directivo = can(user, 'libro.edit_fichas');
  const tabs = [
    { id: '', label: 'Agenda' },
    { id: 'registro', label: 'Registro' },
    { id: 'jefes', label: 'Profesores jefes' },
    { id: 'firmadas', label: 'Firmadas' },
    { id: 'acuerdos', label: 'Acuerdos' },
    { id: 'solicitudes', label: pendientes ? `Reservadas (${pendientes})` : 'Reservadas' },
    ...(directivo
      ? [
          { id: 'metas', label: 'Metas' },
          { id: 'correos', label: 'Correos' },
        ]
      : []),
  ];
  const tab = tabs.some((t) => t.id === seccion) ? seccion : '';
  return (
    <Page
      title="Entrevistas"
      subtitle="Agenda, registro y acuerdos con apoderados y estudiantes"
      actions={
        <>
          <a className="button-like ghost" href={href('ficha-en-blanco')}>
            <Printer size={16} aria-hidden="true" /> Ficha en blanco
          </a>
          {can(user, 'libro.create_events') ? (
            <a className="button-like" href={href('registrar')}>
              <ClipboardPlus size={16} aria-hidden="true" /> Registrar entrevista
            </a>
          ) : null}
        </>
      }
    >
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <div className="lib-seg ent-tabs" role="tablist" aria-label="Secciones de entrevistas">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === tab} className={t.id === tab ? 'on' : ''} onClick={() => navigate(t.id ? ruta(t.id) : ruta())}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === '' ? <Agenda d={d} /> : null}
      {tab === 'registro' ? <Registro d={d} /> : null}
      {tab === 'jefes' ? <Jefes d={d} courseId={id} /> : null}
      {tab === 'firmadas' ? <Firmadas d={d} /> : null}
      {tab === 'acuerdos' ? <Acuerdos d={d} /> : null}
      {tab === 'solicitudes' ? <Solicitudes d={d} /> : null}
      {tab === 'metas' ? <MetasEntrevistas /> : null}
      {tab === 'correos' ? <PlantillasCorreos /> : null}
    </Page>
  );
}
