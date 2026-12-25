import { describe, expect, it } from 'vitest';
import { auditLabel, closePlan, manualSteps, type Diag } from '../../apps/web/src/lib/cierre';
import { armarPedido, cursoDelAnio, cursoOrigen, decisionInicial, decode, destinosCercanos, EGRESADO, encode, estaActivo, historialDe, POR_ESTUDIANTE, proponerDestino } from '../../apps/web/src/lib/pasoCurso';
import type { Rec } from '../../apps/web/src/lib/sync';

const HOY = '2026-12-27';
const LIBROS = { API_CORE: 'DB_GESTION', API_LIBRO: 'DB_LIBRO', API_MATERIAL: '' } as const;
type S = keyof typeof LIBROS;
function diag(s: S, activeYear: number, extra: Partial<Diag> = {}): Diag {
  const book = LIBROS[s];
  const cerrado = activeYear === 2027;
  return {
    service: s,
    version: 'prueba',
    activeYear,
    activeYearSet: true,
    calendarYear: 2026,
    books: {},
    yearly: book ? { [book]: { 2026: cerrado ? 'congelado' : 'abierto', 2027: cerrado ? 'abierto' : 'falta', ...(cerrado ? { 2028: 'falta' as const } : {}) } } : {},
    audit: true,
    audits: { 2026: true, 2027: s === 'API_CORE' && cerrado },
    backupFolder: true,
    closing: null,
    ...extra,
  };
}
const todos = (c: number, l: number, m: number) => ({ API_CORE: diag('API_CORE', c), API_LIBRO: diag('API_LIBRO', l), API_MATERIAL: diag('API_MATERIAL', m) });

describe('plan del cierre de año', () => {
  it('sin empezar: cierra los 3, con API_CORE al final, y solo desde diciembre', () => {
    expect(closePlan(todos(2026, 2026, 2026), HOY)).toMatchObject({ year: 2026, pending: ['API_LIBRO', 'API_MATERIAL', 'API_CORE'], started: false, canClose: true, problems: [] });
    expect(closePlan(todos(2026, 2026, 2026), '2026-11-30')!.canClose).toBe(false);
    expect(closePlan({ API_CORE: diag('API_CORE', 2026) }, HOY)).toBeNull();
  });

  it('servicios desfasados: ofrece completar 2026 y nunca cerrar 2027', () => {
    expect(closePlan(todos(2027, 2026, 2026), HOY)).toMatchObject({ year: 2026, pending: ['API_LIBRO', 'API_MATERIAL'], started: true, canClose: true });
    expect(closePlan(todos(2026, 2027, 2027), HOY)).toMatchObject({ year: 2026, pending: ['API_CORE'], started: true, canClose: true });
    expect(closePlan(todos(2027, 2027, 2027), HOY)).toMatchObject({ year: 2027, started: false, canClose: false });
    expect(closePlan(todos(2027, 2027, 2027), '2027-12-10')).toMatchObject({ year: 2027, canClose: true });
    expect(closePlan(todos(2028, 2026, 2026), HOY)!.problems[0]).toContain('años muy distintos');
  });

  it('detecta un servicio congelado que no llegó a cambiar de año y uno cambiado a mano', () => {
    const d = todos(2026, 2026, 2026);
    d.API_LIBRO.yearly = { DB_LIBRO: { 2026: 'congelado', 2027: 'abierto' } };
    expect(closePlan(d, HOY)).toMatchObject({ year: 2026, started: true, steps: { API_LIBRO: 'a_medias', API_CORE: 'pendiente' } });
    const m = todos(2027, 2027, 2027);
    m.API_LIBRO.yearly = { DB_LIBRO: { 2026: 'abierto', 2027: 'falta' } };
    expect(closePlan(m, HOY)).toMatchObject({ year: 2026, pending: ['API_LIBRO'], started: true, canClose: true });
  });

  it('bloquea el cierre si falta la carpeta de respaldos, un servicio no responde o está sin publicar', () => {
    const d = todos(2026, 2026, 2026);
    expect(closePlan({ ...d, API_LIBRO: diag('API_LIBRO', 2026, { backupFolder: false }) }, HOY)).toMatchObject({ canClose: false, problems: [expect.stringContaining('BACKUP_FOLDER_ID en API_LIBRO')] });
    expect(closePlan({ ...d, API_LIBRO: 'Sin conexión' }, HOY)!.problems[0]).toContain('no responde');
    const viejo = { service: 'API_LIBRO', version: '0.6.0', activeYear: 2026, books: {}, audit: true } as unknown as Diag;
    expect(closePlan({ ...d, API_LIBRO: viejo }, HOY)).toMatchObject({ canClose: false, problems: [expect.stringContaining('versión anterior (0.6.0)')] });
  });

  it('dice qué copiar y dónde', () => {
    expect(manualSteps(todos(2026, 2026, 2026))).toEqual([]);
    const pasos = manualSteps(todos(2027, 2027, 2027));
    expect(pasos.map((p) => [p.service, p.property, p.urgent])).toEqual([
      ['API_LIBRO', 'DB_AUDIT_2027_ID', false],
      ['API_MATERIAL', 'DB_AUDIT_2027_ID', false],
    ]);
    const enero = { ...todos(2027, 2027, 2027), API_LIBRO: diag('API_LIBRO', 2027, { calendarYear: 2027, audits: { 2027: false, 2028: false }, activeYearSet: false }) };
    expect(manualSteps(enero).filter((p) => p.service === 'API_LIBRO').map((p) => [p.property, p.urgent])).toEqual([
      ['ACTIVE_YEAR', true],
      ['DB_AUDIT_2027_ID', true],
    ]);
    expect(auditLabel(todos(2026, 2026, 2026), 'API_LIBRO', 2027).text).toBe('se crea al cerrar 2026');
    expect(auditLabel(todos(2027, 2027, 2027), 'API_LIBRO', 2027).text).toBe('falta copiarla');
  });
});

