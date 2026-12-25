/**
 * Planificación de dotación docente (docs/02 «staffing_*»): validación y normalización en el servidor.
 *
 * - `staffing_config`: un registro por año (`stc_<AAAA>`) con la tabla 65/35 (horas de contrato → máximo de
 *   horas pedagógicas de aula), los cursos del año planificado (jornada, sala, plan, jefatura manual), las
 *   jornadas con sus bloques, las sedes, los espacios físicos, las asignaturas (tipo de sala y bloque) y el
 *   PIE (decreto 170: matrícula NEET/NEEP por curso, coordinación y reglas).
 * - `staffing_teachers`: docentes del año (con o sin cuenta en la plataforma; las vacantes no tienen) y sus
 *   horas de contrato por tipo (SR, SEP, PIE) y calidad (titular o contrata).
 * - `staffing_assignments`: horas de una asignatura en uno o más cursos, con su tipo y su docente.
 * - `staffing_sessions` (API_CORE 0.9.0): bloques ubicados en los horarios por curso. `unidad` es la asignación
 *   (`A:sta_…`) o la franja compartida (`F:<nombre>`); `dia` 0–4 (lunes a viernes), `p` el bloque de la jornada
 *   del curso (desde 0), `len` cuántos bloques seguidos ocupa y `fijo` si el generador no lo mueve.
 *
 * Desde 0.9.0 la configuración guarda además las actividades no lectivas, los datos del establecimiento, los
 * parámetros para FET y los bloques sin clases de cada curso; el docente, sus bloques no lectivos, sus horarios
 * «no disponible» y sus condiciones para FET.
 *
 * Se arma un objeto nuevo con los campos conocidos: lo demás se descarta (sin RUT ni otros datos personales).
 */
import { validation } from '../../shared/errors';
import type { HeadlessRecord } from '../../shared/sheets_engine';

export const STAFF_HOUR_KEYS = ['sr_tit', 'sr_cta', 'sep_tit', 'sep_cta', 'pie_tit', 'pie_cta'] as const;
export const STAFF_TYPES = ['SR', 'SEP', 'PIE'] as const;
export const MAX_CONTRACT = 44;
/** Tope de la suma de contratos: sobre 44 h se permite (la planilla tiene casos reales) pero la interfaz lo advierte. */
export const MAX_CONTRACT_TOTAL = 60;

const COURSE_RE = /^[A-Za-z0-9_-]{1,20}$/;
const SUBJECT_RE = /^[a-z0-9]{2,8}$/;
const TEACHER_RE = /^stt_[A-Za-z0-9_-]{1,80}$/;
const USER_RE = /^usr_[A-Za-z0-9_-]{1,80}$/;

function text(v: unknown, field: string, max: number, required = false): string {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw validation(`${field} inválido`, { field });
  const t = v.trim();
  if (t.length > max) throw validation(`${field} supera ${max} caracteres`, { field });
  if (required && !t) throw validation(`Falta ${field}`, { field });
  return t;
}

function hours(v: unknown, field: string, max = MAX_CONTRACT): number {
  if (v === undefined || v === null || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > max) throw validation(`${field} debe estar entre 0 y ${max}`, { field });
  return Math.round(n * 100) / 100;
}

function year(v: unknown): number {
  if (!Number.isInteger(v) || (v as number) < 2020 || (v as number) > 2100) throw validation('anio inválido', { field: 'anio' });
  return v as number;
}

/** Tabla 65/35: claves 1…60 (horas de contrato) → máximo de horas de aula (entero, no mayor que la clave × 1,5). */
export function normTable6535(v: unknown): Record<string, number> {
  if (v === undefined || v === null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) throw validation('tabla6535 inválida', { field: 'tabla6535' });
  const out: Record<string, number> = {};
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    const c = Number(k);
    const n = Number(raw);
    if (!Number.isInteger(c) || c < 1 || c > 60 || !Number.isInteger(n) || n < 0 || n > Math.ceil(c * 1.5)) {
      throw validation('tabla6535 inválida', { field: 'tabla6535', key: k });
    }
    out[String(c)] = n;
  }
  return out;
}

