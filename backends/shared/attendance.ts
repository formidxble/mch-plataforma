/**
 * Asistencia diaria dentro del registro mensual por estudiante (`attendance`, docs/02):
 * `days: { "03": { st: "A" }, "04": { st: "P" } }`.
 *
 * - P = presente · A = ausente · T = atraso (presente, llegó tarde) · J = ausencia justificada.
 * - Los totales los calcula siempre el servidor desde `days`. Lo migrado del prototipo trae solo totales
 *   mensuales sin días: al marcar el primer día de ese mes, esos totales quedan como `totals_base` y se
 *   suman, para no perderlos. El cliente no puede fijar `totals` ni `totals_base`.
 *
 * Es código compartido: lo usan el servidor (API_LIBRO) y el cliente (vista previa de totales).
 */
import { validation } from './errors';

export const ATT_STATUSES = ['P', 'A', 'T', 'J'] as const;
export type AttStatus = (typeof ATT_STATUSES)[number];

export interface AttDay {
  st: AttStatus;
  note?: string;
  /** Respaldo de una ausencia justificada (`ev_…`). */
  just_ev?: string;
}

export interface AttTotals {
  ausentes: number;
  atrasos: number;
  justificados: number;
  presentes: number;
  registrados: number;
}

const ZERO: AttTotals = { ausentes: 0, atrasos: 0, justificados: 0, presentes: 0, registrados: 0 };

/** `2026-06` o `202606` → `2026-06`; cualquier otra cosa → `''`. */
export function normMonth(v: unknown): string {
  if (typeof v !== 'string') return '';
  const m = /^(\d{4})-?(0[1-9]|1[0-2])$/.exec(v.trim());
  return m ? `${m[1]}-${m[2]}` : '';
}

/** Id estable de un registro nuevo (los migrados conservan el suyo). */
export function attendanceId(studentId: string, month: string): string {
  return `att_${studentId}_${normMonth(month).replace('-', '')}`;
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

function asTotals(v: unknown): AttTotals | null {
  if (!v || typeof v !== 'object') return null;
  const t = v as Record<string, unknown>;
  return { ausentes: num(t.ausentes), atrasos: num(t.atrasos), justificados: num(t.justificados), presentes: num(t.presentes), registrados: num(t.registrados) };
}

export function computeTotals(days: Record<string, AttDay>, base?: AttTotals | null): AttTotals {
  const out = { ...ZERO, ...(base ?? {}) };
  for (const d of Object.values(days)) {
    out.registrados++;
    if (d.st === 'A' || d.st === 'J') out.ausentes++;
    if (d.st === 'J') out.justificados++;
    if (d.st === 'T') out.atrasos++;
    if (d.st === 'P' || d.st === 'T') out.presentes++;
  }
  return out;
}

/** Valida `days` (días 01–31 del mes, estados conocidos, nota breve opcional). */
export function parseDays(v: unknown, month: string): Record<string, AttDay> {
  if (v === undefined || v === null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) throw validation('days inválido', { field: 'days' });
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate();
  const out: Record<string, AttDay> = {};
  for (const [day, raw] of Object.entries(v as Record<string, unknown>)) {
    const n = Number(day);
    if (!/^\d{2}$/.test(day) || n < 1 || n > last) throw validation(`Día inválido: ${day}`, { field: 'days' });
    const r = raw as Record<string, unknown> | null;
    const st = r && typeof r === 'object' ? r.st : undefined;
    if (!ATT_STATUSES.includes(st as AttStatus)) throw validation(`Estado de asistencia inválido el día ${day}`, { field: 'days' });
    const note = typeof r!.note === 'string' ? r!.note.trim() : '';
    if (note.length > 200) throw validation('La nota de asistencia admite hasta 200 caracteres', { field: 'days' });
    const ev = st === 'J' && typeof r!.just_ev === 'string' && /^ev_[A-Za-z0-9_-]{1,80}$/.test(r!.just_ev) ? r!.just_ev : '';
    out[day] = { st: st as AttStatus, ...(note ? { note } : {}), ...(ev ? { just_ev: ev } : {}) };
  }
  return out;
}

/**
 * Normaliza un registro de asistencia antes de escribirlo: mes `AAAA-MM`, días válidos y totales
 * calculados aquí (conservando los totales migrados como base).
 */
export function prepareAttendance(data: Record<string, unknown>, cur: Record<string, unknown> | undefined): Record<string, unknown> {
  const month = normMonth(data.month ?? cur?.month);
  if (!month) throw validation('month inválido (AAAA-MM)', { field: 'month' });
  if (typeof data.student_id !== 'string' || !data.student_id) throw validation('student_id es obligatorio', { field: 'student_id' });
  if (cur && (cur.student_id !== data.student_id || normMonth(cur.month) !== month)) throw validation('No se puede cambiar el estudiante o el mes de un registro de asistencia');
  const days = parseDays(data.days, month);
  let base: AttTotals | null = cur ? asTotals(cur.totals_base) : null;
  if (!base && cur) {
    const curDays = cur.days && typeof cur.days === 'object' ? Object.keys(cur.days as object).length : 0;
    if (curDays === 0) base = asTotals(cur.totals); // totales migrados sin detalle diario
  }
  const out: Record<string, unknown> = { ...data, month, days, totals: computeTotals(days, base) };
  if (base) out.totals_base = base;
  else delete out.totals_base;
  return out;
}

/** Totales de un registro tal como está guardado (los migrados solo traen `totals`). */
export function storedTotals(r: Record<string, unknown> | undefined): AttTotals {
  return asTotals(r?.totals) ?? { ...ZERO };
}
