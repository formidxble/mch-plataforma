/**
 * Riesgos del curso (`course_sections`, ficha `riesgos_AAAA`, docs/09): riesgos académicos y de convivencia a partir de
 * datos agregados, con medidas que se siguen como acuerdos del curso. Lógica pura.
 */
import { datosEnTexto, fmt, type Datos } from './libroTraspasoDatos';
import { armarPedido, leerJson } from './libroTraspasoIa';
import { filasCurso, opSeccion, type Filas } from './libroTraspaso';
import { nivelDe } from './pasoCurso';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export type Ambito = 'academico' | 'convivencia';
export const AMBITO: Record<Ambito, string> = { academico: 'Académicos', convivencia: 'Convivencia' };
export type Nivel = 'alto' | 'medio' | 'bajo';
export const NIVEL: Record<Nivel, { label: string; tone: 'danger' | 'warn' | 'ok' }> = { alto: { label: 'Alto', tone: 'danger' }, medio: { label: 'Medio', tone: 'warn' }, bajo: { label: 'Bajo', tone: 'ok' } };
const nivel = (v: unknown): Nivel => (/^alt/i.test(s(v)) ? 'alto' : /^baj/i.test(s(v)) ? 'bajo' : 'medio');

export interface Medida {
  id: string;
  texto: string;
  responsable_id: string;
  plazo: string;
  agreement_id: string;
}
export interface Riesgo {
  id: string;
  texto: string;
  nivel: Nivel;
  evidencia: string;
  seguimiento: string;
  /** Responsable escrito a mano en la plataforma anterior. */
  responsable: string;
  ia: boolean;
  medidas: Medida[];
}
export const fichaRiesgos = (year: number) => `riesgos_${year}`;

export function riesgosDe(r: Rec | undefined): Riesgo[] {
  return (Array.isArray(r?.items) ? (r.items as unknown[]) : []).map(obj).map((x, i) => ({
    id: s(x.id) || `r${i + 1}`,
    texto: s(x.texto),
    nivel: nivel(x.nivel),
    evidencia: s(x.evidencia),
    seguimiento: s(x.seguimiento),
    responsable: s(x.responsable),
    ia: x.ia === true,
    medidas: (Array.isArray(x.medidas) ? (x.medidas as unknown[]) : []).map(obj).map((m, j) => ({ id: s(m.id) || `m${j + 1}`, texto: s(m.texto), responsable_id: s(m.responsable_id), plazo: s(m.plazo), agreement_id: s(m.agreement_id) })),
  }));
}

/** Nivel del riesgo más alto de la lista. */
export const nivelMayor = (l: Pick<Riesgo, 'nivel'>[]): Nivel | '' => (['alto', 'medio', 'bajo'] as const).find((n) => l.some((r) => r.nivel === n)) ?? '';
/** El nivel general es el del riesgo más alto, salvo que alguien lo haya fijado. */
export function nivelGeneral(filas: ReadonlyMap<string, Rec>): Nivel | '' {
  const fijo = s(obj(filas.get('sintesis')?.data).nivel_general);
  if (fijo) return nivel(fijo);
  return nivelMayor((['academico', 'convivencia'] as const).flatMap((k) => riesgosDe(filas.get(k))));
}

export interface ResumenRiesgos {
  course: Rec;
  nivel: Nivel | '';
  academicos: number;
  convivencia: number;
  altos: number;
  medidas: number;
  pendientes: number;
  revisado: string;
}
export function resumenRiesgos(course: Rec, todas: Filas, agreements: Map<string, Rec>): ResumenRiesgos {
  const f = filasCurso(todas, course.id);
  const a = riesgosDe(f.get('academico'));
  const c = riesgosDe(f.get('convivencia'));
  const medidas = [...a, ...c].flatMap((x) => x.medidas);
  return {
    course,
    nivel: nivelGeneral(f),
    academicos: a.length,
    convivencia: c.length,
    altos: [...a, ...c].filter((x) => x.nivel === 'alto').length,
    medidas: medidas.length,
    pendientes: medidas.filter((m) => m.agreement_id && agreements.get(m.agreement_id)?.status !== 'cumplido').length,
    revisado: s(obj(obj(f.get('sintesis')?.data).revisado).fecha),
  };
}

export type Borrador = Omit<Riesgo, 'id'>;
const B = (texto: string, n: Nivel, evidencia: string, seguimiento: string, medidas: string[]): Borrador => ({ texto, nivel: n, evidencia, seguimiento, responsable: '', ia: false, medidas: medidas.map((m, i) => ({ id: `m${i + 1}`, texto: m, responsable_id: '', plazo: '', agreement_id: '' })) });