const ROOM_TYPES = ['aula', 'gimnasio', 'laboratorio', 'computacion', 'musica', 'artes', 'cra', 'otro'] as const;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

function obj(v: unknown, field: string): Record<string, unknown> {
  if (v === undefined || v === null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) throw validation(`${field} inválido`, { field });
  return v as Record<string, unknown>;
}

/** Entero opcional dentro de un rango (vacío → `null`). */
function optInt(v: unknown, field: string, min: number, max: number): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw validation(`${field} debe ser un entero entre ${min} y ${max}`, { field });
  return n;
}

function intIn(v: unknown, field: string, min: number, max: number): number {
  const n = optInt(v, field, min, max);
  if (n === null) throw validation(`Falta ${field}`, { field });
  return n;
}

/** Tramo horario `HH:MM`–`HH:MM` con término posterior al inicio. */
function span(r: Record<string, unknown>, field: string): { ini: string; fin: string } {
  const ini = r.ini;
  const fin = r.fin;
  if (typeof ini !== 'string' || typeof fin !== 'string' || !TIME_RE.test(ini) || !TIME_RE.test(fin) || toMin(fin) <= toMin(ini)) {
    throw validation(`${field}: use HH:MM y un término posterior al inicio`, { field });
  }
  return { ini, fin };
}

const ACTIVITY_TYPES = ['consejo', 'depto', 'colab', 'apoderados', 'otro'] as const;
const TEACHER_BLOCK_TYPES = ['NOLECT', 'COLAB', 'COLACION', 'OTRO'] as const;
const SLOT_RE = /^[0-4]-\d{1,2}$/;

function normActivities(v: unknown): Record<string, unknown>[] {
  const seen = new Set<string>();
  return list(v, 'actividades', 60).map((r) => {
    const tipo = r.tipo === undefined || r.tipo === '' ? 'otro' : r.tipo;
    if (!(ACTIVITY_TYPES as readonly unknown[]).includes(tipo)) throw validation('actividades.tipo inválido', { field: 'actividades.tipo' });
    if (!Array.isArray(r.dias) || r.dias.length === 0 || r.dias.length > 5) throw validation('Indique los días de la actividad', { field: 'actividades.dias' });
    const dias = [...new Set(r.dias.map((x) => intIn(x, 'actividades.dias', 0, 4)))].sort();
    const destino = text(r.destino, 'actividades.destino', 70) || 'todos';
    if (!/^(todos|lista|(depto|ciclo):\S.*)$/.test(destino)) throw validation('actividades.destino inválido', { field: 'actividades.destino' });
    const docentes = r.docentes === undefined || r.docentes === null ? [] : r.docentes;
    if (!Array.isArray(docentes) || docentes.length > 120 || !docentes.every((x) => typeof x === 'string' && TEACHER_RE.test(x))) throw validation('actividades.docentes inválido', { field: 'actividades.docentes' });
    return { id: uniqueId(r.id, 'actividades', seen), titulo: text(r.titulo, 'actividades.titulo', 80, true), tipo, dias, ...span(r, 'actividades'), destino, docentes: destino === 'lista' ? [...new Set(docentes as string[])] : [] };
  });
}

