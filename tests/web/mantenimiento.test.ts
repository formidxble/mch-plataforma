import { describe, expect, it } from 'vitest';
import type { Rec } from '../../apps/web/src/lib/sync';
import {
  addPeriod,
  asignacionTabs,
  assignedHours,
  cicloGrid,
  configData,
  courseCapacity,
  courseUnitHours,
  DEFAULT_COORD_HORAS,
  diagnostics,
  distributeElectives,
  editPeriod,
  franjaGroups,
  FRANJAS_TAB,
  jefeCurso,
  jornadaRows,
  loadLists,
  multiWithoutFranja,
  parsePeriods,
  pieLoads,
  pieRow,
  pieTotals,
  pieWithoutJec,
  planConfig,
  proposeUserLinks,
  scheduleUnits,
  shortId,
  subjectSummary,
  suggestedSteps,
  tablaOf,
  summarizeCourses,
  teacherCodes,
  type PlanConfig,
} from '../../apps/web/src/lib/mantenimiento';

const rec = (id: string, data: Record<string, unknown> = {}): Rec => ({ id, rev: 1, ...data });
const curso = (id: string, nombre: string, ciclo: string, orden: number, jornada = 'jec', extra: Record<string, unknown> = {}) => ({ id, nombre, ciclo, orden, jornada, horas_plan: 38, ...extra });
const asig = (id: string, asignatura: string, docente: string, horas: number, cursos: string[], extra: Record<string, unknown> = {}) =>
  rec(id, { anio: 2027, asignatura, docente_id: docente, horas, cursos, tipo: 'SR', ...extra });

function plan(extra: Record<string, unknown> = {}): PlanConfig {
  return planConfig(
    rec('stc_2027', {
      anio: 2027,
      cursos: [curso('1BA', '1° Básico A', 'Primer ciclo', 1), curso('5BA', '5° Básico A', 'Segundo ciclo', 2, 'tarde'), curso('3MA', '3° Medio A', 'Media', 3, 'manana'), curso('3MB', '3° Medio B', 'Media', 4, 'manana')],
      ...extra,
    }),
    2027,
  );
}

describe('configuración de Mantenimiento', () => {
  it('rellena jornadas, sede, espacios, asignaturas y reglas PIE por defecto sin tocar lo guardado', () => {
    const p = plan();
    expect(p.jornadas.map((j) => j.id)).toEqual(['jec', 'manana', 'tarde', 'parv']);
    expect(p.jornadas[0]!.periodos).toHaveLength(8);
    expect(p.sedes).toEqual([{ id: 'matriz', nombre: 'Sede Matriz', direccion: '', traslado: 15 }]);
    expect(p.espacios.filter((e) => e.tipo === 'aula')).toHaveLength(15);
    expect(p.espacios.every((e) => e.sede === 'matriz')).toBe(true);
    expect(p.asignaturas.find((a) => a.id === 'efi')).toMatchObject({ sala: 'gimnasio' });
    expect(p.asignaturas.find((a) => a.id === 'pie')?.bloque).toBe(0);
    expect(p.pie_reglas).toEqual({ base_jec: 10, base_sin_jec: 7, por_neep: 3, neet_jec: 8, neet_sin_jec: 6 });
    expect(p.pie.coord).toEqual({ docente: '', horas: DEFAULT_COORD_HORAS });
    expect(p.cursos[0]).toMatchObject({ sala: '', jefe: '' });

    const own = planConfig(rec('stc_2027', { sedes: [{ id: 'matriz', nombre: 'Casa central', traslado: 20 }], pie_reglas: { base_jec: 12 } }), 2027);
    expect(own.sedes[0]).toMatchObject({ nombre: 'Casa central', traslado: 20 });
    expect(own.pie_reglas.base_jec).toBe(12);
    expect(own.pie_reglas.base_sin_jec).toBe(7);
  });

  it('al guardar conserva los campos de otras pantallas y quita las columnas del motor', () => {
    const cfg = rec('stc_2027', { anio: 2027, otra_cosa: { a: 1 }, updated_at: 'x', deleted_at: '' });
    const data = configData(cfg, planConfig(cfg, 2027));
    expect(data).toMatchObject({ anio: 2027, otra_cosa: { a: 1 } });
    expect(data).not.toHaveProperty('id');
    expect(data).not.toHaveProperty('rev');
    expect(data).not.toHaveProperty('updated_at');
    expect(Object.keys(data)).toEqual(expect.arrayContaining(['jornadas', 'sedes', 'espacios', 'asignaturas', 'pie', 'pie_reglas']));
  });

  it('crea ids cortos válidos sin repetir', () => {
    let i = 0;
    const seq = [0, 0, 0.5];
    const id = shortId('sd', ['sd00000'], () => seq[i++]!);
    expect(id).toMatch(/^sd[a-z0-9]{5}$/);
    expect(id).not.toBe('sd00000');
  });
});

