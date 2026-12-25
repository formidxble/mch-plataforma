/**
 * Banco docente por ciclo (sin interfaz, para poder probarlo): ciclos del menú, cursos, asignaturas y
 * unidades con sus conteos, versiones agrupadas de un mismo material y enlaces de Drive por tipo de archivo.
 */
import { coverage, fileKind, normText, searchText, type FileKind } from './banco';
import type { Catalog, CatOa } from './catalog';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/* ---------- Ciclos del menú ---------- */

export interface CicloDef {
  /** Valor de `materials.ciclo`. */
  id: string;
  path: string;
}
export const CICLOS: CicloDef[] = [
  { id: '1° Ciclo', path: '/banco-1-ciclo' },
  { id: '2° Ciclo', path: '/banco-2-ciclo' },
  { id: 'Enseñanza Media', path: '/banco-media' },
  { id: 'Profesores', path: '/banco-profesores' },
];
export const cicloPath = (ciclo: string): string => CICLOS.find((c) => c.id === ciclo)?.path ?? '/banco';
export const cicloDePath = (path: string): string => CICLOS.find((c) => c.path === path)?.id ?? '';

const NIVEL_CICLO: Record<string, string> = { k: '1° Ciclo', pk: '1° Ciclo', '1b': '1° Ciclo', '2b': '1° Ciclo', '3b': '1° Ciclo', '4b': '1° Ciclo', '5b': '2° Ciclo', '6b': '2° Ciclo', '7b': '2° Ciclo', '8b': '2° Ciclo', '1m': 'Enseñanza Media', '2m': 'Enseñanza Media', '3m': 'Enseñanza Media', '4m': 'Enseñanza Media', '3m4m': 'Enseñanza Media', hc: 'Enseñanza Media' };
/** Ciclo de un curso del catálogo (`4b` → «1° Ciclo»). */
export const cicloDeNivel = (nivel: string): string => NIVEL_CICLO[nivel] ?? '';

/** Ciclo del material: el guardado o, si falta, el que corresponde a su curso. */
export function cicloOf(m: Rec): string {
  const c = s(m.ciclo);
  if (c) return c;
  if (s(m.curso_label) === 'Profesores') return 'Profesores';
  return NIVEL_CICLO[s(m.curso)] ?? '';
}

/** Material publicado (lo que ve el banco). */
export const isPublished = (m: Rec) => (s(m.status) || 'activo') === 'activo';

/* ---------- Curso, asignatura y unidad del tablero ---------- */

/** Clave de curso: id del catálogo (`1m`) o la etiqueta original (`Profesores`, `Transversal`, `Kínder`). */
export const cursoKey = (m: Rec): string => s(m.curso) || s(m.curso_label);
export const asigKey = (m: Rec): string => s(m.asignatura) || s(m.asignatura_label);

/** Clave de unidad: la del catálogo (`1`, `quimica-1`) o, si falta, el número de «Unidad n» o la etiqueta. */
export function unitKey(m: Rec): string {
  const u = s(m.unidad);
  if (u) return u;
  const l = s(m.unidad_label);
  const n = /^Unidad\s+(\d+)$/i.exec(l);
  return n ? n[1]! : l;
}

/* ---------- Ciencias Naturales de 1° y 2° Medio ---------- */

const CN = 'ciencias-naturales';
const EJES_CN: Record<string, string> = { biologia: 'Biología', fisica: 'Física', quimica: 'Química' };
const ejeCn = (unidad: string) => /^(biologia|fisica|quimica)-\d+$/.exec(unidad)?.[1] ?? '';

/** Asignatura del catálogo y eje (`biologia`) de una asignatura del tablero (`ciencias-naturales:biologia`). */
export function splitAsig(key: string): { asignatura: string; eje: string } {
  const i = key.indexOf(':');
  return i === -1 ? { asignatura: key, eje: '' } : { asignatura: key.slice(0, i), eje: key.slice(i + 1) };
}

/** Asignatura del tablero para una asignatura y unidad del catálogo (`ciencias-naturales` + `biologia-1` → `ciencias-naturales:biologia`). */
export function boardAsig(asignatura: string, unidad: string): string {
  const eje = asignatura === CN ? ejeCn(unidad) : '';
  return eje ? `${CN}:${eje}` : asignatura;
}

/**
 * Asignatura del tablero: en 1° y 2° Medio el catálogo agrupa Biología, Física y Química en Ciencias
 * Naturales (unidades `biologia-1`, `fisica-2`…); el banco las muestra por separado, como el anterior.
 */
