/**
 * Reuniones de curso (`reunion_lineal`, `reunion_apoderados`) y piezas que comparten con el consejo de promoción: serie por
 * curso, participantes, datos por bloque para insertar en el acta y unión de lo que escriben dos personas a la vez. Sin E/S.
 */
import { roleAreas } from '../../../../backends/shared/rbac';
import { storedTotals } from '../../../../backends/shared/attendance';
import catalog from '../../../../schemas/event-catalog.json' with { type: 'json' };
import { isOpen } from './libroDiario';
import { anulado, etiquetaEvento, PERFIL, sensibleEv, tipoDeEvento } from './libroRegistro';
import { D67, fmtNota, fmtPct, type Situacion } from './libroConsejo';
import type { SessionUser } from './session';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
type Obj = Record<string, unknown>;
const esObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const obj = (v: unknown): Obj => (esObj(v) ? v : {});
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export type KindReunion = 'reunion_lineal' | 'reunion_apoderados' | 'consejo_evaluacion';
export const KIND_LABEL: Record<string, string> = { reunion_lineal: 'Reunión de nivel', reunion_apoderados: 'Reunión de apoderados', consejo_evaluacion: 'Consejo de promoción' };
export const esReunion = (e: Rec) => s(e.kind) in KIND_LABEL;
export const cerrada = (e: Obj) => Number(e.closed_at) > 0;
export const rutaReunion = (e: Rec) => `/libro/${e.kind === 'consejo_evaluacion' ? 'consejo' : 'reuniones'}/${encodeURIComponent(e.id)}`;

/** Área con que la persona crea este tipo de reunión, o '' si su perfil no puede. */
export function areaParaCrear(u: Pick<SessionUser, 'role' | 'perms'>, kind: KindReunion): string {
  if (u.role !== 'admin' && !u.perms.includes('libro.course_events')) return '';
  const areas = (catalog.courseEvents.kinds as Record<string, { areas: string[] }>)[kind]?.areas ?? [];
  return roleAreas(u.role).find((a) => areas.includes(a)) ?? '';
}

export interface Participante {
  user_id?: string;
  nombre: string;
  cargo: string;
  externo?: boolean;
}
export const participantesDe = (e: Obj): Participante[] =>
  (Array.isArray(e.participants) ? e.participants : []).map((p) => (typeof p === 'string' ? { user_id: p, nombre: '', cargo: '' } : { ...(obj(p).user_id ? { user_id: s(obj(p).user_id) } : { externo: true }), nombre: s(obj(p).nombre), cargo: s(obj(p).cargo) }));

const nombreDe = (u: Rec) => `${s(u.nombres)} ${s(u.apellidos)}`.trim() || s(u.email);
export const participante = (u: Rec, cargo = ''): Participante => ({ user_id: u.id, nombre: nombreDe(u), cargo: cargo || s(u.cargo) || (PERFIL[s(u.role)] ?? '') });

export interface Permisos {
  /** Cambia fecha, participantes y PIN, y cierra. */
  dirige: boolean;
  /** Escribe en los bloques. */
  escribe: boolean;
  reabre: boolean;
}

/** Lo que el servidor permite a esta persona (`reuniones_rules.ts`); aquí solo decide qué se muestra. */
export function permisosDe(u: Pick<SessionUser, 'id' | 'role' | 'perms'>, e: Rec): Permisos {
  const edita = u.role === 'admin' || u.perms.includes('libro.edit_fichas');
  const registra = u.role === 'admin' || u.perms.includes('libro.course_events');
  const manda = registra && (edita || e.author_id === u.id);
  const abierta = !cerrada(e);
  return { dirige: manda && abierta, escribe: abierta && (manda || (registra && participantesDe(e).some((p) => p.user_id === u.id))), reabre: edita && !abierta };
}

export interface Sugerido extends Participante {
  user_id: string;
  motivo: string;
  registros: number;
  marcado: boolean;
}

const LINEALES = ['directivo_utp', 'convivencia', 'admin'];

/**
 * Participantes sugeridos: profesor jefe, PIE del curso y quienes tienen registros en él; en reuniones de nivel, además,
 * los equipos de gestión y convivencia (sin marcar). `soloConRegistros` marca a quienes registraron (consejo, art. 11).
 */