describe('nombres y cursos', () => {
  it('códigos de docente como en la dotación, distinguidos si se repiten', () => {
    const codes = teacherCodes([
      rec('t1', { nombre: 'PRUEBA SOTO PAULA ANDREA' }),
      rec('t2', { nombre: 'PRUEBA ROJAS PEDRO' }),
      rec('t3', { nombre: 'Bruno Ejemplo' }),
      rec('t4', { nombre: 'EJEMPLO CARLA', codigo: 'PROFE CARLA' }),
      rec('t5', { nombre: 'Vacante Lenguaje', vacante: true }),
    ]);
    expect(codes.get('t1')).toBe('PRUEBA-PA');
    expect(codes.get('t2')).toBe('PRUEBA-PE');
    expect(codes.get('t3')).toBe('EJEMPLO-B');
    expect(codes.get('t4')).toBe('PROFE CARLA');
    expect(codes.get('t5')).toBe('Vacante Lenguaje');
  });

  it('resume listas de cursos por nivel', () => {
    const cursos = [curso('3MA', '3° Medio A', 'Media', 1), curso('3MB', '3° Medio B', 'Media', 2), curso('4MA', '4° Medio A', 'Media', 3), curso('PK', 'Prekínder', 'Párvulos', 0)];
    expect(summarizeCourses(['4MA', '3MB', '3MA'], cursos)).toBe('3° Medio AB · 4° Medio A');
    expect(summarizeCourses(['PK', '3MA'], cursos)).toBe('Prekínder · 3° Medio A');
  });

  it('el profesor/a jefe es quien hace Orientación; si nadie, el indicado a mano', () => {
    const c = { id: '1BA', jefe: 'stt_b' };
    expect(jefeCurso(c, [asig('a1', 'ori', 'stt_a', 1, ['1BA'])])).toBe('stt_a');
    expect(jefeCurso(c, [asig('a1', 'ori', '', 1, ['1BA'])])).toBe('stt_b');
  });
});

describe('bloques de horas', () => {
  const per: [string, string][] = [
    ['08:00', '08:45'],
    ['08:45', '09:30'],
    ['09:45', '10:30'],
    ['13:00', '13:45'],
  ];

  it('deduce recreos y colación de los espacios entre bloques', () => {
    const rows = jornadaRows([...per.slice(0, 3), ['10:30', '11:15'], ['11:45', '12:30']]);
    const pausas = rows.filter((r) => r.kind === 'pausa');
    expect(pausas).toEqual([
      { kind: 'pausa', label: 'Recreo', min: 15, desde: '09:30', hasta: '09:45' },
      { kind: 'pausa', label: 'Colación / almuerzo', min: 30, desde: '11:15', hasta: '11:45' },
    ]);
    expect(rows.filter((r) => r.kind === 'bloque')).toHaveLength(5);
  });

  it('agrega bloques seguidos o tras recreo con la duración del último', () => {
    expect(addPeriod(per).at(-1)).toEqual(['13:45', '14:30']);
    expect(addPeriod(per, 15).at(-1)).toEqual(['14:00', '14:45']);
    expect(addPeriod([])).toEqual([['08:00', '08:45']]);
  });

  it('edita un bloque y rechaza un término anterior al inicio', () => {
    expect(editPeriod(per, 1, 1, '09:40')![1]).toEqual(['08:45', '09:40']);
    expect(editPeriod(per, 1, 1, '08:30')).toBeNull();
    expect(editPeriod(per, 9, 0, '08:00')).toBeNull();
  });

  it('lee bloques escritos como texto', () => {
    expect(parsePeriods('8:45-9:30\n08:00 - 08:45\nbasura\n10:00 a 09:00')).toEqual([
      ['08:00', '08:45'],
      ['08:45', '09:30'],
    ]);
  });

  it('la capacidad semanal es bloques de la jornada × 5', () => {
    const p = plan();
    expect(courseCapacity(p, p.cursos[0]!)).toBe(40);
    expect(courseCapacity(p, p.cursos[1]!)).toBe(35);
  });
});

