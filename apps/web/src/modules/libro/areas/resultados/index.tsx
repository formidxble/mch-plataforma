/**
 * Resultados (`/libro/resultados[/<tipo>[/<curso>]]`): DIA, condiciones para la formación integral, dominio lector y Prebásica.
 * Primero el resumen de todos los cursos; al abrir uno, su detalle, evolución, conclusiones e informe.
 */
import { Check, ClipboardPen, FileUp, Printer } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { esBasica, esPrebasica } from '../../../../lib/libroPlanillas';
import { apoyoDia, ASIGNATURAS_DIA, conclusionesDe, ejesDe, filasDe, media, periodoLabel, periodosDe, porPeriodo, resumenLector, TIPOS, type Periodo, type Tipo } from '../../../../lib/libroResultados';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Empty, Page, Status } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import '../../libro.css';
import { Cambio, Conclusiones, Eliminar, Informe, Kpis, Logro, Seg, useDatos, type Datos } from './comun';
import { DetalleCondiciones, DetalleDia, DetalleLector } from './Dia';
import { Importar, type Abrir } from './Importar';
import { DetallePrebasica, NuevaPrebasica } from './Prebasica';
import './resultados.css';

const esTipo = (t: string | undefined): t is Tipo => TIPOS.some((x) => x.id === t);
/** El DIA y las condiciones se aplican desde 2° básico, pero el colegio puede cargar otros niveles: se muestran todos. */
const cursosDe = (d: Datos, tipo: Tipo) => d.courses.filter((c) => (tipo === 'prebasica' ? esPrebasica(c) : tipo === 'lector' ? esBasica(c) : !esPrebasica(c)) || d.results.some((r) => r.kind === tipo && r.course_id === c.id));

export default function Area({ path }: { path: string }) {
  const [, , , tipo, curso] = path.split('/');
  return <Resultados tipo={esTipo(tipo) ? tipo : 'dia'} courseId={curso ? decodeURIComponent(curso) : ''} />;
}

export function Resultados({ tipo, courseId = '' }: { tipo: Tipo; courseId?: string }) {
  const { info } = useApp();
  const [year, setYear] = useState(info.activeYear);
  const d = useDatos(year);
  const [asignatura, setAsignatura] = useState('');
  const [abrir, setAbrir] = useState<Abrir | null>(null);
  const course = d.courses.find((c) => c.id === courseId);
  const t = TIPOS.find((x) => x.id === tipo)!;
  const years = [...new Set([info.activeYear, ...(info.archivedYears ?? [])])].sort((a, b) => b - a);
  const elegirYear = years.length > 1 ? (
    <select aria-label="Año" value={year} onChange={(e) => setYear(Number(e.target.value))}>
      {years.map((y) => (
        <option key={y} value={y}>
          {y}
        </option>
      ))}
    </select>
  ) : null;
  const comun = (
    <>
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      {d.soloLectura ? <p className="alert info">Año {year}: solo consulta.</p> : null}
      {abrir ? <Importar abrir={abrir} d={d} onClose={() => setAbrir(null)} /> : null}
    </>
  );
  if (courseId) {
    return (
      <Page
        title={course ? str(course.name) : 'Resultados'}
        subtitle={`${t.largo} · ${year}`}
        actions={
          <>
            {elegirYear}
            <a className="lib-btn" href={`#/libro/resultados/${tipo}`}>
              Todos los cursos
            </a>
          </>
        }
      >
        {comun}
        {course ? <DelCurso key={tipo} d={d} course={course} tipo={tipo} inicial={asignatura} abrir={setAbrir} /> : d.loading ? null : <Empty>Este curso no existe o no está entre los suyos.</Empty>}
      </Page>
    );
  }
  return (
    <Page
      title={tipo === 'dia' ? 'Resultados DIA' : t.largo}
      subtitle={`Resumen de todos sus cursos · ${year}`}
      actions={
        <>
          {elegirYear}
          {d.puedeCargar ? (
            <button className="lib-primary" onClick={() => setAbrir({ modo: 'planilla', tipo })}>
              <FileUp size={17} aria-hidden="true" /> Cargar planilla
            </button>
          ) : null}
        </>
      }
    >
      {comun}
      <Seg label="Tipo de resultado" tabs={TIPOS} value={tipo} onChange={(x) => navigate(`/libro/resultados/${x}`)} />
      <Resumen d={d} tipo={tipo} asignatura={asignatura} setAsignatura={setAsignatura} />
    </Page>
  );
}

