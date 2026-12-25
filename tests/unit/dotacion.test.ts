import { beforeEach, describe, expect, it } from 'vitest';
import { normTable6535 } from '../../backends/api-core/src/dotacion_rules';
import { coreService } from '../../backends/api-core/src/service';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import type { HeadlessRecord } from '../../backends/shared/sheets_engine';
import type { GoogleTokenInfo } from '../../backends/shared/types';
import { bootstrapService, createSimEnv, FakeMail, TEST_SECRET, type SimEnv } from './simulator';

let env: SimEnv;
const noTokenInfo: GoogleTokenInfo = { fetch: () => ({}) };

function session(sub: string, role: Role, courses: string[] = []): SessionInput {
  return { sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0 };
}
const ADMIN = session('usr_admin', 'admin');
const UTP = session('usr_utp', 'directivo_utp');
const DOC = session('usr_doc', 'docente', ['crs_1a']);
const CONV = session('usr_conv', 'convivencia');

function post(user: SessionInput, action: string, payload: Record<string, unknown>) {
  const token = signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  const r = createRouter({ service: 'API_CORE', version: 'test', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...coreService({ tokenInfo: () => noTokenInfo, drive: () => env.drive, mail: () => new FakeMail() }) });
  return r.handlePost(JSON.stringify({ action, token, payload }));
}
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
function rows(user: SessionInput, table: string): HeadlessRecord[] {
  const res = post(user, 'sync', { tables: [table] }) as ApiSuccess;
  return (res.data as { changes: Record<string, { upserts: HeadlessRecord[] }> }).changes[table]?.upserts ?? [];
}

const teacher = (id: string, data: Record<string, unknown> = {}, expectedRev = 0) => ({
  table: 'staffing_teachers',
  op: 'upsert',
  id,
  expectedRev,
  data: { anio: 2027, nombre: 'Docente Prueba', depto: 'Lenguaje', ciclo: 'Media', horas: { sr_tit: 30, sep_cta: 6 }, ...data },
});
const assignment = (id: string, data: Record<string, unknown> = {}) => ({
  table: 'staffing_assignments',
  op: 'upsert',
  id,
  expectedRev: 0,
  data: { anio: 2027, docente_id: 'stt_a', asignatura: 'len', tipo: 'SR', horas: 6, cursos: ['1MA'], ...data },
});

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE');
});

