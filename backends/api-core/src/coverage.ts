/**
 * Motor de candidatos de cobertura (docs/06 §A, docs/05 §3). Función pura, sin E/S.
 *
 * Para cada bloque del horario del funcionario ausente en una fecha, propone quiénes pueden cubrirlo:
 * - libres en ese horario (sin bloque que se cruce, incluidos los heredados por reemplazo),
 * - no ausentes ese día y sin otra cobertura asignada que se cruce,
 * - activos y con un perfil habilitado para cubrir.
 * Orden: prioridad por perfil (configurable; por defecto PIE → Convivencia → Docentes), luego quien
 * tenga menos coberturas ese día y luego por nombre.
 */
import type { HeadlessRecord } from '../../shared/sheets_engine';

export const DEFAULT_COVERAGE_PRIORITY = ['pie', 'convivencia', 'docente'];

export interface CoverageInput {
  /** `YYYY-MM-DD`. */
  date: string;
  absentUserId: string;
  users: HeadlessRecord[];
  blocks: HeadlessRecord[];
  absences: HeadlessRecord[];
  /** Perfiles que cubren, en orden de prioridad. */
  priority?: string[];
}

export interface CoverageCandidate {
  userId: string;
  name: string;
  role: string;
  coveragesToday: number;
}

export interface BlockCoverage {
  blockId: string;
  start: string;
  end: string;
  courseId: string;
  subject: string;
  candidates: CoverageCandidate[];
}

const DAY_NAMES: Record<string, number> = { lunes: 1, martes: 2, miercoles: 3, miércoles: 3, jueves: 4, viernes: 5, sabado: 6, sábado: 6, domingo: 7 };

/** Día ISO (1 = lunes … 7 = domingo) de una fecha `YYYY-MM-DD`, sin depender de la zona horaria. */
export function isoWeekday(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`Fecha inválida: ${date}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return d === 0 ? 7 : d;
}

export function blockDay(v: unknown): number | null {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7) return v;
  if (typeof v === 'string') {
    const n = Number(v);
    if (Number.isInteger(n) && n >= 1 && n <= 7) return n;
    return DAY_NAMES[v.trim().toLowerCase()] ?? null;
  }
  return null;
}

/** Minutos desde medianoche de `HH:MM`; `null` si no es válido. */
export function minutes(v: unknown): number | null {
  const m = typeof v === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(v.trim()) : null;
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

function overlaps(a0: number, a1: number, b0: number, b1: number): boolean {
  return a0 < b1 && b0 < a1;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** `true` si la ausencia cubre la fecha (`date_from` ≤ fecha ≤ `date_to`, o solo `date_from`). */
export function absenceCovers(a: HeadlessRecord, date: string): boolean {
  const from = str(a.date_from);
  const to = str(a.date_to) || from;
  return from !== '' && from <= date && date <= to;
}

interface Slot {
  start: number;
  end: number;
}

export function coverageCandidates(input: CoverageInput): BlockCoverage[] {
  const day = isoWeekday(input.date);
  const priority = input.priority && input.priority.length > 0 ? input.priority : DEFAULT_COVERAGE_PRIORITY;
  const users = input.users.filter((u) => u.status === 'active');
  const byId = new Map(users.map((u) => [u.id, u]));

  // Horario efectivo: bloques propios + los del titular si el funcionario lo reemplaza.
  const ownBlocks = new Map<string, HeadlessRecord[]>();
  for (const b of input.blocks) {
    if (blockDay(b.day) !== day) continue;
    const list = ownBlocks.get(str(b.user_id)) ?? [];
    list.push(b);
    ownBlocks.set(str(b.user_id), list);
  }
  const effectiveBlocks = (userId: string): HeadlessRecord[] => {
    const u = byId.get(userId);
    const titular = str(u?.replaces_user_id);
    return [...(ownBlocks.get(userId) ?? []), ...(titular ? (ownBlocks.get(titular) ?? []) : [])];
  };
  const busy = new Map<string, Slot[]>();
  const coveragesToday = new Map<string, number>();
  const absentToday = new Set<string>();

  for (const u of users) {
    busy.set(
      u.id,
      effectiveBlocks(u.id)
        .map((b) => ({ start: minutes(b.start), end: minutes(b.end) }))
        .filter((s): s is Slot => s.start !== null && s.end !== null && s.start < s.end),
    );
  }
  for (const a of input.absences) {
    if (!absenceCovers(a, input.date)) continue;
    absentToday.add(str(a.user_id));
    for (const c of Array.isArray(a.block_coverages) ? (a.block_coverages as Record<string, unknown>[]) : []) {
      if (str(c.date) && str(c.date) !== input.date) continue;
      const who = str(c.user_id);
      const start = minutes(c.start);
      const end = minutes(c.end);
      if (!who) continue;
      coveragesToday.set(who, (coveragesToday.get(who) ?? 0) + 1);
      if (start !== null && end !== null) busy.get(who)?.push({ start, end });
    }
  }

  const rank = (role: string) => {
    const i = priority.indexOf(role);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const nameOf = (u: HeadlessRecord) => `${str(u.nombres)} ${str(u.apellidos)}`.trim() || str(u.email);

  return effectiveBlocks(input.absentUserId)
    .map((b) => ({ b, start: minutes(b.start), end: minutes(b.end) }))
    .filter((x): x is { b: HeadlessRecord; start: number; end: number } => x.start !== null && x.end !== null && x.start < x.end)
    .sort((x, y) => x.start - y.start)
    .map(({ b, start, end }) => ({
      blockId: b.id,
      start: str(b.start),
      end: str(b.end),
      courseId: str(b.course_id),
      subject: str(b.subject),
      candidates: users
        .filter((u) => u.id !== input.absentUserId && priority.includes(str(u.role)) && !absentToday.has(u.id))
        .filter((u) => !(busy.get(u.id) ?? []).some((s) => overlaps(start, end, s.start, s.end)))
        .map((u) => ({ userId: u.id, name: nameOf(u), role: str(u.role), coveragesToday: coveragesToday.get(u.id) ?? 0 }))
        .sort((x, y) => rank(x.role) - rank(y.role) || x.coveragesToday - y.coveragesToday || x.name.localeCompare(y.name, 'es')),
    }));
}
