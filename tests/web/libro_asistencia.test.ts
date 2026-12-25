/** Asistencia del Libro: año escolar, planilla, resúmenes, justificaciones, suspensiones, control y cargas (datos ficticios). */
import { beforeEach, describe, expect, it } from 'vitest';
import { libroActions } from '../../backends/api-libro/src/actions';
import { EVIDENCE_FOLDER_PROP, libroFileActions } from '../../backends/api-libro/src/files';
import { libroAuthorize, libroPrepareOps, libroRecordFilter } from '../../backends/api-libro/src/policy';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import {
  anioEscolar,
  celda,
  certificados,
  choquesDe,
  controlCurso,
  diasPlanilla,
  fechasTexto,
  filasPlanilla,
  marcar,
  opsAnularSuspension,
  opsJustificar,
  opsPlanilla,
  opsQuitarJustificacion,
  opsSuspension,
  opsTodosPresentes,
  rangoDeClases,
  resolverChoques,
  resumen,
  resumenCurso,
  suspensionSinMarcar,
  type Borrador,
} from '../../apps/web/src/lib/libroAsistencia';
import { aplicable, buscarCurso, buscarEstudiante, claveCurso, comparar, fechaCelda, leerCarga, listaDias } from '../../apps/web/src/lib/libroAsistenciaCarga';
import type { MutateOp, Rec } from '../../apps/web/src/lib/sync';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from '../unit/simulator';

const ANIO = anioEscolar([{ id: 'var_dias_totales_clases', rev: 1, value: 180 }, { id: 'var_dias_sin_clases', rev: 1, value: { '2026-05-01': 'Feriado', '2026-05-21': 'Feriado' } }], 2026);
const SUS: Rec[] = [
  { id: 'sus_1', rev: 1, date_from: '2026-05-11', date_to: '2026-05-12', courses: ['crs_1a'], jornada: 'ambas', reason: 'Salida' },
  { id: 'sus_2', rev: 1, date_from: '2026-05-13', date_to: '2026-05-13', courses: ['crs_1a'], jornada: 'tarde', reason: 'Consejo' },
];
const mes = (id: string, month: string, days: Record<string, unknown>, extra: Record<string, unknown> = {}): Rec => ({ id: `att_${id}_${month}`, rev: 1, course_id: 'crs_1a', student_id: id, month, days, ...extra }) as Rec;
const migrado = (id: string, month: string, ausentes: number): Rec => mes(id, month, {}, { totals: { ausentes } });

describe('año escolar y columnas', () => {
  it('lee las variables y usa valores por defecto', () => {
    expect(ANIO).toMatchObject({ total: 180, definido: true, inicio: '2026-03-01' });
    expect(anioEscolar([], 2026)).toMatchObject({ total: 180, definido: false });
    expect(anioEscolar([{ id: 'var_dias_sin_clases', rev: 1, value: ['2026-06-29', { fecha: '2026-07-16', motivo: 'Feriado' }] }], 2026).sinClases.get('2026-07-16')).toBe('Feriado');
  });
  it('mayo: lunes a viernes, feriados, curso sin clases y sábado con marcas', () => {
    const dias = diasPlanilla('2026-05', ANIO, SUS, 'crs_1a', [mes('stu_1', '2026-05', { '16': { st: 'P' } })]);
    expect(dias.length).toBe(22);
    expect(dias.filter((d) => d.sin).map((d) => [d.d, d.sin])).toEqual([['01', 'Feriado'], ['11', 'Salida'], ['12', 'Salida'], ['16', 'Fin de semana'], ['21', 'Feriado']]);
    expect(diasPlanilla('2026-12', ANIO, [], 'crs_1a', []).length).toBe(23);
  });
  it('la configuración del Libro manda sobre las variables', () => {
    const a = anioEscolar([{ id: 'var_dias_totales_clases', rev: 1, value: 170 }], 2026, { id: 'lcf_calendario', rev: 1, dias_totales_clases: 181, dias_sin_clases: [{ fecha: '2026-12-08', motivo: 'Feriado' }], termino_clases: '2026-12-18' });
    expect([a.total, a.termino, [...a.sinClases.keys()]]).toEqual([181, '2026-12-18', ['2026-12-08']]);
  });
  it('un rango omite fines de semana, feriados y días sin clases del curso', () => {
    const r = rangoDeClases(ANIO, SUS, 'crs_1a', '2026-05-08', '2026-05-14');
    expect(r.habiles).toEqual(['2026-05-08', '2026-05-13', '2026-05-14']);
    expect(r.omitidos.map((o) => o.motivo)).toEqual(['Salida', 'Salida']);
    expect(fechasTexto(r.habiles)).toBe('8, 13 y 14 de mayo');
  });
});

