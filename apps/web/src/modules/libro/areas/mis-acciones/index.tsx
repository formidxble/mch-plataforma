/** Mis acciones (`/libro/mis-acciones`): lo que me falta y lo que he registrado, por curso y tipo, para abrir, editar o imprimir. */
import { Lock, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDate } from '../../../../lib/dates';
import { rangoPeriodo, PERIODOS } from '../../../../lib/libroEntrevistas';
import { armarInforme, informeRegistro, type Informe } from '../../../../lib/libroInformes';
import { accionesDe, faltaDe, GRUPOS_ACCION, GRUPOS_FALTA, porCurso, type Accion, type Falta, type GrupoAccion } from '../../../../lib/libroMisAcciones';
import { nombreLista, puedeEditarEvento } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { displayName } from '../../../../lib/session';
import type { Rec } from '../../../../lib/sync';
import { byId, str, useApp } from '../../../../ui/context';
import { agruparAcuerdos, RegistroCard, type CardCtx } from '../../RegistroCard';
import { useLibro } from '../../RegistroModal';
import { Badge, Check, Empty, Page, Select, Status, TextInput } from '../../ui';
import { puedeAbrir } from '../informes/alcance';
import { useFuentes } from '../informes/datos';
import { Hoja } from '../informes/Hoja';
import { Anios } from '../reuniones';

const VISIBLES = 6;
const POR_CURSO = 30;

