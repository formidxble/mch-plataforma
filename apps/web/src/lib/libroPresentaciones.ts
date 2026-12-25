/**
 * Presentaciones del Libro: diapositivas con datos agregados (cursos, un curso, ficha de traspaso, resultados y consejo).
 * Por defecto no llevan nombres ni textos escritos por personas; al pedirlos, los reservados siguen fuera.
 */
import { anonymize } from './anonymize';
import { porEstudiante, resumen, resumenCurso } from './libroAsistencia';
import { aplicaDecreto, casosDe, medidaLabel, repitenciasAcordadas, RESOLUCION_LABEL, resumenCurso as resumenConsejo, situaciones } from './libroConsejo';
import type { Fuentes } from './libroInformes';
import { nombreLista } from './libroRegistro';
import { ejesDe, media, pct as pctRes, periodoLabel, porPeriodo, preguntasDe, resumenLector } from './libroResultados';
import { fichaRiesgos, NIVEL, resumenRiesgos } from './libroRiesgos';
import { resumenCursos } from './libroSinReportes';
import { conclusionDe, estudiantesDe, fichaTraspaso, filasCurso, filasDe, GRUPOS, itemsDe, RITMOS, SECCION, sugerenciasDe, dataDe } from './libroTraspaso';
import { datosDelCurso, fmt, type Datos } from './libroTraspasoDatos';
import { nombresOcultos } from './libroTraspasoIa';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const coma = (n: number) => String(n).replace('.', ',');
const pct = (n: number) => `${coma(n)} %`;

export interface Barra {
  label: string;
  valor: number;
  texto: string;
}
export type Lamina =
  | { tipo: 'portada'; titulo: string; sub: string; lineas: string[] }
  | { tipo: 'cifras'; titulo: string; sub?: string; cifras: [string, string][]; nota?: string }
  | { tipo: 'barras'; titulo: string; sub?: string; barras: Barra[]; max: number; nota?: string }
  | { tipo: 'puntos'; titulo: string; sub?: string; puntos: string[] }
  | { tipo: 'tabla'; titulo: string; sub?: string; head: string[]; rows: (string | number)[][] };

export type TipoPresentacion = 'cursos' | 'curso' | 'traspaso' | 'resultados' | 'consejo';
export const PRESENTACIONES: { id: TipoPresentacion; label: string; ayuda: string; unCurso: boolean; textos?: boolean; nombres?: boolean }[] = [
  { id: 'cursos', label: 'Panorama de los cursos', ayuda: 'Compara registros, asistencia, convivencia, PIE, riesgos y reuniones.', unCurso: false },
  { id: 'curso', label: 'Un curso', ayuda: 'Matrícula, asistencia, rendimiento, convivencia, apoyos y resultados.', unCurso: true },
  { id: 'traspaso', label: 'Ficha de traspaso', ayuda: 'Los datos del curso y, si lo elige, lo escrito en su ficha.', unCurso: true, textos: true, nombres: true },
  { id: 'resultados', label: 'Resultados', ayuda: 'DIA, dominio lector, prebásica y cuestionario de condiciones.', unCurso: false },
  { id: 'consejo', label: 'Consejo de promoción', ayuda: 'Quiénes requieren análisis y qué se resolvió, en cifras.', unCurso: false, nombres: true },
];

export interface OpcionesPresentacion {
  tipo: TipoPresentacion;
  cursos: string[];
  alcance: string;
  /** Incluye lo escrito en la ficha de traspaso, sin los nombres de estudiantes. */
  textos: boolean;
  nombres: boolean;
  preparada: string;
  fecha: string;
}
export type FuentesPresentacion = Fuentes & { sections: Rec[] };

export const MAX_BARRAS = 12;
export const MAX_PUNTOS = 5;
export const MAX_FILAS = 11;
/** Caracteres que caben en un punto a tamaño legible. */
export const MAX_TEXTO = 260;