function normSchool(v: unknown): Record<string, unknown> {
  const r = obj(v, 'establecimiento');
  const base = r.base_no_lectivas === undefined || r.base_no_lectivas === '' ? 'sr' : r.base_no_lectivas;
  if (base !== 'sr' && base !== 'total') throw validation('base_no_lectivas debe ser sr o total', { field: 'establecimiento.base_no_lectivas' });
  const dec = (x: unknown, field: string, def: number, max: number) => {
    if (x === undefined || x === null || x === '') return def;
    const n = typeof x === 'number' ? x : Number(String(x).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > max) throw validation(`${field} debe estar entre 0 y ${max}`, { field });
    return Math.round(n * 1000) / 1000;
  };
  return {
    nombre: text(r.nombre, 'establecimiento.nombre', 120),
    rbd: text(r.rbd, 'establecimiento.rbd', 12),
    comuna: text(r.comuna, 'establecimiento.comuna', 60),
    base_no_lectivas: base,
    recreo_min: dec(r.recreo_min, 'establecimiento.recreo_min', 4.737, 15),
    prep_pct: dec(r.prep_pct, 'establecimiento.prep_pct', 40, 100),
    firma1: text(r.firma1, 'establecimiento.firma1', 60),
    firma2: text(r.firma2, 'establecimiento.firma2', 60),
    texto_entrega: text(r.texto_entrega, 'establecimiento.texto_entrega', 1500),
  };
}

function normFet(v: unknown): Record<string, unknown> {
  const r = obj(v, 'fet');
  return {
    ventanas: optInt(r.ventanas, 'fet.ventanas', 0, 40),
    bloques_dia: optInt(r.bloques_dia, 'fet.bloques_dia', 1, 16),
    repartir: optInt(r.repartir, 'fet.repartir', 0, 100) ?? 95,
    cambios_sede: optInt(r.cambios_sede, 'fet.cambios_sede', 0, 10),
    cursos_sin_ventanas: r.cursos_sin_ventanas !== false,
    salas: r.salas !== false,
  };
}

function normTeacherBlocks(v: unknown): Record<string, unknown>[] {
  const seen = new Set<string>();
  return list(v, 'bloques', 60).map((r) => {
    const tipo = r.tipo === undefined || r.tipo === '' ? 'NOLECT' : r.tipo;
    if (!(TEACHER_BLOCK_TYPES as readonly unknown[]).includes(tipo)) throw validation('bloques.tipo inválido', { field: 'bloques.tipo' });
    return { id: uniqueId(r.id, 'bloques', seen), dia: intIn(r.dia, 'bloques.dia', 0, 4), ...span(r, 'bloques'), tipo, titulo: text(r.titulo, 'bloques.titulo', 80), sala: text(r.sala, 'bloques.sala', 20) };
  });
}

function list(v: unknown, field: string, max: number): Record<string, unknown>[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > max) throw validation(`${field} inválido`, { field });
  return v.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}));
}

function uniqueId(v: unknown, field: string, seen: Set<string>, re: RegExp = COURSE_RE): string {
  const id = text(v, `${field}.id`, 20, true);
  if (!re.test(id) || seen.has(id)) throw validation(`${field}: id repetido o inválido`, { field });
  seen.add(id);
  return id;
}

function optionalHours(v: unknown, field: string, max = MAX_CONTRACT): number | null {
  return v === undefined || v === null || v === '' ? null : hours(v, field, max);
}

function normPie(v: unknown, courseIds: Set<string>): Record<string, unknown> {
  if (v === undefined || v === null) return { cursos: {}, coord: { docente: '', horas: MAX_CONTRACT } };
  if (typeof v !== 'object' || Array.isArray(v)) throw validation('pie inválido', { field: 'pie' });
  const raw = v as Record<string, unknown>;
  const cursosRaw = raw.cursos ?? {};
  if (typeof cursosRaw !== 'object' || Array.isArray(cursosRaw)) throw validation('pie.cursos inválido', { field: 'pie.cursos' });
  const cursos: Record<string, unknown> = {};
  for (const [cid, d] of Object.entries(cursosRaw as Record<string, unknown>)) {
    if (!courseIds.has(cid) || !d || typeof d !== 'object' || Array.isArray(d)) continue;
    const r = d as Record<string, unknown>;
    cursos[cid] = {
      activo: r.activo !== false,
      jec: typeof r.jec === 'boolean' ? r.jec : null,
      neet: hours(r.neet, 'pie.neet', 60),
      neep: hours(r.neep, 'pie.neep', 60),
      base: optionalHours(r.base, 'pie.base'),
      h_neet: optionalHours(r.h_neet, 'pie.h_neet'),
    };
  }
  const coordRaw = (raw.coord ?? {}) as Record<string, unknown>;
  if (typeof coordRaw !== 'object' || Array.isArray(coordRaw)) throw validation('pie.coord inválido', { field: 'pie.coord' });
  const docente = text(coordRaw.docente, 'pie.coord.docente', 90);
  if (docente && !TEACHER_RE.test(docente)) throw validation('pie.coord.docente inválido', { field: 'pie.coord.docente' });
  return { cursos, coord: { docente, horas: coordRaw.horas === undefined || coordRaw.horas === null || coordRaw.horas === '' ? MAX_CONTRACT : hours(coordRaw.horas, 'pie.coord.horas') } };
}

