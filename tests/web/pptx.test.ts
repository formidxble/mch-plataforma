import { describe, expect, it } from 'vitest';
import type { Lamina } from '../../apps/web/src/lib/libroPresentaciones';
import { buildPptx } from '../../apps/web/src/lib/pptx';

const L: Lamina[] = [
  { tipo: 'portada', titulo: 'Curso & <prueba>', sub: 'Informe del curso', lineas: ['Año 2026', '25-12-2026'] },
  { tipo: 'cifras', titulo: 'Cifras', cifras: [['Estudiantes', '30'], ['Asistencia', '91,2 %'], ['Promedio', '5,6'], ['Registros', '120'], ['Entrevistas', '14']], nota: 'Una nota' },
  { tipo: 'barras', titulo: 'Barras', sub: 'Subtítulo', barras: Array.from({ length: 12 }, (_, i) => ({ label: `Curso ${i + 1}`, valor: i, texto: String(i) })), max: 11 },
  { tipo: 'puntos', titulo: 'Puntos', puntos: ['Primero, con una frase bastante más larga para ver cómo corta la línea dentro de la lámina sin salirse de su espacio.', 'Segundo'] },
  { tipo: 'tabla', titulo: 'Tabla', head: ['Curso', 'Total', 'Bajo 85 %'], rows: Array.from({ length: 11 }, (_, i) => [`Curso ${i + 1}`, i, `${i} %`]) },
];

describe('PowerPoint', () => {
  const zip = new TextDecoder().decode(buildPptx(L, 'Prueba', '2026-12-25'));
  it('lleva una parte por lámina, declarada y enlazada', () => {
    for (let i = 1; i <= L.length; i++) {
      expect(zip).toContain(`PartName="/ppt/slides/slide${i}.xml"`);
      expect(zip).toContain(`Target="slides/slide${i}.xml"`);
      expect(zip).toContain(`r:id="rId${i + 2}"/>`);
    }
    expect(zip).toContain('Curso &amp; &lt;prueba&gt;');
  });
  it('cada forma tiene un número distinto y medidas enteras', () => {
    for (const s of zip.match(/<p:sld [\s\S]*?<\/p:sld>/g)!) {
      const ids = [...s.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);
      expect(s).not.toMatch(/(?:cx|cy|x|y|w|h|sz)="[^"]*(?:\.|NaN|-)[^"]*"/);
    }
  });
});
