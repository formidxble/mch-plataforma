/**
 * Entrevistas del Libro (docs/09): agenda, registro, informe de profesores jefes, conteo en papel, metas, correos,
 * acuerdos y solicitudes de acceso. Lógica pura: arma operaciones y resúmenes; el servidor vuelve a imponer permisos.
 *
 * - Cita: `agreements` con `kind: 'entrevista'`. Al registrar la entrevista queda `cumplido` con `event_id`.
 * - Entrevista: `student_events` con `kind: 'entrevista'`. Lo reservado llega redactado (sin autor): se cuenta, no se muestra.
 * - Papel: `results` con `kind: 'entrevistas_previas'`, una fila por curso y año.
 */
import { storedTotals } from '../../../../backends/shared/attendance';
import { addDays, formatDate, isoWeekday, longDate } from './dates';
import { activeOn } from './gestionDiaria';
import { interviewAgreement, isOpen } from './libroDiario';
import { anulado, fechaCorta, nombreLista, opsNuevoEvento, tipoDeEvento, TIPO, type Destinatario, type Nivel } from './libroRegistro';
import { noClassesEvent } from './semana';
import type { MutateOp, Rec } from './sync';
import type { Cell } from './xlsx';
import type { HojaLeida } from './xlsxLeer';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const ids = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string');
const norm = (v: unknown) =>
  s(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const persona = (u: Rec | undefined) => (u ? `${s(u.nombres)} ${s(u.apellidos)}`.trim() || s(u.email) : '');

export const FECHA = /^\d{4}-\d{2}-\d{2}$/;
export const HORA = /^\d{2}:\d{2}$/;

/* ---------- Con quién fue la entrevista ---------- */

export type Estamento = 'profesor_jefe' | 'inspectoria' | 'utp' | 'convivencia' | 'pie' | 'psicologia' | 'otro';
export const ESTAMENTOS: { id: Estamento; label: string }[] = [
  { id: 'profesor_jefe', label: 'Profesor jefe' },
  { id: 'inspectoria', label: 'Inspectoría' },
  { id: 'utp', label: 'UTP' },
  { id: 'convivencia', label: 'Convivencia' },
  { id: 'pie', label: 'PIE' },
  { id: 'psicologia', label: 'Psicología' },
  { id: 'otro', label: 'Otro' },
];
export const estamentoLabel = (id: string) => ESTAMENTOS.find((e) => e.id === id)?.label ?? id;
export type Conteos = Partial<Record<Estamento, number>>;
export const sumaConteos = (c: Conteos | undefined) => ESTAMENTOS.reduce((n, e) => n + (c?.[e.id] ?? 0), 0);

/** Quien hizo la entrevista: el autor, salvo que se haya registrado a nombre de otra persona (copias firmadas y datos migrados). */
export const entrevistadorDe = (e: Rec) => s(obj(e.entrevista).realizada_por) || s(e.professional_id) || s(e.entrevistador_id) || s(e.author_id);
/** Quiénes asistieron y quiénes acompañaron: los datos migrados usan otros nombres de campo. */
export const presentesDe = (e: Rec) => s(obj(e.details).presentes) || s(obj(e.details).asistentes);
export const acompananDe = (e: Rec) => s(obj(e.details).acompanan) || s(obj(e.details).apoyo);

export interface Directorio {
  users: Map<string, Rec>;
  courses: Map<string, Rec>;
}

function estamentoPersona(userId: string, courseId: string, area: string, d: Directorio, profesional = ''): Estamento {
  if (userId && s(d.courses.get(courseId)?.profesor_jefe_id) === userId) return 'profesor_jefe';
  // En lo migrado el área no distingue a quien entrevistó; el cargo escrito en la entrevista, sí.
  if (profesional) return estamentoTexto(profesional) ?? 'otro';
  const u = d.users.get(userId);
  if (/^psico(log|logo)/.test(norm(u?.cargo))) return 'psicologia';
  if (area === 'inspectoria' || area === 'utp' || area === 'convivencia' || area === 'pie') return area;
  if (area) return 'otro';
  const role = s(u?.role);
  return role === 'directivo_utp' ? 'utp' : role === 'convivencia' ? 'convivencia' : role === 'pie' ? 'pie' : 'otro';
}

/* ---------- Periodos ---------- */

export const PERIODOS: { value: string; label: string }[] = [
  { value: 'anio', label: 'Todo el año' },
  { value: 's1', label: 'Primer semestre' },
  { value: 's2', label: 'Segundo semestre' },
  ...['Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'].map((label, i) => ({ value: String(i + 3).padStart(2, '0'), label })),
];

/** Desde y hasta (inclusive) de un periodo del año. El primer semestre termina en julio. */
export function rangoPeriodo(year: number, p: string): [string, string] {
  if (p === 's1') return [`${year}-01-01`, `${year}-07-31`];
  if (p === 's2') return [`${year}-08-01`, `${year}-12-31`];
  if (/^\d{2}$/.test(p)) return [`${year}-${p}-01`, `${year}-${p}-31`];
  return [`${year}-01-01`, `${year}-12-31`];
}

/* ---------- Agenda ---------- */

export type EstadoCita = 'agendada' | 'por_cerrar' | 'realizada' | 'no_asistio' | 'cancelada';
export const ESTADO_CITA: Record<EstadoCita, { label: string; tono: 'neutral' | 'ok' | 'warn' | 'danger' | 'info' }> = {
  agendada: { label: 'Agendada', tono: 'info' },
  por_cerrar: { label: 'Por cerrar', tono: 'warn' },
  realizada: { label: 'Realizada', tono: 'ok' },
  no_asistio: { label: 'No asistió', tono: 'danger' },
  cancelada: { label: 'Cancelada', tono: 'neutral' },
};

export const esCita = (a: Rec) => a.kind === 'entrevista';

export function estadoCita(a: Rec, today: string): EstadoCita {
  if (a.status === 'cumplido') return 'realizada';
  if (a.status === 'reprogramado') return 'cancelada';
  if (a.status === 'no_cumplido') return obj(a.outcome).cancelada === true ? 'cancelada' : 'no_asistio';
  return s(a.due_date) < today ? 'por_cerrar' : 'agendada';
}

export const citadores = (a: Rec): string[] => [...new Set([s(a.responsible_id), ...ids(a.participantes)].filter(Boolean))];

export interface CitaInput {
  studentId: string;
  courseId: string;
  date: string;
  time: string;
  motivo: string;
  with: string;
  participantes: string[];
  userId: string;
  userName: string;
}

export function citaCompleta(f: { date: string; time: string; motivo: string }): boolean {
  return FECHA.test(f.date) && HORA.test(f.time) && f.motivo.trim() !== '';
}

const citaData = (c: CitaInput) => ({ ...interviewAgreement(c), participantes: c.participantes.filter((p) => p !== c.userId) });

export function opAgendar(c: CitaInput, makeId: (p: string) => string, extra: Record<string, unknown> = {}): MutateOp {
  return { table: 'agreements', op: 'upsert', id: makeId('agr_'), expectedRev: 0, data: { ...citaData(c), ...extra } };
}

const paso = (a: Rec, by: string, at: number, extra: Record<string, unknown>) => [...arr(a.history), { at, by, from: a.status, to: a.status, ...extra }];
const editar = (a: Rec, data: Record<string, unknown>): MutateOp => ({ table: 'agreements', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...a, ...data } });