describe('unidades de horario y resumen', () => {
  const p = plan();
  const assignments = [
    asig('a1', 'len', 'stt_a', 8, ['1BA']),
    asig('a2', 'ori', 'stt_a', 1, ['1BA']),
    asig('a3', 'pie', 'stt_p', 8, ['1BA'], { tipo: 'PIE' }),
    asig('a4', 'mat', 'stt_b', 40, ['5BA']),
    asig('e1', 'ele', 'stt_c', 6, ['3MA', '3MB'], { franja: 'Electivo 1' }),
    asig('e2', 'ele', 'stt_d', 6, ['3MA', '3MB'], { franja: 'Electivo 1' }),
    asig('e3', 'ele', '', 6, ['3MA', '3MB']),
  ];
  const units = scheduleUnits(assignments, p.asignaturas);

  it('una franja es una sola unidad; el apoyo PIE no ocupa bloques', () => {
    expect(units.map((u) => u.key).sort()).toEqual(['A:a1', 'A:a2', 'A:a4', 'A:e3', 'F:Electivo 1']);
    const f = units.find((u) => u.franja === 'Electivo 1')!;
    expect(f).toMatchObject({ horas: 6, cursos: ['3MA', '3MB'], docentes: ['stt_c', 'stt_d'] });
    expect(courseUnitHours(units, '1BA')).toBe(9);
    expect(courseUnitHours(units, '3MA')).toBe(12);
  });

  it('horas asignadas no suman dos veces una franja compartida', () => {
    expect(assignedHours(assignments)).toBe(8 + 1 + 8 + 40 + 6);
  });

  it('horas por asignatura y ciclo con las horas sin docente', () => {
    const s = subjectSummary(assignments, p, new Map());
    expect(s.ciclos).toEqual(['Primer ciclo', 'Segundo ciclo', 'Media']);
    expect(s.rows.find((r) => r.asignatura === 'ele')).toMatchObject({ horas: 18, sinDocente: 6, porCiclo: { Media: 18 } });
  });

  it('diagnóstico: horas que no caben, sin docente, sin jefe y sin sala', () => {
    const teachers = [rec('stt_a', { nombre: 'Paula Prueba', horas: { sr_tit: 30 } }), rec('stt_b', { nombre: 'Bruno Ejemplo', horas: { sr_tit: 44 } })];
    const d = diagnostics(p, teachers, assignments, units);
    expect(d.find((x) => x.txt.startsWith('5° Básico A: 40 h por ubicar'))).toMatchObject({ nivel: 'proto' });
    expect(d.some((x) => x.nivel === 'warn' && x.txt.startsWith('Sin docente: 3° Medio A, 3° Medio B · Electivo'))).toBe(true);
    expect(d.some((x) => x.txt === 'Bruno Ejemplo: 40 h de aula superan el máximo de 38 h para 44 h de contrato (65/35)')).toBe(true);
    expect(d.some((x) => x.txt === '5° Básico A: sin profesor/a jefe 2027')).toBe(true);
    expect(d.some((x) => x.txt === '1° Básico A: sin profesor/a jefe 2027')).toBe(false);
    expect(d.some((x) => x.txt === '1° Básico A: sin sala asignada')).toBe(true);
    expect(d.some((x) => x.txt.startsWith('Docente inexistente'))).toBe(true);
  });

  it('pasos sugeridos con su estado', () => {
    const steps = suggestedSteps(p, [], assignments, units);
    expect(steps).toHaveLength(8);
    expect(steps[0]).toMatchObject({ ok: true, path: '/admin/importar' });
    expect(steps[3]).toMatchObject({ ok: true, path: '/mantenimiento/asignacion' });
    expect(steps[5]!.ok).toBe(false);
  });

  it('docentes sobre el máximo y con horas disponibles', () => {
    const teachers = [rec('stt_a', { nombre: 'Paula Prueba', horas: { sr_tit: 30 } }), rec('stt_b', { nombre: 'Bruno Ejemplo', horas: { sr_tit: 44 } })];
    const l = loadLists(teachers, assignments, tablaOf(p));
    expect(l.sobre.map((r) => r.teacher.id)).toEqual(['stt_b']);
    expect(l.bajo.map((r) => r.teacher.id)).toEqual(['stt_a']);
  });

  it('hoja SR por ciclo y pestañas', () => {
    const g = cicloGrid('Primer ciclo', p, assignments, units);
    expect(g.cols.map((c) => c.id)).toEqual(['ori', 'len']);
    expect(g.total('1BA')).toBe(9);
    expect(g.cell('1BA', 'len').map((a) => a.id)).toEqual(['a1']);
    const m = cicloGrid('Media', p, assignments, units);
    expect(m.franjas('3MA')).toEqual(['Electivo 1']);
    expect(m.total('3MA')).toBe(12);
    expect(asignacionTabs(p)).toEqual({ tabs: ['Primer ciclo', 'Segundo ciclo', 'Media', FRANJAS_TAB], initial: 'Segundo ciclo' });
  });

  it('franjas: grupos, docentes repetidos y asignaciones de varios cursos sin franja', () => {
    const extra = [...assignments, asig('e4', 'ele', 'stt_c', 6, ['3MA'], { franja: 'Electivo 1' })];
    const g = franjaGroups(extra, scheduleUnits(extra, p.asignaturas));
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ nombre: 'Electivo 1', horas: [6], horasHorario: 6, repetidos: ['stt_c'] });
    expect(multiWithoutFranja(assignments).map((a) => a.id)).toEqual(['e3']);
  });
});

