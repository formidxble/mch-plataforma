import { describe, expect, it } from 'vitest';
import { exportFet, fetGrid, importFet } from '../../apps/web/src/lib/fet';
import { DEFAULT_FET, type Actividad } from '../../apps/web/src/lib/horarioDocente';
import { calcularSinClases, choques, contiguous, courseCells, diffSesiones, disponibilidad, generarHorario, ocupacion, periodsOf, piecesOf, placedByUnit, planResultado, resumenEspacios, unitRooms, type Bloque, type HorarioCtx } from '../../apps/web/src/lib/horariosCurso';
import { planConfig, scheduleUnits } from '../../apps/web/src/lib/mantenimiento';
import type { Rec } from '../../apps/web/src/lib/sync';

const rec = (id: string, data: Record<string, unknown>): Rec => ({ id, rev: 1, ...data });
const cfg = (cursos: Record<string, unknown>[], extra: Record<string, unknown> = {}) => planConfig(rec('stc_2027', { anio: 2027, cursos, ...extra }), 2027);
const curso = (id: string, jornada = 'manana', extra: Record<string, unknown> = {}) => ({ id, nombre: `Curso ${id}`, ciclo: 'Media', orden: 1, jornada, sala: '', ...extra });
const asig = (id: string, asignatura: string, horas: number, cursos: string[], docente_id = '', extra: Record<string, unknown> = {}) => rec(id, { anio: 2027, asignatura, tipo: 'SR', horas, cursos, docente_id, ...extra });
const b = (id: string, unidad: string, dia: number, p: number, len = 1, fijo = false): Bloque => ({ id, rev: 1, unidad, dia, p, len, fijo });

function ctx(over: Partial<HorarioCtx> & { asignaciones?: Rec[] } = {}): HorarioCtx {
  const plan = over.plan ?? cfg([curso('1MA', 'manana', { sala: 's1' }), curso('1MB', 'manana', { sala: 's2' }), curso('5A', 'tarde', { sala: 's1' })]);
  const asignaciones = over.asignaciones ?? [asig('sta_len', 'len', 6, ['1MA'], 'stt_ana'), asig('sta_len_b', 'len', 6, ['1MB'], 'stt_ana'), asig('sta_mat', 'mat', 4, ['1MA'], 'stt_bruno'), asig('sta_tarde', 'len', 4, ['5A'], 'stt_ana')];
  return {
    plan,
    units: scheduleUnits(asignaciones, plan.asignaturas),
    sessions: [],
    teachers: [rec('stt_ana', { nombre: 'Ana Prueba' }), rec('stt_bruno', { nombre: 'Bruno Ejemplo' })],
    actividades: [],
    codes: new Map([['stt_ana', 'PRUEBA-A'], ['stt_bruno', 'EJEMPLO-B']]),
    fet: DEFAULT_FET,
    ...over,
  };
}
const unit = (c: HorarioCtx, key: string) => c.units.find((u) => u.key === key)!;

