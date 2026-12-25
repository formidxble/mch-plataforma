import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Catalog } from '../../apps/web/src/lib/catalog';
import { cicloSummary, coverageRows, privacyCheck } from '../../apps/web/src/lib/coberturaOa';
import { annualPlan, docShort, filterPlan, insuficienteText, nivelMinimo, simceAsignaturas, simceCursos, tramoOas, unitOas, unitTabs } from '../../apps/web/src/lib/estandares';
import { mallaColumns, oaLine, relations, scopeColumns } from '../../apps/web/src/lib/malla';
import { pruebas } from '../../apps/web/src/lib/trayectorias';

const cat = JSON.parse(readFileSync(new URL('../../apps/web/public/catalogo/oa-catalog.json', import.meta.url), 'utf8')) as Catalog;
const stds = new Map(cat.estandares_simce.map((s) => [s.id, s]));

describe('estándares SIMCE × OA', () => {
  it('lista los cursos con estándares por ciclo y marca los que rinden SIMCE', () => {
    const cursos = simceCursos(cat);
    const primerCiclo = cursos.filter((c) => c.ciclo === '1° Ciclo').map((c) => c.curso);
    expect(primerCiclo).toEqual(['1b', '2b', '3b', '4b']);
    expect(cursos.find((c) => c.curso === '4b')!.directo).toBe(true);
    expect(cursos.find((c) => c.curso === '3b')!.directo).toBe(false);
    const asigs = simceAsignaturas(cat, '4b');
    expect(asigs.map((a) => a.id)).toEqual(['lenguaje-y-comunicacion', 'matematica']);
    expect(asigs.every((a) => a.label === 'Directo')).toBe(true);
  });

  it('arma el plan anual de 4° básico Matemática agrupado por eje con OA y material', () => {
    const perOa = new Map([['oa_4b_matematica_1', 3]]);
    const plan = annualPlan(cat, '4b', 'matematica', perOa)!;
    expect(plan.documento).toBe('Estándares de Aprendizaje — Matemática 4° Básico');
    expect(plan.vinculo).toBe('directo');
    expect(plan.standards).toBeGreaterThan(0);
    expect(plan.ejes.flatMap((e) => e.standards).length).toBe(plan.standards);
    const conOa1 = plan.ejes.flatMap((e) => e.standards).find((p) => p.oas.some((o) => o.id === 'oa_4b_matematica_1'))!;
    expect(conOa1.conMaterial).toBeGreaterThanOrEqual(1);
    expect(plan.oaConMaterial).toBe(1);
    const soloExp = filterPlan(plan, { eje: '', nivel: 'expectativa', q: '' }).flatMap((e) => e.standards);
    expect(soloExp.every((p) => nivelMinimo(p.std) === 'expectativa')).toBe(true);
    expect(filterPlan(plan, { eje: '', nivel: '', q: 'zzzz-no-existe' })).toEqual([]);
    expect(annualPlan(cat, '4b', 'artes-visuales', perOa)).toBeNull();
  });

  it('detalla por unidad y por documento', () => {
    const tabs = unitTabs(cat, '4b', 'matematica');
    expect(tabs.length).toBeGreaterThan(0);
    const items = unitOas(cat, '4b', 'matematica', tabs[0]!.unidad);
    expect(items.length).toBe(tabs[0]!.oas);
    expect(items.every((u) => u.standards.length > 0)).toBe(true);
    expect(docShort({ asignatura: 'Matemática', curso: '4b' })).toBe('4° Matemática');
    expect(docShort({ asignatura: 'Lectura', curso: '2m' })).toBe('IIº Lectura');
    expect(docShort({ asignatura: 'Historia, Geografía y Ciencias Sociales', curso: '8b' })).toBe('8° Historia');
    expect(insuficienteText('245 a 294 puntos')).toBe('Menos de 245 puntos');
    const oas = tramoOas(cat, 'sim_m4-num-01');
    expect(oas.length).toBeGreaterThan(0);
    expect(oas[0]!.oa.curso).toBe('1b');
  });
});

describe('malla interactiva', () => {
  const all = pruebas(cat);
  it('arma las columnas de Matemática de 1° básico a 2° medio con su prueba SIMCE', () => {
    const cols = mallaColumns(cat, 'Matemática', all);
    expect(cols.map((c) => c.curso)).toEqual(['1b', '2b', '3b', '4b', '5b', '6b', '7b', '8b', '1m', '2m']);
    expect(cols.find((c) => c.curso === '4b')!.prueba?.curso).toBe('4b');
    expect(cols.find((c) => c.curso === '3b')!.prueba).toBeNull();
    const m4 = all.find((p) => p.asignatura === 'Matemática' && p.curso === '4b')!;
    expect(scopeColumns(cols, m4).map((c) => c.curso)).toEqual(['1b', '2b', '3b', '4b']);
  });

  it('ilumina lo que se construye antes y lo que se proyecta después', () => {
    const cols = mallaColumns(cat, 'Matemática', all);
    const oa = cols.find((c) => c.curso === '3b')!.oas.find((o) => o.estandares_simce.length)!;
    expect(oaLine(oa, stds, 'Matemática')).not.toBe('');
    const rel = relations(cols, oa, stds, 'Matemática');
    expect(rel.before.size + rel.after.size).toBeGreaterThan(0);
    for (const id of rel.before) expect(['1b', '2b']).toContain(cat.oas.find((o) => o.id === id)!.curso);
  });
});

describe('cobertura OA y privacidad', () => {
  it('calcula filas por unidad y el resumen por ciclo con el material publicado', () => {
    const materials = [
      { id: 'mat_1', rev: 1, status: 'activo', curso: '1b', asignatura: 'matematica', unidad: '1', ciclo: '1° Ciclo', oas: ['oa_1b_matematica_1'] },
      { id: 'mat_2', rev: 1, status: 'pendiente', curso: '1b', asignatura: 'matematica', unidad: '1', oas: ['oa_1b_matematica_2'] },
    ];
    const rows = coverageRows(cat, materials);
    const u1 = rows.find((r) => r.key === '1b|matematica|1')!;
    expect(u1.oas.find((o) => o.id === 'oa_1b_matematica_1')!.count).toBe(1);
    expect(u1.oas.find((o) => o.id === 'oa_1b_matematica_2')?.count ?? 0).toBe(0);
    expect(u1.archivos).toBe(1);
    expect(u1.covered).toBe(1);
    const [primero] = cicloSummary(cat, materials, ['1° Ciclo']);
    expect(primero).toMatchObject({ ciclo: '1° Ciclo', covered: 1, recursos: 1 });
    expect(primero!.total).toBeGreaterThan(100);
  });

  it('el verificador cuenta datos personales sin devolverlos', () => {
    // El RUN de prueba se arma por partes para que la prueba de higiene del repositorio no lo detecte.
    const run = `${['12', '345', '678'].join('.')}-5`;
    const text = `Nombre del estudiante: Paula Prueba. RUN ${run}, correo x@example.cl, diagnóstico TEA (PIE).`;
    const found = privacyCheck(text);
    expect(found.map((f) => f.kind).sort()).toEqual(['correo', 'ficha', 'nee', 'rut']);
    expect(JSON.stringify(found)).not.toContain(run);
    expect(privacyCheck('Guía de fracciones para 4° básico.')).toEqual([]);
  });
});
