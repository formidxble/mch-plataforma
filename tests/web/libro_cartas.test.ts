import { describe, expect, it } from 'vitest';
import { academicoDe, actasPorCarta, asistenciaDe, bloques, camposDesconocidos, CAMPOS_CARTA, completar, datosCarta, diasTranscurridos, estadoCarta, firmasCarta, motivoSugerido, opCarta, opsCartas, PLANTILLAS_BASE, plantillasDe, riesgoRepitencia, situacionDe, type FuentesCarta } from '../../apps/web/src/lib/libroCartas';
import { contextoNormativo, normativasDe, opConfig, VARIABLES_BASE, variablesDe } from '../../apps/web/src/lib/libroConfig';
import { firmantesDe, firmantesPorFuncion } from '../../apps/web/src/lib/libroFirmantes';
import type { Rec } from '../../apps/web/src/lib/sync';

const rec = (id: string, data: Record<string, unknown> = {}): Rec => ({ id, rev: 3, ...data }) as Rec;
const FIRMANTES = rec('lcf_firmantes', {
  funciones: {
    utp: [{ user_id: 'usr_utp', nombre: 'Ulises Prueba', cargo: '', course_ids: [] }],
    inspectoria: [
      { user_id: 'usr_a', nombre: 'Inspectora General', cargo: 'Inspectora general', course_ids: [] },
      { user_id: 'usr_b', nombre: 'Inspector Básica', cargo: '', course_ids: ['crs_1a'] },
    ],
  },
});
const alumna = rec('stu_1', { nombres: 'Ana', apellido_paterno: 'Ficticia', apellido_materno: 'Uno', course_id: 'crs_1a', contacto: { titular: { nombre: 'Rosa Ficticia', telefono: '' } } });
const notas = [rec('g1', { student_id: 'stu_1', period: 'S1', asignaturas: [{ nombre: 'Lenguaje', final: '3,8' }, { nombre: 'Matemática', final: '4,6' }, { nombre: 'Música', final: 6.5 }], promedio_general: '4,9' })];
const asistencia = [rec('att_stu_1_202604', { student_id: 'stu_1', month: '2026-04', totals: { ausentes: 20, atrasos: 2, justificados: 5 } })];
const fuentes: FuentesCarta = { course: rec('crs_1a', { name: '1° Básico A', profesor_jefe_id: 'usr_d' }), users: new Map([['usr_d', rec('usr_d', { nombres: 'Daniela', apellidos: 'Prueba' })]]), grades: notas, attendance: asistencia, config: [FIRMANTES], variables: VARIABLES_BASE, emisor: 'Ulises Prueba', fecha: '2026-06-30' };

describe('firmantes', () => {
  it('quien firma por el curso tiene prioridad sobre quien firma por todo el colegio', () => {
    expect(firmantesDe([FIRMANTES], 'crs_1a', 'inspectoria')).toEqual([{ user_id: 'usr_b', nombre: 'Inspector Básica', cargo: 'Inspector(a)' }]);
    expect(firmantesDe(FIRMANTES, 'crs_2a', 'inspectoria')[0]).toMatchObject({ nombre: 'Inspectora General', cargo: 'Inspectora general' });
    expect(firmantesDe(undefined, 'crs_1a', 'utp')).toEqual([]);
    expect(firmantesDe([FIRMANTES], 'crs_1a', 'psicologia')).toEqual([]);
  });
  it('acepta las funciones y los grupos de cursos sin persona de la plataforma anterior', () => {
    const c = rec('lcf_firmantes', { funciones: { directora: [{}], inspector: [{ course_ids: ['crs_1a'] }] } });
    expect(firmantesPorFuncion(c)).toEqual({ direccion: [], inspectoria: [{ user_id: '', nombre: '', cargo: '', course_ids: ['crs_1a'] }] });
    expect(firmantesDe(c, 'crs_1a', 'inspectoria')).toEqual([]);
  });
});