describe('resumen por estudiante y curso', () => {
  it('meses migrados solo con totales y situación según el 85 %', () => {
    expect(resumen([migrado('stu_1', '2026-03', 10)], ANIO)).toMatchObject({ ausentes: 10, sinFecha: 10, sinJustificar: 10, real: 94.4, puedeFaltar: 17, situacion: 'cumple' });
    expect(resumen([migrado('stu_1', '2026-03', 20), migrado('stu_1', '2026-04', 7)], ANIO)).toMatchObject({ real: 85, puedeFaltar: 0, situacion: 'riesgo' });
    const j = mes('stu_1', '2026-05', {}, { totals: { ausentes: 10, justificados: 5 } });
    expect(resumen([migrado('stu_1', '2026-03', 20), j], ANIO)).toMatchObject({ ausentes: 30, puedeFaltar: -3, conJustificados: 86.1, situacion: 'con_justificados' });
    expect(resumen([migrado('stu_1', '2026-03', 20), migrado('stu_1', '2026-04', 15)], ANIO).situacion).toBe('bajo');
  });
  it('mes completado desde la planilla: días, resto sin fecha y excedente', () => {
    const r = mes('stu_1', '2026-05', { '04': { st: 'A' }, '05': { st: 'J' } }, { totals: { ausentes: 5, justificados: 1 }, totals_base: { ausentes: 3 }, planilla_excedente: { ausentes: [29] }, source: 'migracion_prototipo' });
    const x = resumen([r], ANIO);
    expect(x).toMatchObject({ ausentes: 5, justificados: 1, sinJustificar: 4, sinFecha: 3 });
    expect(x.meses[0]!.excedente).toEqual(['29']);
    expect(controlCurso({ id: 'crs_1a', rev: 1 }, [r], ANIO, SUS, '2026-05-06')).toMatchObject({ soloTotales: ['2026-05'] });
  });
  it('la suspensión se cuenta aparte y no como injustificada', () => {
    const r = resumen([mes('stu_1', '2026-05', { '04': { st: 'A', note: 'Suspensión' }, '05': { st: 'A' }, '06': { st: 'J' }, '07': { st: 'T' } }, { totals: { ausentes: 3, justificados: 1, atrasos: 1 } })], ANIO);
    expect(r).toMatchObject({ ausentes: 3, suspension: 1, justificados: 1, sinJustificar: 1, atrasos: 1 });
    expect(resumenCurso([r, resumen([], ANIO)], ANIO)).toMatchObject({ estudiantes: 2, real: 99.2, porSituacion: { cumple: 2 } });
  });
});