export const boardAsigKey = (m: Rec): string => boardAsig(asigKey(m), unitKey(m));

/** ¿La unidad del catálogo pertenece a la asignatura del tablero? */
export function unitInAsig(unidad: string, key: string): boolean {
  const { eje } = splitAsig(key);
  return !eje || unidad.startsWith(`${eje}-`);
}

/** ¿El OA del catálogo es del curso y de la asignatura del tablero? */
export function oaInAsig(o: CatOa, curso: string, key: string): boolean {
  return o.curso === curso && o.asignatura === splitAsig(key).asignatura && o.unidades.some((u) => unitInAsig(u, key));
}

/** Unidad con que se abre una asignatura: la primera (`1` o `biologia-1`). */
export const firstUnit = (key: string): string => (splitAsig(key).eje ? `${splitAsig(key).eje}-1` : '1');

/** % de OA del catálogo de la asignatura del tablero con al menos un material publicado. */
export function subjectCoverage(cat: Catalog, materials: Rec[], curso: string, key: string): number {
  const { asignatura, eje } = splitAsig(key);
  if (!eje) return coverage(cat, materials, curso, asignatura).pct;
  const oas = cat.oas.filter((o) => oaInAsig(o, curso, key));
  const withMat = new Set(materials.filter((m) => (s(m.status) || 'activo') === 'activo' && m.curso === curso && m.asignatura === asignatura).flatMap((m) => arr(m.oas)));
  return oas.length ? Math.round((oas.filter((o) => withMat.has(o.id)).length / oas.length) * 100) : 0;
}

/** Orden de los cursos del colegio (los que no están, al final y por nombre). */
const CURSO_ORDER = ['Kínder', 'k', '1b', '2b', '3b', '4b', '5b', '6b', '7b', '8b', '1m', '2m', '3m', '4m', '3m4m', 'hc', 'Electivos', 'Transversal', 'Profesores'];
const cursoRank = (k: string) => {
  const i = CURSO_ORDER.indexOf(k);
  return i === -1 ? 500 : i;
};

export interface Labels {
  curso: (key: string) => string;
  asig: (key: string) => string;
}

/** Nombres para mostrar: los del catálogo o, si no están, la etiqueta original del material. */
export function labelsFor(materials: Rec[], cat: Catalog | null): Labels {
  const curso = new Map<string, string>();
  const asig = new Map<string, string>();
  for (const m of materials) {
    if (m.curso && m.curso_label && !curso.has(s(m.curso))) curso.set(s(m.curso), s(m.curso_label));
    if (m.asignatura && m.asignatura_label && !asig.has(s(m.asignatura))) asig.set(s(m.asignatura), s(m.asignatura_label));
  }
  // El catálogo nombra «Electivos 3° y 4° Medio (Plan Diferenciado HC)»; el banco los agrupa como «Electivos».
  const cc = new Map((cat?.cursos ?? []).filter((c) => c.id !== 'hc').map((c) => [c.id, c.nombre]));
  const ca = new Map((cat?.asignaturas ?? []).map((a) => [a.id, a.nombre]));
  return {
    curso: (k) => curso.get(k) ?? cc.get(k) ?? (k === 'hc' ? 'Electivos' : k),
    asig: (k) => {
      const { eje } = splitAsig(k);
      if (eje) return EJES_CN[eje] ?? k;
      return ca.get(k) ?? asig.get(k) ?? k;
    },
  };
}

export interface CountOpt {
  key: string;
  label: string;
  count: number;
  /** % de OA del catálogo con al menos un material (solo asignaturas del catálogo). */
  pct?: number | null;
}

export function cicloCounts(materials: Rec[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of materials) out.set(cicloOf(m), (out.get(cicloOf(m)) ?? 0) + 1);
  return out;
}

export function courseOptions(materials: Rec[], ciclo: string, labels: Labels): CountOpt[] {
  const counts = new Map<string, number>();
  for (const m of materials) if ((!ciclo || cicloOf(m) === ciclo) && cursoKey(m)) counts.set(cursoKey(m), (counts.get(cursoKey(m)) ?? 0) + 1);
  return [...counts.entries()].map(([key, count]) => ({ key, label: labels.curso(key), count })).sort((a, b) => cursoRank(a.key) - cursoRank(b.key) || a.label.localeCompare(b.label, 'es'));
}

