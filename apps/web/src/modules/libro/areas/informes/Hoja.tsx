/** El informe tal como saldrá impreso: encabezado del colegio, cifras, tablas, notas y firmas. */
import { Fragment } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import type { Informe, Seccion } from '../../../../lib/libroInformes';
import { PrintDoc } from '../../../gestion/PrintDoc';
import { LineasFirma } from '../cartas/comun';
import './informes.css';

const esNumero = (v: unknown) => typeof v === 'number' || /^-?[\d.,]+( %)?$/.test(String(v));

function Tabla({ x }: { x: Seccion }) {
  if (!x.head) return x.vacio ? <p className="muted">{x.vacio}</p> : null;
  if (!x.rows?.length) return <p className="muted">{x.vacio ?? 'Sin datos.'}</p>;
  // Una columna es numérica si todas sus celdas con dato lo son.
  const num = x.head.map((_, i) => x.rows!.every((r) => r[i] === '' || r[i] === '—' || esNumero(r[i])) && x.rows!.some((r) => r[i] !== ''));
  return (
    <div className="inf-tabla">
      <table aria-label={x.titulo}>
        <thead>
          <tr>
            {x.head.map((h, i) => (
              <th key={i} className={num[i] ? 'num' : ''}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {x.rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j} className={num[j] ? 'num' : /^\d\d-\d\d-\d{4}$/.test(String(v)) ? 'fecha' : ''}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Hoja({ x, emisor }: { x: Informe; emisor: string }) {
  return (
    <div className="inf-hoja">
      <PrintDoc title={x.titulo} subtitle={x.subtitulo} right={x.derecha} landscape={x.apaisado}>
        {x.cifras.length ? (
          <dl className="inf-cifras">
            {x.cifras.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {x.secciones.map((y, i) => (
          <section key={i} className="inf-seccion">
            <h3>{y.titulo}</h3>
            {y.pares?.length ? (
              <dl className="inf-pares">
                {y.pares.map(([k, v]) => (
                  <Fragment key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </Fragment>
                ))}
              </dl>
            ) : null}
            {y.pares?.length && !y.rows?.length ? null : <Tabla x={y} />}
          </section>
        ))}
        {x.secciones.length === 0 ? <p className="muted">No hay datos con este criterio.</p> : null}
        <footer className="inf-pie">
          {x.notas.map((n) => (
            <p key={n}>{n}</p>
          ))}
          <p>
            Emitido el {formatDate(todayIso())}
            {emisor ? ` por ${emisor}` : ''}.{x.interno ? ' Uso interno del colegio: contiene datos personales.' : ''}
          </p>
        </footer>
        {x.firmas.length ? <LineasFirma firmas={x.firmas} /> : null}
      </PrintDoc>
    </div>
  );
}
