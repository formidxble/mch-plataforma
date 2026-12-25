/** Presentaciones: láminas con datos agregados. Se proyectan en pantalla completa (teclado o botones) y se imprimen apaisadas. */
import { ChevronLeft, ChevronRight, Play, Presentation, Printer, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { formatDate } from '../../../../lib/dates';
import { downloadBytes } from '../../../../lib/descarga';
import type { Alcance } from '../../../../lib/libroInformes';
import { armarPresentacion, PRESENTACIONES, type FuentesPresentacion, type Lamina, type TipoPresentacion } from '../../../../lib/libroPresentaciones';
import { buildPptx, PPTX_MIME } from '../../../../lib/pptx';
import { Check, Empty, Select } from '../../ui';
import { cursosDe, ElegirCursos } from './alcance';

export function Diapositiva({ x, n, total }: { x: Lamina; n: number; total: number }) {
  return (
    <section className={`pre-lam lam-${x.tipo}`} aria-label={`Lámina ${n} de ${total}: ${x.titulo}`}>
      <div className="pre-in">
        <header>
          <h3>{x.titulo}</h3>
          {x.sub ? <p>{x.sub}</p> : null}
        </header>
        {x.tipo === 'portada' ? (
          <div className="pre-lineas">
            {x.lineas.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </div>
        ) : x.tipo === 'cifras' ? (
          <dl className="pre-cifras">
            {x.cifras.map(([k, v]) => (
              <div key={k}>
                <dd>{v}</dd>
                <dt>{k}</dt>
              </div>
            ))}
          </dl>
        ) : x.tipo === 'barras' ? (
          <ul className="pre-barras">
            {x.barras.map((b, i) => (
              <li key={i}>
                <span>{b.label}</span>
                <span className="pista">
                  <i style={{ width: `${Math.min(100, Math.max(0, (b.valor / x.max) * 100))}%` }} />
                </span>
                <b>{b.texto}</b>
              </li>
            ))}
          </ul>
        ) : x.tipo === 'puntos' ? (
          <ul className="pre-puntos">
            {x.puntos.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        ) : (
          <table>
            <thead>
              <tr>
                {x.head.map((h, i) => (
                  <th key={i} className={i ? 'num' : ''}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {x.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j} className={j ? 'num' : ''}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <footer>
          <span>{'nota' in x && x.nota ? x.nota : ''}</span>
          <span>
            Colegio Marina de Chile · {n}
          </span>
        </footer>
      </div>
    </section>
  );
}

function Proyectar({ laminas, onClose }: { laminas: Lamina[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const caja = useRef<HTMLDivElement>(null);
  const cerrar = useRef(onClose);
  cerrar.current = onClose;
  const n = laminas.length;
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    const el = caja.current!;
    el.focus();
    // Si el navegador no permite la pantalla completa, la presentación ocupa la ventana.
    let completa = false;
    void el.requestFullscreen?.().then(() => (completa = true), () => {});
    const cambio = () => completa && !document.fullscreenElement && cerrar.current();
    const tecla = (e: KeyboardEvent) => {
      const boton = (e.target as HTMLElement | null)?.closest?.('button');
      if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key) || (e.key === ' ' && !boton)) setI((x) => Math.min(n - 1, x + 1));
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) setI((x) => Math.max(0, x - 1));
      else if (e.key === 'Home') setI(0);
      else if (e.key === 'End') setI(n - 1);
      else if (e.key === 'Escape') cerrar.current();
      else return;
      e.preventDefault();
    };
    document.addEventListener('fullscreenchange', cambio);
    window.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('fullscreenchange', cambio);
      window.removeEventListener('keydown', tecla);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      antes?.focus?.();
    };
  }, [n]);
  return createPortal(
    <div className="pre-pantalla" role="dialog" aria-modal="true" aria-label="Presentación" tabIndex={-1} ref={caja}>
      <div className="pre-marco" aria-live="polite">
        <Diapositiva x={laminas[Math.min(i, n - 1)]!} n={i + 1} total={n} />
      </div>
      <div className="pre-mandos">
        <button type="button" aria-label="Lámina anterior" disabled={i === 0} onClick={() => setI(i - 1)}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <span>
          {i + 1} / {n}
        </span>
        <button type="button" aria-label="Lámina siguiente" disabled={i >= n - 1} onClick={() => setI(i + 1)}>
          <ChevronRight size={22} aria-hidden="true" />
        </button>
        <button type="button" aria-label="Cerrar la presentación" onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </div>
    </div>,
    document.body,
  );
}

export function Presentaciones({ f, anios, cargando, emisor }: { f: FuentesPresentacion; anios: ReactNode; cargando: boolean; emisor: string }) {
  const [tipo, setTipo] = useState<TipoPresentacion>('cursos');
  const [alcance, setAlcance] = useState<Alcance>('todos');
  const [ciclo, setCiclo] = useState('');
  const [curso, setCurso] = useState('');
  const [textos, setTextos] = useState(false);
  const [nombres, setNombres] = useState(false);
  const [abierta, setAbierta] = useState(false);
  const def = PRESENTACIONES.find((p) => p.id === tipo)!;
  const al = def.unCurso ? 'curso' : alcance;
  const k = cursosDe(f.courses, al, ciclo, curso);
  const conNombres = def.nombres === true && nombres;
  const clave = `${tipo}|${k.ids.join()}|${textos}|${conNombres}`;
  const laminas = useMemo(() => armarPresentacion(f, { tipo, cursos: k.ids, alcance: k.texto, textos: def.textos === true && textos, nombres: conNombres, preparada: emisor, fecha: formatDate(f.hoy) }), [f, clave, emisor]);
  return (
    <>
      <section className="lib-card inf-opciones inf-np">
        <p className="muted">{def.ayuda} Las láminas llevan solo datos agregados, sin nombres de estudiantes salvo que usted lo elija.</p>
        <div className="inf-campos">
          <Select
            label="Presentación"
            value={tipo}
            onChange={(v) => {
              setTipo(v as TipoPresentacion);
              setNombres(false);
            }}
            options={PRESENTACIONES.map((p) => ({ value: p.id, label: p.label }))}
          />
          {def.unCurso ? null : <Select label="De quién" value={alcance} onChange={(v) => setAlcance(v as Alcance)} options={[{ value: 'todos', label: 'Todos los cursos' }, { value: 'ciclo', label: 'Un ciclo' }, { value: 'curso', label: 'Un curso' }]} />}
          <ElegirCursos courses={f.courses} alcance={al} ciclo={k.ciclo} curso={k.curso} onCiclo={setCiclo} onCurso={setCurso} />
          {anios}
        </div>
        {def.textos || def.nombres ? (
          <div className="inf-checks">
            {def.textos ? <Check label="Incluir lo escrito en la ficha (sin nombres)" checked={textos} onChange={setTextos} /> : null}
            {def.nombres ? <Check label="Nombrar estudiantes" checked={nombres} onChange={setNombres} /> : null}
          </div>
        ) : null}
        {conNombres ? (
          <ul className="inf-avisos fuerte" role="alert">
            <li>Las láminas nombran estudiantes: proyéctelas solo ante el equipo que trabaja con ellos.</li>
          </ul>
        ) : def.textos && textos ? (
          <ul className="inf-avisos">
            <li>Los nombres se reemplazan de forma automática. Revise las láminas antes de proyectarlas.</li>
          </ul>
        ) : null}
        <div className="inf-acciones">
          <button className="lib-primary" disabled={!laminas.length || cargando} onClick={() => setAbierta(true)}>
            <Play size={16} aria-hidden="true" /> Presentar
          </button>
          <button className="lib-btn" disabled={!laminas.length || cargando} onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Imprimir o guardar PDF
          </button>
          <button className="lib-btn" disabled={!laminas.length || cargando} onClick={() => downloadBytes(`presentacion-${tipo}-${f.year}.pptx`, buildPptx(laminas, laminas[0]!.titulo, f.hoy), PPTX_MIME)}>
            <Presentation size={16} aria-hidden="true" /> PowerPoint
          </button>
          {laminas.length ? <span className="muted small">{laminas.length} láminas. Avance con las flechas o la barra espaciadora; salga con Esc.</span> : null}
        </div>
      </section>
      {laminas.length && !cargando ? (
        <div className="pre-grilla">
          <style>{'@page { size: letter landscape; margin: 8mm; }'}</style>
          {laminas.map((x, i) => (
            <Diapositiva key={i} x={x} n={i + 1} total={laminas.length} />
          ))}
        </div>
      ) : (
        <Empty>{cargando ? 'Cargando los datos del Libro…' : 'No hay datos para esta presentación en el año elegido.'}</Empty>
      )}
      {abierta && laminas.length ? <Proyectar laminas={laminas} onClose={() => setAbierta(false)} /> : null}
    </>
  );
}
