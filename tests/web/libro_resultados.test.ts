import { describe, expect, it } from 'vitest';
import { apoyoDia, armarResultado, bloqueDe, bloqueNuevo, cambioPrebasica, claveCatalogo, ejesDe, evolucion, existente, filasDe, focosCondiciones, leerHoja, logra, conclusionesDe, nivelesDe, normalizar, opParche, opResultado, parcheConclusiones, preguntasDia, pendientes, promptConclusiones, repartirConclusiones, resumenLector, sintesisPrebasica, type Bloque } from '../../apps/web/src/lib/libroResultados';
import { filasDeTexto } from '../../apps/web/src/lib/libroPlanillas';
import type { Rec } from '../../apps/web/src/lib/sync';

const courses = ['Pre-Kínder', 'Kínder', '1° Básico A', '1° Básico B'].map((name, i) => ({ id: `crs_${i}`, rev: 1, name, orden: i, status: 'activo' })) as Rec[];
const st = (id: string, course_id: string, p: string, m: string, n: string) => ({ id, rev: 1, course_id, apellido_paterno: p, apellido_materno: m, nombres: n, status: 'activo' }) as Rec;
const students = [st('stu_1', 'crs_2', 'Prueba', 'Uno', 'Ana'), st('stu_2', 'crs_2', 'Prueba', 'Dos', 'Bruno'), st('stu_3', 'crs_1', 'Prueba', 'Tres', 'Carla')];
const ctx = { courses, students };
const rec = (b: Bloque, id = 'res_1') => ({ id, rev: 1, ...armarResultado(b) }) as Rec;

describe('DIA', () => {
  const hoja = {
    name: '1° Básico A',
    rows: [
      ['DIA Lectura · Monitoreo Intermedio 2026'],
      ['', '', 'Localizar', '', 'Reflexionar'],
      ['N°', 'Estudiante', 'P1', 'P2', 'P3'],
      [1, 'PRUEBA UNO ANA', 'L', 'NL', 'L'],
      [2, 'PRUEBA DOS BRUNO', 'NL', 'NL', 'L'],
      [3, 'PERSONA SIN FICHA', 'L', 'NL', 'NL'],
      ['', 'Promedio', '', '', ''],
    ],
  };
  it('detecta curso, asignatura, período, ejes sobre las columnas y estudiantes', () => {
    const b = leerHoja('dia', hoja, ctx)!;
    expect(b).toMatchObject({ courseId: 'crs_2', asignatura: 'Lectura', periodo: 'intermedia', anio: 2026 });
    expect(b.filas.map((f) => f.student_id)).toEqual(['stu_1', 'stu_2', '']);
    const r = rec(b);
    expect(ejesDe(r)).toEqual([{ nombre: 'Localizar', logro: 33.3 }, { nombre: 'Reflexionar', logro: 66.7 }]);
    expect(filasDe(r)[2]).toMatchObject({ student_id: '', nombre: 'PERSONA SIN FICHA' });
    expect(filasDe(r)[0]).not.toHaveProperty('nombre');
    expect(apoyoDia(r).map((a) => a.fila.student_id)).toEqual(['stu_2', '']);
    expect(pendientes({ ...b, courseId: '' })).toEqual(['Elija el curso']);
  });
  it('lee el texto copiado del informe y los porcentajes agregados', () => {
    const b = leerHoja('dia', { name: 'pegado', rows: filasDeTexto('Informe de Resultados 2026 Matemática\nCurso: 1 básico A\n1 PRUEBA UNO ANA L NL L\n2 PRUEBA DOS BRUNO 40,5 % 70 % 10 %') }, ctx)!;
    expect(b.filas.map((f) => [f.student_id, f.celdas.length])).toEqual([['stu_1', 3], ['stu_2', 3]]);
    const e = leerHoja('dia', { name: 'x', rows: filasDeTexto('Localizar 72,5 %\nReflexionar: 40') }, ctx)!;
    expect(e.ejes).toEqual([{ nombre: 'Localizar', logro: 72.5 }, { nombre: 'Reflexionar', logro: 40 }]);
  });
  it('evolución entre períodos y reemplazo sin duplicar ni perder conclusiones', () => {
    const r1 = { id: 'res_1', rev: 3, kind: 'dia', course_id: 'crs_2', asignatura: 'Lectura', periodo: 'inicial', ejes: [{ nombre: 'Localizar', logro: 40 }], conclusiones: { fortalezas: 'x' }, evidence_ids: ['ev_1'] } as Rec;
    const r2 = { ...r1, id: 'res_2', periodo: 'final', ejes: [{ nombre: 'LOCALIZAR', logro: 62.5 }] } as Rec;
    expect(evolucion([r2, r1])).toEqual({ periodos: ['inicial', 'final'], filas: [{ nombre: 'Localizar', valores: [40, 62.5], cambio: 22.5 }] });
    const data = { kind: 'dia', course_id: 'crs_2', asignatura: 'LECTURA', periodo: 'inicial', ejes: [] };
    expect(existente([r1, r2], data)?.id).toBe('res_1');
    expect(opResultado([r1, r2], data, () => 'res_n')).toMatchObject({ id: 'res_1', expectedRev: 3, data: { conclusiones: { fortalezas: 'x' }, evidence_ids: ['ev_1'], ejes: [] } });
    expect(opResultado([r2], data, (p) => `${p}n`)).toMatchObject({ id: 'res_n', expectedRev: 0 });
  });
  it('interpreta niveles y porcentajes', () => {
    expect(['L', 'NL', 'Adecuado', 'Insuficiente', '49,9%', 50, ''].map(logra)).toEqual([1, 0, 1, 0, 0, 1, null]);
  });
});