export default function Area({ path: _path }: { path: string }) {
  const { user, info } = useApp();
  const [year, setYear] = useState(info.activeYear);
  const { f, cursos, loading, error, refresh } = useFuentes(year);
  const [grupo, setGrupo] = useState<GrupoAccion | ''>('');
  const [periodo, setPeriodo] = useState('anio');
  const [q, setQ] = useState('');
  const [conSensibles, setConSensibles] = useState(false);
  const [hoja, setHoja] = useState<{ de: 'historial' } | { de: 'registro'; ev: Rec } | null>(null);
  const rapido = user.perms.includes('libro.quick_only') && !can(user, 'libro.view_fichas');
  const [desde, hasta] = rangoPeriodo(year, periodo);

  const acciones = useMemo(() => accionesDe(user.id, f), [user.id, f]);
  // Lo pendiente es siempre del año elegido; un año cerrado no tiene nada por hacer.
  const falta = useMemo(() => (year === f.activeYear ? faltaDe(user.id, { ...f, cursos, rapido }) : []), [user.id, f, cursos, rapido, year]);
  const nombre = (id: string) => (id ? nombreLista(f.todos.get(id)) : '');
  const nombreCurso = useMemo(() => new Map(cursos.map((c) => [c.id, str(c.name)])), [cursos]);
  const grupos = porCurso(acciones, { grupo, desde, hasta, q }, cursos, nombre);
  const total = grupos.reduce((n, g) => n + g.items.length, 0);
  const cuenta = (g: GrupoAccion) => acciones.filter((a) => a.grupo === g).length;
  const ctx = useMemo(
    (): CardCtx => ({
      students: f.todos,
      courses: byId(cursos),
      users: f.users,
      acuerdos: agruparAcuerdos(f.agreements),
      adjuntos: f.evidences.reduce((m, e) => (str(e.event_id) ? m.set(str(e.event_id), [...(m.get(str(e.event_id)) ?? []), e]) : m), new Map<string, Rec[]>()),
    }),
    [f, cursos],
  );

  if (hoja) {
    const emisor = { id: user.id, nombre: displayName(user), cargo: str(f.users.get(user.id)?.cargo) };
    const informe: Informe[] =
      hoja.de === 'registro'
        ? [informeRegistro(f, hoja.ev, emisor)]
        : armarInforme(f, {
            tipo: 'funcionario',
            cursos: f.courses.map((c) => c.id),
            estudianteId: '',
            alcance: 'Todos los cursos',
            personaId: user.id,
            desde,
            hasta,
            periodo: periodo === 'anio' ? `Año ${year}` : `${PERIODOS.find((p) => p.value === periodo)?.label} ${year}`,
            destino: 'interno',
            sensibles: conSensibles,
            nombrar: true,
            filtro: '',
            detalle: 'completo',
            partes: [],
            firmas: ['funcionario'],
            emisor,
          });
    const avisos = [...new Set(informe.flatMap((x) => x.avisos))];
    return (
      <Page title="Mis acciones">
        <section className="lib-card inf-opciones inf-np">
          {hoja.de === 'historial' ? (
            <div className="inf-campos">
              <Select label="Período" value={periodo} onChange={setPeriodo} options={PERIODOS} />
              <Check label="Incluir mis registros sensibles" checked={conSensibles} onChange={setConSensibles} />
            </div>
          ) : null}
          {avisos.length ? (
            <ul className="inf-avisos">
              {avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          ) : null}
          <div className="inf-acciones">
            <button className="lib-primary" onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" /> Imprimir o guardar PDF
            </button>
            <button className="lib-btn" onClick={() => setHoja(null)}>
              Volver
            </button>
          </div>
        </section>
        {informe.map((x, i) => (
          <Hoja key={i} x={x} emisor={emisor.nombre} />
        ))}
      </Page>
    );
  }

  const cargando = loading && !cursos.length;
  return (
    <Page
      title="Mis acciones"
      subtitle="Lo que le falta por hacer y lo que ha registrado en el Libro"
      actions={
        <button className="lib-btn" disabled={cargando || !acciones.length} onClick={() => setHoja({ de: 'historial' })}>
          <Printer size={16} aria-hidden="true" /> Imprimir mi historial
        </button>
      }
    >
      <Status loading={loading} error={error} onRetry={refresh} />
      {year === f.activeYear ? <PorHacer falta={falta} nombre={nombre} curso={nombreCurso} cargando={cargando} /> : null}

      <section className="lib-card inf-opciones" aria-label="Lo que he registrado">
        <h2 className="lib-h2">Lo que he registrado</h2>
        <div className="inf-campos">
          <Select label="Tipo" value={grupo} onChange={(v) => setGrupo(v as GrupoAccion | '')} options={[{ value: '', label: `Todos (${acciones.length})` }, ...GRUPOS_ACCION.filter((g) => cuenta(g.id)).map((g) => ({ value: g.id, label: `${g.label} (${cuenta(g.id)})` }))]} />
          <Select label="Período" value={periodo} onChange={setPeriodo} options={PERIODOS} />
          <TextInput label="Buscar" type="search" placeholder="Estudiante o texto" value={q} onChange={setQ} />
          <Anios year={year} onChange={setYear} />
        </div>
        <p className="muted small" aria-live="polite">
          {total === acciones.length ? `${total} en total` : `${total} de ${acciones.length}`}
        </p>
      </section>
      {grupos.length ? (
        grupos.map((g) => <Curso key={`${g.course?.id ?? '-'}/${year}`} titulo={g.course ? str(g.course.name) : 'Sin curso'} items={g.items} abierto={grupos.length <= 3 || q.trim() !== ''} nombre={nombre} ctx={ctx} onImprimir={(ev) => setHoja({ de: 'registro', ev })} />)
      ) : (
        <Empty>{cargando ? 'Cargando los datos del Libro…' : acciones.length ? 'Ningún registro coincide con los filtros.' : 'Aún no ha registrado nada en este año.'}</Empty>
      )}
    </Page>
  );
}

function PorHacer({ falta, nombre, curso, cargando }: { falta: Falta[]; nombre: (id: string) => string; curso: Map<string, string>; cargando: boolean }) {
  const { user } = useApp();
  const [todo, setTodo] = useState<string[]>([]);
  const grupos = GRUPOS_FALTA.map((g) => ({ ...g, items: falta.filter((x) => x.grupo === g.id) })).filter((g) => g.items.length);
  if (cargando) return null;
  if (!grupos.length) return <p className="lib-card">No tiene nada pendiente en el Libro.</p>;
  return (
    <div className="mis-pend">
      {grupos.map((g) => (
        <section key={g.id} className="lib-card" aria-label={g.label}>
          <h2 className="lib-h2">
            {g.label} <Badge tone={g.items.some((x) => x.vencida) ? 'danger' : 'neutral'}>{String(g.items.length)}</Badge>
          </h2>
          <ul className="mis-lista">
            {(todo.includes(g.id) ? g.items : g.items.slice(0, VISIBLES)).map((x) => (
              <li key={x.id}>
                <span className="txt">
                  {puedeAbrir(user, x.ruta) ? <a href={`#${x.ruta}`}>{x.texto}</a> : x.texto}
                  <br />
                  <span className="muted small">{[nombre(x.studentId), curso.get(x.courseId)].filter(Boolean).join(' · ')}</span>
                </span>
                {x.plazo ? <Badge tone={x.vencida ? 'danger' : 'neutral'}>{`${x.vencida ? 'Venció' : 'Plazo'} ${formatDate(x.plazo)}`}</Badge> : null}
              </li>
            ))}
          </ul>
          <div className="inf-acciones mis-mas">
            {g.items.length > VISIBLES && !todo.includes(g.id) ? (
              <button className="lib-btn sm" onClick={() => setTodo([...todo, g.id])}>
                Mostrar los {g.items.length}
              </button>
            ) : null}
            {puedeAbrir(user, g.ruta) ? <a href={`#${g.ruta}`}>{g.ver}</a> : null}
          </div>
        </section>
      ))}
    </div>
  );
}

function Curso({ titulo, items, abierto, nombre, ctx, onImprimir }: { titulo: string; items: Accion[]; abierto: boolean; nombre: (id: string) => string; ctx: CardCtx; onImprimir: (ev: Rec) => void }) {
  const { user } = useApp();
  const { editar } = useLibro();
  const [ver, setVer] = useState('');
  const [n, setN] = useState(POR_CURSO);
  return (
    <details className="lib-card mis-curso" open={abierto} style={{ padding: 0 }}>
      <summary>
        <strong>{titulo}</strong> <Badge tone="neutral">{String(items.length)}</Badge>
      </summary>
      <div>
        <ul className="mis-lista">
          {items.slice(0, n).map((a) => (
            <li key={a.id}>
              <span className="fecha">{a.fecha ? formatDate(a.fecha) : 'Sin fecha'}</span>
              <span className="txt">
                <strong>{a.label}</strong>
                {a.studentId ? ` · ${nombre(a.studentId)}` : ''}
                {a.sensible ? (
                  <span className="reg-sens" title="Registro sensible">
                    {' '}
                    <Lock size={13} aria-hidden="true" /> Sensible
                  </span>
                ) : null}
                {a.texto ? (
                  <>
                    <br />
                    <span className="muted">{a.texto}</span>
                  </>
                ) : null}
              </span>
              <span className="acc">
                {a.ev ? (
                  <button className="link" aria-expanded={ver === a.id} onClick={() => setVer(ver === a.id ? '' : a.id)}>
                    {ver === a.id ? 'Cerrar' : 'Abrir'}
                  </button>
                ) : a.ruta ? (
                  <a href={`#${a.ruta}`}>Abrir</a>
                ) : null}
                {a.ev && puedeEditarEvento(user, a.ev) ? (
                  <button className="link" onClick={() => editar(a.ev!)}>
                    Editar
                  </button>
                ) : null}
                {a.rutaImprimir && puedeAbrir(user, a.rutaImprimir) ? (
                  <a href={`#${a.rutaImprimir}`}>Imprimir</a>
                ) : a.ev ? (
                  <button className="link" onClick={() => onImprimir(a.ev!)}>
                    Imprimir
                  </button>
                ) : null}
              </span>
              {a.ev && ver === a.id ? (
                <div style={{ flexBasis: '100%' }}>
                  <RegistroCard e={a.ev} ctx={ctx} conEstudiante ancho />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
        {items.length > n ? (
          <button className="lib-btn sm mis-mas" onClick={() => setN(n + 100)}>
            Mostrar más ({items.length - n})
          </button>
        ) : null}
      </div>
    </details>
  );
}
