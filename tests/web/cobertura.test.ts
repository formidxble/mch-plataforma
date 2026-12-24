import { describe, expect, it } from 'vitest';
import { assignCover, blockCode, candidates, type CoverageData, coverOf, daySummary, inJornada, jornadaText, monthlyCounts, noClassesReason, setNote, tramosOf, visibleCandidates } from '../../apps/web/src/lib/cobertura';
import { parseDetail, startMinutes } from '../../apps/web/src/lib/detalle';
import { dayLine, schoolWeek } from '../../apps/web/src/lib/semanas';
import type { Rec } from '../../apps/web/src/lib/sync';

const r = (o: Record<string, unknown>): Rec => ({ rev: 1, ...o }) as Rec;
// Miércoles 14 de octubre de 2026 (día 3).
const DATE = '2026-10-14';

function school(extra: Partial<CoverageData> = {}): CoverageData {
  return {
    users: [
      r({ id: 'usr_aus', nombres: 'Ana', apellidos: 'Ausente', status: 'active', estamento: 'Docente' }),
      r({ id: 'usr_pie', nombres: 'Pía', apellidos: 'Curso', status: 'active', estamento: 'Asistente', departamento: 'Pie', cargo: 'Educadora diferencial' }),
      r({ id: 'usr_pie2', nombres: 'Pedro', apellidos: 'Recursos', status: 'active', departamento: 'Pie' }),
      r({ id: 'usr_pie3', nombres: 'Paz', apellidos: 'Otra', status: 'active', departamento: 'Pie' }),
      r({ id: 'usr_doc', nombres: 'Diego', apellidos: 'Libre', status: 'active', estamento: 'Docente' }),
      r({ id: 'usr_conv', nombres: 'Carla', apellidos: 'Convivencia', status: 'active', cubre_ciclos: ['Enseñanza media'] }),
      r({ id: 'usr_nolect', nombres: 'Nora', apellidos: 'Nolectiva', status: 'active', estamento: 'Docente' }),
    ],
    courses: [
      r({ id: 'crs_4ma', name: '4° Medio A', ciclo: 'Enseñanza media', profesor_pie_id: 'usr_pie', equipo_pie_ids: ['usr_pie2'] }),
      r({ id: 'crs_3ma', name: '3° Medio A', ciclo: 'Enseñanza media' }),
    ],
    blocks: [
      r({ id: 'blk_a1', user_id: 'usr_aus', day: 3, course_id: 'crs_4ma', start: '08:00', end: '08:45', type: 'clase', subject: 'Inglés' }),
      r({ id: 'blk_a2', user_id: 'usr_aus', day: 3, course_id: 'crs_4ma', start: '08:45', end: '09:30', type: 'clase', subject: 'Inglés' }),
      r({ id: 'blk_a3', user_id: 'usr_aus', day: 3, course_id: 'crs_3ma', start: '15:45', end: '16:30', type: 'clase', subject: 'Inglés' }),
      r({ id: 'blk_p1', user_id: 'usr_pie', day: 3, course_id: 'crs_4ma', start: '08:00', end: '09:30', type: 'codocencia', subject: '' }),
      r({ id: 'blk_p2', user_id: 'usr_pie2', day: 3, course_id: '', start: '08:00', end: '09:30', type: 'recurso', subject: '' }),
      r({ id: 'blk_p3', user_id: 'usr_pie3', day: 3, course_id: 'crs_3ma', start: '08:00', end: '09:30', type: 'recurso', subject: '' }),
      r({ id: 'blk_d1', user_id: 'usr_doc', day: 3, course_id: 'crs_3ma', start: '08:00', end: '09:30', type: 'clase', subject: 'Historia' }),
      r({ id: 'blk_d2', user_id: 'usr_doc', day: 1, course_id: 'crs_4ma', start: '08:00', end: '09:30', type: 'clase', subject: 'Historia' }),
      r({ id: 'blk_n1', user_id: 'usr_nolect', day: 3, course_id: '', start: '08:00', end: '09:30', type: 'no_lectivo', subject: '' }),
    ],
    absences: [r({ id: 'abs_1', user_id: 'usr_aus', date_from: DATE, date_to: DATE, kind: 'administrativo', jornada: 'completa', replacement_mode: 'none', block_coverages: [] })],
    suspensions: [r({ id: 'sus_1', date_from: DATE, date_to: DATE, courses: ['crs_3ma'], jornada: 'mañana' })],
    matrix: [],
    bookings: [],
    ...extra,
  };
}