describe('condiciones, dominio lector y prebásica', () => {
  it('condiciones: dimensiones y preguntas, sin filas por estudiante', () => {
    const b = leerHoja('condiciones', { name: '1° Básico B', rows: [['Contestaron el cuestionario: 28'], ['Bienestar', 72.5], ['Convivencia digital 45,1 %'], [1, 'Me siento bien en mi curso', 80, 15, 5], [2, 'Puedo pedir ayuda a un adulto', 30, 60, 10]] }, ctx)!;
    expect(b).toMatchObject({ courseId: 'crs_3', respuestas: 28 });
    const r = rec(b);
    expect(ejesDe(r)).toHaveLength(2);
    expect(focosCondiciones(r).bajas[0]).toMatchObject({ n: 2, favorable: 30 });
    expect(r).not.toHaveProperty('filas');
  });

  it('dominio lector: categorías, atención por resultado y por indicación del equipo', () => {
    const b = leerHoja('lector', { name: '1°A', rows: [['EVALUACIÓN FINAL', 'Curso: 1° Básico A', '10/11/2026'], ['RUN', 'NOMBRE', 'VELOCIDAD LECTORA', 'CALIDAD LECTORA', 'DIFICULTAD PREDOMINANTE', 'PP/MIN', 'OBSERVACIONES'], ['', 'Prueba Uno Ana', 'BAJA', 'Lectura silábica', 'Decodifica', 21, ''], ['', 'Prueba Dos Bruno', 'Alta', 'Lectura fluida', 'Sin dificultad', '80', '']] }, ctx)!;
    expect(b).toMatchObject({ courseId: 'crs_2', periodo: 'final', fecha: '2026-11-10' });
    const r = { ...rec(b), atencion: [{ student_id: 'stu_2', motivo: 'No comprende lo que lee' }] } as Rec;
    const s = resumenLector(r);
    expect(s).toMatchObject({ evaluados: 2, ppm: 50.5, fluida: 1 });
    expect(s.apoyo.map((a) => [a.fila.student_id, a.motivos])).toEqual([
      ['stu_1', ['Lectura silábica', 'Velocidad baja', 'Dificultad: Decodifica']],
      ['stu_2', ['Indicado por el equipo: No comprende lo que lee']],
    ]);
  });

  it('prebásica: pauta con estudiantes en columnas, catálogo una vez y cambio entre semestres', () => {
    const rows = (v1: string, v2: string, per: string) => [
      ['', 'NIVEL: Kínder'], ['', `PERIODO: ${per} SEMESTRE 2026`],
      ['', 'ÁMBITO: Comunicación integral'],
      ['', 'NÚCLEO', 'OA', 'INDICADOR', 'Carla Prueba', 'Otra Persona', 'N° L'],
      ['', 'Lenguaje verbal', 'OA 1', 'Expresa ideas', v1, 'L', 1],
      ['', '', 'OA 2', 'Comprende relatos', v2, 'NE', 0],
    ];
    const b1 = leerHoja('prebasica', { name: 'NT2', rows: rows('PL', 'ML', 'PRIMER') }, ctx)!;
    const b2 = leerHoja('prebasica', { name: 'NT2', rows: rows('L', 'ML', 'SEGUNDO') }, ctx)!;
    expect([b1.periodo, b2.periodo, b1.courseId]).toEqual(['s1', 's2', 'crs_1']);
    expect(b1.catalogo).toEqual([{ a: 'Comunicación integral', n: 'Lenguaje verbal', o: 'OA 1', i: 'Expresa ideas' }, { a: 'Comunicación integral', n: 'Lenguaje verbal', o: 'OA 2', i: 'Comprende relatos' }]);
    expect(b1.filas.map((f) => [f.nombre, f.student_id])).toEqual([['Carla Prueba', 'stu_3'], ['Otra Persona', '']]);
    const [r1, r2] = [rec(b1), rec(b2)];
    expect(filasDe(r1)[0]!.valores).toBe('PM');
    expect(r1.catalogo).toBe(r2.catalogo);
    const cat = { [claveCatalogo(b1.catalogo)]: b1.catalogo };
    const [n1, n2] = [nivelesDe(r1, 'stu_3', cat), nivelesDe(r2, 'stu_3', cat)];
    expect(cambioPrebasica(n1, n2)).toEqual({ avanza: 1, igual: 1, baja: 0 });
    expect(sintesisPrebasica(n1, n2)).toContain('1 objetivos avanzaron');
  });

  it('lo guardado vuelve al editor sin perder datos y se puede partir de un curso sin planilla', () => {
    const fila = (id: string, valores: unknown, extra = {}) => ({ student_id: id, valores, ...extra });
    const dia = { id: 'res_1', rev: 1, kind: 'dia', course_id: 'crs_2', asignatura: 'Lectura', periodo: 'final', fecha: '', columnas: [{ nombre: 'P1', eje: 'Localizar' }], ejes: [{ nombre: 'Localizar', logro: 100 }], filas: [fila('stu_1', ['L'], { nivel: 'Nivel III' })] } as Rec;
    expect(armarResultado(bloqueDe(dia, students))).toEqual({ course_id: 'crs_2', kind: 'dia', asignatura: 'Lectura', periodo: 'final', fecha: '', columnas: dia.columnas, ejes: dia.ejes, filas: dia.filas });
    const lec = { ...dia, kind: 'lector', asignatura: 'Dominio lector', filas: [fila('stu_1', { calidad: 'Lectura fluida', velocidad: 'Media', dificultad: '', ppm: 80, obs: 'Bien' })] } as Rec;
    expect(armarResultado(bloqueDe(lec, students)).filas).toEqual(lec.filas);
    const n = bloqueNuevo('lector', 'crs_2', 'inicial', students.slice(0, 2));
    expect(n.filas.map((f) => f.student_id)).toEqual(['stu_1', 'stu_2']);
    expect(pendientes(bloqueNuevo('condiciones', 'crs_2', 'inicial', []))).toEqual(['No hay datos']);
  });

  it('el pedido a la IA solo lleva agregados y la respuesta se reparte en campos', () => {
    const b = leerHoja('lector', { name: '1°A', rows: [['NOMBRE', 'VELOCIDAD', 'CALIDAD', 'OBSERVACIONES'], ['Prueba Uno Ana', 'Baja', 'Lectura silábica', 'Vive con su abuela']] }, { ...ctx, courseId: 'crs_2' })!;
    const p = promptConclusiones([{ ...rec(b), atencion: [{ student_id: 'stu_1', motivo: 'Motivo reservado' }] } as Rec], rec(b), '1° básico');
    expect(p).not.toMatch(/Ana|Prueba|abuela|reservado|stu_/);
    expect(p).toContain('calidad Lectura silábica: 1');
    expect(repartirConclusiones('**Reforzar:** Bien\nATENCIÓN A LA DIVERSIDAD: Leer\nmás')).toEqual({ reforzar: 'Bien', diversidad: 'Leer\nmás' });
    expect(repartirConclusiones('Texto libre')).toEqual({ reforzar: 'Texto libre' });
  });

  it('lee la forma migrada y al escribir parte del registro guardado, no del normalizado', () => {
    const dia = { id: 'res_1', rev: 2, kind: 'dia', course_id: 'crs_2', asignatura: 'Lectura', periodo: 'intermedia', n_estudiantes: 3, ejes: [{ nombre: 'Localizar', logro: 41, indicadores: [{ nombre: 'Ubica', logro: 41 }] }], preguntas: [{ n: 1, eje: 'Localizar', logro: 80 }, { n: 2, eje: 'Localizar', logro: 22 }], columnas: ['Ubica'], filas: [{ student_id: 'stu_1', valores: { Ubica: 'NL' } }], conclusiones: 'Texto', conclusiones_autor: 'x' } as Rec;
    const n = normalizar(dia, {});
    expect(n).toMatchObject({ columnas: [{ nombre: 'Ubica', eje: 'Localizar' }], filas: [{ valores: ['NL'] }] });
    expect(preguntasDia(n).map((p) => p.n)).toEqual([2, 1]);
    expect(conclusionesDe(n)).toEqual({ acuerdos: 'Texto' });
    expect(opParche(n, parcheConclusiones({ reforzar: ' leer ' }))).toMatchObject({ expectedRev: 2, data: { columnas: ['Ubica'], filas: dia.filas, conclusiones: 'Reforzar: leer', conclusiones_detalle: { reforzar: 'leer' } } });
    const cat = { k: [{ a: 'A', n: 'N', o: 'OA 1', i: 'I1' }, { a: 'A', n: 'N', o: 'OA 2', i: 'I2' }] };
    const pre = normalizar({ id: 'res_2', rev: 1, kind: 'prebasica', course_id: 'crs_1', periodo: 's1', catalogo: 'k', filas: [{ student_id: 'stu_3', valores: ['L', 'NE'] }] } as Rec, cat);
    expect(filasDe(pre)[0]!.valores).toBe('LN');
    expect(ejesDe(pre)).toHaveLength(1);
    expect(opParche(pre, { filas: [{ student_id: 'stu_3', valores: 'LM' }] }).data).toMatchObject({ filas: [{ valores: ['L', 'ML'] }] });
    expect(existente([{ id: 'res_3', rev: 1, kind: 'lector', course_id: 'crs_2', periodo: 'final' } as Rec], { kind: 'lector', course_id: 'crs_2', asignatura: 'Dominio lector', periodo: 'final' })?.id).toBe('res_3');
  });
});
