import { describe, expect, it } from 'vitest';
import { anteriores, asignacionActa, cartasDeActa, datosVersion, documentosDe, esActa, estudiantesDe, opReasignar, opsReemplazo, puedeEditarDoc, textoWord, tipoDocumento, vigentes, vistaDe } from '../../apps/web/src/lib/libroDocumentos';
import { antecedentes, areaPlan, estadoPlan, faltaPlan, filasPie, leerPlan, leerPropuesta, logro, nombrePlan, opParticipante, opPlan, participaEnPlan, planNuevo, puedeEditarPlan, tipoPlan, tiposPosibles, vencePlan } from '../../apps/web/src/lib/libroPlanes';
import type { Rec } from '../../apps/web/src/lib/sync';

const rec = (id: string, data: Record<string, unknown> = {}): Rec => ({ id, rev: 2, ...data }) as Rec;
const PIE = { id: 'usr_pie', role: 'pie', perms: ['libro.view_fichas', 'libro.create_events'] };
const DOC = { id: 'usr_doc', role: 'docente', perms: ['libro.view_fichas', 'libro.create_events'] };
const UTP = { id: 'usr_utp', role: 'directivo_utp', perms: ['libro.view_fichas', 'libro.create_events', 'libro.edit_fichas'] };
const HOY = '2026-06-15';
const alcance = { scope: 'student' as const, id: 'stu_1', courseId: 'crs_1a' };

