/**
 * Lógica del banco de material (sin interfaz, para poder probarla): etiquetas, filtros, cobertura de OA,
 * cesta de clase y enlaces de vista previa en Drive.
 */
import type { Catalog } from './catalog';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export const MATERIAL_KINDS = [
  { value: 'guia', label: 'Guía' },
  { value: 'evaluacion', label: 'Evaluación' },
  { value: 'diagnostico', label: 'Diagnóstico' },
  { value: 'presentacion', label: 'Presentación' },
  { value: 'pauta', label: 'Pauta / rúbrica' },
  { value: 'lectura', label: 'Lectura' },
  { value: 'taller', label: 'Taller / actividad' },
  { value: 'planificacion', label: 'Planificación' },
  { value: 'gestion', label: 'Gestión / transversal' },
  { value: 'formacion', label: 'Formación docente' },
  { value: 'otro', label: 'Otro' },
];
export const kindName = (k: unknown) => MATERIAL_KINDS.find((x) => x.value === k)?.label ?? (s(k) || 'Otro');

export type FileKind = 'pdf' | 'doc' | 'ppt' | 'xls' | 'img' | 'file';

/** Tipo de archivo por `file_kind`, tipo MIME o extensión. */
export function fileKind(m: Rec): FileKind {
  const fk = s(m.file_kind);
  if (['pdf', 'doc', 'ppt', 'xls', 'img'].includes(fk)) return fk as FileKind;
  const hint = `${s(m.mime_type)} ${s(m.name)}`.toLowerCase();
  if (/pdf/.test(hint)) return 'pdf';
  if (/word|\.docx?\b|document/.test(hint)) return 'doc';
  if (/presentation|powerpoint|\.pptx?\b/.test(hint)) return 'ppt';
  if (/sheet|excel|\.xlsx?\b|\.csv\b/.test(hint)) return 'xls';
  if (/image|\.(png|jpe?g|webp|gif)\b/.test(hint)) return 'img';
  return 'file';
}
export const FILE_KIND_LABEL: Record<FileKind, string> = { pdf: 'PDF', doc: 'Word', ppt: 'PowerPoint', xls: 'Excel', img: 'Imagen', file: 'Archivo' };

/** Nombre para mostrar: sin la fecha inicial `AAAA-MM-DD_` ni la extensión. */
export function displayName(m: Rec): string {
  return s(m.name)
    .replace(/^\s*20\d{2}-\d{2}-\d{2}[_ -]+/, '')
    .replace(/\.(docx?|pdf|pptx?|xlsx?|png|jpe?g|webp|txt)$/i, '')
    .replace(/_/g, ' ')
    .trim();
}

const DRIVE_ID = /^[A-Za-z0-9_-]{10,120}$/;

/** Enlaces de Drive (como en el banco anterior: se abren con la cuenta institucional del usuario). */
export function driveLinks(m: Rec): { preview: string; open: string } | null {
  const id = s(m.drive_id);
  if (!DRIVE_ID.test(id)) return null;
  return { preview: `https://drive.google.com/file/d/${id}/preview`, open: `https://drive.google.com/file/d/${id}/view` };
}

interface CatMaps {
  curso: Map<string, string>;
  asig: Map<string, string>;
  unidad: Map<string, string>;
  oaCode: Map<string, string>;
}
const MAPS = new WeakMap<Catalog, CatMaps>();
function maps(cat: Catalog): CatMaps {
  let m = MAPS.get(cat);
  if (!m) {
    m = {
      curso: new Map(cat.cursos.map((c) => [c.id, c.nombre])),
      asig: new Map(cat.asignaturas.map((a) => [a.id, a.nombre])),
      unidad: new Map(cat.unidades.map((u) => [`${u.curso}|${u.asignatura}|${u.unidad}`, u.etiqueta])),
      oaCode: new Map(cat.oas.map((o) => [o.id, o.codigo])),
    };
    MAPS.set(cat, m);
  }
  return m;
}

/** Código de un OA del catálogo (`OA 3`), o el id si no está. */
export function oaCode(id: string, cat: Catalog | null): string {
  return (cat && maps(cat).oaCode.get(id)) || id;
}

/** Curso, asignatura y unidad para mostrar: del catálogo si el id existe; si no, la etiqueta original. */
export function curriculumLabels(m: Rec, cat: Catalog | null): { curso: string; asignatura: string; unidad: string } {
  const mp = cat ? maps(cat) : null;
  const curso = mp?.curso.get(s(m.curso)) ?? (s(m.curso_label) || s(m.curso));
  const asignatura = mp?.asig.get(s(m.asignatura)) ?? (s(m.asignatura_label) || s(m.asignatura));
  const et = mp?.unidad.get(`${s(m.curso)}|${s(m.asignatura)}|${s(m.unidad)}`);
  const unidad = et ?? (s(m.unidad_label) || (s(m.unidad) ? `Unidad ${s(m.unidad)}` : ''));
  return { curso, asignatura, unidad };
}

/** Texto de búsqueda de un material (se calcula una vez por material). */
export function searchText(m: Rec, cat: Catalog | null): string {
  const l = curriculumLabels(m, cat);
  // Los códigos OA van compactos (` oa3 `) para que «OA 3» no calce con un 3 cualquiera.
  const codes = [...arr(m.oas).map((id) => oaCode(id, cat)), ...arr(m.oas_legacy)].map((c) => normText(c).replace(/\s+/g, ''));
  return `${normText(`${s(m.name)} ${l.curso} ${l.asignatura} ${l.unidad} ${kindName(m.kind)} ${s(m.tipo)} ${s(m.origen)} ${s(m.extracto)}`)} ${codes.join(' ')} `;
}

