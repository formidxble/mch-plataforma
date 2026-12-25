import { describe, expect, it } from 'vitest';
import {
  activeFilterCount,
  boardAsigKey,
  cicloCounts,
  cicloDePath,
  cicloOf,
  cicloPath,
  courseOptions,
  defaultsForCiclo,
  defaultsForCurso,
  driveUrls,
  EMPTY_BOARD_FILTERS,
  filterBoard,
  groupForDisplay,
  isPublished,
  labelsFor,
  sourceClass,
  splitAsig,
  subjectOptions,
  unitKey,
  unitTabs,
  versionIndex,
} from '../../apps/web/src/lib/bancoCiclos';
import { EMPTY_PLAN, loadPlan, normalizePlan, PLAN_KEY, planShareText, savePlan, togglePlanItem } from '../../apps/web/src/lib/miPlanificacion';
import { logOf, pendingRelocations, placeOf, placeText, relocated, relocationRows, undone, withLog } from '../../apps/web/src/lib/reubicacion';
import type { Rec } from '../../apps/web/src/lib/sync';

const rec = (id: string, extra: Record<string, unknown> = {}): Rec => ({ id, rev: 1, updated_at: '2026-01-01T00:00:00Z', ...extra }) as Rec;

const banco: Rec[] = [
  rec('m1', { name: 'Guía 1.pdf', curso: '1m', asignatura: 'matematica', unidad: '1', anio: 2026, tipo: 'Guía', status: 'activo' }),
  rec('m2', { name: 'Guía 2.pdf', curso: '1m', asignatura: 'matematica', unidad: '2', anio: 2025, tipo: 'Evaluación', origen: 'Aptus' }),
  rec('m3', { name: 'Lectura.pdf', curso: '2b', asignatura: 'lenguaje-y-comunicacion', unidad_label: 'Unidad 3', anio: 2024, tipo: 'Lectura' }),
  rec('m4', { name: 'Ficha docente.pdf', ciclo: 'Profesores', curso: '', curso_label: 'Profesores', asignatura_label: 'Formación', unidad_label: 'Formación Docente' }),
  rec('m5', { name: 'Pendiente.pdf', curso: '1m', asignatura: 'matematica', status: 'pendiente' }),
];