describe('planes', () => {
  it('reconoce los tipos de la plataforma anterior y conserva su rótulo', () => {
    const t = (type: string, area: string) => tipoPlan(rec('p', { type, area, scope_type: 'student' }));
    expect(t('PAI (Plan de Apoyo Individual)', 'pie')).toBe('pai');
    expect(t('PACI', 'pie')).toBe('paci');
    expect(t('Plan de Acompañamiento (Dec. 67)', 'utp')).toBe('dec67');
    // De otra área no se fuerza el tipo: el servidor lo rechazaría al guardar.
    expect(t('Plan de Acompañamiento (Dec. 67)', 'docente')).toBe('apoyo');
    expect(tipoPlan(rec('p', { type: '', scope_type: 'course' }))).toBe('curso');
    expect(nombrePlan(rec('p', { type: 'PACI', area: 'pie' }))).toBe('PACI');
    expect(nombrePlan(rec('p', { type: 'PACI', area: 'pie', restricted: true }))).toBe('Plan reservado');
    expect(estadoPlan(rec('p', { status: 'activo' }))).toBe('vigente');
  });
  it('lee lo migrado sin perder datos al guardar', () => {
    const p = rec('p', { type: 'PAI (Plan de Apoyo Individual)', area: 'pie', status: 'activo', objective: 'O', strategies: ['uno'], date: '2026-04-01', legado: 7, scope_type: 'student', scope_id: 'stu_1' });
    const op = opPlan(p, leerPlan(p), alcance, 'p');
    expect(op).toMatchObject({ expectedRev: 2, data: { type: 'PAI (Plan de Apoyo Individual)', status: 'vigente', legado: 7, strategies: ['uno'], desde: '2026-04-01' } });
    expect(op.data).not.toHaveProperty('rev');
  });
  it('cada perfil crea los suyos: PIE los PIE, UTP los académicos y del Decreto 67', () => {
    const ids = (u: typeof PIE) => tiposPosibles(u, 'student').map((t) => t.id);
    expect(ids(PIE)).toEqual(['apoyo', 'pai', 'paci']);
    expect(ids(DOC)).toEqual(['apoyo']);
    expect(ids(UTP)).toContain('dec67');
    expect(areaPlan(UTP, 'paci')).toBe('pie');
    expect(tiposPosibles(PIE, 'course').map((t) => t.id)).toEqual(['curso']);
    expect(puedeEditarPlan(DOC, rec('p', { area: 'pie' }))).toBe(false);
    expect(puedeEditarPlan(PIE, rec('p', { area: 'pie' }))).toBe(true);
    expect(puedeEditarPlan(UTP, rec('p', { area: 'pie', restricted: true }))).toBe(false);
  });
  it('un plan PIE nace reservado y lo ven su equipo y sus responsables', () => {
    const d = planNuevo('pai', 'pie', HOY);
    expect(d.confidentiality).toBe('area');
    d.participantes = ['usr_x'];
    d.actions = [{ texto: 'Apoyo', indicador: '', responsable_id: 'usr_doc', responsable: 'D', plazo: '', estado: 'pendiente', bitacora: [] }];
    const op = opPlan(null, d, alcance, 'pln_1');
    expect(op.data!.shared_with).toEqual(['usr_x', 'usr_doc']);
    expect(leerPlan({ id: 'pln_1', rev: 1, ...op.data } as Rec).participantes).toEqual(['usr_x']);
  });
  it('conserva y muestra lo que cargó la migración, aunque no tenga campo propio', () => {
    const p = rec('p', { type: 'pai', type_label: 'PAI (Plan de Apoyo Individual)', area: 'pie', status: 'vigente', objective: '', responsible_id: 'usr_pie', scope_type: 'student', actions: [{ texto: 'A', ambito: 'Académico', estrategia: 'E', estado: 'pendiente' }], signatures: [{ cargo: 'Coordinación', nombre: '', incluir: true }], details: { responsable: 'R', redes: ['uno', 'dos'], asignaturas: 'Lenguaje, Matemática', estrategias: [{ ambito: 'Familiar', descripcion: 'D' }], paci: { tipoAdecuacion: { selecciones: ['Acceso'] } } } });
    expect(nombrePlan(p)).toBe('PAI (Plan de Apoyo Individual)');
    const d = leerPlan(p);
    expect(d.asignaturas).toEqual([{ nombre: 'Lenguaje' }, { nombre: 'Matemática' }]);
    expect(d.details.redes).toBe('uno\ndos');
    const data = opPlan(p, d, alcance, 'p').data!;
    expect(data).toMatchObject({ type: 'pai', responsible_id: 'usr_pie', actions: [{ ambito: 'Académico', estrategia: 'E' }], signatures: [{ incluir: true }], details: { estrategias: [{ descripcion: 'D' }], paci: { tipoAdecuacion: { selecciones: ['Acceso'] } } } });
    expect(antecedentes(p)).toContainEqual({ titulo: 'Estrategias', lineas: ['Ambito: Familiar · Descripcion: D'] });
    expect(antecedentes({ ...p, restricted: true })).toEqual([]);
  });
  it('un participante solo cambia su avance y su valoración', () => {
    const p = rec('p', {
      area: 'pie',
      objective: 'O',
      actions: [{ texto: 'A', responsable_id: 'usr_doc', estado: 'pendiente' }, { texto: 'B', responsable_id: 'usr_pie', estado: 'pendiente' }],
      evaluation: [{ criterio: 'C', valores: { usr_pie: 3 } }],
    });
    expect(participaEnPlan(DOC, p)).toBe(true);
    const d = leerPlan(p);
    d.objective = 'otro';
    d.actions = d.actions.map((a) => ({ ...a, estado: 'cumplida' as const }));
    d.evaluation = [{ criterio: 'C', valores: { usr_pie: 5, usr_doc: 4 } }];
    const data = opParticipante(p, d, 'usr_doc').data!;
    expect(data).toMatchObject({ objective: 'O', actions: [{ estado: 'cumplida' }, { estado: 'pendiente' }], evaluation: [{ valores: { usr_pie: 3, usr_doc: 4 } }] });
  });
  it('dice qué falta y qué vence', () => {
    const d = planNuevo('dec67', 'utp', HOY);
    expect(faltaPlan(d)).toEqual(['Objetivo', 'Acciones o estrategias', 'Aprobación', 'Socialización con la familia', 'Firmas']);
    d.hasta = '2026-06-20';
    d.actions = [{ texto: 'A', indicador: '', responsable_id: '', responsable: '', plazo: '2026-06-01', estado: 'pendiente', bitacora: [] }];
    expect(vencePlan(d, HOY, 30).map((v) => v.tono)).toEqual(['warn', 'danger']);
    expect(vencePlan({ ...d, status: 'cerrado' }, HOY, 30)).toEqual([]);
    expect(logro([{ criterio: 'x', valores: { a: 5, b: 3 } }])).toBe(80);
    expect(logro([])).toBeNull();
  });
  it('vista PIE: cuenta lo reservado sin mostrar nada de su contenido', () => {
    const st = [rec('stu_1', { flags: { pie: true } }), rec('stu_2'), rec('stu_3')];
    const filas = filasPie(
      st,
      {
        plans: [rec('p1', { student_id: 'stu_1', area: 'pie', type: 'pai', restricted: true })],
        evidences: [rec('e1', { student_id: 'stu_2', area: 'pie', restricted: true, vence: '2026-06-01' }), rec('e2', { student_id: 'stu_2', area: 'pie', title: 'Informe', vence: '2026-06-01' }), rec('e3', { student_id: 'stu_3', area: 'docente' })],
        events: [],
      },
      HOY,
      30,
    );
    expect(filas.map((f) => f.student.id)).toEqual(['stu_1', 'stu_2']);
    expect(filas[0]).toMatchObject({ reservados: 1, falta: [], vence: [] });
    expect(filas[1]!.falta).toEqual(['PAI o PACI vigente']);
    expect(filas[1]!.vence).toHaveLength(1);
  });
  it('lee la propuesta de la IA aunque traiga formato', () => {
    expect(leerPropuesta('Claro:\n**OBJETIVO:** Leer mejor\n- ESTRATEGIA 1: Lectura diaria\nACCIÓN: Taller | Asiste a 8 sesiones')).toEqual({ objective: 'Leer mejor', strategies: ['Lectura diaria'], actions: [{ texto: 'Taller', indicador: 'Asiste a 8 sesiones' }] });
  });
});

