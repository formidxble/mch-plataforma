import { describe, expect, it } from 'vitest';
import { anioEscolar } from '../../apps/web/src/lib/libroAsistencia';
import { armarInforme, defInforme, hojasInforme, informeRegistro, INFORMES, nombreArchivo, PARTES_FICHA, veFuncionarios, type Fuentes, type Informe, type Opciones, type TipoInforme } from '../../apps/web/src/lib/libroInformes';
import { armarPresentacion, MAX_BARRAS, MAX_FILAS, partirTexto, PRESENTACIONES, type OpcionesPresentacion } from '../../apps/web/src/lib/libroPresentaciones';
import { nivelReserva, origenDe, separar, temaDe } from '../../apps/web/src/lib/libroReserva';
import type { Rec } from '../../apps/web/src/lib/sync';

let n = 0;
const rec = (id: string, d: Record<string, unknown> = {}): Rec => ({ id, rev: ++n, ...d }) as Rec;
const ev = (id: string, student_id: string, d: Record<string, unknown> = {}) => rec(id, { student_id, course_id: student_id === 'stu_3' ? 'crs_2a' : 'crs_1a', date: '2026-05-04', area: 'docente', kind: 'observacion', author_id: 'usr_d', confidentiality: 'normal', status: 'registrado', summary: `texto de ${id}`, details: {}, ...d });

const students = [
  rec('stu_1', { course_id: 'crs_1a', status: 'activo', nombres: 'Ana', apellido_paterno: 'Ficticia', apellido_materno: 'Uno', rut: 'RUN-1', flags: { pie: true }, salud: { resumen: 'dato de salud' }, contacto: { titular: { nombre: 'Apoderada Inventada', telefono: '000' } } }),
  rec('stu_2', { course_id: 'crs_1a', status: 'activo', nombres: 'Bruno', apellido_paterno: 'Inventado', apellido_materno: 'Dos' }),
  rec('stu_3', { course_id: 'crs_2a', status: 'activo', nombres: 'Carla', apellido_paterno: 'Supuesta', apellido_materno: 'Tres' }),
];
const courses = [rec('crs_1a', { name: '1° Básico A', ciclo: 'Primer ciclo', orden: 1, profesor_jefe_id: 'usr_d' }), rec('crs_2a', { name: '2° Básico A', ciclo: 'Primer ciclo', orden: 2 })];
const users = new Map([rec('usr_d', { nombres: 'Daniela', apellidos: 'Prueba', cargo: 'Docente' }), rec('usr_c', { nombres: 'Camilo', apellidos: 'Prueba' })].map((u) => [u.id, u]));