describe('Horarios por curso · disponibilidad', () => {
  it('jornada, recreos, bloques sin clases y mismo día', () => {
    const c = ctx({ sessions: [b('sts_1', 'A:sta_len', 0, 0, 2)] });
    const len = unit(c, 'A:sta_len');
    const per = periodsOf(c.plan, c.plan.cursos[0]);
    expect([contiguous(per, 0, 2), contiguous(per, 1, 2)]).toEqual([true, false]);
    expect(disponibilidad(len, 1, 0, 2, c).nivel).toBe('ok');
    expect(disponibilidad(len, 0, 2, 2, c).nivel).toBe('mismo');
    expect(disponibilidad(len, 1, 1, 2, c)).toEqual({ nivel: 'no', motivo: 'El bloque cruzaría un recreo.' });
    expect(disponibilidad(len, 1, 7, 2, c).motivo).toMatch(/fuera de la jornada/);
    expect(disponibilidad(len, 0, 0, 2, c, 'sts_1').nivel).toBe('ok');
    const sin = ctx({ plan: cfg([curso('1MA', 'manana', { sin_clases: ['4-1'] }), curso('1MB'), curso('5A', 'tarde')]) });
    expect(disponibilidad(unit(sin, 'A:sta_len'), 4, 0, 2, sin).motivo).toBe('Curso 1MA no tiene clases en ese bloque.');
    expect(disponibilidad(unit(sin, 'A:sta_len'), 4, 0, 1, sin).nivel).toBe('ok');
  });

  it('choques de curso, docente (también entre jornadas distintas), sala, no disponible y actividades', () => {
    const c = ctx({ sessions: [b('sts_1', 'A:sta_len', 0, 0, 2)] });
    expect(disponibilidad(unit(c, 'A:sta_mat'), 0, 1, 1, c).motivo).toBe('Curso 1MA ya tiene Lenguaje a esa hora.');
    expect(disponibilidad(unit(c, 'A:sta_len_b'), 0, 0, 1, c).motivo).toBe('PRUEBA-A ya tiene Lenguaje a esa hora (Curso 1MA).');
    // 13:45–14:30 en la mañana se topa con 14:00–14:45 de la tarde: mismo docente y misma sala.
    const t = ctx({ sessions: [b('sts_1', 'A:sta_len', 0, 7)] });
    expect(disponibilidad(unit(t, 'A:sta_tarde'), 0, 0, 1, t).motivo).toMatch(/^PRUEBA-A ya tiene Lenguaje/);
    expect(disponibilidad(unit(t, 'A:sta_tarde'), 0, 1, 1, t).nivel).toBe('ok');
    const sala = ctx({ asignaciones: [asig('sta_len', 'len', 6, ['1MA']), asig('sta_tarde', 'len', 4, ['5A'])], sessions: [b('sts_1', 'A:sta_len', 0, 7)] });
    expect(disponibilidad(unit(sala, 'A:sta_tarde'), 0, 0, 1, sala).motivo).toBe('Sala 1 está ocupada a esa hora (Lenguaje).');
    expect(disponibilidad(unit(sala, 'A:sta_tarde'), 0, 0, 1, { ...sala, fet: { ...DEFAULT_FET, salas: false } }).nivel).toBe('ok');
    const consejo: Actividad = { id: 'a1', titulo: 'Consejo', tipo: 'consejo', dias: [2], ini: '08:30', fin: '09:00', destino: 'todos', docentes: [] };
    const nd = ctx({ teachers: [rec('stt_ana', { nombre: 'Ana Prueba', no_disponible: [{ dia: 1, ini: '08:00', fin: '09:00', motivo: 'Otro colegio' }] })], actividades: [consejo] });
    expect(disponibilidad(unit(nd, 'A:sta_len'), 1, 0, 1, nd).motivo).toBe('PRUEBA-A no está disponible: Otro colegio.');
    expect(disponibilidad(unit(nd, 'A:sta_len'), 2, 0, 1, nd).motivo).toBe('PRUEBA-A tiene «Consejo» a esa hora.');
  });

  it('el gimnasio admite dos cursos a la vez, no tres', () => {
    const plan = cfg([curso('1MA'), curso('1MB'), curso('1MC')]);
    const c = ctx({ plan, asignaciones: ['1MA', '1MB', '1MC'].map((x) => asig(`sta_${x}`, 'efi', 2, [x])), sessions: [b('sts_1', 'A:sta_1MA', 0, 0), b('sts_2', 'A:sta_1MB', 0, 0)] });
    expect(unitRooms(c.units[0]!, plan)).toEqual(['gim']);
    expect(choques(c).size).toBe(0);
    expect(disponibilidad(unit(c, 'A:sta_1MC'), 0, 0, 1, c).motivo).toBe('Gimnasio está ocupada a esa hora (Ed. Física).');
  });

  it('choques de lo ya ubicado, y grilla con ambos bloques en la celda', () => {
    const c = ctx({ sessions: [b('sts_1', 'A:sta_len', 0, 0, 2), b('sts_2', 'A:sta_mat', 0, 1)] });
    expect([...choques(c).keys()].sort()).toEqual(['sts_1', 'sts_2']);
    const cells = courseCells(c.plan.cursos.find((x) => x.id === '1MA')!, c);
    expect(cells.get('0-0')!.map((x) => [x.s.id, x.first])).toEqual([['sts_1', true]]);
    expect(cells.get('0-1')!.map((x) => [x.s.id, x.first])).toEqual([['sts_1', false], ['sts_2', true]]);
  });
});

