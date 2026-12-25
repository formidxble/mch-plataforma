/**
 * Asistencia mensual del Libro (área `/libro/asistencia`): año escolar, planilla del mes, resumen por estudiante,
 * justificaciones, suspensiones y control. Sin interfaz, para poder probarla.
 *
 * - El servidor calcula los totales; aquí solo se anticipan. Los meses migrados traen inasistencias «sin fecha»
 *   (un total sin detalle de días): al fechar una se descuenta de ese total con `sin_fecha`
 *   (`backends/api-libro/src/asistencia_rules.ts`) para no contarla dos veces.
 * - Suspensión = inasistencia con una nota que empieza en «Suspensión»: cuenta como inasistencia, pero se muestra
 *   aparte y nunca como injustificada.
 */
import { attendanceId, normMonth, storedTotals, type AttDay, type AttStatus } from '../../../../backends/shared/attendance';
import { addDays, isoWeekday } from './dates';
import { DIAS_CLASES, diasTotales } from './libroConfig';
import { findAttendance } from './libroDiario';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const MINIMO = 85;
export const DIAS_POR_DEFECTO = DIAS_CLASES;
export const NOTA_SUSPENSION = 'Suspensión';
export const MESES_NOMBRE = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const nombreMes = (month: string) => MESES_NOMBRE[Number(month.slice(5, 7)) - 1] ?? month;

const DIA_LETRA = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/* ───────── Año escolar ───────── */

export interface Anio {
  year: number;
  /** Días de clases del año sobre los que se calcula el porcentaje. */
  total: number;
  /** `total` viene de las variables del colegio (no es el valor por defecto). */
  definido: boolean;
  inicio: string;
  termino: string;
  /** Feriados y días sin clases de todo el colegio: fecha → motivo. */
  sinClases: Map<string, string>;
}

function variable(list: Rec[], key: string): unknown {
  return list.find((v) => v.id === `var_${key}`)?.value;
}

export function diasSinClases(v: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const add = (fecha: unknown, motivo: unknown) => {
    if (ISO.test(s(fecha))) out.set(s(fecha), s(motivo).trim() || 'Sin clases');
  };
  if (Array.isArray(v)) for (const x of v) typeof x === 'string' ? add(x, '') : add(obj(x).fecha ?? obj(x).date, obj(x).motivo ?? obj(x).reason);
  else for (const [k, m] of Object.entries(obj(v))) add(k, typeof m === 'string' ? m : '');
  return out;
}

/** `lcf_calendario` (configuración del Libro, la editan dirección y UTP) manda; lo que no traiga sale de `variables`. */
export function anioEscolar(variables: Rec[], year: number, calendario?: Rec): Anio {
  const dato = (k: string) => calendario?.[k] ?? variable(variables, k);
  const { n, definido } = diasTotales(calendario ? [calendario] : [], variables);
  const fecha = (k: string, def: string) => {
    const v = s(dato(k));
    return ISO.test(v) && v.startsWith(`${year}-`) ? v : def;
  };
  return {
    year,
    total: n,
    definido,
    inicio: fecha('inicio_clases', `${year}-03-01`),
    termino: fecha('termino_clases', `${year}-12-31`),
    sinClases: diasSinClases(dato('dias_sin_clases')),
  };
}

/** Motivo por el que el curso no tiene clases ese día (vacío = hay clases). Solo cuentan las jornadas completas. */
export function motivoSinClases(anio: Anio, suspensiones: Rec[], courseId: string, date: string): string {
  const general = anio.sinClases.get(date);
  if (general) return general;
  const x = suspensiones.find((r) => Array.isArray(r.courses) && r.courses.includes(courseId) && ['', 'ambas'].includes(s(r.jornada)) && date >= s(r.date_from) && date <= (s(r.date_to) || s(r.date_from)));
  return x ? s(x.reason).trim() || 'Curso sin clases' : '';
}

