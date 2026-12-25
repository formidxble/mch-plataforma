/**
 * Datos del curso para la ficha de traspaso y los riesgos: solo agregados calculados con lo que la plataforma ya tiene
 * (matrícula, asistencia, notas, registros, planes y resultados). Los registros reservados se cuentan, nunca se leen.
 */
import { normMonth, storedTotals } from '../../../../backends/shared/attendance';
import { anulado, tipoDeEvento } from './libroRegistro';
import { estaActivo } from './pasoCurso';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** «5,4», «5.4» o 5.4 → 5.4; fuera de 1,0–7,0 no es una nota. */
export function nota(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(s(v).trim().replace(',', '.') || NaN);
  return Number.isFinite(n) && n >= 1 && n <= 7 ? n : null;
}
/** La situación final viene como código («R»), palabra («Repitente») o la frase del informe («La estudiante repite…»). */
export const esRepitencia = (v: string): boolean => /^\s*r\s*$|\bno (?:aprueba|(?:es|fue|ha sido) promovid)/i.test(v) || (/\b(?:repit|reprueba|reprob)/i.test(v) && !/\bno (?:repit|reprueba|reprob)/i.test(v));
const prom = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
export const fmt = (n: number | null, d = 1): string => (n === null ? '—' : n.toFixed(d).replace('.', ','));
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

export interface Barra {
  label: string;
  valor: number;
}
export interface Datos {
  estudiantes: { activos: number; retirados: number; ingresos: number; pie: number };
  notas: {
    /** Estudiantes con promedio. */
    con: number;
    promedio: number | null;
    /** Es el promedio final o el del último semestre cargado. */
    final: boolean;
    distribucion: Barra[];
    asignaturas: { nombre: string; promedio: number; bajo4: number }[];
    /** Ids con dos o más asignaturas bajo 4,0, promedio bajo 4,0 o marcados con riesgo de repitencia. */
    enRiesgo: string[];
    repiten: string[];
  };
  asistencia: {
    ausencias: number;
    justificadas: number;
    atrasos: number;
    /** Solo cuando hay días registrados: con totales sin días no se puede calcular. */
    pct: number | null;
    meses: Barra[];
    /** Bajo 85 % (con días registrados). */
    bajo85: string[];
    /** Más inasistencias del curso, de mayor a menor. */
    mayores: { id: string; n: number }[];
  };
  registros: { positivas: number; negativas: number; entrevistas: number; medidas: number; reservados: number; enfermeria: number; accidentes: number; meses: Barra[]; total: number };
  acuerdos: { abiertos: number; vencidos: number };
  planes: Barra[];
  /** Planes PIE o de convivencia que solo ve su área: se cuentan, sin su tipo ni contenido. */
  planesReservados: number;
  resultados: { titulo: string; logro: number; ejes: Barra[] }[];
}

export interface Fuentes {
  students: Rec[];
  attendance: Rec[];
  grades: Rec[];
  events: Rec[];
  agreements: Rec[];
  plans: Rec[];
  results: Rec[];
}

const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
function porMes(m: Map<string, number>): Barra[] {
  const keys = [...m.keys()].filter(Boolean).sort();
  return keys.map((k) => ({ label: MES[Number(k.slice(5, 7)) - 1] ?? k, valor: m.get(k)! }));
}
const suma = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n);

export const PLAN_LABEL: Record<string, string> = { apoyo: 'Apoyo individual', pie: 'Plan PIE', pai: 'PAI', paci: 'PACI', dec67: 'Decreto 67', convivencia: 'Convivencia', academico: 'Académico', curso: 'Plan de curso' };
const PERIODO: Record<string, string> = { inicial: 'inicio', intermedia: 'intermedia', final: 'cierre', s1: '1.er semestre', s2: '2.º semestre' };
const KIND: Record<string, string> = { dia: 'DIA', lector: 'Dominio lector', prebasica: 'Prebásica' };

