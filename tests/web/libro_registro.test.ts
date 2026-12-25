import { describe, expect, it } from 'vitest';
import {
  adjuntosDe,
  areaDocumentos,
  documentoData,
  adjuntosPorRegistro,
  admiteMarca,
  confidencialidad,
  coincideEstudiante,
  conteosPorEstudiante,
  faltantes,
  fechaCorta,
  filasEvento,
  nombreLista,
  notaAsistencia,
  opAcuerdo,
  opAnular,
  opsAsistencia,
  opsEditarEvento,
  opsNuevoEvento,
  pendientesDe,
  puedeEditarEvento,
  RAPIDOS,
  registros30,
  seguimientoEv,
  tipoDeEvento,
  TIPO,
  tiposDisponibles,
} from '../../apps/web/src/lib/libroRegistro';
import type { Rec } from '../../apps/web/src/lib/sync';
import { effectivePerms, type Role } from '../../backends/shared/rbac';

const u = (role: Role, extra: string[] = []) => ({ id: `usr_${role}`, role, perms: effectivePerms(role, extra, []) });
const ids = (role: Role, extra: string[] = []) => tiposDisponibles(u(role, extra)).map((t) => t.id);
const rec = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 4, ...extra });
let n = 0;
const makeId = (prefix: string) => `${prefix}${++n}`;

describe('tipos de registro por perfil', () => {
  it('el docente registra entrevistas, anotaciones y observaciones, pero no asistencia', () => {
    expect(ids('docente')).toEqual(['entrevista', 'anotacion_pos', 'anotacion_neg', 'observacion']);
    expect(ids('docente').some((t) => TIPO[t].destino === 'asistencia')).toBe(false);
  });

  it('el docente con libro.attendance_edit otorgado sí puede marcar asistencia', () => {
    expect(ids('docente', ['libro.attendance_edit'])).toEqual(expect.arrayContaining(['atraso', 'inasistencia', 'justificacion']));
  });

  it('el paradocente solo marca asistencia (no registra eventos)', () => {
    expect(ids('paradocente')).toEqual(['atraso', 'inasistencia', 'justificacion']);
  });

  it('enfermería solo registra atenciones de su área', () => {
    expect(ids('asistente_enfermeria')).toEqual(['enfermeria', 'accidente']);
  });

  it('el protocolo queda para quienes tienen un área que lo admite (convivencia), no para UTP ni docentes', () => {
    expect(ids('convivencia')).toContain('protocolo');
    expect(ids('directivo_utp')).not.toContain('protocolo');
    expect(ids('pie')).not.toContain('protocolo');
    expect(ids('directivo_utp')).toEqual(expect.arrayContaining(['atraso', 'inasistencia', 'justificacion']));
  });

  it('el registro rápido de Inicio sigue el orden de la plataforma anterior', () => {
    expect(RAPIDOS).toEqual(['entrevista', 'anotacion_pos', 'anotacion_neg', 'atraso', 'observacion']);
  });
});

describe('confidencialidad', () => {
  it('el protocolo siempre es reservado y no se puede cambiar', () => {
    expect(confidencialidad('protocolo', false, 'area')).toEqual({ value: 'restricted', locked: true });
    expect(confidencialidad('protocolo', null, 'area')).toEqual({ value: 'restricted', locked: true });
  });

  it('sin marcar, cada tipo usa su nivel del catálogo; «Registro sensible» elige área o reservado', () => {
    expect(confidencialidad('derivacion', null, 'area').value).toBe('area');
    expect(confidencialidad('anotacion', null, 'area').value).toBe('normal');
    expect(confidencialidad('anotacion', true, 'area').value).toBe('area');
    expect(confidencialidad('anotacion', true, 'restricted').value).toBe('restricted');
    expect(confidencialidad('anotacion', false, 'restricted').value).toBe('normal');
  });
});

