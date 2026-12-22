/**
 * Construye el catálogo curricular a partir de las planillas públicas (exportadas a CSV) de:
 * - Programas de estudio MINEDUC: OA por unidad, con eje de las Bases Curriculares.
 * - Plan diferenciado Humanístico-Científico: OA de los electivos de 3° y 4° medio.
 * - Estándares de Aprendizaje (Agencia de Calidad): indicadores SIMCE con sus descriptores.
 * - Cruce OA ↔ estándar por unidad (solo el vínculo; no se copian orientaciones redactadas a mano).
 *
 * Se descartan columnas con enlaces o IDs de Drive. Valida que no queden URLs, correos, RUT ni IDs.
 */
import { parseCsv } from '../../apps/web/src/lib/csv.ts';
import type { Catalog, CatAsignatura, CatCurso, CatEstandar, CatOa, CatUnidad, Vinculo } from '../../apps/web/src/lib/catalog.ts';

export interface CatalogSources {
  oaPorUnidad: string;
  electivos: string;
  estandares: string;
  cruce: string;
}

type Row = Record<string, string>;

function rows(text: string, file: string): Row[] {
  const [head, ...body] = parseCsv(text);
  if (!head || body.length === 0) throw new Error(`${file}: sin filas`);
  const keys = head.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

function need(r: Row, key: string, file: string): string {
  if (!(key in r)) throw new Error(`${file}: falta la columna «${key}»`);
  return r[key]!;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Restos del PDF del programa: el encabezado de la lista siguiente quedó pegado al final del OA. */
const cleanOa = (s: string) => clean(s).replace(/\s*Los estudiantes serán capaces de:$/, '');

export function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const CURSOS: Record<string, CatCurso> = {};
for (let i = 1; i <= 8; i++) CURSOS[`${i}° Básico`] = { id: `${i}b`, nombre: `${i}° Básico`, niveles: [`${i}b`] };
for (let i = 1; i <= 4; i++) CURSOS[`${i}° Medio`] = { id: `${i}m`, nombre: `${i}° Medio`, niveles: [`${i}m`] };
CURSOS['3° Medio (FG)'] = CURSOS['3° Medio']!;
CURSOS['4° Medio (FG)'] = CURSOS['4° Medio']!;
CURSOS['3° y 4° Medio (FG)'] = { id: '3m4m', nombre: '3° y 4° Medio (Formación General)', niveles: ['3m', '4m'] };
CURSOS.Electivos = { id: 'hc', nombre: 'Electivos 3° y 4° Medio (Plan Diferenciado HC)', niveles: ['3m', '4m'] };

function curso(name: string, file: string): CatCurso {
  const c = CURSOS[name];
  if (!c) throw new Error(`${file}: curso desconocido «${name}»`);
  return c;
}

/** Clave y etiqueta de unidad: «Unidad 2» → `2`; «Física · Unidad 3» (Ciencias 1°–2° medio) → `fisica-3`. */
function unidad(name: string, file: string): { key: string; etiqueta: string } {
  const m = /^Unidad (\d+)$/.exec(name);
  if (m) return { key: m[1]!, etiqueta: name };
  const eje = /^(.+) · Unidad (\d+)$/.exec(name);
  if (eje) return { key: `${slug(eje[1]!)}-${eje[2]}`, etiqueta: name };
  if (/^Transversal/i.test(name)) return { key: 'transversal', etiqueta: 'Transversal (todas las unidades)' };
  if (name === 'General') return { key: 'general', etiqueta: 'General' };
  throw new Error(`${file}: unidad desconocida «${name}»`);
}

function oaNumber(code: string, file: string): number {
  const m = /^OA (\d+)$/.exec(code);
  if (!m) throw new Error(`${file}: código de OA inválido «${code}»`);
  return Number(m[1]);
}

const VINCULOS: Record<string, Vinculo> = { Directo: 'directo', 'Progresión a Directo': 'progresion', Indirecto: 'indirecto' };
const FUERZA: Record<Vinculo, number> = { directo: 3, progresion: 2, indirecto: 1 };

/** Nombres de unidad que en la planilla son restos de otra columna, no títulos. */
const NOMBRE_INVALIDO = /^(glosario|objetivos de)/i;

export function buildCatalog(src: CatalogSources, meta: { version: string; actualizado: string }): Catalog {
  const asignaturas = new Map<string, CatAsignatura>();
  const cursosUsados = new Map<string, CatCurso>();
  const oas = new Map<string, CatOa>();
  const nombres = new Map<string, Map<string, number>>();
  const etiquetas = new Map<string, string>();
  const asig = (nombre: string) => {
    const id = slug(nombre);
    const prev = asignaturas.get(id);
    if (prev && prev.nombre !== nombre) throw new Error(`Asignaturas distintas con el mismo id: «${prev.nombre}» y «${nombre}»`);
    asignaturas.set(id, { id, nombre });
    return id;
  };
  const addOa = (file: string, cursoName: string, asignatura: string, unidadName: string, code: string, eje: string, descripcion: string, nombreUnidad: string) => {
    const c = curso(cursoName, file);
    cursosUsados.set(c.id, c);
    const a = asig(asignatura);
    const { key: u, etiqueta } = unidad(unidadName, file);
    etiquetas.set(u, etiqueta);
    const numero = oaNumber(code, file);
    const id = `oa_${c.id}_${a}_${numero}`;
    const desc = cleanOa(descripcion);
    if (!desc) throw new Error(`${file}: ${id} sin descripción`);
    const prev = oas.get(id);
    if (prev) {
      if (prev.descripcion !== desc) throw new Error(`${file}: ${id} con descripciones distintas entre unidades`);
      if (!prev.unidades.includes(u)) prev.unidades.push(u);
    } else {
      oas.set(id, { id, codigo: `OA ${numero}`, numero, curso: c.id, asignatura: a, eje: clean(eje), descripcion: desc, unidades: [u], estandares_simce: [] });
    }
    const nombre = clean(nombreUnidad);
    if (nombre && !NOMBRE_INVALIDO.test(nombre) && u !== 'general') {
      const key = `${c.id}|${a}|${u}`;
      const votes = nombres.get(key) ?? new Map<string, number>();
      votes.set(nombre, (votes.get(nombre) ?? 0) + 1);
      nombres.set(key, votes);
    }
    return id;
  };

  for (const r of rows(src.oaPorUnidad, 'oa_por_unidad')) {
    const f = 'oa_por_unidad';
    addOa(f, need(r, 'Curso', f), need(r, 'Asignatura', f), need(r, 'Unidad', f), need(r, 'OA', f), need(r, 'Eje (Bases Curriculares)', f), need(r, 'Objetivo de Aprendizaje', f), need(r, 'Nombre de la unidad', f));
  }
  for (const r of rows(src.electivos, 'oa_electivos_hc')) {
    const f = 'oa_electivos_hc';
    addOa(f, need(r, 'curso', f), need(r, 'asignatura', f), need(r, 'unidad', f), need(r, 'oa_codigo', f), need(r, 'eje', f), need(r, 'objetivo_aprendizaje', f), '');
  }

  const estandares = new Map<string, CatEstandar>();
  for (const r of rows(src.estandares, 'catalogo_estandares_simce')) {
    const f = 'catalogo_estandares_simce';
    const codigo = need(r, 'codigo_indicador', f);
    const id = `sim_${slug(codigo)}`;
    if (estandares.has(id)) throw new Error(`${f}: estándar repetido ${codigo}`);
    estandares.set(id, {
      id,
      codigo,
      documento: clean(need(r, 'documento', f)),
      asignatura: clean(need(r, 'asignatura', f)),
      curso: curso(need(r, 'curso_evaluado', f), f).id,
      tramo: clean(need(r, 'cobertura_tramo', f)),
      eje: clean(need(r, 'eje_simce', f)),
      tema: clean(need(r, 'tema', f)),
      nivel_minimo: clean(need(r, 'nivel_minimo', f)),
      puntaje_elemental: clean(need(r, 'puntaje_elemental', f)),
      puntaje_adecuado: clean(need(r, 'puntaje_adecuado', f)),
      descriptor_elemental: clean(need(r, 'descriptor_elemental', f)),
      descriptor_adecuado: clean(need(r, 'descriptor_adecuado', f)),
      descriptor_sobre_adecuado: clean(need(r, 'descriptor_sobre_adecuado', f)),
    });
  }

  for (const r of rows(src.cruce, 'cruce_oa_estandares')) {
    const f = 'cruce_oa_estandares';
    const c = curso(need(r, 'Curso', f), f);
    const id = `oa_${c.id}_${slug(need(r, 'Asignatura', f))}_${oaNumber(need(r, 'OA', f), f)}`;
    const oa = oas.get(id);
    if (!oa) throw new Error(`${f}: OA inexistente ${id}`);
    const std = `sim_${slug(need(r, 'Código Estándar', f))}`;
    if (!estandares.has(std)) throw new Error(`${f}: estándar inexistente ${std}`);
    const vinculo = VINCULOS[need(r, 'Tipo de Vínculo', f)];
    if (!vinculo) throw new Error(`${f}: tipo de vínculo desconocido «${r['Tipo de Vínculo']}»`);
    const prev = oa.estandares_simce.find((e) => e.id === std);
    if (!prev) oa.estandares_simce.push({ id: std, vinculo });
    else if (FUERZA[vinculo] > FUERZA[prev.vinculo]) prev.vinculo = vinculo;
  }

  const unidades: CatUnidad[] = [];
  for (const o of oas.values()) {
    for (const u of o.unidades) {
      const key = `${o.curso}|${o.asignatura}|${u}`;
      if (unidades.some((x) => `${x.curso}|${x.asignatura}|${x.unidad}` === key)) continue;
      const votes = [...(nombres.get(key) ?? new Map()).entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      unidades.push({ curso: o.curso, asignatura: o.asignatura, unidad: u, etiqueta: etiquetas.get(u) ?? u, ...(votes[0] ? { nombre: votes[0][0] } : {}) });
    }
  }

  /** Unidades numeradas primero (por número y luego por eje), al final transversal y general. */
  const order = (u: string) => (u === 'transversal' ? 9000 : u === 'general' ? 9001 : Number(/(\d+)$/.exec(u)?.[1] ?? 0) * 10 + (u.includes('-') ? 1 : 0));
  const byUnidad = (a: string, b: string) => order(a) - order(b) || a.localeCompare(b);
  const cursoOrder = Object.values(CURSOS).map((c) => c.id);
  const byCurso = (a: string, b: string) => cursoOrder.indexOf(a) - cursoOrder.indexOf(b);
  const oaList = [...oas.values()]
    .map((o) => ({ ...o, unidades: o.unidades.sort(byUnidad), estandares_simce: o.estandares_simce.sort((a, b) => a.id.localeCompare(b.id)) }))
    .sort((a, b) => byCurso(a.curso, b.curso) || a.asignatura.localeCompare(b.asignatura) || a.numero - b.numero);

  const catalog: Catalog = {
    catalog_version: meta.version,
    fuente: 'Bases Curriculares y Programas de Estudio MINEDUC (incl. Plan Diferenciado HC) y Estándares de Aprendizaje de la Agencia de Calidad de la Educación',
    actualizado: meta.actualizado,
    cursos: [...cursosUsados.values()].sort((a, b) => byCurso(a.id, b.id)),
    asignaturas: [...asignaturas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    unidades: unidades.sort((a, b) => byCurso(a.curso, b.curso) || a.asignatura.localeCompare(b.asignatura) || byUnidad(a.unidad, b.unidad)),
    oas: oaList,
    estandares_simce: [...estandares.values()].sort((a, b) => byCurso(a.curso, b.curso) || a.codigo.localeCompare(b.codigo)),
  };
  assertClean(catalog);
  return catalog;
}

/** El catálogo es público: sin enlaces, correos, RUT ni IDs de Drive. */
export function assertClean(catalog: Catalog): void {
  const text = JSON.stringify(catalog);
  const checks: [RegExp, string][] = [
    [/https?:\/\//i, 'un enlace'],
    [/drive\.google|docs\.google/i, 'una referencia a Drive'],
    [/[\w.+-]+@[\w-]+\.[\w.]+/, 'un correo'],
    [/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/, 'un RUT'],
    [/\b(?=[\w-]*[A-Z])(?=[\w-]*\d)[\w-]{25,}\b/, 'un identificador largo (posible ID de Drive)'],
  ];
  for (const [re, what] of checks) {
    const m = re.exec(text);
    if (m) throw new Error(`El catálogo contiene ${what}: «${m[0].slice(0, 40)}»`);
  }
}
