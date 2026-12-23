/**
 * Calendario de evaluaciones (docs/02 «evaluations»): una evaluación por curso, fecha y asignatura.
 * Se arma un registro nuevo con los campos conocidos (lo demás se descarta). El autor lo sella
 * `libroPrepareOps`; el alcance por curso lo controla `libroAuthorize`.
 */
import { validation } from '../../shared/errors';

export const EVALUATION_TYPES = ['prueba', 'trabajo', 'disertacion', 'control', 'formativa', 'otra'] as const;

const COURSE_RE = /^crs_[A-Za-z0-9_-]{1,40}$/;
const SUBJECT_RE = /^[a-z0-9-]{2,60}$/;
const OA_RE = /^[A-Za-z0-9_.-]{1,80}$/;

function isoDate(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw validation('date inválida (AAAA-MM-DD)', { field: 'date' });
  const d = new Date(`${v}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw validation('date inválida', { field: 'date' });
  return v;
}

function text(v: unknown, field: string, max: number, required = false): string {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw validation(`${field} inválido`, { field });
  const t = v.trim();
  if (t.length > max) throw validation(`${field} supera ${max} caracteres`, { field });
  if (required && !t) throw validation(`Falta ${field}`, { field });
  return t;
}

export function prepareEvaluation(d: Record<string, unknown>): Record<string, unknown> {
  const course_id = text(d.course_id, 'course_id', 45, true);
  if (!COURSE_RE.test(course_id)) throw validation('course_id inválido', { field: 'course_id' });
  const asignatura = text(d.asignatura, 'asignatura', 60, true);
  if (!SUBJECT_RE.test(asignatura)) throw validation('asignatura inválida', { field: 'asignatura' });
  const tipo = d.tipo === undefined || d.tipo === '' ? 'prueba' : d.tipo;
  if (!EVALUATION_TYPES.includes(tipo as (typeof EVALUATION_TYPES)[number])) throw validation('tipo inválido', { field: 'tipo' });
  const oas = d.oas === undefined ? [] : d.oas;
  if (!Array.isArray(oas) || oas.length > 30 || !oas.every((x) => typeof x === 'string' && OA_RE.test(x))) throw validation('oas inválido', { field: 'oas' });
  const plan_id = text(d.plan_id, 'plan_id', 90);
  if (plan_id && !/^upl_[A-Za-z0-9_-]{1,80}$/.test(plan_id)) throw validation('plan_id inválido', { field: 'plan_id' });
  return {
    date: isoDate(d.date),
    course_id,
    asignatura,
    tipo,
    titulo: text(d.titulo, 'titulo', 120, true),
    notas: text(d.notas, 'notas', 500),
    oas: [...new Set(oas as string[])],
    plan_id,
    author_id: d.author_id,
  };
}