describe('bloques y tramos', () => {
  it('código del bloque, tramo de la jornada y texto', () => {
    expect(blockCode('08:00', '08:45')).toBe('M1');
    expect(blockCode('15:45', '16:30')).toBe('T3');
    expect(inJornada('tarde', '08:00', '08:45')).toBe(false);
    expect(inJornada('mañana', '08:00', '08:45')).toBe(true);
    expect(inJornada('11:00-14:00', '10:30', '11:15')).toBe(true);
    expect(inJornada('11:00-14:00', '08:00', '08:45')).toBe(false);
    expect(jornadaText('tarde')).toBe('solo tarde (desde 14:00)');
    expect(jornadaText('completa')).toBe('');
  });

  it('agrupa horas seguidas del mismo curso y asignatura; el curso sin clases no se cubre', () => {
    const d = school();
    const t = tramosOf(d, d.absences[0]!, DATE);
    expect(t.map((x) => [x.code, x.start, x.end])).toEqual([
      ['M1–M2', '08:00', '09:30'],
      ['T3', '15:45', '16:30'],
    ]);
    // El 3° Medio A solo está sin clases en la mañana: el bloque de la tarde sí se cubre.
    const s = daySummary(d, DATE);
    expect(s.needing.map((a) => a.id)).toEqual(['abs_1']);
    expect([s.affected, s.covered]).toEqual([3, 0]);
  });
});

describe('propuestas de reemplazo', () => {
  it('ordena por prioridad: PIE en el curso, PIE en aula de recursos, convivencia y docente con curso sin clases', () => {
    const d = school();
    const c = candidates(d, DATE, '08:00', '09:30', 'crs_4ma', 'abs_1');
    expect(c.map((x) => [x.id, x.group])).toEqual([
      ['usr_pie', 'PIE_CURSO'],
      ['usr_pie2', 'PIE_AR'],
      ['usr_conv', 'CONV'],
      ['usr_doc', 'DOC'],
      ['usr_pie3', 'OTRO'],
    ]);
    const pie = c.find((x) => x.id === 'usr_pie')!;
    expect(pie.profPie).toBe(true);
    const doc = c.find((x) => x.id === 'usr_doc')!;
    expect([doc.freed, doc.teaches]).toEqual([true, true]);
    // Quien solo tiene horas no lectivas no se propone.
    expect(c.some((x) => x.id === 'usr_nolect')).toBe(false);
    const v = visibleCandidates(c);
    expect(v.shown.map((x) => x.id)).toEqual(['usr_pie', 'usr_pie2', 'usr_conv', 'usr_doc']);
    expect(v.rest).toBe(1);
  });

  it('no propone a quien está ausente, ya cubre otro curso o participa en una actividad fija a esa hora', () => {
    const base = school();
    const other = r({ id: 'abs_2', user_id: 'usr_pie2', date_from: DATE, kind: 'licencia', jornada: 'completa' });
    const busy = r({ id: 'abs_3', user_id: 'usr_x', date_from: DATE, kind: 'permiso', jornada: 'completa', block_coverages: [] });
    const d = school({
      users: [...base.users, r({ id: 'usr_x', nombres: 'Xi', apellidos: 'Equis', status: 'active' })],
      blocks: [...base.blocks, r({ id: 'blk_x1', user_id: 'usr_x', day: 3, course_id: 'crs_3ma', start: '15:45', end: '16:30', type: 'clase', subject: 'Arte' })],
      absences: [...base.absences, other, { ...busy, block_coverages: [{ date: DATE, block_id: 'blk_x1', user_id: 'usr_conv' }] } as Rec],
      matrix: [r({ id: 'mtx_1', day: 3, start: '08:00', end: '09:00', participant_ids: ['usr_doc'] })],
    });
    const c = candidates(d, DATE, '08:00', '09:30', 'crs_4ma', 'abs_1').map((x) => x.id);
    expect(c).not.toContain('usr_pie2');
    expect(c).not.toContain('usr_doc');
    // Convivencia cubre en la tarde (15:45), no en la mañana: sigue disponible a las 08:00.
    expect(c).toContain('usr_conv');
    expect(candidates(d, DATE, '15:45', '16:30', 'crs_3ma', 'abs_1').map((x) => x.id)).not.toContain('usr_conv');
  });
});

