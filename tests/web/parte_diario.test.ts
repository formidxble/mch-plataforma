import { describe, expect, it } from 'vitest';
import { courseShort, parteDiario, parteHtml, parteText, type ParteInput } from '../../apps/web/src/lib/parteDiario';
import type { Rec } from '../../apps/web/src/lib/sync';

const DAY = '2026-10-14'; // miércoles
const rec = (r: Record<string, unknown>) => ({ rev: 1, updated_at: '', ...r }) as unknown as Rec;

function data(over: Partial<ParteInput> = {}): ParteInput {
  return {
    users: [rec({ id: 'usr_a', nombres: 'Paula', apellidos: 'Prueba', status: 'active' }), rec({ id: 'usr_b', nombres: 'Mario', apellidos: 'Inventado', status: 'active' })],
    courses: [rec({ id: 'crs_4ma', name: '4° Medio A', status: 'activo' })],
    blocks: [rec({ id: 'blk_1', user_id: 'usr_a', course_id: 'crs_4ma', day: 3, start: '08:00', end: '09:30', type: 'clase', subject: 'Inglés' })],
    absences: [],
    suspensions: [],
    matrix: [],
    events: [],
    ...over,
  } as ParteInput;
}
const absence = (over: Record<string, unknown> = {}) => rec({ id: 'abs_1', user_id: 'usr_a', kind: 'licencia', date_from: DAY, date_to: DAY, jornada: 'completa', replacement_mode: 'blocks', block_coverages: [], ...over });

describe('parte diario', () => {
  it('abrevia los cursos', () => {
    expect(['4° Medio A', '6° Básico B', 'Kínder A', 'Pre Kínder B', 'Taller'].map(courseShort)).toEqual(['4ºMA', '6ºB', 'KA', 'PKB', 'Taller']);
  });

  it('agrupa las ausencias por motivo y marca los bloques sin cubrir', () => {
    const groups = parteDiario(data({ absences: [absence(), absence({ id: 'abs_2', user_id: 'usr_b', kind: 'administrativo' })] }), DAY);
    expect(groups.map((g) => g.title)).toEqual(['Licencias médicas', 'Administrativos']);
    expect(groups[0]!.rows).toEqual([{ who: 'Paula Prueba', lines: [{ text: '08:00–09:30 (4ºMA)', pending: true }] }]);
    expect(groups[1]!.rows[0]).toMatchObject({ who: 'Mario Inventado', lines: [{ text: 'Sin clases que cubrir' }], muted: true });
    expect(parteText('Parte diario', 'Miércoles', groups)).toContain('- Paula Prueba: 08:00–09:30 (4ºMA) POR DEFINIR');
  });

  it('no incluye ausencias ni actividades de otros días', () => {
    const groups = parteDiario(data({ absences: [absence({ date_from: '2026-10-15', date_to: '2026-10-15' })], events: [rec({ id: 'cal_1', date: '2026-10-15', title: 'Otro día' })] }), DAY);
    expect(groups).toEqual([]);
    expect(parteText('Parte diario', 'Miércoles', groups)).toContain('Sin novedades registradas.');
  });

  it('ordena las actividades: todo el día, estudiantes por hora y funcionarios por hora', () => {
    const ev = (id: string, title: string, section: string, time: string) => rec({ id, date: DAY, title, section, time, detail_lines: [] });
    const [g] = parteDiario(data({ events: [ev('c1', 'Reunión', 'UTP', '08:00'), ev('c2', 'Recreo', 'ESTUDIANTES', '09:30-09:50'), ev('c3', 'Aniversario', 'COLEGIO', '')] }), DAY);
    expect(g!.rows.map((r) => [r.who, r.lines[0]!.text])).toEqual([
      ['Todo el día', 'Aniversario'],
      ['09:30–09:50', 'Recreo'],
      ['08:00', 'Reunión'],
    ]);
  });

  it('escapa el HTML del correo', () => {
    const html = parteHtml('Parte', 'Hoy', [{ title: 'Actividades del día', rows: [{ who: '08:00', lines: [{ text: '<img src=x> & "acto"' }] }] }]);
    expect(html).toContain('&lt;img src=x&gt; &amp; &quot;acto&quot;');
    expect(html).not.toContain('<img');
  });
});