/** Propuesta sin IA: reglas simples sobre los datos del curso, siempre con la evidencia que la sostiene. */
export function riesgosPorDatos(d: Datos): Record<Ambito, Borrador[]> {
  const n = d.estudiantes.activos || 1;
  const out: Record<Ambito, Borrador[]> = { academico: [], convivencia: [] };
  const rep = d.notas.enRiesgo.length;
  if (rep) out.academico.push(B('Riesgo de repitencia', rep / n >= 0.15 ? 'alto' : 'medio', `${rep} de ${n} estudiantes con dos o más asignaturas bajo 4,0, promedio bajo 4,0 o marcados en su ficha.`, 'Revisar notas cada mes.', ['Plan de apoyo para cada estudiante en riesgo', 'Entrevista con las familias']));
  const bajas = d.notas.asignaturas.filter((a) => a.promedio < 4.5 || a.bajo4 / n >= 0.25).slice(0, 3);
  if (bajas.length) out.academico.push(B(`Aprendizajes descendidos en ${bajas.map((a) => a.nombre).join(', ')}`, bajas.some((a) => a.promedio < 4) ? 'alto' : 'medio', bajas.map((a) => `${a.nombre}: promedio ${fmt(a.promedio)}, ${a.bajo4} bajo 4,0`).join('; '), 'Comparar con la siguiente evaluación.', ['Reforzamiento focalizado', 'Ajustar la planificación con el equipo de aula']));
  const dia = d.resultados.flatMap((r) => r.ejes.filter((e) => e.valor < 50).map((e) => `${r.titulo}, ${e.label}: ${e.valor} %`));
  if (dia.length) out.academico.push(B('Ejes con bajo logro en evaluaciones externas', 'medio', dia.slice(0, 5).join('; '), 'Repetir la medición en la próxima aplicación.', ['Trabajar el eje más bajo en las primeras semanas']));
  const a = d.asistencia;
  const prom = a.ausencias / n;
  if (a.bajo85.length || (a.pct === null && prom >= 15)) out.academico.push(B('Inasistencia reiterada', a.bajo85.length / n >= 0.2 || prom >= 25 ? 'alto' : 'medio', a.bajo85.length ? `${a.bajo85.length} estudiantes bajo 85 % de asistencia.` : `${a.ausencias} inasistencias en el año, ${fmt(prom)} por estudiante.`, 'Revisar la asistencia cada semana.', ['Contacto con las familias desde la tercera inasistencia del mes']));
  const r = d.registros;
  if (r.negativas / n >= 1) out.convivencia.push(B('Conflictos y faltas frecuentes en el curso', r.negativas / n >= 2.5 ? 'alto' : 'medio', `${r.negativas} anotaciones negativas y ${r.positivas} positivas en el año.`, 'Comparar las anotaciones de cada mes.', ['Renovar los acuerdos de curso', 'Reconocer avances con anotaciones positivas']));
  if (r.medidas) out.convivencia.push(B('Situaciones que requirieron medidas formales', r.medidas >= 5 ? 'alto' : 'medio', `${r.medidas} cartas o suspensiones en el año.`, 'Seguimiento de cada compromiso.', ['Revisar el cumplimiento de los compromisos con convivencia']));
  if (d.acuerdos.vencidos) out.convivencia.push(B('Acuerdos sin cerrar', d.acuerdos.vencidos >= 10 ? 'alto' : 'bajo', `${d.acuerdos.vencidos} acuerdos con plazo vencido.`, 'Revisar la lista de acuerdos cada quincena.', ['Cerrar o reprogramar los acuerdos vencidos']));
  if (a.atrasos / n >= 3) out.convivencia.push(B('Atrasos frecuentes', 'bajo', `${a.atrasos} atrasos en el año.`, 'Revisar cada mes.', ['Acuerdo de puntualidad con el curso']));
  return out;
}

/** En qué fijarse según la edad del curso (contexto para la IA y la revisión). */
export function contextoNivel(c: Rec): string {
  const n = nivelDe(c)?.nivel;
  if (n === undefined) return '';
  if (n <= 1) return 'Educación parvularia: adaptación, lenguaje, autonomía y vínculo con las familias.';
  if (n <= 5) return '1.er ciclo básico: lectura, escritura, cálculo y convivencia en juegos y recreos.';
  if (n <= 9) return '2.º ciclo básico: hábitos de estudio, relaciones entre pares y uso de redes sociales.';
  return 'Enseñanza media: asistencia, proyecto de vida, bienestar y consumo responsable de redes.';
}

