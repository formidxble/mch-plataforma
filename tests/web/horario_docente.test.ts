import { describe, expect, it } from 'vitest';
import { exportTables, parseTabla, readImport, tablaText } from '../../apps/web/src/lib/cargas';
import {
  actividadAplica,
  actividadesOf,
  autocompletarNoLectivas,
  DEFAULT_ESTABLECIMIENTO,
  destinoLabel,
  establecimientoOf,
  fetOf,
  fmtHM,
  horarioDocente,
  jefaturasDe,
  lineasLectivas,
  noLectivas,
  placedClassHours,
  planillaConsolidada,
  resumenJornada,
  sessionInterval,
  sessionsOf,
  textoEntrega,
  weekRows,
  type DocItem,
} from '../../apps/web/src/lib/horarioDocente';
import { aniosConDatos, configData, configVacia, planConfig, scheduleUnits } from '../../apps/web/src/lib/mantenimiento';
import type { Rec } from '../../apps/web/src/lib/sync';

const rec = (id: string, data: Record<string, unknown> = {}): Rec => ({
  id,
  rev: 1,
  ...data,
});
const ana = rec('stt_ana', {
  anio: 2027,
  nombre: 'Ana Prueba',
  depto: 'Lenguaje',
  ciclo: 'Media',
  horas: { sr_tit: 44 },
});
const bruno = rec('stt_bruno', {
  anio: 2027,
  nombre: 'Bruno Ejemplo',
  depto: 'Matemática',
  ciclo: 'Básica',
  horas: { sr_tit: 20, sep_cta: 10 },
});
const cfg = rec('stc_2027', {
  anio: 2027,
  cursos: [
    {
      id: '1MA',
      nombre: '1° Medio A',
      ciclo: 'Media',
      orden: 1,
      jornada: 'manana',
      sala: 's1',
    },
    {
      id: '1MB',
      nombre: '1° Medio B',
      ciclo: 'Media',
      orden: 2,
      jornada: 'manana',
      sala: 's2',
    },
  ],
});
const plan = planConfig(cfg, 2027);
const assignments = [
  rec('sta_len', {
    anio: 2027,
    docente_id: 'stt_ana',
    asignatura: 'len',
    tipo: 'SR',
    horas: 6,
    cursos: ['1MA'],
  }),
  rec('sta_ori', {
    anio: 2027,
    docente_id: 'stt_ana',
    asignatura: 'ori',
    tipo: 'SR',
    horas: 1,
    cursos: ['1MA'],
  }),
  rec('sta_tal', {
    anio: 2027,
    docente_id: 'stt_bruno',
    asignatura: 'ta1',
    tipo: 'SEP',
    horas: 2,
    cursos: ['1MB'],
    nombre: 'Robótica',
  }),
];
const units = scheduleUnits(assignments, plan.asignaturas);