const partir = <T,>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, (i + 1) * n));
const cont = (titulo: string, i: number) => (i ? `${titulo} (continuación)` : titulo);

/** Divide un texto largo por oraciones (o palabras) sin perder nada. */
export function partirTexto(t: string, max = MAX_TEXTO): string[] {
  const out: string[] = [];
  let cur = '';
  const agrega = (x: string) => {
    if (cur && cur.length + x.length + 1 > max) {
      out.push(cur);
      cur = '';
    }
    cur = cur ? `${cur} ${x}` : x;
  };
  for (const oracion of t.replace(/\s+/g, ' ').trim().split(/(?<=[.!?;])\s+/)) {
    if (oracion.length <= max) agrega(oracion);
    else for (const w of oracion.split(' ')) for (const y of w.length > max ? (w.match(new RegExp(`.{1,${max}}`, 'gu')) ?? []) : [w]) agrega(y);
  }
  if (cur) out.push(cur);
  return out;
}

export const barras = (titulo: string, list: Barra[], max: number, x: { sub?: string; nota?: string } = {}): Lamina[] => partir(list, MAX_BARRAS).map((l, i) => ({ tipo: 'barras', titulo: cont(titulo, i), barras: l, max: Math.max(1, max), ...x }));
export const puntos = (titulo: string, list: string[], sub?: string): Lamina[] => {
  const todos = list.flatMap((x) => partirTexto(x));
  // Cada lámina lleva hasta cinco puntos y un largo total que quepa.
  const out: string[][] = [];
  let largo = 0;
  for (const p of todos) {
    const cur = out.at(-1);
    if (!cur || cur.length >= MAX_PUNTOS || largo + p.length > MAX_TEXTO * 3) {
      out.push([p]);
      largo = p.length;
    } else {
      cur.push(p);
      largo += p.length;
    }
  }
  return out.map((l, i) => ({ tipo: 'puntos', titulo: cont(titulo, i), puntos: l, ...(sub ? { sub } : {}) }));
};
export const tabla = (titulo: string, head: string[], rows: (string | number)[][], sub?: string): Lamina[] => partir(rows, MAX_FILAS).map((l, i) => ({ tipo: 'tabla', titulo: cont(titulo, i), head, rows: l, ...(sub ? { sub } : {}) }));
const cuenta = (l: { label: string; valor: number }[]): Barra[] => l.map((x) => ({ ...x, texto: coma(x.valor) }));
const mayor = (l: { valor: number }[]) => Math.max(1, ...l.map((x) => x.valor));

function datosCurso(f: Fuentes, id: string): Datos {
  return datosDelCurso(id, { students: estudiantesDe([...f.todos.values()], id, f.year, f.activeYear), attendance: f.attendance, grades: f.grades, events: f.events, agreements: f.agreements, plans: f.plans, results: f.results }, f.year, f.hoy);
}
function asistenciaCurso(f: Fuentes, id: string) {
  const m = porEstudiante(f.attendance);
  const l = f.students.filter((x) => x.course_id === id).map((x) => resumen(m.get(x.id) ?? [], f.anio));
  return { ...resumenCurso(l, f.anio), bajo85: l.filter((x) => x.real < 85).length };
}