/** Cambia una cita vigente (fecha, hora, tema o participantes) dejando la fecha anterior en el historial. */
export function opEditarCita(a: Rec, c: Pick<CitaInput, 'date' | 'time' | 'motivo' | 'with' | 'participantes'>, by: string, at: number): MutateOp {
  const movida = a.due_date !== c.date || a.time !== c.time;
  return editar(a, {
    due_date: c.date,
    time: c.time,
    motivo: c.motivo.trim(),
    text: `Entrevista: ${c.motivo.trim()}`,
    with: c.with.trim(),
    participantes: c.participantes.filter((p) => p !== a.responsible_id),
    ...(movida ? { history: paso(a, by, at, { fecha_anterior: `${s(a.due_date)} ${s(a.time)}`.trim(), fecha_nueva: `${c.date} ${c.time}` }) } : {}),
  });
}

/** No asistió: cierra la cita con el motivo y, si se reagenda, crea la nueva enlazada. */
export function opsNoAsistio(a: Rec, input: { motivo: string; nueva?: { date: string; time: string } | null }, by: string, at: number, makeId: (p: string) => string): MutateOp[] {
  const id = input.nueva ? makeId('agr_') : '';
  const ops: MutateOp[] = [
    editar(a, { status: 'no_cumplido', outcome: { asistio: false, motivo: input.motivo.trim(), ...(id ? { reagendada_a: id } : {}) }, history: paso(a, by, at, { to: 'no_cumplido' }) }),
  ];
  if (input.nueva) {
    const { id: _i, rev: _r, outcome: _o, event_id: _e, ...resto } = a;
    ops.push({ table: 'agreements', op: 'upsert', id, expectedRev: 0, data: { ...resto, event_id: null, due_date: input.nueva.date, time: input.nueva.time, status: 'pendiente', history: [], reagenda_de: a.id } });
  }
  return ops;
}

export function opCancelarCita(a: Rec, motivo: string, by: string, at: number): MutateOp {
  return editar(a, { status: 'no_cumplido', outcome: { cancelada: true, motivo: motivo.trim() }, history: paso(a, by, at, { to: 'no_cumplido' }) });
}

/** Vuelve a dejar pendiente una cita cerrada por error (si no originó otra ni un registro). */
export const puedeReabrirCita = (a: Rec) => !isOpen(a) && !s(a.event_id) && !s(obj(a.outcome).reagendada_a);
export function opReabrirCita(a: Rec, by: string, at: number): MutateOp {
  return editar(a, { status: 'pendiente', outcome: null, history: paso(a, by, at, { to: 'pendiente' }) });
}

export function opCitaRealizada(a: Rec, eventId: string, by: string, at: number): MutateOp {
  return editar(a, { status: 'cumplido', event_id: eventId, history: paso(a, by, at, { to: 'cumplido' }) });
}

const porHora = (a: Rec, b: Rec) => `${s(a.due_date)} ${s(a.time)}`.localeCompare(`${s(b.due_date)} ${s(b.time)}`);

export function citasDe(agreements: Rec[], f: { userId?: string; courseId?: string } = {}): Rec[] {
  return agreements.filter((a) => esCita(a) && (!f.userId || citadores(a).includes(f.userId)) && (!f.courseId || a.course_id === f.courseId)).sort(porHora);
}

export interface AvisoDia {
  tipo: 'feriado' | 'suspension' | 'fin_de_semana';
  label: string;
  courseIds: string[];
}

/** Por qué un día no conviene citar: feriado o receso, cursos sin clases o fin de semana. */
export function avisosDia(date: string, cal: { events: Rec[]; suspensions: Rec[] }): AvisoDia[] {
  const out: AvisoDia[] = [];
  const f = noClassesEvent(cal.events, date);
  if (f) out.push({ tipo: 'feriado', label: s(f.title), courseIds: [] });
  for (const x of activeOn(cal.suspensions, date)) out.push({ tipo: 'suspension', label: s(x.reason) || 'Sin clases', courseIds: ids(x.courses) });
  if (!out.length && isoWeekday(date) > 5) out.push({ tipo: 'fin_de_semana', label: 'Fin de semana', courseIds: [] });
  return out;
}

const minutos = (h: unknown) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(s(h));
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** Citas vigentes a menos de 30 minutos con las mismas personas o el mismo estudiante. */
export function citasCercanas(agreements: Rec[], c: { id?: string; date: string; time: string; studentId: string; personas: string[] }): Rec[] {
  const t = minutos(c.time);
  if (!Number.isFinite(t)) return [];
  return agreements.filter((a) => esCita(a) && isOpen(a) && a.id !== c.id && a.due_date === c.date && Math.abs(minutos(a.time) - t) < 30 && (a.scope_id === c.studentId || citadores(a).some((p) => c.personas.includes(p))));
}

/* ---------- Registrar la entrevista ---------- */

export interface AcuerdoEntrevista {
  texto: string;
  quien: 'funcionario' | 'apoderado' | 'estudiante';
  responsableId: string;
  plazo: string;
}

