import { mergeYears } from '../../apps/web/src/lib/anios';
import { describe, expect, it } from 'vitest';
import {
  adminDatesText,
  adminDaysByUser,
  currentAndUpcoming,
  fmtDays,
  licenseDaysByUser,
  monthWeeks,
  ofMonth,
  onDay,
  periodsText,
  periodText,
  phaseOf,
  replacementText,
  shiftMonth,
} from '../../apps/web/src/lib/ausencias';
import { byProjectOrder, columnsFor, ganttColumns, inColumn, isLate, milestonesByWeek, monthSpans, normalizeTask, projectRange, tasksOf, weekLabel, yearsOf } from '../../apps/web/src/lib/gantt';
import { pendingActions, reviewData, type ReviewData, sortFindings } from '../../apps/web/src/lib/revisionDatos';
import type { Rec } from '../../apps/web/src/lib/sync';

const r = (o: Record<string, unknown>): Rec => ({ rev: 1, ...o }) as Rec;

describe('carta Gantt (PME)', () => {
  const weeks = [
    r({ id: 'wk_1', inicio: '2026-06-08', fin: '2026-06-12', tipo: 'lectiva', semestre: 1 }),
    r({ id: 'wk_2', inicio: '2026-06-15', fin: '2026-06-19', tipo: 'lectiva', semestre: 1 }),
    r({ id: 'wk_3', inicio: '2026-06-22', fin: '2026-06-26', tipo: 'receso', semestre: 2, etiqueta: 'Receso de invierno' }),
    r({ id: 'wk_4', inicio: '2026-07-06', fin: '2026-07-10', tipo: 'lectiva', semestre: 2 }),
  ];

  it('una columna por semana: numera las lectivas, «R» en recesos y rellena los huecos fuera del año lectivo', () => {
    const { cols, provisional } = ganttColumns(weeks, 2026);
    expect(provisional).toBe(false);
    expect(cols.map(weekLabel)).toEqual(['1', '2', 'R', '·', '3']);
    expect(cols.map((c) => c.tipo)).toEqual(['lectiva', 'lectiva', 'receso', 'fuera', 'lectiva']);
    expect(columnsFor(cols, '1').map((c) => c.lunes)).toEqual(['2026-06-08', '2026-06-15']);
    expect(columnsFor(cols, '2').map(weekLabel)).toEqual(['R', '·', '3']);
    expect(monthSpans(cols)).toEqual([
      { label: 'Jun', span: 4 },
      { label: 'J', span: 1 },
    ]);
  });

  it('se extiende para las tareas fuera del año escolar y usa un año base si no hay semanas', () => {
    const { cols } = ganttColumns(weeks, 2026, [r({ id: 't', date_start: '2026-05-27', date_end: '2026-06-02' })]);
    expect(cols[0]!.lunes).toBe('2026-05-25');
    expect(cols[0]!.tipo).toBe('fuera');
    const base = ganttColumns([], 2027);
    expect(base.provisional).toBe(true);
    expect(base.cols[0]!.lunes).toBe('2027-03-01');
    expect(base.cols.at(-1)!.lunes <= '2027-12-18').toBe(true);
  });

  it('hitos del calendario por semana: solo la sección Información del año', () => {
    const m = milestonesByWeek(
      [
        r({ id: 'e1', date: '2026-06-10', section: 'INFO', title: 'Plazo notas' }),
        r({ id: 'e2', date: '2026-06-09', section: 'INFO', title: 'SIMCE' }),
        r({ id: 'e3', date: '2026-06-09', section: 'UTP', title: 'Reunión' }),
        r({ id: 'e4', date: '2025-06-09', section: 'INFO', title: 'Año pasado' }),
      ],
      2026,
    );
    expect([...m.keys()]).toEqual(['2026-06-08']);
    expect(m.get('2026-06-08')!.map((e) => e.id)).toEqual(['e2', 'e1']);
  });

  it('tareas: atrasadas, barra por semana, rango del proyecto, orden y normalización', () => {
    expect(isLate(r({ id: 't', status: 'pendiente', date_start: '2026-06-01', date_end: '2026-06-05' }), '2026-06-08')).toBe(true);
    expect(isLate(r({ id: 't', status: 'hecha', date_start: '2026-06-01', date_end: '2026-06-05' }), '2026-06-08')).toBe(false);
    const col = { lunes: '2026-06-15', num: 2, tipo: 'lectiva' as const, semestre: 1 };
    expect(inColumn(col, '2026-06-10', '2026-06-17')).toBe(true);
    expect(inColumn(col, '2026-06-10', '2026-06-12')).toBe(false);
    const tasks = [r({ id: 'b', project_id: 'p', title: 'B', date_start: '2026-07-01', date_end: '2026-07-20' }), r({ id: 'a', project_id: 'p', title: 'A', date_start: '2026-06-01' }), r({ id: 'x', project_id: 'q', date_start: '2026-06-01' })];
    expect(tasksOf(tasks, 'p', 2026).map((t) => t.id)).toEqual(['a', 'b']);
    expect(projectRange(tasksOf(tasks, 'p', 2026))).toEqual({ from: '2026-06-01', to: '2026-07-20' });
    expect([r({ id: '1', name: 'Zeta', orden: 2 }), r({ id: '2', name: 'Beta' }), r({ id: '3', name: 'Alfa', orden: 1 })].sort(byProjectOrder).map((p) => p.id)).toEqual(['3', '1', '2']);
    expect(normalizeTask({ date_start: '2026-06-01', date_end: '2026-06-09', milestone: true })).toMatchObject({ date_end: '2026-06-01' });
    expect(normalizeTask({ date_start: '2026-06-01', date_end: '', milestone: false })).toMatchObject({ date_end: '2026-06-01' });
    expect(yearsOf(weeks, [r({ id: 't', date_start: '2027-03-02' })], 2026)).toEqual([2026, 2027]);
  });
});