/** Láminas de datos comunes a «Un curso» y «Ficha de traspaso». */
function laminasCurso(f: Fuentes, course: Rec): Lamina[] {
  const d = datosCurso(f, course.id);
  const a = asistenciaCurso(f, course.id);
  const r = d.registros;
  return [
    { tipo: 'cifras', titulo: 'El curso en cifras', cifras: [['Estudiantes', String(d.estudiantes.activos)], ['Asistencia', a.estudiantes ? pct(a.real) : '—'], ['Bajo 85 %', String(a.bajo85)], ['Promedio', fmt(d.notas.promedio)], ['Estudiantes PIE', String(d.estudiantes.pie)], ['Acuerdos abiertos', String(d.acuerdos.abiertos)]] },
    ...(d.asistencia.meses.length > 1 ? barras('Inasistencias por mes', cuenta(d.asistencia.meses), mayor(d.asistencia.meses), { sub: `${d.asistencia.ausencias} en el año, ${d.asistencia.justificadas} justificadas` }) : []),
    ...(d.notas.con ? barras('Distribución de promedios', cuenta(d.notas.distribucion), mayor(d.notas.distribucion), { sub: `${d.notas.con} estudiantes con notas · promedio ${fmt(d.notas.promedio)}` }) : []),
    ...(d.notas.asignaturas.length ? barras('Promedio por asignatura', d.notas.asignaturas.map((x) => ({ label: x.nombre, valor: x.promedio, texto: fmt(x.promedio) })), 7, { sub: 'De menor a mayor' }) : []),
    { tipo: 'cifras', titulo: 'Convivencia y registros', cifras: [['Anotaciones positivas', String(r.positivas)], ['Anotaciones negativas', String(r.negativas)], ['Entrevistas', String(r.entrevistas)], ['Cartas y suspensiones', String(r.medidas)], ['Registros reservados', String(r.reservados)]], nota: 'Los registros reservados solo se cuentan.' },
    ...(d.planes.length || d.planesReservados ? barras('Planes de apoyo', cuenta([...d.planes, ...(d.planesReservados ? [{ label: 'Reservados', valor: d.planesReservados }] : [])]), mayor([...d.planes, { valor: d.planesReservados }])) : []),
    ...d.resultados.flatMap((x) => barras(x.titulo, x.ejes.map((e) => ({ ...e, texto: `${e.valor} %` })), 100, { sub: `Logro promedio: ${x.logro} %` })),
  ];
}

function cursosLaminas(f: FuentesPresentacion, courses: Rec[]): Lamina[] {
  const p = { desde: `${f.year}-01-01`, hasta: `${f.year}-12-31` };
  const filas = resumenCursos(courses, { students: f.students, events: f.events, attendance: f.attendance, plans: f.plans, courseEvents: f.courseEvents }, p);
  const suma = (k: 'matricula' | 'registros' | 'entrevistas' | 'reuniones') => filas.reduce((n, r) => n + r[k], 0);
  const porCurso = (k: 'registros' | 'entrevistas' | 'negativas' | 'protocolos' | 'convivencia' | 'reuniones'): Barra[] => cuenta(filas.map((r) => ({ label: s(r.course.name), valor: r[k] })));
  const con = (titulo: string, l: Barra[], sub?: string) => (l.some((x) => x.valor > 0) ? barras(titulo, l, mayor(l), sub ? { sub } : {}) : []);
  const asis = courses.map((c) => ({ c, a: asistenciaCurso(f, c.id) })).filter((x) => x.a.estudiantes);
  const n = asis.reduce((t, x) => t + x.a.estudiantes, 0);
  const pie = cuenta(courses.map((c) => ({ label: s(c.name), valor: f.students.filter((x) => x.course_id === c.id && (x.flags as Record<string, unknown> | undefined)?.pie === true).length })));
  const riesgos = filasDe(f.sections, fichaRiesgos(f.year));
  const rr = courses.map((c) => resumenRiesgos(c, riesgos, new Map(f.agreements.map((a) => [a.id, a])))).filter((r) => r.academicos + r.convivencia > 0);
  return [
    { tipo: 'cifras', titulo: 'Cifras generales', cifras: [['Cursos', String(courses.length)], ['Estudiantes', String(suma('matricula'))], ['Asistencia', n ? pct(Math.round((asis.reduce((t, x) => t + x.a.real * x.a.estudiantes, 0) / n) * 10) / 10) : '—'], ['Registros', String(suma('registros'))], ['Entrevistas', String(suma('entrevistas'))], ['Reuniones', String(suma('reuniones'))]] },
    ...con('Registros por curso', porCurso('registros')),
    ...barras('Asistencia por curso', asis.map(({ c, a }) => ({ label: s(c.name), valor: a.real, texto: pct(a.real) })), 100, { sub: 'Porcentaje real, sin descontar justificados' }),
    ...con('Estudiantes bajo 85 % de asistencia', cuenta(asis.map(({ c, a }) => ({ label: s(c.name), valor: a.bajo85 })))),
    ...con('Entrevistas por curso', porCurso('entrevistas')),
    ...con('Anotaciones negativas por curso', porCurso('negativas')),
    ...con('Registros de convivencia por curso', porCurso('convivencia'), 'Incluye los reservados, solo en cantidad'),
    ...con('Estudiantes PIE por curso', pie),
    ...(rr.length ? tabla('Riesgos de los cursos', ['Curso', 'Nivel', 'Académicos', 'Convivencia', 'Medidas'], rr.map((r) => [s(r.course.name), r.nivel ? NIVEL[r.nivel].label : '—', r.academicos, r.convivencia, r.medidas])) : []),
    ...con('Reuniones por curso', porCurso('reuniones')),
  ];
}