describe('Mantenimiento · actividades no lectivas', () => {
  it('lee las actividades y decide a quién le corresponden', () => {
    const acts = actividadesOf(
      rec('stc_2027', {
        actividades: [
          {
            id: 'c',
            titulo: 'Consejo',
            tipo: 'consejo',
            dias: [2, 9],
            ini: '15:15',
            fin: '16:45',
            destino: 'todos',
          },
          {
            id: 'd',
            titulo: 'Depto',
            tipo: 'raro',
            dias: [0],
            ini: '14:00',
            fin: '15:00',
            destino: 'depto:lenguaje',
          },
        ],
      }),
    );
    expect(acts[0]).toMatchObject({ dias: [2], tipo: 'consejo', docentes: [] });
    expect(acts[1]!.tipo).toBe('otro');
    expect(actividadAplica(acts[0]!, ana)).toBe(true);
    expect(actividadAplica(acts[0]!, rec('stt_v', { vacante: true }))).toBe(false);
    expect(actividadAplica(acts[1]!, ana)).toBe(true);
    expect(actividadAplica(acts[1]!, bruno)).toBe(false);
    expect(actividadAplica({ destino: 'ciclo:Básica', docentes: [] }, bruno)).toBe(true);
    expect(actividadAplica({ destino: 'lista', docentes: ['stt_bruno'] }, ana)).toBe(false);
    expect(destinoLabel({ destino: 'lista', docentes: ['a', 'b'] })).toBe('2 docentes');
    expect(destinoLabel(acts[1]!)).toBe('Departamento: lenguaje');
  });

  it('usa valores por defecto para el establecimiento y FET', () => {
    expect(establecimientoOf(undefined)).toEqual(DEFAULT_ESTABLECIMIENTO);
    expect(
      establecimientoOf(
        rec('x', {
          establecimiento: {
            nombre: '',
            recreo_min: 5,
            base_no_lectivas: 'total',
          },
        }),
      ),
    ).toMatchObject({
      nombre: 'Colegio Marina de Chile',
      recreo_min: 5,
      base_no_lectivas: 'total',
    });
    expect(fetOf(undefined)).toMatchObject({
      ventanas: 6,
      bloques_dia: 8,
      repartir: 95,
    });
    expect(textoEntrega(DEFAULT_ESTABLECIMIENTO, 2027)).toContain('año escolar 2027,');
  });
});

