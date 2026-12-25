import { describe, expect, it } from 'vitest';
import { accionesDe, faltaDe, porCurso, type FuentesFalta } from '../../apps/web/src/lib/libroMisAcciones';
import type { Rec } from '../../apps/web/src/lib/sync';

let n = 0;
const rec = (id: string, d: Record<string, unknown> = {}): Rec => ({ id, rev: ++n, ...d }) as Rec;
const ev = (id: string, d: Record<string, unknown> = {}) => rec(id, { student_id: 'stu_1', course_id: 'crs_1a', date: '2026-05-04', area: 'docente', kind: 'observacion', author_id: 'yo', confidentiality: 'normal', status: 'registrado', summary: `texto de ${id}`, details: {}, ...d });

const f: FuentesFalta = {
  year: 2026,
  hoy: '2026-06-10',
  rapido: false,
  config: [],
  cursos: [rec('crs_1a', { name: '1° Básico A', orden: 1 }), rec('crs_2a', { name: '2° Básico A', orden: 2 })],
  events: [
    ev('obs'),
    ev('ajena', { author_id: 'otra' }),
    ev('anulada', { status: 'anulado' }),
    // De otra persona y reservado: el servidor lo entrega sin autor.
    ev('res', { restricted: true, author_id: undefined, summary: 'SECRETO' }),
    ev('ent', { kind: 'entrevista', date: '2026-05-10', access_requests: [{ user_id: 'otra', motivo: 'm', at: 1, estado: 'pendiente' }] }),
    ev('carta', { kind: 'carta', area: 'convivencia', status: 'impresa', course_id: 'crs_2a', carta: { titulo: 'Compromiso' } }),
    ev('firmada', { kind: 'carta', area: 'convivencia', status: 'firmada', carta: { titulo: 'Lista', firma_papel: true } }),
  ],
  courseEvents: [rec('reu', { kind: 'reunion_lineal', title: 'Reunión de nivel', course_id: 'crs_1a', date: '2026-04-01', author_id: 'yo' })],
  plans: [
    rec('mio', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', type: 'apoyo', area: 'utp', status: 'vigente', objective: 'objetivo', responsible_id: 'yo', desde: '2026-04-01', signatures: [{ cargo: 'Apoderado', nombre: '', fecha: '' }] }),
    rec('otro', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', type: 'apoyo', area: 'utp', status: 'vigente', responsible_id: 'otra', actions: [{ texto: 'Tutoría', responsable_id: 'yo', plazo: '2026-06-01', estado: 'pendiente' }, { texto: 'Hecha', responsable_id: 'yo', estado: 'cumplida' }] }),
    rec('reservado', { scope_type: 'student', scope_id: 'stu_1', restricted: true, actions: [{ texto: 'SECRETO', responsable_id: 'yo', plazo: '2026-06-01' }] }),
  ],
  evidences: [rec('doc', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', kind: 'informe', title: 'Informe', date: '2026-05-02', uploaded_by: 'yo' })],
  agreements: [
    rec('a1', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', text: 'Más adelante', status: 'pendiente', due_date: '2026-07-01', responsible_id: 'yo' }),
    rec('a2', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', text: 'Vencido', status: 'pendiente', due_date: '2026-06-01', responsible_id: 'yo' }),
    rec('a3', { text: 'De otra persona', status: 'pendiente', due_date: '2026-06-01', responsible_id: 'otra' }),
    rec('cita', { kind: 'entrevista', scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', status: 'pendiente', due_date: '2026-06-05', responsible_id: 'yo' }),
  ],
  sections: [
    rec('cse_1', { course_id: 'crs_2a', ficha: 'traspaso_2026', seccion: 'fort_ped', responsible_id: 'yo', status: 'pendiente' }),
    rec('cse_2', { course_id: 'crs_2a', ficha: 'traspaso_2026', seccion: 'des_ped', responsible_id: 'yo', status: 'lista' }),
  ],
};
const TODO = { grupo: '' as const, desde: '2026-01-01', hasta: '2026-12-31', q: '' };

describe('Mis acciones', () => {
  const l = accionesDe('yo', f);
  it('reúne solo lo propio, sin anulados ni reservados ajenos', () => {
    expect(l.map((a) => a.id).sort()).toEqual(['carta', 'doc', 'ent', 'firmada', 'mio', 'obs', 'reu']);
    expect(JSON.stringify(l)).not.toContain('SECRETO');
  });
  it('agrupa por curso y filtra por tipo, período y texto', () => {
    expect(porCurso(l, TODO, f.cursos, () => 'Ana Ñúñez').map((g) => [g.course?.id, g.items.length])).toEqual([['crs_1a', 6], ['crs_2a', 1]]);
    expect(porCurso(l, { ...TODO, grupo: 'convivencia' }, f.cursos, () => '').flatMap((g) => g.items.map((a) => a.id)).sort()).toEqual(['carta', 'firmada']);
    expect(porCurso(l, { ...TODO, desde: '2026-05-10' }, f.cursos, () => '').flatMap((g) => g.items.map((a) => a.id))).toEqual(['ent']);
    expect(porCurso(l, { ...TODO, q: 'nunez OBS' }, f.cursos, () => 'Ana Ñúñez').flatMap((g) => g.items.map((a) => a.id))).toContain('obs');
  });
  it('cada una se abre o se imprime en su área', () => {
    const de = (id: string) => l.find((a) => a.id === id)!;
    expect(de('ent').rutaImprimir).toBe('/libro/entrevistas/ficha/ent');
    expect(de('reu').ruta).toBe('/libro/reuniones/reu');
    expect(de('mio').ruta).toBe('/estudiantes/stu_1');
    expect(de('obs')).toMatchObject({ ruta: '', rutaImprimir: '' });
  });
});

describe('lo que falta', () => {
  const l = faltaDe('yo', f);
  const ids = (g: string) => l.filter((x) => x.grupo === g).map((x) => x.id);
  it('acuerdos, citas y solicitudes propias, lo vencido primero', () => {
    expect(ids('acuerdos')).toEqual(['a2', 'a1']);
    expect(ids('entrevistas')).toEqual(['cita', 'ent/otra']);
    expect(l[0]!.vencida).toBe(true);
  });
  it('secciones de traspaso sin terminar, aunque el curso no sea propio', () => {
    expect(ids('traspaso')).toEqual(['cse_1']);
    expect(l.find((x) => x.id === 'cse_1')!.ruta).toBe('/libro/traspaso/curso/crs_2a/2026');
  });
  it('firmas pendientes y acciones de planes, nunca de un plan reservado', () => {
    expect(ids('firmas').sort()).toEqual(['carta', 'mio', 'sin_copia']);
    expect(ids('planes')).toEqual(['otro/0']);
    expect(JSON.stringify(l)).not.toContain('SECRETO');
  });
});