describe('planilla', () => {
  it('guarda solo lo que cambia y descuenta del total sin fecha', () => {
    const list = [migrado('stu_1', '2026-05', 3)];
    let b: Borrador = marcar({}, 'stu_1', '04', 'A', '');
    b = marcar(b, 'stu_1', '05', 'P', '');
    expect(opsPlanilla(list, 'crs_1a', '2026-05', b, true)[0]!.data).toMatchObject({ days: { '04': { st: 'A' }, '05': { st: 'P' } }, sin_fecha: { ausentes: 2, justificados: 0 } });
    expect(opsPlanilla(list, 'crs_1a', '2026-05', b, false)[0]!.data).not.toHaveProperty('sin_fecha');
    expect(marcar(marcar({}, 'stu_1', '04', 'A', ''), 'stu_1', '04', '', '')).toEqual({});
  });
  it('detecta celdas que otra persona cambió', () => {
    const b = marcar({}, 'stu_1', '04', 'A', '');
    const list = [mes('stu_1', '2026-05', { '04': { st: 'J' } })];
    const ch = choquesDe(b, list, '2026-05');
    expect(ch).toEqual([{ studentId: 'stu_1', d: '04', mio: 'A', guardado: 'J' }]);
    expect(resolverChoques(b, ch, false)).toEqual({});
    expect(choquesDe(resolverChoques(b, ch, true), list, '2026-05')).toEqual([]);
    expect(choquesDe(b, [mes('stu_1', '2026-05', { '04': { st: 'A' } })], '2026-05')).toEqual([]);
  });
  it('el Excel usa S para suspensión y guion para los días sin clases', () => {
    const f = filasPlanilla({ curso: '1° Básico A', month: '2026-05', dias: diasPlanilla('2026-05', ANIO, [], 'crs_1a', []), students: [{ id: 'stu_1', nombre: 'Ficticia Uno Ana' }], attendance: [mes('stu_1', '2026-05', { '04': { st: 'A', note: 'Suspensión' } }, { totals: { ausentes: 1 } })], anio: ANIO });
    expect(f[3]!.slice(0, 4)).toEqual([1, 'Ficticia Uno Ana', '–', 'S']);
  });
  it('control: días sin ninguna marca y meses solo con totales', () => {
    const c = controlCurso({ id: 'crs_1a', rev: 1 }, [migrado('stu_1', '2026-03', 4), mes('stu_1', '2026-05', { '04': { st: 'P' } })], ANIO, SUS, '2026-05-06');
    expect(c.soloTotales).toEqual(['2026-03']);
    expect(c.sinTomar.filter((d) => d.startsWith('2026-05'))).toEqual(['2026-05-05', '2026-05-06']);
    expect(c.sinTomar.some((d) => d.startsWith('2026-03'))).toBe(false);
    const ops = opsTodosPresentes([mes('stu_1', '2026-05', { '05': { st: 'A' } })], 'crs_1a', [{ id: 'stu_1', rev: 1 }, { id: 'stu_2', rev: 1 }], ['2026-05-05']);
    expect(ops.map((o) => (o.data as { student_id: string }).student_id)).toEqual(['stu_2']);
  });
});