describe('Horarios por curso · generación', () => {
  it('reparte según el bloque preferido y lo que cabe entre recreos', () => {
    const c = ctx();
    expect(piecesOf(unit(c, 'A:sta_len'), c.plan, 5)).toEqual([2, 2, 1]);
    const tres = cfg([curso('1MA')], { asignaturas: [{ id: 'len', nombre: 'Lenguaje', corto: 'Lenguaje', sala: 'aula', bloque: 3 }] });
    // En la jornada de mañana hay cuatro bloques seguidos tras el segundo recreo.
    expect(piecesOf(scheduleUnits([asig('sta_len', 'len', 6, ['1MA'])], tres.asignaturas)[0]!, tres, 6)).toEqual([3, 3]);
  });

  it('completa sin choques, no mueve lo ubicado, reparte en días distintos y respeta límites del docente', () => {
    const c = ctx({ sessions: [b('sts_1', 'A:sta_len', 2, 0, 2, true)], teachers: [rec('stt_ana', { nombre: 'Ana', fet: { dias_max: 4, bloques_dia: 5 } }), rec('stt_bruno', { nombre: 'Bruno' })] });
    const g = generarHorario(c);
    expect(g.sinUbicar).toEqual([]);
    const sessions = [...c.sessions, ...g.nuevos.map((x, i) => b(`n${i}`, x.unidad, x.dia, x.p, x.len))];
    expect(choques({ ...c, sessions }).size).toBe(0);
    for (const u of c.units) expect(placedByUnit(sessions).get(u.key)).toBe(u.horas);
    expect(new Set(sessions.filter((x) => x.unidad === 'A:sta_len').map((x) => x.dia)).size).toBe(3);
    const ana = sessions.filter((x) => unit(c, x.unidad).docentes.includes('stt_ana'));
    expect(new Set(ana.map((x) => x.dia)).size).toBeLessThanOrEqual(4);
    for (let d = 0; d < 5; d++) expect(ana.filter((x) => x.dia === d).reduce((t, x) => t + x.len, 0)).toBeLessThanOrEqual(5);
  });

  it('informa lo que no cabe y puede limitarse a un curso', () => {
    const c = ctx({ asignaciones: [asig('sta_len', 'len', 44, ['1MA'], 'stt_ana'), asig('sta_mat', 'mat', 2, ['1MB'], 'stt_bruno')] });
    const g = generarHorario(c, ['1MA']);
    expect(new Set(g.nuevos.map((x) => x.unidad))).toEqual(new Set(['A:sta_len']));
    expect(g.sinUbicar).toEqual([{ unidad: 'A:sta_len', horas: 4 }]);
  });

  it('un colegio completo se genera sin choques en poco tiempo', () => {
    const cursos = Array.from({ length: 24 }, (_, i) => curso(`c${i}`, i < 16 ? 'manana' : 'tarde', { sala: `s${(i % 15) + 1}` }));
    const plan = cfg(cursos);
    const materias = ['len', 'mat', 'his', 'cie', 'ing', 'efi', 'art', 'mus', 'tec', 'rel', 'ori'];
    const horas = [6, 6, 4, 4, 3, 2, 2, 2, 1, 2, 1];
    const asignaciones = cursos.flatMap((c, i) => materias.map((m, k) => asig(`sta_${i}_${m}`, m, horas[k]!, [c.id], `stt_${m}_${i % 8}`)));
    const c = ctx({ plan, asignaciones, teachers: [...new Set(asignaciones.map((a) => String(a.docente_id)))].map((id) => rec(id, { nombre: id })) });
    const t0 = performance.now();
    const g = generarHorario(c);
    const ms = performance.now() - t0;
    const sessions = g.nuevos.map((x, i) => b(`n${i}`, x.unidad, x.dia, x.p, x.len));
    expect(choques({ ...c, sessions }).size).toBe(0);
    const total = c.units.reduce((t, u) => t + u.horas, 0);
    expect(g.nuevos.reduce((t, x) => t + x.len, 0) + g.sinUbicar.reduce((t, x) => t + x.horas, 0)).toBe(total);
    expect(g.sinUbicar.reduce((t, x) => t + x.horas, 0) / total).toBeLessThan(0.05);
    expect(ms).toBeLessThan(15_000);
  });

  it('«sin clases» marca los sobrantes desde el viernes y no toca lo ocupado', () => {
    const c = ctx({ asignaciones: [asig('sta_len', 'len', 37, ['1MA'])] });
    expect(calcularSinClases(c.plan.cursos[0]!, c.plan, c.units)).toEqual(['2-7', '3-7', '4-7']);
    expect(calcularSinClases(c.plan.cursos[0]!, c.plan, c.units, new Set(['4-7']))).toEqual(['1-7', '2-7', '3-7']);
  });

  it('la diferencia es mínima y repetirla no cambia nada', () => {
    const actual = [b('a', 'A:x', 0, 0, 2), b('b', 'A:x', 1, 0, 2), b('c', 'A:y', 2, 0)];
    const meta = [{ unidad: 'A:x', dia: 0, p: 0, len: 2 }, { unidad: 'A:x', dia: 3, p: 0, len: 2 }, { unidad: 'A:z', dia: 4, p: 0, len: 1 }];
    const d = diffSesiones(actual, meta);
    expect([d.borrar.map((x) => x.id), d.mover.map((x) => [x.de.id, x.a.dia]), d.crear]).toEqual([['c'], [['b', 3]], [meta[2]]]);
    expect(diffSesiones(meta.map((m, i) => ({ ...m, id: `${i}`, rev: 1, fijo: false })), meta)).toEqual({ borrar: [], mover: [], crear: [] });
  });
});