describe('situación del estudiante', () => {
  it('lee notas con coma y separa reprobadas de las que están en riesgo', () => {
    const a = academicoDe(notas, 'stu_1', 5);
    expect(a.promedio).toBe(4.9);
    expect(a.reprobadas.map((x) => x.nombre)).toEqual(['Lenguaje']);
    expect(a.riesgo.map((x) => x.nombre)).toEqual(['Lenguaje', 'Matemática']);
    expect(academicoDe(notas, 'stu_9', 5)).toMatchObject({ promedio: null, asignaturas: [] });
  });
  it('estima la asistencia sobre los días transcurridos cuando solo hay inasistencias', () => {
    expect(diasTranscurridos('2026-03-06', 180)).toBe(5);
    expect(diasTranscurridos('2026-12-31', 180)).toBe(180);
    const dias = diasTranscurridos('2026-06-30', 180);
    expect(asistenciaDe(asistencia, 'stu_1', '2026-06-30', 180)).toMatchObject({ ausentes: 20, porcentaje: Math.round(((dias - 20) / dias) * 1000) / 10 });
    expect(asistenciaDe(asistencia, 'stu_9', '2026-06-30', 180).porcentaje).toBeNull();
  });
  it('riesgo de repitencia del Decreto 67', () => {
    const sin = { porcentaje: 95, ausentes: 0, atrasos: 0, justificados: 0 };
    const con = (n: number, promedio: number) => ({ promedio, asignaturas: [], riesgo: [], reprobadas: Array.from({ length: n }, (_, i) => ({ nombre: `A${i}`, nota: 3 })) });
    expect(riesgoRepitencia(con(0, 5), sin)).toEqual([]);
    expect(riesgoRepitencia(con(1, 4.5), sin)).toEqual([]);
    expect(riesgoRepitencia(con(1, 4.4), sin)).toHaveLength(1);
    expect(riesgoRepitencia(con(2, 5), sin)).toEqual([]);
    expect(riesgoRepitencia(con(2, 4.9), sin)).toHaveLength(1);
    expect(riesgoRepitencia(con(3, 6), { ...sin, porcentaje: 84 })).toHaveLength(2);
  });
  it('sugiere cada carta solo a quien corresponde', () => {
    const x = situacionDe('stu_1', fuentes);
    expect(motivoSugerido('asistencia', x, VARIABLES_BASE)).toContain('Asistencia');
    expect(motivoSugerido('academico', x, VARIABLES_BASE)).toContain('Lenguaje 3,8');
    expect(motivoSugerido('reforzamiento', x, VARIABLES_BASE)).toBe('Lenguaje 3,8, Matemática 4,6');
    expect(motivoSugerido('', x, VARIABLES_BASE)).toBe('');
    const y = situacionDe('stu_9', fuentes);
    for (const c of ['asistencia', 'academico', 'reforzamiento'] as const) expect(motivoSugerido(c, y, VARIABLES_BASE)).toBe('');
  });
});

describe('plantillas y texto', () => {
  it('las tres de base solo usan campos que existen y se completan con los datos', () => {
    expect(plantillasDe([])).toHaveLength(3);
    for (const p of PLANTILLAS_BASE) expect(camposDesconocidos(p.cuerpo)).toEqual([]);
    const { texto } = completar(PLANTILLAS_BASE[1]!.cuerpo, datosCarta(alumna, fuentes), fuentes.config);
    expect(texto).toContain('30 de junio de 2026');
    expect(texto).toContain('Ana Ficticia Uno, 1° Básico A');
    expect(texto).toContain('Lenguaje (3,8), Matemática (4,6)');
    expect(texto).not.toContain('{{');
  });
  it('deja en blanco lo que falta y lo avisa', () => {
    const r = completar('{{telefono}} · {{inventado}} · {{normativa:Reglamento}}', datosCarta(alumna, fuentes), fuentes.config);
    expect(r.faltan).toEqual(['Teléfono del apoderado(a)', 'inventado', 'Reglamento']);
    expect(r.texto).not.toContain('{{');
    expect(camposDesconocidos('{{estudiante}} {{inventado}}')).toEqual(['inventado']);
  });
  it('cita normativas y no interpreta el texto insertado como HTML ni como campo', () => {
    const config = [rec('lcf_normativas', { documentos: [{ id: 'n1', titulo: 'Reglamento', texto: 'Artículo {{estudiante}} <b>1</b>', usos: ['cartas', 'ia', 'otro'] }] })];
    expect(completar('{{normativa: reglamento}}', { estudiante: 'X' }, config).texto).toBe('Artículo {{estudiante}} <b>1</b>');
    expect(normativasDe(config, 'actas')).toEqual([]);
    expect(normativasDe(config)[0]!.usos).toEqual(['cartas', 'ia']);
    expect(contextoNormativo(config)).toContain('[Reglamento]');
  });
  it('separa subtítulos, listas y párrafos', () => {
    expect(bloques('Hola\nfamilia\n\n## Acuerdos\n- uno\n- dos\nFin')).toEqual([
      { tipo: 'parrafo', texto: 'Hola\nfamilia' },
      { tipo: 'titulo', texto: 'Acuerdos' },
      { tipo: 'lista', items: ['uno', 'dos'] },
      { tipo: 'parrafo', texto: 'Fin' },
    ]);
  });
  it('arma las firmas con los firmantes del curso y los datos de la carta', () => {
    expect(firmasCarta(['apoderado', 'inspectoria', 'utp', 'profesor_jefe'], datosCarta(alumna, fuentes), fuentes.config, 'crs_1a').map((f) => f.nombre)).toEqual(['Rosa Ficticia', 'Inspector Básica', 'Ulises Prueba', 'Daniela Prueba']);
  });
});

