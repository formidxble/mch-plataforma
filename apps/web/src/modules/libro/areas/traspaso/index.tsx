/**
 * Ficha de traspaso: `/libro/traspaso` (cursos), `/mis`, `/personas`, `/nuevos`, `/plazo`, `/curso/<id>/<año>`,
 * `/nuevo/<id>/<año>` e `/imprimir/<id|todos>/<ficha>`.
 */
import { useMemo, useState } from 'react';
import { nombreLista } from '../../../../lib/libroRegistro';
import { estudiantesDe, fichaTraspaso, filasCurso } from '../../../../lib/libroTraspaso';
import { str, useApp } from '../../../../ui/context';
import { navigate } from '../../../../ui/router';
import { Empty, Page, Status } from '../../ui';
import { ConfigTraspaso } from './ConfigTraspaso';
import { Cursos, Personas } from './Cursos';
import { useDetalle, useFichas, type Fichas } from './datos';
import { Ficha } from './Ficha';
import { Imprimir } from './Imprimir';
import { MisSecciones } from './MisSecciones';
import { FichaNuevo, Nuevos } from './Nuevos';
import { Recibe } from './Recibe';
import './traspaso.css';

const BASE = '/libro/traspaso';

export default function Traspaso({ path }: { path: string }) {
  const { info } = useApp();
  const [, , , vista = '', id = '', extra = ''] = path.split('/').map(decodeURIComponent);
  const [elegido, setElegido] = useState(info.activeYear);
  // El año va en la dirección de cada ficha (en la impresión, dentro de su nombre): así un enlace abre siempre la misma.
  const deFicha = vista === 'imprimir' ? Number(/\d{4}$/.exec(extra)?.[0] ?? NaN) - (extra.startsWith('nuevo_') ? 1 : 0) : Number(extra);
  const anios = [info.activeYear, ...(info.archivedYears ?? [])];
  const year = ['curso', 'nuevo', 'imprimir'].includes(vista) && anios.includes(deFicha) ? deFicha : elegido;
  const t = useFichas(year);
  return <Vista key={year} t={t} vista={vista} id={id} extra={extra} anios={anios} setAnio={setElegido} />;
}

function Vista({ t, vista, id, extra, anios, setAnio }: { t: Fichas; vista: string; id: string; extra: string; anios: number[]; setAnio: (y: number) => void }) {
  const { info, user } = useApp();
  const det = useDetalle(t.year);
  const course = t.todos.find((c) => c.id === id);
  const students = useMemo(() => (vista === 'curso' ? estudiantesDe(det.students, id, t.year, info.activeYear).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b), 'es')) : []), [vista, det.students, id, t.year, info.activeYear]);
  const estado = <Status loading={t.loading || det.loading} error={t.error ?? det.error} onRetry={() => void t.refresh()} />;
  const volver = (to: string) => <a className="button-like ghost" href={`#${to}`}>Volver</a>;

  if (vista === 'curso')
    return (
      <Page title={course ? `Ficha de traspaso · ${str(course.name)}` : 'Ficha de traspaso'} subtitle={`Año ${t.year}`} actions={volver(BASE)}>
        {estado}
        {course ? <Ficha t={t} det={det} course={course} ficha={fichaTraspaso(t.year)} filas={filasCurso(t.filas, id)} students={students} titulo={`Ficha de traspaso ${str(course.name)} ${t.year}`} /> : <Empty>{t.loading ? 'Cargando…' : 'No se encontró el curso.'}</Empty>}
      </Page>
    );
  if (vista === 'nuevo')
    return (
      <Page title={`Curso nuevo ${t.year + 1}`} subtitle={t.nuevos.find((n) => n.course?.id === id)?.nombre ?? ''} actions={volver(`${BASE}/nuevos`)}>
        {estado}
        <FichaNuevo t={t} det={det} courseId={id} />
      </Page>
    );
  if (vista === 'imprimir')
    return (
      <Page title="Imprimir fichas" subtitle="Use «Guardar como PDF» en la ventana de impresión para descargarla." actions={volver(id === 'todos' ? BASE : extra.startsWith('nuevo_') ? `${BASE}/nuevo/${id}/${t.year}` : `${BASE}/curso/${id}/${t.year}`)}>
        {estado}
        <Imprimir t={t} det={det} courseId={id} ficha={extra || fichaTraspaso(t.year)} />
      </Page>
    );

  const verNuevos = t.utp || t.nuevos.length > 0 || user.courses.includes('*');
  const tabs = [
    { id: '', label: 'Cursos' },
    { id: 'mis', label: `Mis secciones${t.mias.some((x) => x.estado !== 'lista') ? ` (${t.mias.filter((x) => x.estado !== 'lista').length})` : ''}` },
    ...(t.utp ? [{ id: 'personas', label: 'Personas' }] : []),
    ...(verNuevos ? [{ id: 'nuevos', label: `Curso nuevo ${t.year + 1}` }] : []),
    ...(t.utp ? [{ id: 'plazo', label: 'Plazo y guías' }] : []),
  ];
  const actual = tabs.some((x) => x.id === vista) ? vista : '';
  return (
    <Page
      title="Ficha de traspaso"
      subtitle={`Lo que el próximo equipo necesita saber de cada curso · ${t.year}`}
      actions={
        anios.length > 1 ? (
          <select aria-label="Año" value={t.year} onChange={(e) => setAnio(Number(e.target.value))}>
            {anios.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        ) : null
      }
    >
      {estado}
      <div className="lib-seg" role="group" aria-label="Vistas de la ficha de traspaso">
        {tabs.map((x) => (
          <button key={x.id} className={x.id === actual ? 'on' : ''} aria-pressed={x.id === actual} onClick={() => navigate(x.id ? `${BASE}/${x.id}` : BASE)}>
            {x.label}
          </button>
        ))}
      </div>
      {actual === '' ? (
        <>
          <Pendientes t={t} />
          <Recibe t={t} det={det} />
          <Cursos t={t} />
        </>
      ) : null}
      {actual === 'mis' ? t.mias.length || !t.loading ? <MisSecciones key={t.mias.length ? 'm' : 'v'} t={t} det={det} /> : <p className="muted">Cargando…</p> : null}
      {actual === 'personas' ? <Personas t={t} /> : null}
      {actual === 'nuevos' ? <Nuevos t={t} det={det} /> : null}
      {actual === 'plazo' ? <ConfigTraspaso /> : null}
    </Page>
  );
}

function Pendientes({ t }: { t: Fichas }) {
  const n = t.mias.filter((x) => x.estado !== 'lista');
  if (!n.length || t.cerrado) return null;
  const vencidas = n.filter((x) => x.vencida).length;
  return (
    <div className={`alert tra-aviso ${vencidas ? 'error' : 'warn'}`}>
      <span>
        Tiene {n.length} {n.length === 1 ? 'sección por completar' : 'secciones por completar'}{vencidas ? `, ${vencidas} con plazo vencido` : ''}.
      </span>
      <a className="lib-btn sm" href={`#${BASE}/mis`}>Completar ahora</a>
    </div>
  );
}
