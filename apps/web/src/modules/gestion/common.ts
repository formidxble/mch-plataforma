import { addDays, inRange, isoWeekday, sameWeekday } from '../../lib/dates';
import type { Rec } from '../../lib/sync';
import { str } from '../../ui/context';

export const CORE_TABLES = ['users', 'courses', 'spaces'];

export const SECTIONS = ['INFO', 'ESTUDIANTES', 'UTP', 'PIE', 'COLEGIO', 'EXTERNA'];

export const byStart = (a: Rec, b: Rec) => str(a.start).localeCompare(str(b.start));

/** Bloques propios de un día (incluye los del titular si el usuario lo reemplaza). */
export function blocksFor(blocks: Rec[], userIds: string[], date: string): Rec[] {
  return blocks.filter((b) => userIds.includes(str(b.user_id)) && sameWeekday(b.day, date)).sort(byStart);
}

/** Días hábiles (lunes a viernes) entre dos fechas, inclusive; máximo 60. */
export function workdays(from: string, to: string): string[] {
  const out: string[] = [];
  if (!from) return out;
  const end = to && to >= from ? to : from;
  for (let d = from; d <= end && out.length < 60; d = addDays(d, 1)) if (isoWeekday(d) <= 5) out.push(d);
  return out;
}

export interface CoverageRow {
  date: string;
  block_id: string;
  start: string;
  end: string;
  user_id: string;
  material?: Record<string, unknown> | null;
}

export function coveragesOf(a: Rec): CoverageRow[] {
  return Array.isArray(a.block_coverages) ? (a.block_coverages as CoverageRow[]) : [];
}

export function activeOn(list: Rec[], date: string, from = 'date_from', to = 'date_to'): Rec[] {
  return list.filter((r) => inRange(date, r[from], r[to]));
}

export const LEAVE_KINDS = [
  { value: 'administrativo', label: 'Día administrativo' },
  { value: 'admin_medio', label: 'Medio día administrativo' },
  { value: 'permiso', label: 'Permiso' },
  { value: 'licencia', label: 'Licencia médica' },
  { value: 'capacitacion', label: 'Capacitación / comisión' },
  { value: 'otro', label: 'Otro' },
];

export const JORNADAS = [
  { value: 'completa', label: 'Jornada completa' },
  { value: 'manana', label: 'Mañana' },
  { value: 'tarde', label: 'Tarde' },
];

export const kindLabel = (k: unknown) => LEAVE_KINDS.find((x) => x.value === k)?.label ?? str(k);

export const STATUS_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = {
  pendiente: 'warn',
  aprobada: 'ok',
  rechazada: 'danger',
};
