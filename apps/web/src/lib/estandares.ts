/**
 * Estándares SIMCE × OA (sin interfaz, para poder probarlo): plan anual de un curso y asignatura agrupado por eje,
 * detalle por unidad y lectura por documento oficial. Todo se deriva del catálogo curricular; el material, del banco.
 */
import { cicloDeNivel } from './bancoCiclos';
import type { Catalog, CatEstandar, CatOa, Vinculo } from './catalog';
import { codeOrder, courseRank, cutScore, VINCULO_ORDEN } from './trayectorias';

/* ---------- Niveles ---------- */

export type NivelMinimo = 'elemental' | 'adecuado' | 'expectativa';
export function nivelMinimo(s: CatEstandar): NivelMinimo {
  const n = s.nivel_minimo.toLowerCase();
  return n.startsWith('expectativa') || n.includes('sobre') ? 'expectativa' : n.startsWith('adecuado') ? 'adecuado' : 'elemental';
}
export const NIVEL_BADGE: Record<NivelMinimo, { label: string; tone: 'warn' | 'ok' | 'adv' }> = {
  elemental: { label: 'Progresión Elemental → Adecuado', tone: 'warn' },
  adecuado: { label: 'Exigido desde Nivel Adecuado', tone: 'ok' },
  expectativa: { label: 'Expectativa Curricular (Sobre Adecuado)', tone: 'adv' },
};
export const NIVEL_FILTROS: { value: '' | NivelMinimo; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'elemental', label: 'Desde Elemental' },
  { value: 'adecuado', label: 'Desde Adecuado' },
  { value: 'expectativa', label: 'Expectativa Curricular (Sobre Adecuado)' },
];

/** «245 a 294 puntos» → «Menos de 245 puntos». */
export function insuficienteText(puntajeElemental: string): string {
  const n = cutScore(puntajeElemental);
  return n === null ? '' : `Menos de ${n} puntos`;
}

/* ---------- Cursos y asignaturas con estándares ---------- */

export interface SimceCurso {
  curso: string;
  nombre: string;
  ciclo: string;
  /** El curso rinde SIMCE en alguna asignatura (si no, sus OA preparan el de un curso posterior). */
  directo: boolean;
}

export const VINCULO_CORTO: Record<Vinculo, string> = { directo: 'Directo', progresion: 'Progresión a Directo', indirecto: 'Base previa' };
const bestVinculo = (list: Vinculo[]): Vinculo => list.reduce<Vinculo>((a, b) => (VINCULO_ORDEN[b] > VINCULO_ORDEN[a] ? b : a), 'indirecto');

/** Cursos cuyos OA están vinculados a algún estándar, en orden curricular. */
export function simceCursos(cat: Catalog): SimceCurso[] {
  const evaluated = new Set(cat.estandares_simce.map((s) => s.curso));
  const withLinks = new Set(cat.oas.filter((o) => o.estandares_simce.length).map((o) => o.curso));
  return cat.cursos.filter((c) => withLinks.has(c.id)).map((c) => ({ curso: c.id, nombre: c.nombre, ciclo: cicloDeNivel(c.id), directo: evaluated.has(c.id) }));
}

export const cursoMeta = (c: SimceCurso) => (c.directo ? 'Directo' : 'Progresión a Directo');