export function fechasEntre(desde: string, hasta: string): string[] {
  const out: string[] = [];
  if (!ISO.test(desde) || !ISO.test(hasta)) return out;
  for (let d = desde; d <= hasta && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

const finDeMes = (month: string) => addDays(`${month === `${month.slice(0, 4)}-12` ? `${Number(month.slice(0, 4)) + 1}-01` : `${month.slice(0, 5)}${String(Number(month.slice(5, 7)) + 1).padStart(2, '0')}`}-01`, -1);

/** Días con clases del curso entre dos fechas (lunes a viernes dentro del año escolar). */
export function diasDeClases(anio: Anio, suspensiones: Rec[], courseId: string, desde: string, hasta: string): string[] {
  return fechasEntre(desde > anio.inicio ? desde : anio.inicio, hasta < anio.termino ? hasta : anio.termino).filter((d) => isoWeekday(d) <= 5 && !motivoSinClases(anio, suspensiones, courseId, d));
}

export function mesesDelAnio(anio: Anio): string[] {
  const out: string[] = [];
  for (let m = Number(anio.inicio.slice(5, 7)); m <= Number(anio.termino.slice(5, 7)); m++) out.push(`${anio.year}-${String(m).padStart(2, '0')}`);
  return out;
}

export interface DiaPlanilla {
  /** Clave dentro de `days` («03»). */
  d: string;
  date: string;
  letra: string;
  /** Motivo si no hay clases (feriado, curso sin clases, fin de semana con marcas). */
  sin: string;
}

/** Columnas del mes: lunes a viernes más cualquier día que ya tenga marcas (p. ej. un sábado recuperado). */
export function diasPlanilla(month: string, anio: Anio, suspensiones: Rec[], courseId: string, registros: Rec[]): DiaPlanilla[] {
  const conMarca = new Set(registros.filter((r) => normMonth(r.month) === month).flatMap((r) => Object.keys(obj(r.days))));
  return fechasEntre(`${month}-01`, finDeMes(month))
    .filter((d) => isoWeekday(d) <= 5 || conMarca.has(d.slice(8)))
    .map((date) => {
      const wd = isoWeekday(date);
      const fuera = date < anio.inicio ? 'Antes del inicio de clases' : date > anio.termino ? 'Después del término de clases' : '';
      return { d: date.slice(8), date, letra: DIA_LETRA[wd - 1]!, sin: motivoSinClases(anio, suspensiones, courseId, date) || fuera || (wd > 5 ? 'Fin de semana' : '') };
    });
}

/* ───────── Lectura de un registro mensual ───────── */

export const diasDe = (r: Rec | undefined) => obj(r?.days) as Record<string, AttDay>;
export const esSuspension = (d: { st?: string; note?: string } | undefined) => d?.st === 'A' && /^suspensi[oó]n/i.test(s(d.note));

/** Inasistencias del mes que solo existen como total (migradas o cargadas sin fechas). */
export function sinFecha(r: Rec | undefined): { ausentes: number; justificados: number } {
  if (!r) return { ausentes: 0, justificados: 0 };
  const t = r.totals_base ? storedTotals({ totals: r.totals_base }) : Object.keys(diasDe(r)).length ? { ausentes: 0, justificados: 0 } : storedTotals(r);
  return { ausentes: t.ausentes, justificados: Math.min(t.justificados, t.ausentes) };
}

export interface Celda {
  st: AttStatus | '';
  susp: boolean;
  note: string;
  ev: string;
}

export function celda(r: Rec | undefined, d: string): Celda {
  const x = diasDe(r)[d];
  return { st: x?.st ?? '', susp: esSuspension(x), note: s(x?.note), ev: s(x?.just_ev) };
}

/** Días que la planilla anterior marcaba y no caben en el total registrado del mes (se conserva el total). */
export function excedente(r: Rec | undefined): string[] {
  const x = obj(r?.planilla_excedente);
  return [...new Set(Object.values(x).flatMap((v) => (Array.isArray(v) ? v.map((d) => String(d).padStart(2, '0')) : [])))].sort();
}

/* ───────── Resumen por estudiante ───────── */

export interface Conteo {
  ausentes: number;
  justificados: number;
  suspension: number;
  sinJustificar: number;
  atrasos: number;
  sinFecha: number;
}

export interface MesResumen extends Conteo {
  month: string;
  dias: { d: string; st: AttStatus; susp: boolean; note: string }[];
  /** Días de la planilla anterior que no caben en el total. */
  excedente: string[];
}

export type Situacion = 'cumple' | 'riesgo' | 'con_justificados' | 'bajo';
export const SITUACION: Record<Situacion, { label: string; tone: 'ok' | 'warn' | 'info' | 'danger'; ayuda: string }> = {
  cumple: { label: 'Cumple', tone: 'ok', ayuda: 'Sobre el 85 % con margen' },
  riesgo: { label: 'En riesgo', tone: 'warn', ayuda: 'Cumple, pero puede faltar 5 días o menos' },
  con_justificados: { label: 'Llega con justificados', tone: 'info', ayuda: 'Bajo el 85 % real; lo alcanza al descontar los días justificados' },
  bajo: { label: 'Bajo el 85 %', tone: 'danger', ayuda: 'No alcanza el mínimo ni con los días justificados' },
};

export interface Resumen extends Conteo {
  meses: MesResumen[];
  /** Porcentaje sobre los días de clases del año. */
  real: number;
  conJustificados: number;
  puedeFaltar: number;
  situacion: Situacion;
}

const CERO: Conteo = { ausentes: 0, justificados: 0, suspension: 0, sinJustificar: 0, atrasos: 0, sinFecha: 0 };
const pct = (n: number, total: number) => (total > 0 ? Math.max(0, Math.round((1000 * n) / total) / 10) : 0);
export const maximoInasistencias = (total: number) => Math.floor((total * (100 - MINIMO)) / 100 + 1e-9);

export function resumenMes(r: Rec): MesResumen {
  const t = storedTotals(r);
  const month = normMonth(r.month);
  const dias = Object.entries(diasDe(r))
    .filter(([, x]) => x.st !== 'P')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, x]) => ({ d, st: x.st, susp: esSuspension(x), note: s(x.note) }));
  const suspension = dias.filter((x) => x.susp).length;
  const justificados = Math.min(t.justificados, t.ausentes);
  return { month, dias, ausentes: t.ausentes, justificados, suspension, sinJustificar: Math.max(0, t.ausentes - justificados - suspension), atrasos: t.atrasos, sinFecha: sinFecha(r).ausentes, excedente: excedente(r) };
}