const events = [
  ev('obs', 'stu_1'),
  ev('neg', 'stu_1', { kind: 'anotacion', details: { polaridad: 'negativa' } }),
  ev('conv', 'stu_2', { kind: 'entrevista', area: 'convivencia', author_id: 'usr_c', details: { motivo: 'motivo de convivencia' } }),
  ev('ent', 'stu_1', { kind: 'entrevista', details: { motivo: 'motivo escolar' } }),
  ev('salud', 'stu_2', { kind: 'atencion', area: 'enfermeria', details: { motivo: 'motivo de salud' } }),
  ev('pie', 'stu_1', { kind: 'atencion', area: 'pie' }),
  ev('sens', 'stu_1', { confidentiality: 'area', author_id: 'usr_d' }),
  ev('prot', 'stu_1', { kind: 'protocolo', confidentiality: 'restricted', area: 'convivencia' }),
  // Redactado por el servidor; si trajera texto por error, tampoco puede salir.
  ev('res', 'stu_1', { kind: 'entrevista', restricted: true, confidentiality: 'restricted', author_id: undefined, summary: 'SECRETO', details: { motivo: 'SECRETO' } }),
  ev('susp', 'stu_2', { kind: 'suspension', area: 'convivencia', details: { tipo_medida: 'Suspensión de clases', fecha_inicio: '2026-05-04', fecha_termino: '2026-05-06' } }),
  ev('otro', 'stu_3'),
];
const agreements = [
  rec('a_ok', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', text: 'acuerdo abierto', status: 'pendiente', due_date: '2026-06-01', event_id: 'ent', responsible_id: 'usr_d' }),
  rec('a_sens', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', text: 'acuerdo de lo sensible', status: 'pendiente', due_date: '2026-06-01', event_id: 'sens' }),
  rec('a_res', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', text: 'acuerdo SECRETO', status: 'pendiente', due_date: '2026-06-01', event_id: 'res', responsible_id: 'usr_d' }),
  rec('a_sin', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', text: 'acuerdo sin origen visible', status: 'pendiente', due_date: '2026-06-01', event_id: 'no_existe' }),
  rec('a_conv', { scope_type: 'student', scope_id: 'stu_2', course_id: 'crs_1a', text: 'acuerdo de convivencia', status: 'pendiente', due_date: '2026-06-01', event_id: 'conv' }),
];
const plans = [
  rec('p_ap', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', type: 'apoyo', area: 'utp', status: 'vigente', objective: 'objetivo de apoyo', desde: '2026-04-01' }),
  rec('p_pie', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', type: 'pai', area: 'pie', status: 'vigente', objective: 'objetivo PIE', desde: '2026-04-01' }),
  rec('p_res', { scope_type: 'student', scope_id: 'stu_2', course_id: 'crs_1a', area: 'convivencia', restricted: true, objective: 'SECRETO' }),
];
const evidences = [
  rec('d_ok', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', kind: 'informe', title: 'informe abierto', date: '2026-05-01', confidentiality: 'normal', uploaded_by: 'usr_d' }),
  rec('d_her', { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', kind: 'respaldo', title: 'respaldo del protocolo', date: '2026-05-01', confidentiality: 'normal', event_id: 'prot' }),
];
const attendance = [rec('att_1', { student_id: 'stu_1', course_id: 'crs_1a', month: '2026-05', days: {}, totals: { ausentes: 40, justificados: 2, atrasos: 1, presentes: 0, registrados: 0 } })];
const grades = [rec('g_1', { student_id: 'stu_1', course_id: 'crs_1a', period: 'FINAL', promedio_general: 4.2, asignaturas: [{ nombre: 'Lenguaje', final: 3.5 }, { nombre: 'Matemática', final: 3.8 }, { nombre: 'Historia', final: 3.9 }] })];

const F: Fuentes = {
  year: 2026, activeYear: 2026, hoy: '2026-12-10', students, todos: new Map(students.map((x) => [x.id, x])), courses, users, events, courseEvents: [], agreements, attendance, grades, plans, evidences, results: [], suspensiones: [], config: [], anio: anioEscolar([], 2026), dias: { n: 180 },
};
const O = (tipo: TipoInforme, d: Partial<Opciones> = {}): Opciones => ({
  tipo, cursos: ['crs_1a', 'crs_2a'], estudianteId: '', alcance: 'Todos los cursos', personaId: '', desde: '2026-01-01', hasta: '2026-12-31', periodo: 'Año 2026', destino: 'interno', sensibles: false, nombrar: false, filtro: defInforme(tipo)!.filtro?.opciones[0]?.id ?? '', detalle: 'completo', partes: PARTES_FICHA.map((p) => p.id), firmas: [], emisor: { id: 'usr_x', nombre: 'Quien Emite', cargo: '' }, ...d,
});
/** Todo lo que se imprime (los avisos son solo de pantalla). */
const impreso = (l: Informe[]) => JSON.stringify(l.map(({ avisos: _a, ...x }) => x));
const NOMBRES = /Ficticia|Inventado|Supuesta/;

describe('nivel de reserva', () => {
  const o = origenDe(events, [rec('reu', { kind: 'reunion_lineal' })]);
  it('acuerdos y documentos heredan el nivel de su registro', () => {
    expect(nivelReserva('agreements', agreements[0]!, o)).toBe('normal');
    expect(nivelReserva('agreements', agreements[1]!, o)).toBe('sensible');
    expect(nivelReserva('agreements', agreements[2]!, o)).toBe('reservado');
    expect(nivelReserva('agreements', agreements[3]!, o)).toBe('sensible');
    expect(nivelReserva('evidences', evidences[1]!, o)).toBe('sensible');
    expect(nivelReserva('agreements', rec('x', { event_id: 'reu' }), o)).toBe('normal');
  });
  it('los planes PIE y de convivencia nunca son normales', () => {
    expect(nivelReserva('plans', rec('p', { type: 'paci', area: 'utp', confidentiality: 'normal' }), o)).toBe('sensible');
    expect(nivelReserva('plans', rec('p', { type: 'apoyo', area: 'convivencia' }), o)).toBe('sensible');
  });
  it('lo reservado no entra ni pidiendo los sensibles', () => {
    const x = separar('student_events', events, o, true);
    expect(x.visibles.some((e) => e.restricted === true)).toBe(false);
    expect(x.reservados).toBe(1);
    expect(separar('student_events', events, o, false).sensibles).toBe(2);
  });
  it('reconoce la materia, también por el registro de origen', () => {
    expect(events.map((e) => temaDe('student_events', e, o))).toEqual(['', 'convivencia', 'convivencia', '', 'salud', 'pie', '', 'convivencia', '', 'convivencia', '']);
    expect(temaDe('agreements', agreements[4]!, o)).toBe('convivencia');
    expect(temaDe('agreements', agreements[3]!, o)).toBe('convivencia');
  });
});

describe('informes de un estudiante', () => {
  const para = (d: Partial<Opciones>) => armarInforme(F, O('ficha', { cursos: ['crs_1a'], estudianteId: 'stu_1', ...d }));
  it('para la familia: solo lo normal, sin rastro de lo que quedó fuera, con aviso en pantalla', () => {
    const l = para({ destino: 'familia' });
    const t = impreso(l);
    for (const x of ['texto de obs', 'acuerdo abierto', 'objetivo de apoyo', 'informe abierto', 'motivo escolar']) expect(t).toContain(x);
    for (const x of ['SECRETO', 'texto de sens', 'texto de prot', 'lo sensible', 'sin origen', 'objetivo PIE', 'respaldo del protocolo', 'dato de salud', 'Integración', 'eservad', 'ensible', 'uso interno']) expect(t).not.toContain(x);
    expect(l[0]!.avisos.join(' ')).toMatch(/Quedaron fuera 6 registros sensibles.*se entrega a otras personas/);
    expect(l[0]!.avisos.join(' ')).toMatch(/2 registros reservados/);
    expect(l[0]!.interno).toBe(false);
  });
  it('los sensibles solo si se eligen; lo reservado nunca', () => {
    const t = impreso(para({ destino: 'interno', sensibles: true }));
    for (const x of ['texto de sens', 'texto de prot', 'objetivo PIE', 'dato de salud']) expect(t).toContain(x);
    expect(t).not.toContain('SECRETO');
    expect(impreso(para({ destino: 'interno' }))).toContain('no se incluyen en este informe');
  });
  it('de un curso sale una ficha por estudiante y solo con las partes elegidas', () => {
    const l = armarInforme(F, O('ficha', { cursos: ['crs_1a'], partes: ['notas'] }));
    expect(l.map((x) => x.subtitulo)).toEqual(['Ficticia Uno Ana · 1° Básico A', 'Inventado Dos Bruno · 1° Básico A']);
    expect(l[0]!.secciones.map((x) => x.id)).toEqual(['datos', 'notas']);
  });
});

describe('informes de curso', () => {
  it('ninguno nombra en convivencia, salud ni PIE si no se elige', () => {
    for (const tipo of ['curso', 'pie', 'suspensiones', 'enfermeria', 'registros'] as const) expect(impreso(armarInforme(F, O(tipo, { sensibles: true }))), tipo).not.toMatch(NOMBRES);
    // Estos listan lo escolar con nombre, y lo demás solo en cifras.
    for (const tipo of ['vida', 'entrevistas', 'acuerdos', 'planes', 'funcionario'] as const) {
      const t = impreso(armarInforme(F, O(tipo, { sensibles: true, personaId: 'todos' })));
      for (const x of ['Inventado', 'motivo de convivencia', 'motivo de salud', 'texto de neg', 'texto de pie', 'texto de prot', 'acuerdo de convivencia', 'objetivo PIE', 'SECRETO']) expect(t, `${tipo}: ${x}`).not.toContain(x);
    }
  });
  it('nombra al elegirlo, y lo reservado sigue sin contenido', () => {
    const t = impreso(armarInforme(F, O('vida', { nombrar: true })));
    expect(t).toContain('motivo de convivencia');
    expect(t).not.toContain('SECRETO');
    expect(t).not.toContain('texto de prot');
    expect(impreso(armarInforme(F, O('suspensiones', { nombrar: true })))).toContain('Inventado Dos Bruno');
    expect(impreso(armarInforme(F, O('planes', { nombrar: true })))).not.toContain('SECRETO');
  });
  it('un informe de curso nunca queda marcado como para la familia', () => {
    expect(armarInforme(F, O('vida', { destino: 'familia' }))[0]!.interno).toBe(true);
    expect(armarInforme(F, O('acuerdos', { destino: 'familia' }))[0]!.interno).toBe(true);
  });
  it('enfermería: con menos de cinco personas no da cifras', () => {
    const x = armarInforme(F, O('enfermeria'))[0]!;
    expect(x.cifras).toEqual([]);
    expect(x.secciones[0]!.vacio).toContain('menos de 5');
  });
  it('asistencia bajo 85 %, repitencia y suspensiones con sus cálculos', () => {
    const a = armarInforme(F, O('asistencia'))[0]!;
    expect(a.secciones).toHaveLength(1);
    expect(a.secciones[0]!.rows![0]!.slice(1, 6)).toEqual(['Ficticia Uno Ana', 40, 2, '77,8 %', '78,9 %']);
    const r = armarInforme(F, O('rendimiento'))[0]!;
    expect(r.cifras[1]).toEqual(['Requieren análisis', '1']);
    const con2 = armarInforme({ ...F, courses: [courses[0]!, rec('crs_2a', { name: '2° Básico A', orden: 2 })], grades: [rec('g', { student_id: 'stu_3', period: 'FINAL', asignaturas: [{ nombre: 'Lenguaje', final: 3 }, { nombre: 'Matemática', final: 3 }, { nombre: 'Historia', final: 3 }] })] }, O('rendimiento'))[0]!;
    expect(con2.secciones.at(-1)!.rows![0]![1]).toBe('Supuesta Tres Carla');
    expect(armarInforme(F, O('suspensiones'))[0]!.cifras).toEqual([['Medidas', '1'], ['Estudiantes', '1'], ['Días hábiles', '3']]);
  });
});

describe('funcionarios', () => {
  it('historial: lo que registró la persona, sin lo ajeno', () => {
    const x = armarInforme(F, O('funcionario', { personaId: 'usr_c' }))[0]!;
    expect(x.cifras[0]).toEqual(['Registros', '1']);
    expect(x.titulo).toBe('Historial del funcionario');
    expect(armarInforme(F, O('funcionario', { personaId: 'todos' }))).toHaveLength(2);
    expect(armarInforme(F, O('funcionario'))).toEqual([]);
  });
  it('solo dirección y UTP ven a los demás', () => {
    expect(['admin', 'directivo_utp', 'convivencia', 'docente', 'pie'].filter((role) => veFuncionarios({ role }))).toEqual(['admin', 'directivo_utp']);
  });
  it('logro: meta y otros registros por persona', () => {
    const x = armarInforme({ ...F, config: [rec('lcf_metas_entrevistas', { personas: { usr_d: { por_estudiante: 1, alcance: 'jefatura' } } })] }, O('logro'))[0]!;
    const fila = x.secciones[0]!.rows!.find((r) => String(r[0]).startsWith('Daniela'))!;
    expect(fila.slice(4, 6)).toEqual(['1 de 4', '25 %']);
  });
});

describe('presentaciones', () => {
  const sections = [
    rec('s1', { course_id: 'crs_1a', ficha: 'traspaso_2026', seccion: 'fort_ped', texto: 'Bruno Inventado ayuda al curso; Daniela lo acompaña.', status: 'lista' }),
    rec('s2', { course_id: 'crs_1a', ficha: 'traspaso_2026', seccion: 'foco_disc', items: [{ student_id: 'stu_2', texto: 'motivo del foco' }] }),
    rec('s3', { course_id: 'crs_1a', ficha: 'traspaso_2026', seccion: 'socioemocional', texto: 'texto delicado' }),
  ];
  const courseEvents = [rec('con', { kind: 'consejo_evaluacion', course_id: 'crs_1a', date: '2026-12-05', closed_at: 5, details: { casos: [{ student_id: 'stu_1', resolucion: 'promueve', texto: 'fundamento privado', medidas: ['tutoria'] }] } })];
  const P = (tipo: OpcionesPresentacion['tipo'], d: Partial<OpcionesPresentacion> = {}) => armarPresentacion({ ...F, sections, courseEvents }, { tipo, cursos: tipo === 'curso' || tipo === 'traspaso' ? ['crs_1a'] : ['crs_1a', 'crs_2a'], alcance: 'Todos los cursos', textos: false, nombres: false, preparada: 'Quien Emite', fecha: '10-12-2026', ...d });
  it('por defecto no llevan nombres ni textos escritos', () => {
    for (const p of PRESENTACIONES.filter((x) => x.id !== 'resultados')) {
      const t = JSON.stringify(P(p.id));
      expect(t.length, p.id).toBeGreaterThan(300);
      for (const x of ['Ficticia', 'Inventado', 'Supuesta', 'SECRETO', 'motivo', 'texto', 'fundamento']) expect(t.replaceAll('"texto"', ''), `${p.id}: ${x}`).not.toContain(x);
    }
    expect(P('resultados')).toEqual([]);
  });
  it('los textos de la ficha salen sin nombres; lo socioemocional no sale', () => {
    const t = JSON.stringify(P('traspaso', { textos: true }));
    expect(t).toContain('(estudiante) ayuda al curso; (funcionario) lo acompaña.');
    expect(t).not.toContain('delicado');
    expect(t).not.toContain('Inventado');
    expect(JSON.stringify(P('traspaso', { nombres: true }))).toContain('Inventado Dos Bruno');
    expect(JSON.stringify(P('consejo', { nombres: true }))).toContain('Ficticia Uno Ana');
    expect(JSON.stringify(P('consejo', { nombres: true }))).not.toContain('fundamento');
  });
  it('ninguna lámina se desborda', () => {
    const largo = 'Una oración de prueba bastante larga que se repite. '.repeat(60);
    const partes = partirTexto(largo);
    expect(partes.every((x) => x.length <= 260)).toBe(true);
    expect(partes.join(' ')).toBe(largo.trim());
    expect(partirTexto('x'.repeat(600)).map((x) => x.length)).toEqual([260, 260, 80]);
    const muchos = Array.from({ length: 30 }, (_, i) => rec(`crs_${i}`, { name: `Curso ${i}`, orden: i }));
    const l = armarPresentacion({ ...F, courses: muchos, students: muchos.map((c, i) => rec(`stu_x${i}`, { course_id: c.id, status: 'activo' })), sections }, { tipo: 'cursos', cursos: muchos.map((c) => c.id), alcance: '', textos: false, nombres: false, preparada: '', fecha: '' });
    for (const x of l) {
      if (x.tipo === 'barras') expect(x.barras.length).toBeLessThanOrEqual(MAX_BARRAS);
      if (x.tipo === 'tabla') expect(x.rows.length).toBeLessThanOrEqual(MAX_FILAS);
    }
    expect(l.filter((x) => x.titulo.startsWith('Asistencia por curso'))).toHaveLength(3);
  });
});

describe('un registro suelto', () => {
  const emisor = { id: 'usr_d', nombre: 'Daniela Prueba', cargo: '' };
  it('lo reservado no muestra contenido y lo sensible lo advierte', () => {
    const uno = (id: string) => informeRegistro(F, events.find((e) => e.id === id)!, emisor);
    expect(JSON.stringify(uno('res'))).not.toContain('SECRETO');
    expect(uno('sens').avisos).toHaveLength(1);
    expect(uno('obs').avisos).toHaveLength(0);
    expect(JSON.stringify(uno('ent'))).toContain('acuerdo abierto');
  });
});

describe('salida', () => {
  it('todos los informes se arman y pasan a Excel', () => {
    for (const d of INFORMES) {
      const l = armarInforme(F, O(d.id, { personaId: 'usr_d' }));
      expect(l.length, d.id).toBeGreaterThan(0);
      const h = hojasInforme(l);
      expect(h[0]!.name).toBe('Resumen');
      for (const x of l) for (const y of x.secciones) for (const r of y.rows ?? []) expect(r.length, `${d.id} ${y.titulo}`).toBe(y.head!.length);
    }
  });
  it('las tablas de varios cursos van en una hoja con su curso', () => {
    const h = hojasInforme(armarInforme(F, O('nomina')));
    expect(h[1]!.rows[0]).toEqual(['Curso', 'N°', 'Estudiante', 'RUN', 'Firma']);
    expect(h[1]!.rows).toHaveLength(4);
    expect(nombreArchivo(armarInforme(F, O('nomina'))[0]!, 'xlsx')).toBe('nomina-de-estudiantes-todos-los-cursos-ano-2026.xlsx');
  });
});