export interface EntrevistaInput {
  student: Destinatario;
  area: string;
  date: string;
  hora: string;
  lugar: string;
  /** «Con quién»: valores de `TIPO.entrevista`. */
  con: string;
  /** Nombres de quienes asistieron, como se escriben en la ficha. */
  presentes: string;
  /** Funcionarios que acompañaron. */
  apoyo: string[];
  motivo: string;
  desarrollo: string;
  nivel: Nivel;
  sharedWith: string[];
  seguimiento: boolean;
  acuerdos: AcuerdoEntrevista[];
  proxima: { date: string; time: string; motivo: string } | null;
  /** Entrevista hecha por otra persona (al cargar una copia firmada). */
  realizadaPor?: string;
}

const EXTERNO = { apoderado: 'Apoderado(a)', estudiante: 'Estudiante' } as const;

/** Guarda la entrevista con sus acuerdos, cierra la cita de la que viene y agenda la próxima, todo en un envío. */
export function opsEntrevista(f: EntrevistaInput, ctx: { cita?: Rec | undefined; responsables: Map<string, string>; userId: string; userName: string; now: number }, makeId: (p: string) => string): MutateOp[] {
  const acuerdos = f.acuerdos.filter((a) => a.texto.trim());
  // Quienes estuvieron en la conversación ven el registro aunque quede reservado.
  const presentes = [...f.apoyo, f.realizadaPor ?? ''].filter((x) => x && x !== ctx.userId);
  const ops = opsNuevoEvento(
    {
      tipo: TIPO.entrevista,
      area: f.area,
      date: f.date,
      values: { participantes: f.con, motivo: f.motivo, desarrollo: f.desarrollo },
      students: [f.student],
      nivel: f.nivel,
      sharedWith: [...new Set([...f.sharedWith, ...presentes])].filter((x) => x !== ctx.userId),
      acuerdos,
      responsables: ctx.responsables,
      userId: ctx.userId,
      userName: ctx.userName,
      seguimiento: f.seguimiento,
    },
    makeId,
  );
  const ev = ops[0]!;
  const d = ev.data!;
  if (f.nivel === 'area' && presentes.length) d.shared_with = presentes;
  const det = obj(d.details);
  if (f.hora) det.hora = f.hora;
  if (f.lugar.trim()) det.lugar = f.lugar.trim();
  if (f.presentes.trim()) det.presentes = f.presentes.trim();
  if (f.apoyo.length) det.acompanan = f.apoyo.map((x) => ctx.responsables.get(x) ?? '').filter(Boolean).join(', ');
  d.details = det;
  d.entrevista = {
    apoyo: f.apoyo,
    ...(ctx.cita ? { cita_id: ctx.cita.id } : {}),
    ...(f.realizadaPor && f.realizadaPor !== ctx.userId ? { realizada_por: f.realizadaPor } : {}),
  };
  ops.slice(1).forEach((o, i) => {
    const quien = acuerdos[i]!.quien;
    if (quien !== 'funcionario') Object.assign(o.data!, { responsible_id: '', responsible_name: EXTERNO[quien], external_party: quien });
  });
  if (ctx.cita) ops.push(opCitaRealizada(ctx.cita, ev.id, ctx.userId, ctx.now));
  if (f.proxima)
    ops.push(opAgendar({ studentId: f.student.id, courseId: f.student.courseId, ...f.proxima, with: f.con === 'Estudiante' ? 'Estudiante' : 'Apoderado(a)', participantes: f.apoyo, userId: ctx.userId, userName: ctx.userName }, makeId));
  return ops;
}

/* ---------- Resumen del estudiante mientras se registra ---------- */

export interface Apoyo {
  entrevistas: Rec[];
  acuerdos: Rec[];
  planes: Rec[];
  anotaciones: Rec[];
  /** Registros reservados que esta persona no puede leer: solo cuántos hay. */
  reservados: number;
  notas: { asignatura: string; final: string; baja: boolean }[];
  promedio: string;
  periodo: string;
  atrasos: number;
  ausentes: number;
  justificados: number;
}

export function apoyoEntrevista(studentId: string, t: { events: Rec[]; agreements: Rec[]; plans: Rec[]; grades: Rec[]; attendance: Rec[] }): Apoyo {
  const propios = t.events.filter((e) => e.student_id === studentId && !anulado(e)).sort((a, b) => s(b.date).localeCompare(s(a.date)) || b.rev - a.rev);
  const visibles = propios.filter((e) => e.restricted !== true);
  const ocultos = new Set(propios.filter((e) => e.restricted === true).map((e) => e.id));
  const notas = t.grades.filter((g) => g.student_id === studentId).sort((a, b) => s(b.period).localeCompare(s(a.period)))[0];
  const asis = t.attendance.filter((a) => a.student_id === studentId).map((a) => storedTotals(a));
  const num = (v: unknown) => Number(s(v).replace(',', '.'));
  return {
    entrevistas: visibles.filter((e) => e.kind === 'entrevista'),
    acuerdos: t.agreements.filter((a) => a.scope_id === studentId && !esCita(a) && isOpen(a) && !ocultos.has(s(a.event_id))).sort((a, b) => (s(a.due_date) || '9999').localeCompare(s(b.due_date) || '9999')),
    planes: t.plans.filter((p) => p.scope_id === studentId && p.restricted !== true && p.status !== 'cerrado'),
    anotaciones: visibles.filter((e) => e.kind === 'anotacion'),
    reservados: ocultos.size,
    notas: arr(notas?.asignaturas).map((x) => {
      const a = obj(x);
      const n = num(a.final);
      return { asignatura: s(a.nombre), final: s(a.final), baja: Number.isFinite(n) && n > 0 && n < 4 };
    }),
    promedio: s(notas?.promedio_general),
    periodo: s(notas?.period),
    atrasos: asis.reduce((n, a) => n + a.atrasos, 0),
    ausentes: asis.reduce((n, a) => n + a.ausentes, 0),
    justificados: asis.reduce((n, a) => n + a.justificados, 0),
  };
}

/* ---------- Registro de entrevistas ---------- */

export interface FilaRegistro {
  id: string;
  tipo: 'entrevista' | 'no_asistio';
  date: string;
  studentId: string;
  courseId: string;
  /** Vacío en lo reservado: el servidor no dice quién lo escribió. */
  userId: string;
  estamento: Estamento;
  reservada: boolean;
  motivo: string;
  rec: Rec;
}

