/** Gráficos sencillos del área: columnas apiladas por periodo y barra de asistencia con la línea del 85 %. */
import { MINIMO } from '../../../../lib/libroAsistencia';
import './grafico.css';

export interface Serie {
  id: string;
  label: string;
  color: string;
}
export interface Punto {
  label: string;
  /** Rótulo completo para lectores de pantalla y globo. */
  titulo?: string;
  valores: Record<string, number>;
  oculto?: boolean;
}

export const SERIES_ASISTENCIA: Serie[] = [
  { id: 'justificados', label: 'Justificadas', color: '#3b6ea5' },
  { id: 'suspension', label: 'Suspensión', color: '#b9850b' },
  { id: 'sinJustificar', label: 'Sin justificar', color: '#c2413b' },
];

export function Columnas({ titulo, series, puntos, unidad }: { titulo: string; series: Serie[]; puntos: Punto[]; unidad: string }) {
  const total = (p: Punto) => series.reduce((n, x) => n + (p.valores[x.id] ?? 0), 0);
  const max = Math.max(1, ...puntos.map(total));
  const texto = (p: Punto) => (p.oculto ? `${p.titulo ?? p.label}: pocos casos` : `${p.titulo ?? p.label}: ${total(p)} ${unidad}${series.length > 1 && total(p) ? ` (${series.filter((x) => p.valores[x.id]).map((x) => `${x.label.toLowerCase()} ${p.valores[x.id]}`).join(', ')})` : ''}`);
  return (
    <figure className="gra">
      <figcaption>{titulo}</figcaption>
      {series.length > 1 ? (
        <ul className="gra-leyenda">
          {series.map((x) => (
            <li key={x.id}>
              <i style={{ background: x.color }} aria-hidden="true" /> {x.label}
            </li>
          ))}
        </ul>
      ) : null}
      <ol className="gra-cols">
        {puntos.map((p) => (
          <li key={p.label} tabIndex={0} aria-label={texto(p)} data-tip={texto(p)}>
            <span className="gra-n">{p.oculto ? '·' : total(p) || ''}</span>
            <span className="gra-col">
              {series.map((x) => {
                const n = p.oculto ? 0 : (p.valores[x.id] ?? 0);
                return n ? <i key={x.id} style={{ height: `${(100 * n) / max}%`, background: x.color }} /> : null;
              })}
            </span>
            <span className="gra-x">{p.label}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

/** Barras horizontales de una sola serie (motivos, cursos…). */
export function Barras({ titulo, filas, color = '#3b6ea5', unidad }: { titulo: string; filas: { label: string; n: number; oculto?: boolean }[]; color?: string; unidad: string }) {
  const max = Math.max(1, ...filas.map((f) => f.n));
  return (
    <figure className="gra">
      <figcaption>{titulo}</figcaption>
      <ul className="gra-barras">
        {filas.map((f) => (
          <li key={f.label} title={f.oculto ? `${f.label}: pocos casos` : `${f.label}: ${f.n} ${unidad}`}>
            <span>{f.label}</span>
            <span className="gra-riel">{f.oculto || !f.n ? null : <i style={{ width: `${(100 * f.n) / max}%`, background: color }} />}</span>
            <strong>{f.oculto ? 'Pocos casos' : f.n}</strong>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** Asistencia real, tramo que agregan los días justificados y línea del mínimo. */
export function BarraAsistencia({ real, conJustificados }: { real: number; conJustificados: number }) {
  return (
    <div className="gra-pct" role="img" aria-label={`Asistencia real ${real} %, con justificados ${conJustificados} %, mínimo ${MINIMO} %`} title={`Real ${real} % · con justificados ${conJustificados} %`}>
      <i className="real" style={{ width: `${real}%` }} />
      <i className="just" style={{ width: `${Math.max(0, conJustificados - real)}%` }} />
      <b style={{ left: `${MINIMO}%` }} />
    </div>
  );
}