describe('Ocupación de espacios', () => {
  it('uso por día y cursos que la tienen como sala, con jornadas que la comparten', () => {
    const c = ctx({ sessions: [b('sts_1', 'A:sta_len', 0, 0, 2), b('sts_2', 'A:sta_tarde', 0, 1, 1)] });
    const s1 = resumenEspacios(c).find((x) => x.espacio.id === 's1')!;
    expect(s1).toMatchObject({ sede: 'Sede Matriz', cursos: ['Curso 1MA', 'Curso 5A'], porDia: [3, 0, 0, 0, 0], total: 3 });
    expect(ocupacion('s1', c).map((x) => [x.ini, x.fin, x.titulo, x.detalle])).toEqual([[480, 570, 'Curso 1MA', 'Lenguaje · PRUEBA-A'], [885, 930, 'Curso 5A', 'Lenguaje · PRUEBA-A']]);
  });
});

describe('FET', () => {
  /** Simula el resultado de FET: agrega a cada actividad libre su primer inicio posible, un día distinto cada vez. */
  const resolver = (xml: string, elegir: (id: string, inicios: { dia: string; hora: string }[]) => { dia: string; hora: string }) => {
    const nuevas = [...xml.matchAll(/<ConstraintActivityPreferredStartingTimes>([\s\S]*?)<\/ConstraintActivityPreferredStartingTimes>/g)].map((m) => {
      const id = /<Activity_Id>(\d+)</.exec(m[1]!)![1]!;
      const inicios = [...m[1]!.matchAll(/<Preferred_Starting_Day>(.*?)<\/Preferred_Starting_Day><Preferred_Starting_Hour>(.*?)</g)].map((x) => ({ dia: x[1]!, hora: x[2]! }));
      const e = elegir(id, inicios);
      return `<ConstraintActivityPreferredStartingTime>\n\t<Weight_Percentage>100</Weight_Percentage>\n\t<Activity_Id>${id}</Activity_Id>\n\t<Preferred_Day>${e.dia}</Preferred_Day>\n\t<Preferred_Hour>${e.hora}</Preferred_Hour>\n\t<Permanently_Locked>false</Permanently_Locked>\n</ConstraintActivityPreferredStartingTime>`;
    });
    return xml.replace('</Time_Constraints_List>', `${nuevas.join('\n')}</Time_Constraints_List>`);
  };

  it('la grilla usa las jornadas con clases', () => {
    const c = ctx();
    expect(fetGrid(c.plan, c.units)).toEqual({ ini: 480, fin: 1185, tramo: 15, n: 47, exacta: true });
    const parv = cfg([curso('NT', 'parv')]);
    expect(fetGrid(parv, [{ cursos: ['NT'] }])).toMatchObject({ tramo: 10, exacta: true });
  });

  it('exporta actividades, reglas y no disponibles; escapa el XML', () => {
    const plan = cfg([curso('1MA', 'manana', { sin_clases: ['4-7'] }), curso('1MB')]);
    const c = ctx({
      plan,
      asignaciones: [asig('sta_len', 'len', 5, ['1MA'], 'stt_ana'), asig('sta_efi', 'efi', 2, ['1MB'], 'stt_bruno')],
      sessions: [b('sts_1', 'A:sta_len', 0, 0, 2, true), b('sts_2', 'A:sta_efi', 0, 0, 2)],
      teachers: [rec('stt_ana', { nombre: 'Ana', fet: { ventanas: 2 }, no_disponible: [{ dia: 0, ini: '13:00', fin: '14:30', motivo: '' }] }), rec('stt_bruno', { nombre: 'Bruno' })],
    });
    const { xml, actividades, avisos } = exportFet(c, 'Colegio <A&B>');
    expect([actividades, avisos]).toEqual([4, []]);
    expect(xml).toContain('<Institution_Name>Colegio &lt;A&amp;B&gt;</Institution_Name>');
    expect(xml).toContain('<Teacher>PRUEBA-A</Teacher><Subject>Lenguaje y Comunicación</Subject><Students>1MA</Students><Duration>6</Duration><Total_Duration>15</Total_Duration><Id>1</Id><Activity_Group_Id>1</Activity_Group_Id><Active>true</Active><Comments>mch:A:sta_len</Comments>');
    // Solo el bloque fijado queda con hora obligada.
    expect(xml.match(/<ConstraintActivityPreferredStartingTime>/g)).toHaveLength(1);
    expect(xml).toContain('<Preferred_Day>Lunes</Preferred_Day><Preferred_Hour>08:00</Preferred_Hour><Permanently_Locked>true</Permanently_Locked>');
    expect(xml).toContain('<Teacher_Name>PRUEBA-A</Teacher_Name><Max_Gaps>6</Max_Gaps>');
    expect(xml).toContain('<Teacher_Name>EJEMPLO-B</Teacher_Name><Max_Gaps>18</Max_Gaps>');
    expect(xml).toContain('<Preferred_Room>Gimnasio · cupo 1</Preferred_Room><Preferred_Room>Gimnasio · cupo 2</Preferred_Room>');
    // 26 tramos de lunes a viernes: el curso no tiene los 2 recreos (2 tramos por día) ni el último bloque del viernes (3).
    const na = /<Students>1MA<\/Students><Number_of_Not_Available_Times>(\d+)</.exec(xml)![1];
    expect(Number(na)).toBe(2 * 5 + 3);
    // Cada número declarado coincide con lo que trae.
    for (const m of xml.matchAll(/<Number_of_(Not_Available|Preferred_Starting)_Times>(\d+)<\/Number_of_\1_Times>([\s\S]*?)<Active>/g)) expect(m[3]!.match(new RegExp(`<${m[1]}_Time>`, 'g'))?.length ?? 0).toBe(Number(m[2]));
  });

  it('trae el resultado de vuelta a los mismos bloques', () => {
    const c = ctx({ sessions: [b('sts_1', 'A:sta_mat', 4, 2, 2, true)] });
    const { xml, actividades } = exportFet(c, 'Colegio');
    const out = importFet(resolver(xml, (id, ini) => ini[(Number(id) * 7) % ini.length]!), c);
    expect(out.errores).toEqual([]);
    expect(out.bloques).toHaveLength(actividades);
    expect(out.bloques).toContainEqual({ unidad: 'A:sta_mat', dia: 4, p: 2, len: 2 });
    const horas = new Map<string, number>();
    for (const x of out.bloques) horas.set(x.unidad, (horas.get(x.unidad) ?? 0) + x.len);
    for (const u of c.units) expect(horas.get(u.key)).toBe(u.horas);
    for (const x of out.bloques) expect(contiguous(periodsOf(c.plan, c.plan.cursos.find((k) => k.id === unit(c, x.unidad).cursos[0])), x.p, x.len)).toBe(true);
  });

  it('aplica el resultado respetando los bloques fijados después de exportar', () => {
    const c = ctx();
    const n = (dia: number, p: number, len = 2, unidad = 'A:sta_len') => ({ unidad, dia, p, len });
    const res = [n(0, 0), n(1, 0), n(2, 0), n(3, 2, 2, 'A:sta_mat'), n(4, 2, 2, 'A:sta_mat')]; // Lenguaje 6 h, Matemática 4 h
    const mat = b('sts_m', 'A:sta_mat', 0, 4, 2);
    const otra = b('sts_o', 'A:sta_len_b', 0, 0, 2);

    // Fijado igual al resultado: no se duplica ni hay diferencias; lo suelto se reemplaza y lo ajeno no se toca.
    const igual = planResultado([b('sts_1', 'A:sta_len', 1, 0, 2, true), mat, otra], res, c.units);
    expect(igual).toEqual({ actual: [mat], meta: [res[0], res[2], res[3], res[4]], quedan: 5, diferencias: [] });

    // Fijado en otro lugar: sale un bloque del resultado, de preferencia el del mismo día, y no sobran horas.
    const lejos = planResultado([b('sts_1', 'A:sta_len', 1, 4, 2, true)], res, c.units);
    expect(lejos.meta.filter((x) => x.unidad === 'A:sta_len')).toEqual([res[0], res[2]]);
    expect(lejos.diferencias).toMatchObject([{ unit: { key: 'A:sta_len' }, omitidos: [res[1]], faltan: 0 }]);

    // Se cruza en parte: el bloque no se aplica y se avisa lo que queda por ubicar.
    const cruce = planResultado([b('sts_1', 'A:sta_len', 0, 1, 1, true)], res, c.units);
    expect(cruce.meta.filter((x) => x.unidad === 'A:sta_len')).toEqual([res[1], res[2]]);
    expect(cruce.diferencias).toMatchObject([{ omitidos: [res[0]], faltan: 1 }]);

    // Todo fijado en otra parte: no se aplica nada de esa asignación.
    const todo = planResultado([b('sts_1', 'A:sta_mat', 0, 0, 2, true), b('sts_2', 'A:sta_mat', 1, 0, 2, true)], res, c.units);
    expect(todo.meta.some((x) => x.unidad === 'A:sta_mat')).toBe(false);
    expect(todo.diferencias).toMatchObject([{ omitidos: [res[3], res[4]], faltan: 0 }]);
  });

  it('si la asignación bajó de horas después de exportar, no se aplican horas de más', () => {
    const c = ctx({ asignaciones: [asig('sta_len', 'len', 3, ['1MA'], 'stt_ana')] });
    const res = [0, 1, 2].map((dia) => ({ unidad: 'A:sta_len', dia, p: 0, len: 2 }));
    const out = planResultado([], res, c.units);
    expect(out.meta).toEqual([res[0]]);
    expect(out.diferencias).toMatchObject([{ omitidos: [res[1], res[2]], faltan: 1 }]);
  });

  it('repetir la aplicación tras un corte completa lo que falta, sin duplicar', () => {
    const c = ctx();
    const res = [0, 1, 2].map((dia) => ({ unidad: 'A:sta_len', dia, p: 0, len: 2 }));
    const fijo = b('sts_f', 'A:sta_len', 3, 2, 2, true);
    const antes = [fijo, b('sts_a', 'A:sta_len', 4, 0, 2), b('sts_b', 'A:sta_len', 4, 2, 1)];
    const uno = planResultado(antes, res, c.units);
    const d = diffSesiones(uno.actual, uno.meta);
    expect([d.borrar.length, d.mover.length, d.crear.length]).toEqual([0, 2, 0]);
    // Solo alcanzó a guardarse el primer cambio.
    const cortado = antes.map((s) => (s.id === d.mover[0]!.de.id ? { ...s, ...d.mover[0]!.a } : s));
    const dos = planResultado(cortado, res, c.units);
    expect(dos.meta).toEqual(uno.meta);
    const e = diffSesiones(dos.actual, dos.meta);
    expect([e.borrar.length, e.mover.length, e.crear.length]).toEqual([0, 1, 0]);
    const final = cortado.map((s) => (s.id === e.mover[0]!.de.id ? { ...s, ...e.mover[0]!.a } : s));
    expect(placedByUnit(final).get('A:sta_len')).toBe(6);
    expect(diffSesiones(planResultado(final, res, c.units).actual, uno.meta)).toEqual({ borrar: [], mover: [], crear: [] });
  });

  it('explica los archivos que no sirven y las asignaciones que ya no existen', () => {
    const c = ctx();
    expect(importFet('hola', c).errores).toEqual(['El archivo no es de FET (.fet).']);
    expect(importFet('<fet version="6"></fet>', c).errores).toEqual(['El archivo no tiene actividades exportadas desde la plataforma.']);
    const { xml } = exportFet(c, 'Colegio');
    expect(importFet(xml, c).errores[0]).toMatch(/actividades no tienen hora/);
    const sin = { ...c, units: c.units.filter((u) => u.key !== 'A:sta_mat') };
    const out = importFet(resolver(xml, (_, ini) => ini[0]!), sin);
    expect(out.errores.every((e) => e.includes('ya no existe'))).toBe(true);
    expect(out.errores).toHaveLength(2);
    expect(out.bloques.some((x) => x.unidad === 'A:sta_mat')).toBe(false);
  });
});