describe('Mantenimiento · horario del docente', () => {
  it('distribuye la base SR como la planilla: 44 h sin clases → 17:36 de preparación y 26:24 de colaboración', () => {
    const nl = noLectivas(ana, [], DEFAULT_ESTABLECIMIENTO);
    expect(fmtHM(nl.prepMin)).toBe('17:36');
    expect(fmtHM(nl.colabMin)).toBe('26:24');
    // Con 7 h de aula: 315 min de clases y 33 min de recreo (7 × 4,737).
    const conClases = noLectivas(ana, assignments, DEFAULT_ESTABLECIMIENTO);
    expect(fmtHM(conClases.clasesMin)).toBe('5:15');
    expect(fmtHM(conClases.recreoMin)).toBe('0:33');
    expect(Math.round(conClases.prepMin + conClases.colabMin)).toBe(Math.round(44 * 60 - 315 - 7 * 4.737));
    // Base total: suma SEP y PIE.
    expect(
      noLectivas(bruno, [], {
        ...DEFAULT_ESTABLECIMIENTO,
        base_no_lectivas: 'total',
      }).base,
    ).toBe(30);
  });

  it('arma el horario con clases ubicadas, actividades, bloques no lectivos y «no disponible»', () => {
    const sessions = sessionsOf([rec('sts_1', { anio: 2027, unidad: 'A:sta_len', dia: 0, p: 0, len: 2 }), rec('sts_x', { anio: 2026, unidad: 'A:sta_len', dia: 1, p: 0 })], 2027);
    expect(sessions).toHaveLength(1);
    expect(
      sessionInterval(
        sessions[0]!,
        units.find((u) => u.key === 'A:sta_len'),
        plan,
      ),
    ).toEqual({ ini: 480, fin: 570 });
    const t = {
      ...ana,
      bloques: [{ id: 'b1', dia: 0, ini: '13:30', fin: '14:00', tipo: 'COLACION' }],
      no_disponible: [{ dia: 4, ini: '08:00', fin: '12:00', motivo: 'Otro colegio' }],
    };
    const acts = actividadesOf(
      rec('c', {
        actividades: [
          {
            id: 'c',
            titulo: 'Consejo',
            dias: [0],
            ini: '15:15',
            fin: '16:45',
            destino: 'todos',
          },
        ],
      }),
    );
    const items = horarioDocente(t, {
      plan,
      units,
      sessions,
      actividades: acts,
    });
    expect(items.map((i) => [i.dia, i.tipo, i.titulo])).toEqual([
      [0, 'clase', '1° Medio A'],
      [0, 'COLACION', 'Colación'],
      [0, 'actividad', 'Consejo'],
      [4, 'bloqueo', 'Otro colegio'],
    ]);
    expect(items[0]!.detalle).toBe('Lenguaje');
    expect(items[0]!.sala).toBe('Sala 1');
    expect(placedClassHours(items, plan)).toBe(2);
    const jor = resumenJornada(items);
    expect(jor.dias[0]).toEqual({
      entrada: 480,
      salida: 1005,
      colacion: 30,
      trabajadas: 495,
    });
    expect(jor.dias[4]).toBeNull();
    const grid = weekRows(items);
    expect(grid.map((r) => [r.ini, r.fin])).toEqual([
      [480, 570],
      [570, 720],
      [810, 840],
      [915, 1005],
    ]);
    expect(grid[0]!.cells[4]).toMatchObject({
      span: 2,
      items: [{ titulo: 'Otro colegio' }],
    });
    expect(grid[1]!.cells[4]).toBeNull();
    expect(grid[1]!.cells[0]).toEqual({ items: [], span: 1 });
    // Dos bloques que se topan el mismo día quedan en una sola celda.
    const tope = weekRows([
      {
        dia: 1,
        ini: 480,
        fin: 570,
        titulo: 'A',
        detalle: '',
        sala: '',
        tipo: 'clase',
      },
      {
        dia: 1,
        ini: 525,
        fin: 615,
        titulo: 'B',
        detalle: '',
        sala: '',
        tipo: 'NOLECT',
      },
    ]);
    expect(tope.map((r) => [r.ini, r.fin, r.cells[1]?.items.length])).toEqual([[480, 615, 2]]);
  });

  it('autocompleta colación y no lectivas en bloques libres de los días en que viene', () => {
    const items: DocItem[] = [
      {
        dia: 0,
        ini: 480,
        fin: 570,
        titulo: '1° Medio A',
        detalle: '',
        sala: '',
        tipo: 'clase',
      },
      {
        dia: 0,
        ini: 870,
        fin: 960,
        titulo: '1° Medio A',
        detalle: '',
        sala: '',
        tipo: 'clase',
      },
    ];
    let n = 0;
    const added = autocompletarNoLectivas(
      items,
      {
        base: 44,
        aulaPed: 4,
        clasesMin: 180,
        recreoMin: 19,
        prepMin: 90,
        colabMin: 45,
      },
      [],
      plan,
      () => `b${n++}`,
    );
    expect(added[0]).toMatchObject({
      dia: 0,
      ini: '13:30',
      fin: '14:00',
      tipo: 'COLACION',
    });
    const prep = added.filter((b) => b.tipo === 'NOLECT');
    const colab = added.filter((b) => b.tipo === 'COLAB');
    expect(prep).toHaveLength(2);
    expect(colab).toHaveLength(1);
    // Primero los huecos entre clases (09:45 en adelante), nunca encima de lo ocupado.
    expect(prep[0]!.ini).toBe('09:45');
    for (const b of added)
      expect(items.some((i) => i.dia === b.dia && i.ini < Number(b.fin.slice(0, 2)) * 60 + Number(b.fin.slice(3)) && Number(b.ini.slice(0, 2)) * 60 + Number(b.ini.slice(3)) < i.fin)).toBe(false);
    // Sin días con clases no propone nada.
    expect(
      autocompletarNoLectivas(
        [],
        {
          base: 44,
          aulaPed: 0,
          clasesMin: 0,
          recreoMin: 0,
          prepMin: 600,
          colabMin: 600,
        },
        [],
        plan,
        () => 'x',
      ),
    ).toEqual([]);
  });
});

