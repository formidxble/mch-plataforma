/**
 * Solicitudes de fotocopiado (`copy_requests`, DB_MATERIAL). Un docente pide copias de un material del banco o
 * de un archivo propio; quien tiene `material.copies` (UTP o el encargado de multicopiado) las atiende.
 * Se valida y normaliza en el servidor: cantidades, fecha, enlace solo a Drive/Docs y estados conocidos.
 */
import { validation } from '../../shared/errors';

export const COPY_STATUSES = ['pendiente', 'en_proceso', 'lista', 'entregada', 'rechazada'] as const;
export const COPY_SIDES = ['doble', 'una'] as const;
export const COPY_COLORS = ['bn', 'color'] as const;
export const COPY_FINISH = ['corchete', 'suelto'] as const;
export const MAX_COPIES = 2000;

type Data = Record<string, unknown>;

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const pick = <T extends string>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (v: unknown): v is string => typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const DRIVE_URL = /^https:\/\/(drive|docs)\.google\.com\/[^\s<>"']{1,400}$/;

/**
 * Normaliza una solicitud. Quien solicita no fija el estado (queda `pendiente`); quien atiende solo cambia
 * el estado y su nota, sin tocar lo pedido.
 */
export function prepareCopyRequest(d: Data, opts: { processor: boolean; current: Data | undefined; userId: string }): Data {
  const cur = opts.current;
  const status = pick(d.status, COPY_STATUSES, 'pendiente');
  if (cur && opts.processor && cur.author_id !== opts.userId) {
    // Atención: se conserva lo pedido y solo cambia el estado.
    const changed = status !== cur.status;
    const { id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...pedido } = cur;
    return {
      ...pedido,
      status,
      status_note: text(d.status_note, 300),
      handled_by: changed ? opts.userId : (cur.handled_by ?? ''),
      ...(changed ? { status_at: new Date().toISOString() } : {}),
    };
  }
  const recurso = text(d.recurso, 160);
  if (!recurso) throw validation('Indique el material a copiar.', { field: 'recurso' });
  const copias = Number(d.copias);
  if (!Number.isInteger(copias) || copias < 1 || copias > MAX_COPIES) throw validation(`La cantidad de copias debe ser un entero entre 1 y ${MAX_COPIES}.`, { field: 'copias' });
  if (!validDate(d.needed_by)) throw validation('Fecha de entrega inválida.', { field: 'needed_by' });
  const enlace = text(d.enlace, 420);
  if (enlace && !DRIVE_URL.test(enlace)) throw validation('El enlace debe ser de Google Drive o Google Docs.', { field: 'enlace' });
  const material = text(d.material_id, 60);
  if (material && !/^mat_[A-Za-z0-9_-]{1,56}$/.test(material)) throw validation('Material inválido.', { field: 'material_id' });
  const own = !cur || cur.author_id === opts.userId;
  return {
    material_id: material,
    recurso,
    enlace,
    curso: text(d.curso, 60),
    copias,
    needed_by: d.needed_by,
    paginas: text(d.paginas, 60),
    caras: pick(d.caras, COPY_SIDES, 'doble'),
    color: pick(d.color, COPY_COLORS, 'bn'),
    terminacion: pick(d.terminacion, COPY_FINISH, 'corchete'),
    observaciones: text(d.observaciones, 500),
    // Quien solicita no cambia el estado; quien atiende y además es autor sí puede.
    status: opts.processor && own ? status : 'pendiente',
    status_note: opts.processor ? text(d.status_note, 300) : '',
    handled_by: cur?.handled_by ?? '',
    author_id: cur ? cur.author_id : opts.userId,
  };
}