export function resumen(registros: Rec[], anio: Anio): Resumen {
  const meses = registros
    .filter((r) => normMonth(r.month).startsWith(`${anio.year}-`))
    .map(resumenMes)
    .sort((a, b) => a.month.localeCompare(b.month));
  const c = { ...CERO };
  for (const m of meses) for (const k of Object.keys(c) as (keyof Conteo)[]) c[k] += m[k];
  const real = pct(anio.total - c.ausentes, anio.total);
  const conJustificados = pct(anio.total - c.ausentes + c.justificados, anio.total);
  const puedeFaltar = maximoInasistencias(anio.total) - c.ausentes;
  const situacion: Situacion = puedeFaltar > 5 ? 'cumple' : puedeFaltar >= 0 ? 'riesgo' : maximoInasistencias(anio.total) - (c.ausentes - c.justificados) >= 0 ? 'con_justificados' : 'bajo';
  return { ...c, meses, real, conJustificados, puedeFaltar, situacion };
}

export function porEstudiante(attendance: Rec[]): Map<string, Rec[]> {
  const out = new Map<string, Rec[]>();
  for (const r of attendance) {
    const k = s(r.student_id);
    const l = out.get(k);
    if (l) l.push(r);
    else out.set(k, [r]);
  }
  return out;
}

export interface ResumenCurso {
  estudiantes: number;
  real: number;
  conJustificados: number;
  porSituacion: Record<Situacion, number>;
  meses: MesResumen[];
}

export function resumenCurso(list: Resumen[], anio: Anio): ResumenCurso {
  const n = list.length || 1;
  const porSituacion: Record<Situacion, number> = { cumple: 0, riesgo: 0, con_justificados: 0, bajo: 0 };
  const meses = new Map<string, MesResumen>();
  let aus = 0;
  let jus = 0;
  for (const r of list) {
    porSituacion[r.situacion]++;
    aus += r.ausentes;
    jus += r.justificados;
    for (const m of r.meses) {
      const t = meses.get(m.month) ?? { ...CERO, month: m.month, dias: [], excedente: [] };
      for (const k of Object.keys(CERO) as (keyof Conteo)[]) t[k] += m[k];
      meses.set(m.month, t);
    }
  }
  return { estudiantes: list.length, real: pct(anio.total * n - aus, anio.total * n), conJustificados: pct(anio.total * n - aus + jus, anio.total * n), porSituacion, meses: [...meses.values()].sort((a, b) => a.month.localeCompare(b.month)) };
}