/** Asignaturas del curso, de más a menos material, con el % de OA cubiertos. */
export function subjectOptions(materials: Rec[], ciclo: string, curso: string, labels: Labels, cat: Catalog | null): CountOpt[] {
  const counts = new Map<string, number>();
  for (const m of materials) if ((!ciclo || cicloOf(m) === ciclo) && cursoKey(m) === curso && boardAsigKey(m)) counts.set(boardAsigKey(m), (counts.get(boardAsigKey(m)) ?? 0) + 1);
  return [...counts.entries()]
    .map(([key, count]) => {
      const hasOas = cat?.oas.some((o) => oaInAsig(o, curso, key));
      return { key, label: labels.asig(key), count, pct: cat && hasOas ? subjectCoverage(cat, materials, curso, key) : null };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'es'));
}

export interface UnitTab {
  key: string;
  label: string;
}

/** Pestañas de unidad: «Todas» y las del catálogo; si no hay, las del material o Unidad 1 a 4. */
export function unitTabs(cat: Catalog | null, curso: string, asig: string, subjectMaterials: Rec[]): UnitTab[] {
  if (curso === 'Profesores') return [{ key: '', label: 'Todas' }];
  if (curso === 'Transversal') return [{ key: 'Transversal', label: 'Transversal' }];
  const { asignatura, eje } = splitAsig(asig);
  const fromCat = (cat?.unidades ?? []).filter((u) => u.curso === curso && u.asignatura === asignatura && unitInAsig(u.unidad, asig) && u.unidad !== 'general' && u.unidad !== 'transversal');
  if (fromCat.length) return [{ key: '', label: 'Todas' }, ...fromCat.map((u) => ({ key: u.unidad, label: eje ? `Unidad ${u.unidad.slice(eje.length + 1)}` : u.etiqueta }))];
  const keys = new Set(['1', '2', '3', '4', ...subjectMaterials.map(unitKey).filter(Boolean)]);
  const tabs = [...keys].sort((a, b) => (Number(a) || 99) - (Number(b) || 99) || a.localeCompare(b, 'es')).map((k) => ({ key: k, label: /^\d+$/.test(k) ? `Unidad ${k}` : k }));
  return [{ key: '', label: 'Todas' }, ...tabs];
}

export interface Selection {
  ciclo: string;
  curso: string;
  asig: string;
  unidad: string;
}

/** Al elegir un ciclo: primer curso, primera asignatura por nombre y la Unidad 1 (como el banco anterior). */
export function defaultsForCiclo(materials: Rec[], ciclo: string, labels: Labels): Selection {
  if (!ciclo) {
    const has = materials.some((m) => cursoKey(m) === '1m' && asigKey(m) === 'matematica');
    if (has) return { ciclo: '', curso: '1m', asig: 'matematica', unidad: '1' };
  }
  const curso = courseOptions(materials, ciclo, labels)[0]?.key ?? '';
  const asig = subjectOptions(materials, ciclo, curso, labels, null).sort((a, b) => a.label.localeCompare(b.label, 'es'))[0]?.key ?? '';
  return { ciclo, curso, asig, unidad: curso === 'Transversal' ? 'Transversal' : curso === 'Profesores' ? '' : firstUnit(asig) };
}

/** Al elegir un curso: la asignatura con más material y todas las unidades. */
export function defaultsForCurso(materials: Rec[], ciclo: string, curso: string, labels: Labels): Selection {
  const asig = subjectOptions(materials, ciclo, curso, labels, null)[0]?.key ?? '';
  return { ciclo, curso, asig, unidad: curso === 'Transversal' ? 'Transversal' : '' };
}

/* ---------- Filtros secundarios ---------- */

export const isExternal = (origen: unknown) => Boolean(s(origen)) && s(origen) !== 'Docentes Colegio';
export const origenOf = (m: Rec) => s(m.origen) || 'Docentes Colegio';
export const tipoOf = (m: Rec) => s(m.tipo) || kindTipo(s(m.kind));
const KIND_TIPO: Record<string, string> = { guia: 'Guía', evaluacion: 'Evaluación', diagnostico: 'Diagnóstico', presentacion: 'Presentación', pauta: 'Rúbrica', lectura: 'Lectura', taller: 'Taller/Actividad', planificacion: 'Planificación', gestion: 'Gestión/Transversal', formacion: 'Formación Docente', otro: 'Otro' };
export const kindTipo = (k: string) => KIND_TIPO[k] ?? 'Otro';

export interface BoardFilters {
  q: string;
  tipo: string;
  origen: string;
  /** `2026`, `2025`, `__CROSS__` (versiones de ambos años) o `__MULTI__` (con varias versiones). */
  anio: string;
  oa: string;
  agrupar: boolean;
}
export const EMPTY_BOARD_FILTERS: BoardFilters = { q: '', tipo: '', origen: '', anio: '', oa: '', agrupar: true };