describe('reparto de electivos', () => {
  it('no repite docente en una franja y equilibra las franjas', () => {
    const items = [
      { id: 'x1', docente_id: 'd1', horas: 6 },
      { id: 'x2', docente_id: 'd1', horas: 6 },
      { id: 'x3', docente_id: 'd1', horas: 6 },
      { id: 'x4', docente_id: 'd2', horas: 6 },
      { id: 'x5', docente_id: 'd3', horas: 6 },
      { id: 'x6', docente_id: 'd4', horas: 6 },
    ];
    const out = distributeElectives(items, 3);
    const byFranja = new Map<string, string[]>();
    for (const it of items) byFranja.set(out.get(it.id)!, [...(byFranja.get(out.get(it.id)!) ?? []), it.docente_id]);
    expect([...byFranja.keys()].sort()).toEqual(['Electivo 1', 'Electivo 2', 'Electivo 3']);
    for (const docs of byFranja.values()) {
      expect(new Set(docs).size).toBe(docs.length);
      expect(docs).toHaveLength(2);
    }
  });

  it('abre otra franja si un docente tiene más electivos que franjas', () => {
    const out = distributeElectives(
      [
        { id: 'x1', docente_id: 'd1', horas: 6 },
        { id: 'x2', docente_id: 'd1', horas: 6 },
        { id: 'x3', docente_id: 'd1', horas: 6 },
      ],
      2,
    );
    expect(new Set(out.values()).size).toBe(3);
  });
});

