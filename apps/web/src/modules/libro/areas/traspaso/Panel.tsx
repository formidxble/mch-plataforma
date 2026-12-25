/** Datos de la plataforma junto a cada sección: solo lectura, separados de lo que escribe el equipo. */
import type { Panel as Clave } from '../../../../lib/libroTraspaso';
import { fmt, type Datos } from '../../../../lib/libroTraspasoDatos';
import { Barras, Columnas } from './datos';

function Cifras({ list }: { list: [string, string | number][] }) {
  return (
    <dl className="tra-cifras">
      {list.map(([k, v]) => (
        <div key={k}>
          <dd>{v}</dd>
          <dt>{k}</dt>
        </div>
      ))}
    </dl>
  );
}

const SIN_DATOS: Record<Exclude<Clave, ''>, (d: Datos) => boolean> = {
  matricula: (d) => !d.estudiantes.activos,
  notas: (d) => !d.notas.con,
  riesgo: (d) => !d.notas.con && !d.notas.enRiesgo.length,
  asistencia: (d) => !d.asistencia.ausencias && !d.asistencia.atrasos,
  disciplina: (d) => !d.registros.positivas && !d.registros.negativas && !d.registros.medidas,
  convivencia: (d) => !d.registros.entrevistas && !d.registros.reservados && !d.acuerdos.abiertos,
  pie: (d) => !d.estudiantes.pie && !d.planes.length && !d.planesReservados,
  planes: (d) => !d.planes.length,
  salud: (d) => !d.registros.enfermeria,
  resultados: (d) => !d.resultados.length,
};
/** ¿Hay datos que mostrar? (en la hoja impresa, una sección sin datos ni texto no se incluye). */
export const hayDatos = (clave: Clave, d: Datos): boolean => clave !== '' && !SIN_DATOS[clave](d);

export function Panel({ clave, d, nombre }: { clave: Exclude<Clave, ''>; d: Datos; nombre: (id: string) => string }) {
  if (!hayDatos(clave, d)) return <p className="muted small">La plataforma no tiene datos cargados para esta sección.</p>;
  const { estudiantes: e, notas: n, asistencia: a, registros: r } = d;
  switch (clave) {
    case 'matricula':
      return <Cifras list={[['Estudiantes activos', e.activos], ['Ingresos desde abril', e.ingresos], ['Retiros', e.retirados], ['En PIE', e.pie]]} />;
    case 'notas':
      return (
        <>
          <Cifras list={[[n.final ? 'Promedio final' : 'Promedio del último período', fmt(n.promedio)], ['Con promedio', n.con]]} />
          <div className="tra-figs">
            <Barras titulo="Estudiantes por promedio" datos={n.con ? n.distribucion : []} />
            <Barras titulo="Asignaturas con menor promedio" datos={n.asignaturas.slice(0, 5).map((x) => ({ label: x.nombre, valor: x.promedio }))} max={7} />
          </div>
        </>
      );
    case 'riesgo':
      return (
        <>
          <Cifras list={[['En riesgo de repitencia', n.enRiesgo.length], ['Situación final: repite', n.repiten.length]]} />
          {n.con && !n.final ? <p className="muted small">Faltan las notas finales: el riesgo se calcula con el último período cargado.</p> : null}
          {n.repiten.length ? <p className="small">Repiten: {n.repiten.map(nombre).join(', ')}.</p> : null}
          {n.enRiesgo.length ? <p className="small">Según notas o ficha: {n.enRiesgo.map(nombre).join(', ')}.</p> : null}
        </>
      );
    case 'asistencia':
      return (
        <>
          <Cifras list={[['Inasistencias', a.ausencias], ['Justificadas', a.justificadas], ['Atrasos', a.atrasos], ['Asistencia', a.pct === null ? 'Sin días cargados' : `${fmt(a.pct)} %`]]} />
          <div className="tra-figs">
            <Columnas titulo="Inasistencias por mes" datos={a.meses} />
            <Barras titulo="Más inasistencias en el año" datos={a.mayores.slice(0, 5).map((x) => ({ label: nombre(x.id), valor: x.n }))} />
          </div>
        </>
      );
    case 'disciplina':
      return (
        <>
          <Cifras list={[['Anotaciones positivas', r.positivas], ['Anotaciones negativas', r.negativas], ['Cartas y suspensiones', r.medidas]]} />
          <div className="tra-figs">
            <Columnas titulo="Anotaciones negativas por mes" datos={r.meses} />
          </div>
        </>
      );
    case 'convivencia':
      return (
        <>
          <Cifras list={[['Entrevistas', r.entrevistas], ['Acuerdos abiertos', d.acuerdos.abiertos], ['Acuerdos vencidos', d.acuerdos.vencidos]]} />
          {r.reservados ? <p className="muted small">Además hay {r.reservados} {r.reservados === 1 ? 'registro reservado' : 'registros reservados'}: su contenido lo entrega el equipo de convivencia.</p> : null}
        </>
      );
    case 'pie':
      return (
        <>
          <Cifras list={[['Estudiantes en PIE', e.pie]]} />
          <Barras titulo="Planes registrados" datos={d.planes} />
          {d.planesReservados ? <p className="muted small">Además hay {d.planesReservados} {d.planesReservados === 1 ? 'plan reservado' : 'planes reservados'} a su área.</p> : null}
        </>
      );
    case 'planes':
      return <Barras titulo="Planes registrados" datos={d.planes} />;
    case 'salud':
      return <Cifras list={[['Atenciones de enfermería', r.enfermeria], ['Accidentes escolares', r.accidentes]]} />;
    case 'resultados':
      return (
        <div className="tra-figs">
          {d.resultados.slice(0, 6).map((x) => (
            <Barras key={x.titulo} titulo={`${x.titulo} · ${x.logro} % de logro medio`} datos={x.ejes} unidad=" %" max={100} />
          ))}
        </div>
      );
  }
}