describe('editar y anular', () => {
  const doc = u('docente');
  const otro = { ...u('docente'), id: 'usr_otro' };
  const utp = u('directivo_utp');
  const e = rec('sev_1', { author_id: doc.id, kind: 'anotacion', status: 'registrado' });

  it('solo el autor o libro.edit_fichas', () => {
    expect(puedeEditarEvento(doc, e)).toBe(true);
    expect(puedeEditarEvento(otro, e)).toBe(false);
    expect(puedeEditarEvento(utp, e)).toBe(true);
  });

  it('nunca sobre registros reservados (redactados) ni anulados, ni sin libro.create_events', () => {
    expect(puedeEditarEvento(utp, { ...e, restricted: true })).toBe(false);
    expect(puedeEditarEvento(doc, { ...e, status: 'anulado' })).toBe(false);
    expect(puedeEditarEvento({ ...u('paradocente'), id: doc.id }, e)).toBe(false);
  });

  it('anular es un cambio de estado con motivo (no se borra) y respeta expectedRev', () => {
    const op = opAnular({ ...e, summary: 'texto' }, '  Registrado por error ', doc.id, 1000);
    expect(op).toMatchObject({ table: 'student_events', op: 'upsert', id: 'sev_1', expectedRev: 4 });
    expect(op.data).toMatchObject({ status: 'anulado', summary: 'texto', anulacion: { motivo: 'Registrado por error', by: doc.id, at: 1000 } });
    expect(op.data).not.toHaveProperty('rev');
    expect(op.data).not.toHaveProperty('id');
  });

  it('editar conserva lo que el formulario no muestra y no reenvía la marca de redacción', () => {
    const prev = rec('sev_2', { author_id: doc.id, kind: 'anotacion', summary: 'antes', details: { polaridad: 'positiva', origen: 'x' }, flags: { adjunto: true }, attachments: ['evi_1'], restricted: false });
    const [op] = opsEditarEvento(prev, { tipo: TIPO.anotacion_pos, date: '2026-04-02', values: { detalle: 'después' }, nivel: 'normal', sharedWith: [], acuerdos: [], responsables: new Map(), userId: doc.id, userName: 'Paula Prueba' }, makeId);
    expect(op).toMatchObject({ id: 'sev_2', expectedRev: 4, data: { summary: 'después', date: '2026-04-02', attachments: ['evi_1'], flags: { adjunto: true }, details: { polaridad: 'positiva', origen: 'x' } } });
    expect(op!.data).not.toHaveProperty('restricted');
  });
});

