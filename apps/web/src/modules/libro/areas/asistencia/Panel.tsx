/** Panel de asistencia: resumen del curso y detalle por estudiante, con la línea del 85 %. */
import { ArrowLeft, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Fragment } from 'react';
import { DIAS_POR_DEFECTO, fechasTexto, maximoInasistencias, MINIMO, nombreMes, porEstudiante, resumen, resumenCurso, SITUACION, type Anio, type MesResumen, type Resumen, type Situacion } from '../../../../lib/libroAsistencia';
import { nombreLista } from '../../../../lib/libroRegistro';
import type { Rec } from '../../../../lib/sync';
import { str } from '../../../../ui/context';
import { navigate } from '../../../../ui/router';
import { Card, Empty, Table } from '../../ui';
import { BuscarEstudiante, CursoSelect, pctTexto, SituacionBadge, useCurso, type Datos } from './comun';
import { BarraAsistencia, Columnas, SERIES_ASISTENCIA } from './Grafico';

export function Panel({ d, studentId }: { d: Datos; studentId: string }) {
  if (studentId) return <PanelEstudiante d={d} id={studentId} />;
  return <PanelCurso d={d} />;
}

const puntos = (meses: string[], lista: MesResumen[]) =>
  meses.map((m) => {
    const x = lista.find((y) => y.month === m);
    return { label: nombreMes(m).slice(0, 3), titulo: nombreMes(m), valores: { justificados: x?.justificados ?? 0, suspension: x?.suspension ?? 0, sinJustificar: x?.sinJustificar ?? 0 } };
  });

