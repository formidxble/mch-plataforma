/**
 * Consejo de promoción (Decreto 67/2018, arts. 10 y 11). La lista muestra quién requiere análisis según las notas y la
 * asistencia cargadas; el consejo registra el informe, la decisión fundada y las medidas de cada estudiante. La plataforma
 * calcula y propone: decide el consejo.
 */
import { ExternalLink as Link, FileSpreadsheet, FileUp, Gavel, Plus, RefreshCw, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { roleAreas } from '../../../../../../../backends/shared/rbac';
import { formatDate, todayIso } from '../../../../lib/dates';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import {
  anioDe,
  aplicaDecreto,
  BASE_NOTAS,
  brechas,
  casoNuevo,
  casosDe,
  CRITERIOS,
  D67,
  ESTADO_LABEL,
  estudiantesDelCurso,
  fmtNota,
  fmtPct,
  MEDIDAS,
  opPlanDec67,
  pendientesDeCierre,
  planDelConsejo,
  repitenciasAcordadas,
  RESOLUCION_LABEL,
  resumenCurso,
  situaciones,
  textoBrecha,
  textoDias,
  type Caso,
  type Dias,
  type Resolucion,
  type Situacion,
} from '../../../../lib/libroConsejo';
import { coincideEstudiante, documentoData, nombreLista, tipoDeEvento } from '../../../../lib/libroRegistro';
import { agregarTexto, areaParaCrear, asistentes, BLOQUES, cerrada, permisosDe, quitarCaso, rutaReunion, serieDe, sugeridos, type Participante } from '../../../../lib/libroReuniones';
import { can } from '../../../../lib/nav';
import { newId, type Rec } from '../../../../lib/sync';
import { buildXlsx } from '../../../../lib/xlsx';
import { str, useApp, useTables } from '../../../../ui/context';
import { Badge, downloadBase64, Empty, fileToBase64, MAX_UPLOAD_BYTES, Modal, Page, Status } from '../../../../ui/kit';
import { match, navigate } from '../../../../ui/router';
import { Anios, MarcarHoy } from '../reuniones';
import { Acta } from '../reuniones/Acta';
import { useContenido, type Contenido } from '../reuniones/contenido';
import { diasDe, tablasDe, useBase, useCurso, useReunion, type Base, type Curso, type Reunion } from '../reuniones/datos';
import { AccionesReunion, Acuerdos, Asistencia, AvisoCierre, BarraGuardado, BloqueTexto, BorradorIA, CamposReunion, ElegirParticipantes, EstadoReunion, MarcarAsistencia, subtituloDe, Texto, usuariosActivos } from '../reuniones/piezas';
import { CasoActa, MarcoActa } from './ActaCasos';
import { Repitentes, useMarcar } from './Repitentes';

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export default function Consejo({ path }: { path: string }) {
  const m = match('/libro/consejo/:id', path) ?? match('/libro/consejo/:id/:vista', path);
  if (m?.id) return <Uno key={m.id} id={m.id} vista={m.vista ?? ''} />;
  return <Lista />;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function Decreto() {
  return (
    <details className="lib-card con-decreto">
      <summary>Qué pide el Decreto 67 para promover</summary>
      <ul>
        <li>Todas las asignaturas aprobadas (nota {fmtNota(D67.aprobacion)} o más).</li>
        <li>Con una reprobada, promedio final {fmtNota(D67.promedioCon1)} o más, incluida esa asignatura.</li>
        <li>Con dos reprobadas, promedio final {fmtNota(D67.promedioCon2)} o más, incluidas ambas.</li>
        <li>Asistencia de {D67.asistencia} % o más de los días de clases. Con menos, puede autorizar el director junto al jefe técnico, consultando al Consejo de Profesores.</li>
        <li>Religión, Orientación y Consejo de Curso no inciden (art. 7).</li>
      </ul>
      <p>
        Quien no cumple no repite automáticamente: se analiza su caso y se decide de manera fundada, con información de distintos momentos y la visión del estudiante y su familia (art. 11). En prebásica no hay repitencia.{' '}
        <a href={D67.url} target="_blank" rel="noopener noreferrer">
          Texto oficial <Link size={13} aria-hidden="true" />
        </a>
      </p>
    </details>
  );
}

const TONO = { requiere: 'danger', atencion: 'warn', cumple: 'ok', sin_datos: 'neutral' } as const;

function Lista() {
  const { user, info } = useApp();
  const base = useBase();
  // Recién abierto el libro nuevo, lo que se decide es la promoción del año que terminó.
  const [year, setYear] = useState(() => (todayIso() < `${info.activeYear}-03-01` && (info.archivedYears ?? []).includes(info.activeYear - 1) ? info.activeYear - 1 : info.activeYear));
  const t = useTables(tablasDe(user), { year });
  const otro = useTables(['course_events'], { enabled: year !== info.activeYear });
  const [dias, setDias] = useState('');
  const [q, setQ] = useState('');
  const [solo, setSolo] = useState(false);
  const [iniciar, setIniciar] = useState<Rec | null>(null);
  const forzar = Number(dias) >= 1 && Number(dias) <= 300;
  const nDias = forzar ? Number(dias) : base.dias;
  const cursos = useMemo(() => base.courses.filter((c) => c.status !== 'inactivo' && aplicaDecreto(c)), [base.courses]);
  const filas = useMemo(
    () =>
      cursos.map((course) => {
        const students = estudiantesDelCurso(base.students, course.id, year, info.activeYear).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b)));
        const sit = situaciones(students, t.data.grades ?? [], t.data.attendance ?? [], { n: nDias, forzar });
        return { course, students, sit, r: resumenCurso(course, students, sit) };
      }),
    [cursos, base.students, t.data.grades, t.data.attendance, nDias, forzar, year, info.activeYear],
  );
  // Un consejo del año que terminó puede haberse hecho con el libro nuevo ya abierto.
  const eventos = [...(t.data.course_events ?? []), ...(otro.data.course_events ?? [])];
  const consejos = eventos.filter((e) => e.kind === 'consejo_evaluacion' && anioDe(e) === year);
  const vigente = year === info.activeYear || year === info.activeYear - 1;
  const puede = !!areaParaCrear(user, 'consejo_evaluacion') && vigente;
  const acordadas = repitenciasAcordadas(eventos, year);
  const marca = vigente && can(user, 'libro.edit_fichas');
  const marcar = useMarcar(year);
  const total = (f: (r: (typeof filas)[number]['r']) => number) => filas.reduce((n, x) => n + f(x.r), 0);
  const parciales = filas.reduce((n, x) => n + [...x.sit.values()].filter((y) => y.base === 'primer_semestre' || y.base === 'segundo_semestre').length, 0);
  const cargando = t.loading && !(t.data.grades ?? []).length;
  const visibles = filas
    .map((x) => ({ ...x, lista: x.students.filter((s) => ['requiere', 'atencion'].includes(x.sit.get(s.id)!.estado) && coincideEstudiante(s, q)) }))
    .filter((x) => (!solo && !q.trim()) || x.lista.length);
  const excel = () => {
    const rows = filas.flatMap((x) => x.students.filter((s) => x.sit.get(s.id)!.motivos.length).map((s) => [str(x.course.name), nombreLista(s), ESTADO_LABEL[x.sit.get(s.id)!.estado], x.sit.get(s.id)!.promedio, x.sit.get(s.id)!.asistencia?.pct ?? '', x.sit.get(s.id)!.motivos.join(' | '), BASE_NOTAS[x.sit.get(s.id)!.base]]));
    const repiten = filas.flatMap((x) => x.students.filter((s) => acordadas.has(s.id)).map((s) => [str(x.course.name), nombreLista(s), acordadas.get(s.id)!.directa ? 'Marcado directamente' : `Consejo del ${formatDate(acordadas.get(s.id)!.date)}`, acordadas.get(s.id)!.texto]));
    downloadBytes(`consejo-promocion-${year}.xlsx`, buildXlsx([{ name: 'Repiten', rows: [['Curso', 'Estudiante', 'Origen', 'Fundamento'], ...repiten] }, { name: 'Requieren análisis', rows: [['Curso', 'Estudiante', 'Situación', 'Promedio', 'Asistencia %', 'Motivos', 'Notas usadas'], ...rows] }]), XLSX_MIME);
  };
  return (
    <Page
      title="Consejo de promoción"
      subtitle="Quién requiere análisis según el Decreto 67"
      actions={
        <button className="lib-btn" onClick={excel} disabled={!filas.length}>
          <FileSpreadsheet size={16} aria-hidden="true" /> Descargar Excel
        </button>
      }
    >
      <Status loading={t.loading || base.loading} error={t.error ?? base.error} onRetry={() => void t.refresh()} />
      <MarcarHoy events={consejos} base={base} />
      <Repitentes year={year} filas={filas} acordadas={acordadas} users={base.users} puede={marca} marcar={marcar} />
      <Decreto />
      <section className="lib-card" style={{ marginBottom: 14 }}>
        <div className="lib-filtros" style={{ marginBottom: 0 }}>
          <div className="lib-buscar">
            <input type="search" placeholder="Buscar estudiante" aria-label="Buscar estudiante" style={{ paddingLeft: 12 }} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Anios year={year} onChange={setYear} />
          <label className="lib-check">
            Días de clases del año
            <input type="number" className="con-num" min={1} max={300} value={dias} placeholder={String(base.dias)} onChange={(e) => setDias(e.target.value)} />
          </label>
          <label className="lib-check">
            <input type="checkbox" checked={solo} onChange={(e) => setSolo(e.target.checked)} /> Solo cursos con casos
          </label>
        </div>
      </section>
      <p data-testid="consejo-total">
        <strong>{plural(total((r) => r.requieren), 'estudiante requiere', 'estudiantes requieren')} análisis</strong>: {total((r) => r.porNotas)} por notas y {total((r) => r.porAsistencia)} por asistencia{total((r) => r.ambos) ? `, incluidos ${total((r) => r.ambos)} por ambas razones` : ''}.
      </p>
      {!cargando && total((r) => r.sinDatos) ? <p className="muted small">{plural(total((r) => r.sinDatos), 'estudiante no tiene', 'estudiantes no tienen')} notas ni asistencia cargadas: no se puede calcular su situación.</p> : null}
      {forzar ? null : <p className="muted small">La asistencia se calcula con {textoDias({ n: nDias })}. Si escribe los días de clases, se usan esos para todos.</p>}
      {!cargando && parciales ? (
        <p className="reu-aviso">
          {plural(parciales, 'estudiante tiene', 'estudiantes tienen')} notas de un solo semestre: la lista es provisoria hasta cargar las notas finales.
        </p>
      ) : null}
      <div className="con-cursos">
        {visibles.map((x) => {
          const suyos = consejos.filter((e) => e.course_id === x.course.id);
          return (
            <details key={x.course.id} className="lib-card nopad con-curso" open={!!q.trim() || undefined}>
              <summary>
                <strong>{str(x.course.name)}</strong>
                {x.r.requieren ? <Badge tone="danger">{plural(x.r.requieren, 'requiere análisis', 'requieren análisis')}</Badge> : <Badge tone="ok">Sin casos</Badge>}
                <span className="muted small">{plural(x.r.total, 'estudiante', 'estudiantes')}</span>
                {suyos.length ? <Badge tone={suyos.every(cerrada) ? 'neutral' : 'info'}>{suyos.every(cerrada) ? 'Consejo cerrado' : 'Consejo abierto'}</Badge> : null}
              </summary>
              <div>
                {x.lista.length ? (
                  <ul className="con-lista">
                    {x.lista
                      .slice()
                      .sort((a, b) => Number(x.sit.get(b.id)!.estado === 'requiere') - Number(x.sit.get(a.id)!.estado === 'requiere'))
                      .map((s) => {
                        const y = x.sit.get(s.id)!;
                        return (
                          <li key={s.id}>
                            <a href={`#/estudiantes/${encodeURIComponent(s.id)}`}>{nombreLista(s)}</a> <Badge tone={TONO[y.estado]}>{ESTADO_LABEL[y.estado]}</Badge> {acordadas.has(s.id) ? <Badge tone="danger">Repite</Badge> : null}
                            {y.motivos.map((m) => (
                              <small key={m} className="muted">
                                {m}
                              </small>
                            ))}
                            <small className="muted">Calculado con {BASE_NOTAS[y.base]}.</small>
                            {marca && !acordadas.has(s.id) ? (
                              <button className="lib-btn sm" onClick={() => void marcar(s, x.course.id, 'repite')}>
                                Marcar que repite
                              </button>
                            ) : null}
                          </li>
                        );
                      })}
                  </ul>
                ) : (
                  <p className="muted">Nadie requiere análisis con los datos cargados.</p>
                )}
                <div className="row wrap">
                  {suyos.map((e) => (
                    <a key={e.id} className="lib-btn sm" href={`#${rutaReunion(e)}`}>
                      {str(e.title) || 'Consejo'} · {formatDate(e.date)}
                    </a>
                  ))}
                  {puede ? (
                    <button className="lib-btn sm" onClick={() => setIniciar(x.course)}>
                      <Gavel size={14} aria-hidden="true" /> Iniciar consejo
                    </button>
                  ) : null}
                </div>
              </div>
            </details>
          );
        })}
      </div>
      {!visibles.length && !cargando ? <p className="lib-vacio">{q.trim() ? 'Sin resultados.' : 'No hay cursos con casos.'}</p> : null}
      {!puede && !cargando ? <p className="muted small">El consejo lo inicia UTP, dirección, convivencia o PIE. Si lo agregan como participante, podrá escribir en él.</p> : null}
      {iniciar ? <Iniciar course={iniciar} base={base} year={year} dias={{ n: nDias, forzar }} fila={filas.find((x) => x.course.id === iniciar.id)!} registros={[...(t.data.student_events ?? []), ...(t.data.course_events ?? [])]} previos={serieDe(consejos, iniciar.id, 'consejo_evaluacion').length} onClose={() => setIniciar(null)} /> : null}
    </Page>
  );
}