describe('lectura de Excel', () => {
  const cursos: Rec[] = [{ id: 'crs_1a', rev: 1, name: '1° Básico A' }, { id: 'crs_pk', rev: 1, name: 'Pre-Kínder' }, { id: 'crs_4mc', rev: 1, name: '4° Medio C' }];
  const students: Rec[] = [
    { id: 'stu_1', rev: 1, course_id: 'crs_1a', nombres: 'Ana María', apellido_paterno: 'Ficticia', apellido_materno: 'Uno' },
    { id: 'stu_2', rev: 1, course_id: 'crs_1a', nombres: 'Bruno', apellido_paterno: 'Ficticio', apellido_materno: 'Dos' },
    { id: 'stu_3', rev: 1, course_id: 'crs_4mc', nombres: 'Bruno', apellido_paterno: 'Ficticio', apellido_materno: 'Tres' },
  ];
  const ctx = (attendance: Rec[] = []) => ({ students, courses: cursos, attendance, anio: ANIO, suspensiones: SUS, today: '2026-05-20' });

  it('reconoce cursos, fechas y listas de días', () => {
    expect(['1BA', '1° Básico A', '1ro básico a', 'PK', 'Pre-Kínder', 'KINDER', '4MC', 'IV medio C', 'Hoja1'].map(claveCurso)).toEqual(['1ba', '1ba', '1ba', 'pk', 'pk', 'k', '4mc', '4mc', '']);
    expect(buscarCurso(cursos, '4mc')?.id).toBe('crs_4mc');
    expect([fechaCelda('04/05/2026'), fechaCelda('2026-05-04'), fechaCelda(46146), fechaCelda('31-04-2026')]).toEqual(['2026-05-04', '2026-05-04', '2026-05-04', '']);
    expect([listaDias('6.7.8'), listaDias('6, 7 y 8'), listaDias('5')]).toEqual([['06', '07', '08'], ['06', '07', '08'], null]);
  });
  it('empareja nombres incompletos y avisa los ambiguos', () => {
    expect(buscarEstudiante(students, 'crs_1a', 'Ficticia Uno Ana', '')).toMatchObject({ por: 'parcial' });
    expect(buscarEstudiante(students, '', 'Bruno Ficticio', '')).toEqual({ student: null, motivo: 'ambiguo' });
    expect(buscarEstudiante(students, 'crs_1a', 'Otra Persona', '')).toEqual({ student: null, motivo: 'no_encontrado' });
  });
  it('cantidades por mes: compara, marca contradicciones y no pisa lo fechado', () => {
    const l = leerCarga([{ name: '1BA', rows: [['Nómina'], ['N°', 'Estudiante', 'Mar', 'Abril', 'Mayo', 'Total'], [1, 'Ficticia Uno Ana', 4, 2, 1, 7], [2, 'Ficticio Dos Bruno', 0, 30, '', 30], [3, 'Persona Inexistente', 1, '', '', 1]] }], 'inasistencias');
    expect(l.problemas).toEqual([]);
    const v = comparar(l.filas, 'inasistencias', ctx([migrado('stu_1', '2026-03', 4), mes('stu_1', '2026-05', { '04': { st: 'A' }, '05': { st: 'A' } }, { totals: { ausentes: 2 } })]));
    expect(v.sinPareja).toHaveLength(1);
    expect(v.cambios.map((c) => [c.key, aplicable(c), c.antes.ausentes, c.despues.ausentes])).toEqual([
      ['stu_1|2026-04', true, 0, 2],
      ['stu_1|2026-05', false, 2, 2],
      ['stu_2|2026-04', false, 0, 30],
    ]);
  });
  it('fechas exactas: descuenta del total migrado y avisa días sin clases', () => {
    const l = leerCarga([{ name: '1BA', rows: [['Estudiante', 'Observación'], ['Ana María Ficticia Uno', 'Inasistencia Mayo: 4.5.11 Abril: 6']] }], 'inasistencias');
    expect(l.filas[0]!.meses).toEqual({ '05': { dias: ['04', '05', '11'] }, '04': { dias: ['06'] } });
    const may = comparar(l.filas, 'inasistencias', ctx([migrado('stu_1', '2026-05', 3)])).cambios.find((c) => c.month === '2026-05')!;
    expect(may).toMatchObject({ antes: { ausentes: 3 }, despues: { ausentes: 3 }, op: { data: { days: { '04': { st: 'A' }, '05': { st: 'A' } }, sin_fecha: { ausentes: 1 } } } });
    expect(may.avisos).toEqual([{ nivel: 'media', texto: 'Los días 11 no tuvieron clases' }]);
  });
  it('un decimal de Excel no se interpreta como fechas', () => {
    expect(leerCarga([{ name: '1BA', rows: [['Estudiante', 'Mayo'], ['Ana María Ficticia Uno', 6.1]] }], 'inasistencias').problemas[0]).toContain('número decimal');
  });
  it('justificados: por mes, total del año repartido y periodo desde/hasta', () => {
    const base = [migrado('stu_1', '2026-03', 4), migrado('stu_1', '2026-04', 3)];
    const total = leerCarga([{ name: '1BA', rows: [['Estudiante', 'Total justificados'], ['Ana María Ficticia Uno', 5]] }], 'justificados');
    expect(comparar(total.filas, 'justificados', ctx(base)).cambios.map((c) => [c.month, c.despues.justificados, c.despues.ausentes])).toEqual([['2026-03', 4, 4], ['2026-04', 1, 3]]);
    const alto = leerCarga([{ name: '1BA', rows: [['Estudiante', 'Marzo'], ['Ana María Ficticia Uno', 6]] }], 'justificados');
    expect(aplicable(comparar(alto.filas, 'justificados', ctx(base)).cambios[0]!)).toBe(false);
    const per = leerCarga([{ name: 'Hoja1', rows: [['Curso', 'Estudiante', 'Desde', 'Hasta'], ['1° Básico A', 'Ana María Ficticia Uno', '08-05-2026', '14-05-2026']] }], 'justificados');
    const c = comparar(per.filas, 'justificados', ctx([migrado('stu_1', '2026-05', 3)])).cambios[0]!;
    expect(c).toMatchObject({ despues: { ausentes: 3, justificados: 3 }, op: { data: { days: { '08': { st: 'J' }, '13': { st: 'J' }, '14': { st: 'J' } } } } });
  });
});

/* ───────── Contra la política real de API_LIBRO ───────── */