/** Cuántos filtros del panel «Filtros» están activos (para el punto del botón). */
export const activeFilterCount = (f: BoardFilters) => (f.tipo ? 1 : 0) + (f.origen ? 1 : 0) + (f.anio ? 1 : 0) + (f.agrupar ? 0 : 1);

export function filterBoard(list: Rec[], f: BoardFilters, versions: VersionIndex, text: (m: Rec) => string): Rec[] {
  const words = normText(f.q).replace(/\boa\s+(\d+)/g, 'oa$1').split(/\s+/).filter(Boolean);
  return list.filter((m) => {
    if (f.tipo && tipoOf(m) !== f.tipo) return false;
    if (f.origen === '__EXT__' ? !isExternal(m.origen) : f.origen && origenOf(m) !== f.origen) return false;
    const v = versions.get(m.id);
    if (f.anio === '__CROSS__' ? !v?.crossYear : f.anio === '__MULTI__' ? !v : f.anio && String(m.anio ?? '') !== f.anio) return false;
    if (f.oa && !arr(m.oas).includes(f.oa)) return false;
    if (!words.length) return true;
    const hay = text(m);
    return words.every((w) => (/^oa\d+$/.test(w) ? hay.includes(` ${w} `) : hay.includes(w)));
  });
}

/* ---------- Versiones de un mismo material ---------- */

export interface VersionInfo {
  /** Ids de la familia, del más nuevo al más antiguo. */
  ids: string[];
  /** Rótulo corto de esta versión: «2026», «2025 · 12/03», «2025 · Word» o «2025 · 12/03 (v2)». */
  tag: string;
  years: number[];
  crossYear: boolean;
}
export type VersionIndex = Map<string, VersionInfo>;

const KIND_PRIO: Record<FileKind, number> = { doc: 0, ppt: 1, xls: 2, pdf: 3, img: 4, file: 5 };
const KIND_SHORT: Record<FileKind, string> = { doc: 'Word', ppt: 'PPT', xls: 'Excel', pdf: 'PDF', img: 'Imagen', file: 'Arch' };
const shortDate = (name: string) => {
  const m = /^\s*20\d{2}-(\d{2})-(\d{2})[_ -]/.exec(name);
  return m ? `${m[2]}/${m[1]}` : '';
};
const sortDate = (name: string) => {
  const m = /^\s*(20\d{2})-(\d{2})-(\d{2})[_ -]/.exec(name);
  return m ? Number(`${m[1]}${m[2]}${m[3]}`) : 0;
};

/** Familias de versiones (`version_group`) con al menos dos archivos. */
export function versionIndex(materials: Rec[]): VersionIndex {
  const groups = new Map<string, Rec[]>();
  for (const m of materials) {
    const g = s(m.version_group);
    if (g) groups.set(g, [...(groups.get(g) ?? []), m]);
  }
  const out: VersionIndex = new Map();
  for (const grp of groups.values()) {
    if (grp.length < 2) continue;
    grp.sort((a, b) => Number(b.anio ?? 0) - Number(a.anio ?? 0) || sortDate(s(b.name)) - sortDate(s(a.name)) || KIND_PRIO[fileKind(a)] - KIND_PRIO[fileKind(b)] || s(a.name).localeCompare(s(b.name), 'es'));
    const years = [...new Set(grp.map((m) => Number(m.anio ?? 0)))].sort((a, b) => b - a);
    const ids = grp.map((m) => m.id);
    const used = new Map<string, number>();
    for (const m of grp) {
      const year = Number(m.anio ?? 0);
      const sameYear = grp.filter((x) => Number(x.anio ?? 0) === year);
      let tag = String(year);
      if (sameYear.length > 1) {
        const sd = shortDate(s(m.name));
        const sameDate = sameYear.filter((x) => shortDate(s(x.name)) === sd);
        if (sd && sameDate.length === 1) tag = `${year} · ${sd}`;
        else if (sameDate.filter((x) => fileKind(x) === fileKind(m)).length === 1) tag = `${year} · ${KIND_SHORT[fileKind(m)]}`;
        else if (sd) tag = `${year} · ${sd}`;
      }
      const seen = used.get(tag) ?? 0;
      used.set(tag, seen + 1);
      out.set(m.id, { ids, tag: seen ? `${tag} (v${seen + 1})` : tag, years, crossYear: years.length > 1 });
    }
  }
  return out;
}

export interface CardGroup {
  primary: Rec;
  versions: Rec[];
}