/* ───────── Escritura ───────── */

const ausente = (st: string | undefined) => (st === 'A' || st === 'J' ? 1 : 0);

/**
 * Registro mensual con días nuevos. Con `descontar`, las inasistencias netas que se agregan salen primero del total
 * sin fecha del mes (ya estaban contadas ahí).
 */
export function opMes(cur: Rec | undefined, courseId: string, studentId: string, month: string, days: Record<string, AttDay>, descontar: boolean): MutateOp {
  const antes = Object.values(diasDe(cur));
  const luego = Object.values(days);
  const cuenta = (l: AttDay[], f: (d: AttDay) => boolean) => l.filter(f).length;
  const base = sinFecha(cur);
  const { sin_fecha: _sf, ...prev } = (cur ?? {}) as Record<string, unknown>;
  const data: Record<string, unknown> = { ...prev, course_id: s(cur?.course_id) || courseId, student_id: studentId, month, days };
  if (descontar && base.ausentes > 0) {
    const neto = cuenta(luego, (d) => ausente(d.st) === 1) - cuenta(antes, (d) => ausente(d.st) === 1);
    const netoJ = cuenta(luego, (d) => d.st === 'J') - cuenta(antes, (d) => d.st === 'J');
    if (neto > 0) {
      const ausentes = Math.max(0, base.ausentes - neto);
      data.sin_fecha = { ausentes, justificados: Math.min(ausentes, Math.max(0, base.justificados - Math.max(0, netoJ))) };
    }
  }
  return { table: 'attendance', op: 'upsert', id: cur?.id ?? attendanceId(studentId, month), expectedRev: cur?.rev ?? 0, data };
}

/** Borrador de la planilla: estudiante → día → valor nuevo y valor que se veía al marcar (para detectar choques). */
export type Borrador = Record<string, Record<string, { v: AttStatus | ''; prev: string }>>;

export function marcar(b: Borrador, studentId: string, d: string, v: AttStatus | '', guardado: string): Borrador {
  const fila = { ...(b[studentId] ?? {}) };
  if (v === guardado) delete fila[d];
  else fila[d] = { v, prev: fila[d]?.prev ?? guardado };
  const out = { ...b, [studentId]: fila };
  if (!Object.keys(fila).length) delete out[studentId];
  return out;
}

export const cambiosDe = (b: Borrador) => Object.values(b).reduce((n, f) => n + Object.keys(f).length, 0);

export interface Choque {
  studentId: string;
  d: string;
  mio: string;
  guardado: string;
}

/** Celdas que otra persona cambió desde que se marcaron aquí. Las que quedaron iguales a lo propio no molestan. */
export function choquesDe(b: Borrador, list: Rec[], month: string): Choque[] {
  const out: Choque[] = [];
  for (const [studentId, fila] of Object.entries(b)) {
    const r = findAttendance(list, studentId, month);
    for (const [d, x] of Object.entries(fila)) {
      const guardado = celda(r, d).st;
      if (guardado !== x.prev && guardado !== x.v) out.push({ studentId, d, mio: x.v, guardado });
    }
  }
  return out;
}

/** Resuelve los choques: conserva lo marcado aquí o deja lo que ya está guardado. */
export function resolverChoques(b: Borrador, choques: Choque[], conservarMio: boolean): Borrador {
  const out: Borrador = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, { ...v }]));
  for (const c of choques) {
    const fila = out[c.studentId];
    if (!fila?.[c.d]) continue;
    if (conservarMio) fila[c.d] = { ...fila[c.d]!, prev: c.guardado };
    else delete fila[c.d];
    if (!Object.keys(fila).length) delete out[c.studentId];
  }
  return out;
}

export function opsPlanilla(list: Rec[], courseId: string, month: string, b: Borrador, descontar: boolean): MutateOp[] {
  const ops: MutateOp[] = [];
  for (const [studentId, fila] of Object.entries(b)) {
    const cur = findAttendance(list, studentId, month);
    const days = { ...diasDe(cur) };
    let cambia = false;
    for (const [d, { v }] of Object.entries(fila)) {
      if ((days[d]?.st ?? '') === v) continue;
      cambia = true;
      if (v) days[d] = { st: v };
      else delete days[d];
    }
    if (cambia) ops.push(opMes(cur, courseId, studentId, month, days, descontar));
  }
  return ops;
}

