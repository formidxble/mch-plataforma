/**
 * Trayectorias SIMCE (sin interfaz, para poder probarlo). Todo se deriva del catálogo oficial:
 * cada prueba SIMCE agrupa los estándares de una asignatura y curso; la ruta de un estándar son los OA
 * vinculados (directos del curso evaluado, de progresión del curso anterior e indirectos de años previos);
 * las líneas de la escalera agrupan los estándares por eje según su código (`L4-INT-02` → `INT`).
 */
import type { Catalog, CatEstandar, CatOa, Vinculo } from './catalog';
import type { Rec } from './sync';

export interface Prueba {
  id: string;
  asignatura: string;
  curso: string;
  label: string;
  tramo: string;
  cutElemental: number | null;
  cutAdecuado: number | null;
  puntajeElemental: string;
  puntajeAdecuado: string;
  standards: CatEstandar[];
}

const SUBJECT_ORDER = ['Lectura', 'Matemática', 'Historia, Geografía y Ciencias Sociales'];
const subjectRank = (a: string) => (SUBJECT_ORDER.indexOf(a) + 1 || 99);
export const subjectShortName = (a: string) => (a.startsWith('Historia') ? 'Historia' : a);
const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)[0] ?? '';

/** Primer número de «215 a 264 puntos» o «265 puntos o más». */
export function cutScore(text: string): number | null {
  const m = /\d+/.exec(text);
  return m ? Number(m[0]) : null;
}

/** Orden de los cursos según el catálogo (1° Básico … 4° Medio). */
export function courseRank(cat: Catalog): (curso: string) => number {
  const order = new Map(cat.cursos.map((c, i) => [c.id, i]));
  return (curso) => order.get(curso) ?? 999;
}

/** Orden de lectura de los estándares: por línea (Números, Álgebra, Geometría, Medición, Datos; Localizar, Interpretar, Reflexionar) y código. */
export const codeOrder = (a: CatEstandar, b: CatEstandar) => {
  const rank = (s: CatEstandar) => Object.keys(FAMILY_LABEL).indexOf(lineOf(s)) + 1 || 99;
  return rank(a) - rank(b) || a.codigo.localeCompare(b.codigo, 'es', { numeric: true });
};

export function pruebas(cat: Catalog): Prueba[] {
  const rank = courseRank(cat);
  const groups = new Map<string, CatEstandar[]>();
  for (const s of cat.estandares_simce) {
    const id = `${slug(s.asignatura)}-${s.curso}`;
    groups.set(id, [...(groups.get(id) ?? []), s]);
  }
  return [...groups.entries()]
    .map(([id, list]): Prueba => {
      const first = list[0]!;
      const nombre = cat.cursos.find((c) => c.id === first.curso)?.nombre ?? first.curso;
      return {
        id,
        asignatura: first.asignatura,
        curso: first.curso,
        label: `${subjectShortName(first.asignatura)} ${nombre}`,
        tramo: first.tramo,
        cutElemental: cutScore(first.puntaje_elemental),
        cutAdecuado: cutScore(first.puntaje_adecuado),
        puntajeElemental: first.puntaje_elemental,
        puntajeAdecuado: first.puntaje_adecuado,
        standards: list.slice().sort(codeOrder),
      };
    })
    .sort((a, b) => subjectRank(a.asignatura) - subjectRank(b.asignatura) || rank(a.curso) - rank(b.curso));
}

/* ---------- Líneas de progresión (escalera) ---------- */

const FAMILY_ALIAS: Record<string, string> = { PAT: 'ALG', PRO: 'DAT' };
const FAMILY_LABEL: Record<string, string> = {
  LOC: 'Localizar información',
  INT: 'Interpretar y relacionar',
  REF: 'Reflexionar',
  NUM: 'Números y operaciones',
  ALG: 'Patrones, álgebra y funciones',
  GEO: 'Geometría',
  MED: 'Medición',
  DAT: 'Datos y probabilidades',
};

/** Línea de progresión de un estándar según su código (`M6-PAT-01` y `M8-ALG-02` → `ALG`). */
export function lineOf(s: CatEstandar): string {
  const part = s.codigo.split('-')[1] ?? '';
  return FAMILY_ALIAS[part] ?? part;
}
export const lineLabel = (line: string, fallback = '') => FAMILY_LABEL[line] ?? (fallback || line);

export interface LadderRow {
  line: string;
  label: string;
  cells: CatEstandar[][];
}

/** Escalera de una asignatura: filas por línea, columnas por prueba (curso evaluado). */
export function ladder(all: Prueba[], asignatura: string): { columns: Prueba[]; rows: LadderRow[] } {
  const columns = all.filter((p) => p.asignatura === asignatura);
  const lines: string[] = [];
  const labels = new Map<string, string>();
  for (const p of columns)
    for (const s of p.standards) {
      const l = lineOf(s);
      if (!lines.includes(l)) lines.push(l);
      if (!labels.has(l)) labels.set(l, s.eje);
    }
  const known = Object.keys(FAMILY_LABEL);
  lines.sort((a, b) => (known.indexOf(a) + 1 || 99) - (known.indexOf(b) + 1 || 99));
  return { columns, rows: lines.map((line) => ({ line, label: lineLabel(line, labels.get(line)), cells: columns.map((p) => p.standards.filter((s) => lineOf(s) === line)) })) };
}

/** Asignaturas con más de una prueba (las que tienen escalera). */
export function ladderSubjects(all: Prueba[]): string[] {
  const n = new Map<string, number>();
  for (const p of all) n.set(p.asignatura, (n.get(p.asignatura) ?? 0) + 1);
  return [...n].filter(([, c]) => c > 1).map(([a]) => a);
}

/* ---------- Niveles ---------- */