describe('asignar, quitar y notas', () => {
  it('asigna todo el tramo, cuenta el reemplazo del mes y lo quita sin perder la nota', () => {
    const d = school();
    const a = d.absences[0]!;
    const [m] = tramosOf(d, a, DATE);
    const withCover = { ...a, block_coverages: assignCover(a, DATE, m!.blocks, { user_id: 'usr_pie' }) } as Rec;
    expect(coverOf(withCover, DATE, d.blocks[0]!)).toMatchObject({ user_id: 'usr_pie' });
    expect(monthlyCounts([withCover], DATE).get('usr_pie')).toBe(2);
    const d2 = { ...d, absences: [withCover] };
    expect(daySummary(d2, DATE)).toMatchObject({ affected: 3, covered: 2 });
    expect(tramosOf(d2, withCover, DATE)[0]!.cover).toMatchObject({ user_id: 'usr_pie' });

    const withNote = { ...withCover, block_coverages: setNote(withCover, DATE, d.blocks[0]!, 'Deja guía en UTP') } as Rec;
    const cleared = { ...withNote, block_coverages: assignCover(withNote, DATE, m!.blocks, null) } as Rec;
    expect(tramosOf({ ...d, absences: [cleared] }, cleared, DATE)[0]).toMatchObject({ cover: null, note: 'Deja guía en UTP' });
  });

  it('«No requiere» e «Inspectoría» cuentan como cubierto pero no suman reemplazos del mes', () => {
    const d = school();
    const a = d.absences[0]!;
    const blocks = d.blocks.filter((b) => b.user_id === 'usr_aus');
    const done = { ...a, block_coverages: [...assignCover(a, DATE, blocks.slice(0, 2), { special: 'inspectoria' }), ...assignCover(a, DATE, blocks.slice(2), { special: 'no_requiere' })] } as Rec;
    expect(daySummary({ ...d, absences: [done] }, DATE)).toMatchObject({ affected: 3, covered: 3 });
    expect(monthlyCounts([done], DATE).size).toBe(0);
  });

  it('reemplazo contratado: queda sin acción y quien reemplaza toma el horario del titular', () => {
    const base = school();
    const hired = r({ id: 'abs_9', user_id: 'usr_doc', date_from: DATE, kind: 'licencia', jornada: 'completa', replacement_mode: 'full_period', replacement_user_id: 'usr_nueva' });
    const d = school({ users: [...base.users, r({ id: 'usr_nueva', nombres: 'Nueva', apellidos: 'Reemplazo', status: 'active' })], absences: [...base.absences, hired] });
    expect(daySummary(d, DATE).noAction.map((a) => a.id)).toEqual(['abs_9']);
    expect(candidates(d, DATE, '08:00', '09:30', 'crs_4ma', 'abs_1').find((c) => c.id === 'usr_nueva')).toMatchObject({ group: 'DOC', replaces: 'usr_doc' });
  });

  it('explica por qué una ausencia de la tarde no deja cursos sin docente', () => {
    const d = school();
    const a = { ...d.absences[0]!, jornada: 'tarde' } as Rec;
    const d2 = { ...d, blocks: d.blocks.filter((b) => b.id !== 'blk_a3'), absences: [a] };
    expect(daySummary(d2, DATE).withoutClasses).toHaveLength(0);
    expect(tramosOf(d2, a, DATE)).toHaveLength(0);
    expect(noClassesReason(d2, a, DATE)).toMatch(/No tiene clases en el tramo registrado: solo tarde/);
  });
});

describe('detalle por hora y semanas lectivas', () => {
  it('lee subsecciones, filas con columnas y hora + actividad', () => {
    const items = parseDetail(['## E. Media', '08:10 | 2° Medios | Acto | Gimnasio', '09.45-11.15 Traje reciclado', 'Enseñanza Media']);
    expect(items).toEqual([
      { sub: 'E. Media' },
      { hora: '08:10', curso: '2° Medios', act: 'Acto', lugar: 'Gimnasio' },
      { hora: '09:45–11:15', curso: '', act: 'Traje reciclado', lugar: '' },
      { sub: 'Enseñanza Media' },
    ]);
    expect(startMinutes({ detail_lines: ['09:30 B', '08:00 A'] })).toBe(480);
    expect(startMinutes({ title: 'Sin hora' })).toBe(-1);
  });

  it('cuenta las semanas de clases sin los recesos', () => {
    const weeks = [
      r({ id: 'w1', inicio: '2026-03-02', fin: '2026-03-06', tipo: 'lectiva', semestre: 1 }),
      r({ id: 'w2', inicio: '2026-03-09', fin: '2026-03-13', tipo: 'receso', semestre: 1, etiqueta: 'Receso' }),
      r({ id: 'w3', inicio: '2026-03-16', fin: '2026-03-20', tipo: 'lectiva', semestre: 1 }),
    ];
    expect(schoolWeek(weeks, '2026-03-18')).toMatchObject({ n: 2, lectiva: true });
    expect(dayLine(weeks, '2026-03-18')).toBe('Miércoles 18 de marzo de 2026 · Semana 2 de clases · Sem. 1');
    expect(dayLine(weeks, '2026-03-11')).toBe('Miércoles 11 de marzo de 2026 · Receso');
    expect(schoolWeek(weeks, '2026-05-01')).toBeNull();
  });
});