/** «Nadie faltó»: presente a quienes no tienen marca ese día. */
export function opsTodosPresentes(list: Rec[], courseId: string, students: Rec[], fechas: string[]): MutateOp[] {
  const ops: MutateOp[] = [];
  for (const x of students) {
    for (const month of [...new Set(fechas.map((f) => f.slice(0, 7)))]) {
      const cur = findAttendance(list, x.id, month);
      const days = { ...diasDe(cur) };
      const nuevas = fechas.filter((f) => f.startsWith(month) && !days[f.slice(8)]);
      if (!nuevas.length) continue;
      for (const f of nuevas) days[f.slice(8)] = { st: 'P' };
      ops.push(opMes(cur, courseId, x.id, month, days, false));
    }
  }
  return ops;
}

/* ───────── Rangos: justificaciones y suspensiones ───────── */

export interface Rango {
  habiles: string[];
  omitidos: { date: string; motivo: string }[];
}

export function rangoDeClases(anio: Anio, suspensiones: Rec[], courseId: string, desde: string, hasta: string): Rango {
  const habiles: string[] = [];
  const omitidos: Rango['omitidos'] = [];
  for (const date of fechasEntre(desde, hasta)) {
    if (isoWeekday(date) > 5) continue;
    const motivo = motivoSinClases(anio, suspensiones, courseId, date) || (date < anio.inicio || date > anio.termino ? 'Fuera del año escolar' : '');
    if (motivo) omitidos.push({ date, motivo });
    else habiles.push(date);
  }
  return { habiles, omitidos };
}

export interface CambioRango {
  ops: MutateOp[];
  marcados: string[];
  /** Días que no se tocan: el estudiante estuvo presente (o llegó atrasado). */
  presentes: string[];
}

function porMes(fechas: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of fechas) out.set(f.slice(0, 7), [...(out.get(f.slice(0, 7)) ?? []), f]);
  return out;
}

function aplicarRango(list: Rec[], student: { id: string; courseId: string }, fechas: string[], descontar: boolean, cambio: (cur: AttDay | undefined) => AttDay | null | 'presente'): CambioRango {
  const out: CambioRango = { ops: [], marcados: [], presentes: [] };
  for (const [month, dias] of porMes(fechas)) {
    const cur = findAttendance(list, student.id, month);
    const days = { ...diasDe(cur) };
    let n = 0;
    for (const f of dias) {
      const x = cambio(days[f.slice(8)]);
      if (x === 'presente') out.presentes.push(f);
      else if (x) {
        days[f.slice(8)] = x;
        out.marcados.push(f);
        n++;
      }
    }
    if (n) out.ops.push(opMes(cur, student.courseId, student.id, month, days, descontar));
  }
  return out;
}

/** Marca `J` los días hábiles del certificado. Presentes y atrasos no se cambian: se informan. */
export function opsJustificar(list: Rec[], student: { id: string; courseId: string }, habiles: string[], opt: { note?: string; evId?: string; descontar?: boolean }): CambioRango {
  const note = (opt.note ?? '').trim().slice(0, 200);
  const nuevo: AttDay = { st: 'J', ...(note ? { note } : {}), ...(opt.evId ? { just_ev: opt.evId } : {}) };
  return aplicarRango(list, student, habiles, opt.descontar ?? true, (cur) => {
    if (cur?.st === 'P' || cur?.st === 'T') return 'presente';
    if (cur?.st === 'J' && (cur.just_ev || !opt.evId)) return null;
    return nuevo;
  });
}

/** Quita la justificación de los días respaldados por un certificado: vuelven a ser inasistencias. */
export function opsQuitarJustificacion(list: Rec[], studentId: string, evId: string): MutateOp[] {
  return list
    .filter((r) => r.student_id === studentId && Object.values(diasDe(r)).some((d) => d.just_ev === evId))
    .map((r) => opMes(r, s(r.course_id), studentId, normMonth(r.month), Object.fromEntries(Object.entries(diasDe(r)).map(([d, x]) => [d, x.just_ev === evId ? { st: 'A' as const } : x])), false));
}