/** Entrevistas realizadas y citas a las que no asistieron, de la más nueva a la más antigua. */
export function filasRegistro(events: Rec[], agreements: Rec[], d: Directorio, [desde, hasta]: [string, string]): FilaRegistro[] {
  const enRango = (x: string) => x >= desde && x <= hasta;
  const out: FilaRegistro[] = [];
  for (const e of events) {
    // `estado_agenda: agendada` (dato migrado) es una entrevista que aún no se hacía.
    if (tipoDeEvento(e) !== 'entrevista' || anulado(e) || !enRango(s(e.date)) || obj(e.details).estado_agenda === 'agendada') continue;
    const reservada = e.restricted === true;
    const userId = reservada ? '' : entrevistadorDe(e);
    // A nombre de otra persona, el área del registro es la de quien lo cargó.
    const area = !reservada && userId !== s(e.author_id) ? '' : s(e.area);
    out.push({ id: e.id, tipo: 'entrevista', date: s(e.date), studentId: s(e.student_id), courseId: s(e.course_id), userId, estamento: estamentoPersona(userId, s(e.course_id), area, d, s(obj(e.details).profesional)), reservada, motivo: reservada ? '' : s(obj(e.details).motivo), rec: e });
  }
  for (const a of agreements) {
    if (!esCita(a) || estadoCita(a, '') !== 'no_asistio' || !enRango(s(a.due_date))) continue;
    out.push({ id: a.id, tipo: 'no_asistio', date: s(a.due_date), studentId: s(a.scope_id), courseId: s(a.course_id), userId: s(a.responsible_id), estamento: estamentoPersona(s(a.responsible_id), s(a.course_id), '', d), reservada: false, motivo: s(a.motivo), rec: a });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.rec.rev - a.rec.rev);
}

export interface ResumenPersona {
  userId: string;
  realizadas: number;
  noAsistio: number;
  estudiantes: number;
  ultima: string;
}

/** Una línea por funcionario; lo reservado de otras personas va aparte, sin nombre (`userId: ''`). */
export function resumenPersonas(filas: FilaRegistro[]): ResumenPersona[] {
  const map = new Map<string, ResumenPersona & { set: Set<string> }>();
  for (const f of filas) {
    let r = map.get(f.userId);
    if (!r) map.set(f.userId, (r = { userId: f.userId, realizadas: 0, noAsistio: 0, estudiantes: 0, ultima: '', set: new Set() }));
    if (f.tipo === 'entrevista') {
      r.realizadas++;
      r.set.add(f.studentId);
      if (f.date > r.ultima) r.ultima = f.date;
    } else r.noAsistio++;
  }
  return [...map.values()].map(({ set, ...r }) => ({ ...r, estudiantes: set.size })).sort((a, b) => Number(!a.userId) - Number(!b.userId) || b.realizadas - a.realizadas);
}

/* ---------- Entrevistas en papel ---------- */

/** Conteo vigente de cada curso (`results`); si hubiera más de uno, vale el último guardado. */
export function papelPorCurso(results: Rec[], year: number): Map<string, Rec> {
  const out = new Map<string, Rec>();
  for (const r of results) {
    if (r.kind !== 'entrevistas_previas' || s(r.periodo) !== String(year)) continue;
    const cur = out.get(s(r.course_id));
    if (!cur || r.rev > cur.rev) out.set(s(r.course_id), r);
  }
  return out;
}

/** Conteos por estudiante, de todos los cursos: quien cambió de curso conserva los suyos. */
export function conteosPapel(recs: Iterable<Rec>): Map<string, Conteos> {
  const out = new Map<string, Conteos>();
  for (const r of recs)
    for (const f of arr(r.filas).map(obj)) {
      const c: Conteos = { ...out.get(s(f.student_id)) };
      for (const e of ESTAMENTOS) {
        const n = Number(obj(f.conteos)[e.id]);
        if (Number.isFinite(n) && n > 0) c[e.id] = (c[e.id] ?? 0) + Math.floor(n);
      }
      out.set(s(f.student_id), c);
    }
  return out;
}

/** Al corregir a mano se conservan las observaciones de la planilla; una carga nueva reemplaza todo. */
export function opPapel(prev: Rec | undefined, courseId: string, year: number, filas: { student_id: string; conteos: Conteos }[], origen: 'manual' | 'excel'): MutateOp {
  const obs = new Map(origen === 'manual' ? arr(prev?.filas).map(obj).filter((f) => s(f.obs)).map((f) => [s(f.student_id), s(f.obs)]) : []);
  return {
    table: 'results',
    op: 'upsert',
    id: prev?.id ?? `res_entprev_${year}_${courseId}`,
    expectedRev: prev?.rev ?? 0,
    data: { ...(prev ?? {}), course_id: courseId, kind: 'entrevistas_previas', periodo: String(year), origen, filas: filas.filter((f) => sumaConteos(f.conteos) > 0 || obs.has(f.student_id)).map((f) => ({ ...f, total: sumaConteos(f.conteos), ...(obs.has(f.student_id) ? { obs: obs.get(f.student_id) } : {}) })) },
  };
}

const COLUMNAS: [Estamento, RegExp][] = [
  ['profesor_jefe', /^(p|prof|profesor|profesora|prof a) ?jefe|^jefatura/],
  ['inspectoria', /^(i ?general|igral|insp|ig$)/],
  ['utp', /^(utp|jefe tecnico|jefa tecnica|unidad tecnica)/],
  ['convivencia', /^(conv|encargad[oa] (a )?(de )?conv)/],
  ['pie', /^(pie|educador|educadora dif|equipo pie)/],
  ['psicologia', /^(psic|dupla)/],
  ['otro', /^otr/],
];
const estamentoTexto = (v: string): Estamento | null => COLUMNAS.find(([, re]) => re.test(norm(v)))?.[0] ?? null;

/** «2=p.jefe, 1=i.general» → conteos. Lo que no se reconoce va a «Otro». */
export function leerObservacion(v: unknown): Conteos {
  const out: Conteos = {};
  for (const m of s(v).matchAll(/(\d{1,2})\s*=\s*([^,;\d]+)/g)) {
    const k = estamentoTexto(m[2]!) ?? 'otro';
    out[k] = (out[k] ?? 0) + Number(m[1]);
  }
  return out;
}

export interface FilaImportada {
  nombre: string;
  studentId: string;
  conteos: Conteos;
  aviso: string;
}
export interface HojaImportada {
  hoja: string;
  courseId: string;
  filas: FilaImportada[];
}