describe('documentos', () => {
  const v1 = rec('ev_1', { student_id: 'stu_1', course_id: 'crs_1a', scope_type: 'student', scope_id: 'stu_1', kind: 'informe', title: 'Informe', area: 'pie', confidentiality: 'area', shared_with: ['usr_doc'], vence: '2026-12-01' });
  it('reemplazar hereda acceso y vencimiento, y conserva la versión anterior', () => {
    expect(datosVersion(v1, { name: 'b.pdf', type: 'application/pdf' }, 'ev_2')).toMatchObject({ id: 'ev_2', confidentiality: 'area', area: 'pie', shared_with: ['usr_doc'], title: 'Informe' });
    const v2 = rec('ev_2', { student_id: 'stu_1' });
    const [nuevo, viejo] = opsReemplazo(v1, v2, HOY);
    expect(nuevo!.data).toMatchObject({ reemplaza_a: 'ev_1', version: 2, vence: '2026-12-01' });
    expect(viejo!.data).toMatchObject({ reemplazado_por: 'ev_2', version: 1 });
    const list = [rec('ev_1', viejo!.data!), rec('ev_2', nuevo!.data!)];
    expect(vigentes(list).map((e) => e.id)).toEqual(['ev_2']);
    expect(anteriores(list, list[1]!).map((e) => e.id)).toEqual(['ev_1']);
    // Si se elimina la nueva, la anterior vuelve a mostrarse.
    expect(vigentes([list[0]!]).map((e) => e.id)).toEqual(['ev_1']);
  });
  it('actas de uno o varios estudiantes del mismo curso, con historial al cambiar', () => {
    const uno = asignacionActa({ students: [{ id: 'stu_1', courseId: 'crs_1a' }], cartaIds: ['sev_1'] });
    expect(uno).toMatchObject({ scope_type: 'student', student_id: 'stu_1', event_id: 'sev_1' });
    const varios = asignacionActa({ students: [{ id: 'stu_1', courseId: 'crs_1a' }, { id: 'stu_2', courseId: 'crs_1a' }], cartaIds: ['sev_1', 'sev_2'] });
    const acta = rec('ev_9', { kind: 'acta_firmada', ...varios });
    expect(estudiantesDe(acta)).toEqual(['stu_1', 'stu_2']);
    expect(cartasDeActa(acta)).toEqual(['sev_1', 'sev_2']);
    expect(documentosDe([acta], 'stu_2')).toHaveLength(1);
    expect(() => asignacionActa({ students: [{ id: 'stu_1', courseId: 'crs_1a' }, { id: 'stu_3', courseId: 'crs_2a' }], cartaIds: [] })).toThrow();
    const op = opReasignar(acta, { students: [{ id: 'stu_3', courseId: 'crs_2a' }], cartaIds: [] }, 'usr_utp', 5);
    expect(op.data).toMatchObject({ student_id: 'stu_3', course_id: 'crs_2a', student_ids: [], historial_asignacion: [{ at: 5, by: 'usr_utp', student_ids: ['stu_1', 'stu_2'], carta_ids: ['sev_1', 'sev_2'] }] });
    expect(esActa(rec('x', { kind: 'Acta o Compromiso Firmado' }))).toBe(true);
  });
  it('tipos, permisos y vista previa', () => {
    expect(tipoDocumento('informe_familia')).toBe('Informe a la familia');
    expect(tipoDocumento('tdo_1', [{ id: 'tdo_1', label: 'Informe social' }])).toBe('Informe social');
    expect(tipoDocumento('Documento PIE')).toBe('Documento PIE');
    expect(puedeEditarDoc(DOC, rec('e', { uploaded_by: 'usr_doc' }))).toBe(true);
    expect(puedeEditarDoc(DOC, rec('e', { uploaded_by: 'usr_pie' }))).toBe(false);
    expect(puedeEditarDoc(UTP, rec('e', { restricted: true }))).toBe(false);
    expect(['a.pdf', 'b.docx', 'c.txt', 'd.xlsx'].map((n) => vistaDe('', n))).toEqual(['pdf', 'word', 'texto', 'otro']);
    // SVG podría traer código: no se previsualiza.
    expect(vistaDe('image/svg+xml', 'x.svg')).toBe('otro');
    expect(textoWord('<w:body><w:p><w:r><w:t>Hola &amp; chao</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body>')).toEqual(['Hola & chao', 'A | B']);
  });
});