describe('banco por ciclo', () => {
  it('rutas y ciclo de cada material (el guardado o el de su curso)', () => {
    expect(cicloPath('2° Ciclo')).toBe('/banco-2-ciclo');
    expect(cicloPath('')).toBe('/banco');
    expect(cicloDePath('/banco-media')).toBe('Enseñanza Media');
    expect(cicloDePath('/banco')).toBe('');
    expect(cicloOf(banco[0]!)).toBe('Enseñanza Media');
    expect(cicloOf(banco[2]!)).toBe('1° Ciclo');
    expect(cicloOf(banco[3]!)).toBe('Profesores');
  });

  it('cuenta el material publicado por ciclo', () => {
    const pub = banco.filter(isPublished);
    expect(pub).toHaveLength(4);
    const counts = cicloCounts(pub);
    expect(counts.get('Enseñanza Media')).toBe(2);
    expect(counts.get('Profesores')).toBe(1);
  });

  it('la unidad sale del catálogo o de «Unidad n»', () => {
    expect(unitKey(banco[0]!)).toBe('1');
    expect(unitKey(banco[2]!)).toBe('3');
    expect(unitKey(banco[3]!)).toBe('Formación Docente');
  });

  it('cursos con conteo y selección inicial como el banco anterior', () => {
    const labels = labelsFor(banco, null);
    expect(courseOptions(banco, '', labels).map((c) => c.key)).toEqual(['2b', '1m', 'Profesores']);
    expect(defaultsForCiclo(banco, '', labels)).toEqual({ ciclo: '', curso: '1m', asig: 'matematica', unidad: '1' });
    expect(defaultsForCiclo(banco, 'Profesores', labels)).toMatchObject({ curso: 'Profesores', unidad: '' });
    expect(defaultsForCurso(banco, '', '2b', labels)).toEqual({ ciclo: '', curso: '2b', asig: 'lenguaje-y-comunicacion', unidad: '' });
  });

  it('pestañas de unidad: Profesores solo «Todas»; sin catálogo, Unidad 1 a 4 y las del material', () => {
    expect(unitTabs(null, 'Profesores', '', [])).toEqual([{ key: '', label: 'Todas' }]);
    const tabs = unitTabs(null, '2b', 'lenguaje-y-comunicacion', [banco[2]!, rec('x', { unidad: '6' })]);
    expect(tabs.map((t) => t.label)).toEqual(['Todas', 'Unidad 1', 'Unidad 2', 'Unidad 3', 'Unidad 4', 'Unidad 6']);
  });

  it('filtros del tablero: tipo, origen externo y búsqueda por OA', () => {
    const versions = versionIndex([]);
    const text = (m: Rec) => ` ${String(m.name).toLowerCase()} ${m.id === 'm1' ? 'oa5' : ''} `;
    const pub = banco.slice(0, 3);
    expect(filterBoard(pub, { ...EMPTY_BOARD_FILTERS, tipo: 'Guía' }, versions, text).map((m) => m.id)).toEqual(['m1']);
    expect(filterBoard(pub, { ...EMPTY_BOARD_FILTERS, origen: '__EXT__' }, versions, text).map((m) => m.id)).toEqual(['m2']);
    expect(filterBoard(pub, { ...EMPTY_BOARD_FILTERS, q: 'OA 5' }, versions, text).map((m) => m.id)).toEqual(['m1']);
    expect(activeFilterCount({ ...EMPTY_BOARD_FILTERS, tipo: 'Guía', agrupar: false })).toBe(2);
  });

  it('versiones: rótulos, la más nueva primero y una tarjeta por familia', () => {
    const fam = [
      rec('v1', { name: '2025-03-12_Guía.pdf', anio: 2025, version_group: 'g1', file_kind: 'pdf' }),
      rec('v2', { name: '2026-03-10_Guía.pdf', anio: 2026, version_group: 'g1', file_kind: 'pdf' }),
      rec('v3', { name: '2025-03-12_Guía.docx', anio: 2025, version_group: 'g1', file_kind: 'doc' }),
      rec('solo', { name: 'Única.pdf', anio: 2026 }),
    ];
    const idx = versionIndex(fam);
    expect(idx.get('v2')).toMatchObject({ ids: ['v2', 'v3', 'v1'], tag: '2026', crossYear: true });
    expect(idx.get('v3')!.tag).toBe('2025 · Word');
    expect(idx.get('v1')!.tag).toBe('2025 · PDF');
    expect(idx.has('solo')).toBe(false);
    const byId = new Map(fam.map((m) => [m.id, m]));
    const groups = groupForDisplay(fam, idx, byId, true);
    expect(groups.map((g) => [g.primary.id, g.versions.length])).toEqual([
      ['v2', 3],
      ['solo', 1],
    ]);
    expect(groupForDisplay(fam, idx, byId, false)).toHaveLength(4);
  });

  it('enlaces de Drive por tipo de archivo; nada para material en cuarentena', () => {
    const doc = driveUrls(rec('d', { drive_id: 'archivo_prueba_0001', file_kind: 'doc' }))!;
    expect(doc.open).toContain('docs.google.com/document/d/archivo_prueba_0001/edit');
    expect(doc.docsPreview).toContain('/preview');
    expect(doc.drivePreview).toBe('https://drive.google.com/file/d/archivo_prueba_0001/preview');
    expect(driveUrls(rec('q', { drive_id: 'archivo_prueba_0001', status: 'cuarentena' }))).toBeNull();
    expect(driveUrls(rec('z', { drive_id: 'no válido' }))).toBeNull();
    expect(sourceClass('Docentes Colegio')).toBe('src-school');
  });
});

describe('Ciencias Naturales de 1° y 2° Medio', () => {
  const cn = (id: string, unidad: string) => rec(id, { curso: '1m', asignatura: 'ciencias-naturales', unidad, status: 'activo' });
  const mats = [cn('b1', 'biologia-1'), cn('b2', 'biologia-2'), cn('f1', 'fisica-1'), cn('q1', 'quimica-3'), rec('x', { curso: '5b', asignatura: 'ciencias-naturales', unidad: '1' })];
  const cat = {
    catalog_version: 't', fuente: '', actualizado: '', cursos: [], asignaturas: [{ id: 'ciencias-naturales', nombre: 'Ciencias Naturales' }],
    unidades: ['biologia-1', 'biologia-2', 'fisica-1'].map((u) => ({ curso: '1m', asignatura: 'ciencias-naturales', unidad: u, etiqueta: `X · Unidad ${u.slice(-1)}` })),
    oas: [], estandares_simce: [],
  } as unknown as Parameters<typeof unitTabs>[0];

  it('se separa en Biología, Física y Química con Unidad 1 a 4, como el banco anterior', () => {
    expect(boardAsigKey(mats[0]!)).toBe('ciencias-naturales:biologia');
    expect(boardAsigKey(mats[4]!)).toBe('ciencias-naturales');
    expect(splitAsig('ciencias-naturales:fisica')).toEqual({ asignatura: 'ciencias-naturales', eje: 'fisica' });
    const labels = labelsFor(mats, null);
    expect(subjectOptions(mats, '', '1m', labels, null).map((o) => [o.label, o.count])).toEqual([['Biología', 2], ['Física', 1], ['Química', 1]]);
    expect(unitTabs(cat, '1m', 'ciencias-naturales:biologia', [])).toEqual([{ key: '', label: 'Todas' }, { key: 'biologia-1', label: 'Unidad 1' }, { key: 'biologia-2', label: 'Unidad 2' }]);
    expect(defaultsForCiclo(mats.slice(0, 4), 'Enseñanza Media', labels)).toEqual({ ciclo: 'Enseñanza Media', curso: '1m', asig: 'ciencias-naturales:biologia', unidad: 'biologia-1' });
  });
});