/** «1° Básico A», «1BA» o «Curso: 1ro básico a» → `1ba`. */
function claveCurso(v: unknown): string {
  const n = norm(v).replace(/^curso /, '');
  const m = /^(\d)\s*(?:ro|er|do|to|mo|vo|no|o)?\s*(b|basico|basica|eb|m|medio|media|em)\s*([a-z])?$/.exec(n);
  return m ? `${m[1]}${/^e?b/.test(m[2]!) ? 'b' : 'm'}${m[3] ?? ''}` : n.replace(/ /g, '');
}
const palabras = (v: unknown) => norm(v).split(' ').filter(Boolean).sort().join(' ');

/** Estudiante del curso con ese nombre, en cualquier orden; acepta que falte un nombre si no hay dudas. */
export function buscarPorNombre(nombre: string, students: Rec[]): string {
  const completo = (x: Rec) => `${s(x.nombres)} ${s(x.apellido_paterno)} ${s(x.apellido_materno)}`;
  const q = palabras(nombre);
  if (!q) return '';
  const iguales = students.filter((x) => palabras(completo(x)) === q);
  if (iguales.length === 1) return iguales[0]!.id;
  const w = q.split(' ');
  const parecidos = w.length < 2 ? [] : students.filter((x) => {
    const suyo = palabras(completo(x)).split(' ');
    const [a, b] = w.length <= suyo.length ? [w, suyo] : [suyo, w];
    return a.length >= 2 && a.every((p) => b.includes(p));
  });
  return parecidos.length === 1 ? parecidos[0]!.id : '';
}

/**
 * Lee el conteo desde Excel: una hoja por curso con la plantilla propia (una columna por estamento) o la planilla
 * anterior («Entrevistas realizadas» y «Observaciones» del tipo «2=p.jefe»). Nada se guarda sin la vista previa.
 */
export function importarPapel(hojas: HojaLeida[], courses: Rec[], students: Rec[]): HojaImportada[] {
  const out: HojaImportada[] = [];
  for (const h of hojas) {
    const at = h.rows.findIndex((r) => r.some((c) => /^(nombre|estudiante|alumno)/.test(norm(c))) && r.length > 1);
    if (at < 0) continue;
    const head = h.rows[at]!.map(norm);
    const cNombre = head.findIndex((c) => /^(nombre|estudiante|alumno)/.test(c));
    const cTotal = head.findIndex((c, i) => i !== cNombre && /entrevistas|^total/.test(c));
    const cObs = head.findIndex((c) => /^observ/.test(c));
    const cols = head.map((c, i) => (i === cNombre || i === cTotal || i === cObs ? null : estamentoTexto(c)));
    const curso = courses.find((c) => claveCurso(c.name) === claveCurso(h.name)) ?? courses.find((c) => h.rows.slice(0, at).some((r) => r.some((x) => claveCurso(x) === claveCurso(c.name))));
    const delCurso = curso ? students.filter((x) => x.course_id === curso.id) : [];
    const filas: FilaImportada[] = [];
    for (const r of h.rows.slice(at + 1)) {
      const nombre = s(r[cNombre]).trim();
      if (!/[a-záéíóúñ]{2}/i.test(nombre) || /^(total|firma|observaciones|seccion)/.test(norm(nombre))) continue;
      const conteos: Conteos = {};
      cols.forEach((k, i) => {
        const n = Math.floor(Number(r[i]));
        if (k && Number.isFinite(n) && n > 0) conteos[k] = (conteos[k] ?? 0) + n;
      });
      let aviso = '';
      if (!cols.some(Boolean)) {
        Object.assign(conteos, cObs >= 0 ? leerObservacion(r[cObs]) : {});
        const total = cTotal >= 0 ? Math.floor(Number(r[cTotal])) || 0 : 0;
        const resto = total - sumaConteos(conteos);
        if (resto > 0) {
          conteos.otro = (conteos.otro ?? 0) + resto;
          aviso = `${resto} sin indicar con quién: ${resto === 1 ? 'quedó' : 'quedaron'} en «Otro».`;
        } else if (resto < 0 && total) aviso = `La planilla dice ${total}, pero el detalle suma ${sumaConteos(conteos)}.`;
      }
      filas.push({ nombre, studentId: buscarPorNombre(nombre, delCurso), conteos, aviso });
    }
    if (filas.length) out.push({ hoja: h.name, courseId: curso?.id ?? '', filas });
  }
  return out;
}

/** Plantilla de Excel de un curso, con lo ya cargado. */
export function hojaPapel(students: Rec[], conteos: Map<string, Conteos>): Cell[][] {
  return [['Nombre', ...ESTAMENTOS.map((e) => e.label)], ...students.map((x) => [nombreLista(x), ...ESTAMENTOS.map((e) => conteos.get(x.id)?.[e.id] ?? '')])];
}

/* ---------- Profesores jefes ---------- */

export interface FilaJefe {
  student: Rec;
  plataforma: Conteos;
  papel: Conteos;
  /** Del profesor jefe, plataforma y papel. */
  jefe: number;
  otros: number;
  noAsistio: number;
  /** Reservadas de docentes cuyo autor no se puede ver: podrían ser del profesor jefe. */
  porConfirmar: number;
  ultima: string;
}

export function informeJefe(students: Rec[], filas: FilaRegistro[], papel: Map<string, Conteos>): { filas: FilaJefe[]; entrevistados: number; faltan: Rec[]; total: number } {
  const out = students.map((student): FilaJefe => {
    const suyas = filas.filter((f) => f.studentId === student.id);
    const plataforma: Conteos = {};
    for (const f of suyas) if (f.tipo === 'entrevista') plataforma[f.estamento] = (plataforma[f.estamento] ?? 0) + 1;
    const p = papel.get(student.id) ?? {};
    const jefe = (plataforma.profesor_jefe ?? 0) + (p.profesor_jefe ?? 0);
    return {
      student,
      plataforma,
      papel: p,
      jefe,
      otros: sumaConteos(plataforma) + sumaConteos(p) - jefe,
      noAsistio: suyas.filter((f) => f.tipo === 'no_asistio' && f.estamento === 'profesor_jefe').length,
      porConfirmar: suyas.filter((f) => f.reservada && f.rec.area === 'docente').length,
      ultima: suyas.filter((f) => f.tipo === 'entrevista' && f.estamento === 'profesor_jefe').reduce((m, f) => (f.date > m ? f.date : m), ''),
    };
  });
  return { filas: out, entrevistados: out.filter((f) => f.jefe > 0).length, faltan: out.filter((f) => f.jefe === 0).map((f) => f.student), total: out.reduce((n, f) => n + f.jefe, 0) };
}