export const diasConRespaldo = (list: Rec[], evId: string): string[] =>
  list.flatMap((r) => Object.entries(diasDe(r)).filter(([, d]) => d.just_ev === evId).map(([d]) => `${normMonth(r.month)}-${d}`)).sort();

export const MEDIDAS = [
  { value: 'Suspensión de clases', ausente: true },
  { value: 'Suspensión con trabajo en casa', ausente: true },
  { value: 'Solo asiste a evaluaciones', ausente: true },
  { value: 'Reducción de jornada', ausente: false },
];
/** Las medidas con asistencia parcial (reducción de jornada) no marcan inasistencia. */
export const medidaAusenta = (tipo: string) => !/reducci[oó]n/i.test(tipo);

export function opsSuspension(list: Rec[], student: { id: string; courseId: string }, habiles: string[]): CambioRango {
  return aplicarRango(list, student, habiles, false, (cur) => {
    if (cur?.st === 'P' || cur?.st === 'T') return 'presente';
    if (cur?.st === 'J' || esSuspension(cur)) return null;
    return { st: 'A', note: NOTA_SUSPENSION };
  });
}

/** Al anular una suspensión, los días pasados quedan como inasistencia simple y los futuros sin marca. */
export function opsAnularSuspension(list: Rec[], ev: Rec, today: string): MutateOp[] {
  const d = obj(ev.details);
  const dentro = new Set(fechasEntre(s(d.fecha_inicio), s(d.fecha_termino)));
  const ops: MutateOp[] = [];
  for (const r of list) {
    if (r.student_id !== ev.student_id) continue;
    const month = normMonth(r.month);
    const days = { ...diasDe(r) };
    let n = 0;
    for (const [k, x] of Object.entries(diasDe(r))) {
      const date = `${month}-${k}`;
      if (!dentro.has(date) || !esSuspension(x)) continue;
      n++;
      if (date > today) delete days[k];
      else days[k] = { st: 'A' };
    }
    if (n) ops.push(opMes(r, s(r.course_id), s(ev.student_id), month, days, false));
  }
  return ops;
}

/** Días hábiles de una suspensión vigente que todavía no figuran como tal en la asistencia. */
export function suspensionSinMarcar(list: Rec[], ev: Rec, habiles: string[]): string[] {
  if (!medidaAusenta(s(obj(ev.details).tipo_medida))) return [];
  return habiles.filter((f) => {
    const c = celda(findAttendance(list, s(ev.student_id), f.slice(0, 7)), f.slice(8));
    return !c.susp && c.st !== 'J' && c.st !== 'P' && c.st !== 'T';
  });
}

/* ───────── Certificados ───────── */

export const RESPALDOS: { value: string; label: string }[] = [
  { value: 'certificado_medico', label: 'Certificado médico' },
  { value: 'justificativo', label: 'Justificativo del apoderado' },
];

/** Los migrados traen el rótulo en `kind` («Certificado médico»). */
export function tipoRespaldo(e: Rec): string {
  const k = s(e.kind).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, '_');
  return k === 'certificado_medico' || k === 'justificativo' ? k : '';
}

export interface Certificado {
  rec: Rec;
  tipo: string;
  studentId: string;
  courseId: string;
  inicio: string;
  termino: string;
  dias: number | null;
  /** `por_asignar`: sin estudiante · `sin_fechas`: falta el periodo · `por_aplicar`: hay días sin marcar · `listo` · `solo_dias`: se registró la cantidad, no las fechas. */
  estado: 'por_asignar' | 'sin_fechas' | 'solo_dias' | 'por_aplicar' | 'listo' | 'reservado';
  /** Días hábiles del periodo aún sin marca `J` ni asistencia. */
  pendientes: string[];
}