function Iniciar({ course, base, year, dias, fila, registros, previos, onClose }: { course: Rec; base: Base; year: number; dias: Dias; fila: { students: Rec[]; sit: Map<string, Situacion> }; registros: Rec[]; previos: number; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const sug = useMemo(() => sugeridos(course, [...base.users.values()], registros, 'consejo_evaluacion'), [course, base.users, registros.length]);
  const [f, setF] = useState({ title: `Consejo de promoción ${year}${previos ? ` (${previos + 1})` : ''}`, date: todayIso(), time: '', place: '' });
  const [gente, setGente] = useState<Participante[] | null>(null);
  const lista = gente ?? sug.filter((x) => x.marcado).map(({ user_id, nombre, cargo }) => ({ user_id, nombre, cargo }));
  const casos = fila.students.filter((s) => fila.sit.get(s.id)!.estado === 'requiere');
  const crear = async () => {
    const id = newId('cev_');
    const ok = await run(
      () =>
        sync.mutate([
          {
            table: 'course_events',
            op: 'upsert',
            id,
            expectedRev: 0,
            data: { course_id: course.id, date: f.date, area: areaParaCrear(user, 'consejo_evaluacion'), kind: 'consejo_evaluacion', status: 'registrado', title: f.title.trim(), time: f.time, place: f.place.trim(), anio: year, summary: '', flags: { asistencia_pin: true }, details: { base: { dias: dias.n, forzado: !!dias.forzar }, bloques: {}, casos: casos.map((s) => casoNuevo(s.id, fila.sit.get(s.id))) }, participants: lista },
          },
        ]),
      'Consejo iniciado.',
    );
    if (ok) navigate(`/libro/consejo/${id}`);
  };
  return (
    <Modal title={`Consejo de promoción · ${str(course.name)}`} onClose={onClose} wide>
      <div className="form">
        <CamposReunion f={f} onChange={setF} />
        <p className="reu-aviso">
          Se {casos.length === 1 ? 'incluye' : 'incluyen'} {plural(casos.length, 'estudiante que requiere análisis', 'estudiantes que requieren análisis')}. Después puede agregar o quitar.
        </p>
        <ElegirParticipantes sugeridos={sug} users={usuariosActivos(base.users)} value={lista} onChange={setGente} />
        <div className="row end">
          <button className="lib-btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="lib-primary" disabled={!f.title.trim() || !f.date} onClick={() => void crear()}>
            Iniciar consejo
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Uno({ id, vista }: { id: string; vista: string }) {
  const r = useReunion(id);
  const base = useBase();
  if (vista === 'asistencia')
    return (
      <Page title="Marcar asistencia">
        <MarcarAsistencia id={id} e={r.e} titulo={r.e ? `${str(r.e.title)} · ${subtituloDe(r.e, base.cursos)}` : 'Consejo al que fue invitado'} volver={r.e ? `/libro/consejo/${encodeURIComponent(id)}` : '/libro/consejo'} />
      </Page>
    );
  if (!r.e)
    return (
      <Page title="Consejo de promoción">
        <Status loading={r.loading} error={r.error} onRetry={() => void r.refresh()} />
        {r.loading ? null : <Empty>No se encontró el consejo o es de un curso que no tiene asignado.</Empty>}
      </Page>
    );
  return <Detalle r={r} e={r.e} base={base} vista={vista} />;
}

/** El caso con lo que falta guardar. */
const casoDe = (c: Contenido, id: string): Caso => ({ ...Object.fromEntries(Object.entries(c.campos).flatMap(([k, v]) => (k.startsWith(`casos/${id}/`) && v !== undefined ? [[k.split('/')[2]!, v]] : []))), student_id: id }) as Caso;
const idsDe = (c: Contenido) => Object.keys(c.campos).flatMap((k) => (/^casos\/[^/]+\/student_id$/.test(k) && c.campos[k] ? [k.split('/')[1]!] : []));

function Detalle({ r, e, base, vista }: { r: Reunion; e: Rec; base: Base; vista: string }) {
  const { user } = useApp();
  const curso = useCurso(base, str(e.course_id), r.anio, r.fuente, diasDe(e, base));
  const permisos = permisosDe(user, e);
  const c = useContenido(e, permisos.escribe && !r.archivada);
  const agreements = r.libro.agreements ?? [];
  const plans = [...(r.activo.plans ?? []), ...(r.archivada ? (r.libro.plans ?? []) : [])];
  const nombre = (id: string) => nombreLista(base.estudiantes.get(id));
  const ids = idsDe(c).sort((a, b) => nombre(a).localeCompare(nombre(b)));
  const casos = ids.map((id) => casoDe(c, id));
  const bloques = BLOQUES.consejo_evaluacion;
  if (vista === 'acta')
    return (
      <Acta
        e={e}
        base={base}
        agreements={agreements}
        anteriores={[]}
        medio={<MarcoActa dias={diasDe(e, base)} casos={casosDe(e)} nombre={nombre} />}
        casos={casosDe(e)
          .sort((a, b) => nombre(a.student_id).localeCompare(nombre(b.student_id)))
          .map((x) => (
            <CasoActa key={x.student_id} caso={x} nombre={nombre(x.student_id)} />
          ))}
      />
    );
  const cuenta = (v: Resolucion) => casos.filter((x) => (x.resolucion ?? '') === v).length;
  const faltan = curso.students.filter((s) => curso.sit.get(s.id)!.estado === 'requiere' && !ids.includes(s.id));
  const libres = curso.students.filter((s) => !ids.includes(s.id));
  const agregar = (list: string[]) => c.varios(Object.fromEntries(list.flatMap((id) => Object.entries(casoNuevo(id, curso.sit.get(id))).map(([k, v]) => [`casos/${id}/${k}`, v]))));
  const contexto = () => [...bloques.map((b) => c.texto(`bloques/${b.id}`)), `Estudiantes analizados: ${casos.length}. Se promueven: ${cuenta('promueve')}. Repiten: ${cuenta('repite')}.`, ...casos.map((x) => `Caso: ${[...(x.motivos ?? []), RESOLUCION_LABEL[x.resolucion ?? ''], x.texto].filter(Boolean).join('. ')}`)].filter(Boolean).join('\n');
  return (
    <Page
      title={str(e.title) || 'Consejo de promoción'}
      subtitle={subtituloDe(e, base.cursos)}
      actions={
        <AccionesReunion
          e={e}
          c={c}
          permisos={permisos}
          agreements={agreements}
          soloLectura={r.archivada}
          avisos={() => {
            const p = pendientesDeCierre(casos);
            return {
              ...(p.sinResolucion.length ? { impide: `Falta la resolución de: ${p.sinResolucion.map(nombre).join('; ')}.` } : {}),
              avisa: [
                ...(p.sinFundamento.length ? [`Sin fundamento escrito (el decreto pide una decisión fundada): ${p.sinFundamento.map(nombre).join('; ')}.`] : []),
                ...(faltan.length ? [`${plural(faltan.length, 'estudiante que requiere análisis no está', 'estudiantes que requieren análisis no están')} en este consejo.`] : []),
                ...(asistentes(e, base.users).some((x) => x.estado === 'presente') ? [] : ['Nadie figura presente.']),
              ],
            };
          }}
        />
      }
    >
      <Status loading={false} error={r.error} onRetry={() => void r.refresh()} />
      <p className="reu-migas">
        <a href="#/libro/consejo">Consejo de promoción</a> · <EstadoReunion e={e} /> <a href={`#/cursos/${encodeURIComponent(str(e.course_id))}`}>Ficha del curso</a>
      </p>
      <AvisoCierre e={e} base={base} archivada={r.archivada} />
      {!cerrada(e) && !permisos.escribe ? <p className="reu-aviso">Puede leerlo. Escriben quienes figuran como participantes.</p> : null}
      <div className="reu-grid">
        <div className="reu-col">
          <Decreto />
          <BloqueTexto b={bloques[0]!} c={c} e={e} base={base} fuente={null} contextoIA={contexto} />
          <section className="lib-card" aria-label="Resumen de resoluciones">
            <div className="reu-cab">
              <h2 className="lib-h2">Estudiantes analizados</h2>
              <span className="con-chips" style={{ margin: 0 }}>
                <Badge tone="ok">{plural(cuenta('promueve'), 'se promueve', 'se promueven')}</Badge>
                <Badge tone="danger">{plural(cuenta('repite'), 'repite', 'repiten')}</Badge>
                <Badge tone="neutral">{plural(cuenta(''), 'pendiente', 'pendientes')}</Badge>
              </span>
            </div>
            <p className="muted small">La asistencia se calculó con {textoDias(diasDe(e, base))}. Las cifras son una ayuda: la decisión es del consejo.</p>
            {c.editable ? (
              <div className="row wrap">
                {faltan.length ? (
                  <button className="lib-btn sm" onClick={() => agregar(faltan.map((s) => s.id))}>
                    <Plus size={14} aria-hidden="true" /> Agregar a {faltan.length} que {faltan.length === 1 ? 'requiere' : 'requieren'} análisis
                  </button>
                ) : null}
                <select aria-label="Agregar estudiante" value="" style={{ width: 'auto', maxWidth: '100%' }} onChange={(ev) => ev.target.value && agregar([ev.target.value])}>
                  <option value="">Agregar otro estudiante…</option>
                  {libres.map((s) => (
                    <option key={s.id} value={s.id}>
                      {nombreLista(s)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </section>
          {ids.map((id) => (
            <CasoCard key={id} id={id} caso={casoDe(c, id)} c={c} e={e} r={r} base={base} curso={curso} plan={planDelConsejo(plans, e.id, id)} abierto={ids.length === 1} />
          ))}
          {!ids.length ? <p className="lib-vacio">Agregue a los estudiantes que se analizarán.</p> : null}
          <BloqueTexto b={bloques[1]!} c={c} e={e} base={base} fuente={null} contextoIA={contexto} />
          <BarraGuardado c={c} />
        </div>
        <aside className="reu-col">
          <Asistencia e={e} base={base} permisos={r.archivada ? { dirige: false, escribe: false, reabre: false } : permisos} />
          <Acuerdos e={e} agreements={agreements} base={base} permisos={permisos} soloLectura={r.archivada} />
          <ActaFirmada e={e} evidences={r.libro.evidences ?? []} soloLectura={r.archivada} />
        </aside>
      </div>
    </Page>
  );
}

const TONO_RES: Record<string, 'ok' | 'danger' | 'neutral'> = { promueve: 'ok', repite: 'danger', '': 'neutral' };

function CasoCard({ id, caso, c, e, r, base, curso, plan, abierto }: { id: string; caso: Caso; c: Contenido; e: Rec; r: Reunion; base: Base; curso: Curso; plan: Rec | undefined; abierto: boolean }) {
  const { user } = useApp();
  const s = base.estudiantes.get(id);
  const sit = curso.sit.get(id);
  const k = (f: keyof Caso) => `casos/${id}/${f}`;
  const br = useMemo(() => brechas(id, curso.sit), [id, curso.sit]);
  const ev = curso.events.filter((x) => x.student_id === id && x.status !== 'anulado');
  const n = (t: string) => ev.filter((x) => x.restricted !== true && tipoDeEvento(x) === t).length;
  const planes = (r.fuente.plans ?? []).filter((p) => p.scope_id === id && !['cerrado', 'finalizado', 'anulado', 'inactivo'].includes(str(p.status))).length;
  const reservados = ev.filter((x) => x.restricted === true).length;
  const antecedentes = [
    obj(s?.flags).pie === true ? 'Participa en PIE' : '',
    planes ? plural(planes, 'plan de apoyo vigente', 'planes de apoyo vigentes') : 'Sin planes de apoyo',
    plural(n('entrevista'), 'entrevista', 'entrevistas'),
    plural(n('anotacion_pos'), 'anotación positiva', 'anotaciones positivas'),
    plural(n('anotacion_neg'), 'anotación negativa', 'anotaciones negativas'),
    reservados ? plural(reservados, 'registro reservado', 'registros reservados') : '',
  ].filter(Boolean);
  const cambio = !!sit && c.editable && (JSON.stringify(sit.motivos) !== JSON.stringify(caso.motivos ?? []) || sit.promedio !== (caso.promedio ?? null) || (sit.asistencia?.pct ?? null) !== (caso.asistencia ?? null));
  const medidas = caso.medidas ?? [];
  const contexto = (criterio: string) => () =>
    [`Criterio: ${criterio}`, `Situación: ${(caso.motivos ?? []).join('. ') || 'cumple los requisitos, se analiza por riesgo'}`, `Antecedentes: ${antecedentes.join(', ')}`, `Comparación con el curso:\n${textoBrecha(br)}`, ...CRITERIOS.filter((x) => str(caso[x.id])).map((x) => `${x.label}: ${str(caso[x.id])}`), caso.vision_estudiante ? `Visión del estudiante: ${caso.vision_estudiante}` : '', caso.vision_apoderado ? `Visión del apoderado: ${caso.vision_apoderado}` : ''].filter(Boolean).join('\n');
  const usar = (campo: string, t: string) => c.poner(campo, agregarTexto(c.texto(campo), t));
  return (
    <details className="lib-card con-caso" open={abierto || undefined} aria-label={nombreLista(s)}>
      <summary>
        <strong>{nombreLista(s) || 'Estudiante'}</strong>
        <span className="muted small">
          Promedio {fmtNota(caso.promedio ?? null)} · Asistencia {fmtPct(caso.asistencia ?? null)}
        </span>
        <Badge tone={TONO_RES[caso.resolucion ?? ''] ?? 'neutral'}>{RESOLUCION_LABEL[caso.resolucion ?? '']}</Badge>
      </summary>
      <ul className="reu-avisos">
        {(caso.motivos ?? []).map((m) => (
          <li key={m}>{m}</li>
        ))}
        {!caso.motivos?.length ? <li>Cumple los requisitos con los datos cargados; se analiza a pedido del consejo.</li> : null}
      </ul>
      {cambio ? (
        <p>
          <button className="lib-btn sm" onClick={() => c.varios({ [k('motivos')]: sit.motivos, [k('promedio')]: sit.promedio, [k('asistencia')]: sit.asistencia?.pct ?? null })}>
            <RefreshCw size={14} aria-hidden="true" /> Actualizar con los datos vigentes
          </button>
        </p>
      ) : null}
      <p className="con-chips">
        {antecedentes.map((x) => (
          <span key={x} className="reg-tag info">
            {x}
          </span>
        ))}
        <a href={`#/estudiantes/${encodeURIComponent(id)}`}>Ver ficha</a>
      </p>
      {br.length ? (
        <details>
          <summary>Comparación con el curso</summary>
          <div className="table-wrap">
            <table className="con-brecha">
              <thead>
                <tr>
                  <th>Asignatura</th>
                  <th>Estudiante</th>
                  <th>Curso</th>
                  <th>Diferencia</th>
                  <th>Curso bajo 4,0</th>
                </tr>
              </thead>
              <tbody>
                {br.map((b) => (
                  <tr key={b.nombre}>
                    <td>
                      {b.nombre}
                      {b.incide ? '' : ' (no incide)'}
                    </td>
                    <td className={b.estudiante < D67.aprobacion ? 'bajo' : ''}>{fmtNota(b.estudiante)}</td>
                    <td>{fmtNota(b.curso)}</td>
                    <td>{b.diferencia === null ? '—' : `${b.diferencia > 0 ? '+' : ''}${fmtNota(b.diferencia)}`}</td>
                    <td>{b.bajoCuatro === null ? '—' : `${b.bajoCuatro} %`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
      <div style={{ marginTop: 14 }}>
        {CRITERIOS.map((x) => (
          <Texto
            key={x.id}
            c={c}
            campo={k(x.id)}
            label={x.label}
            ayuda={x.ayuda}
            rows={3}
            pie={
              c.editable ? (
                <div className="row wrap">
                  {x.id === 'brecha' && br.length ? (
                    <button className="lib-btn sm" onClick={() => usar(k('brecha'), textoBrecha(br))}>
                      Insertar comparación
                    </button>
                  ) : null}
                  {can(user, 'libro.create_events') ? <BorradorIA base={base} instruccion="Redacta un párrafo breve y objetivo (máximo 6 líneas) para el informe de promoción de un estudiante, sobre el criterio indicado. No recomiendes si repite o no. Usa solo estos datos, sin inventar:" contexto={contexto(x.label)} proposito="consejo_informe" onUsar={(t) => usar(k(x.id), t)} /> : null}
                </div>
              ) : null
            }
          />
        ))}
        <Texto c={c} campo={k('vision_estudiante')} label="Visión del estudiante" rows={2} />
        <Texto c={c} campo={k('vision_apoderado')} label="Visión de su madre, padre o apoderado" rows={2} />
        <Texto
          c={c}
          campo={k('fuentes')}
          label="Fuentes y momentos considerados"
          ayuda="Notas, entrevistas, informes de especialistas, planes y su fecha."
          rows={2}
          pie={
            c.editable ? (
              <div>
                <button className="lib-btn sm" onClick={() => usar(k('fuentes'), antecedentes.join(', '))}>
                  Insertar antecedentes
                </button>
              </div>
            ) : null
          }
        />
      </div>
      <div className="con-resolucion">
        <fieldset className="con-opciones">
          <legend>Resolución</legend>
          {(['promueve', 'repite', ''] as const).map((v) => (
            <label key={v} className="lib-check">
              <input type="radio" name={`res-${id}`} checked={(caso.resolucion ?? '') === v} disabled={!c.editable} onChange={() => c.poner(k('resolucion'), v)} /> {RESOLUCION_LABEL[v]}
            </label>
          ))}
        </fieldset>
        <Texto c={c} campo={k('texto')} label="Fundamento de la decisión" rows={3} />
        <fieldset className="con-opciones" style={{ marginTop: 14 }}>
          <legend>Medidas de acompañamiento para el año siguiente</legend>
          {MEDIDAS.filter((m) => c.editable || medidas.includes(m.id)).map((m) => (
            <label key={m.id} className="lib-check">
              <input type="checkbox" checked={medidas.includes(m.id)} disabled={!c.editable} onChange={() => c.poner(k('medidas'), medidas.includes(m.id) ? medidas.filter((x) => x !== m.id) : [...medidas, m.id])} /> {m.label}
            </label>
          ))}
        </fieldset>
        <Texto c={c} campo={k('medidas_texto')} label="Otras medidas (una por línea)" rows={2} />
        <PlanCaso e={e} caso={caso} plan={plan} anio={r.anio} student={s} listo={!c.pendientes} />
      </div>
      {c.editable ? (
        <p className="row end">
          <button className="lib-btn sm reu-peligro" onClick={() => c.varios(quitarCaso(c.campos, id))}>
            <X size={14} aria-hidden="true" /> Quitar del consejo
          </button>
        </p>
      ) : null}
    </details>
  );
}

/** Medidas acordadas → plan de acompañamiento del estudiante. */
function PlanCaso({ e, caso, plan, anio, student, listo }: { e: Rec; caso: Caso; plan: Rec | undefined; anio: number; student: Rec | undefined; listo: boolean }) {
  const { user, info, sync, run } = useApp();
  const [busy, setBusy] = useState(false);
  if (plan)
    return (
      <p className="small">
        Plan de acompañamiento creado. <a href={`#/estudiantes/${encodeURIComponent(caso.student_id)}`}>Verlo en la ficha</a> (Apoyos)
      </p>
    );
  const hay = !!caso.medidas?.length || !!str(caso.medidas_texto).trim();
  if (!caso.resolucion || !hay || !student || !(can(user, 'libro.create_events') || can(user, 'libro.edit_fichas'))) return null;
  const areas = roleAreas(user.role);
  const crear = async () => {
    setBusy(true);
    await run(() => sync.mutate([opPlanDec67(e, caso, { courseId: str(student.course_id), area: areas.includes('utp') ? 'utp' : (areas[0] ?? ''), userId: user.id, plazo: `${anio + 1}-06-30` }, newId('pln_'))]), 'Plan de acompañamiento creado.');
    setBusy(false);
  };
  return (
    <div style={{ marginTop: 12 }}>
      <button className="lib-btn sm" disabled={busy || !listo} onClick={() => void crear()}>
        Crear plan de acompañamiento con estas medidas
      </button>
      <small className="muted block">
        Requiere la autorización del apoderado (art. 12).{info.activeYear === anio ? ` Quedará en el libro de ${anio}; si lo crea después del cambio de año, queda en el de ${anio + 1}.` : ''}
      </small>
    </div>
  );
}

function ActaFirmada({ e, evidences, soloLectura }: { e: Rec; evidences: Rec[]; soloLectura: boolean }) {
  const { user, call, run, sync } = useApp();
  const [busy, setBusy] = useState(false);
  const list = evidences.filter((x) => x.event_id === e.id);
  const subir = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const r = await run(
      async () =>
        call<{ record: Rec }>('API_LIBRO', 'files.upload', {
          ...documentoData(user, { scope: 'course', scopeId: str(e.course_id), courseId: str(e.course_id), file, title: `Acta firmada · ${str(e.title)}`, confidentiality: 'normal' }, newId),
          kind: 'acta_firmada',
          event_id: e.id,
          dataBase64: await fileToBase64(file),
        }),
      'Acta firmada guardada.',
    );
    if (r?.record) sync.absorb('evidences', [r.record]);
    setBusy(false);
  };
  const abrir = async (x: Rec) => {
    const r = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id: x.id }));
    if (r) downloadBase64(r.name, r.mimeType, r.dataBase64);
  };
  return (
    <section className="lib-card" aria-label="Acta firmada">
      <h2 className="lib-h2">Acta firmada</h2>
      {list.length ? (
        <ul className="reu-acuerdos">
          {list.map((x) => (
            <li key={x.id}>
              <span>{str(x.title) || str(x.file_name)}</span>
              <button className="lib-btn sm" onClick={() => void abrir(x)}>
                Descargar
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Imprima el acta, reúna las firmas y suba aquí el escaneo o una foto.</p>
      )}
      {can(user, 'libro.create_events') && !soloLectura ? (
        <div className="field">
          <label htmlFor="con-acta">
            <FileUp size={14} aria-hidden="true" /> {busy ? 'Subiendo…' : 'Subir acta firmada (máx. 10 MB)'}
          </label>
          <input
            id="con-acta"
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            disabled={busy}
            onChange={(ev) => {
              const input = ev.currentTarget;
              const file = input.files?.[0];
              if (file && file.size > MAX_UPLOAD_BYTES) input.setCustomValidity('El archivo supera los 10 MB.');
              else input.setCustomValidity('');
              if (input.reportValidity()) void subir(file).then(() => (input.value = ''));
            }}
          />
        </div>
      ) : null}
    </section>
  );
}
