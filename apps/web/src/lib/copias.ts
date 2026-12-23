/** Solicitudes de fotocopiado (sin interfaz, para poder probarlo): etiquetas, cola de impresión y texto. */
import type { Rec } from './sync';

export const COPY_STATUS = [
  { value: 'pendiente', label: 'Pendiente', tone: 'warn' },
  { value: 'en_proceso', label: 'En proceso', tone: 'info' },
  { value: 'lista', label: 'Lista para retirar', tone: 'ok' },
  { value: 'entregada', label: 'Entregada', tone: 'neutral' },
  { value: 'rechazada', label: 'Rechazada', tone: 'danger' },
] as const;
export type CopyStatus = (typeof COPY_STATUS)[number]['value'];
export const statusLabel = (v: unknown) => COPY_STATUS.find((s) => s.value === v)?.label ?? 'Pendiente';
export const statusTone = (v: unknown) => COPY_STATUS.find((s) => s.value === v)?.tone ?? 'warn';

export const SIDES = [
  { value: 'doble', label: 'Doble cara' },
  { value: 'una', label: 'Una cara' },
] as const;
export const COLORS = [
  { value: 'bn', label: 'Blanco y negro' },
  { value: 'color', label: 'Color' },
] as const;
export const FINISH = [
  { value: 'corchete', label: 'Corcheteado' },
  { value: 'suelto', label: 'Suelto' },
] as const;
const label = (list: readonly { value: string; label: string }[], v: unknown) => list.find((x) => x.value === v)?.label ?? list[0]!.label;

export function formatText(r: Rec): string {
  return [label(SIDES, r.caras), label(COLORS, r.color), label(FINISH, r.terminacion)].join(' · ');
}

/** Siguiente paso de la cola para quien atiende. */
export function nextStatus(v: unknown): { value: CopyStatus; label: string } | null {
  if (v === 'pendiente') return { value: 'en_proceso', label: 'Tomar' };
  if (v === 'en_proceso') return { value: 'lista', label: 'Marcar lista' };
  if (v === 'lista') return { value: 'entregada', label: 'Entregada' };
  return null;
}

export const QUEUE_FILTERS = [
  { value: 'activas', label: 'Por atender' },
  { value: 'lista', label: 'Listas' },
  { value: 'entregada', label: 'Entregadas' },
  { value: 'rechazada', label: 'Rechazadas' },
  { value: 'todas', label: 'Todas' },
] as const;
export type QueueFilter = (typeof QUEUE_FILTERS)[number]['value'];

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Cola ordenada por fecha de entrega (y luego por antigüedad de la solicitud). */
export function queue(list: Rec[], filter: QueueFilter): Rec[] {
  const keep = (r: Rec) => (filter === 'todas' ? true : filter === 'activas' ? r.status === 'pendiente' || r.status === 'en_proceso' || !r.status : r.status === filter);
  return list.filter(keep).sort((a, b) => str(a.needed_by).localeCompare(str(b.needed_by)) || Number(a.updated_at ?? 0) - Number(b.updated_at ?? 0));
}

/** Urgencia según la fecha de entrega: atrasada, hoy o sin urgencia. */
export function urgency(r: Rec, today: string): 'atrasada' | 'hoy' | '' {
  if (r.status === 'entregada' || r.status === 'rechazada' || r.status === 'lista') return '';
  const d = str(r.needed_by);
  return d < today ? 'atrasada' : d === today ? 'hoy' : '';
}

export function totals(list: Rec[]): { solicitudes: number; copias: number } {
  return { solicitudes: list.length, copias: list.reduce((n, r) => n + (Number(r.copias) || 0), 0) };
}

const fmtDate = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');

/** Texto de la solicitud para pegar en un correo o mensaje. */
export function requestText(r: Rec, solicita = ''): string {
  return [
    'Solicitud de fotocopiado · Colegio Marina de Chile',
    `Material: ${str(r.recurso)}`,
    r.enlace ? `Enlace: ${str(r.enlace)}` : '',
    r.curso ? `Curso: ${str(r.curso)}` : '',
    `Copias: ${Number(r.copias) || 0}`,
    `Entrega: ${fmtDate(str(r.needed_by))}`,
    `Formato: ${formatText(r)}`,
    r.paginas ? `Páginas: ${str(r.paginas)}` : '',
    r.observaciones ? `Observaciones: ${str(r.observaciones)}` : '',
    solicita ? `Solicita: ${solicita}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Validación en el navegador (la definitiva es la del servidor). */
export function validateRequest(f: { recurso: string; copias: string; needed_by: string; enlace: string }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.recurso.trim()) e.recurso = 'Indique el material.';
  const n = Number(f.copias);
  if (!Number.isInteger(n) || n < 1 || n > 2000) e.copias = 'Entre 1 y 2000.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.needed_by)) e.needed_by = 'Elija la fecha.';
  if (f.enlace.trim() && !/^https:\/\/(drive|docs)\.google\.com\//.test(f.enlace.trim())) e.enlace = 'Solo enlaces de Google Drive o Docs.';
  return e;
}