/** Una tarjeta por familia: la versión más nueva que cumple los filtros, con todas sus versiones. */
export function groupForDisplay(filtered: Rec[], versions: VersionIndex, byId: Map<string, Rec>, collapse: boolean): CardGroup[] {
  if (!collapse) return filtered.map((m) => ({ primary: m, versions: [m] }));
  const matching = new Set(filtered.map((m) => m.id));
  const seen = new Set<string>();
  const out: CardGroup[] = [];
  for (const m of filtered) {
    const v = versions.get(m.id);
    if (!v) {
      out.push({ primary: m, versions: [m] });
      continue;
    }
    const key = v.ids[0]!;
    if (seen.has(key)) continue;
    seen.add(key);
    const all = v.ids.map((id) => byId.get(id)).filter((x): x is Rec => Boolean(x));
    out.push({ primary: all.find((x) => matching.has(x.id)) ?? m, versions: all.length > 1 ? all : [m] });
  }
  return out;
}

/* ---------- Archivo en Drive ---------- */

const DRIVE_ID = /^[A-Za-z0-9_-]{10,120}$/;

export interface DriveUrls {
  /** Abrir completo (Docs, Slides, Sheets o Drive según el tipo). */
  open: string;
  /** Visor de Drive incrustable. */
  drivePreview: string;
  /** Vista de Google Docs con todas las páginas (solo Word). */
  docsPreview?: string;
  /** Modo editor mínimo de Google Docs (solo Word). */
  docsEdit?: string;
  download: string;
  folder?: string;
}

export function driveUrls(m: Rec): DriveUrls | null {
  const id = s(m.drive_id);
  if (!DRIVE_ID.test(id) || m.status === 'cuarentena') return null;
  const k = fileKind(m);
  const folderId = s(m.folder_id);
  const base: DriveUrls = {
    open: `https://drive.google.com/file/d/${id}/view`,
    drivePreview: `https://drive.google.com/file/d/${id}/preview`,
    download: `https://drive.google.com/uc?export=download&id=${id}`,
    ...(DRIVE_ID.test(folderId) ? { folder: `https://drive.google.com/drive/folders/${folderId}` } : {}),
  };
  if (k === 'doc') return { ...base, open: `https://docs.google.com/document/d/${id}/edit?rtpof=true&sd=true`, docsPreview: `https://docs.google.com/document/d/${id}/preview?rtpof=true&sd=true`, docsEdit: `https://docs.google.com/document/d/${id}/edit?rm=minimal&rtpof=true&sd=true` };
  if (k === 'ppt') return { ...base, open: `https://docs.google.com/presentation/d/${id}/edit?rtpof=true&sd=true` };
  if (k === 'xls') return { ...base, open: `https://docs.google.com/spreadsheets/d/${id}/edit?rtpof=true&sd=true` };
  return base;
}

/** Rótulo del archivo en la tarjeta y del botón para abrirlo. */
export const FILE_BADGE: Record<FileKind, string> = { pdf: 'PDF', doc: 'Word', ppt: 'PPT', xls: 'Excel', img: 'Imagen', file: 'Archivo' };
export const OPEN_SHORT: Record<FileKind, string> = { pdf: 'Drive', doc: 'Docs', ppt: 'Slides', xls: 'Sheets', img: 'Drive', file: 'Drive' };
export const OPEN_LONG: Record<FileKind, string> = { pdf: 'Abrir en Drive', doc: 'Abrir en Google Docs', ppt: 'Abrir en Slides', xls: 'Abrir en Sheets', img: 'Abrir en Drive', file: 'Abrir en Drive' };

/** Clase de color de la insignia de origen. */
export function sourceClass(origen: string): string {
  const map: Record<string, string> = { 'Docentes Colegio': 'school', Lirmi: 'lirmi', Aptus: 'aptus', Twinkl: 'twinkl', Ziemax: 'ziemax', Minisaberes: 'minisaberes', 'MINEDUC / Agencia': 'mineduc', 'Editorial / Libro': 'editorial', 'Preu / Ensayos': 'preu' };
  return `src-${map[origen] ?? 'ext'}`;
}

/** Texto de búsqueda con el origen y las versiones (además de nombre, curso, OA y encabezado). */
export function boardText(m: Rec, cat: Catalog | null, versions: VersionIndex): string {
  const v = versions.get(m.id);
  return `${searchText(m, cat)}${normText(`${origenOf(m)} ${isExternal(m.origen) ? 'externo organizacion' : 'propio colegio'} ${s(m.legacy_id)}${v ? ` versiones ${v.years.join(' ')}` : ''}`)} `;
}