export function pedidoRiesgos(c: Rec, d: Datos): string {
  return armarPedido(
    'Eres parte del equipo de gestión de un colegio chileno. Con datos agregados de un curso, identifica riesgos preventivos, sin inventar datos ni señalar estudiantes. Responde SOLO con un JSON válido: {"resumen": "2 a 3 oraciones", "academico": [{"riesgo": "título breve", "nivel": "alto|medio|bajo", "evidencia": "dato que lo sostiene", "medidas": ["acción concreta"], "seguimiento": "cómo se verá el avance"}], "convivencia": [igual formato]}. Hasta 3 riesgos por ámbito y 2 medidas por riesgo.',
    `${contextoNivel(c)}\nDatos del año:\n${datosEnTexto(d)}`,
    [],
  );
}
export function leerRiesgos(text: string): { resumen: string; academico: Borrador[]; convivencia: Borrador[] } {
  const j = leerJson(text);
  if (!j) return { resumen: text.trim(), academico: [], convivencia: [] };
  const l = (v: unknown): Borrador[] =>
    (Array.isArray(v) ? v : [])
      .map(obj)
      .map((x) => ({ ...B(s(x.riesgo) || s(x.titulo) || s(x.texto), nivel(x.nivel), s(x.evidencia), s(x.seguimiento), (Array.isArray(x.medidas) ? x.medidas : []).map(s).filter(Boolean).slice(0, 4)), ia: true }))
      .filter((x) => x.texto)
      .slice(0, 5);
  return { resumen: s(j.resumen), academico: l(j.academico), convivencia: l(j.convivencia) };
}

export interface CambioRiesgos {
  academico: Riesgo[];
  convivencia: Riesgo[];
  resumen: string;
  nivel: Nivel | '';
  ia: boolean;
}
/**
 * Guarda los riesgos, marca la revisión y crea un acuerdo del curso por cada medida con responsable y plazo. Si la
 * medida ya tenía acuerdo, lo pone al día (sin tocar su estado); si se quitó, su acuerdo abierto se anula.
 */
export function opsGuardarRiesgos(ficha: string, course: Rec, filas: ReadonlyMap<string, Rec>, x: CambioRiesgos, agreements: Map<string, Rec>, o: { hoy: string; por: string; userId: string; now: number; nombre: (id: string) => string }, makeId: (prefix: string) => string): MutateOp[] {
  const ops: MutateOp[] = [];
  const vigentes = new Set<string>();
  const poner = (l: Riesgo[]): Riesgo[] =>
    l.map((r) => ({
      ...r,
      medidas: r.medidas
        .filter((m) => m.texto.trim())
        .map((m) => {
          if (!m.responsable_id || !m.plazo) {
            if (m.agreement_id) vigentes.add(m.agreement_id);
            return m;
          }
          const cur = m.agreement_id ? agreements.get(m.agreement_id) : undefined;
          const id = m.agreement_id || makeId('agr_');
          vigentes.add(id);
          const data = { scope_type: 'course', scope_id: course.id, course_id: course.id, origen: ficha, text: m.texto.trim(), due_date: m.plazo, responsible_id: m.responsable_id, responsible_name: o.nombre(m.responsable_id) };
          if (!cur && !m.agreement_id) ops.push({ table: 'agreements', op: 'upsert', id, expectedRev: 0, data: { ...data, status: 'pendiente', history: [] } });
          else if (cur && (['text', 'due_date', 'responsible_id'] as const).some((k) => cur[k] !== data[k])) ops.push({ table: 'agreements', op: 'upsert', id, expectedRev: cur.rev, data: { ...cur, ...data } });
          return { ...m, agreement_id: id };
        }),
    }));
  const nuevos = { academico: poner(x.academico), convivencia: poner(x.convivencia) };
  for (const k of ['academico', 'convivencia'] as const) {
    for (const m of riesgosDe(filas.get(k)).flatMap((r) => r.medidas)) {
      const cur = m.agreement_id && !vigentes.has(m.agreement_id) ? agreements.get(m.agreement_id) : undefined;
      if (cur && cur.status !== 'cumplido' && cur.status !== 'anulado') ops.push({ table: 'agreements', op: 'upsert', id: cur.id, expectedRev: cur.rev, data: { ...cur, status: 'anulado', history: [...(Array.isArray(cur.history) ? cur.history : []), { at: o.now, by: o.userId, from: cur.status, to: 'anulado' }] } });
    }
    ops.push(opSeccion(ficha, course.id, k, filas.get(k), { items: nuevos[k], status: 'lista' }));
  }
  const sin = filas.get('sintesis');
  const prev = obj(sin?.data);
  ops.push(opSeccion(ficha, course.id, 'sintesis', sin, { texto: x.resumen.trim(), status: 'lista', data: { ...prev, nivel_general: x.nivel, ...(x.ia ? { ia: { fecha: o.hoy, por: o.por } } : {}), revisado: { fecha: o.hoy, por: o.por } } }));
  return ops;
}