const valor = (r: Rec): number | null => (r.kind === 'lector' ? resumenLector(r).ppm : media(ejesDe(r).map((e) => e.logro)));

function Resumen({ d, tipo, asignatura, setAsignatura }: { d: Datos; tipo: Tipo; asignatura: string; setAsignatura: (a: string) => void }) {
  const deTipo = d.results.filter((r) => r.kind === tipo);
  const asignaturas = [...new Set([...ASIGNATURAS_DIA, ...deTipo.map((r) => str(r.asignatura))])].filter((a) => deTipo.some((r) => str(r.asignatura) === a));
  const asig = tipo !== 'dia' ? '' : asignaturas.includes(asignatura) ? asignatura : (asignaturas[0] ?? '');
  const lista = deTipo.filter((r) => tipo !== 'dia' || str(r.asignatura) === asig);
  const cursos = cursosDe(d, tipo);
  const periodos = periodosDe(tipo);
  const filas = cursos.map((c) => {
    const serie = lista.filter((r) => r.course_id === c.id).sort(porPeriodo);
    return { c, serie, ultimo: serie.at(-1) };
  });
  const con = filas.filter((f) => f.ultimo);
  const apoyo = (r: Rec | undefined): number | null => (!r ? null : tipo === 'lector' ? resumenLector(r).apoyo.length : tipo === 'dia' && filasDe(r).length ? apoyoDia(r).length : null);
  const totalApoyo = con.map((f) => apoyo(f.ultimo)).filter((n): n is number => n !== null);
  const conApoyo = tipo === 'dia' || tipo === 'lector';
  return (
    <>
      {tipo === 'dia' || tipo === 'condiciones' ? <p className="muted">{tipo === 'dia' ? 'Orienta la planificación: no se usa para calificar ni para comparar cursos.' : 'Solo resultados del curso completo; nunca respuestas de una persona.'}</p> : null}
      {asignaturas.length > 1 && tipo === 'dia' ? <Seg label="Asignatura" tabs={asignaturas.map((a) => ({ id: a, label: a }))} value={asig} onChange={setAsignatura} /> : null}
      <Kpis
        items={[
          ['Cursos con resultado', `${con.length} de ${cursos.length}`],
          ...(conApoyo ? ([['Requieren apoyo', totalApoyo.length ? totalApoyo.reduce((a, b) => a + b, 0) : '—', 'Última medición de cada curso']] as [string, ReactNode, string][]) : []),
          ['Con conclusiones', con.filter((f) => Object.keys(conclusionesDe(f.ultimo!)).length).length, 'Última medición de cada curso'],
        ]}
      />
      {!d.loading && !lista.length ? <Empty>Aún no hay resultados cargados en {d.year}.{d.puedeCargar ? ' Use «Cargar planilla» o abra un curso para ingresarlos a mano.' : ''}</Empty> : null}
      <div className="lib-card nopad res-scroll">
        <table className="lib-t res-izq">
          <thead>
            <tr>
              <th>Curso</th>
              {periodos.map((p) => (
                <th key={p}>
                  {periodoLabel(tipo, p)}
                  {tipo === 'lector' ? <small> (ppm)</small> : null}
                </th>
              ))}
              <th>Cambio</th>
              {conApoyo ? <th>Requieren apoyo</th> : null}
              {tipo === 'condiciones' ? <th>Dimensión más baja</th> : null}
              <th>Conclusiones</th>
            </tr>
          </thead>
          <tbody>
            {filas.map(({ c, serie, ultimo }) => {
              const vals = serie.map(valor).filter((v): v is number => v !== null);
              const baja = tipo === 'condiciones' && ultimo ? ejesDe(ultimo).sort((a, b) => a.logro - b.logro)[0] : undefined;
              const n = apoyo(ultimo);
              return (
                <tr key={c.id}>
                  <td className="nom">
                    <a href={`#/libro/resultados/${tipo}/${encodeURIComponent(c.id)}`}>{str(c.name)}</a>
                  </td>
                  {periodos.map((p) => {
                    const r = serie.find((x) => x.periodo === p);
                    const v = r ? valor(r) : null;
                    return <td key={p}>{tipo === 'lector' ? (v === null ? <span className="muted">—</span> : Math.round(v)) : <Logro n={v} tipo={tipo} />}</td>;
                  })}
                  <td>
                    <Cambio n={vals.length > 1 ? vals.at(-1)! - vals[0]! : null} unidad={tipo === 'lector' ? 'palabras por minuto' : 'puntos'} />
                  </td>
                  {conApoyo ? <td>{n ?? <span className="muted">—</span>}</td> : null}
                  {tipo === 'condiciones' ? <td>{baja?.nombre ?? <span className="muted">—</span>}</td> : null}
                  <td>{ultimo && Object.keys(conclusionesDe(ultimo)).length ? <Check size={16} aria-label="Con conclusiones" className="res-ok" /> : <span className="muted">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Detalle de un tipo de resultado en un curso (también dentro de la ficha del curso). */
export function DelCurso({ d, course, tipo, inicial = '', abrir }: { d: Datos; course: Rec; tipo: Tipo; inicial?: string; abrir: (a: Abrir) => void }) {
  const [asignatura, setAsignatura] = useState(inicial);
  const [periodo, setPeriodo] = useState('');
  const [nueva, setNueva] = useState(false);
  const todos = d.results.filter((r) => r.kind === tipo && r.course_id === course.id);
  const asignaturas = [...new Set([...ASIGNATURAS_DIA, ...todos.map((r) => str(r.asignatura))])].filter((a) => todos.some((r) => str(r.asignatura) === a));
  const asig = tipo !== 'dia' ? '' : asignaturas.includes(asignatura) ? asignatura : (asignaturas[0] ?? '');
  const serie = todos.filter((r) => tipo !== 'dia' || str(r.asignatura) === asig).sort(porPeriodo);
  const r = serie.find((x) => x.periodo === periodo) ?? serie.at(-1);
  const libre = periodosDe(tipo).find((p) => !serie.some((x) => x.periodo === p));
  const base = { tipo, courseId: course.id, ...(asig ? { asignatura: asig } : {}), ...(libre ? { periodo: libre as Periodo } : {}) };
  return (
    <div className="res-curso">
      <div className="lib-filtros">
        {asignaturas.length ? tipo === 'dia' ? <Seg label="Asignatura" tabs={asignaturas.map((a) => ({ id: a, label: a }))} value={asig} onChange={setAsignatura} /> : null : null}
        {serie.length ? <Seg label="Período" tabs={serie.map((x) => ({ id: str(x.periodo), label: periodoLabel(tipo, x.periodo) }))} value={str(r?.periodo)} onChange={setPeriodo} /> : null}
        <span className="res-acciones">
          {d.puedeCargar ? (
            <>
              <button className="lib-btn sm" onClick={() => abrir({ modo: 'planilla', ...base })}>
                <FileUp size={15} aria-hidden="true" /> Cargar planilla
              </button>
              <button className="lib-btn sm" onClick={() => (tipo === 'prebasica' ? setNueva(true) : abrir({ modo: 'mano', ...base }))}>
                <ClipboardPen size={15} aria-hidden="true" /> Ingresar a mano
              </button>
            </>
          ) : null}
          {r && d.puedeEditar(r) && tipo !== 'prebasica' ? (
            <button className="lib-btn sm" onClick={() => abrir({ modo: 'editar', tipo, actual: r })}>
              Corregir datos
            </button>
          ) : null}
          {r ? <Eliminar d={d} r={r} /> : null}
          {r ? (
            <button className="lib-btn sm" onClick={() => window.print()}>
              <Printer size={15} aria-hidden="true" /> Imprimir
            </button>
          ) : null}
        </span>
      </div>
      {nueva ? <NuevaPrebasica d={d} courseId={course.id} onClose={() => setNueva(false)} /> : null}
      {!r ? (
        d.loading ? null : (
          <div className="lib-card">
            <p className="lib-vacio">
              Sin resultados de {TIPOS.find((x) => x.id === tipo)!.largo.replace(/^Resultados /, '')} en {d.year}.
            </p>
          </div>
        )
      ) : (
        <>
          {tipo === 'dia' ? <DetalleDia d={d} r={r} serie={serie} /> : tipo === 'condiciones' ? <DetalleCondiciones r={r} serie={serie} /> : tipo === 'lector' ? <DetalleLector d={d} r={r} serie={serie} /> : <DetallePrebasica d={d} r={r} serie={serie} course={course} />}
          <div className="lib-grid2">
            <Conclusiones d={d} r={r} serie={serie} course={course} />
            <Informe d={d} r={r} />
          </div>
        </>
      )}
    </div>
  );
}