/* ---------- Metas ---------- */

export interface MetaPersona {
  por_estudiante: number;
  /** `jefatura`: estudiantes de su curso como profesor jefe. `asignados`: todos los de sus cursos. */
  alcance: 'jefatura' | 'asignados';
}
export type Metas = Record<string, MetaPersona>;
export const METAS_ID = 'lcf_metas_entrevistas';

/** Meta general (`por_semestre`): vale para quien tiene meta sin un número propio. */
export const metaGeneral = (config: Rec[]) => Math.min(20, Math.max(1, Math.floor(Number(config.find((c) => c.id === METAS_ID)?.por_semestre)) || 1));

/** Metas por semestre de cada persona (`libro_config`). Quien no está en `personas` no tiene meta. */
export function metasDe(config: Rec[]): Metas {
  const out: Metas = {};
  for (const [id, v] of Object.entries(obj(config.find((c) => c.id === METAS_ID)?.personas))) {
    const n = Math.floor(Number(obj(v).por_estudiante ?? metaGeneral(config)));
    if (n > 0) out[id] = { por_estudiante: Math.min(n, 20), alcance: obj(v).alcance === 'asignados' ? 'asignados' : 'jefatura' };
  }
  return out;
}

export function opConfig(prev: Rec | undefined, id: string, data: Record<string, unknown>): MutateOp {
  return { table: 'libro_config', op: 'upsert', id, expectedRev: prev?.rev ?? 0, data: { ...(prev ?? {}), clave: id.replace(/^lcf_/, ''), ...data } };
}

export interface Avance {
  estudiantes: number;
  meta: number;
  hechas: number;
  completos: number;
  pct: number;
}

/**
 * Avance de la meta. La meta es por semestre: en el año se exige el doble. Cada estudiante aporta hasta su meta, para que
 * muchas entrevistas a uno no tapen a los que faltan. El papel (solo del profesor jefe) no tiene fecha: cuenta en el año.
 */
export function avanceMeta(userId: string, meta: MetaPersona, x: { periodo: string; filas: FilaRegistro[]; papel: Map<string, Conteos>; students: Rec[]; courses: Rec[]; users: Map<string, Rec> }): Avance {
  const jefatura = new Set(x.courses.filter((c) => c.profesor_jefe_id === userId).map((c) => c.id));
  const cursos = meta.alcance === 'jefatura' ? jefatura : new Set([...jefatura, ...ids(x.users.get(userId)?.assigned_courses)]);
  const lista = x.students.filter((st) => cursos.has(s(st.course_id)));
  const exigida = meta.por_estudiante * (x.periodo === 'anio' ? 2 : 1);
  let hechas = 0;
  let completos = 0;
  for (const st of lista) {
    const n = x.filas.filter((f) => f.tipo === 'entrevista' && f.studentId === st.id && f.userId === userId).length + (x.periodo === 'anio' && jefatura.has(s(st.course_id)) ? (x.papel.get(st.id)?.profesor_jefe ?? 0) : 0);
    hechas += Math.min(n, exigida);
    if (n >= exigida) completos++;
  }
  const total = lista.length * exigida;
  return { estudiantes: lista.length, meta: total, hechas, completos, pct: total ? Math.round((hechas / total) * 100) : 0 };
}

/* ---------- Correos ---------- */

export type PlantillaId = 'citacion' | 'no_asistencia' | 'reagendamiento' | 'acuerdos';
export interface Plantilla {
  asunto: string;
  texto: string;
}
export const PLANTILLAS_ID = 'lcf_plantillas_correos';

export const MARCADORES: { id: string; label: string; ejemplo: string }[] = [
  { id: 'APODERADO', label: 'Nombre del apoderado', ejemplo: 'Marta Ejemplo' },
  { id: 'ESTUDIANTE', label: 'Nombre del estudiante', ejemplo: 'Pedro Ejemplo Prueba' },
  { id: 'CURSO', label: 'Curso', ejemplo: '5° Básico A' },
  { id: 'FECHA', label: 'Fecha de la entrevista', ejemplo: 'Lunes 5 de abril de 2027' },
  { id: 'HORA', label: 'Hora', ejemplo: '15:30' },
  { id: 'MOTIVO', label: 'Tema', ejemplo: 'Avance del semestre' },
  { id: 'FECHA_ANTERIOR', label: 'Fecha a la que no asistió o que cambió', ejemplo: 'Jueves 1 de abril de 2027' },
  { id: 'ACUERDOS', label: 'Lista de acuerdos', ejemplo: '- Leer quince minutos diarios (plazo 15 abr 2027)' },
  { id: 'FUNCIONARIO', label: 'Quien cita', ejemplo: 'Daniela Prueba' },
];