export function prepareStaffingConfig(id: string, d: Record<string, unknown>): Record<string, unknown> {
  const anio = year(d.anio);
  if (id !== `stc_${anio}`) throw validation('El id de la configuración debe ser stc_<año>', { field: 'id' });
  const seen = new Set<string>();
  const cursos = list(d.cursos, 'cursos', 60).map((r, i) => ({
    id: uniqueId(r.id, 'cursos', seen),
    nombre: text(r.nombre, 'cursos.nombre', 60, true),
    ciclo: text(r.ciclo, 'cursos.ciclo', 40),
    orden: Number.isInteger(r.orden) ? (r.orden as number) : i + 1,
    jornada: text(r.jornada, 'cursos.jornada', 20),
    horas_plan: hours(r.horas_plan, 'cursos.horas_plan', 60),
    sala: text(r.sala, 'cursos.sala', 20),
    sin_clases: (() => {
      const m = r.sin_clases === undefined || r.sin_clases === null ? [] : r.sin_clases;
      if (!Array.isArray(m) || m.length > 80 || !m.every((x) => typeof x === 'string' && SLOT_RE.test(x))) throw validation('cursos.sin_clases inválido', { field: 'cursos.sin_clases' });
      return [...new Set(m as string[])];
    })(),
    jefe: (() => {
      const j = text(r.jefe, 'cursos.jefe', 90);
      if (j && !TEACHER_RE.test(j)) throw validation('cursos.jefe inválido', { field: 'cursos.jefe' });
      return j;
    })(),
  }));
  const jIds = new Set<string>();
  const jornadas = list(d.jornadas, 'jornadas', 12).map((r, i) => {
    const per = r.periodos === undefined ? [] : r.periodos;
    if (!Array.isArray(per) || per.length > 16) throw validation('jornadas.periodos inválido', { field: 'jornadas.periodos' });
    return {
      id: uniqueId(r.id, 'jornadas', jIds),
      nombre: text(r.nombre, 'jornadas.nombre', 80, true),
      orden: Number.isInteger(r.orden) ? (r.orden as number) : i + 1,
      periodos: per.map((p) => {
        if (!Array.isArray(p) || p.length !== 2 || !p.every((t) => typeof t === 'string' && TIME_RE.test(t)) || toMin(p[1] as string) <= toMin(p[0] as string)) {
          throw validation('Bloque inválido: use HH:MM y un término posterior al inicio', { field: 'jornadas.periodos' });
        }
        return [p[0] as string, p[1] as string];
      }),
    };
  });
  const sIds = new Set<string>();
  const sedes = list(d.sedes, 'sedes', 10).map((r) => ({ id: uniqueId(r.id, 'sedes', sIds), nombre: text(r.nombre, 'sedes.nombre', 80, true), direccion: text(r.direccion, 'sedes.direccion', 120), traslado: hours(r.traslado, 'sedes.traslado', 240) }));
  const eIds = new Set<string>();
  const espacios = list(d.espacios, 'espacios', 150).map((r) => {
    const tipo = text(r.tipo, 'espacios.tipo', 20) || 'aula';
    if (!(ROOM_TYPES as readonly string[]).includes(tipo)) throw validation('espacios.tipo inválido', { field: 'espacios.tipo' });
    const sede = text(r.sede, 'espacios.sede', 20);
    if (sede && sIds.size && !sIds.has(sede)) throw validation('El espacio indica una sede que no existe', { field: 'espacios.sede' });
    const cap = hours(r.capacidad ?? 1, 'espacios.capacidad', 10);
    return { id: uniqueId(r.id, 'espacios', eIds), nombre: text(r.nombre, 'espacios.nombre', 80, true), sede, tipo, ubicacion: text(r.ubicacion, 'espacios.ubicacion', 80), capacidad: Math.max(1, Math.round(cap)), reservable: r.reservable === true };
  });
  const aIds = new Set<string>();
  const asignaturas = list(d.asignaturas, 'asignaturas', 80).map((r) => {
    const sala = text(r.sala, 'asignaturas.sala', 20) || 'aula';
    if (!(ROOM_TYPES as readonly string[]).includes(sala)) throw validation('asignaturas.sala inválida', { field: 'asignaturas.sala' });
    const bloque = r.bloque === undefined || r.bloque === null ? 2 : Number(r.bloque);
    if (!Number.isInteger(bloque) || bloque < 0 || bloque > 3) throw validation('asignaturas.bloque debe ser 0, 1, 2 o 3', { field: 'asignaturas.bloque' });
    return { id: uniqueId(r.id, 'asignaturas', aIds, SUBJECT_RE), nombre: text(r.nombre, 'asignaturas.nombre', 80, true), corto: text(r.corto, 'asignaturas.corto', 30), sala, bloque };
  });
  const reglasRaw = (d.pie_reglas ?? {}) as Record<string, unknown>;
  if (typeof reglasRaw !== 'object' || Array.isArray(reglasRaw)) throw validation('pie_reglas inválido', { field: 'pie_reglas' });
  const pie_reglas: Record<string, number> = {};
  for (const [k, def] of Object.entries({ base_jec: 10, base_sin_jec: 7, por_neep: 3, neet_jec: 8, neet_sin_jec: 6 })) {
    pie_reglas[k] = reglasRaw[k] === undefined || reglasRaw[k] === null || reglasRaw[k] === '' ? def : hours(reglasRaw[k], `pie_reglas.${k}`, 20);
  }
  return { anio, tabla6535: normTable6535(d.tabla6535), cursos, jornadas, sedes, espacios, asignaturas, pie: normPie(d.pie, seen), pie_reglas, actividades: normActivities(d.actividades), establecimiento: normSchool(d.establecimiento), fet: normFet(d.fet) };
}