/** Asignaturas de un curso con OA vinculados a estándares, con su vínculo más fuerte. */
export function simceAsignaturas(cat: Catalog, curso: string): { id: string; nombre: string; vinculo: Vinculo; label: string }[] {
  const links = new Map<string, Vinculo[]>();
  for (const o of cat.oas) if (o.curso === curso && o.estandares_simce.length) links.set(o.asignatura, [...(links.get(o.asignatura) ?? []), ...o.estandares_simce.map((e) => e.vinculo)]);
  return [...links.entries()]
    .map(([id, vs]) => {
      const v = bestVinculo(vs);
      return { id, nombre: cat.asignaturas.find((a) => a.id === id)?.nombre ?? id, vinculo: v, label: VINCULO_CORTO[v] };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/* ---------- Plan anual ---------- */

export interface PlanStd {
  std: CatEstandar;
  oas: CatOa[];
  conMaterial: number;
}
export interface PlanEje {
  eje: string;
  standards: PlanStd[];
  oaIds: string[];
}
export interface AnnualPlan {
  documento: string;
  tramo: string;
  puntajeElemental: string;
  puntajeAdecuado: string;
  vinculo: Vinculo;
  ejes: PlanEje[];
  standards: number;
  oaIds: string[];
  oaConMaterial: number;
}


/** OA del curso y asignatura vinculados a estándares SIMCE. */
export const linkedOas = (cat: Catalog, curso: string, asignatura: string) => cat.oas.filter((o) => o.curso === curso && o.asignatura === asignatura && o.estandares_simce.length > 0).sort((a, b) => a.numero - b.numero);

/** Plan anual de un curso y asignatura: los estándares que involucran sus OA, agrupados por eje. */
export function annualPlan(cat: Catalog, curso: string, asignatura: string, perOa: Map<string, number>): AnnualPlan | null {
  const oas = linkedOas(cat, curso, asignatura);
  if (!oas.length) return null;
  const stds = new Map(cat.estandares_simce.map((s) => [s.id, s]));
  const byStd = new Map<string, CatOa[]>();
  const vinculos: Vinculo[] = [];
  for (const o of oas)
    for (const e of o.estandares_simce) {
      if (!stds.has(e.id)) continue;
      byStd.set(e.id, [...(byStd.get(e.id) ?? []), o]);
      vinculos.push(e.vinculo);
    }
  const list = [...byStd.keys()].map((id) => stds.get(id)!).sort(codeOrder);
  const docCount = new Map<string, number>();
  for (const s of list) docCount.set(s.documento, (docCount.get(s.documento) ?? 0) + 1);
  const documento = [...docCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const first = list.find((s) => s.documento === documento) ?? list[0]!;
  const ejes: PlanEje[] = [];
  for (const s of list) {
    let eje = ejes.find((e) => e.eje === s.eje);
    if (!eje) ejes.push((eje = { eje: s.eje, standards: [], oaIds: [] }));
    const sOas = byStd.get(s.id)!;
    eje.standards.push({ std: s, oas: sOas, conMaterial: sOas.filter((o) => perOa.get(o.id)).length });
    for (const o of sOas) if (!eje.oaIds.includes(o.id)) eje.oaIds.push(o.id);
  }
  const oaIds = [...new Set([...byStd.values()].flat().map((o) => o.id))];
  return {
    documento,
    tramo: first.tramo,
    puntajeElemental: first.puntaje_elemental,
    puntajeAdecuado: first.puntaje_adecuado,
    vinculo: bestVinculo(vinculos),
    ejes,
    standards: list.length,
    oaIds,
    oaConMaterial: oaIds.filter((id) => perOa.get(id)).length,
  };
}

/** Filtra el plan por eje, nivel mínimo y texto (código, tema, descriptores u OA). */
export function filterPlan(plan: AnnualPlan, f: { eje: string; nivel: '' | NivelMinimo; q: string }): PlanEje[] {
  const words = norm(f.q).split(/\s+/).filter(Boolean);
  return plan.ejes
    .filter((e) => !f.eje || e.eje === f.eje)
    .map((e) => ({
      ...e,
      standards: e.standards.filter((p) => (!f.nivel || nivelMinimo(p.std) === f.nivel) && words.every((w) => norm(`${p.std.codigo} ${p.std.tema} ${p.std.descriptor_elemental} ${p.std.descriptor_adecuado} ${p.oas.map((o) => `${o.codigo} ${o.descripcion}`).join(' ')}`).includes(w))),
    }))
    .filter((e) => e.standards.length > 0);
}

export function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/* ---------- Por unidad ---------- */

export interface UnitTab {
  unidad: string;
  etiqueta: string;
  oas: number;
}

/** Unidades del programa con OA vinculados a estándares (cuántos en cada una). */
export function unitTabs(cat: Catalog, curso: string, asignatura: string): UnitTab[] {
  const oas = linkedOas(cat, curso, asignatura);
  return cat.unidades
    .filter((u) => u.curso === curso && u.asignatura === asignatura)
    .map((u) => ({ unidad: u.unidad, etiqueta: u.etiqueta, oas: oas.filter((o) => o.unidades.includes(u.unidad)).length }))
    .filter((u) => u.oas > 0);
}

export interface UnitOa {
  oa: CatOa;
  standards: CatEstandar[];
}

export function unitOas(cat: Catalog, curso: string, asignatura: string, unidad: string, q = ''): UnitOa[] {
  const stds = new Map(cat.estandares_simce.map((s) => [s.id, s]));
  const words = norm(q).split(/\s+/).filter(Boolean);
  return linkedOas(cat, curso, asignatura)
    .filter((o) => o.unidades.includes(unidad))
    .map((oa) => ({ oa, standards: oa.estandares_simce.map((e) => stds.get(e.id)).filter((s): s is CatEstandar => Boolean(s)).sort(codeOrder) }))
    .filter((u) => words.every((w) => norm(`${u.oa.codigo} ${u.oa.descripcion} ${u.standards.map((s) => `${s.codigo} ${s.tema} ${s.descriptor_elemental} ${s.descriptor_adecuado}`).join(' ')}`).includes(w)));
}

/* ---------- Por documento ---------- */

/** «Estándares de Aprendizaje — Matemática 4° Básico» → «4° Matemática»; 2° Medio → «IIº». */
export function docShort(s: Pick<CatEstandar, 'asignatura' | 'curso'>): string {
  const subject = s.asignatura.startsWith('Historia') ? 'Historia' : s.asignatura;
  const m = /^(\d)([bm])$/.exec(s.curso);
  const level = !m ? s.curso : m[2] === 'm' ? `${['', 'I', 'II', 'III', 'IV'][Number(m[1])]}º` : `${m[1]}°`;
  return `${level} ${subject}`;
}

/** OA de los cursos del tramo vinculados a un estándar, en orden curricular. */
export function tramoOas(cat: Catalog, stdId: string): { oa: CatOa; vinculo: Vinculo }[] {
  const rank = courseRank(cat);
  return cat.oas
    .flatMap((oa) => {
      const link = oa.estandares_simce.find((e) => e.id === stdId);
      return link ? [{ oa, vinculo: link.vinculo }] : [];
    })
    .sort((a, b) => rank(a.oa.curso) - rank(b.oa.curso) || a.oa.numero - b.oa.numero);
}

/* ---------- Textos para copiar ---------- */

const tier = (label: string, text: string) => (text.trim() ? `  · ${label}: ${text.trim()}` : '');

export function standardText(std: CatEstandar, oas: CatOa[], cursoName: (id: string) => string): string {
  return [
    `${std.codigo} · ${std.tema} (${std.eje})`,
    `Nivel mínimo: ${std.nivel_minimo}`,
    tier('Elemental', std.descriptor_elemental),
    tier('Adecuado', std.descriptor_adecuado),
    tier('Sobre Adecuado', std.descriptor_sobre_adecuado),
    oas.length ? `OA que involucra (${oas.length}):` : '',
    ...oas.map((o) => `  - ${cursoName(o.curso)} ${o.codigo}: ${o.descripcion}`),
  ]
    .filter(Boolean)
    .join('\n');
}

export function annualPlanText(plan: AnnualPlan, title: string, cursoName: (id: string) => string): string {
  return [
    `Plan anual por Estándares SIMCE — ${title}`,
    `${plan.documento} · ${plan.tramo}`,
    `Elemental: ${plan.puntajeElemental} · Adecuado: ${plan.puntajeAdecuado}`,
    `${plan.standards} estándares · ${plan.oaIds.length} OA del curso`,
    ...plan.ejes.flatMap((e, i) => ['', `${i + 1}. ${e.eje}`, ...e.standards.map((p) => standardText(p.std, p.oas, cursoName))]),
  ].join('\n');
}

export function unitText(title: string, unidad: string, items: UnitOa[]): string {
  return [
    `Pauta de la unidad — ${title} · ${unidad}`,
    ...items.flatMap((u) => ['', `${u.oa.codigo}: ${u.oa.descripcion}`, ...u.standards.map((s) => `  ${s.codigo} · ${s.tema}${s.descriptor_adecuado ? ` — Adecuado: ${s.descriptor_adecuado}` : ''}`)]),
  ].join('\n');
}