describe('permisos administrativos y licencias médicas', () => {
  const names: Record<string, string> = { usr_a: 'Ana Prueba', usr_b: 'Beto Prueba', usr_r: 'Rita Reemplazo' };
  const nameOf = (a: Rec) => names[String(a.user_id)] ?? String(a.name ?? '');
  const abs = [
    r({ id: 'a1', user_id: 'usr_a', kind: 'administrativo', date_from: '2026-10-01', date_to: '2026-10-02' }),
    r({ id: 'a2', user_id: 'usr_a', kind: 'admin_medio', date_from: '2026-10-05', date_to: '2026-10-05', jornada: 'mañana' }),
    // Viernes a lunes: el fin de semana no cuenta como administrativo.
    r({ id: 'a3', user_id: 'usr_b', kind: 'administrativo', date_from: '2026-10-09', date_to: '2026-10-12' }),
    r({ id: 'l1', user_id: 'usr_b', kind: 'licencia', date_from: '2026-11-25', date_to: '2026-12-04', replacement_mode: 'full_period', replacement_user_id: 'usr_r' }),
    r({ id: 'l2', user_id: 'usr_a', kind: 'licencia', date_from: '2026-12-02', date_to: '2026-12-02', replacement_mode: 'blocks', course_rules: [{ course_key: 'crs_5b', user_id: 'usr_r' }] }),
    r({ id: 'l3', user_id: 'usr_a', kind: 'licencia', date_from: '2026-12-28', date_to: '2027-01-05', course_rules: [{ course_key: 'crs_5b', special: 'no_requiere' }] }),
  ];

  it('días administrativos del año: completos, medios, total y fechas', () => {
    const res = adminDaysByUser(abs, 2026, nameOf);
    expect(res.rows.map((x) => [x.name, x.full, x.half, x.total])).toEqual([
      ['Ana Prueba', 2, 1, 2.5],
      ['Beto Prueba', 2, 0, 2],
    ]);
    expect(adminDatesText(res.rows[0]!)).toBe('01 Oct, 02 Oct, 05 Oct (½)');
    expect([res.full, res.half, fmtDays(res.total)]).toEqual([4, 1, '4,5']);
  });

  it('licencias del año: días corridos y hábiles recortados al año', () => {
    const res = licenseDaysByUser(abs, 2026, nameOf);
    expect(res.rows.map((x) => [x.name, x.count, x.calendarDays, x.workDays])).toEqual([
      ['Beto Prueba', 1, 10, 8],
      ['Ana Prueba', 2, 5, 5],
    ]);
    expect(periodsText(res.rows[1]!)).toBe('02 Dic, 28 Dic al 05 Ene');
    expect([res.count, res.calendarDays, res.workDays]).toEqual([3, 15, 13]);
  });

  it('los conteos del año incluyen a toda la nómina activa, con 0 y por apellido', () => {
    const users = [
      r({ id: 'usr_a', nombres: 'Ana', apellidos: 'Prueba' }),
      r({ id: 'usr_b', nombres: 'Beto', apellidos: 'Prueba' }),
      r({ id: 'usr_z', nombres: 'Alba', apellidos: 'Zeta' }),
      r({ id: 'usr_c', nombres: 'Zoe', apellidos: 'Cero' }),
      r({ id: 'usr_i', nombres: 'Ina', apellidos: 'Activa', status: 'inactive' }),
    ];
    const staff = { users, nameOf: (id: string) => String(users.find((u) => u.id === id)?.nombres ?? '') };
    const adm = adminDaysByUser(abs, 2026, nameOf, staff);
    expect(adm.rows.map((x) => [x.name, x.total])).toEqual([['Ana Prueba', 2.5], ['Beto Prueba', 2], ['Zoe', 0], ['Alba', 0]]);
    expect(adm.total).toBe(4.5);
    const lic = licenseDaysByUser(abs, 2026, nameOf, staff);
    expect(lic.rows.map((x) => [x.name, x.count])).toEqual([['Beto Prueba', 1], ['Ana Prueba', 2], ['Zoe', 0], ['Alba', 0]]);
  });

  it('une el libro activo y el de otro año sin perder ni repetir ausencias', () => {
    const cruza = r({ id: 'x1', user_id: 'usr_a', kind: 'licencia', date_from: '2026-12-28', date_to: '2027-01-05' });
    const propia = r({ id: 'x2', user_id: 'usr_b', kind: 'licencia', date_from: '2027-03-01', date_to: '2027-03-03' });
    const list = mergeYears(new Map([[2027, [propia, { ...cruza, rev: 9 }]], [2026, [cruza]]]), 2026);
    expect(list.map((a) => [a.id, a.rev])).toEqual([['x1', 1], ['x2', 1]]);
    // Cada año cuenta solo sus días: 4 en 2026 y 5 + 3 en 2027.
    expect(licenseDaysByUser(list, 2026, nameOf).calendarDays).toBe(4);
    expect(licenseDaysByUser(list, 2027, nameOf).rows.map((x) => [x.name, x.calendarDays])).toEqual([['Ana Prueba', 5], ['Beto Prueba', 3]]);
  });

  it('calendario del mes de lunes a viernes, ausencias del día y del mes', () => {
    const weeks = monthWeeks('2026-12');
    expect(weeks[0]!.map((d) => d.date)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
    expect(weeks[0]![0]!.inMonth).toBe(false);
    expect(weeks.at(-1)!.map((d) => d.date)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
    // Un mes que empieza en sábado parte el lunes siguiente.
    expect(monthWeeks('2026-08')[0]![0]!.date).toBe('2026-08-03');
    expect(onDay(abs, '2026-12-02', ['licencia']).map((a) => a.id)).toEqual(['l1', 'l2']);
    expect(ofMonth(abs, '2026-12', ['licencia']).map((a) => a.id)).toEqual(['l1', 'l2', 'l3']);
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });

  it('estado, período y reemplazos de cada licencia', () => {
    const today = '2026-12-03';
    expect(abs.filter((a) => a.kind === 'licencia').map((a) => phaseOf(a, today))).toEqual(['vigente', 'terminada', 'proxima']);
    expect(currentAndUpcoming(abs, today, ['licencia']).map((a) => a.id)).toEqual(['l1', 'l3']);
    expect(periodText(abs[0]!)).toBe('01 Oct al 02 Oct · 2 días hábiles');
    const who = (id: string) => names[id] ?? '';
    const course = (id: string) => (id === 'crs_5b' ? '5°B' : '');
    expect(replacementText(abs[3]!, who, course)).toBe('Contratado: Rita Reemplazo');
    expect(replacementText(abs[4]!, who, course)).toBe('5°B: Rita Reemplazo');
    expect(replacementText(abs[5]!, who, course)).toBe('No requiere reemplazo');
    const blocks = r({ id: 'x', kind: 'licencia', block_coverages: [{ date: 'd1', block_id: 'b1', user_id: 'u' }, { date: 'd1', block_id: 'b2', name: 'Externo' }, { date: 'd2', block_id: 'b1', user_id: 'u' }] });
    expect(replacementText(blocks, who, course)).toBe('2 bloques asignados por día');
    expect(replacementText(r({ id: 'y', kind: 'administrativo' }), who, course)).toBe('');
  });
});

describe('revisión de datos', () => {
  const base = (): ReviewData => ({
    users: [
      r({ id: 'usr_1', nombres: 'Paula', apellidos: 'Prueba', email: 'paula@example.cl', estamento: 'Docente', cargo: 'Profesora', status: 'active', cumpleanos: '03-14' }),
      r({ id: 'usr_2', nombres: 'Sin', apellidos: 'Horario', email: '', estamento: 'Docente', cargo: '', status: 'active' }),
      r({ id: 'usr_3', nombres: 'PEDRO', apellidos: 'GRITO', email: 'paula@example.cl', estamento: 'Asistente', cargo: 'Auxiliar', status: 'active', cumpleanos: '14/03' }),
      r({ id: 'usr_4', nombres: 'Ida', apellidos: 'Inactiva', email: 'ida@example.cl', estamento: 'Docente', cargo: 'Profesora', status: 'inactive' }),
    ],
    blocks: [
      r({ id: 'blk_1', user_id: 'usr_1', day: 1, course_id: 'crs_1', start: '08:00', end: '08:45', type: 'clase', subject: 'Lenguaje' }),
      r({ id: 'blk_2', user_id: 'usr_1', day: 1, course_id: '', start: '08:30', end: '09:15', type: 'clase', subject: 'Taller de debate' }),
      r({ id: 'blk_3', user_id: 'usr_3', day: 2, course_id: 'crs_9', start: '10:00', end: '09:00', type: 'clase', subject: '' }),
      r({ id: 'blk_4', user_id: 'usr_4', day: 3, course_id: 'crs_1', start: '10:00', end: '10:45', type: 'raro', subject: '' }),
      r({ id: 'blk_5', user_id: 'usr_x', day: 3, course_id: 'crs_1', start: '11:00', end: '11:45', type: 'clase', subject: '' }),
    ],
    courses: [r({ id: 'crs_1', name: '1° Básico A', ciclo: 'Primer ciclo', profesor_jefe_id: 'usr_1', profesor_pie_id: 'usr_9', equipo_pie_ids: ['usr_8'] }), r({ id: 'crs_2', name: '2° Básico A', ciclo: '' })],
    spaces: [r({ id: 'spc_1', name: 'Biblioteca', edificio: 'ED_MATRIZ', reservable: true }), r({ id: 'spc_2', name: 'biblioteca ', edificio: '' })],
    matrix: [r({ id: 'mtx_1', title: 'Consejo', space_id: 'spc_9', participant_ids: ['usr_1', 'usr_7'] })],
    absences: [
      r({ id: 'abs_1', user_id: 'usr_1', date_from: '2026-10-14', date_to: '2026-10-13', kind: 'administrativo', jornada: 'completa' }),
      r({ id: 'abs_2', user_id: 'usr_1', date_from: '2026-10-14', date_to: '2026-10-14', kind: 'vacaciones', jornada: 'completa' }),
      r({ id: 'abs_3', user_id: '', name: 'Persona Externa', date_from: '2026-10-20', kind: 'permiso' }),
    ],
    events: [r({ id: 'cal_1', date: '2026-12-21', title: 'Matrícula', section: 'INFO' }), r({ id: 'cal_2', date: '2026-12-21', title: 'matrícula', section: 'INFO' }), r({ id: 'cal_3', date: '2026-12-22', title: '10:00', space_id: 'spc_x' })],
    weeks: [r({ id: 'wk_1', inicio: '2026-03-02' }), r({ id: 'wk_2', inicio: '2026-03-02' }), r({ id: 'wk_3', inicio: '2026-03-11' })],
  });

  it('detecta errores, cosas por revisar y datos por completar en cada tipo de dato', () => {
    const f = reviewData(base());
    const keys = (group: string) => f.filter((x) => x.group === group).map((x) => `${x.severity}:${x.key}`);
    expect(keys('Funcionarios')).toEqual([
      'info:f-cargo|usr_2',
      'info:f-mail|usr_2',
      'aviso:f-sinhor|usr_2',
      'aviso:f-mayus|usr_3',
      'error:f-cum|usr_3',
      'error:f-mail-dup|usr_3',
    ]);
    expect(keys('Horario')).toEqual([
      'error:b-hora|blk_3',
      'error:b-curso|blk_3',
      'error:b-tipo|blk_4',
      'error:b-func|blk_5',
      'aviso:b-sincurso|usr_1|taller de debate',
      'aviso:b-inactivo|usr_4',
      'aviso:b-choque|usr_1|1',
    ]);
    expect(keys('Cursos')).toEqual(['error:c-ppie-mal|crs_1', 'error:c-pie|crs_1|usr_8', 'aviso:c-pj|crs_2', 'aviso:c-ppie|crs_2', 'aviso:c-ciclo|crs_2', 'aviso:c-sinhor|crs_2']);
    expect(keys('Espacios')).toEqual(['info:e-enc|spc_1', 'info:e-cap|spc_1', 'aviso:e-dup|spc_2', 'aviso:e-edif|spc_2']);
    expect(keys('Matriz fija')).toEqual(['aviso:m-sala|mtx_1', 'error:m-part|mtx_1|usr_7']);
    expect(keys('Ausencias')).toEqual(['error:a-fechas|abs_1', 'aviso:a-tipo|abs_2', 'aviso:a-dup|abs_2', 'info:a-func|abs_3']);
    expect(keys('Calendario')).toEqual(['aviso:ev-dup|cal_2', 'aviso:ev-tit|cal_3', 'info:ev-esp|cal_3|spc_x']);
    expect(keys('Semanas')).toEqual(['error:w-dup|wk_2', 'aviso:w-lunes|wk_3']);
    expect(f.find((x) => x.key === 'f-sinhor|usr_2')!.title).toBe('Sin Horario: docente sin horario');
    expect(f.find((x) => x.key === 'ev-dup|cal_2')!.title).toBe('Actividad repetida: «matrícula» (21 Dic)');
    expect(sortFindings(f)[0]!.severity).toBe('error');
  });

  it('datos completos no generan hallazgos', () => {
    const f = reviewData({
      users: [r({ id: 'usr_1', nombres: 'Paula', apellidos: 'Prueba', email: 'paula@example.cl', estamento: 'Docente', cargo: 'Profesora', status: 'active' })],
      blocks: [r({ id: 'blk_1', user_id: 'usr_1', day: 1, course_id: 'crs_1', start: '08:00', end: '08:45', type: 'clase' })],
      courses: [r({ id: 'crs_1', name: '1° Básico A', ciclo: 'Primer ciclo', profesor_jefe_id: 'usr_1', profesor_pie_id: 'usr_1' })],
      spaces: [],
      matrix: [],
      absences: [],
      events: [],
      weeks: [],
    });
    expect(f.map((x) => x.key)).toEqual(['c-ppie-blq|crs_1']);
  });

  it('acciones pendientes: reemplazos, solicitudes, sin correo y revisión agrupada por tipo', () => {
    const items = pendingActions({
      uncovered: [
        { date: '2026-12-29', missing: 1, names: ['Flor Prueba'] },
        { date: '2026-12-30', missing: 0, names: [] },
      ],
      requests: [{ id: 'req_1', title: 'Daniela Prueba · Día administrativo', detail: '05 Ene' }],
      findings: reviewData(base()),
    });
    expect(items.map((i) => `${i.kind}:${i.title}`)).toEqual([
      'r:Martes 29 Dic: 1 bloque sin cubrir',
      's:Daniela Prueba · Día administrativo',
      'm:1 funcionario sin correo: no pueden entrar a la plataforma',
      'd:Funcionarios: 4 por revisar (2 errores)',
      'd:Horario: 7 por revisar (4 errores)',
      'd:Cursos: 6 por revisar (2 errores)',
      'd:Espacios: 2 por revisar',
      'd:Matriz fija: 2 por revisar (1 error)',
      'd:Ausencias: 3 por revisar (1 error)',
      'd:Calendario: 2 por revisar',
      'd:Semanas: 2 por revisar (1 error)',
    ]);
    expect(items[0]).toMatchObject({ detail: 'Flor Prueba', date: '2026-12-29' });
    expect(items[2]).toMatchObject({ detail: 'Sin Horario', reviewGroup: 'Funcionarios' });
  });
});