function traspaso(f: FuentesPresentacion, course: Rec, o: OpcionesPresentacion): Lamina[] {
  const filas = filasCurso(filasDe(f.sections, fichaTraspaso(f.year)), course.id);
  // Los textos los escriben personas: se quitan los nombres y apellidos de estudiantes y funcionarios.
  const ocultos = nombresOcultos([...f.todos.values()], [...f.users.values()]).filter((x) => !/^(del|las|los|san)$/i.test(x.value));
  const limpio = (t: string) => (o.nombres ? t : anonymize(t, ocultos).replace(/(\[ESTUDIANTE\]\s*)+/g, '(estudiante) ').replace(/(\[PERSONA\]\s*)+/g, '(funcionario) ').trim());
  const texto = (keys: string[]): Lamina[] => (o.textos ? keys.flatMap((k) => (s(filas.get(k)?.texto).trim() ? puntos(SECCION[k]!.titulo, limpio(s(filas.get(k)!.texto)).split('\n').filter((x) => x.trim())) : [])) : []);
  const focos = (['foco_ped', 'foco_disc'] as const).flatMap((k) => itemsDe(filas.get(k)).map((x) => ({ k, id: s((x as { student_id?: string }).student_id), texto: s(x.texto) })));
  const ritmo = RITMOS.find((r) => r.value === dataDe(filas.get('ritmo')).ritmo);
  const con = conclusionDe(filas.get('conclusion'));
  const sug = sugerenciasDe(filas.get('sugerencias')).filter((x) => x.elegida);
  const enLista = (t: string) => limpio(t).split('\n').filter((x) => x.trim());
  return [
    ...laminasCurso(f, course),
    ...texto(['tray_ped', 'tray_conv', 'fort_ped', 'fort_conv', 'des_ped', 'des_conv']),
    ...(focos.length
      ? o.nombres
        ? tabla(GRUPOS[3].titulo, ['Estudiante', 'Ámbito', 'Motivo'], focos.map((x) => [nombreLista(f.todos.get(x.id)) || '—', x.k === 'foco_ped' ? 'Pedagógico' : 'Convivencia', o.textos ? x.texto : '']))
        : [{ tipo: 'cifras' as const, titulo: GRUPOS[3].titulo, cifras: [['Ámbito pedagógico', String(focos.filter((x) => x.k === 'foco_ped').length)], ['Convivencia', String(focos.filter((x) => x.k === 'foco_disc').length)]] as [string, string][], nota: 'Los nombres están en la ficha de traspaso.' }]
      : []),
    ...(ritmo ? puntos('Ritmo de trabajo', [ritmo.label]) : []),
    ...texto(['rendimiento', 'dia', 'asistencia', 'aprendizaje', 'talleres', 'otros']),
    ...(o.textos
      ? [
          ...(con.texto ? puntos('Conclusión', enLista(con.texto)) : []),
          ...(con.fortalezas ? puntos('Fortalezas', enLista(con.fortalezas)) : []),
          ...(con.desafios ? puntos('Desafíos', enLista(con.desafios)) : []),
          ...(sug.length ? puntos(SECCION.sugerencias!.titulo, sug.map((x) => limpio(x.detalle ? `${x.texto}: ${x.detalle}` : x.texto))) : []),
        ]
      : []),
  ];
}