export function sugeridos(course: Rec, users: Rec[], eventos: Rec[], kind: KindReunion): Sugerido[] {
  const n = new Map<string, number>();
  for (const e of eventos) if (e.course_id === course.id && !anulado(e) && s(e.author_id)) n.set(s(e.author_id), (n.get(s(e.author_id)) ?? 0) + 1);
  const pie = new Set([s(course.profesor_pie_id), ...(Array.isArray(course.equipo_pie_ids) ? course.equipo_pie_ids.map(s) : [])].filter(Boolean));
  const out: Sugerido[] = [];
  for (const u of users) {
    if (u.status === 'inactive' || u.status === 'inactivo') continue;
    const registros = n.get(u.id) ?? 0;
    const jefe = course.profesor_jefe_id === u.id;
    const delPie = pie.has(u.id);
    const lineal = LINEALES.includes(s(u.role));
    if (!jefe && !delPie && !registros && !lineal) continue;
    const motivo = jefe ? 'Profesor jefe' : delPie ? 'Equipo PIE del curso' : registros ? `${registros} ${registros === 1 ? 'registro' : 'registros'} en el curso` : (PERFIL[s(u.role)] ?? '');
    out.push({ ...participante(u, jefe ? 'Profesor jefe' : ''), user_id: u.id, motivo, registros, marcado: jefe || delPie || (kind === 'consejo_evaluacion' && registros > 0) });
  }
  const orden = (x: Sugerido) => (x.motivo === 'Profesor jefe' ? 0 : x.marcado ? 1 : 2);
  return out.sort((a, b) => orden(a) - orden(b) || b.registros - a.registros || a.nombre.localeCompare(b.nombre));
}

const cuando = (e: Rec) => `${s(e.date)} ${s(e.time) || '00:00'}`;
export const masReciente = (a: Rec, b: Rec) => cuando(b).localeCompare(cuando(a)) || b.rev - a.rev;

/** Reuniones vigentes de un curso y tipo, de la más nueva a la más antigua. */
export const serieDe = (events: Rec[], courseId: string, kind: string): Rec[] => events.filter((e) => e.course_id === courseId && e.kind === kind && !anulado(e)).sort(masReciente);

/** Reunión anterior de la misma serie. */
export function anteriorDe(events: Rec[], e: Rec): Rec | undefined {
  const serie = serieDe(events, s(e.course_id), s(e.kind));
  return serie.find((x) => x.id !== e.id && cuando(x) < cuando(e));
}

/** Acuerdos abiertos de las reuniones anteriores de la serie, para revisarlos al empezar. */
export function pendientesAnteriores(events: Rec[], agreements: Rec[], e: Rec): Rec[] {
  const previas = new Set(serieDe(events, s(e.course_id), s(e.kind)).filter((x) => x.id !== e.id && cuando(x) < cuando(e)).map((x) => x.id));
  return agreements.filter((a) => previas.has(s(a.event_id)) && isOpen(a)).sort((a, b) => (s(a.due_date) || '9999').localeCompare(s(b.due_date) || '9999'));
}

export const acuerdosDe = (agreements: Rec[], eventId: string) => agreements.filter((a) => a.event_id === eventId).sort((a, b) => (s(a.due_date) || '9999').localeCompare(s(b.due_date) || '9999'));

/** Estado del cumplimiento con su historial. */
export function opCumplimiento(a: Rec, status: string, userId: string, now: number, due = ''): MutateOp {
  return { table: 'agreements', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...a, status, ...(due ? { due_date: due } : {}), history: [...(Array.isArray(a.history) ? a.history : []), { at: now, by: userId, from: a.status, to: status }] } };
}

export function opAcuerdoNuevo(e: Rec, input: { text: string; due: string; responsible?: { id: string; nombre: string }; externo?: string }, id: string): MutateOp {
  return {
    table: 'agreements',
    op: 'upsert',
    id,
    expectedRev: 0,
    data: {
      scope_type: 'course',
      scope_id: e.course_id,
      course_id: e.course_id,
      event_id: e.id,
      text: input.text.trim(),
      due_date: input.due,
      responsible_id: input.responsible?.id ?? '',
      responsible_name: input.responsible?.nombre ?? input.externo ?? '',
      ...(input.externo ? { external_party: input.externo } : {}),
      status: 'pendiente',
      history: [],
    },
  };
}

export const ASISTENCIA_LABEL: Record<string, string> = { presente: 'Presente', justificado: 'Justificado', ausente: 'Ausente', '': 'Sin marcar' };
export const claveDe = (p: Participante) => p.user_id ?? `nombre:${p.nombre.toLowerCase()}`;

export interface FilaAsistencia extends Participante {
  clave: string;
  estado: string;
  /** Hora en que marcó con PIN. */
  at?: number;
  invitado: boolean;
}