export const PLANTILLAS: Record<PlantillaId, Plantilla & { label: string }> = {
  citacion: {
    label: 'Citación a entrevista',
    asunto: 'Citación a entrevista: {ESTUDIANTE}, {CURSO}',
    texto: 'Estimado(a) {APODERADO}:\n\nLe invito a una entrevista sobre {ESTUDIANTE}, de {CURSO}.\n\nDía: {FECHA}\nHora: {HORA}\nTema: {MOTIVO}\n\nSi no puede asistir, responda este correo para buscar otro horario.\n\nSaludos cordiales,\n{FUNCIONARIO}\nColegio Marina de Chile',
  },
  no_asistencia: {
    label: 'Aviso de no asistencia',
    asunto: 'Entrevista pendiente: {ESTUDIANTE}, {CURSO}',
    texto: 'Estimado(a) {APODERADO}:\n\nLe esperábamos el {FECHA} a las {HORA} para conversar sobre {ESTUDIANTE}, de {CURSO}, y la entrevista no se pudo realizar.\n\nLe pido responder este correo con un horario en que pueda venir. Es importante para acompañar su proceso escolar.\n\nSaludos cordiales,\n{FUNCIONARIO}\nColegio Marina de Chile',
  },
  reagendamiento: {
    label: 'Nueva fecha de entrevista',
    asunto: 'Nueva fecha de entrevista: {ESTUDIANTE}, {CURSO}',
    texto: 'Estimado(a) {APODERADO}:\n\nLa entrevista del {FECHA_ANTERIOR} sobre {ESTUDIANTE}, de {CURSO}, tiene nueva fecha.\n\nDía: {FECHA}\nHora: {HORA}\nTema: {MOTIVO}\n\nSi este horario no le acomoda, responda este correo.\n\nSaludos cordiales,\n{FUNCIONARIO}\nColegio Marina de Chile',
  },
  acuerdos: {
    label: 'Acuerdos de la entrevista',
    asunto: 'Acuerdos de la entrevista: {ESTUDIANTE}, {CURSO}',
    texto: 'Estimado(a) {APODERADO}:\n\nGracias por participar en la entrevista del {FECHA} sobre {ESTUDIANTE}, de {CURSO}. Estos son los acuerdos:\n\n{ACUERDOS}\n\nSaludos cordiales,\n{FUNCIONARIO}\nColegio Marina de Chile',
  },
};
export const PLANTILLA_IDS = Object.keys(PLANTILLAS) as PlantillaId[];

/** Plantillas vigentes: las del colegio y, donde no hay, las originales. */
export function plantillasDe(config: Rec[]): Record<PlantillaId, Plantilla> {
  const propias = obj(config.find((c) => c.id === PLANTILLAS_ID)?.plantillas);
  return Object.fromEntries(
    PLANTILLA_IDS.map((id) => {
      const p = obj(propias[id]);
      return [id, { asunto: s(p.asunto).trim() || PLANTILLAS[id].asunto, texto: s(p.texto).trim() || PLANTILLAS[id].texto }];
    }),
  ) as Record<PlantillaId, Plantilla>;
}

export const EJEMPLO: Record<string, string> = Object.fromEntries(MARCADORES.map((m) => [m.id, m.ejemplo]));

export function rellenar(p: Plantilla, valores: Record<string, string>): Plantilla {
  const f = (t: string) => t.replace(/\{([A-Z_]+)\}/g, (m, k: string) => valores[k] ?? m);
  return { asunto: f(p.asunto).replace(/\s+/g, ' ').trim(), texto: f(p.texto) };
}

/** Marcadores escritos que no existen (se avisan al editar). */
export const marcadoresDesconocidos = (p: Plantilla) => [...new Set([...`${p.asunto} ${p.texto}`.matchAll(/\{([^{}\s]+)\}/g)].map((m) => m[1]!))].filter((k) => !MARCADORES.some((m) => m.id === k));

export function apoderadoDe(st: Rec | undefined): { nombre: string; correo: string; telefono: string } {
  const t = obj(obj(st?.contacto).titular);
  const correo = (s(t.email) || s(t.correo)).trim();
  return { nombre: s(t.nombre).trim(), correo: /^[^\s@,;?&]+@[^\s@,;?&]+\.[^\s@,;?&]+$/.test(correo) ? correo : '', telefono: s(t.telefono).trim() };
}

export function valoresCorreo(x: { student: Rec | undefined; curso: string; cita?: Rec | undefined; fecha?: string; hora?: string; motivo?: string; anterior?: string; acuerdos?: string; funcionario: string }): Record<string, string> {
  const fecha = x.fecha ?? s(x.cita?.due_date);
  return {
    APODERADO: apoderadoDe(x.student).nombre || 'apoderado(a)',
    ESTUDIANTE: `${s(x.student?.nombres)} ${s(x.student?.apellido_paterno)} ${s(x.student?.apellido_materno)}`.replace(/\s+/g, ' ').trim(),
    CURSO: x.curso,
    FECHA: longDate(fecha).toLowerCase(),
    HORA: x.hora ?? s(x.cita?.time),
    MOTIVO: x.motivo ?? s(x.cita?.motivo),
    FECHA_ANTERIOR: x.anterior ? longDate(x.anterior).toLowerCase() : '',
    ACUERDOS: x.acuerdos ?? '',
    FUNCIONARIO: x.funcionario,
  };
}

/** Fecha anterior de una cita que cambió: la de la cita de origen o la última del historial. */
export function fechaAnterior(a: Rec, agreements: Rec[]): string {
  const origen = s(a.reagenda_de) ? agreements.find((x) => x.id === a.reagenda_de) : undefined;
  if (origen) return s(origen.due_date);
  return arr(a.history).map((h) => s(obj(h).fecha_anterior).slice(0, 10)).filter(Boolean).at(-1) ?? '';
}

/** Plantilla que corresponde ofrecer según el estado de la cita. */
export function plantillaPara(a: Rec, agreements: Rec[], today: string): PlantillaId {
  if (estadoCita(a, today) === 'no_asistio') return 'no_asistencia';
  return fechaAnterior(a, agreements) ? 'reagendamiento' : 'citacion';
}

/** Borrador en Gmail: se abre para revisar y lo envía la persona desde su cuenta. */
export const enlaceGmail = (para: string, p: Plantilla) => `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(para)}&su=${encodeURIComponent(p.asunto)}&body=${encodeURIComponent(p.texto)}`;
export const enlaceMailto = (para: string, p: Plantilla) => `mailto:${encodeURIComponent(para)}?subject=${encodeURIComponent(p.asunto)}&body=${encodeURIComponent(p.texto.replace(/\n/g, '\r\n'))}`;

/* ---------- Acuerdos ---------- */

export type GrupoAcuerdo = 'vencidos' | 'semana' | 'proximos' | 'sin_plazo' | 'cerrados';
export const GRUPOS_ACUERDO: { id: GrupoAcuerdo; label: string }[] = [
  { id: 'vencidos', label: 'Vencidos' },
  { id: 'semana', label: 'Vencen en los próximos 7 días' },
  { id: 'proximos', label: 'Más adelante' },
  { id: 'sin_plazo', label: 'Sin plazo' },
  { id: 'cerrados', label: 'Cerrados' },
];

export function grupoAcuerdo(a: Rec, today: string): GrupoAcuerdo {
  if (!isOpen(a)) return 'cerrados';
  const d = s(a.due_date);
  if (!d) return 'sin_plazo';
  return d < today ? 'vencidos' : d <= addDays(today, 7) ? 'semana' : 'proximos';
}

