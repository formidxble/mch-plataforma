import { describe, expect, it } from 'vitest';
import { counts, docsOf, EMPTY_REVIEW_FILTERS, feedbackText, filterReviews, highlightedFor, options, sortTeachers, teacherKeys, teachersSummary } from '../../apps/web/src/lib/revision';
import type { Rec } from '../../apps/web/src/lib/sync';

const names: Record<string, string> = { usr_ana: 'Ana Prueba', usr_beto: 'Beto Ejemplo' };
const nameOf = (id: string) => names[id] ?? '';
const r = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 1, name: `Guía ${id}`, anio: 2026, ciclo: '1° Ciclo', curso: '2° Básico', asignatura: 'Matemática', severity: 'limpio', categories: [], findings: [], teacher_ids: ['usr_ana'], teacher_names: [], ...extra });

const list = [
  r('a', { severity: 'critico', categories: ['oa_numero_erroneo', 'ortografia_redaccion'], findings: [{ categoria: 'oa_numero_erroneo', severidad: 'critico', titulo: 'OA 5 no corresponde', evidencia: 'Trabaja el OA 9' }], recomendacion: 'Corregir el OA' }),
  r('b', { severity: 'moderado', categories: ['ortografia_redaccion'], findings: [{ categoria: 'ortografia_redaccion', severidad: 'moderado', titulo: 'Tildes', evidencia: '' }], anio: 2025, follow_up: 'conversado' }),
  r('c', { teacher_ids: ['usr_ana', 'usr_beto'] }),
  r('d', { severity: 'critico', categories: ['estructura_rota'], findings: [{ categoria: 'estructura_rota', severidad: 'critico', titulo: 'Ítem 4 repetido', evidencia: '' }], teacher_ids: [], teacher_names: ['Docente sin cuenta'], asignatura: 'Lenguaje y Comunicación', highlighted: [{ teacher_name: 'Docente sin cuenta', drive_id: 'copia_destacada_01' }] }),
];

describe('revisión de material por docente', () => {
  it('resumen general y por docente (incluye docentes sin cuenta por nombre)', () => {
    expect(counts(list)).toEqual({ total: 4, criticos: 2, moderados: 1, limpios: 1, conErrores: 3, tasa: 75, porConversar: 2 });
    const t = sortTeachers(teachersSummary(list, nameOf), 'criticos');
    expect(t.map((x) => x.name)).toEqual(['Ana Prueba', 'Docente sin cuenta', 'Beto Ejemplo']);
    expect(t[0]).toMatchObject({ total: 3, criticos: 1, moderados: 1, limpios: 1, tasa: 67, porConversar: 1 });
    expect(t[0]!.categories[0]).toEqual(['ortografia_redaccion', 2]);
    expect(sortTeachers(t, 'nombre').map((x) => x.name)).toEqual(['Ana Prueba', 'Beto Ejemplo', 'Docente sin cuenta']);
    expect(teacherKeys(list[3]!)).toEqual(['nombre:Docente sin cuenta']);
  });

  it('filtros por severidad, año, asignatura y búsqueda sin tildes (también por hallazgo y docente)', () => {
    expect(filterReviews(list, { ...EMPTY_REVIEW_FILTERS, severidad: 'errores' }, nameOf).map((x) => x.id)).toEqual(['a', 'b', 'd']);
    expect(filterReviews(list, { ...EMPTY_REVIEW_FILTERS, anio: '2025' }, nameOf).map((x) => x.id)).toEqual(['b']);
    expect(filterReviews(list, { ...EMPTY_REVIEW_FILTERS, q: 'item 4' }, nameOf).map((x) => x.id)).toEqual(['d']);
    expect(filterReviews(list, { ...EMPTY_REVIEW_FILTERS, q: 'beto' }, nameOf).map((x) => x.id)).toEqual(['c']);
    expect(options(list, 'anio').map((o) => o.value)).toEqual(['2026', '2025']);
  });

  it('documentos del docente, copia destacada y pauta de retroalimentación', () => {
    expect(docsOf(list, 'usr_ana').map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(highlightedFor(list[3]!, 'nombre:Docente sin cuenta')).toBe('copia_destacada_01');
    expect(highlightedFor(list[0]!, 'usr_ana')).toBe('');
    const ana = teachersSummary(list, nameOf).find((x) => x.key === 'usr_ana')!;
    const txt = feedbackText(ana, docsOf(list, 'usr_ana'));
    expect(txt.split('\n')).toEqual([
      'Retroalimentación de material · Ana Prueba',
      '3 documentos revisados: 1 crítico, 1 moderado, 1 sin errores relevantes (67% con errores).',
      '',
      'Patrones recurrentes:',
      '• Ortografía / redacción: 2 documentos',
      '• N° de OA erróneo (MINEDUC): 1 documento',
      '',
      'Ejemplos para revisar juntos:',
      '• Guía a (2° Básico, Matemática): OA 5 no corresponde',
      '  Sugerencia: Corregir el OA',
    ]);
  });
});