let env: SimEnv;
const ses = (sub: string, role: Role, courses: string[] = []): SessionInput => ({ sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0 });
const CONV = ses('usr_conv', 'convivencia');
const PARA = ses('usr_para', 'paradocente');
const UTP = ses('usr_utp', 'directivo_utp');
const DOC = ses('usr_doc', 'docente', ['crs_1a']);

function post(user: SessionInput, action: string, payload: Record<string, unknown>) {
  const router = createRouter({ service: 'API_LIBRO', version: '0.0.0-test', schema: env.schema, servedBooks: ['DB_LIBRO'], deps: { ...env }, authorize: libroAuthorize, recordFilter: libroRecordFilter, prepareOps: libroPrepareOps, actions: { ...libroActions(), ...libroFileActions(() => env.drive) }, logger: { error: () => {}, warn: () => {} } });
  return router.handlePost(JSON.stringify({ action, token: signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload }));
}
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
const rows = (user: SessionInput, table: string): Rec[] => ((post(user, 'sync', { tables: [table] }) as ApiSuccess).data as { changes: Record<string, { upserts: Rec[] }> }).changes[table]!.upserts;
const guardar = (u: SessionInput, ops: MutateOp[]) => code(post(u, 'mutate', { ops }));

describe('reglas de servidor de asistencia', () => {
  beforeEach(() => {
    env = createSimEnv();
    env.props.set('JWT_SECRET', TEST_SECRET);
    env.props.set('ALLOWED_DOMAIN', 'example.cl');
    env.props.set(EVIDENCE_FOLDER_PROP, 'carpeta_prueba');
    bootstrapService(env, 'API_CORE');
    bootstrapService(env, 'API_LIBRO');
  });
  const carga = (n: number, j = 0): MutateOp => ({ table: 'attendance', op: 'upsert', id: 'att_stu_1_202605', expectedRev: 0, data: { course_id: 'crs_1a', student_id: 'stu_1', month: '2026-05', days: {}, sin_fecha: { ausentes: n, justificados: j } } });

  it('carga totales sin fecha y al fechar no los cuenta dos veces', () => {
    expect(guardar(PARA, [carga(3, 1)])).toBe('OK');
    const [r] = rows(PARA, 'attendance');
    expect(r).toMatchObject({ totals: { ausentes: 3, justificados: 1 }, totals_base: { ausentes: 3 } });
    expect(r).not.toHaveProperty('sin_fecha');
    expect(guardar(PARA, opsPlanilla([r!], 'crs_1a', '2026-05', marcar({}, 'stu_1', '04', 'A', ''), true))).toBe('OK');
    expect(rows(PARA, 'attendance')[0]).toMatchObject({ totals: { ausentes: 3, justificados: 1 }, totals_base: { ausentes: 2 } });
    // Con el registro antiguo: conflicto, sin pisar lo guardado.
    expect(guardar(PARA, opsPlanilla([r!], 'crs_1a', '2026-05', marcar({}, 'stu_1', '05', 'A', ''), true))).toBe('CONFLICT');
  });
  it('rechaza totales imposibles y a quien no edita asistencia', () => {
    expect(guardar(PARA, [carga(32)])).toBe('VALIDATION_ERROR');
    expect(guardar(PARA, [carga(2, 3)])).toBe('VALIDATION_ERROR');
    expect(guardar(DOC, [carga(2)])).toBe('FORBIDDEN');
  });
  it('justifica un rango con respaldo y lo revierte', () => {
    const r = opsJustificar([], { id: 'stu_1', courseId: 'crs_1a' }, ['2026-05-28', '2026-05-29', '2026-06-01'], { note: 'Certificado médico', evId: 'ev_cert1' });
    expect(guardar(CONV, r.ops)).toBe('OK');
    const att = rows(CONV, 'attendance');
    expect(att).toHaveLength(2);
    expect(celda(att.find((x) => x.month === '2026-06'), '01')).toMatchObject({ st: 'J', ev: 'ev_cert1' });
    expect(guardar(CONV, opsQuitarJustificacion(att, 'stu_1', 'ev_cert1'))).toBe('OK');
    expect(rows(CONV, 'attendance').every((x) => (x.totals as { justificados: number }).justificados === 0)).toBe(true);
  });
  it('no justifica un día en que estuvo presente', () => {
    const r = opsJustificar([mes('stu_1', '2026-05', { '04': { st: 'P' }, '05': { st: 'A' } })], { id: 'stu_1', courseId: 'crs_1a' }, ['2026-05-04', '2026-05-05'], {});
    expect([r.presentes, r.marcados]).toEqual([['2026-05-04'], ['2026-05-05']]);
  });
  it('suspensión: evento y marcas en un lote; al anular se limpia', () => {
    const ev: Rec = { id: 'sev_s1', rev: 0, student_id: 'stu_1', course_id: 'crs_1a', date: '2026-05-04', area: 'convivencia', kind: 'suspension', summary: 'Motivo de prueba', status: 'registrado', details: { tipo_medida: 'Suspensión de clases', fecha_inicio: '2026-05-04', fecha_termino: '2026-05-05', motivo: 'Motivo de prueba' } };
    const habiles = ['2026-05-04', '2026-05-05'];
    expect(suspensionSinMarcar([], ev, habiles)).toEqual(habiles);
    const marcas = opsSuspension([], { id: 'stu_1', courseId: 'crs_1a' }, habiles);
    expect(guardar(CONV, [{ table: 'student_events', op: 'upsert', id: ev.id, expectedRev: 0, data: ev }, ...marcas.ops])).toBe('OK');
    const att = rows(PARA, 'attendance');
    expect(resumen(att, ANIO)).toMatchObject({ ausentes: 2, suspension: 2, sinJustificar: 0 });
    expect(suspensionSinMarcar(att, ev, habiles)).toEqual([]);
    expect(guardar(CONV, opsAnularSuspension(att, ev, '2026-05-04'))).toBe('OK');
    expect(rows(PARA, 'attendance')[0]!.days).toEqual({ '04': { st: 'A' } });
  });
  it('certificado por asignar: reservado a su área, solo con todos los cursos', () => {
    const cert = (data: Record<string, unknown> = {}): MutateOp => ({ table: 'evidences', op: 'upsert', id: 'ev_c1', expectedRev: 0, data: { scope_type: 'por_asignar', kind: 'certificado_medico', title: 'Certificado', area: 'convivencia', confidentiality: 'normal', cert_dates: { inicio: '2026-05-04', termino: '2026-05-05', dias_habiles: 2 }, ...data } });
    expect(guardar(DOC, [cert()])).toBe('FORBIDDEN');
    expect(guardar(CONV, [cert({ kind: 'documento' })])).toBe('VALIDATION_ERROR');
    expect(guardar(CONV, [cert({ cert_dates: { inicio: '2026-05-05', termino: '2026-05-04' } })])).toBe('VALIDATION_ERROR');
    expect(guardar(CONV, [cert({ cert_dates: { inicio: '2026-13-05', termino: '2026-05-04' } })])).toBe('VALIDATION_ERROR');
    expect(guardar(CONV, [{ ...cert({ cert_dates: { dias_habiles: 3 } }), id: 'ev_c0' }])).toBe('OK');
    expect(certificados([{ id: 'ev_x', rev: 1, kind: 'certificado_medico', student_id: 'stu_1', cert_dates: { dias_habiles: 3 } }], [], ANIO, [])[0]!.estado).toBe('solo_dias');
    expect(guardar(CONV, [cert()])).toBe('OK');
    const c = rows(CONV, 'evidences').find((x) => x.id === 'ev_c1');
    expect(c).toMatchObject({ confidentiality: 'area' });
    expect(rows(DOC, 'evidences')).toEqual([]);
    expect(rows(UTP, 'evidences')[0]).toMatchObject({ restricted: true });
    expect(certificados([c!], [], ANIO, [])[0]!.estado).toBe('por_asignar');
    const { id, rev, ...data } = c!;
    expect(guardar(CONV, [{ table: 'evidences', op: 'upsert', id, expectedRev: rev, data: { ...data, scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', course_id: 'crs_1a' } }])).toBe('OK');
    const cert2 = certificados(rows(CONV, 'evidences').filter((x) => x.id === 'ev_c1'), [mes('stu_1', '2026-05', { '04': { st: 'J' } })], ANIO, [])[0]!;
    expect(cert2).toMatchObject({ estado: 'por_aplicar', pendientes: ['2026-05-05'] });
  });
});