export type EstadoAcuerdo = 'pendiente' | 'en_proceso' | 'cumplido' | 'no_cumplido';
export const ESTADO_ACUERDO: Record<string, string> = { pendiente: 'Pendiente', en_proceso: 'En proceso', cumplido: 'Cumplido', no_cumplido: 'No cumplido', reprogramado: 'Reprogramado' };

export function opEstadoAcuerdo(a: Rec, to: EstadoAcuerdo, by: string, at: number, today: string): MutateOp {
  const cierra = to === 'cumplido' || to === 'no_cumplido';
  return editar(a, { status: to, cerrado_el: cierra ? today : null, history: paso(a, by, at, { to }) });
}

export function opReprogramar(a: Rec, plazo: string, motivo: string, by: string, at: number): MutateOp {
  return editar(a, { due_date: plazo, history: paso(a, by, at, { plazo_anterior: s(a.due_date), plazo_nuevo: plazo, motivo: motivo.trim() }) });
}

/** Historial en palabras, del más nuevo al más antiguo. */
export function historialAcuerdo(a: Rec, users: Map<string, Rec>): { at: number; quien: string; texto: string }[] {
  return arr(a.history)
    .map(obj)
    .map((h) => {
      const movido = 'plazo_nuevo' in h ? [s(h.plazo_anterior), s(h.plazo_nuevo)] : 'fecha_nueva' in h ? [s(h.fecha_anterior), s(h.fecha_nueva)] : null;
      const f = (v: string) => (v ? `${formatDate(v)}${v.slice(10)}` : 'sin fecha');
      const texto = movido ? `Cambió la fecha: ${f(movido[0]!)} → ${f(movido[1]!)}${h.motivo ? ` (${s(h.motivo)})` : ''}` : `${ESTADO_ACUERDO[s(h.from)] ?? 'Creado'} → ${ESTADO_ACUERDO[s(h.to)] ?? s(h.to)}`;
      return { at: Number(h.at) || 0, quien: persona(users.get(s(h.by))), texto };
    })
    .reverse();
}

/** El texto de un acuerdo nacido de un registro reservado solo se muestra a su responsable. */
export function acuerdoReservado(a: Rec, reservados: Set<string>, userId: string): boolean {
  return reservados.has(s(a.event_id)) && a.responsible_id !== userId;
}
export const eventosReservados = (events: Rec[]) => new Set(events.filter((e) => e.restricted === true).map((e) => e.id));

/** Lista de acuerdos para el correo al apoderado. */
export const textoAcuerdos = (list: Rec[]) => list.map((a) => `- ${s(a.text)}${a.due_date ? ` (plazo ${fechaCorta(a.due_date)})` : ''}`).join('\n');

/* ---------- Solicitudes de acceso y aviso al entrar ---------- */

export interface Solicitud {
  ev: Rec;
  userId: string;
  motivo: string;
  at: number;
  estado: string;
}

/** Solicitudes que esta persona puede resolver (el servidor solo las entrega a quien corresponde), pendientes primero. */
export function solicitudesDe(events: Rec[], userId?: string): Solicitud[] {
  return events
    .filter((e) => !anulado(e) && (!userId || e.author_id === userId))
    .flatMap((ev) => arr(ev.access_requests).map(obj).map((x) => ({ ev, userId: s(x.user_id), motivo: s(x.motivo), at: Number(x.at) || 0, estado: s(x.estado) })))
    .sort((a, b) => Number(a.estado !== 'pendiente') - Number(b.estado !== 'pendiente') || b.at - a.at);
}

export interface Aviso {
  vencidos: Rec[];
  porVencer: Rec[];
  citasHoy: Rec[];
  citasPorCerrar: Rec[];
  solicitudes: number;
}

/** Lo propio que conviene ver al entrar. */
export function avisoEntrada(agreements: Rec[], events: Rec[], userId: string, today: string): Aviso {
  const mios = agreements.filter((a) => !esCita(a) && a.responsible_id === userId);
  const citas = citasDe(agreements, { userId });
  return {
    vencidos: mios.filter((a) => grupoAcuerdo(a, today) === 'vencidos'),
    porVencer: mios.filter((a) => grupoAcuerdo(a, today) === 'semana'),
    citasHoy: citas.filter((a) => isOpen(a) && a.due_date === today),
    citasPorCerrar: citas.filter((a) => estadoCita(a, today) === 'por_cerrar'),
    solicitudes: solicitudesDe(events, userId).filter((x) => x.estado === 'pendiente').length,
  };
}
export const hayAviso = (a: Aviso) => a.vencidos.length + a.porVencer.length + a.citasHoy.length + a.citasPorCerrar.length + a.solicitudes > 0;

/* ---------- Copias firmadas ---------- */

export const FIRMADA = 'entrevista_firmada';
/** Reconoce también el nombre que traen los datos migrados («Ficha de entrevista firmada»). */
const esFirmada = (e: Rec) => e.kind === FIRMADA || /entrevista.*firmad/.test(norm(e.kind));

/** Copias firmadas por entrevista. */
export function firmadasPorEntrevista(evidences: Rec[]): Map<string, Rec[]> {
  const out = new Map<string, Rec[]>();
  for (const e of evidences) if (esFirmada(e) && s(e.event_id)) out.set(s(e.event_id), [...(out.get(s(e.event_id)) ?? []), e]);
  return out;
}

/** Datos de `files.upload` de la copia firmada: hereda el curso, el área y la reserva de la entrevista. */
export function firmadaData(ev: { id: string; data: Record<string, unknown> }, file: { name: string; type: string }, id: string): Record<string, unknown> {
  const { data: d } = ev;
  const conf = s(d.confidentiality) || 'normal';
  const shared = ids(d.shared_with);
  return {
    id,
    name: file.name,
    mimeType: file.type || 'application/pdf',
    scope_type: 'student',
    scope_id: s(d.student_id),
    student_id: s(d.student_id),
    course_id: s(d.course_id),
    event_id: ev.id,
    kind: FIRMADA,
    title: `Entrevista firmada ${formatDate(d.date)}`,
    confidentiality: conf,
    area: s(d.area),
    ...(conf !== 'normal' && shared.length ? { shared_with: shared } : {}),
  };
}
