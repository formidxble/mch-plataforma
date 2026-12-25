/**
 * Reuniones de curso: de nivel (jefatura, UTP, convivencia, PIE…) y de apoderados. Lista por curso, programación con
 * participantes sugeridos, desarrollo por bloques con datos de la plataforma, asistencia con PIN, acuerdos, cierre y acta.
 */
import { CalendarPlus, ChevronRight, KeyRound, Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { isOpen } from '../../../../lib/libroDiario';
import { nombreLista } from '../../../../lib/libroRegistro';
import {
  acuerdosDe,
  anteriorDe,
  areaParaCrear,
  asistentes,
  BLOQUES,
  cerrada,
  filtrar,
  KIND_LABEL,
  pendientesAnteriores,
  permisosDe,
  quitarCaso,
  rutaReunion,
  serieDe,
  sugeridos,
  type FiltroLista,
  type FuenteCurso,
  type KindReunion,
  type Participante,
} from '../../../../lib/libroReuniones';
import { can } from '../../../../lib/nav';
import { newId, type Rec } from '../../../../lib/sync';
import { str, useApp, useTables } from '../../../../ui/context';
import { Empty, Modal, Page, Status, TextInput } from '../../../../ui/kit';
import { match, navigate } from '../../../../ui/router';
import { Acta, CasosActa } from './Acta';
import { useContenido, type Contenido } from './contenido';
import { diasDe, tablasDe, useBase, useCurso, useReunion, type Base, type Curso, type Reunion } from './datos';
import { AccionesReunion, Acuerdos, Asistencia, AvisoCierre, BarraGuardado, BloqueTexto, CamposReunion, ElegirParticipantes, EstadoReunion, ListaAcuerdos, MarcarAsistencia, Seg, subtituloDe, Texto, usuariosActivos } from './piezas';

export default function Reuniones({ path }: { path: string }) {
  const m = match('/libro/reuniones/:id', path) ?? match('/libro/reuniones/:id/:vista', path);
  if (m?.id) return <Una key={m.id} id={m.id} vista={m.vista ?? ''} />;
  return <Lista />;
}

/** Aviso con las reuniones abiertas de hoy en que participo y aún no marco asistencia. */
export function MarcarHoy({ events, base }: { events: Rec[]; base: Base }) {
  const { user } = useApp();
  const hoy = todayIso();
  const list = events.filter((e) => e.date === hoy && !cerrada(e) && Number(e.pin_expires_at) > Date.now() && asistentes(e, base.users).some((x) => x.user_id === user.id && x.estado !== 'presente'));
  if (!list.length) return null;
  return (
    <div className="reu-hoy">
      {list.map((e) => (
        <a key={e.id} className="lib-primary" href={`#${rutaReunion(e)}/asistencia`}>
          <KeyRound size={16} aria-hidden="true" /> Marcar asistencia: {str(e.title)}
        </a>
      ))}
    </div>
  );
}

function Lista() {
  const { user, info } = useApp();
  const base = useBase();
  const [year, setYear] = useState(info.activeYear);
  const libro = useTables(can(user, 'libro.view_fichas') ? ['course_events', 'agreements'] : ['course_events'], { year });
  const [f, setF] = useState<FiltroLista>({ courseId: '', estado: 'todas', kind: '' });
  const [nueva, setNueva] = useState(false);
  const events = libro.data.course_events ?? [];
  const list = filtrar(events, f);
  const puede = !!areaParaCrear(user, 'reunion_lineal') && year === info.activeYear;
  const hoy = todayIso();
  return (
    <Page
      title="Reuniones"
      subtitle="De nivel y de apoderados, por curso"
      actions={
        puede ? (
          <button className="lib-primary" onClick={() => setNueva(true)}>
            <CalendarPlus size={17} aria-hidden="true" /> Programar reunión
          </button>
        ) : null
      }
    >
      <Status loading={libro.loading || base.loading} error={libro.error ?? base.error} onRetry={() => void libro.refresh()} />
      <MarcarHoy events={events} base={base} />
      <section className="lib-card">
        <div className="lib-filtros">
          <select aria-label="Curso" value={f.courseId} onChange={(e) => setF({ ...f, courseId: e.target.value })}>
            <option value="">Todos los cursos</option>
            {base.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {str(c.name)}
              </option>
            ))}
          </select>
          <select aria-label="Tipo" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="">Todos los tipos</option>
            <option value="reunion_lineal">{KIND_LABEL.reunion_lineal}</option>
            <option value="reunion_apoderados">{KIND_LABEL.reunion_apoderados}</option>
          </select>
          <Seg
            label="Estado"
            opciones={[
              { id: 'todas', label: 'Todas' },
              { id: 'abiertas', label: 'Abiertas' },
              { id: 'cerradas', label: 'Cerradas' },
            ]}
            value={f.estado}
            onChange={(estado) => setF({ ...f, estado })}
          />
          <Anios year={year} onChange={setYear} />
        </div>
        <ul className="reu-lista">
          {list.map((e) => {
            const agr = acuerdosDe(libro.data.agreements ?? [], e.id);
            const abiertos = agr.filter(isOpen).length;
            const filas = asistentes(e, base.users);
            return (
              <li key={e.id}>
                <a href={`#${rutaReunion(e)}`}>
                  <span className="reu-fecha">{formatDate(e.date)}</span>
                  <span className="reu-que">
                    <strong>{str(e.title) || KIND_LABEL[str(e.kind)]}</strong>
                    <small className="muted">
                      {[
                        str(base.cursos.get(str(e.course_id))?.name),
                        KIND_LABEL[str(e.kind)],
                        filas.length ? `${filas.filter((x) => x.estado === 'presente').length}/${filas.length} asistentes` : '',
                        agr.length ? `${agr.length} ${agr.length === 1 ? 'acuerdo' : 'acuerdos'}${abiertos ? ` (${abiertos} por cumplir)` : ''}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  {str(e.date) > hoy && !cerrada(e) ? <span className="reg-tag info">Programada</span> : <EstadoReunion e={e} />}
                  <ChevronRight size={16} aria-hidden="true" className="muted" />
                </a>
              </li>
            );
          })}
        </ul>
        {list.length === 0 && !libro.loading ? <p className="lib-vacio">No hay reuniones con estos filtros.</p> : null}
      </section>
      {nueva ? <Programar base={base} events={events} agreements={libro.data.agreements ?? []} courseId={f.courseId} onClose={() => setNueva(false)} /> : null}
    </Page>
  );
}

export function Anios({ year, onChange }: { year: number; onChange: (y: number) => void }) {
  const { info } = useApp();
  const list = [info.activeYear, ...(info.archivedYears ?? []).filter((y) => y !== info.activeYear)].sort((a, b) => b - a);
  if (list.length < 2) return null;
  return (
    <select aria-label="Año" value={year} onChange={(e) => onChange(Number(e.target.value))}>
      {list.map((y) => (
        <option key={y} value={y}>
          {y}
        </option>
      ))}
    </select>
  );
}

function Programar({ base, events, agreements, courseId, onClose }: { base: Base; events: Rec[]; agreements: Rec[]; courseId: string; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const ev = useTables(tablasDe(user).filter((t) => t === 'student_events'), { enabled: can(user, 'libro.view_fichas') });
  const activos = base.courses.filter((c) => c.status !== 'inactivo');
  const [curso, setCurso] = useState(courseId || (activos.length === 1 ? activos[0]!.id : ''));
  const [kind, setKind] = useState<KindReunion>('reunion_lineal');
  const [f, setF] = useState({ title: '', date: todayIso(), time: '', place: '' });
  const [gente, setGente] = useState<{ de: string; list: Participante[] } | null>(null);
  const course = base.cursos.get(curso);
  const registros = [...(ev.data.student_events ?? []), ...events];
  const sug = useMemo(() => (course ? sugeridos(course, [...base.users.values()], registros, kind) : []), [course, base.users, registros.length, kind]);
  const de = `${curso}|${kind}`;
  // Lo elegido vale para ese curso y tipo; mientras no se toque, son los sugeridos marcados.
  const lista = gente?.de === de ? gente.list : sug.filter((x) => x.marcado).map(({ user_id, nombre, cargo }) => ({ user_id, nombre, cargo }));
  const serie = course ? serieDe(events, curso, kind) : [];
  const title = f.title || (course ? `${KIND_LABEL[kind]} ${serie.length + 1}` : '');
  const abiertos = serie.flatMap((x) => acuerdosDe(agreements, x.id).filter(isOpen));
  const area = areaParaCrear(user, kind);
  const crear = async () => {
    const id = newId('cev_');
    const ok = await run(
      () =>
        sync.mutate([
          { table: 'course_events', op: 'upsert', id, expectedRev: 0, data: { course_id: curso, date: f.date, area, kind, status: 'registrado', title: title.trim(), time: f.time, place: f.place.trim(), summary: '', flags: { asistencia_pin: true }, details: { bloques: {} }, participants: lista } },
        ]),
      'Reunión programada.',
    );
    if (ok) navigate(`/libro/reuniones/${id}`);
  };
  return (
    <Modal title="Programar reunión" onClose={onClose} wide>
      <div className="form">
        <div className="reu-dos">
          <div className="field">
            <label htmlFor="reu-curso">Curso</label>
            <select id="reu-curso" value={curso} onChange={(e) => setCurso(e.target.value)}>
              <option value="">Elija…</option>
              {activos.map((c) => (
                <option key={c.id} value={c.id}>
                  {str(c.name)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="reu-tipo">Tipo</label>
            <select id="reu-tipo" value={kind} onChange={(e) => setKind(e.target.value as KindReunion)}>
              {(['reunion_lineal', 'reunion_apoderados'] as const)
                .filter((k) => areaParaCrear(user, k))
                .map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
            </select>
          </div>
        </div>
        <CamposReunion f={{ ...f, title }} onChange={setF} />
        {serie[0] ? (
          <p className="reu-aviso">
            La anterior fue «{str(serie[0].title)}» el {formatDate(serie[0].date)}
            {abiertos.length ? `, y ${abiertos.length === 1 ? 'queda 1 acuerdo' : `quedan ${abiertos.length} acuerdos`} por cumplir: se ${abiertos.length === 1 ? 'mostrará' : 'mostrarán'} al empezar.` : '.'}
          </p>
        ) : null}
        {course ? <ElegirParticipantes sugeridos={sug} users={usuariosActivos(base.users)} value={lista} onChange={(list) => setGente({ de, list })} /> : null}
        <div className="row end">
          <button className="lib-btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="lib-primary" disabled={!curso || !title.trim() || !f.date} onClick={() => void crear()}>
            Programar
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Una({ id, vista }: { id: string; vista: string }) {
  const r = useReunion(id);
  const base = useBase();
  if (vista === 'asistencia')
    return (
      <Page title="Marcar asistencia">
        <MarcarAsistencia id={id} e={r.e} titulo={r.e ? `${str(r.e.title)} · ${subtituloDe(r.e, base.cursos)}` : 'Reunión a la que fue invitado'} volver={r.e ? `/libro/reuniones/${encodeURIComponent(id)}` : '/libro/reuniones'} />
      </Page>
    );
  if (!r.e)
    return (
      <Page title="Reunión">
        <Status loading={r.loading} error={r.error} onRetry={() => void r.refresh()} />
        {r.loading ? null : <Empty>No se encontró la reunión o es de un curso que no tiene asignado.</Empty>}
      </Page>
    );
  return <Detalle r={r} e={r.e} base={base} vista={vista} />;
}

function Detalle({ r, e, base, vista }: { r: Reunion; e: Rec; base: Base; vista: string }) {
  const { user } = useApp();
  const kind = str(e.kind) as KindReunion;
  const curso = useCurso(base, str(e.course_id), r.anio, r.fuente, diasDe(e, base));
  const permisos = permisosDe(user, e);
  const c = useContenido(e, permisos.escribe && !r.archivada);
  const events = r.libro.course_events ?? [];
  const agreements = r.libro.agreements ?? [];
  const anterior = anteriorDe(events, e);
  const pendientes = pendientesAnteriores(events, agreements, e);
  const fuente = useMemo<FuenteCurso | null>(
    () => (can(user, 'libro.view_fichas') ? { students: curso.students, events: curso.events, attendance: curso.attendance, plans: r.fuente.plans ?? [], sit: curso.sit, desde: anterior ? str(anterior.date) : `${r.anio}-01-01`, hasta: str(e.date) } : null),
    [user, curso, r.fuente.plans, r.anio, anterior, e.date],
  );
  if (vista === 'acta') return <Acta e={e} base={base} agreements={agreements} anteriores={pendientes} casos={<CasosActa e={e} base={base} />} />;
  const contexto = () => contextoIA(c, base, kind, pendientes);
  return (
    <Page
      title={str(e.title) || KIND_LABEL[kind]!}
      subtitle={subtituloDe(e, base.cursos)}
      actions={
        <AccionesReunion
          e={e}
          c={c}
          permisos={permisos}
          agreements={agreements}
          soloLectura={r.archivada}
          avisos={() => ({
            avisa: [
              ...(asistentes(e, base.users).some((x) => x.estado === 'presente') ? [] : ['Nadie figura presente.']),
              ...(BLOQUES[kind].some((b) => c.texto(`bloques/${b.id}`).trim()) ? [] : ['El acta no tiene texto.']),
              ...(acuerdosDe(agreements, e.id).length ? [] : ['No hay acuerdos registrados: después del cierre no se pueden agregar.']),
            ],
          })}
        />
      }
    >
      <Status loading={r.loading && !r.e} error={r.error} onRetry={() => void r.refresh()} />
      <p className="reu-migas">
        <a href="#/libro/reuniones">Reuniones</a> · <EstadoReunion e={e} /> <a href={`#/cursos/${encodeURIComponent(str(e.course_id))}`}>Ficha del curso</a>
      </p>
      <AvisoCierre e={e} base={base} archivada={r.archivada} />
      {!cerrada(e) && !permisos.escribe ? <p className="reu-aviso">Puede leerla. Escriben quienes figuran como participantes.</p> : null}
      <div className="reu-grid">
        <div className="reu-col">
          <Legado e={e} />
          {BLOQUES[kind].map((b) => (
            <div key={b.id} className="reu-col">
              <BloqueTexto b={b} c={c} e={e} base={base} fuente={fuente} contextoIA={contexto} />
              {b.id === 'casos' ? <Casos c={c} base={base} curso={curso} /> : null}
            </div>
          ))}
          <Proxima c={c} />
          <BarraGuardado c={c} />
        </div>
        <aside className="reu-col">
          <Asistencia e={e} base={base} permisos={r.archivada ? { dirige: false, escribe: false, reabre: false } : permisos} />
          {pendientes.length ? (
            <section className="lib-card" aria-label="Acuerdos anteriores">
              <h2 className="lib-h2">Pendientes de reuniones anteriores</h2>
              <ListaAcuerdos acuerdos={pendientes} users={base.users} puede={can(user, 'libro.create_events') && !r.archivada} />
              {anterior ? (
                <a className="small" href={`#${rutaReunion(anterior)}`}>
                  Ver la reunión anterior
                </a>
              ) : null}
            </section>
          ) : null}
          <Acuerdos e={e} agreements={agreements} base={base} permisos={permisos} soloLectura={r.archivada} />
        </aside>
      </div>
    </Page>
  );
}

/** Texto de registros hechos con el formulario simple de la ficha del curso, para no perderlo de vista. */
function Legado({ e }: { e: Rec }) {
  const details = e.details && typeof e.details === 'object' ? Object.entries(e.details as Record<string, unknown>).filter(([k, v]) => typeof v === 'string' && v.trim() && !['proxima'].includes(k)) : [];
  if (!str(e.summary).trim() && !details.length) return null;
  return (
    <section className="lib-card">
      <h2 className="lib-h2">Registro inicial</h2>
      {str(e.summary).trim() ? <p className="pre">{str(e.summary)}</p> : null}
      {details.map(([k, v]) => (
        <p key={k} className="pre">
          <strong>{k.replace(/_/g, ' ')}:</strong> {String(v)}
        </p>
      ))}
    </section>
  );
}

function Casos({ c, base, curso }: { c: Contenido; base: Base; curso: Curso }) {
  const ids = Object.keys(c.campos).flatMap((k) => (/^casos\/[^/]+\/student_id$/.test(k) && c.campos[k] ? [k.split('/')[1]!] : []));
  const libres = curso.students.filter((s) => !ids.includes(s.id));
  if (!c.editable && !ids.length) return null;
  return (
    <section className="lib-card" aria-label="Estudiantes tratados">
      <h2 className="lib-h2">Estudiantes tratados</h2>
      {ids.map((id) => {
        const s = base.estudiantes.get(id);
        return (
          <div key={id} className="reu-caso">
            <div className="reu-cab">
              <a href={`#/estudiantes/${encodeURIComponent(id)}`}>
                <strong>{nombreLista(s) || 'Estudiante'}</strong>
              </a>
              {c.editable ? (
                <button className="icon" aria-label={`Quitar a ${nombreLista(s)}`} onClick={() => c.varios(quitarCaso(c.campos, id))}>
                  <X size={15} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <Texto c={c} campo={`casos/${id}/texto`} label="Situación" rows={2} />
            <Texto c={c} campo={`casos/${id}/medidas_texto`} label="Derivación o apoyo acordado" rows={2} />
          </div>
        );
      })}
      {c.editable && libres.length ? (
        <span className="row reu-agregar">
          <Plus size={15} aria-hidden="true" />
          <select aria-label="Agregar estudiante" value="" onChange={(e) => e.target.value && c.poner(`casos/${e.target.value}/student_id`, e.target.value)}>
            <option value="">Agregar estudiante…</option>
            {libres.map((s) => (
              <option key={s.id} value={s.id}>
                {nombreLista(s)}
              </option>
            ))}
          </select>
        </span>
      ) : null}
    </section>
  );
}

function Proxima({ c }: { c: Contenido }) {
  const fecha = c.texto('proxima/fecha');
  if (!c.editable && !fecha && !c.texto('proxima/temas')) return null;
  return (
    <section className="lib-card" aria-label="Próxima reunión">
      <h2 className="lib-h2">Próxima reunión</h2>
      {c.editable ? <TextInput label="Fecha" type="date" value={fecha} onChange={(v) => c.poner('proxima/fecha', v)} /> : <p>{formatDate(fecha, true)}</p>}
      <Texto c={c} campo="proxima/temas" label="Temas" rows={2} />
    </section>
  );
}

function contextoIA(c: Contenido, base: Base, kind: KindReunion, pendientes: Rec[]): string {
  const casos = Object.entries(c.campos).filter(([k, v]) => /^casos\/.+\/(texto|medidas_texto)$/.test(k) && typeof v === 'string' && v.trim());
  return [
    ...BLOQUES[kind].filter((b) => c.texto(`bloques/${b.id}`).trim()).map((b) => `${b.label}: ${c.texto(`bloques/${b.id}`)}`),
    ...casos.map(([, v]) => `Caso de un estudiante: ${String(v)}`),
    ...(pendientes.length ? [`Acuerdos anteriores abiertos: ${pendientes.map((a) => str(a.text)).join('; ')}`] : []),
  ].join('\n');
}