describe('operaciones de registro', () => {
  it('un registro por estudiante, con sus acuerdos enlazados al registro', () => {
    const ops = opsNuevoEvento(
      {
        tipo: TIPO.entrevista,
        area: 'docente',
        date: '2026-04-01',
        values: { participantes: 'Apoderado', motivo: 'Rendimiento', desarrollo: 'Se conversa.' },
        students: [
          { id: 'stu_1', courseId: 'crs_1a' },
          { id: 'stu_2', courseId: 'crs_1a' },
        ],
        nivel: 'normal',
        sharedWith: ['usr_x'],
        acuerdos: [
          { texto: ' Revisar agenda ', responsableId: '', plazo: '2026-04-15' },
          { texto: '   ', responsableId: '', plazo: '' },
        ],
        responsables: new Map(),
        userId: 'usr_doc',
        userName: 'Paula Prueba',
      },
      makeId,
    );
    expect(ops.map((o) => o.table)).toEqual(['student_events', 'agreements', 'student_events', 'agreements']);
    const [ev, agr] = ops;
    expect(ev).toMatchObject({ op: 'upsert', expectedRev: 0, data: { kind: 'entrevista', area: 'docente', student_id: 'stu_1', course_id: 'crs_1a', summary: 'Se conversa.', confidentiality: 'normal', details: { participantes: 'Apoderado', motivo: 'Rendimiento' }, flags: { tiene_acuerdos: true } } });
    // shared_with solo acompaña a los reservados.
    expect(ev!.data).not.toHaveProperty('shared_with');
    expect(agr!.data).toMatchObject({ scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', event_id: ev!.id, text: 'Revisar agenda', due_date: '2026-04-15', responsible_id: 'usr_doc', responsible_name: 'Paula Prueba', status: 'pendiente' });
  });

  it('anotación negativa: polaridad en details; reservado con destinatarios', () => {
    const [ev] = opsNuevoEvento({ tipo: TIPO.anotacion_neg, area: 'docente', date: '2026-04-01', values: { detalle: 'Interrumpe' }, students: [{ id: 'stu_1', courseId: 'crs_1a' }], nivel: 'restricted', sharedWith: ['usr_x'], acuerdos: [], responsables: new Map(), userId: 'u', userName: '' }, makeId);
    expect(ev!.data).toMatchObject({ kind: 'anotacion', details: { polaridad: 'negativa' }, confidentiality: 'restricted', shared_with: ['usr_x'] });
  });

  it('accidente escolar lleva la marca de seguro escolar', () => {
    const [ev] = opsNuevoEvento({ tipo: TIPO.accidente, area: 'enfermeria', date: '2026-04-01', values: { motivo: 'Caída', intervencion: 'Curación' }, students: [{ id: 'stu_1', courseId: 'crs_1a' }], nivel: 'normal', sharedWith: [], acuerdos: [], responsables: new Map(), userId: 'u', userName: '' }, makeId);
    expect(ev!.data).toMatchObject({ kind: 'atencion', area: 'enfermeria', flags: { seguro_escolar: true } });
    expect(tipoDeEvento(rec('x', ev!.data ?? {}))).toBe('accidente');
  });

  it('valida obligatorios y el orden de fechas', () => {
    expect(faltantes(TIPO.entrevista, { participantes: 'Apoderado' })).toEqual(['motivo', 'desarrollo']);
    expect(faltantes(TIPO.suspension, { tipo_medida: 'x', motivo: 'y', fecha_inicio: '2026-04-10', fecha_termino: '2026-04-09' })).toEqual(['fecha_termino']);
  });

  it('asistencia: marca el día sobre el registro mensual existente y omite a quien ya está marcado', () => {
    const list = [rec('att_stu_1_202604', { student_id: 'stu_1', course_id: 'crs_1a', month: '2026-04', days: { '01': { st: 'P' } } }), rec('att_stu_2_202604', { student_id: 'stu_2', course_id: 'crs_1a', month: '2026-04', days: { '02': { st: 'T' } } })];
    const ops = opsAsistencia(
      list,
      '2026-04-02',
      [
        { id: 'stu_1', courseId: 'crs_1a' },
        { id: 'stu_2', courseId: 'crs_1a' },
        { id: 'stu_3', courseId: 'crs_1a' },
      ],
      'T',
    );
    expect(ops.map((o) => o.id)).toEqual(['att_stu_1_202604', 'att_stu_3_202604']);
    expect(ops[0]).toMatchObject({ table: 'attendance', expectedRev: 4, data: { days: { '01': { st: 'P' }, '02': { st: 'T' } } } });
    expect(ops[1]).toMatchObject({ expectedRev: 0, data: { student_id: 'stu_3', course_id: 'crs_1a', month: '2026-04', days: { '02': { st: 'T' } } } });
    expect(notaAsistencia(TIPO.atraso, { hora: '08:20', obs: 'Locomoción' })).toBe('Llegó a las 08:20 · Locomoción');
    expect(notaAsistencia(TIPO.inasistencia, { obs: 'x'.repeat(300) })).toHaveLength(200);
  });

  it('cerrar o reabrir un acuerdo deja historial', () => {
    const op = opAcuerdo(rec('agr_1', { status: 'pendiente', history: [{ at: 1 }] }), 'cumplido', 'usr_doc', 50);
    expect(op).toMatchObject({ table: 'agreements', id: 'agr_1', expectedRev: 4, data: { status: 'cumplido', history: [{ at: 1 }, { at: 50, by: 'usr_doc', from: 'pendiente', to: 'cumplido' }] } });
  });
});

describe('indicadores y listas', () => {
  const events = [
    rec('e1', { student_id: 'stu_1', kind: 'anotacion', details: { polaridad: 'positiva' }, date: '2026-04-01' }),
    rec('e2', { student_id: 'stu_1', kind: 'anotacion', details: { polaridad: 'negativa' }, date: '2026-04-02' }),
    rec('e3', { student_id: 'stu_1', kind: 'anotacion', details: { polaridad: 'negativa' }, date: '2026-04-02', status: 'anulado' }),
    rec('e4', { student_id: 'stu_1', kind: 'entrevista', date: '2026-01-10' }),
    rec('e5', { student_id: 'stu_2', kind: 'anotacion', restricted: true, date: '2026-04-02' }),
  ];
  const attendance = [rec('att_stu_1_202604', { student_id: 'stu_1', month: '2026-04', days: { '01': { st: 'T' }, '02': { st: 'A' }, '03': { st: 'P' } }, totals: { atrasos: 1, ausentes: 1 } })];

  it('columnas A+, A−, Atr., Ina. y Ent. sin anulados ni reservados', () => {
    const c = conteosPorEstudiante(events, attendance);
    expect(c.get('stu_1')).toEqual({ pos: 1, neg: 1, atr: 1, ina: 1, ent: 1 });
    expect(c.get('stu_2')).toEqual({ pos: 0, neg: 0, atr: 0, ina: 0, ent: 0 });
  });

  it('registros de los últimos 30 días, con atrasos e inasistencias del día', () => {
    expect(registros30(events, attendance, '2026-04-05')).toEqual({ total: 3 + 2, atrasos: 1, inasistencias: 1, negativas: 1 });
  });

  it('pendientes: acuerdos abiertos propios, primero los de plazo más cercano', () => {
    const agr = [
      rec('a1', { responsible_id: 'usr_doc', status: 'pendiente', due_date: '' }),
      rec('a2', { responsible_id: 'usr_doc', status: 'pendiente', due_date: '2026-04-03' }),
      rec('a3', { responsible_id: 'usr_doc', status: 'cumplido', due_date: '2026-04-01' }),
      rec('a4', { responsible_id: 'usr_otro', status: 'pendiente', due_date: '2026-04-01' }),
      rec('a5', { responsible_id: 'usr_doc', status: 'pendiente', kind: 'entrevista', due_date: '2026-04-01' }),
    ];
    expect(pendientesDe(agr, 'usr_doc').map((a) => a.id)).toEqual(['a2', 'a1']);
  });

  it('filas del registro: datos breves, texto principal y datos migrados sin claves internas', () => {
    const filas = filasEvento(rec('e', { kind: 'entrevista', summary: 'Se conversa.', details: { participantes: 'Apoderado', tipo_original: 'Entrevista apoderado', origen: 'migracion_prototipo', compromisos: 'Traer materiales' } }));
    expect(filas.map((f) => f.label)).toEqual(['Con quién', 'Motivo', 'Desarrollo', 'Compromisos']);
    expect(filas[1]!.value).toBe('Entrevista apoderado');
  });

  it('búsqueda por nombre sin tildes o por RUN, y nombre en orden de lista', () => {
    const st = rec('stu_1', { nombres: 'Ána Paula', apellido_paterno: 'Prueba', apellido_materno: 'Ficticia', rut: '11111111K' });
    expect(nombreLista(st)).toBe('Prueba Ficticia Ána Paula');
    expect(coincideEstudiante(st, 'ana prueba')).toBe(true);
    expect(coincideEstudiante(st, '11.111')).toBe(true);
    expect(coincideEstudiante(st, '22.222')).toBe(false);
    expect(fechaCorta('2026-09-07')).toBe('7 sep 2026');
  });
});

describe('archivo adjunto y marca de seguimiento', () => {
  const base = { area: 'docente', date: '2026-04-01', students: [{ id: 'stu_1', courseId: 'crs_1a' }], sharedWith: [], acuerdos: [], responsables: new Map<string, string>(), userId: 'usr_doc', userName: 'Paula Prueba' };

  it('solo en los tipos cuyo catálogo los admite; nunca en la asistencia', () => {
    for (const t of ['entrevista', 'anotacion_pos', 'anotacion_neg', 'observacion', 'atencion', 'enfermeria'] as const) expect(admiteMarca(TIPO[t], 'requiere_seguimiento')).toBe(true);
    for (const t of ['carta', 'protocolo', 'suspension', 'derivacion', 'atraso'] as const) expect(admiteMarca(TIPO[t], 'requiere_seguimiento')).toBe(false);
    expect(admiteMarca(TIPO.carta, 'adjuntar_archivo')).toBe(true);
    expect(admiteMarca(TIPO.atraso, 'adjuntar_archivo')).toBe(false);
  });

  it('la marca queda en flags; en un tipo que no la admite se ignora', () => {
    const [ev] = opsNuevoEvento({ ...base, tipo: TIPO.anotacion_neg, values: { detalle: 'x' }, nivel: 'normal', seguimiento: true, adjunto: true }, makeId);
    expect(ev!.data).toMatchObject({ flags: { requiere_seguimiento: true, adjuntar_archivo: true } });
    expect(seguimientoEv(rec('x', ev!.data ?? {}))).toBe(true);
    const [carta] = opsNuevoEvento({ ...base, tipo: TIPO.carta, values: { tipo_carta: 'compromiso', detalle: 'x' }, nivel: 'normal', seguimiento: true }, makeId);
    expect(carta!.data!.flags).not.toHaveProperty('requiere_seguimiento');
  });

  it('al editar se puede quitar la marca; sin indicarla se conserva', () => {
    const prev = rec('sev_9', { author_id: 'usr_doc', kind: 'observacion', summary: 'a', details: {}, flags: { requiere_seguimiento: true } });
    const input = { tipo: TIPO.observacion, date: '2026-04-01', values: { texto: 'b' }, nivel: 'normal' as const, sharedWith: [], acuerdos: [], responsables: new Map<string, string>(), userId: 'usr_doc', userName: '' };
    expect(opsEditarEvento(prev, { ...input, seguimiento: false }, makeId)[0]!.data!.flags).not.toHaveProperty('requiere_seguimiento');
    expect(opsEditarEvento(prev, input, makeId)[0]!.data!.flags).toMatchObject({ requiere_seguimiento: true });
  });

  it('un adjunto por registro, con la confidencialidad, el área y los destinatarios del registro', () => {
    const ops = opsNuevoEvento({ ...base, students: [{ id: 'stu_1', courseId: 'crs_1a' }, { id: 'stu_3', courseId: 'crs_2a' }], tipo: TIPO.entrevista, values: { participantes: 'Apoderado', motivo: 'x', desarrollo: 'y' }, nivel: 'restricted', sharedWith: ['usr_x'], acuerdos: [{ texto: 'Revisar', responsableId: '', plazo: '' }], adjunto: true }, makeId);
    const adj = adjuntosDe(ops, { name: 'acta.pdf', type: 'application/pdf' }, makeId);
    const evs = ops.filter((o) => o.table === 'student_events');
    expect(adj).toHaveLength(2);
    expect(adj[1]).toMatchObject({ scope_type: 'student', scope_id: 'stu_3', student_id: 'stu_3', course_id: 'crs_2a', event_id: evs[1]!.id, kind: 'respaldo', title: 'acta.pdf', name: 'acta.pdf', mimeType: 'application/pdf', confidentiality: 'restricted', area: 'docente', shared_with: ['usr_x'] });
    expect(String(adj[0]!.id)).toMatch(/^ev_/);
    expect(JSON.stringify(adj)).not.toContain('dataBase64');
    const normal = adjuntosDe(opsNuevoEvento({ ...base, tipo: TIPO.observacion, values: { texto: 'x' }, nivel: 'normal', sharedWith: ['usr_x'] }, makeId), { name: 'a.png', type: '' }, makeId);
    expect(normal[0]).toMatchObject({ confidentiality: 'normal', mimeType: 'application/octet-stream' });
    expect(normal[0]).not.toHaveProperty('shared_with');
  });

  it('editar la confidencialidad del registro actualiza sus adjuntos; si no cambia, no los toca', () => {
    const ev = rec('sev_7', { author_id: 'usr_doc', kind: 'observacion', area: 'docente', summary: 'a', details: {}, flags: {}, confidentiality: 'normal', student_id: 'stu_1', course_id: 'crs_1a' });
    const adj = rec('ev_7', { event_id: 'sev_7', confidentiality: 'normal', area: 'docente', drive_id: 'x', uploaded_by: 'usr_doc' });
    const otro = rec('ev_8', { event_id: 'sev_otro', confidentiality: 'normal', area: 'docente' });
    const input = { tipo: TIPO.observacion, date: '2026-04-01', values: { texto: 'a' }, sharedWith: [], acuerdos: [], responsables: new Map<string, string>(), userId: 'usr_doc', userName: '', adjuntos: [adj, otro] };
    expect(opsEditarEvento(ev, { ...input, nivel: 'normal' }, makeId)).toHaveLength(1);
    const ops = opsEditarEvento(ev, { ...input, nivel: 'area' }, makeId);
    expect(ops[1]).toMatchObject({ table: 'evidences', id: 'ev_7', expectedRev: 4, data: { confidentiality: 'area', area: 'docente', event_id: 'sev_7' } });
    expect(ops[1]!.data).not.toHaveProperty('rev');
    expect(adjuntosPorRegistro([adj, otro]).get('sev_7')).toEqual([adj]);
  });
});

describe('documentos de la ficha', () => {
  it('llevan el área principal del perfil; en el curso siempre son normales', () => {
    const d = documentoData(u('pie'), { scope: 'student', scopeId: 'stu_1', courseId: 'crs_1a', studentId: 'stu_1', file: { name: 'x.pdf', type: '' }, title: '  ', confidentiality: 'area' }, makeId);
    expect(d).toMatchObject({ scope_type: 'student', student_id: 'stu_1', course_id: 'crs_1a', kind: 'documento', title: 'x.pdf', confidentiality: 'area', area: 'pie', mimeType: 'application/octet-stream' });
    const c = documentoData(u('directivo_utp'), { scope: 'course', scopeId: 'crs_1a', courseId: 'crs_1a', file: { name: 'acta.pdf', type: 'application/pdf' }, title: 'Acta', confidentiality: 'restricted' }, makeId);
    expect(c).toMatchObject({ scope_type: 'course', confidentiality: 'normal', area: 'utp', title: 'Acta' });
    expect(c).not.toHaveProperty('student_id');
    expect(areaDocumentos(u('paradocente'))).toBe('inspectoria');
  });
});