/** Asistencia: lo marcado con PIN manda; lo demás lo anota a mano quien dirige (`attendance_manual`). */
export function asistentes(e: Rec, users: Map<string, Rec>): FilaAsistencia[] {
  const pin = new Map((Array.isArray(e.attendees) ? e.attendees : []).map((x) => [s(obj(x).user_id), Number(obj(x).at)] as const));
  const manual = obj(e.attendance_manual);
  const fila = (p: Participante, invitado: boolean): FilaAsistencia => {
    const at = p.user_id ? pin.get(p.user_id) : undefined;
    const clave = claveDe(p);
    return { ...p, nombre: p.nombre || nombreDe(users.get(p.user_id ?? '') ?? { id: '', rev: 0 }), clave, invitado, estado: at !== undefined ? 'presente' : s(manual[clave]), ...(at !== undefined ? { at } : {}) };
  };
  const lista = participantesDe(e);
  const ids = new Set(lista.map((p) => p.user_id));
  const otros = [...pin.keys()].filter((id) => !ids.has(id)).map((id) => participante(users.get(id) ?? { id, rev: 0 }));
  return [...lista.map((p) => fila(p, true)), ...otros.map((p) => fila(p, false))];
}

export interface Bloque {
  id: string;
  label: string;
  ayuda: string;
  datos?: 'vision' | 'casos' | 'asistencia' | 'academica';
  ia?: 'apertura' | 'cierre';
}

export const BLOQUES: Record<KindReunion, Bloque[]> = {
  reunion_lineal: [
    { id: 'apertura', label: 'Apertura', ayuda: 'Propósito de la reunión y revisión de los acuerdos anteriores.', ia: 'apertura' },
    { id: 'vision', label: 'a) Visión general del curso', ayuda: 'Clima, convivencia, fortalezas y preocupaciones.', datos: 'vision' },
    { id: 'casos', label: 'b) Casos relevantes y derivaciones', ayuda: 'Estudiantes que requieren seguimiento y su derivación.', datos: 'casos' },
    { id: 'asistencia', label: 'c) Asistencia y atrasos', ayuda: 'Inasistencias reiteradas, atrasos y contacto con las familias.', datos: 'asistencia' },
    { id: 'academica', label: 'd) Situación académica y apoyos', ayuda: 'Asignaturas descendidas, planes de apoyo y PIE.', datos: 'academica' },
    { id: 'cierre', label: 'Síntesis y cierre', ayuda: 'Decisiones, seguimiento y focos para la próxima reunión.', ia: 'cierre' },
  ],
  reunion_apoderados: [
    { id: 'temas', label: 'Temas tratados', ayuda: 'Tabla de la reunión y lo informado a las familias.' },
    { id: 'asistencia_familias', label: 'Asistencia de las familias', ayuda: 'Cuántas familias asistieron y cómo se informará al resto.' },
    { id: 'curso', label: 'Situación del curso', ayuda: 'Asistencia y resultados generales, sin nombrar estudiantes.', datos: 'vision' },
    { id: 'consultas', label: 'Consultas y propuestas de las familias', ayuda: 'Lo planteado y la respuesta comprometida.' },
    { id: 'cierre', label: 'Síntesis y cierre', ayuda: 'Decisiones y próximos pasos.', ia: 'cierre' },
  ],
  consejo_evaluacion: [
    { id: 'apertura', label: 'Apertura', ayuda: 'Propósito, antecedentes que se revisaron y forma de trabajo.', ia: 'apertura' },
    { id: 'cierre', label: 'Acuerdos generales y cierre', ayuda: 'Orientaciones para el curso y seguimiento de las medidas.', ia: 'cierre' },
  ],
};

export interface Dato {
  label: string;
  valor: string;
}
export interface DatosBloque {
  datos: Dato[];
  /** Detalle con estudiantes (no se ofrece en reuniones de apoderados). */
  lista: { studentId: string; texto: string }[];
  reservados: number;
}

export interface FuenteCurso {
  students: Rec[];
  events: Rec[];
  attendance: Rec[];
  plans: Rec[];
  sit: Map<string, Situacion>;
  /** Período de los registros: desde la reunión anterior (o el inicio del año) hasta la fecha de la reunión. */
  desde: string;
  hasta: string;
}

const planActivo = (p: Rec) => !['cerrado', 'finalizado', 'anulado', 'inactivo'].includes(s(p.status));