export type Nivel = 'elemental' | 'adecuado' | 'sobre';
export const NIVEL_LABEL: Record<Nivel, string> = { elemental: 'Elemental', adecuado: 'Adecuado', sobre: 'Sobre Adecuado' };
export function descriptor(s: CatEstandar, nivel: Nivel): string {
  return nivel === 'elemental' ? s.descriptor_elemental : nivel === 'adecuado' ? s.descriptor_adecuado : s.descriptor_sobre_adecuado;
}

export type Salto = 'ins-ele' | 'ele-ade' | 'ade-sob';
export const SALTOS: { value: Salto; label: string; target: Nivel }[] = [
  { value: 'ins-ele', label: 'Insuficiente → Elemental', target: 'elemental' },
  { value: 'ele-ade', label: 'Elemental → Adecuado', target: 'adecuado' },
  { value: 'ade-sob', label: 'Adecuado → Sobre Adecuado', target: 'sobre' },
];

/* ---------- Ruta de OA ---------- */

export type Alcance = 'inmediato' | 'completo';
export const VINCULO_ORDEN: Record<Vinculo, number> = { indirecto: 0, progresion: 1, directo: 2 };

export interface RouteStep {
  curso: string;
  vinculo: Vinculo;
  oas: CatOa[];
}

/**
 * OA que conducen a un estándar, por curso (del más temprano al evaluado). El tramo inmediato solo considera
 * los vínculos directos y de progresión; la cobertura completa suma los indirectos de años anteriores.
 */
export function route(cat: Catalog, oas: CatOa[], stdId: string, alcance: Alcance): RouteStep[] {
  const rank = courseRank(cat);
  const steps = new Map<string, RouteStep>();
  for (const o of oas) {
    const link = o.estandares_simce.find((e) => e.id === stdId);
    if (!link || (alcance === 'inmediato' && link.vinculo === 'indirecto')) continue;
    const step = steps.get(o.curso) ?? { curso: o.curso, vinculo: link.vinculo, oas: [] };
    if (VINCULO_ORDEN[link.vinculo] > VINCULO_ORDEN[step.vinculo]) step.vinculo = link.vinculo;
    step.oas.push(o);
    steps.set(o.curso, step);
  }
  return [...steps.values()]
    .map((s) => ({ ...s, oas: s.oas.slice().sort((a, b) => a.asignatura.localeCompare(b.asignatura) || a.numero - b.numero) }))
    .sort((a, b) => rank(a.curso) - rank(b.curso));
}

/** Materiales publicados del banco por OA. */
export function materialsPerOa(materials: Rec[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of materials) {
    if (m.status !== 'activo' || !Array.isArray(m.oas)) continue;
    for (const id of m.oas) if (typeof id === 'string') out.set(id, (out.get(id) ?? 0) + 1);
  }
  return out;
}

export interface JumpItem {
  std: CatEstandar;
  target: string;
  bridge: CatOa[];
  gaps: CatOa[];
}

/**
 * Ruta para subir de nivel en una prueba: por estándar, lo que se pide en el nivel de destino y los OA puente
 * (directos y de progresión), marcando los que no tienen material en el banco. Omite los estándares que no
 * describen ese nivel.
 */
export function levelJump(cat: Catalog, prueba: Prueba, oasOf: (std: string) => CatOa[], salto: Salto, perOa: Map<string, number>): { items: JumpItem[]; bridgeTotal: number; gapTotal: number } {
  const target = SALTOS.find((s) => s.value === salto)!.target;
  const items = prueba.standards
    .filter((s) => descriptor(s, target).trim())
    .map((s) => {
      // Como la plataforma anterior: todos los OA de la cobertura completa del estándar, curso a curso.
      const bridge = route(cat, oasOf(s.id), s.id, 'completo').flatMap((st) => st.oas);
      return { std: s, target: descriptor(s, target), bridge, gaps: bridge.filter((o) => !perOa.get(o.id)) };
    });
  const bridgeIds = new Set(items.flatMap((i) => i.bridge.map((o) => o.id)));
  const gapIds = new Set(items.flatMap((i) => i.gaps.map((o) => o.id)));
  return { items, bridgeTotal: bridgeIds.size, gapTotal: gapIds.size };
}

/* ---------- Texto para copiar ---------- */

export const VINCULO_TEXTO: Record<Vinculo, string> = { directo: 'directo', progresion: 'progresión', indirecto: 'base previa' };

export function trajectoryText(opts: { prueba: Prueba; std: CatEstandar; steps: RouteStep[]; cursoName: (id: string) => string; asigName: (id: string) => string; perOa: Map<string, number> }): string {
  const { prueba, std, steps } = opts;
  const lines = [
    `Trayectoria hacia el estándar SIMCE ${std.codigo} · ${prueba.label}`,
    `Eje: ${std.eje} · Tema: ${std.tema}`,
    `Puntajes: Elemental ${prueba.puntajeElemental} · Adecuado ${prueba.puntajeAdecuado}`,
    '',
    'Niveles del estándar:',
  ];
  for (const n of ['elemental', 'adecuado', 'sobre'] as Nivel[]) if (descriptor(std, n)) lines.push(`• ${NIVEL_LABEL[n]}: ${descriptor(std, n)}`);
  lines.push('', 'Objetivos de Aprendizaje por curso:');
  for (const st of steps) {
    lines.push('', `${opts.cursoName(st.curso)} (${VINCULO_TEXTO[st.vinculo]}), ${st.oas.length} OA:`);
    for (const o of st.oas) {
      const n = opts.perOa.get(o.id) ?? 0;
      lines.push(`  - ${o.codigo} ${opts.asigName(o.asignatura)}: ${o.descripcion}${n ? '' : ' [sin material en el banco]'}`);
    }
  }
  return lines.join('\n');
}