export function datosDelCurso(courseId: string, src: Fuentes, year: number, hoy: string): Datos {
  const { students } = src;
  const ids = new Set(students.map((x) => x.id));
  const activos = students.filter((x) => estaActivo(x) || Number(x.promoted_year) > year);
  const vivos = new Set(activos.map((x) => x.id));

  // Notas: el promedio final si está; si no, el del último período cargado.
  const mejor = new Map<string, Rec>();
  const peso = (p: unknown) => (s(p) === 'FINAL' ? 9 : Number(/\d/.exec(s(p))?.[0] ?? 0));
  for (const g of src.grades) {
    const id = s(g.student_id);
    if (!vivos.has(id)) continue;
    const cur = mejor.get(id);
    if (!cur || peso(g.period) > peso(cur.period)) mejor.set(id, g);
  }
  const promedios: number[] = [];
  const porAsig = new Map<string, number[]>();
  const enRiesgo: string[] = [];
  const repiten: string[] = [];
  let finales = 0;
  for (const [id, g] of mejor) {
    if (s(g.period) === 'FINAL') finales++;
    let rojos = 0;
    const suyas: number[] = [];
    for (const a of arr(g.asignaturas).map(obj)) {
      const n = nota(a.final) ?? prom(arr(a.notas).map(nota).filter((x): x is number => x !== null));
      if (n === null || !s(a.nombre)) continue;
      suyas.push(n);
      if (n < 4) rojos++;
      porAsig.set(s(a.nombre), [...(porAsig.get(s(a.nombre)) ?? []), n]);
    }
    const p = nota(g.promedio_general) ?? prom(suyas);
    if (p !== null) promedios.push(p);
    if (esRepitencia(s(g.situacion_final))) repiten.push(id);
    if (rojos >= 2 || (p !== null && p < 4)) enRiesgo.push(id);
  }
  for (const x of activos) {
    if (obj(x.flags).riesgo_repitencia === true) enRiesgo.push(x.id);
    // La lista de repitentes del colegio llega con el paso de curso.
    const paso = obj(x.paso_curso);
    if (paso.accion === 'repite' && Number(paso.anio) === year + 1) repiten.push(x.id);
  }
  const tramo = (a: number, b: number) => promedios.filter((n) => Math.round(n * 10) / 10 >= a && Math.round(n * 10) / 10 < b).length;

  // Asistencia
  const aus = new Map<string, number>();
  const dias = new Map<string, number>();
  const meses = new Map<string, number>();
  let justificadas = 0;
  let atrasos = 0;
  for (const a of src.attendance) {
    const id = s(a.student_id);
    if (!ids.has(id)) continue;
    const t = storedTotals(a);
    justificadas += t.justificados;
    atrasos += t.atrasos;
    suma(aus, id, t.ausentes);
    suma(meses, normMonth(a.month), t.ausentes);
    if (t.registrados > 0 && t.registrados >= t.ausentes) suma(dias, id, t.registrados);
  }
  const conDias = [...dias.keys()].filter((id) => dias.get(id)! >= 10);
  const totDias = conDias.reduce((n, id) => n + dias.get(id)!, 0);
  const totAus = conDias.reduce((n, id) => n + (aus.get(id) ?? 0), 0);

  // Registros
  const r = { positivas: 0, negativas: 0, entrevistas: 0, medidas: 0, reservados: 0, enfermeria: 0, accidentes: 0, total: 0 };
  const regMes = new Map<string, number>();
  for (const e of src.events) {
    if (anulado(e) || !ids.has(s(e.student_id))) continue;
    r.total++;
    if (e.restricted === true) {
      r.reservados++;
      continue;
    }
    if (e.area === 'enfermeria') {
      r.enfermeria++;
      if (obj(e.flags).seguro_escolar === true) r.accidentes++;
      continue;
    }
    const t = tipoDeEvento(e);
    if (t === 'anotacion_pos') r.positivas++;
    else if (t === 'anotacion_neg') {
      r.negativas++;
      suma(regMes, s(e.date).slice(0, 7));
    } else if (t === 'entrevista') r.entrevistas++;
    else if (t === 'suspension' || t === 'carta') r.medidas++;
  }

  const abiertos = src.agreements.filter((a) => (a.scope_type === 'student' ? ids.has(s(a.scope_id)) : s(a.course_id) === courseId || s(a.scope_id) === courseId) && a.kind !== 'entrevista' && a.status !== 'cumplido' && a.status !== 'anulado');
  const planes = new Map<string, number>();
  let planesReservados = 0;
  for (const p of src.plans) {
    if (p.status === 'anulado') continue;
    if (p.scope_type === 'course' ? s(p.scope_id) !== courseId : !ids.has(s(p.scope_id))) continue;
    if (p.restricted === true) {
      planesReservados++;
      continue;
    }
    suma(planes, PLAN_LABEL[s(p.type)] ?? 'Otros planes');
  }
  const resultados = src.results
    .filter((x) => s(x.course_id) === courseId && KIND[s(x.kind)] && x.status !== 'anulado')
    .map((x) => {
      const ejes = arr(x.ejes).map(obj).flatMap((e) => (Number.isFinite(Number(e.logro)) && s(e.nombre) && e.logro !== '' && e.logro !== null ? [{ label: s(e.nombre), valor: Math.round(Number(e.logro)) }] : []));
      return { orden: `${s(x.kind)}${s(x.asignatura)}${s(x.fecha)}`, titulo: `${KIND[s(x.kind)]}${s(x.asignatura) ? ` ${s(x.asignatura)}` : ''}${s(x.periodo) ? ` · ${PERIODO[s(x.periodo)] ?? s(x.periodo)}` : ''}`, logro: Math.round(prom(ejes.map((e) => e.valor)) ?? 0), ejes };
    })
    .filter((x) => x.ejes.length)
    .sort((a, b) => a.orden.localeCompare(b.orden))
    .map(({ orden: _o, ...x }) => x);

  return {
    estudiantes: {
      activos: activos.length,
      retirados: students.length - activos.length,
      ingresos: students.filter((x) => s(obj(x.matricula).fecha_ingreso) >= `${year}-04-01` && s(obj(x.matricula).fecha_ingreso) <= `${year}-12-31`).length,
      pie: activos.filter((x) => obj(x.flags).pie === true).length,
    },
    notas: {
      con: promedios.length,
      promedio: prom(promedios),
      final: finales > 0 && finales >= mejor.size / 2,
      distribucion: [
        { label: 'Bajo 4,0', valor: tramo(0, 4) },
        { label: '4,0 a 4,9', valor: tramo(4, 5) },
        { label: '5,0 a 5,9', valor: tramo(5, 6) },
        { label: '6,0 a 7,0', valor: tramo(6, 8) },
      ],
      asignaturas: [...porAsig.entries()].map(([nombre, l]) => ({ nombre, promedio: prom(l)!, bajo4: l.filter((n) => n < 4).length })).sort((a, b) => a.promedio - b.promedio),
      enRiesgo: [...new Set(enRiesgo)],
      repiten: [...new Set(repiten)],
    },
    asistencia: {
      ausencias: [...aus.values()].reduce((a, b) => a + b, 0),
      justificadas,
      atrasos,
      pct: totDias ? Math.round((1 - totAus / totDias) * 1000) / 10 : null,
      meses: porMes(meses),
      bajo85: conDias.filter((id) => vivos.has(id) && 1 - (aus.get(id) ?? 0) / dias.get(id)! < 0.85),
      mayores: [...aus.entries()].filter(([id, n]) => vivos.has(id) && n > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, n]) => ({ id, n })),
    },
    registros: { ...r, meses: porMes(regMes) },
    acuerdos: { abiertos: abiertos.length, vencidos: abiertos.filter((a) => s(a.due_date) && s(a.due_date) < hoy).length },
    planes: [...planes.entries()].map(([label, valor]) => ({ label, valor })).sort((a, b) => b.valor - a.valor),
    planesReservados,
    resultados,
  };
}

