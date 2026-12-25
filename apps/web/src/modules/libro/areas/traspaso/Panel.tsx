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

export function Panel({ clave, d, nombre }: { clave: Exclude<Clave, ''>; d: Datos; nombre: (id: string) => string }) {
  const nada = <p className="muted small">La plataforma no tiene datos cargados para esta sección.</p>;
  const { estudiantes: e, notas: n, asistencia: a, registros: r } = d;
  switch (clave) {
    case 'matricula':
      return <Cifras list={[['Estudiantes activos', e.activos], ['Ingresos desde abril', e.ingresos], ['Retiros', e.retirados], ['En PIE', e.pie]]} />;
    case 'notas':
      if (!n.con && !n.enRiesgo.length) return nada;
      return (
        <>
          <Cifras list={[[n.final ? 'Promedio final' : 'Promedio del último período', fmt(n.promedio)], ['Con promedio', n.con], ['En riesgo de repitencia', n.enRiesgo.length], ['Situación final: repite', n.repiten.length]]} />
          <div className="tra-figs">
            <Barras titulo="Estudiantes por promedio" datos={n.con ? n.distribucion : []} />
            <Barras titulo="Asignaturas con menor promedio" datos={n.asignaturas.slice(0, 5).map((x) => ({ label: x.nombre, valor: x.promedio }))} max={7} />
          </div>
          {n.enRiesgo.length ? <p className="small">En riesgo según notas o ficha: {n.enRiesgo.map(nombre).join(', ')}.</p> : null}
        </>
      );
    case 'asistencia':
      if (!a.ausencias && !a.atrasos) return nada;
      return (
        <>
          <Cifras list={[['Inasistencias', a.ausencias], ['Justificadas', a.justificadas], ['Atrasos', a.atrasos], ['Asistencia', a.pct === null ? 'Sin días cargados' : `${fmt(a.pct)} %`]]} />
          <div className="tra-figs">
            <Columnas titulo="Inasistencias por mes" datos={a.meses} />
            <Barras titulo="Más inasistencias en el año" datos={a.mayores.slice(0, 5).map((x) => ({ label: nombre(x.id), valor: x.n }))} />
          </div>
        </>
      );
    case 'convivencia':
      if (!r.total) return nada;
      return (
        <>
          <Cifras list={[['Anotaciones positivas', r.positivas], ['Anotaciones negativas', r.negativas], ['Entrevistas', r.entrevistas], ['Cartas y suspensiones', r.medidas], ['Acuerdos abiertos', d.acuerdos.abiertos]]} />
          <div className="tra-figs">
            <Columnas titulo="Anotaciones negativas por mes" datos={r.meses} />
          </div>
          {r.reservados ? <p className="muted small">Además hay {r.reservados} {r.reservados === 1 ? 'registro reservado' : 'registros reservados'}: su contenido lo entrega el equipo de convivencia.</p> : null}
        </>
      );
    case 'pie':
      return (
        <>
          <Cifras list={[['Estudiantes en PIE', e.pie]]} />
          <Barras titulo="Planes registrados" datos={d.planes} />
        </>
      );
    case 'planes':
      return d.planes.length ? <Barras titulo="Planes registrados" datos={d.planes} /> : nada;
    case 'salud':
      return r.enfermeria ? <Cifras list={[['Atenciones de enfermería', r.enfermeria], ['Accidentes escolares', r.accidentes]]} /> : nada;
    case 'resultados':
      return d.resultados.length ? (
        <div className="tra-figs">
          {d.resultados.slice(0, 6).map((x) => (
            <Barras key={x.titulo} titulo={`${x.titulo} · ${x.logro} % de logro medio`} datos={x.ejes} unidad=" %" max={100} />
          ))}
        </div>
      ) : (
        nada
      );
  }
}
