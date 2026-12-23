import { describe, expect, it } from 'vitest';
import {
  courseCoverage,
  coverage,
  curriculumLabels,
  displayName,
  driveLinks,
  EMPTY_FILTERS,
  fileKind,
  filterMaterials,
  lessonOptions,
  loadBasket,
  saveBasket,
  sortMaterials,
} from '../../apps/web/src/lib/banco';
import type { Catalog, CatOa } from '../../apps/web/src/lib/catalog';
import type { Rec } from '../../apps/web/src/lib/sync';

const oa = (curso: string, asignatura: string, numero: number, unidades: string[]): CatOa => ({
  id: `oa_${curso}_${asignatura}_${numero}`,
  codigo: `OA ${numero}`,
  numero,
  curso,
  asignatura,
  eje: 'Eje',
  descripcion: `Descripción ${numero}`,
  unidades,
  estandares_simce: [],
});

const cat: Catalog = {
  catalog_version: 'test',
  fuente: 'prueba',
  actualizado: '2026-01-01',
  cursos: [
    { id: '1b', nombre: '1° Básico', niveles: ['1b'] },
    { id: '2b', nombre: '2° Básico', niveles: ['2b'] },
  ],
  asignaturas: [
    { id: 'matematica', nombre: 'Matemática' },
    { id: 'lenguaje-y-comunicacion', nombre: 'Lenguaje y Comunicación' },
  ],
  unidades: [
    { curso: '1b', asignatura: 'matematica', unidad: '1', etiqueta: 'Unidad 1', nombre: 'Números' },
    { curso: '1b', asignatura: 'matematica', unidad: '2', etiqueta: 'Unidad 2' },
    { curso: '1b', asignatura: 'lenguaje-y-comunicacion', unidad: '1', etiqueta: 'Unidad 1' },
  ],
  oas: [oa('1b', 'matematica', 1, ['1']), oa('1b', 'matematica', 2, ['1', '2']), oa('1b', 'matematica', 3, ['2']), oa('1b', 'lenguaje-y-comunicacion', 1, ['1'])],
  estandares_simce: [],
};

const m = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 1, status: 'activo', ...extra });
const materials = [
  m('mat_a', { name: '2024-03-11_Guía_de_sumas.docx', file_kind: 'doc', curso: '1b', asignatura: 'matematica', unidad: '1', kind: 'guia', oas: ['oa_1b_matematica_1'], anio: 2024 }),
  m('mat_b', { name: 'Prueba restas.pdf', curso: '1b', asignatura: 'matematica', unidad: '2', kind: 'evaluacion', oas: ['oa_1b_matematica_2', 'oa_1b_matematica_3'], anio: 2025, extracto: 'Resta con canje' }),
  m('mat_c', { name: 'Lectura.pptx', curso: '1b', asignatura: 'lenguaje-y-comunicacion', unidad: '1', kind: 'presentacion', oas: [], anio: 2025 }),
  m('mat_d', { name: 'Borrador.pdf', curso: '1b', asignatura: 'matematica', unidad: '1', kind: 'guia', oas: ['oa_1b_matematica_3'], status: 'pendiente' }),
  m('mat_e', { name: 'Taller sin clasificar.pdf', curso: '', asignatura: '', curso_label: 'Electivos', asignatura_label: 'Filosofía', kind: 'taller', anio: 2023 }),
];

describe('banco: presentación del material', () => {
  it('nombre legible, tipo de archivo y enlaces de Drive validados', () => {
    expect(displayName(materials[0]!)).toBe('Guía de sumas');
    expect(fileKind(materials[0]!)).toBe('doc');
    expect(fileKind(materials[1]!)).toBe('pdf');
    expect(fileKind(materials[2]!)).toBe('ppt');
    expect(fileKind(m('x', { mime_type: 'image/png' }))).toBe('img');
    const id = ['1abc', 'DEF_ghi-'].join('');
    expect(driveLinks(m('x', { drive_id: id }))).toEqual({ preview: `https://drive.google.com/file/d/${id}/preview`, open: `https://drive.google.com/file/d/${id}/view` });
    expect(driveLinks(m('x', { drive_id: 'x"><script>' }))).toBeNull();
    expect(driveLinks(m('x', {}))).toBeNull();
  });

  it('etiquetas del catálogo o, si no calzan, las del banco anterior', () => {
    expect(curriculumLabels(materials[0]!, cat)).toEqual({ curso: '1° Básico', asignatura: 'Matemática', unidad: 'Unidad 1' });
    expect(curriculumLabels(materials[4]!, cat)).toEqual({ curso: 'Electivos', asignatura: 'Filosofía', unidad: '' });
    expect(curriculumLabels(materials[0]!, null).curso).toBe('1b');
  });
});