export function prepareStaffingTeacher(d: Record<string, unknown>): Record<string, unknown> {
  const user_id = text(d.user_id, 'user_id', 90);
  if (user_id && !USER_RE.test(user_id)) throw validation('user_id inválido', { field: 'user_id' });
  const rawHoras = (d.horas ?? {}) as Record<string, unknown>;
  if (typeof rawHoras !== 'object' || Array.isArray(rawHoras)) throw validation('horas inválidas', { field: 'horas' });
  const horas: Record<string, number> = {};
  for (const k of STAFF_HOUR_KEYS) horas[k] = hours(rawHoras[k], `horas.${k}`);
  const total = STAFF_HOUR_KEYS.reduce((t, k) => t + horas[k]!, 0);
  if (total > MAX_CONTRACT_TOTAL) throw validation(`El contrato total no puede superar ${MAX_CONTRACT_TOTAL} horas`, { field: 'horas' });
  const jefRaw = d.jef_hist ?? {};
  if (typeof jefRaw !== 'object' || Array.isArray(jefRaw)) throw validation('jef_hist inválido', { field: 'jef_hist' });
  const jef_hist: Record<string, string> = {};
  for (const [y, c] of Object.entries(jefRaw as Record<string, unknown>)) {
    if (!/^20\d{2}$/.test(y)) throw validation('jef_hist inválido', { field: 'jef_hist' });
    jef_hist[y] = text(c, 'jef_hist', 60);
  }
  return {
    anio: year(d.anio),
    user_id,
    nombre: text(d.nombre, 'nombre', 120, true),
    codigo: text(d.codigo, 'codigo', 30),
    depto: text(d.depto, 'depto', 60),
    ciclo: text(d.ciclo, 'ciclo', 40),
    vacante: d.vacante === true,
    horas,
    contrato_anterior: d.contrato_anterior === undefined || d.contrato_anterior === null || d.contrato_anterior === '' ? null : hours(d.contrato_anterior, 'contrato_anterior'),
    sep_funciones: hours(d.sep_funciones, 'sep_funciones'),
    otras: text(d.otras, 'otras', 300),
    obs: text(d.obs, 'obs', 500),
    jef_hist,
    bloques: normTeacherBlocks(d.bloques),
    no_disponible: list(d.no_disponible, 'no_disponible', 30).map((r) => ({ dia: intIn(r.dia, 'no_disponible.dia', 0, 4), ...span(r, 'no_disponible'), motivo: text(r.motivo, 'no_disponible.motivo', 80) })),
    fet: (() => {
      const f = obj(d.fet, 'fet');
      return { dias_max: optInt(f.dias_max, 'fet.dias_max', 1, 5), bloques_dia: optInt(f.bloques_dia, 'fet.bloques_dia', 1, 16), ventanas: optInt(f.ventanas, 'fet.ventanas', 0, 40) };
    })(),
  };
}

