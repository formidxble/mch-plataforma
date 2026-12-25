/** Todos los cursos con el avance de su ficha, y el avance de cada persona. */
import { Download, Mail, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { fechaCorta } from '../../../../lib/libroRegistro';
import { avanceDe, avancePersonas, esCierre, fichaTraspaso, filasCurso, plazoDe, textoPlazo } from '../../../../lib/libroTraspaso';
import { str, useApp } from '../../../../ui/context';
import { Badge, Empty } from '../../ui';
import { AsignarTodo, cuerpoAviso, useAvisar } from './Asignar';
import { Avance, type Fichas } from './datos';
import { descargarSeguimiento } from './exportar';

export function Kpis({ t }: { t: Fichas }) {
  const av = t.courses.map((c) => avanceDe(c, filasCurso(t.filas, c.id)));
  const per = avancePersonas(t.courses, t.filas, t.config, t.hoy);
  const v = textoPlazo(t.config.fecha_tope, t.hoy);
  const prom = av.length ? Math.round(av.reduce((n, a) => n + a.pct, 0) / av.length) : 0;
  return (
    <div className="lib-kpis tra-kpis">
      <div className="lib-card lib-kpi">
        <span>Avance del colegio</span>
        <strong>{prom} %</strong>
        <small className="muted">{av.filter((a) => a.pct === 100).length} de {av.length} fichas completas</small>
      </div>
      <div className="lib-card lib-kpi">
        <span>Personas con pendientes</span>
        <strong>{per.filter((p) => p.faltan.length).length}</strong>
        <small className="muted">de {per.length} con secciones a cargo</small>
      </div>
      <div className="lib-card lib-kpi">
        <span>Secciones vencidas</span>
        <strong>{per.reduce((n, p) => n + p.vencidas, 0)}</strong>
        <small className="muted">{av.reduce((n, a) => n + a.sinAsignar.length, 0)} sin asignar</small>
      </div>
      <div className="lib-card lib-kpi">
        <span>Plazo</span>
        <strong className="tra-fecha">{t.config.fecha_tope ? fechaCorta(t.config.fecha_tope) : 'Sin fecha'}</strong>
        <small className={v?.vencido ? 'error-text' : 'muted'}>{t.cerrado ? 'Año cerrado' : (v?.texto ?? 'Defínala en «Plazo y guías»')}</small>
      </div>
    </div>
  );
}

export function Cursos({ t }: { t: Fichas }) {
  const [asigna, setAsigna] = useState(false);
  const [solo, setSolo] = useState('');
  const list = t.courses.map((c) => ({ c, a: avanceDe(c, filasCurso(t.filas, c.id)) })).filter(({ a }) => (solo === 'faltan' ? a.pct < 100 : solo === 'sin' ? a.sinAsignar.length > 0 : solo === 'concluir' ? a.pct === 100 && !a.concluida : true));
  return (
    <>
      {t.courses.length > 1 ? <Kpis t={t} /> : null}
      <div className="lib-filtros">
        <select aria-label="Filtrar cursos" value={solo} onChange={(e) => setSolo(e.target.value)}>
          <option value="">Todos los cursos</option>
          <option value="faltan">Con secciones pendientes</option>
          <option value="sin">Con secciones sin asignar</option>
          <option value="concluir">Listos para concluir</option>
        </select>
        {t.utp ? (
          <button className="lib-btn" onClick={() => setAsigna(true)}>
            <UserPlus size={16} aria-hidden="true" /> Asignar automáticamente
          </button>
        ) : null}
        <button className="lib-btn" onClick={() => descargarSeguimiento(t)}>
          <Download size={16} aria-hidden="true" /> Descargar seguimiento
        </button>
        <a className="lib-btn" href={`#/libro/traspaso/imprimir/todos/${fichaTraspaso(t.year)}`}>Imprimir fichas</a>
      </div>
      {list.length === 0 ? <Empty>{t.loading ? 'Cargando…' : 'No hay cursos para mostrar.'}</Empty> : null}
      <ul className="tra-cursos">
        {list.map(({ c, a }) => (
          <li key={c.id} className="lib-card">
            <a href={`#/libro/traspaso/curso/${c.id}/${t.year}`}>
              <strong>{str(c.name)}</strong>
              <span className="muted small">{str(c.profesor_jefe_id) ? t.nombre(str(c.profesor_jefe_id)) : 'Sin profesor jefe'}</span>
            </a>
            <Avance pct={a.pct} label={`Avance de ${str(c.name)}`} />
            <span className="tra-etq">
              <span className="muted small">{a.listas}/{a.total} listas</span>
              {a.enProceso ? <Badge tone="warn">{a.enProceso} en proceso</Badge> : null}
              {a.sinAsignar.length && !t.cerrado ? <Badge>{a.sinAsignar.length} sin asignar</Badge> : null}
              {esCierre(c) ? <Badge tone="info">Cierre de ciclo</Badge> : null}
              {a.concluida ? <Badge tone="ok">Concluida</Badge> : null}
            </span>
          </li>
        ))}
      </ul>
      {asigna ? <AsignarTodo t={t} ficha={fichaTraspaso(t.year)} onClose={() => setAsigna(false)} /> : null}
    </>
  );
}

export function Personas({ t }: { t: Fichas }) {
  const { toast } = useApp();
  const avisar = useAvisar();
  const [ocupado, setOcupado] = useState('');
  const list = avancePersonas(t.courses, t.filas, t.config, t.hoy);
  const deben = list.filter((p) => p.faltan.length);
  const recordar = async (ids: string[], clave: string) => {
    setOcupado(clave);
    const cartas = list
      .filter((p) => ids.includes(p.userId) && p.faltan.length)
      .flatMap((p) => {
        const email = str(t.personas.get(p.userId)?.email);
        const plazos = p.faltan.map((x) => x.plazo).filter(Boolean).sort();
        return email ? [{ email, cuerpo: cuerpoAviso(p.faltan.length, [...new Set(p.faltan.map((x) => str(x.course.name)))], plazos[0] ? fechaCorta(plazos[0]) : '') }] : [];
      });
    const n = await avisar(cartas, 'Recordatorio: ficha de traspaso');
    setOcupado('');
    toast(n === ids.length ? 'Recordatorio enviado.' : `Se enviaron ${n} de ${ids.length} recordatorios.`, n === ids.length ? 'ok' : 'error');
  };
  if (!list.length) return <Empty>{t.loading ? 'Cargando…' : 'Todavía no hay secciones asignadas.'}</Empty>;
  return (
    <>
      <Kpis t={t} />
      {t.utp && deben.length ? (
        <div className="lib-filtros">
          <button className="lib-btn" disabled={ocupado !== ''} onClick={() => void recordar(deben.map((p) => p.userId), 'todos')}>
            <Mail size={16} aria-hidden="true" /> {ocupado === 'todos' ? 'Enviando…' : `Recordar a quienes deben (${deben.length})`}
          </button>
        </div>
      ) : null}
      <ul className="tra-cursos personas">
        {list.map((p) => (
          <li key={p.userId} className="lib-card">
            <details>
              <summary>
                <strong>{t.nombre(p.userId)}</strong>
                <span className="muted small">{p.listas} de {p.total} listas · {p.cursos.length} {p.cursos.length === 1 ? 'curso' : 'cursos'}</span>
              </summary>
              {p.faltan.length ? (
                <ul className="small">
                  {p.faltan.map((x) => (
                    <li key={x.fila.id}>
                      <a href={`#/libro/traspaso/curso/${x.course.id}/${t.year}`}>{str(x.course.name)}</a>: {x.def.titulo}
                      {x.plazo ? <span className={x.vencida ? 'error-text' : 'muted'}> · {fechaCorta(plazoDe(t.config, x.course.id, x.fila, p.userId))}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </details>
            <Avance pct={p.pct} label={`Avance de ${t.nombre(p.userId)}`} />
            <span className="tra-etq">
              {p.vencidas ? <Badge tone="danger">{p.vencidas} {p.vencidas === 1 ? 'vencida' : 'vencidas'}</Badge> : p.faltan.length ? <Badge tone="warn">{p.faltan.length} {p.faltan.length === 1 ? 'pendiente' : 'pendientes'}</Badge> : <Badge tone="ok">Al día</Badge>}
              {t.utp && p.faltan.length ? (
                <button className="lib-btn sm" disabled={ocupado !== ''} onClick={() => void recordar([p.userId], p.userId)}>
                  <Mail size={14} aria-hidden="true" /> Recordar
                </button>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