const y = (l: string[]) => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} y ${l.at(-1)}`);
const cant = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Borrador de una sección con los datos del curso (sin IA). Vacío si no hay datos suficientes. */
export function borradorDatos(key: string, d: Datos): string {
  const { estudiantes: e, notas: n, asistencia: a, registros: r } = d;
  switch (key) {
    case 'matricula':
      return e.activos ? `El curso termina con ${cant(e.activos, 'estudiante activo', 'estudiantes activos')}. ${e.ingresos ? `Desde abril ingresaron ${e.ingresos}.` : 'No hay ingresos registrados desde abril.'} ${e.retirados ? `Se retiraron ${e.retirados}.` : 'No hay retiros registrados.'}` : '';
    case 'rendimiento': {
      if (n.promedio === null) return '';
      const bajas = n.asignaturas.slice(0, 3).map((x) => `${x.nombre} (${fmt(x.promedio)})`);
      const altas = n.asignaturas.slice(-2).reverse().map((x) => `${x.nombre} (${fmt(x.promedio)})`);
      return `El promedio general del curso es ${fmt(n.promedio)}, con ${cant(n.con, 'estudiante evaluado', 'estudiantes evaluados')}${n.final ? '' : ' (último período cargado)'}.${bajas.length ? ` Las asignaturas con menor promedio son ${y(bajas)}.` : ''}${n.asignaturas.length > 4 ? ` Las de mejor resultado son ${y(altas)}.` : ''}`;
    }
    case 'riesgo':
      if (!n.con && !n.enRiesgo.length && !n.repiten.length) return '';
      return `${n.enRiesgo.length ? `${cant(n.enRiesgo.length, 'estudiante presenta', 'estudiantes presentan')} riesgo de repitencia según ${n.final ? 'sus notas finales' : 'las notas del último período cargado'} o la ficha.` : n.con ? 'No hay estudiantes con riesgo de repitencia según las notas cargadas.' : ''}${n.repiten.length ? ` ${cant(n.repiten.length, 'estudiante figura', 'estudiantes figuran')} con situación final de repitencia.` : ''}`.trim();
    case 'asistencia':
      if (!a.ausencias) return '';
      return `Durante el año se registraron ${cant(a.ausencias, 'inasistencia', 'inasistencias')}${a.justificadas ? ` (${a.justificadas} con justificación)` : ''} y ${cant(a.atrasos, 'atraso', 'atrasos')}.${a.pct !== null ? ` La asistencia de los días registrados es de ${fmt(a.pct)} %.` : ''}${a.bajo85.length ? ` ${cant(a.bajo85.length, 'estudiante está', 'estudiantes están')} bajo 85 %.` : ''}`;
    case 'disciplina':
      if (!r.negativas && !r.positivas && !r.medidas) return '';
      return `El año registra ${cant(r.negativas, 'anotación negativa', 'anotaciones negativas')} y ${cant(r.positivas, 'positiva', 'positivas')}${r.medidas ? `, además de ${cant(r.medidas, 'carta o medida formal', 'cartas o medidas formales')}` : ''}.`;
    case 'convivencia':
      if (!r.entrevistas && !r.negativas) return '';
      return `Se realizaron ${cant(r.entrevistas, 'entrevista', 'entrevistas')} con estudiantes y familias.${d.acuerdos.abiertos ? ` Quedan ${cant(d.acuerdos.abiertos, 'acuerdo abierto', 'acuerdos abiertos')}${d.acuerdos.vencidos ? `, ${d.acuerdos.vencidos} con plazo vencido` : ''}.` : ' No quedan acuerdos abiertos.'}`;
    case 'pie':
      return e.pie ? `El curso tiene ${cant(e.pie, 'estudiante', 'estudiantes')} en el Programa de Integración.${d.planes.length ? ` Planes registrados: ${y(d.planes.map((p) => `${p.label} (${p.valor})`))}.` : ''}` : '';
    case 'salud':
      return r.enfermeria ? `Enfermería registró ${cant(r.enfermeria, 'atención', 'atenciones')} del curso${r.accidentes ? `, ${r.accidentes} por accidente escolar` : ''}. Confirmar en marzo los cuidados particulares con enfermería y las familias.` : '';
    case 'dia':
      return d.resultados.length ? `Resultados cargados: ${y(d.resultados.map((x) => `${x.titulo} (${x.logro} % de logro medio)`))}.` : '';
    default:
      return '';
  }
}

/** Resumen en texto, sin nombres ni datos de una persona, para dar contexto a la IA. */
export function datosEnTexto(d: Datos): string {
  return [
    ...['matricula', 'rendimiento', 'riesgo', 'asistencia', 'disciplina', 'convivencia', 'pie', 'dia'].map((k) => borradorDatos(k, d)),
    d.notas.con ? `Distribución de promedios: ${d.notas.distribucion.map((x) => `${x.label}: ${x.valor}`).join('; ')}.` : '',
  ]
    .filter(Boolean)
    .map((x) => `- ${x}`)
    .join('\n');
}