function PanelCurso({ d }: { d: Datos }) {
  const [curso, setCurso] = useCurso(d.cursos);
  const [filtro, setFiltro] = useState<Situacion | ''>('');
  const [orden, setOrden] = useState<'nombre' | 'asistencia'>('asistencia');
  const students = d.porCurso(curso);
  const porEst = useMemo(() => porEstudiante(d.asistencia), [d.asistencia]);
  const filas = useMemo(() => students.map((x) => ({ x, r: resumen(porEst.get(x.id) ?? [], d.anio) })), [students, porEst, d.anio]);
  const rc = resumenCurso(filas.map((f) => f.r), d.anio);
  const lista = filas.filter((f) => !filtro || f.r.situacion === filtro).sort((a, b) => (orden === 'asistencia' ? a.r.real - b.r.real : 0));
  return (
    <>
      <div className="row wrap filters">
        <CursoSelect cursos={d.cursos} value={curso} onChange={setCurso} />
        <BuscarEstudiante d={d} value="" onChange={(id) => navigate(`/libro/asistencia/panel/${id}`)} label="Ir a un estudiante" />
        {curso ? (
          <button type="button" className="lib-btn" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Imprimir
          </button>
        ) : null}
      </div>
      <NotaTotal anio={d.anio} />
      {!curso ? <PanelColegio d={d} porEst={porEst} abrir={setCurso} /> : null}
      {curso && !students.length ? <Empty>Sin estudiantes en este curso.</Empty> : null}
      {curso && students.length ? (
        <>
          <h2 className="asis-solo-impresion">Asistencia · {str(d.course.get(curso)?.name)}</h2>
          <div className="stats asis-stats">
            <div className="stat">
              <strong>{pctTexto(rc.real)}</strong>
              <span>Asistencia real del curso</span>
            </div>
            <div className="stat">
              <strong>{pctTexto(rc.conJustificados)}</strong>
              <span>Con días justificados</span>
            </div>
            <div className="stat">
              <strong>{rc.porSituacion.riesgo + rc.porSituacion.con_justificados}</strong>
              <span>En riesgo o al límite</span>
            </div>
            <div className="stat">
              <strong>{rc.porSituacion.bajo}</strong>
              <span>Bajo el {MINIMO} %</span>
            </div>
          </div>
          <Card>
            <Columnas titulo="Inasistencias del curso por mes" series={SERIES_ASISTENCIA} puntos={puntos(d.meses, rc.meses)} unidad="inasistencias" />
          </Card>
          <Card
            title={`Estudiantes (${lista.length})`}
            actions={
              <span className="row wrap asis-np">
                <select aria-label="Situación" value={filtro} onChange={(e) => setFiltro(e.target.value as Situacion | '')}>
                  <option value="">Todas las situaciones</option>
                  {Object.entries(SITUACION).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <select aria-label="Orden" value={orden} onChange={(e) => setOrden(e.target.value as 'nombre' | 'asistencia')}>
                  <option value="asistencia">Menor asistencia primero</option>
                  <option value="nombre">Por apellido</option>
                </select>
              </span>
            }
          >
            <Table
              empty="Nadie en esta situación."
              head={['Estudiante', 'Asistencia', '', 'Inasist.', 'Justif.', 'Susp.', 'Atrasos', d.cerrado ? 'Margen' : 'Puede faltar', 'Situación']}
              rows={lista.map(({ x, r }) => [
                <a href={`#/libro/asistencia/panel/${encodeURIComponent(x.id)}`}>{nombreLista(x)}</a>,
                <span className="asis-nowrap">
                  {pctTexto(r.real)}
                  {r.justificados ? <small className="muted block">{pctTexto(r.conJustificados)} con justif.</small> : null}
                </span>,
                <BarraAsistencia real={r.real} conJustificados={r.conJustificados} />,
                r.ausentes,
                r.justificados || '',
                r.suspension || '',
                r.atrasos || '',
                <PuedeFaltar r={r} />,
                <SituacionBadge r={r} />,
              ])}
            />
          </Card>
        </>
      ) : null}
    </>
  );
}

function PanelColegio({ d, porEst, abrir }: { d: Datos; porEst: Map<string, Rec[]>; abrir: (id: string) => void }) {
  const filas = useMemo(() => d.cursos.map((c) => ({ c, r: resumenCurso(d.porCurso(c.id).map((x) => resumen(porEst.get(x.id) ?? [], d.anio)), d.anio) })).filter((f) => f.r.estudiantes), [d, porEst]);
  return (
    <Card title="Cursos">
      <Table
        empty="Sin cursos con estudiantes."
        head={['Curso', 'Asistencia', '', 'Con justificados', 'En riesgo o al límite', `Bajo el ${MINIMO} %`]}
        rows={filas.map(({ c, r }) => [
          <button type="button" className="link" onClick={() => abrir(c.id)}>
            {str(c.name)}
          </button>,
          pctTexto(r.real),
          <BarraAsistencia real={r.real} conJustificados={r.conJustificados} />,
          pctTexto(r.conJustificados),
          r.porSituacion.riesgo + r.porSituacion.con_justificados || '',
          r.porSituacion.bajo || '',
        ])}
      />
    </Card>
  );
}

function NotaTotal({ anio }: { anio: Anio }) {
  return (
    <p className="muted small">
      Porcentajes sobre {anio.total} días de clases del año{anio.definido ? '' : ` (valor por defecto, ${DIAS_POR_DEFECTO}; se define en Control)`}. Se puede faltar hasta {maximoInasistencias(anio.total)} días. La línea marca el {MINIMO} %.
    </p>
  );
}

const PuedeFaltar = ({ r }: { r: Resumen }) => (r.puedeFaltar >= 0 ? <>{r.puedeFaltar === 1 ? '1 día' : `${r.puedeFaltar} días`}</> : <span className="muted">Excede en {-r.puedeFaltar}</span>);

/** Detalle de un estudiante; se usa en el panel y como pestaña de su ficha. */
export function DetalleEstudiante({ registros, anio, meses, cerrado }: { registros: Rec[]; anio: Anio; meses: string[]; cerrado: boolean }) {
  const r = useMemo(() => resumen(registros, anio), [registros, anio]);
  return (
    <>
      <div className="stats asis-stats">
        <div className="stat">
          <strong>{pctTexto(r.real)}</strong>
          <span>Asistencia real</span>
        </div>
        <div className="stat">
          <strong>{pctTexto(r.conJustificados)}</strong>
          <span>Con días justificados</span>
        </div>
        <div className="stat">
          <strong>{r.puedeFaltar >= 0 ? r.puedeFaltar : 0}</strong>
          <span>{r.puedeFaltar >= 0 ? (cerrado ? 'Días de margen sobre el mínimo' : 'Días que aún puede faltar') : `Excede el máximo en ${-r.puedeFaltar} días`}</span>
        </div>
        <div className="stat">
          <strong>{r.ausentes}</strong>
          <span>
            Inasistencias{r.justificados ? ` · ${r.justificados} justificadas` : ''}
            {r.suspension ? ` · ${r.suspension} por suspensión` : ''}
          </span>
        </div>
      </div>
      <Card>
        <p className="row between">
          <SituacionBadge r={r} />
          <span className="muted small">{SITUACION[r.situacion].ayuda}</span>
        </p>
        <BarraAsistencia real={r.real} conJustificados={r.conJustificados} />
        <p className="muted small asis-pie-barra">Sobre {anio.total} días de clases del año · la línea marca el {MINIMO} %</p>
        <Columnas titulo="Inasistencias por mes" series={SERIES_ASISTENCIA} puntos={puntos(meses, r.meses)} unidad="inasistencias" />
      </Card>
      <Card title="Detalle por mes">
        <Table
          empty="Sin inasistencias ni atrasos registrados."
          head={['Mes', 'Inasist.', 'Justif.', 'Susp.', 'Atrasos', 'Días']}
          rows={r.meses
            .filter((m) => m.ausentes || m.atrasos)
            .map((m) => [nombreMes(m.month), m.ausentes, m.justificados || '', m.suspension || '', m.atrasos || '', <DiasDelMes m={m} />])}
        />
      </Card>
    </>
  );
}

function DiasDelMes({ m }: { m: MesResumen }) {
  const f = (l: MesResumen['dias']) => fechasTexto(l.map((x) => `${m.month}-${x.d}`));
  const partes = (
    [
      ['Sin justificar', m.dias.filter((x) => x.st === 'A' && !x.susp)],
      ['Justificados', m.dias.filter((x) => x.st === 'J')],
      ['Suspensión', m.dias.filter((x) => x.susp)],
      ['Atrasos', m.dias.filter((x) => x.st === 'T')],
    ] as const
  ).filter(([, l]) => l.length);
  return (
    <span className="small">
      {partes.map(([k, l], i) => (
        <Fragment key={k}>
          {i ? <br /> : null}
          {k}: {f([...l])}
        </Fragment>
      ))}
      {m.excedente.length ? <span className="muted block">La planilla anterior también marcaba el {f(m.excedente.map((d) => ({ d, st: 'A', susp: false, note: '' })))}: no cabe en el total registrado</span> : null}
      {m.sinFecha ? (
        <span className="muted block">
          {m.sinFecha} {m.sinFecha === 1 ? 'inasistencia' : 'inasistencias'} sin fecha
        </span>
      ) : null}
    </span>
  );
}

function PanelEstudiante({ d, id }: { d: Datos; id: string }) {
  const x = d.estudiantes.find((e) => e.id === id);
  const registros = useMemo(() => d.asistencia.filter((r) => r.student_id === id), [d.asistencia, id]);
  if (!x) return d.loading ? <p className="muted">Cargando…</p> : <Empty>No se encontró el estudiante o no está en sus cursos.</Empty>;
  return (
    <>
      <div className="row wrap between">
        <h2 className="asis-titulo">
          {nombreLista(x)} <span className="muted">· {str(d.course.get(str(x.course_id))?.name)}</span>
        </h2>
        <span className="row wrap asis-np">
          <a className="lib-btn" href="#/libro/asistencia/panel">
            <ArrowLeft size={16} aria-hidden="true" /> Curso
          </a>
          <button type="button" className="lib-btn" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Imprimir
          </button>
        </span>
      </div>
      <DetalleEstudiante registros={registros} anio={d.anio} meses={d.meses} cerrado={d.cerrado} />
    </>
  );
}