function resultados(f: Fuentes, courses: Rec[]): Lamina[] {
  const orden = new Map(courses.map((c, i) => [c.id, i]));
  const nombre = (r: Rec) => s(courses.find((c) => c.id === r.course_id)?.name);
  const list = f.results.filter((r) => orden.has(s(r.course_id)) && r.status !== 'anulado').sort((a, b) => orden.get(s(a.course_id))! - orden.get(s(b.course_id))! || porPeriodo(a, b));
  const out: Lamina[] = [];
  const dia = list.filter((r) => r.kind === 'dia' && ejesDe(r).length);
  for (const asig of [...new Set(dia.map((r) => s(r.asignatura)))]) {
    const l = dia.filter((r) => s(r.asignatura) === asig);
    if (courses.length > 1) out.push(...barras(`DIA ${asig}: logro por curso`, l.map((r) => ({ r, v: media(ejesDe(r).map((e) => e.logro))! })).map(({ r, v }) => ({ label: `${nombre(r)} · ${periodoLabel('dia', r.periodo)}`, valor: v, texto: pctRes(v) })), 100));
    for (const r of l) out.push(...barras(`DIA ${asig} · ${nombre(r)}`, ejesDe(r).map((e) => ({ label: e.nombre, valor: e.logro, texto: pctRes(e.logro) })), 100, { sub: periodoLabel('dia', r.periodo) }));
  }
  for (const r of list.filter((x) => x.kind === 'lector')) {
    const x = resumenLector(r);
    if (x.evaluados) out.push(...barras(`Dominio lector · ${nombre(r)}`, cuenta(x.calidad.map((q) => ({ label: q.nombre, valor: q.n }))), mayor(x.calidad.map((q) => ({ valor: q.n }))), { sub: `${periodoLabel('lector', r.periodo)} · ${x.evaluados} evaluados${x.ppm ? ` · ${Math.round(x.ppm)} palabras por minuto en promedio` : ''}` }));
  }
  for (const r of list.filter((x) => x.kind === 'prebasica' && ejesDe(x).length)) out.push(...barras(`Prebásica · ${nombre(r)}`, ejesDe(r).map((e) => ({ label: e.nombre, valor: e.logro, texto: pctRes(e.logro) })), 100, { sub: periodoLabel('prebasica', r.periodo) }));
  for (const r of list.filter((x) => x.kind === 'condiciones')) {
    const e = ejesDe(r);
    const q = e.length ? e.map((x) => ({ label: x.nombre, valor: x.logro, texto: pctRes(x.logro) })) : preguntasDe(r).map((x) => ({ label: x.texto, valor: x.favorable, texto: pctRes(x.favorable) })).sort((a, b) => a.valor - b.valor).slice(0, MAX_BARRAS);
    if (q.length) out.push(...barras(`Condiciones para el aprendizaje · ${nombre(r)}`, q, 100, { sub: `${periodoLabel('condiciones', r.periodo)} · respuestas favorables` }));
  }
  return out;
}

