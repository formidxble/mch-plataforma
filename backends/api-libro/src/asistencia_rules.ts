/**
 * Reglas de servidor del área Asistencia (docs/09):
 * - `sin_fecha`: inasistencias de un mes que se conocen solo como total (migradas o cargadas desde Excel). El
 *   cliente las envía de forma explícita y el servidor las guarda como `totals_base`; así se puede fechar una
 *   inasistencia migrada sin contarla dos veces. `sin_fecha` nunca queda en la planilla.
 * - Certificados por asignar: respaldo sin estudiante ni curso (`scope_type: 'por_asignar'`), siempre reservado a
 *   su área como mínimo y solo para quienes trabajan con todos los cursos.
 * - `cert_dates`: fechas coherentes del certificado.
 */
import { computeTotals, prepareAttendance, storedTotals, type AttDay } from '../../shared/attendance';
import { validation } from '../../shared/errors';
import type { SessionClaims } from '../../shared/jwt_auth';

export const CERT_KINDS = ['certificado_medico', 'justificativo'];
const DAY_MS = 86_400_000;

const entero = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;

/** `prepareAttendance` más el campo transitorio `sin_fecha: { ausentes, justificados }`. */
export function prepareAttendanceRecord(data: Record<string, unknown>, cur: Record<string, unknown> | undefined): Record<string, unknown> {
  const { sin_fecha: sf, ...rest } = data;
  const out = prepareAttendance(rest, cur);
  if (sf === undefined || sf === null) return out;
  const v = (typeof sf === 'object' ? sf : {}) as Record<string, unknown>;
  const justificados = v.justificados ?? 0;
  if (!entero(v.ausentes, 31) || !entero(justificados, 31)) throw validation('sin_fecha inválido: use días enteros entre 0 y 31', { field: 'sin_fecha' });
  if (justificados > v.ausentes) throw validation('Los días justificados no pueden superar las inasistencias', { field: 'sin_fecha' });
  const days = out.days as Record<string, AttDay>;
  if (Object.values(days).filter((d) => d.st === 'A' || d.st === 'J').length + v.ausentes > 31) throw validation('Un mes no puede tener más de 31 inasistencias', { field: 'sin_fecha' });
  const base = { ...storedTotals({ totals: out.totals_base }), ausentes: v.ausentes, justificados };
  out.totals = computeTotals(days, base);
  if (Object.values(base).some((n) => n > 0)) out.totals_base = base;
  else delete out.totals_base;
  return out;
}

/** Certificado todavía sin estudiante: solo lo manejan quienes tienen todos los cursos. */
export function porAsignar(u: SessionClaims, table: string, r: Record<string, unknown>): boolean {
  return table === 'evidences' && r.scope_type === 'por_asignar' && !r.course_id && !r.student_id && u.courses.includes('*');
}

function fecha(v: unknown): number {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return NaN;
  const t = Date.parse(`${v}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v ? t : NaN;
}

/** Valida las fechas de un certificado y fija la confidencialidad mínima de los que esperan estudiante. */
export function prepareCertificate(data: Record<string, unknown>): Record<string, unknown> {
  const out = { ...data };
  if (out.scope_type === 'por_asignar') {
    if (!CERT_KINDS.includes(String(out.kind))) throw validation('Solo un certificado o justificativo puede quedar por asignar', { field: 'kind' });
    if ((out.confidentiality ?? 'normal') === 'normal') out.confidentiality = 'area';
  }
  const cd = out.cert_dates;
  if (cd === undefined || cd === null) return out;
  const c = (typeof cd === 'object' ? cd : {}) as Record<string, unknown>;
  // Los respaldos migrados pueden traer solo la cantidad de días.
  const soloDias = !c.inicio && !c.termino && c.dias_habiles !== undefined;
  const ini = fecha(c.inicio);
  const fin = fecha(c.termino);
  if (!soloDias && (!(fin >= ini) || fin - ini > 365 * DAY_MS)) throw validation('Fechas del certificado inválidas', { field: 'cert_dates' });
  if (c.dias_habiles !== undefined && c.dias_habiles !== null && !entero(c.dias_habiles, 366)) throw validation('Días hábiles inválidos', { field: 'cert_dates' });
  return out;
}