export function certificados(evidences: Rec[], attendance: Rec[], anio: Anio, suspensiones: Rec[]): Certificado[] {
  const porEst = porEstudiante(attendance);
  return evidences
    .filter((e) => tipoRespaldo(e))
    .map((rec) => {
      const cd = obj(rec.cert_dates);
      const studentId = s(rec.student_id) || (rec.scope_type === 'student' ? s(rec.scope_id) : '');
      const inicio = s(cd.inicio);
      const termino = s(cd.termino) || inicio;
      const base = { rec, tipo: tipoRespaldo(rec), studentId, courseId: s(rec.course_id), inicio, termino, dias: typeof cd.dias_habiles === 'number' ? cd.dias_habiles : null, pendientes: [] as string[] };
      if (rec.restricted === true) return { ...base, estado: 'reservado' as const };
      if (!studentId) return { ...base, estado: 'por_asignar' as const };
      if (!inicio) return { ...base, estado: base.dias ? ('solo_dias' as const) : ('sin_fechas' as const) };
      const regs = porEst.get(studentId) ?? [];
      const pendientes = rangoDeClases(anio, suspensiones, base.courseId, inicio, termino).habiles.filter((f) => ['', 'A'].includes(celda(findAttendance(regs, studentId, f.slice(0, 7)), f.slice(8)).st));
      return { ...base, pendientes, estado: pendientes.length ? ('por_aplicar' as const) : ('listo' as const) };
    })
    .sort((a, b) => (b.inicio || '9999').localeCompare(a.inicio || '9999') || Number(b.rec.updated_at ?? 0) - Number(a.rec.updated_at ?? 0));
}

/* ───────── Control: días sin tomar ───────── */

const MIGRADO = new Set(['migracion_prototipo', 'planilla_asistencia']);

export interface ControlCurso {
  courseId: string;
  /** Días con clases, hasta hoy, sin ninguna marca en el curso. */
  sinTomar: string[];
  /**
   * Meses donde no se puede exigir el día a día: tienen inasistencias sin fecha o vienen del sistema anterior, que
   * anotaba solo las inasistencias (un día sin marcas puede ser un día en que nadie faltó).
   */
  soloTotales: string[];
  diasDeClases: number;
}

export function controlCurso(course: Rec, attendance: Rec[], anio: Anio, suspensiones: Rec[], today: string): ControlCurso {
  const regs = attendance.filter((r) => r.course_id === course.id);
  const conMarca = new Set<string>();
  const soloTotales = new Set<string>();
  for (const r of regs) {
    const m = normMonth(r.month);
    const dias = Object.keys(diasDe(r));
    for (const d of dias) conMarca.add(`${m}-${d}`);
    if (sinFecha(r).ausentes > 0 || MIGRADO.has(s(r.source))) soloTotales.add(m);
  }
  const solo = [...soloTotales].sort();
  const dias = diasDeClases(anio, suspensiones, course.id, anio.inicio, today);
  return { courseId: course.id, soloTotales: solo, diasDeClases: dias.length, sinTomar: dias.filter((d) => !conMarca.has(d) && !solo.includes(d.slice(0, 7))) };
}

/** Agrupa fechas seguidas de clases para mostrarlas en poco espacio: «3, 4 y 7 de abril». */
export function fechasTexto(fechas: string[]): string {
  return [...porMes(fechas)].map(([m, l]) => `${l.map((f) => String(Number(f.slice(8)))).join(', ').replace(/, (\d+)$/, ' y $1')} de ${nombreMes(m).toLowerCase()}`).join('; ');
}

/* ───────── Excel de la planilla ───────── */

export function filasPlanilla(input: { curso: string; month: string; dias: DiaPlanilla[]; students: { id: string; nombre: string }[]; attendance: Rec[]; anio: Anio }): (string | number)[][] {
  const { dias, month } = input;
  const porEst = porEstudiante(input.attendance);
  return [
    [`Asistencia · ${input.curso} · ${nombreMes(month)} ${month.slice(0, 4)}`],
    ['P presente · A inasistencia · T atraso · J justificada · S suspensión · – sin clases'],
    ['N.º', 'Estudiante', ...dias.map((d) => `${d.letra} ${Number(d.d)}`), 'Inasistencias', 'Justificadas', 'Suspensión', 'Atrasos', 'Sin fecha', '% año'],
    ...input.students.map((x, i) => {
      const regs = porEst.get(x.id) ?? [];
      const r = findAttendance(regs, x.id, month);
      const m = r ? resumenMes(r) : { ...CERO };
      return [i + 1, x.nombre, ...dias.map((d) => letraCelda(celda(r, d.d)) || (d.sin ? '–' : '')), m.ausentes, m.justificados, m.suspension, m.atrasos, m.sinFecha, resumen(regs, input.anio).real];
    }),
  ];
}

export const letraCelda = (c: Celda) => (c.susp ? 'S' : c.st);