function consejo(f: Fuentes, courses: Rec[], o: OpcionesPresentacion): Lamina[] {
  const l = courses.filter(aplicaDecreto);
  const students = f.students.filter((x) => l.some((c) => c.id === x.course_id));
  const sit = situaciones(students, f.grades, f.attendance, f.dias);
  const r = l.map((c) => resumenConsejo(c, students.filter((x) => x.course_id === c.id), sit));
  const suma = (k: 'total' | 'requieren' | 'porNotas' | 'porAsistencia') => r.reduce((n, x) => n + x[k], 0);
  const ids = new Set(l.map((c) => c.id));
  const consejos = f.courseEvents.filter((e) => e.kind === 'consejo_evaluacion' && e.status !== 'anulado' && ids.has(s(e.course_id)) && (Number(e.anio) || Number(s(e.date).slice(0, 4))) === f.year);
  const cerrados = consejos.filter((e) => Number(e.closed_at) > 0);
  const casos = cerrados.flatMap((e) => casosDe(e).map((c) => ({ e, c })));
  const n = (k: string) => casos.filter((x) => (x.c.resolucion || '') === k).length;
  const medidas = new Map<string, number>();
  for (const { c } of casos) for (const m of c.medidas ?? []) medidas.set(medidaLabel(m), (medidas.get(medidaLabel(m)) ?? 0) + 1);
  const mm = cuenta([...medidas].map(([label, valor]) => ({ label, valor })).sort((a, b) => b.valor - a.valor));
  const repiten = [...repitenciasAcordadas(f.courseEvents, f.year).values()].filter((x) => ids.has(x.courseId));
  return [
    { tipo: 'cifras', titulo: 'Situación de promoción', cifras: [['Estudiantes', String(suma('total'))], ['Requieren análisis', String(suma('requieren'))], ['Por notas', String(suma('porNotas'))], ['Por asistencia', String(suma('porAsistencia'))], ['Consejos cerrados', `${cerrados.length} de ${consejos.length}`], ['Repiten', String(repiten.length)]], nota: 'Criterios del Decreto 67/2018. La repitencia la decide el consejo.' },
    ...(r.some((x) => x.requieren) && l.length > 1 ? barras('Requieren análisis por curso', cuenta(r.map((x) => ({ label: s(x.course.name), valor: x.requieren }))), mayor(r.map((x) => ({ valor: x.requieren })))) : []),
    ...(casos.length ? [{ tipo: 'cifras' as const, titulo: 'Resoluciones del consejo', cifras: ['promueve', 'repite', ''].map((k): [string, string] => [RESOLUCION_LABEL[k]!, String(n(k))]) }] : []),
    ...(mm.length ? barras('Medidas de acompañamiento', mm, mayor(mm)) : []),
    ...(o.nombres && casos.length ? tabla('Casos analizados', ['Curso', 'Estudiante', 'Resolución'], casos.map(({ e, c }) => [s(courses.find((x) => x.id === e.course_id)?.name), nombreLista(f.todos.get(c.student_id)) || 'Estudiante', RESOLUCION_LABEL[c.resolucion || ''] ?? ''])) : []),
  ];
}

export function armarPresentacion(f: FuentesPresentacion, o: OpcionesPresentacion): Lamina[] {
  const courses = f.courses.filter((c) => o.cursos.includes(c.id));
  const uno = courses[0];
  const cuerpo = o.tipo === 'cursos' ? cursosLaminas(f, courses) : o.tipo === 'resultados' ? resultados(f, courses) : o.tipo === 'consejo' ? consejo(f, courses, o) : !uno ? [] : o.tipo === 'curso' ? laminasCurso(f, uno) : traspaso(f, uno, o);
  if (!cuerpo.length) return [];
  const def = PRESENTACIONES.find((p) => p.id === o.tipo)!;
  return [{ tipo: 'portada', titulo: def.unCurso ? s(uno?.name) : def.label, sub: def.unCurso ? (o.tipo === 'traspaso' ? 'Ficha de traspaso' : 'Informe del curso') : o.alcance, lineas: [`Año ${f.year}`, o.fecha, o.preparada].filter(Boolean) }, ...cuerpo];
}
