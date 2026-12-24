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
  return { anio, tabla6535: normTable6535(d.tabla6535), cursos, jornadas, sedes, espacios, asignaturas, pie: normPie(d.pie, seen), pie_reglas };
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