export interface BancoFilters {
  q: string;
  curso: string;
  asignatura: string;
  unidad: string;
  kind: string;
  oa: string;
  anio: string;
}
export const EMPTY_FILTERS: BancoFilters = { q: '', curso: '', asignatura: '', unidad: '', kind: '', oa: '', anio: '' };

export function normText(v: string): string {
  return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Material que cumple los filtros (curso/asignatura por id del catálogo o por etiqueta original). */
export function filterMaterials(list: Rec[], f: BancoFilters, cat: Catalog | null, text: (m: Rec) => string = (m) => searchText(m, cat)): Rec[] {
  const words = normText(f.q).replace(/\boa\s+(\d+)/g, 'oa$1').split(/\s+/).filter(Boolean);
  return list.filter((m) => {
    if (f.curso && m.curso !== f.curso && s(m.curso_label) !== f.curso) return false;
    if (f.asignatura && m.asignatura !== f.asignatura && s(m.asignatura_label) !== f.asignatura) return false;
    if (f.unidad && m.unidad !== f.unidad) return false;
    if (f.kind && (s(m.kind) || 'otro') !== f.kind) return false;
    if (f.oa && !arr(m.oas).includes(f.oa)) return false;
    if (f.anio && String(m.anio ?? '') !== f.anio) return false;
    if (!words.length) return true;
    const hay = text(m);
    return words.every((w) => (/^oa\d+$/.test(w) ? hay.includes(` ${w} `) : hay.includes(w)));
  });
}

/** Orden: más reciente primero, luego por nombre. */
export function sortMaterials(list: Rec[]): Rec[] {
  return list.slice().sort((a, b) => Number(b.anio ?? 0) - Number(a.anio ?? 0) || displayName(a).localeCompare(displayName(b), 'es'));
}

/* ---------- Cobertura de OA ---------- */

export interface OaCoverage {
  id: string;
  codigo: string;
  descripcion: string;
  count: number;
}
export interface UnitCoverage {
  unidad: string;
  etiqueta: string;
  nombre: string;
  oas: OaCoverage[];
  covered: number;
  total: number;
  pct: number;
  materials: number;
}

/** Cobertura de una asignatura en un curso: por unidad, cuántos OA tienen al menos un material del banco. */
export function coverage(cat: Catalog, materials: Rec[], curso: string, asignatura: string): { units: UnitCoverage[]; covered: number; total: number; pct: number } {
  const active = materials.filter((m) => m.status === 'activo' && m.curso === curso && m.asignatura === asignatura);
  const perOa = new Map<string, number>();
  for (const m of active) for (const id of arr(m.oas)) perOa.set(id, (perOa.get(id) ?? 0) + 1);
  const oas = cat.oas.filter((o) => o.curso === curso && o.asignatura === asignatura);
  const units = cat.unidades
    .filter((u) => u.curso === curso && u.asignatura === asignatura)
    .map((u): UnitCoverage => {
      const list = oas
        .filter((o) => o.unidades.includes(u.unidad))
        .sort((a, b) => a.numero - b.numero)
        .map((o) => ({ id: o.id, codigo: o.codigo, descripcion: o.descripcion, count: perOa.get(o.id) ?? 0 }));
      const covered = list.filter((o) => o.count > 0).length;
      return { unidad: u.unidad, etiqueta: u.etiqueta, nombre: s(u.nombre), oas: list, covered, total: list.length, pct: list.length ? Math.round((covered / list.length) * 100) : 0, materials: active.filter((m) => m.unidad === u.unidad).length };
    });
  const all = new Set(oas.map((o) => o.id));
  const coveredAll = [...all].filter((id) => (perOa.get(id) ?? 0) > 0).length;
  return { units, covered: coveredAll, total: all.size, pct: all.size ? Math.round((coveredAll / all.size) * 100) : 0 };
}

/** Resumen por asignatura de un curso (para el tablero de cobertura). */
export function courseCoverage(cat: Catalog, materials: Rec[], curso: string): { asignatura: string; nombre: string; covered: number; total: number; pct: number }[] {
  const asigs = [...new Set(cat.oas.filter((o) => o.curso === curso).map((o) => o.asignatura))];
  return asigs
    .map((a) => {
      const c = coverage(cat, materials, curso, a);
      return { asignatura: a, nombre: cat.asignaturas.find((x) => x.id === a)?.nombre ?? a, covered: c.covered, total: c.total, pct: c.pct };
    })
    .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
}

/* ---------- Cesta de clase ---------- */

const BASKET_KEY = 'mch-cesta-material';

export function loadBasket(store: Pick<Storage, 'getItem'> | null): string[] {
  try {
    const v = JSON.parse(store?.getItem(BASKET_KEY) ?? '[]') as unknown;
    return arr(v).slice(0, 50);
  } catch {
    return [];
  }
}

export function saveBasket(store: Pick<Storage, 'setItem' | 'removeItem'> | null, ids: string[]): void {
  if (!store) return;
  if (ids.length === 0) store.removeItem(BASKET_KEY);
  else store.setItem(BASKET_KEY, JSON.stringify([...new Set(ids)].slice(0, 50)));
}

/** Material sugerido para una clase: el de la unidad (o asignatura) planificada y lo que esté en la cesta. */
export function lessonOptions(materials: Rec[], plan: { curso: string; asignatura: string; unidad: string }, basket: string[]): Rec[] {
  const active = materials.filter((m) => m.status === 'activo');
  const inBasket = active.filter((m) => basket.includes(m.id));
  const same = plan.curso && plan.asignatura ? active.filter((m) => m.curso === plan.curso && m.asignatura === plan.asignatura && (!plan.unidad || !m.unidad || m.unidad === plan.unidad)) : [];
  const seen = new Set<string>();
  return [...inBasket, ...sortMaterials(same)].filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true))).slice(0, 200);
}
