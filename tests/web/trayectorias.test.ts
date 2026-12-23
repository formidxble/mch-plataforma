import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Catalog, CatOa } from '../../apps/web/src/lib/catalog';
import { cutScore, ladder, ladderSubjects, levelJump, lineOf, materialsPerOa, pruebas, route, trajectoryText } from '../../apps/web/src/lib/trayectorias';

const cat = JSON.parse(readFileSync(new URL('../../apps/web/public/catalogo/oa-catalog.json', import.meta.url), 'utf8')) as Catalog;
const byStd = new Map<string, CatOa[]>();
for (const o of cat.oas) for (const e of o.estandares_simce) byStd.set(e.id, [...(byStd.get(e.id) ?? []), o]);
const oasOf = (id: string) => byStd.get(id) ?? [];

describe('trayectorias SIMCE (catálogo oficial)', () => {
  const all = pruebas(cat);

  it('agrupa los estándares en las 10 pruebas, por asignatura y curso evaluado', () => {
    expect(all.map((p) => p.label)).toEqual([
      'Lectura 2° Básico',
      'Lectura 4° Básico',
      'Lectura 6° Básico',
      'Lectura 8° Básico',
      'Lectura 2° Medio',
      'Matemática 4° Básico',
      'Matemática 6° Básico',
      'Matemática 8° Básico',
      'Matemática 2° Medio',
      'Historia 8° Básico',
    ]);
    expect(all.reduce((n, p) => n + p.standards.length, 0)).toBe(cat.estandares_simce.length);
    expect(all[1]).toMatchObject({ id: 'lectura-4b', cutElemental: 241, cutAdecuado: 284 });
    expect(cutScore('265 puntos o más')).toBe(265);
    expect(cutScore('')).toBeNull();
  });

  it('escalera: líneas por eje según el código, de 2° básico a 2° medio', () => {
    expect(ladderSubjects(all)).toEqual(['Lectura', 'Matemática']);
    const lec = ladder(all, 'Lectura');
    expect(lec.columns.map((p) => p.curso)).toEqual(['2b', '4b', '6b', '8b', '2m']);
    expect(lec.rows.map((r) => r.line)).toEqual(['LOC', 'INT', 'REF']);
    // «Localizar y obtener» de 2° medio queda en la misma línea que «Localizar información».
    expect(lec.rows[0]!.cells[4]!.map((s) => s.codigo)).toEqual(['L2M-LOC-01']);
    const mat = ladder(all, 'Matemática');
    expect(mat.rows.map((r) => r.line)).toEqual(['NUM', 'ALG', 'GEO', 'MED', 'DAT']);
    const alg = mat.rows.find((r) => r.line === 'ALG')!;
    expect(alg.cells.map((c) => c.length > 0)).toEqual([true, true, true, true]);
    expect(lineOf({ codigo: 'M2M-PRO-01' } as never)).toBe('DAT');
  });

  it('ruta: el tramo inmediato deja fuera los vínculos indirectos', () => {
    const std = all.find((p) => p.id === 'matematica-4b')!.standards[0]!;
    const full = route(cat, oasOf(std.id), std.id, 'completo');
    const near = route(cat, oasOf(std.id), std.id, 'inmediato');
    expect(near.every((s) => s.vinculo !== 'indirecto')).toBe(true);
    expect(near.at(-1)!.curso).toBe('4b');
    expect(full.length).toBeGreaterThanOrEqual(near.length);
    const cursos = full.map((s) => s.curso);
    expect(cursos).toEqual([...cursos].sort((a, b) => cat.cursos.findIndex((c) => c.id === a) - cat.cursos.findIndex((c) => c.id === b)));
  });

  it('subir de nivel: OA puente y brechas sin material del banco', () => {
    const p = all.find((x) => x.id === 'lectura-2b')!;
    const first = p.standards[0]!;
    const someOa = route(cat, oasOf(first.id), first.id, 'inmediato')[0]!.oas[0]!;
    const per = materialsPerOa([
      { id: 'm1', rev: 1, status: 'activo', oas: [someOa.id] },
      { id: 'm2', rev: 1, status: 'pendiente', oas: [someOa.id] },
    ]);
    expect(per.get(someOa.id)).toBe(1);
    const res = levelJump(cat, p, oasOf, 'ele-ade', per);
    expect(res.items.length).toBe(p.standards.filter((s) => s.descriptor_adecuado).length);
    expect(res.gapTotal).toBe(res.bridgeTotal - 1);
    expect(res.items[0]!.gaps.some((o) => o.id === someOa.id)).toBe(false);
    // Ningún estándar sin descriptor del nivel de destino.
    expect(levelJump(cat, p, oasOf, 'ade-sob', per).items.every((i) => i.std.descriptor_sobre_adecuado)).toBe(true);
  });

  it('texto para copiar con niveles y OA por curso', () => {
    const p = all.find((x) => x.id === 'lectura-2b')!;
    const std = p.standards[0]!;
    const steps = route(cat, oasOf(std.id), std.id, 'completo');
    const txt = trajectoryText({ prueba: p, std, steps, cursoName: (id) => id, asigName: () => 'Lenguaje', perOa: new Map() });
    expect(txt.split('\n')[0]).toBe(`Trayectoria hacia el estándar SIMCE ${std.codigo} · Lectura 2° Básico`);
    expect(txt).toContain('• Adecuado: ');
    expect(txt).toContain('[sin material en el banco]');
    expect(txt).toMatch(/^1b \(progresión\), \d+ OA:$/m);
  });
});