export function prepareStaffingAssignment(d: Record<string, unknown>, teachers: Map<string, HeadlessRecord>): Record<string, unknown> {
  const anio = year(d.anio);
  const asignatura = text(d.asignatura, 'asignatura', 8, true);
  if (!SUBJECT_RE.test(asignatura)) throw validation('asignatura inválida', { field: 'asignatura' });
  const tipo = d.tipo === undefined || d.tipo === '' ? 'SR' : d.tipo;
  if (!STAFF_TYPES.includes(tipo as (typeof STAFF_TYPES)[number])) throw validation('tipo debe ser SR, SEP o PIE', { field: 'tipo' });
  if (!Array.isArray(d.cursos) || d.cursos.length === 0 || d.cursos.length > 30) throw validation('Indique entre 1 y 30 cursos', { field: 'cursos' });
  const cursos = [...new Set(d.cursos.map((c) => (typeof c === 'string' ? c.trim() : '')))];
  if (!cursos.every((c) => COURSE_RE.test(c))) throw validation('cursos inválidos', { field: 'cursos' });
  const docente_id = text(d.docente_id, 'docente_id', 90);
  if (docente_id) {
    const t = teachers.get(docente_id);
    if (!TEACHER_RE.test(docente_id) || !t || t.deleted_at || t.anio !== anio) throw validation('El docente no existe en la dotación de ese año', { field: 'docente_id' });
  }
  return {
    anio,
    docente_id,
    asignatura,
    tipo,
    horas: hours(d.horas, 'horas'),
    cursos,
    nombre: text(d.nombre, 'nombre', 120),
    franja: text(d.franja, 'franja', 80),
    horas_franja: d.horas_franja === undefined || d.horas_franja === null || d.horas_franja === '' ? null : hours(d.horas_franja, 'horas_franja'),
    espacio: text(d.espacio, 'espacio', 40),
  };
}

const UNIT_RE = /^(A:sta_[A-Za-z0-9_-]{1,80}|F:\S.{0,79})$/;

/** Bloque ubicado en un horario por curso: la asignación o franja, el día, el bloque de la jornada y su largo. */
export function prepareStaffingSession(d: Record<string, unknown>): Record<string, unknown> {
  const unidad = typeof d.unidad === 'string' ? d.unidad.trim() : '';
  if (!UNIT_RE.test(unidad)) throw validation('unidad inválida: use A:sta_… o F:<franja>', { field: 'unidad' });
  return { anio: year(d.anio), unidad, dia: intIn(d.dia, 'dia', 0, 4), p: intIn(d.p, 'p', 0, 15), len: intIn(d.len ?? 1, 'len', 1, 4), fijo: d.fijo === true };
}
