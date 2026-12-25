import { describe, expect, it } from 'vitest';
import { leerRiesgos, nivelGeneral, opsGuardarRiesgos, pedidoRiesgos, resumenRiesgos, riesgosDe, riesgosPorDatos, type Riesgo } from '../../apps/web/src/lib/libroRiesgos';
import { filasDe } from '../../apps/web/src/lib/libroTraspaso';
import { datosDelCurso } from '../../apps/web/src/lib/libroTraspasoDatos';
import type { Rec } from '../../apps/web/src/lib/sync';

const rec = (id: string, d: Record<string, unknown> = {}, rev = 1): Rec => ({ id, rev, ...d }) as Rec;
const FICHA = 'riesgos_2026';
const course = rec('crs_1a', { name: '1° Básico A' });
const students = ['stu_1', 'stu_2'].map((id) => rec(id));
const datos = (grades: Rec[]) => datosDelCurso('crs_1a', { students, attendance: [], grades, events: [], agreements: [], plans: [], results: [] }, 2026, '2026-12-10');
const O = { hoy: '2026-12-10', por: 'Persona', userId: 'usr_1', now: 5, nombre: () => 'Responsable' };
const riesgo = (d: Partial<Riesgo>): Riesgo => ({ id: 'r1', texto: 'Lectura', nivel: 'alto', evidencia: '', seguimiento: '', responsable: '', ia: false, medidas: [], ...d });
const medida = (d = {}) => ({ id: 'm1', texto: 'Reforzar', responsable_id: 'usr_2', plazo: '2027-03-31', agreement_id: '', ...d });

describe('riesgos del curso', () => {
  it('propone según los datos y no propone sin ellos', () => {
    expect(riesgosPorDatos(datos([]))).toEqual({ academico: [], convivencia: [] });
    const p = riesgosPorDatos(datos([rec('grd_1', { student_id: 'stu_1', period: 'S1', promedio_general: '3,2', asignaturas: [{ nombre: 'Lenguaje', final: '3,2' }] })]));
    expect(p.academico.map((r) => [r.texto, r.nivel])).toEqual([['Riesgo de repitencia', 'alto'], ['Aprendizajes descendidos en Lenguaje', 'alto']]);
    expect(p.academico.every((r) => r.evidencia)).toBe(true);
  });

  it('cada medida con responsable y plazo crea un solo acuerdo; al quitarla se anula', () => {
    let n = 0;
    const id = (p: string) => `${p}${++n}`;
    const x = { academico: [riesgo({ medidas: [medida(), medida({ id: 'm2', plazo: '' }), medida({ id: 'm3', texto: ' ' })] })], convivencia: [], resumen: ' Síntesis ', nivel: '' as const, ia: false };
    const ops = opsGuardarRiesgos(FICHA, course, new Map(), x, new Map(), O, id);
    expect(ops.map((o) => o.table)).toEqual(['agreements', 'course_sections', 'course_sections', 'course_sections']);
    expect(ops[0]).toMatchObject({ id: 'agr_1', expectedRev: 0, data: { scope_type: 'course', scope_id: 'crs_1a', origen: FICHA, due_date: '2027-03-31', status: 'pendiente' } });
    const filas = filasDe(ops.slice(1).map((o) => rec(o.id, o.data)), FICHA).get('crs_1a')!;
    const guardados = riesgosDe(filas.get('academico'));
    expect(guardados[0]!.medidas.map((m) => m.agreement_id)).toEqual(['agr_1', '']);
    const agr = new Map([['agr_1', rec('agr_1', ops[0]!.data)]]);
    expect(nivelGeneral(filas)).toBe('alto');
    expect(resumenRiesgos(course, new Map([['crs_1a', filas]]), agr)).toMatchObject({ academicos: 1, medidas: 2, pendientes: 1, revisado: '2026-12-10' });
    // Sin cambios no se vuelve a tocar el acuerdo.
    expect(opsGuardarRiesgos(FICHA, course, filas, { ...x, academico: guardados }, agr, O, id).some((o) => o.table === 'agreements')).toBe(false);
    const quita = opsGuardarRiesgos(FICHA, course, filas, { ...x, academico: [] }, agr, O, id).find((o) => o.table === 'agreements');
    expect(quita).toMatchObject({ id: 'agr_1', expectedRev: 1, data: { status: 'anulado' } });
    agr.set('agr_1', rec('agr_1', { ...ops[0]!.data, status: 'cumplido' }));
    expect(opsGuardarRiesgos(FICHA, course, filas, { ...x, academico: [] }, agr, O, id).some((o) => o.table === 'agreements')).toBe(false);
  });

  it('lee la propuesta de la IA y las filas migradas', () => {
    const r = leerRiesgos('{"resumen":"Ok","academico":[{"riesgo":"Lectura","nivel":"Alto","medidas":["Plan"]}],"convivencia":[{"nivel":"bajo"}]}');
    expect(r).toMatchObject({ resumen: 'Ok', academico: [{ texto: 'Lectura', nivel: 'alto', ia: true, medidas: [{ texto: 'Plan' }] }], convivencia: [] });
    expect(leerRiesgos('texto').resumen).toBe('texto');
    expect(riesgosDe(rec('x', { items: [{ texto: 'Antiguo', nivel: 'medio' }] }))[0]).toMatchObject({ id: 'r1', medidas: [] });
    expect(pedidoRiesgos(course, datos([])).length).toBeLessThan(8000);
  });
});
