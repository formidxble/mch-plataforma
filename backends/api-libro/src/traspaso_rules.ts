/**
 * Fichas de curso por secciones (`course_sections`, docs/09 «Ficha de traspaso» y «Riesgos del curso»).
 *
 * - `traspaso_AAAA` y `plan_AAAA`: UTP (`libro.edit_fichas`) y admin crean, asignan y editan todo; el responsable y los
 *   colaboradores solo escriben su sección, sin cambiar a quién está asignada ni su plazo.
 * - `riesgos_AAAA`: lo registra quien tiene `libro.course_events` en el curso; solo UTP lo elimina.
 * - `nuevo_AAAA` (curso que se arma con estudiantes de varios): solo la ven quienes atienden todo el colegio, quienes
 *   tienen una sección a cargo y las personas que UTP indicó en `lector_ids` (quien recibirá el curso).
 */
import { validation } from '../../shared/errors';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';

const FICHA_RE = /^(traspaso|nuevo|riesgos)_\d{4}$/;
const SECCION_RE = /^[a-z][a-z0-9_]{1,40}$/;
const PERSON_RE = /^usr_[A-Za-z0-9_-]{1,60}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ESTADOS = ['pendiente', 'en_proceso', 'lista'];
const MAX_TEXTO = 12_000;
const MAX_ITEMS = 120;

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
const sameIds = (a: unknown, b: unknown) => same([...ids(a)].sort(), [...ids(b)].sort());
const isKind = (r: Record<string, unknown> | undefined, kind: string) => typeof r?.ficha === 'string' && r.ficha.startsWith(`${kind}_`);

/** Responsable o colaborador de la sección. */
export function tieneSeccion(userId: string, r: Record<string, unknown>): boolean {
  return r.responsible_id === userId || ids(r.colaborador_ids).includes(userId);
}

/** Escritura de quien NO es UTP ni admin (el alcance por curso ya lo revisó `libroAuthorize`). */
export function seccionPermitida(userId: string, op: MutateOp, cur: HeadlessRecord | undefined): boolean {
  if (op.op === 'delete') return false;
  if (isKind(op.data, 'riesgos') && (!cur || isKind(cur, 'riesgos'))) return !cur || ['course_id', 'ficha', 'seccion'].every((f) => same(op.data?.[f], cur[f]));
  if (!cur || !tieneSeccion(userId, cur)) return false;
  return ['course_id', 'ficha', 'seccion', 'responsible_id', 'due_date'].every((f) => same(op.data?.[f], cur[f])) && ['colaborador_ids', 'lector_ids'].every((f) => sameIds(op.data?.[f], cur[f]));
}

/** `nuevo_*` reúne estudiantes de otros cursos: no basta con tener el curso de destino. */
export function nuevoVisible(userId: string, todoElColegio: boolean, r: Record<string, unknown>): boolean {
  return todoElColegio || tieneSeccion(userId, r) || ids(r.lector_ids).includes(userId);
}
/** Quien UTP indicó como lector de un curso nuevo lo consulta aunque el curso no fuera suyo ese año. */
export const esLectorDeNuevo = (userId: string, r: Record<string, unknown>) => isKind(r, 'nuevo') && ids(r.lector_ids).includes(userId);
export const esNuevo = (r: Record<string, unknown>) => isKind(r, 'nuevo');

/** Valida las fichas de traspaso, curso nuevo y riesgos. Las demás (`plan_*`) pasan sin cambios. */
export function prepareSeccion(d: Record<string, unknown>): Record<string, unknown> {
  if (typeof d.ficha !== 'string' || !/^(traspaso|nuevo|riesgos)_/.test(d.ficha)) return d;
  if (!FICHA_RE.test(d.ficha)) throw validation('ficha inválida', { field: 'ficha' });
  if (typeof d.seccion !== 'string' || !SECCION_RE.test(d.seccion)) throw validation('seccion inválida', { field: 'seccion' });
  const status = d.status === undefined || d.status === '' ? 'pendiente' : d.status;
  if (typeof status !== 'string' || !ESTADOS.includes(status)) throw validation('status inválido', { field: 'status' });
  const texto = d.texto ?? '';
  if (typeof texto !== 'string' || texto.length > MAX_TEXTO) throw validation(`texto supera ${MAX_TEXTO} caracteres`, { field: 'texto' });
  const items = d.items ?? [];
  if (!Array.isArray(items) || items.length > MAX_ITEMS || !items.every((x) => x && typeof x === 'object' && !Array.isArray(x))) throw validation('items inválido', { field: 'items' });
  const due = d.due_date ?? '';
  if (due !== '' && (typeof due !== 'string' || !DATE_RE.test(due))) throw validation('due_date inválida (AAAA-MM-DD)', { field: 'due_date' });
  const responsible = d.responsible_id ?? '';
  if (responsible !== '' && (typeof responsible !== 'string' || !PERSON_RE.test(responsible))) throw validation('responsible_id inválido', { field: 'responsible_id' });
  const people = (field: string) => {
    const list = d[field] ?? [];
    if (!Array.isArray(list) || list.length > 20 || !list.every((x) => typeof x === 'string' && PERSON_RE.test(x))) throw validation(`${field} inválido`, { field });
    return [...new Set(list as string[])];
  };
  const { lector_ids: _l, ...rest } = d;
  const lectores = people('lector_ids');
  return { ...rest, status, texto, items, due_date: due, responsible_id: responsible, colaborador_ids: people('colaborador_ids'), ...(lectores.length ? { lector_ids: lectores } : {}) };
}