describe('PIE (decreto 170)', () => {
  const p = plan({
    cursos: [curso('1BA', '1° Básico A', 'Primer ciclo', 1), curso('1BB', '1° Básico B', 'Primer ciclo', 2), curso('1MA', '1° Medio A', 'Media', 3, 'manana')],
    pie: { cursos: { '1BA': { neet: 5, neep: 1 }, '1MA': { neet: 4, neep: 5 } }, coord: { docente: 'stt_p', horas: 44 } },
  });

  it('horas por curso con JEC y sin JEC según la regla', () => {
    expect(pieRow(p.cursos[0]!, p, [])).toMatchObject({ jec: true, req: 13, ped: 11, crono: 8.25, contrato: 13, prof: 4.75 });
    expect(pieRow(p.cursos[1]!, p, [])).toMatchObject({ jec: true, req: 10, ped: 8, crono: 6, contrato: 9, prof: 4 });
    expect(pieRow(p.cursos[2]!, p, [])).toMatchObject({ jec: false, req: 22, ped: 21, crono: 15.75, contrato: 24, prof: 6.25 });
  });

  it('un curso sin PIE no suma y los valores de la planilla reemplazan la regla', () => {
    const q = { ...p, pie: { ...p.pie, cursos: { ...p.pie.cursos, '1BB': { activo: false }, '1BA': { neet: 5, neep: 1, base: 12 } } } };
    expect(pieRow(q.cursos[1]!, q, [])).toMatchObject({ req: 0, ped: 0, contrato: 0, prof: 0 });
    expect(pieRow(q.cursos[0]!, q, [])).toMatchObject({ base: 12, baseRegla: 10, req: 15 });
    expect(pieTotals(q, []).overrides).toBe(true);
  });

  it('totales con la coordinación y la comparación sin JEC', () => {
    const t = pieTotals(p, [asig('p1', 'pie', 'stt_p', 11, ['1BA'], { tipo: 'PIE' })]);
    expect(t).toMatchObject({ neet: 9, neep: 6, req: 45, ped: 40, contrato: 46, contratoTotal: 90, asignadas: 11, overrides: false });
    expect(pieWithoutJec(p, t)).toEqual({ cursos: 2, req: 6, ped: 4, contrato: 5 });
  });

  it('carga de docentes PIE con el contrato necesario', () => {
    const teachers = [rec('stt_p', { nombre: 'Paula Prueba', depto: 'PIE', horas: { pie_tit: 44, pie_cta: 13 } }), rec('stt_q', { nombre: 'Quique Prueba', depto: 'PIE' })];
    const loads = pieLoads(p, teachers, [asig('p1', 'pie', 'stt_p', 11, ['1BA']), asig('p2', 'pie', 'stt_p', 8, ['1BB'])]);
    expect(loads.map((l) => l.teacher.id)).toEqual(['stt_p', 'stt_q']);
    // 19 h de aula → 22 h de contrato (65/35) + 44 h de coordinación.
    expect(loads[0]).toMatchObject({ aula: 19, coordH: 44, necesario: 66, excede: false, dif: -9 });
    expect(loads[1]).toMatchObject({ aula: 0, necesario: 0 });
  });
});

describe('vincular docentes con cuentas', () => {
  it('propone solo coincidencias únicas por primer nombre y primer apellido', () => {
    const teachers = [rec('t1', { nombre: 'PRUEBA SOTO PAULA' }), rec('t2', { nombre: 'EJEMPLO BRUNO' }), rec('t3', { nombre: 'Ya Vinculada', user_id: 'u9' }), rec('t4', { nombre: 'ROJAS ANA' }), rec('t5', { nombre: 'ROJAS ANA MARIA' })];
    const users = [rec('u1', { nombres: 'Paula Andrea', apellidos: 'Prueba Soto' }), rec('u2', { nombres: 'Bruno', apellidos: 'Ejemplo', status: 'inactive' }), rec('u3', { nombres: 'Ana', apellidos: 'Rojas' }), rec('u9', { nombres: 'Ya', apellidos: 'Vinculada' })];
    expect(proposeUserLinks(teachers, users)).toEqual([{ teacherId: 't1', userId: 'u1' }]);
  });
});