describe('mi planificación', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), data };
  };

  it('agrega con momento sugerido según el tipo y quita al repetir', () => {
    let plan = togglePlanItem(EMPTY_PLAN, rec('a', { tipo: 'Evaluación' }), '1° Medio · Matemática');
    plan = togglePlanItem(plan, rec('b', { tipo: 'Lectura' }));
    plan = togglePlanItem(plan, rec('c', { tipo: 'Guía' }));
    expect(plan.courseLabel).toBe('1° Medio · Matemática');
    expect(plan.items.map((i) => [i.materialId, i.moment])).toEqual([
      ['a', 'evaluacion'],
      ['b', 'inicio'],
      ['c', 'desarrollo'],
    ]);
    expect(togglePlanItem(plan, rec('b')).items.map((i) => i.materialId)).toEqual(['a', 'c']);
  });

  it('se guarda en el almacenamiento de la pestaña y migra la antigua cesta', () => {
    const store = memory();
    store.setItem('mch-cesta-material', JSON.stringify(['x', 'y', 'x']));
    expect(loadPlan(store).items.map((i) => i.materialId)).toEqual(['x', 'y']);
    savePlan(store, { ...EMPTY_PLAN, title: 'Secuencia' });
    expect(store.data.has('mch-cesta-material')).toBe(false);
    expect(JSON.parse(store.getItem(PLAN_KEY)!).title).toBe('Secuencia');
    savePlan(store, EMPTY_PLAN);
    expect(store.getItem(PLAN_KEY)).toBeNull();
  });

  it('normaliza datos dañados y arma el texto para Classroom', () => {
    expect(normalizePlan({ items: [{ materialId: 'a', moment: 'otro' }, { materialId: 'a' }, { nada: 1 }] }).items).toEqual([{ materialId: 'a', moment: 'desarrollo', note: '' }]);
    const text = planShareText({ ...EMPTY_PLAN, title: 'Fracciones' }, [], [{ name: 'Guía', detail: '1° Básico', url: '', note: 'En parejas', moment: 'desarrollo' }]);
    expect(text).toContain('Título: Fracciones');
    expect(text).toContain('(Sin OA explícito');
    expect(text).toContain('• Guía (1° Básico)');
    expect(text).toContain('Nota docente: En parejas');
  });
});

describe('reubicaciones', () => {
  const names = { curso: (k: string) => (k === '1m' ? '1° Medio' : k), asig: (k: string) => (k === 'matematica' ? 'Matemática' : k), unidad: (_c: string, _a: string, u: string) => `Unidad ${u}` };
  const base = rec('m', { ciclo: 'Enseñanza Media', curso: '1m', asignatura: 'matematica', unidad: '1', oas: ['oa_1'], status: 'activo' });

  it('reubica dejando registro y se puede deshacer una sola vez', () => {
    const to = { ...placeOf(base), unidad: '3' };
    const moved = relocated(base, to, { at: '2026-05-01T10:00:00Z', by: 'usr_utp', reason: 'Encabezado de la unidad 3' });
    expect(moved.unidad).toBe('3');
    expect(logOf(moved)[0]).toMatchObject({ action: 'reubicar', from: { unidad: '1' }, to: { unidad: '3' } });
    const back = undone(moved, { at: '2026-05-01T11:00:00Z', by: 'usr_utp', reason: '' })!;
    expect(back.unidad).toBe('1');
    expect(logOf(back).map((e) => e.action)).toEqual(['deshacer', 'reubicar']);
    expect(undone(back, { at: '2026-05-01T12:00:00Z', by: 'usr_utp', reason: '' })).toBeNull();
    expect(relocationRows([back]).map((r) => r.entry.action)).toEqual(['deshacer', 'reubicar']);
  });

  it('el historial se limita a 20 entradas y el menú cuenta los aportes por revisar', () => {
    let m = base;
    for (let i = 0; i < 25; i++) m = withLog(m, { at: `2026-05-01T10:${String(i).padStart(2, '0')}:00Z`, by: 'usr_utp', action: 'eliminar', reason: '' });
    expect(logOf(m)).toHaveLength(20);
    expect(pendingRelocations([base, rec('p', { status: 'pendiente' })])).toBe(1);
    expect(placeText(placeOf(base), names)).toBe('Enseñanza Media → 1° Medio → Matemática → Unidad 1');
  });
});