/** Datos de la plataforma para un bloque. Los registros reservados solo se cuentan. */
export function datosDeBloque(tipo: NonNullable<Bloque['datos']>, f: FuenteCurso): DatosBloque {
  const ids = new Set(f.students.map((x) => x.id));
  const ev = f.events.filter((e) => ids.has(s(e.student_id)) && !anulado(e) && s(e.date) >= f.desde && s(e.date) <= f.hasta);
  const abiertos = ev.filter((e) => !sensibleEv(e));
  const reservados = ev.length - abiertos.length;
  const cuenta = (list: Rec[]) => {
    const m = new Map<string, number>();
    for (const e of list) m.set(s(e.student_id), (m.get(s(e.student_id)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const de = (t: string) => abiertos.filter((e) => tipoDeEvento(e) === t);
  const sit = f.students.flatMap((x) => (f.sit.get(x.id) ? [{ id: x.id, x: f.sit.get(x.id)! }] : []));
  const proms = sit.flatMap(({ x }) => (x.promedio === null ? [] : [x.promedio]));
  const asis = sit.flatMap(({ x }) => (x.asistencia ? [x.asistencia.pct] : []));
  const media = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
  const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

  if (tipo === 'vision') {
    return {
      datos: [
        { label: 'Matrícula', valor: String(f.students.length) },
        { label: 'Con PIE', valor: String(f.students.filter((x) => obj(x.flags).pie === true).length) },
        { label: 'Promedio del curso', valor: fmtNota(media(proms)) },
        { label: 'Asistencia promedio', valor: fmtPct(media(asis)) },
        { label: 'Anotaciones positivas', valor: String(de('anotacion_pos').length) },
        { label: 'Anotaciones negativas', valor: String(de('anotacion_neg').length) },
        { label: 'Entrevistas', valor: String(de('entrevista').length) },
      ],
      lista: [],
      reservados: 0,
    };
  }
  if (tipo === 'casos') {
    const neg = cuenta(de('anotacion_neg')).filter(([, n]) => n >= 3);
    const der = de('derivacion');
    return {
      datos: [
        { label: 'Derivaciones', valor: String(der.length) },
        { label: 'Con 3 o más anotaciones negativas', valor: String(neg.length) },
        { label: 'Suspensiones', valor: String(de('suspension').length) },
        { label: 'Registros reservados', valor: String(reservados) },
      ],
      lista: [...der.map((e) => ({ studentId: s(e.student_id), texto: etiquetaEvento(e).label })), ...neg.map(([studentId, n]) => ({ studentId, texto: `${n} anotaciones negativas` }))],
      reservados,
    };
  }
  if (tipo === 'asistencia') {
    const atr = new Map<string, number>();
    for (const r of f.attendance) if (ids.has(s(r.student_id))) atr.set(s(r.student_id), (atr.get(s(r.student_id)) ?? 0) + storedTotals(r).atrasos);
    const bajo = sit.filter(({ x }) => x.porAsistencia).sort((a, b) => a.x.asistencia!.pct - b.x.asistencia!.pct);
    const tarde = [...atr].filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1]);
    return {
      datos: [
        { label: 'Asistencia promedio', valor: fmtPct(media(asis)) },
        { label: `Bajo ${D67.asistencia} %`, valor: String(bajo.length) },
        { label: 'Atrasos del año', valor: String([...atr.values()].reduce((a, b) => a + b, 0)) },
        { label: 'Con 5 o más atrasos', valor: String(tarde.length) },
      ],
      lista: [...bajo.map(({ id, x }) => ({ studentId: id, texto: `asistencia ${fmtPct(x.asistencia!.pct)}` })), ...tarde.map(([studentId, n]) => ({ studentId, texto: `${n} atrasos` }))],
      reservados: 0,
    };
  }
  const reprueban = sit.filter(({ x }) => x.reprobadas.length).sort((a, b) => b.x.reprobadas.length - a.x.reprobadas.length);
  const porAsignatura = new Map<string, number>();
  for (const { x } of reprueban) for (const a of x.reprobadas) porAsignatura.set(a.nombre, (porAsignatura.get(a.nombre) ?? 0) + 1);
  const peor = [...porAsignatura].sort((a, b) => b[1] - a[1])[0];
  return {
    datos: [
      { label: 'Promedio del curso', valor: fmtNota(media(proms)) },
      { label: 'Con asignaturas reprobadas', valor: String(reprueban.length) },
      ...(peor ? [{ label: 'Asignatura con más reprobados', valor: `${peor[0]} (${peor[1]})` }] : []),
      { label: 'Con plan de apoyo vigente', valor: String(new Set(f.plans.filter((p) => planActivo(p) && ids.has(s(p.scope_id))).map((p) => s(p.scope_id))).size) },
    ],
    lista: reprueban.map(({ id, x }) => ({ studentId: id, texto: `${plural(x.reprobadas.length, 'reprobada', 'reprobadas')} (${x.reprobadas.map((a) => `${a.nombre} ${fmtNota(a.final)}`).join(', ')}), promedio ${fmtNota(x.promedio)}` })),
    reservados: 0,
  };
}

/** Texto de los datos de un bloque, listo para insertar. */
export function textoDatos(d: DatosBloque, nombre: (id: string) => string, conLista: boolean): string {
  const lineas = [d.datos.map((x) => `${x.label}: ${x.valor}`).join(' · ')];
  if (conLista) for (const x of d.lista) lineas.push(`- ${nombre(x.studentId)}: ${x.texto}`);
  return lineas.join('\n');
}

export const agregarTexto = (actual: string, nuevo: string) => (actual.trim() ? `${actual.trimEnd()}\n${nuevo}` : nuevo);

// --- Dos personas escribiendo a la vez --------------------------------------------------------------------------------

/**
 * `details` como campos sueltos («bloques/vision», «casos/<estudiante>/texto»): se guarda y se compara campo por campo, así
 * dos personas en bloques distintos no se estorban.
 */
export type Campos = Record<string, unknown>;

export function aplanar(details: unknown): Campos {
  const out: Campos = {};
  for (const [k, v] of Object.entries(obj(details))) {
    if (k === 'bloques_por') continue;
    if (k === 'casos' && Array.isArray(v)) {
      for (const c of v.map(obj)) for (const [f, x] of Object.entries(c)) out[`casos/${s(c.student_id)}/${f}`] = x;
    } else if (esObj(v)) for (const [f, x] of Object.entries(v)) out[`${k}/${f}`] = x;
    else out[k] = v;
  }
  return out;
}

export function armar(campos: Campos): Obj {
  const out: Obj = {};
  const casos = new Map<string, Obj>();
  for (const [ruta, v] of Object.entries(campos)) {
    if (v === undefined) continue;
    const [a, b, c] = ruta.split('/') as [string, string?, string?];
    if (a === 'casos' && b && c) casos.set(b, { ...casos.get(b), [c]: v });
    else if (b) out[a] = { ...obj(out[a]), [b]: v };
    else out[a] = v;
  }
  // Un caso sin `student_id` es de alguien que otra persona quitó mientras tanto.
  if (casos.size || 'casos' in campos) out.casos = [...casos.values()].filter((x) => s(x.student_id));
  return out;
}

export interface Choque {
  campo: string;
  mio: unknown;
  suyo: unknown;
}

/**
 * Une mis cambios (`mios`, hechos sobre `base`) con lo vigente en el servidor. Si ambos cambiaron el mismo campo queda lo
 * del servidor y se informa el choque, para que la persona elija o recupere lo suyo.
 */
export function unir(base: Campos, mios: Campos, vigente: Campos): { campos: Campos; choques: Choque[] } {
  const campos: Campos = { ...vigente };
  const choques: Choque[] = [];
  for (const [k, v] of Object.entries(mios)) {
    if (same(v, vigente[k])) continue;
    if (same(vigente[k], base[k])) {
      if (v === undefined) delete campos[k];
      else campos[k] = v;
    } else if (!same(v, base[k])) choques.push({ campo: k, mio: v, suyo: vigente[k] });
  }
  return { campos, choques };
}

/** Quita un caso completo. */
export const quitarCaso = (campos: Campos, studentId: string): Campos => Object.fromEntries(Object.keys(campos).filter((k) => k.startsWith(`casos/${studentId}/`)).map((k) => [k, undefined]));

export interface FiltroLista {
  courseId: string;
  estado: 'todas' | 'abiertas' | 'cerradas';
  kind: string;
}
export const filtrar = (events: Rec[], f: FiltroLista): Rec[] =>
  events.filter((e) => (f.kind ? e.kind === f.kind : e.kind === 'reunion_lineal' || e.kind === 'reunion_apoderados') && !anulado(e) && (!f.courseId || e.course_id === f.courseId) && (f.estado === 'todas' || (f.estado === 'cerradas') === cerrada(e))).sort(masReciente);

/** Reuniones y consejos donde se trató a un estudiante, con su resolución si la hubo. */
export const reunionesDeEstudiante = (events: Rec[], studentId: string): { e: Rec; caso: Obj }[] =>
  events
    .filter((e) => (esReunion(e) || e.kind === 'repitencia') && !anulado(e))
    .flatMap((e) => {
      const caso = (Array.isArray(obj(e.details).casos) ? (obj(e.details).casos as unknown[]) : []).map(obj).find((c) => c.student_id === studentId);
      return caso ? [{ e, caso }] : [];
    })
    .sort((a, b) => masReciente(a.e, b.e));