describe('registro y estado de las cartas', () => {
  const base = { studentId: 'stu_1', courseId: 'crs_1a', plantilla: { id: 'compromiso_asistencia', nombre: 'Compromiso de asistencia' }, titulo: 'Compromiso', cuerpo: 'Texto', resumen: '', firmas: [] };
  it('una carta por estudiante, con acuerdo solo si se pide revisión', () => {
    let n = 0;
    const id = (p: string) => `${p}${++n}`;
    const o = { fecha: '2026-06-30', area: 'utp', estado: 'impresa' as const, revisar: '2026-08-01', userId: 'usr_utp', userName: 'Ulises' };
    const ops = opsCartas([base, { ...base, studentId: 'stu_2' }], o, id);
    expect(ops.map((x) => x.table)).toEqual(['student_events', 'agreements', 'student_events', 'agreements']);
    expect(ops[1]!.data).toMatchObject({ event_id: ops[0]!.id, due_date: '2026-08-01', scope_id: 'stu_1', status: 'pendiente' });
    // El texto no va en `details`: la tarjeta del registro mostraría la carta completa.
    expect(ops[0]!.data!.details).toEqual({ tipo_carta: 'compromiso', formato: 'Compromiso de asistencia' });
    expect(opsCartas([base], { ...o, revisar: '' }, id)).toHaveLength(1);
  });
  it('queda firmada con su acta o al marcarla en papel; lo antiguo cuenta como por firmar', () => {
    const c = (d: Record<string, unknown>) => rec('sev_1', { kind: 'carta', ...d });
    expect(estadoCarta(c({ status: 'borrador' }))).toBe('borrador');
    expect(estadoCarta(c({ status: 'vigente' }))).toBe('impresa');
    expect(estadoCarta(c({ status: 'registrado' }))).toBe('impresa');
    expect(estadoCarta(c({ status: 'firmada', carta: { firma_papel: { at: 1 } } }))).toBe('firmada');
    const actas = actasPorCarta([rec('ev_1', { kind: 'acta_firmada', event_id: 'sev_1', carta_ids: ['sev_1', 'sev_2'] })]);
    expect(estadoCarta(c({ status: 'impresa' }), actas.get('sev_1'))).toBe('firmada');
    expect(actas.get('sev_2')).toHaveLength(1);
    expect(estadoCarta(c({ status: 'vigente', details: { carta_escaneada: 'Sí' } }))).toBe('firmada');
    expect(new Set(CAMPOS_CARTA.map((x) => x.id)).size).toBe(CAMPOS_CARTA.length);
    expect(estadoCarta(c({ status: 'anulado' }), actas.get('sev_1'))).toBe('anulada');
  });
  it('al editar conserva lo demás y usa la revisión vigente', () => {
    const op = opCarta(rec('sev_1', { kind: 'carta', student_id: 'stu_1', carta: { titulo: 'A', firmas: [] } }), { status: 'impresa' }, { cuerpo: 'B' });
    expect(op).toMatchObject({ expectedRev: 3, data: { student_id: 'stu_1', status: 'impresa', carta: { titulo: 'A', cuerpo: 'B', firmas: [] } } });
  });
});

describe('configuración', () => {
  it('usa los valores de base ante datos ausentes o inválidos y guarda sobre la revisión vigente', () => {
    expect(variablesDe([])).toEqual(VARIABLES_BASE);
    expect(variablesDe([rec('lcf_variables', { asistencia_minima: 900, nota_riesgo: 4.5, tipos_documento: [{ id: 'x', label: 'Informe social' }, { id: '' }] })])).toMatchObject({ asistencia_minima: 85, nota_riesgo: 4.5, tipos_documento: [{ id: 'x', label: 'Informe social' }] });
    expect(opConfig([FIRMANTES], 'firmantes', {}).expectedRev).toBe(3);
    expect(opConfig([], 'variables', {})).toMatchObject({ id: 'lcf_variables', expectedRev: 0, data: { clave: 'variables' } });
  });
});
