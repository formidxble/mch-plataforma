/**
 * Cierre de año visto desde los 3 servicios: qué falta, quién va atrasado y qué hay que copiar a mano en Apps Script.
 * Lógica pura sobre las respuestas de `admin.diagnostico`.
 */
import type { Service } from './api';

/**
 * Orden del cierre. API_CORE va al final porque su año activo es el que ve toda la plataforma: mientras falte otro
 * servicio, las pantallas siguen en el año anterior y nadie busca un libro que aún no existe.
 */
export const CLOSE_ORDER: Service[] = ['API_LIBRO', 'API_MATERIAL', 'API_CORE'];

export type BookState = 'abierto' | 'congelado' | 'falta' | 'error';

export interface Diag {
  service: string;
  version: string;
  activeYear: number;
  activeYearSet: boolean;
  calendarYear: number;
  books: Record<string, boolean>;
  yearly: Record<string, Record<string, BookState>>;
  audit: boolean;
  audits: Record<string, boolean>;
  backupFolder: boolean;
  closing: { year: number; startedAt: number } | null;
}

/** Respuesta de cada servicio: su diagnóstico, el mensaje de error o nada todavía. */
export type Diags = Partial<Record<Service, Diag | string>>;

export type StepState = 'cerrado' | 'pendiente' | 'a_medias' | 'en_curso';

export interface ClosePlan {
  /** Año por cerrar (o el último cerrado, si no falta nada). */
  year: number;
  steps: Record<Service, StepState>;
  /** Servicios que faltan, en orden. */
  pending: Service[];
  /** El cierre ya empezó en algún servicio y no terminó en todos. */
  started: boolean;
  /** Hay un año abierto que ya se puede cerrar. */
  canClose: boolean;
  /** Por qué no se puede seguir. */
  problems: string[];
}

export const isDiag = (d: Diag | string | undefined): d is Diag => typeof d === 'object';
/** Los servicios publicados antes de esta versión no informan el estado del cierre. */
export const isCurrent = (d: Diag): boolean => typeof d.calendarYear === 'number' && !!d.audits;

/** El servicio ya está en el año nuevo, pero con libros sin congelar o sin crear (alguien cambió ACTIVE_YEAR a mano). */
const incomplete = (d: Diag, year: number) => d.activeYear === year + 1 && Object.values(d.yearly).some((b) => b[year] === 'abierto' || b[year + 1] === 'falta');
/** El cierre de `year` terminó en este servicio. */
export const closedIn = (d: Diag, year: number): boolean => d.activeYear === year + 1 && !incomplete(d, year);

/** `null` mientras falte la respuesta de algún servicio. `today` en formato AAAA-MM-DD (Chile). */
export function closePlan(diags: Diags, today: string): ClosePlan | null {
  const all = CLOSE_ORDER.map((s) => [s, diags[s]] as const);
  if (all.some(([, d]) => d === undefined)) return null;
  const out: ClosePlan = { year: Number(today.slice(0, 4)), steps: { API_CORE: 'pendiente', API_LIBRO: 'pendiente', API_MATERIAL: 'pendiente' }, pending: [], started: false, canClose: false, problems: [] };
  for (const [s, d] of all) {
    if (!isDiag(d)) out.problems.push(`${s} no responde: ${String(d)}`);
    else if (!isCurrent(d)) out.problems.push(`${s} tiene publicada una versión anterior (${d.version}). Publique la versión nueva antes de cerrar el año.`);
  }
  if (out.problems.length) return out;

  const ds = all.map(([s, d]) => [s, d as Diag] as const);
  const years = ds.map(([, d]) => d.activeYear);
  const min = Math.min(...years);
  const max = Math.max(...years);
  if (max - min > 1) {
    out.problems.push(`Los servicios están en años muy distintos (${ds.map(([s, d]) => `${s} ${d.activeYear}`).join(', ')}). Revise la propiedad ACTIVE_YEAR de cada uno.`);
    return out;
  }
  const half = (d: Diag, y: number) => Object.values(d.yearly).some((b) => b[y] === 'congelado' || (b[y + 1] !== undefined && b[y + 1] !== 'falta'));
  const resuming = max > min || ds.some(([, d]) => incomplete(d, d.activeYear - 1));
  out.year = resuming ? max - 1 : min;
  for (const [s, d] of ds) {
    const y = out.year;
    out.steps[s] = closedIn(d, y) ? 'cerrado' : d.closing ? 'en_curso' : incomplete(d, y) || half(d, y) ? 'a_medias' : 'pendiente';
  }
  out.pending = CLOSE_ORDER.filter((s) => out.steps[s] !== 'cerrado');
  out.started = out.pending.length > 0 && Object.values(out.steps).some((x) => x !== 'pendiente');
  for (const s of out.pending) {
    const d = diags[s] as Diag;
    if (!d.backupFolder) out.problems.push(`Falta la propiedad BACKUP_FOLDER_ID en ${s} (carpeta de respaldos de Drive).`);
    for (const [book, states] of Object.entries(d.yearly)) if (states[out.year] === 'falta' || states[out.year] === 'error') out.problems.push(`${s} no puede abrir ${book}_${out.year}: revise la propiedad ${book}_${out.year}_ID.`);
  }
  // Se cierra al final del año (desde diciembre) o después; un cierre ya empezado siempre se puede completar.
  out.canClose = out.problems.length === 0 && out.pending.length > 0 && (out.started || today >= `${out.year}-12-01`);
  return out;
}

export interface ManualStep {
  service: Service;
  /** Propiedad que hay que crear en `service`. */
  property: string;
  /** Qué valor poner. */
  value: string;
  /** Ya hace falta hoy (no solo desde el 1 de enero). */
  urgent: boolean;
}

/** Propiedades que alguien debe copiar o fijar a mano en Apps Script: los ID de planillas no pasan por el navegador. */
export function manualSteps(diags: Diags): ManualStep[] {
  const out: ManualStep[] = [];
  const core = diags.API_CORE;
  for (const s of ['API_CORE', 'API_LIBRO', 'API_MATERIAL'] as Service[]) {
    const d = diags[s];
    if (!isDiag(d) || !isCurrent(d)) continue;
    if (!d.activeYearSet) out.push({ service: s, property: 'ACTIVE_YEAR', value: String(d.activeYear), urgent: true });
    if (s === 'API_CORE' || !isDiag(core)) continue;
    // La de este año y, cuando API_CORE ya la creó, la del siguiente.
    for (const y of [d.calendarYear, d.calendarYear + 1]) {
      if (!d.audits[y] && core.audits?.[y]) out.push({ service: s, property: `DB_AUDIT_${y}_ID`, value: `el mismo valor que tiene DB_AUDIT_${y}_ID en API_CORE`, urgent: y === d.calendarYear });
    }
  }
  return out;
}

/** Estado de la bitácora de un año en un servicio. */
export function auditLabel(diags: Diags, s: Service, year: number): { ok: boolean; text: string } {
  const d = diags[s];
  if (!isDiag(d) || !isCurrent(d)) return { ok: false, text: 'sin información' };
  if (d.audits[year]) return { ok: true, text: 'configurada' };
  const core = diags.API_CORE;
  if (s === 'API_CORE' || (isDiag(core) && !core.audits?.[year])) return { ok: false, text: `se crea al cerrar ${year - 1}` };
  return { ok: false, text: 'falta copiarla' };
}