describe('Mantenimiento · entrega de carga', () => {
  it('líneas lectivas con o sin el nombre del taller y jefaturas por Orientación', () => {
    expect(lineasLectivas(bruno, assignments, plan, false)).toEqual([
      {
        curso: '1° Medio B',
        asignatura: 'Taller 1: Robótica',
        horas: 2,
        tipo: 'SEP',
      },
    ]);
    expect(lineasLectivas(bruno, assignments, plan, true)[0]!.asignatura).toBe('Taller 1');
    expect(lineasLectivas(ana, assignments, plan, false).map((l) => l.asignatura)).toEqual(['Orientación', 'Lenguaje y Comunicación']);
    expect(jefaturasDe('stt_ana', plan.cursos, assignments)).toEqual(['1° Medio A']);
  });

  it('planilla consolidada: contrato, máximo de aula (65/35), crono y diferencia', () => {
    const rows = planillaConsolidada([ana, bruno], assignments, plan, { 44: 38, 30: 26 }, (id) => jefaturasDe(id, plan.cursos, assignments), true);
    expect(rows[0]).toMatchObject({
      contrato: 44,
      max: 38,
      aula: 7,
      crono: 8.1,
      dif: 31,
      jefatura: ['1° Medio A'],
    });
    expect(rows[1]!.asignacion).toEqual(['1° Medio B · Taller 1 (2 h SEP)']);
  });
});

describe('Mantenimiento · cargas, respaldo y tabla 65/35', () => {
  it('lee el JSON de varias tablas (respaldo o DOTACIÓN exportada) y descarta campos del sistema', () => {
    const json = exportTables({
      staffing_teachers: [rec('stt_a', { nombre: 'A', updated_at: 1 })],
      staffing_assignments: [rec('sta_a', { horas: 2 })],
      otra: [rec('x')],
    });
    const plan = readImport(json, ['staffing_config', 'staffing_teachers', 'staffing_assignments'], 'staffing_teachers');
    expect(plan.errors).toEqual([]);
    expect(plan.parts.map((p) => p.table)).toEqual(['staffing_teachers', 'staffing_assignments']);
    expect(plan.parts[0]!.records[0]).toEqual({ id: 'stt_a', nombre: 'A' });
    expect(readImport('{"staffing_teachers":[{"id":"mal"}]}', ['staffing_teachers'], 'staffing_teachers').errors[0]).toContain('stt_');
  });

  it('un CSV es una sola tabla (la elegida) y exige el prefijo del id', () => {
    const plan = readImport('id;anio;unidad;dia;p;len\nsts_1;2027;A:sta_len;0;0;2', ['staffing_sessions'], 'staffing_sessions');
    expect(plan.parts).toHaveLength(1);
    expect(plan.parts[0]).toEqual({
      table: 'staffing_sessions',
      records: [{ id: 'sts_1', anio: 2027, unidad: 'A:sta_len', dia: 0, p: 0, len: 2 }],
    });
    expect(readImport('id;nombre\nx_1;A', ['staffing_teachers'], 'staffing_teachers').errors.length).toBeGreaterThan(0);
  });

  it('tabla 65/35 escrita a mano: «44 = 38» por línea, con errores por línea', () => {
    expect(parseTabla('44 = 38\n43=37\n\n30 26')).toEqual({
      tabla: { 44: 38, 43: 37, 30: 26 },
      errors: [],
    });
    expect(parseTabla('44 = 90\nhola').errors).toHaveLength(2);
    expect(tablaText({ 1: 1, 44: 38 })).toBe('44 = 38\n1 = 1');
  });
});

describe('Mantenimiento · años con datos', () => {
  it('una configuración reiniciada no cuenta; cualquier guardado posterior sí', () => {
    const vacia = rec('stc_2028', { anio: 2028, cursos: [], jornadas: [], actividades: [], tabla6535: {} });
    expect(configVacia(vacia)).toBe(true);
    expect(aniosConDatos([vacia], [ana], [], [])).toEqual([2027]);
    const guardada = rec('stc_2028', configData(vacia, planConfig(vacia, 2028)));
    expect(configVacia(guardada)).toBe(false);
    expect(aniosConDatos([guardada], [ana], [], [])).toEqual([2028, 2027]);
    expect(aniosConDatos([vacia], [], [], [rec('sts_1', { anio: 2028 })])).toEqual([2028]);
  });
});