const crs = (id: string, name: string): Rec => ({ id, rev: 1, name, status: 'activo' });
const CURSOS = [crs('pk', 'Prekínder'), crs('k', 'Kínder'), crs('1a', '1° Básico A'), crs('1b', '1° Básico B'), crs('2a', '2° Básico A'), crs('2b', '2° Básico B'), crs('8a', '8° Básico A'), crs('1ma', '1° Medio A'), crs('1mb', '1° Medio B'), crs('1mc', '1° Medio C'), crs('4ma', '4° Medio A'), crs('taller', 'Taller')];
const curso = (id: string) => CURSOS.find((c) => c.id === id)!;
const stu = (id: string, data: Record<string, unknown> = {}): Rec => ({ id, rev: 1, course_id: '1a', status: 'activo', ...data });

describe('paso de curso', () => {
  it('propone el curso siguiente', () => {
    const p = (id: string) => proponerDestino(curso(id), CURSOS);
    expect([p('pk'), p('1a'), p('1b'), p('8a'), p('4ma')]).toEqual(['k', '2a', '2b', '1ma', EGRESADO]);
    expect(p('k')).toBe(POR_ESTUDIANTE);
    expect(p('taller')).toBe('');
    expect(proponerDestino(curso('1b'), [curso('1b'), curso('2a'), crs('2c', '2° Básico C')])).toBe(POR_ESTUDIANTE);
    const cerca = destinosCercanos(curso('8a'), CURSOS);
    expect([cerca.repite.map((c) => c.id), cerca.sigue.map((c) => c.id)]).toEqual([['8a'], ['1ma', '1mb', '1mc']]);
  });

  it('arma el pedido solo con los cursos listos y quienes faltan por pasar', () => {
    const students = [stu('s1'), stu('s2'), stu('s3', { matricula: { fecha_ingreso: '2027-03-01' } }), stu('s4', { promoted_year: 2027 }), stu('s5', { status: 'retirado' }), stu('s6', { course_id: '2a' })];
    const repite = { accion: 'repite' as const, destino: '1a' };
    expect(armarPedido(2027, ['1a'], { '1a': '2a', '2a': '1ma' }, { s1: repite, s4: repite, s5: repite, s6: repite }, students)).toEqual({ toYear: 2027, mapping: { '1a': '2a' }, exceptions: { s1: repite, s3: { accion: 'nuevo' } } });
    expect(armarPedido(2027, ['1a'], { '1a': '2a' }, { s3: null }, students).exceptions).toEqual({});
    expect(decisionInicial(stu('x', { matricula: { fecha_ingreso: '2026-03-01' } }), 2027)).toBeNull();
    for (const d of [repite, { accion: 'egresa' as const }, null]) expect(decode(encode(d))).toEqual(d);
  });

  it('muestra el curso que tenía cada año', () => {
    const cursos = new Map(CURSOS.map((c) => [c.id, c]));
    const paso = stu('s1', { course_id: '2a', promoted_year: 2027, paso_curso: { desde: '1a' }, historial_cursos: [{ anio: 2025, curso: 'k', situacion: 'promovido' }, { anio: 2026, curso: '1a', curso_nombre: '1° Básico A', situacion: 'repitente' }] });
    expect(historialDe(paso, cursos)).toEqual([
      { anio: 2026, curso: '1° Básico A', situacion: 'repite' },
      { anio: 2025, curso: 'Kínder', situacion: 'promovido' },
    ]);
    expect(cursoDelAnio(paso, 2026, 2027, cursos, [])).toBe('1° Básico A');
    expect(cursoOrigen(paso, 2027)).toBe('1a');
    // Aún sin pasar de curso: el actual. Un año más atrás, sin historial: el de los registros.
    expect(cursoDelAnio(stu('s2'), 2026, 2027, cursos, [])).toBe('1° Básico A');
    expect(cursoDelAnio(stu('s2'), 2025, 2027, cursos, [stu('sev', { course_id: 'k' })])).toBe('Kínder');
    expect([stu('a'), stu('b', { status: 'egresado' }), stu('c', { status: 'retirado' })].map(estaActivo)).toEqual([true, false, false]);
  });
});
