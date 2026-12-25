/** Riesgos del curso: `/libro/riesgos` (todos los cursos), `/curso/<id>/<año>` e `/imprimir/<id|todos>/<año>`. */
import { useMemo, useState } from 'react';
import { AMBITO, fichaRiesgos, NIVEL, nivelGeneral, resumenRiesgos, riesgosDe, type Ambito } from '../../../../lib/libroRiesgos';
import { fechaCorta } from '../../../../lib/libroRegistro';
import { estudiantesDe, filasCurso, filasDe } from '../../../../lib/libroTraspaso';
import type { Rec } from '../../../../lib/sync';
import { byId, str, useApp } from '../../../../ui/context';
import { PrintDoc } from '../../../gestion/PrintDoc';
import { Badge, Empty, Page, Status } from '../../ui';
import { useDetalle, useFichas } from '../traspaso/datos';
import { Leer, RiesgosCurso } from './Curso';
import '../traspaso/traspaso.css';

const BASE = '/libro/riesgos';

export default function Riesgos({ path }: { path: string }) {
  const { info } = useApp();
  const [, , , vista = '', id = '', extra = ''] = path.split('/').map(decodeURIComponent);
  const anios = [info.activeYear, ...(info.archivedYears ?? [])];
  const [elegido, setElegido] = useState(info.activeYear);
  const year = vista && anios.includes(Number(extra)) ? Number(extra) : elegido;
  const t = useFichas(year);
  const det = useDetalle(year);
  const [solo, setSolo] = useState('');
  const todas = useMemo(() => filasDe(t.rows, fichaRiesgos(year)), [t.rows, year]);
  const acuerdos = useMemo(() => byId(det.agreements), [det.agreements]);
  const course = t.todos.find((c) => c.id === id);
  const students = useMemo(() => estudiantesDe(det.students, id, year, info.activeYear), [det.students, id, year, info.activeYear]);
  const estado = <Status loading={t.loading || det.loading} error={t.error ?? det.error} onRetry={() => void t.refresh()} />;

  if (vista === 'curso')
    return (
      <Page
        title={course ? `Riesgos · ${str(course.name)}` : 'Riesgos del curso'}
        subtitle={`Año ${year}${t.cerrado ? ' (cerrado: solo consulta)' : ''}`}
        actions={
          <>
            <a className="button-like ghost" href={`#${BASE}`}>Volver</a>
            <a className="button-like ghost" href={`#${BASE}/imprimir/${id}/${year}`}>Imprimir</a>
          </>
        }
      >
        {estado}
        <div className="tra-lista">{course ? <RiesgosCurso key={`${id}${year}`} t={t} det={det} course={course} students={students} filas={filasCurso(todas, id)} /> : <Empty>{t.loading ? 'Cargando…' : 'No se encontró el curso.'}</Empty>}</div>
      </Page>
    );
  if (vista === 'imprimir') {
    const list = t.courses.filter((c) => (id === 'todos' ? todas.has(c.id) : c.id === id));
    return (
      <Page
        title="Imprimir riesgos"
        actions={
          <>
            <a className="button-like ghost" href={`#${id === 'todos' ? BASE : `${BASE}/curso/${id}/${year}`}`}>Volver</a>
            <button disabled={!list.length} onClick={() => window.print()}>Imprimir</button>
          </>
        }
      >
        {estado}
        {list.length === 0 ? <Empty>{t.loading ? 'Cargando…' : 'No hay cursos con riesgos registrados.'}</Empty> : null}
        {list.map((c) => <Hoja key={c.id} course={c} year={year} filas={filasCurso(todas, c.id)} acuerdos={acuerdos} nombre={t.nombre} />)}
      </Page>
    );
  }
  const list = t.courses.map((c) => resumenRiesgos(c, todas, acuerdos)).filter((r) => (solo === 'sin' ? !r.revisado : solo ? r.nivel === solo : true));
  return (
    <Page
      title="Riesgos del curso"
      subtitle={`Riesgos académicos y de convivencia con sus medidas · ${year}`}
      actions={
        <>
          {anios.length > 1 ? (
            <select aria-label="Año" value={year} onChange={(e) => setElegido(Number(e.target.value))}>
              {anios.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          ) : null}
          <a className="button-like ghost" href={`#${BASE}/imprimir/todos/${year}`}>Imprimir todos</a>
        </>
      }
    >
      {estado}
      <div className="lib-filtros">
        <select aria-label="Filtrar cursos" value={solo} onChange={(e) => setSolo(e.target.value)}>
          <option value="">Todos los cursos</option>
          <option value="alto">Nivel alto</option>
          <option value="medio">Nivel medio</option>
          <option value="bajo">Nivel bajo</option>
          <option value="sin">Sin revisar</option>
        </select>
      </div>
      {list.length === 0 ? <Empty>{t.loading ? 'Cargando…' : 'No hay cursos para mostrar.'}</Empty> : null}
      <ul className="tra-cursos">
        {list.map((r) => (
          <li key={r.course.id} className="lib-card">
            <a href={`#${BASE}/curso/${r.course.id}/${year}`}>
              <strong>{str(r.course.name)}</strong>
              <span className="muted small">{r.revisado ? `Revisado el ${fechaCorta(r.revisado)}` : 'Sin revisar'}</span>
            </a>
            <span className="tra-etq">{r.nivel ? <Badge tone={NIVEL[r.nivel].tone}>Nivel {NIVEL[r.nivel].label.toLowerCase()}</Badge> : <Badge>Sin riesgos</Badge>}{r.altos ? <Badge tone="danger">{r.altos} de nivel alto</Badge> : null}</span>
            <span className="muted small">
              Académicos: {r.academicos} · Convivencia: {r.convivencia} · Medidas: {r.medidas}{r.pendientes ? ` (${r.pendientes} con acuerdo pendiente)` : ''}
            </span>
          </li>
        ))}
      </ul>
    </Page>
  );
}

function Hoja({ course, year, filas, acuerdos, nombre }: { course: Rec; year: number; filas: ReadonlyMap<string, Rec>; acuerdos: Map<string, Rec>; nombre: (id: string) => string }) {
  const n = nivelGeneral(filas);
  return (
    <div className="tra-hoja">
      <PrintDoc title={`Riesgos del curso · ${str(course.name)}`} subtitle={`Año ${year}`} right={n ? `Nivel ${NIVEL[n].label.toLowerCase()}` : ''}>
        {str(filas.get('sintesis')?.texto) ? <p className="tra-texto">{str(filas.get('sintesis')?.texto)}</p> : null}
        {(Object.keys(AMBITO) as Ambito[]).map((k) => {
          const l = riesgosDe(filas.get(k));
          return (
            <section key={k} className="tra-doc-g">
              <h3>{k === 'academico' ? 'Riesgos académicos' : 'Riesgos de convivencia'}</h3>
              {l.length ? l.map((r) => <Leer key={r.id} r={r} acuerdos={acuerdos} nombre={nombre} />) : <p className="muted">Sin riesgos registrados.</p>}
            </section>
          );
        })}
      </PrintDoc>
    </div>
  );
}