describe('API_CORE · planificación de dotación', () => {
  it('solo admin y UTP (core.dotacion) la leen y la editan', () => {
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_a')] }))).toBe('OK');
    expect(rows(ADMIN, 'staffing_teachers')).toHaveLength(1);
    for (const u of [DOC, CONV]) {
      expect(code(post(u, 'sync', { tables: ['staffing_teachers'] }))).toBe('FORBIDDEN');
      expect(code(post(u, 'mutate', { ops: [teacher('stt_b')] }))).toBe('FORBIDDEN');
    }
  });

  it('normaliza el docente: horas por tipo, sin campos desconocidos (p. ej. RUT)', () => {
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_a', { rut: '1-9', horas: { sr_tit: '30', sr_cta: '2,5', pie_tit: 4 }, vacante: 'si', nombre: '  Docente Prueba ' })] }))).toBe('OK');
    const [r] = rows(UTP, 'staffing_teachers');
    expect(r).toMatchObject({ anio: 2027, nombre: 'Docente Prueba', vacante: false, horas: { sr_tit: 30, sr_cta: 2.5, sep_tit: 0, sep_cta: 0, pie_tit: 4, pie_cta: 0 }, contrato_anterior: null });
    expect(r).not.toHaveProperty('rut');
    // Sobre 44 h en total se acepta (casos reales de la planilla); la interfaz lo advierte.
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_b', { horas: { sr_tit: 25, sr_cta: 13, sep_tit: 10 } })] }))).toBe('OK');
  });

  it('rechaza docentes inválidos: sin nombre, horas fuera de rango o contrato total sobre 60 h', () => {
    for (const bad of [{ nombre: '' }, { horas: { sr_tit: -1 } }, { horas: { sr_tit: 45 } }, { horas: { sr_tit: 30, sep_tit: 20, pie_tit: 11 } }, { anio: 1999 }, { user_id: 'otro_1' }, { jef_hist: { abc: '1° A' } }]) {
      expect(code(post(UTP, 'mutate', { ops: [teacher('stt_x', bad)] }))).toBe('VALIDATION_ERROR');
    }
  });

  it('las asignaciones exigen un docente existente del mismo año (o ninguno)', () => {
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_a'), assignment('sta_1', { cursos: ['1MA', '1MA', '1MB'], horas: '4,5' })] }))).toBe('OK');
    expect(rows(UTP, 'staffing_assignments')[0]).toMatchObject({ docente_id: 'stt_a', cursos: ['1MA', '1MB'], horas: 4.5, tipo: 'SR', franja: '', horas_franja: null });
    expect(code(post(UTP, 'mutate', { ops: [assignment('sta_2', { docente_id: '' })] }))).toBe('OK');
    expect(code(post(UTP, 'mutate', { ops: [assignment('sta_3', { docente_id: 'stt_otro' })] }))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_b', { anio: 2026 }), assignment('sta_4', { docente_id: 'stt_b' })] }))).toBe('VALIDATION_ERROR');
    for (const bad of [{ tipo: 'XX' }, { cursos: [] }, { cursos: ['1 MA'] }, { asignatura: 'Lenguaje' }, { horas: 50 }]) {
      expect(code(post(UTP, 'mutate', { ops: [assignment('sta_x', bad)] }))).toBe('VALIDATION_ERROR');
    }
  });

  it('configuración por año: id stc_<año>, tabla 65/35 y cursos validados', () => {
    const cfg = (id: string, data: Record<string, unknown>) => ({ table: 'staffing_config', op: 'upsert', id, expectedRev: 0, data: { anio: 2027, ...data } });
    expect(code(post(UTP, 'mutate', { ops: [cfg('stc_2027', { tabla6535: { 44: 38, '30': 26 }, cursos: [{ id: '1MA', nombre: '1° Medio A', ciclo: 'Media', horas_plan: 42 }] })] }))).toBe('OK');
    expect(rows(UTP, 'staffing_config')[0]).toMatchObject({ tabla6535: { 30: 26, 44: 38 }, cursos: [{ id: '1MA', nombre: '1° Medio A', orden: 1, horas_plan: 42 }] });
    expect(code(post(UTP, 'mutate', { ops: [cfg('stc_2026', {})] }))).toBe('VALIDATION_ERROR');
    expect(code(post(UTP, 'mutate', { ops: [cfg('stc_2027', { cursos: [{ id: '1MA', nombre: 'A' }, { id: '1MA', nombre: 'B' }] })] }))).toBe('VALIDATION_ERROR');
    expect(() => normTable6535({ 10: 40 })).toThrow();
    expect(() => normTable6535({ 0: 1 })).toThrow();
  });

  it('configuración de Mantenimiento: jornadas, sedes, espacios, asignaturas y PIE validados', () => {
    const base = {
      anio: 2027,
      cursos: [{ id: '1BA', nombre: '1° Básico A', ciclo: 'Primer ciclo', jornada: 'jec', horas_plan: 38, sala: 's1', jefe: 'stt_a' }],
      jornadas: [{ id: 'jec', nombre: 'JEC', periodos: [['08:00', '08:45'], ['08:45', '09:30']] }],
      sedes: [{ id: 'matriz', nombre: 'Sede Matriz', traslado: 15 }],
      espacios: [{ id: 's1', nombre: 'Sala 1', sede: 'matriz', tipo: 'aula', capacidad: 1 }, { id: 'gim', nombre: 'Gimnasio', sede: 'matriz', tipo: 'gimnasio', capacidad: 2, reservable: true }],
      asignaturas: [{ id: 'len', nombre: 'Lenguaje y Comunicación', corto: 'Lenguaje', sala: 'aula', bloque: 2 }],
      pie: { cursos: { '1BA': { activo: true, jec: true, neet: 5, neep: 1, rut: 'x' }, OTRO: { neet: 1 } }, coord: { docente: 'stt_a', horas: 44 } },
      pie_reglas: { base_jec: 10 },
      extra: 'se descarta',
    };
    const op = (data: Record<string, unknown>, expectedRev = 0) => ({ table: 'staffing_config', op: 'upsert', id: 'stc_2027', expectedRev, data });
    expect(code(post(UTP, 'mutate', { ops: [op(base)] }))).toBe('OK');
    const [r] = rows(UTP, 'staffing_config');
    expect(r).toMatchObject({
      cursos: [{ id: '1BA', jornada: 'jec', sala: 's1', jefe: 'stt_a' }],
      jornadas: [{ id: 'jec', orden: 1, periodos: [['08:00', '08:45'], ['08:45', '09:30']] }],
      espacios: [{ id: 's1', reservable: false }, { id: 'gim', capacidad: 2, reservable: true }],
      asignaturas: [{ id: 'len', bloque: 2 }],
      pie: { cursos: { '1BA': { activo: true, jec: true, neet: 5, neep: 1, base: null, h_neet: null } }, coord: { docente: 'stt_a', horas: 44 } },
      pie_reglas: { base_jec: 10, base_sin_jec: 7, por_neep: 3, neet_jec: 8, neet_sin_jec: 6 },
    });
    expect(r).not.toHaveProperty('extra');
    expect((r!.pie as { cursos: Record<string, unknown> }).cursos).not.toHaveProperty('OTRO');
    expect((r!.pie as { cursos: Record<string, Record<string, unknown>> }).cursos['1BA']).not.toHaveProperty('rut');
    // Sin la revisión vigente: conflicto.
    expect(code(post(UTP, 'mutate', { ops: [op(base)] }))).toBe('CONFLICT');
    for (const bad of [
      { jornadas: [{ id: 'j', nombre: 'J', periodos: [['09:00', '08:00']] }] },
      { jornadas: [{ id: 'j', nombre: 'J', periodos: [['8:00', '08:45']] }] },
      { espacios: [{ id: 's1', nombre: 'Sala', sede: 'otra' }] },
      { espacios: [{ id: 's1', nombre: 'Sala', tipo: 'piscina' }] },
      { asignaturas: [{ id: 'Lenguaje', nombre: 'L' }] },
      { asignaturas: [{ id: 'len', nombre: 'L', bloque: 5 }] },
      { cursos: [{ id: '1BA', nombre: 'A', jefe: 'usr_x' }] },
      { pie: { cursos: { '1BA': { neet: 99 } } } },
      { pie: { coord: { docente: 'x' } } },
    ]) {
      expect(code(post(UTP, 'mutate', { ops: [op({ ...base, ...bad }, r!.rev)] }))).toBe('VALIDATION_ERROR');
    }
  });

  it('el docente conserva su código de la dotación', () => {
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_a', { codigo: 'PRUEBA-D' })] }))).toBe('OK');
    expect(rows(UTP, 'staffing_teachers')[0]).toMatchObject({ codigo: 'PRUEBA-D' });
  });

  it('0.9.0: actividades no lectivas, establecimiento, FET y bloques sin clases en la configuración', () => {
    const op = (data: Record<string, unknown>, expectedRev = 0) => ({ table: 'staffing_config', op: 'upsert', id: 'stc_2027', expectedRev, data: { anio: 2027, cursos: [{ id: '1BA', nombre: '1° Básico A', sin_clases: ['0-7', '0-7', '4-6'] }], ...data } });
    const actividad = { id: 'consejo', titulo: 'Consejo de profesores', tipo: 'consejo', dias: [2, 2], ini: '15:15', fin: '16:45', destino: 'todos', docentes: ['stt_a'] };
    expect(code(post(UTP, 'mutate', { ops: [op({ actividades: [actividad], establecimiento: { nombre: 'Colegio Ejemplo', recreo_min: '4,737', base_no_lectivas: 'total' }, fet: { ventanas: '6', bloques_dia: 8 } })] }))).toBe('OK');
    const [r] = rows(UTP, 'staffing_config');
    expect(r).toMatchObject({
      cursos: [{ id: '1BA', sin_clases: ['0-7', '4-6'] }],
      actividades: [{ id: 'consejo', dias: [2], ini: '15:15', fin: '16:45', destino: 'todos', docentes: [] }],
      establecimiento: { nombre: 'Colegio Ejemplo', recreo_min: 4.737, prep_pct: 40, base_no_lectivas: 'total' },
      fet: { ventanas: 6, bloques_dia: 8, repartir: 95, cambios_sede: null, cursos_sin_ventanas: true, salas: true },
    });
    for (const bad of [
      { actividades: [{ ...actividad, dias: [] }] },
      { actividades: [{ ...actividad, dias: [5] }] },
      { actividades: [{ ...actividad, fin: '15:00' }] },
      { actividades: [{ ...actividad, destino: 'nadie' }] },
      { actividades: [{ ...actividad, destino: 'lista', docentes: ['usr_x'] }] },
      { establecimiento: { base_no_lectivas: 'sep' } },
      { establecimiento: { prep_pct: 120 } },
      { fet: { repartir: 101 } },
      { cursos: [{ id: '1BA', nombre: 'A', sin_clases: ['5-1'] }] },
    ]) {
      expect(code(post(UTP, 'mutate', { ops: [op(bad, r!.rev)] }))).toBe('VALIDATION_ERROR');
    }
  });

  it('0.9.0: bloques no lectivos, «no disponible» y condiciones FET del docente', () => {
    const extra = { bloques: [{ id: 'b1', dia: 0, ini: '13:30', fin: '14:00', tipo: 'COLACION', titulo: 'Colación' }], no_disponible: [{ dia: 4, ini: '14:00', fin: '19:00', motivo: 'Otro colegio' }], fet: { dias_max: '4', ventanas: 2 } };
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_a', extra)] }))).toBe('OK');
    expect(rows(UTP, 'staffing_teachers')[0]).toMatchObject({ ...extra, fet: { dias_max: 4, bloques_dia: null, ventanas: 2 } });
    for (const bad of [{ bloques: [{ id: 'b1', dia: 0, ini: '14:00', fin: '13:00' }] }, { bloques: [{ id: 'b1', dia: 0, ini: '13:00', fin: '14:00', tipo: 'X' }] }, { no_disponible: [{ dia: 7, ini: '08:00', fin: '09:00' }] }, { fet: { dias_max: 6 } }]) {
      expect(code(post(UTP, 'mutate', { ops: [teacher('stt_x', bad)] }))).toBe('VALIDATION_ERROR');
    }
  });

  it('0.9.0: bloques de horario por curso (staffing_sessions), solo con core.dotacion', () => {
    const ses = (id: string, data: Record<string, unknown>) => ({ table: 'staffing_sessions', op: 'upsert', id, expectedRev: 0, data: { anio: 2027, unidad: 'A:sta_len', dia: 1, p: 2, len: 2, ...data } });
    expect(code(post(UTP, 'mutate', { ops: [ses('sts_1', { fijo: 'si' }), ses('sts_2', { unidad: 'F:Electivo 1', len: undefined })] }))).toBe('OK');
    expect(rows(ADMIN, 'staffing_sessions').map((r) => [r.unidad, r.dia, r.p, r.len, r.fijo])).toEqual([
      ['A:sta_len', 1, 2, 2, false],
      ['F:Electivo 1', 1, 2, 1, false],
    ]);
    for (const bad of [{ unidad: 'sta_len' }, { unidad: 'A:otro' }, { dia: 5 }, { p: -1 }, { len: 5 }, { anio: 1990 }]) {
      expect(code(post(UTP, 'mutate', { ops: [ses('sts_x', bad)] }))).toBe('VALIDATION_ERROR');
    }
    expect(code(post(DOC, 'mutate', { ops: [ses('sts_3', {})] }))).toBe('FORBIDDEN');
    expect(code(post(DOC, 'sync', { tables: ['staffing_sessions'] }))).toBe('FORBIDDEN');
  });
});

describe('API_CORE · borrar un año de dotación y restaurar su respaldo', () => {
  const TABLES = ['staffing_config', 'staffing_teachers', 'staffing_assignments', 'staffing_sessions'] as const;
  const SYSTEM = ['rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v'];
  const content = (r: HeadlessRecord) => Object.fromEntries(Object.entries(r).filter(([k]) => !SYSTEM.includes(k)));
  const snapshot = () => Object.fromEntries(TABLES.map((t) => [t, rows(UTP, t).map(content)])) as Record<(typeof TABLES)[number], Record<string, unknown>[]>;
  const importar = (user: SessionInput, table: string, records: unknown[], extra: Record<string, unknown> = {}) => post(user, 'admin.importBatch', { table, records, ...extra });
  const applied = (r: unknown) => (r as ApiSuccess).data as { applied: number; unchanged: number; revived: number };

  /** Lo mismo que «Borrar todo»: elimina las filas y reinicia la configuración, siempre con el `rev` vigente. */
  function borrarAnio() {
    for (const table of ['staffing_sessions', 'staffing_assignments', 'staffing_teachers'])
      expect(code(post(UTP, 'mutate', { ops: rows(UTP, table).map((r) => ({ table, op: 'delete', id: r.id, expectedRev: r.rev })) }))).toBe('OK');
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'staffing_config', op: 'upsert', id: 'stc_2027', expectedRev: rows(UTP, 'staffing_config')[0]!.rev, data: { anio: 2027 } }] }))).toBe('OK');
  }

  beforeEach(() => {
    const cfg = { anio: 2027, cursos: [{ id: '1MA', nombre: '1° Medio A', ciclo: 'Media', orden: 1, jornada: 'manana', horas_plan: 42 }], actividades: [{ id: 'a1', titulo: 'Consejo', tipo: 'consejo', dias: [2], ini: '15:15', fin: '16:45', destino: 'todos' }] };
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'staffing_config', op: 'upsert', id: 'stc_2027', expectedRev: 0, data: cfg }, teacher('stt_a'), teacher('stt_b')] }))).toBe('OK');
    expect(code(post(UTP, 'mutate', { ops: [assignment('sta_1')] }))).toBe('OK');
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'staffing_sessions', op: 'upsert', id: 'sts_1', expectedRev: 0, data: { anio: 2027, unidad: 'A:sta_1', dia: 0, p: 0, len: 2 } }] }))).toBe('OK');
  });

  it('después de borrar el año se puede volver a configurar', () => {
    borrarAnio();
    for (const t of TABLES.slice(1)) expect(rows(UTP, t)).toEqual([]);
    const cfg = rows(UTP, 'staffing_config')[0]!;
    expect(cfg).toMatchObject({ id: 'stc_2027', cursos: [], actividades: [] });
    const op = (expectedRev: number) => ({ table: 'staffing_config', op: 'upsert', id: 'stc_2027', expectedRev, data: { anio: 2027, cursos: [{ id: '2MA', nombre: '2° Medio A' }] } });
    expect(code(post(UTP, 'mutate', { ops: [op(0)] }))).toBe('CONFLICT');
    expect(code(post(UTP, 'mutate', { ops: [op(cfg.rev)] }))).toBe('OK');
    expect(rows(UTP, 'staffing_config')[0]!.cursos).toHaveLength(1);
  });

  it('la configuración del año no se puede eliminar (su id es fijo)', () => {
    const cfg = rows(UTP, 'staffing_config')[0]!;
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'staffing_config', op: 'delete', id: cfg.id, expectedRev: cfg.rev }] }))).toBe('VALIDATION_ERROR');
    expect(rows(UTP, 'staffing_config')).toHaveLength(1);
  });

  it('respaldar, borrar y restaurar devuelve configuración, docentes, asignaciones y sesiones', () => {
    const respaldo = snapshot();
    borrarAnio();
    expect(snapshot()).not.toEqual(respaldo);
    for (const t of TABLES) expect(applied(importar(UTP, t, respaldo[t], { revive: true }))).toMatchObject({ applied: respaldo[t].length, revived: t === 'staffing_config' ? 0 : respaldo[t].length });
    expect(snapshot()).toEqual(respaldo);
    // Repetir la restauración no cambia nada (reintento tras un corte).
    for (const t of TABLES) expect(applied(importar(UTP, t, respaldo[t], { revive: true }))).toMatchObject({ applied: 0, unchanged: respaldo[t].length });
    // Lo restaurado sigue con control de versión: `rev` nuevo, y un `rev` viejo da 409.
    const t = rows(UTP, 'staffing_teachers').find((r) => r.id === 'stt_a')!;
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_a', {}, 1)] }))).toBe('CONFLICT');
    expect(code(post(UTP, 'mutate', { ops: [teacher('stt_a', { obs: 'ok' }, t.rev)] }))).toBe('OK');
  });

  it('un lote mezcla vigentes, borrados y nuevos', () => {
    const respaldo = snapshot();
    const b = rows(UTP, 'staffing_teachers').find((r) => r.id === 'stt_b')!;
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'staffing_teachers', op: 'delete', id: 'stt_b', expectedRev: b.rev }] }))).toBe('OK');
    const lote = [...respaldo.staffing_teachers, { ...respaldo.staffing_teachers[0]!, id: 'stt_c' }];
    expect(applied(importar(UTP, 'staffing_teachers', lote, { revive: true }))).toMatchObject({ applied: 2, unchanged: 1, revived: 1 });
    expect(rows(UTP, 'staffing_teachers').map((r) => r.id).sort()).toEqual(['stt_a', 'stt_b', 'stt_c']);
  });

  it('la importación normal sigue sin recuperar borrados, y `revive` solo vale para la dotación', () => {
    const respaldo = snapshot();
    borrarAnio();
    for (const extra of [{}, { revive: false }, { revive: 'true' }]) expect(code(importar(UTP, 'staffing_teachers', respaldo.staffing_teachers, extra))).toBe('CONFLICT');
    expect(rows(UTP, 'staffing_teachers')).toEqual([]);
    expect(code(importar(ADMIN, 'students', [{ id: 'stu_1' }], { revive: true }))).toBe('VALIDATION_ERROR');
    expect(code(importar(ADMIN, 'students', [{ id: 'stu_1' }]))).toBe('OK');
  });

  it('sin core.dotacion no se puede borrar ni restaurar', () => {
    const respaldo = snapshot();
    const t = rows(UTP, 'staffing_teachers')[0]!;
    for (const u of [DOC, CONV]) expect(code(post(u, 'mutate', { ops: [{ table: 'staffing_teachers', op: 'delete', id: t.id, expectedRev: t.rev }] }))).toBe('FORBIDDEN');
    borrarAnio();
    for (const u of [DOC, CONV]) for (const table of TABLES) expect(code(importar(u, table, respaldo[table], { revive: true }))).toBe('FORBIDDEN');
    expect(rows(UTP, 'staffing_teachers')).toEqual([]);
  });
});
