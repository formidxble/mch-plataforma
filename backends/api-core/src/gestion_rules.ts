/**
 * Validación en el servidor de la gestión diaria (docs/02): cursos sin clases y datos del personal.
 * Se aplica en `mutate` (prepareOps); las importaciones masivas no pasan por aquí.
 */
import { validation } from '../../shared/errors';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const SUSPENSION_JORNADAS = ['ambas', 'manana', 'tarde'] as const;
const MAX_REASON = 200;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function validDate(v: string): boolean {
  if (!ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const COURSE_ID = /^crs_[A-Za-z0-9_-]{1,40}$/;

/**
 * Curso sin clases: rango de fechas válido, al menos un curso, jornada conocida y motivo breve.
 * Los cursos están en otro libro (DB_CORE): aquí se valida el formato del id, no su existencia.
 */
export function prepareSuspension(data: Record<string, unknown>): Record<string, unknown> {
  const from = str(data.date_from);
  const to = str(data.date_to) || from;
  if (!validDate(from) || !validDate(to)) throw validation('Fechas inválidas (AAAA-MM-DD)');
  if (to < from) throw validation('La fecha de término es anterior a la de inicio');
  const courses = Array.isArray(data.courses) ? [...new Set(data.courses.filter((c): c is string => typeof c === 'string'))] : [];
  if (courses.length === 0) throw validation('Indique al menos un curso');
  if (courses.some((c) => !COURSE_ID.test(c))) throw validation('Curso inválido');
  const jornada = str(data.jornada) || 'ambas';
  if (!(SUSPENSION_JORNADAS as readonly string[]).includes(jornada)) throw validation('Jornada inválida');
  const reason = str(data.reason);
  if (!reason) throw validation('Indique el motivo');
  if (reason.length > MAX_REASON) throw validation(`El motivo no puede superar ${MAX_REASON} caracteres`);
  return { ...data, date_from: from, date_to: to, courses, jornada, reason };
}

/** Cumpleaños `MM-DD` (sin año) o vacío. */
export function normBirthday(v: unknown): string {
  const s = str(v);
  if (!s) return '';
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) throw validation('Cumpleaños inválido (use MM-DD)');
  const mm = Number(m[1]);
  const dd = Number(m[2]);
  const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mm - 1];
  if (!max || dd < 1 || dd > max) throw validation('Cumpleaños inválido (use MM-DD)');
  return `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

const HOURS_KEYS = ['contrato', 'lectivas', 'no_lectivas'] as const;

/** Horas en número decimal: acepta `44`, `37,5` o `28:30` (formato del sistema anterior). */
export function parseHours(v: unknown): number {
  if (v === undefined || v === null || v === '') return 0;
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  const hm = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  if (hm) return Number(hm[1]) + Number(hm[2]) / 60;
  return /^\d{1,2}([.,]\d{1,2})?$/.test(s) ? Number(s.replace(',', '.')) : Number.NaN;
}

/** Horas semanales del contrato (cronológicas, 0 a 44), guardadas como número con 2 decimales. */
export function normHours(v: unknown): Record<string, number> {
  if (v === undefined || v === null || v === '') return { contrato: 0, lectivas: 0, no_lectivas: 0 };
  if (typeof v !== 'object' || Array.isArray(v)) throw validation('Horas inválidas');
  const src = v as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const k of HOURS_KEYS) {
    const n = parseHours(src[k]);
    if (!Number.isFinite(n) || n < 0 || n > 44) throw validation(`Horas ${k.replace('_', ' ')} inválidas (0 a 44)`);
    out[k] = Math.round(n * 100) / 100;
  }
  if (out.contrato! > 0 && out.lectivas! + out.no_lectivas! > out.contrato! + 0.01) throw validation('Las horas lectivas y no lectivas superan las de contrato');
  return out;
}