describe('banco: filtros y orden', () => {
  it('filtra por curso, asignatura, unidad, tipo, OA y año', () => {
    const ids = (f: Partial<typeof EMPTY_FILTERS>) => filterMaterials(materials, { ...EMPTY_FILTERS, ...f }, cat).map((x) => x.id);
    expect(ids({ curso: '1b', asignatura: 'matematica' })).toEqual(['mat_a', 'mat_b', 'mat_d']);
    expect(ids({ curso: '1b', asignatura: 'matematica', unidad: '2' })).toEqual(['mat_b']);
    expect(ids({ kind: 'presentacion' })).toEqual(['mat_c']);
    expect(ids({ oa: 'oa_1b_matematica_3' })).toEqual(['mat_b', 'mat_d']);
    expect(ids({ anio: '2025' })).toEqual(['mat_b', 'mat_c']);
    expect(ids({ curso: 'Electivos' })).toEqual(['mat_e']);
  });

  it('la búsqueda ignora tildes y mayúsculas y mira nombre, curso, extracto y códigos OA', () => {
    const q = (text: string) => filterMaterials(materials, { ...EMPTY_FILTERS, q: text }, cat).map((x) => x.id);
    expect(q('GUIA sumas')).toEqual(['mat_a']);
    expect(q('canje')).toEqual(['mat_b']);
    expect(q('lenguaje')).toEqual(['mat_c']);
    expect(q('OA 3')).toEqual(['mat_b', 'mat_d']);
    expect(q('oa1')).toEqual(['mat_a']);
    expect(q('filosofia')).toEqual(['mat_e']);
  });

  it('ordena del año más reciente al más antiguo y luego por nombre', () => {
    expect(sortMaterials(materials).map((x) => x.id)).toEqual(['mat_c', 'mat_b', 'mat_a', 'mat_e', 'mat_d']);
  });
});

describe('banco: cobertura de OA', () => {
  it('cuenta OA con al menos un material publicado, por unidad y en total', () => {
    const c = coverage(cat, materials, '1b', 'matematica');
    expect(c).toMatchObject({ covered: 3, total: 3, pct: 100 });
    expect(c.units.map((u) => [u.unidad, u.covered, u.total, u.materials])).toEqual([
      ['1', 2, 2, 1],
      ['2', 2, 2, 1],
    ]);
    // El material pendiente no cuenta: sin `mat_b`, el OA 3 queda descubierto.
    const sinB = coverage(cat, materials.filter((x) => x.id !== 'mat_b'), '1b', 'matematica');
    expect(sinB).toMatchObject({ covered: 1, total: 3, pct: 33 });
    expect(sinB.units[1]!.oas.map((o) => o.count)).toEqual([0, 0]);
  });

  it('resume la cobertura por asignatura de un curso', () => {
    expect(courseCoverage(cat, materials, '1b')).toEqual([
      { asignatura: 'lenguaje-y-comunicacion', nombre: 'Lenguaje y Comunicación', covered: 0, total: 1, pct: 0 },
      { asignatura: 'matematica', nombre: 'Matemática', covered: 3, total: 3, pct: 100 },
    ]);
    expect(courseCoverage(cat, materials, '2b')).toEqual([]);
  });
});

describe('banco: cesta de clase', () => {
  const fakeStore = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), data };
  };

  it('guarda sin duplicados, con tope de 50, y tolera datos dañados', () => {
    const st = fakeStore();
    saveBasket(st, ['mat_a', 'mat_a', 'mat_b']);
    expect(loadBasket(st)).toEqual(['mat_a', 'mat_b']);
    saveBasket(st, Array.from({ length: 80 }, (_, i) => `mat_${i}`));
    expect(loadBasket(st)).toHaveLength(50);
    saveBasket(st, []);
    expect(st.data.size).toBe(0);
    st.setItem('mch-cesta-material', '{no es json');
    expect(loadBasket(st)).toEqual([]);
    expect(loadBasket(null)).toEqual([]);
  });

  it('sugiere para la clase lo de la cesta primero y luego lo de la misma unidad, solo publicado', () => {
    const opts = lessonOptions(materials, { curso: '1b', asignatura: 'matematica', unidad: '2' }, ['mat_c', 'mat_d']);
    expect(opts.map((x) => x.id)).toEqual(['mat_c', 'mat_b']);
    expect(lessonOptions(materials, { curso: '', asignatura: '', unidad: '' }, []).map((x) => x.id)).toEqual([]);
  });
});
