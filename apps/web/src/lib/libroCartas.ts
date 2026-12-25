/**
 * Cartas de compromiso (docs/09): plantillas propias con campos que se completan solos, sugerencia de estudiantes que
 * requieren carta y estado de cada una. La carta es un `student_events` con `kind: 'carta'` y su texto en `carta`.
 */
import { storedTotals } from '../../../../backends/shared/attendance';
import { isoWeekday } from './dates';
import { configDe, normativasDe, type VariablesLibro } from './libroConfig';
import { cartasDeActa } from './libroDocumentos';
import { firmantesDe, FUNCIONES_FIRMA } from './libroFirmantes';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// ---------- Notas y asistencia ----------

const nota = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(s(v).replace(',', '.').trim() || NaN);
  return Number.isFinite(n) && n >= 1 && n <= 7 ? n : null;
};
export const notaTxt = (n: number) => n.toFixed(1).replace('.', ',');

export interface Academico {
  promedio: number | null;
  asignaturas: { nombre: string; nota: number }[];
  /** Reprobadas (bajo 4,0). */
  reprobadas: { nombre: string; nota: number }[];
  /** Bajo la nota de riesgo configurada, incluidas las reprobadas. */
  riesgo: { nombre: string; nota: number }[];
}

const ORDEN_PERIODO = ['FINAL', 'S2', 'S1'];

/** Situación académica según el período más reciente con notas. */
export function academicoDe(grades: Rec[], studentId: string, notaRiesgo: number): Academico {
  const mias = grades.filter((g) => g.student_id === studentId);
  const con = (g: Rec | undefined) =>
    (Array.isArray(g?.asignaturas) ? (g.asignaturas as Record<string, unknown>[]) : [])
      .map((a) => ({ nombre: s(a.nombre), nota: nota(a.final) }))
      .filter((a): a is { nombre: string; nota: number } => a.nombre !== '' && a.nota !== null);
  const g = ORDEN_PERIODO.map((p) => mias.find((x) => x.period === p && con(x).length)).find(Boolean) ?? ORDEN_PERIODO.map((p) => mias.find((x) => x.period === p)).find(Boolean);
  const asignaturas = con(g);
  const media = asignaturas.length ? asignaturas.reduce((n, a) => n + a.nota, 0) / asignaturas.length : null;
  return { promedio: nota(g?.promedio_general) ?? media, asignaturas, reprobadas: asignaturas.filter((a) => a.nota < 4), riesgo: asignaturas.filter((a) => a.nota < notaRiesgo).sort((a, b) => a.nota - b.nota) };
}

export interface ResumenAsistencia {
  porcentaje: number | null;
  ausentes: number;
  atrasos: number;
  justificados: number;
}

/** Días de lunes a viernes entre marzo y la fecha (tope: días de clases del año). Es una estimación. */
export function diasTranscurridos(hoy: string, diasClases: number): number {
  let n = 0;
  const [y] = hoy.split('-');
  const d = new Date(`${y}-03-01T12:00:00Z`);
  for (let i = 0; i < 366 && n < diasClases; i++, d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (iso > hoy) break;
    if (isoWeekday(iso) <= 5) n++;
  }
  return n;
}

/** Asistencia acumulada: sobre los días registrados o, si solo se marcan inasistencias, sobre los días transcurridos. */
export function asistenciaDe(attendance: Rec[], studentId: string, hoy: string, diasClases: number): ResumenAsistencia {
  const t = { ausentes: 0, atrasos: 0, justificados: 0, presentes: 0, registrados: 0 };
  const mias = attendance.filter((a) => a.student_id === studentId);
  for (const a of mias) {
    const x = storedTotals(a);
    for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += x[k];
  }
  // Con pocos «presentes» marcados, el total registrado no representa los días de clases.
  const dias = diasTranscurridos(hoy, diasClases);
  const base = t.presentes > t.ausentes && t.registrados >= dias * 0.5 ? t.registrados : dias;
  const porcentaje = mias.length && base > 0 ? Math.max(0, Math.round(((base - t.ausentes) / base) * 1000) / 10) : null;
  return { porcentaje, ausentes: t.ausentes, atrasos: t.atrasos, justificados: t.justificados };
}

/** Motivos de riesgo de repitencia según el art. 10 del Decreto 67 (asignaturas reprobadas, promedio y asistencia). */
export function riesgoRepitencia(a: Academico, asis: ResumenAsistencia, minima = 85): string[] {
  const out: string[] = [];
  const n = a.reprobadas.length;
  if (n === 1 && a.promedio !== null && a.promedio < 4.5) out.push('Una asignatura reprobada y promedio bajo 4,5');
  if (n === 2 && a.promedio !== null && a.promedio < 5) out.push('Dos asignaturas reprobadas y promedio bajo 5,0');
  if (n > 2) out.push(`${n} asignaturas reprobadas`);
  if (asis.porcentaje !== null && asis.porcentaje < minima) out.push(`Asistencia bajo ${minima} %`);
  return out;
}

// ---------- Plantillas ----------

export type Criterio = '' | 'asistencia' | 'academico' | 'reforzamiento';
export const CRITERIOS: { value: Criterio; label: string }[] = [
  { value: '', label: 'Sin sugerencia (elegir a mano)' },
  { value: 'asistencia', label: 'Asistencia bajo el mínimo' },
  { value: 'academico', label: 'Asignaturas reprobadas o riesgo de repitencia' },
  { value: 'reforzamiento', label: 'Lenguaje o Matemática en riesgo' },
];

export interface PlantillaCarta {
  id: string;
  nombre: string;
  descripcion: string;
  titulo: string;
  cuerpo: string;
  /** Quiénes firman: `apoderado`, `estudiante`, `profesor_jefe`, `emisor` o una función de `FUNCIONES_FIRMA`. */
  firmas: string[];
  criterio: Criterio;
}

export const FIRMAS_CARTA: { id: string; label: string }[] = [
  { id: 'apoderado', label: 'Apoderado(a)' },
  { id: 'estudiante', label: 'Estudiante' },
  { id: 'profesor_jefe', label: 'Profesor(a) jefe' },
  { id: 'emisor', label: 'Quien emite la carta' },
  ...FUNCIONES_FIRMA.map((f) => ({ id: f.id, label: f.cargo })),
];

/** Campos `{{…}}` disponibles al escribir una plantilla. */
export const CAMPOS_CARTA: { id: string; label: string }[] = [
  { id: 'estudiante', label: 'Nombre del estudiante' },
  { id: 'run', label: 'RUN del estudiante' },
  { id: 'curso', label: 'Curso' },
  { id: 'profesor_jefe', label: 'Profesor(a) jefe' },
  { id: 'apoderado', label: 'Nombre del apoderado(a)' },
  { id: 'run_apoderado', label: 'RUN del apoderado(a)' },
  { id: 'parentesco', label: 'Parentesco' },
  { id: 'telefono', label: 'Teléfono del apoderado(a)' },
  { id: 'correo', label: 'Correo del apoderado(a)' },
  { id: 'domicilio', label: 'Dirección particular' },
  { id: 'fecha', label: 'Fecha de la carta' },
  { id: 'anio', label: 'Año' },
  { id: 'asistencia', label: 'Porcentaje de asistencia' },
  { id: 'inasistencias', label: 'Días de inasistencia' },
  { id: 'justificadas', label: 'Inasistencias justificadas' },
  { id: 'atrasos', label: 'Atrasos' },
  { id: 'promedio', label: 'Promedio general' },
  { id: 'asignaturas_riesgo', label: 'Asignaturas con riesgo' },
  { id: 'asignaturas_reprobadas', label: 'Asignaturas reprobadas' },
  { id: 'nota_lenguaje', label: 'Promedio en Lenguaje' },
  { id: 'nota_matematica', label: 'Promedio en Matemática' },
  { id: 'motivos', label: 'Motivos de riesgo de repitencia' },
  { id: 'emisor', label: 'Quien emite la carta' },
  ...FUNCIONES_FIRMA.map((f) => ({ id: f.id, label: `Nombre: ${f.cargo}` })),
];

export const PLANTILLAS_BASE: PlantillaCarta[] = [
  {
    id: 'compromiso_asistencia',
    nombre: 'Compromiso de asistencia',
    descripcion: 'Para estudiantes con asistencia bajo el mínimo de promoción.',
    titulo: 'Compromiso de asistencia',
    criterio: 'asistencia',
    firmas: ['apoderado', 'estudiante', 'inspectoria', 'profesor_jefe'],
    cuerpo: `Concepción, {{fecha}}

Estimada familia de {{estudiante}}, {{curso}}:

Asistir a clases todos los días permite aprender con continuidad y compartir con el curso. Al revisar los registros del año, queremos contarles cómo va la asistencia de {{estudiante}} y acordar juntos cómo mejorarla.

## Situación a la fecha
- Asistencia acumulada: {{asistencia}}
- Días de inasistencia: {{inasistencias}} (justificados: {{justificadas}})
- Atrasos: {{atrasos}}

La asistencia es uno de los requisitos de promoción escolar. Mantenerla sobre el 85 % evita que el año quede en riesgo y permite recuperar a tiempo lo que no se alcanzó a trabajar en clases.

## Como familia nos comprometemos a
- Procurar que {{estudiante}} asista todos los días y llegue puntualmente.
- Avisar y justificar cada inasistencia, con certificado médico cuando corresponda.
- Informar al colegio si hay una dificultad de salud, transporte u otra que impida asistir.
- Ponernos al día con los contenidos y las evaluaciones de los días de ausencia.

## Como colegio nos comprometemos a
- Informar oportunamente a la familia sobre la asistencia.
- Facilitar la recuperación de aprendizajes y evaluaciones pendientes.
- Buscar apoyos con la familia cuando existan dificultades para asistir.

Yo, {{apoderado}}, apoderado(a) de {{estudiante}}, declaro haber conversado esta situación con el colegio y acepto los compromisos señalados.`,
  },
  {
    id: 'compromiso_academico',
    nombre: 'Compromiso académico',
    descripcion: 'Para estudiantes con asignaturas reprobadas o en riesgo de repitencia.',
    titulo: 'Compromiso académico',
    criterio: 'academico',
    firmas: ['apoderado', 'estudiante', 'profesor_jefe', 'utp'],
    cuerpo: `Concepción, {{fecha}}

Estimada familia de {{estudiante}}, {{curso}}:

El equipo docente revisó los resultados del período y vemos necesario reforzar el trabajo escolar. Esta carta resume la situación y los pasos que daremos en conjunto.

## Situación a la fecha
- Promedio general: {{promedio}}
- Asignaturas que requieren apoyo: {{asignaturas_riesgo}}
- Aspectos que ponen en riesgo la promoción: {{motivos}}

El Decreto 67 de 2018 pide que el colegio acompañe a quienes están en riesgo y que la decisión de promoción considere su proceso, no solo sus notas. Por eso es importante actuar ahora y no al cierre del año.

## Como familia y estudiante nos comprometemos a
- Definir en casa un horario de estudio y revisar juntos las tareas de la semana.
- Asistir a los apoyos que ofrezca el colegio.
- Rendir las evaluaciones en las fechas indicadas y pedir ayuda a tiempo.
- Participar en las entrevistas de seguimiento.

## Como colegio nos comprometemos a
- Entregar apoyo en las asignaturas señaladas y orientar el estudio.
- Informar los avances y las dificultades durante el período.
- Revisar este compromiso con la familia y ajustar los apoyos si es necesario.

Yo, {{apoderado}}, apoderado(a) de {{estudiante}}, declaro conocer la situación académica descrita y acepto los compromisos señalados.`,
  },
  {
    id: 'reforzamiento',
    nombre: 'Reforzamiento',
    descripcion: 'Incorporación a los talleres de reforzamiento de Lenguaje y Matemática.',
    titulo: 'Incorporación a reforzamiento',
    criterio: 'reforzamiento',
    firmas: ['apoderado', 'estudiante', 'utp'],
    cuerpo: `Concepción, {{fecha}}

Estimada familia de {{estudiante}}, {{curso}}:

El colegio ofrece talleres de reforzamiento para consolidar aprendizajes fundamentales. Según los resultados del período, proponemos que {{estudiante}} participe en ellos.

## Resultados considerados
- Promedio en Lenguaje: {{nota_lenguaje}}
- Promedio en Matemática: {{nota_matematica}}

## Taller, día y horario
________________________________________________

## Acuerdos de participación
- Asistir a todas las sesiones y avisar con anticipación si no es posible.
- Llevar los materiales y completar las actividades propuestas.
- El equipo docente informará los avances a la familia al término del período.

La participación en reforzamiento es un apoyo adicional: no reemplaza las clases ni asegura por sí sola la promoción.

[  ] Autorizo la participación          [  ] No autorizo la participación

Nombre del apoderado(a): {{apoderado}}
Teléfono de contacto: {{telefono}}`,
  },
];

/** Plantillas del colegio; mientras no se guarden cambios, las tres de base. */
export function plantillasDe(config: Rec[] | undefined): PlantillaCarta[] {
  const c = configDe(config, 'plantillas_cartas');
  if (!Array.isArray(c?.plantillas)) return PLANTILLAS_BASE;
  return (c.plantillas as Record<string, unknown>[])
    .map((p) => ({
      id: s(p.id),
      nombre: s(p.nombre),
      descripcion: s(p.descripcion),
      titulo: s(p.titulo),
      cuerpo: s(p.cuerpo),
      firmas: (Array.isArray(p.firmas) ? p.firmas : []).filter((f): f is string => typeof f === 'string'),
      criterio: (CRITERIOS.some((x) => x.value === p.criterio) ? p.criterio : '') as Criterio,
    }))
    .filter((p) => p.id && p.nombre);
}

// ---------- Datos y texto ----------

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function fechaLarga(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${Number(m[3])} de ${MESES[Number(m[2]) - 1]} de ${m[1]}` : '';
}

const nombre = (x: Rec | undefined) => (x ? `${s(x.nombres)} ${s(x.apellido_paterno) || s(x.apellidos)} ${s(x.apellido_materno)}`.replace(/\s+/g, ' ').trim() : '');

export interface FuentesCarta {
  course: Rec | undefined;
  users: Map<string, Rec>;
  grades: Rec[];
  attendance: Rec[];
  config: Rec[];
  variables: VariablesLibro;
  emisor: string;
  fecha: string;
}

export interface SituacionCarta {
  academico: Academico;
  asistencia: ResumenAsistencia;
  motivos: string[];
}

export function situacionDe(studentId: string, f: Pick<FuentesCarta, 'grades' | 'attendance' | 'variables' | 'fecha'>): SituacionCarta {
  const academico = academicoDe(f.grades, studentId, f.variables.nota_riesgo);
  const asistencia = asistenciaDe(f.attendance, studentId, f.fecha, f.variables.dias_clases);
  return { academico, asistencia, motivos: riesgoRepitencia(academico, asistencia, f.variables.asistencia_minima) };
}

const RE_LENGUAJE = /lenguaj|lengua y lit/i;
const RE_MATEMATICA = /matem/i;

/** ¿Corresponde sugerir esta plantilla para el estudiante? Devuelve el motivo, o vacío. */
export function motivoSugerido(criterio: Criterio, x: SituacionCarta, v: VariablesLibro): string {
  const lista = (l: { nombre: string; nota: number }[]) => l.map((a) => `${a.nombre} ${notaTxt(a.nota)}`).join(', ');
  if (criterio === 'asistencia') return x.asistencia.porcentaje !== null && x.asistencia.porcentaje < v.asistencia_minima ? `Asistencia ${notaTxt(x.asistencia.porcentaje)} %` : '';
  if (criterio === 'academico') {
    const rep = x.academico.reprobadas;
    const m = x.motivos.filter((t) => !t.startsWith('Asistencia'));
    return rep.length ? [lista(rep), ...m].join(' · ') : m.join(' · ');
  }
  if (criterio === 'reforzamiento') return lista(x.academico.riesgo.filter((a) => RE_LENGUAJE.test(a.nombre) || RE_MATEMATICA.test(a.nombre)));
  return '';
}

export function datosCarta(student: Rec, f: FuentesCarta): Record<string, string> {
  const ap = obj(obj(student.contacto).titular);
  const { academico, asistencia, motivos } = situacionDe(student.id, f);
  const lista = (l: { nombre: string; nota: number }[]) => l.map((a) => `${a.nombre} (${notaTxt(a.nota)})`).join(', ');
  const de = (re: RegExp) => academico.asignaturas.find((a) => re.test(a.nombre));
  const n = (a: { nota: number } | undefined) => (a ? notaTxt(a.nota) : '');
  const hayAsistencia = asistencia.porcentaje !== null;
  const out: Record<string, string> = {
    estudiante: nombre(student),
    run: s(student.rut),
    curso: s(f.course?.name),
    profesor_jefe: nombre(f.users.get(s(f.course?.profesor_jefe_id))),
    apoderado: s(ap.nombre),
    run_apoderado: s(ap.run),
    parentesco: s(ap.parentesco),
    telefono: s(ap.telefono),
    correo: s(ap.email) || s(ap.correo),
    domicilio: [s(student.direccion), s(student.comuna)].filter(Boolean).join(', '),
    fecha: fechaLarga(f.fecha),
    anio: f.fecha.slice(0, 4),
    asistencia: hayAsistencia ? `${notaTxt(asistencia.porcentaje!)} %` : '',
    inasistencias: hayAsistencia ? String(asistencia.ausentes) : '',
    justificadas: hayAsistencia ? String(asistencia.justificados) : '',
    atrasos: hayAsistencia ? String(asistencia.atrasos) : '',
    promedio: academico.promedio === null ? '' : notaTxt(academico.promedio),
    asignaturas_riesgo: academico.asignaturas.length ? lista(academico.riesgo) || 'ninguna' : '',
    asignaturas_reprobadas: academico.asignaturas.length ? lista(academico.reprobadas) || 'ninguna' : '',
    nota_lenguaje: n(de(RE_LENGUAJE)),
    nota_matematica: n(de(RE_MATEMATICA)),
    motivos: motivos.join('; ') || (academico.asignaturas.length ? 'ninguno a la fecha' : ''),
    emisor: f.emisor,
  };
  for (const fn of FUNCIONES_FIRMA) out[fn.id] = firmantesDe(f.config, s(student.course_id), fn.id)[0]?.nombre ?? '';
  return out;
}

const BLANCO = '________________';
const MARCA = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Reemplaza `{{campo}}` y `{{normativa:Título}}`. Sin dato queda una línea para completar a mano. */
export function completar(texto: string, datos: Record<string, string>, config: Rec[] = []): { texto: string; faltan: string[] } {
  const faltan = new Set<string>();
  const normas = normativasDe(config);
  const out = texto.replace(MARCA, (_, clave: string) => {
    const norma = /^normativa:\s*(.+)$/i.exec(clave);
    if (norma) {
      const t = normas.find((x) => x.titulo.toLowerCase() === norma[1]!.toLowerCase());
      if (t) return t.texto || t.titulo;
    } else if (datos[clave]) return datos[clave];
    faltan.add(norma ? norma[1]! : (CAMPOS_CARTA.find((c) => c.id === clave)?.label ?? clave));
    return BLANCO;
  });
  return { texto: out, faltan: [...faltan] };
}

/** Marcas `{{…}}` que no existen (para avisar al guardar una plantilla). */
export function camposDesconocidos(texto: string, config: Rec[] = []): string[] {
  const normas = normativasDe(config).map((n) => n.titulo.toLowerCase());
  return [...new Set([...texto.matchAll(MARCA)].map((m) => m[1]!).filter((c) => (/^normativa:/i.test(c) ? !normas.includes(c.replace(/^normativa:\s*/i, '').toLowerCase()) : !CAMPOS_CARTA.some((x) => x.id === c))))];
}

export type Bloque = { tipo: 'titulo' | 'parrafo'; texto: string } | { tipo: 'lista'; items: string[] };

/** Texto con formato mínimo: `## ` subtítulo, `- ` lista y línea en blanco entre párrafos. */
export function bloques(texto: string): Bloque[] {
  const out: Bloque[] = [];
  let parrafo: string[] = [];
  const cerrar = () => {
    if (parrafo.length) out.push({ tipo: 'parrafo', texto: parrafo.join('\n') });
    parrafo = [];
  };
  for (const linea of texto.replace(/\r/g, '').split('\n')) {
    const t = linea.trimEnd();
    if (!t.trim()) cerrar();
    else if (/^#{1,3}\s+/.test(t)) {
      cerrar();
      out.push({ tipo: 'titulo', texto: t.replace(/^#{1,3}\s+/, '') });
    } else if (/^\s*[-•]\s+/.test(t)) {
      cerrar();
      const item = t.replace(/^\s*[-•]\s+/, '');
      const last = out[out.length - 1];
      if (last?.tipo === 'lista') last.items.push(item);
      else out.push({ tipo: 'lista', items: [item] });
    } else parrafo.push(t);
  }
  cerrar();
  return out;
}

export interface FirmaCarta {
  funcion: string;
  cargo: string;
  nombre: string;
}

export function firmasCarta(firmas: string[], datos: Record<string, string>, config: Rec[], courseId: string): FirmaCarta[] {
  return firmas.map((id) => {
    const cargo = FIRMAS_CARTA.find((f) => f.id === id)?.label ?? id;
    const asignado = firmantesDe(config, courseId, id)[0];
    return { funcion: id, cargo: asignado?.cargo || cargo, nombre: asignado?.nombre ?? datos[id] ?? '' };
  });
}

// ---------- Registro y estados ----------

export type EstadoCarta = 'borrador' | 'impresa' | 'firmada' | 'anulada';
export const ESTADOS_CARTA: Record<EstadoCarta, { label: string; tono: 'neutral' | 'warn' | 'ok' | 'danger' }> = {
  borrador: { label: 'Borrador', tono: 'neutral' },
  impresa: { label: 'Por firmar', tono: 'warn' },
  firmada: { label: 'Firmada', tono: 'ok' },
  anulada: { label: 'Anulada', tono: 'danger' },
};

/** Actas firmadas por carta. */
export function actasPorCarta(evidences: Rec[]): Map<string, Rec[]> {
  const out = new Map<string, Rec[]>();
  for (const e of evidences) for (const id of cartasDeActa(e)) out.set(id, [...(out.get(id) ?? []), e]);
  return out;
}

/** Estado de una carta: firmada si tiene su acta o se marcó firmada en papel. Lo registrado antes cuenta como por firmar. */
export function estadoCarta(e: Rec, actas: Rec[] = []): EstadoCarta {
  if (e.status === 'anulado') return 'anulada';
  const d = obj(e.details);
  // `estado_carta` y `carta_escaneada` vienen de la plataforma anterior.
  if (actas.length || (e.status === 'firmada' && obj(e.carta).firma_papel) || s(d.estado_carta) === 'firmada' || s(d.carta_escaneada) === 'Sí') return 'firmada';
  return e.status === 'borrador' ? 'borrador' : 'impresa';
}

export const tituloCarta = (e: Rec) => s(obj(e.carta).titulo) || s(obj(e.details).titulo_carta) || s(obj(e.details).formato) || s(obj(e.details).tipo_original) || 'Carta de compromiso';
const FORMATO_ANTERIOR: Record<string, string> = { asistencia: 'Compromiso de asistencia', academico: 'Compromiso académico', reforzamiento: 'Reforzamiento' };
export const formatoCarta = (e: Rec) => s(obj(e.details).formato) || FORMATO_ANTERIOR[s(obj(e.details).formato_carta)] || tituloCarta(e);

export interface BorradorCarta {
  studentId: string;
  courseId: string;
  plantilla: Pick<PlantillaCarta, 'id' | 'nombre'>;
  titulo: string;
  cuerpo: string;
  resumen: string;
  firmas: FirmaCarta[];
}

/** Una carta por estudiante; con `revisar`, un acuerdo para revisar el compromiso en esa fecha. */
export function opsCartas(
  list: BorradorCarta[],
  o: { fecha: string; area: string; estado: 'borrador' | 'impresa'; revisar: string; userId: string; userName: string },
  makeId: (p: string) => string,
): MutateOp[] {
  return list.flatMap((c) => {
    const id = makeId('sev_');
    const ops: MutateOp[] = [
      {
        table: 'student_events',
        op: 'upsert',
        id,
        expectedRev: 0,
        data: {
          student_id: c.studentId,
          course_id: c.courseId,
          date: o.fecha,
          area: o.area,
          kind: 'carta',
          status: o.estado,
          confidentiality: 'normal',
          summary: c.resumen.trim() || c.titulo,
          details: { tipo_carta: 'compromiso', formato: c.plantilla.nombre },
          flags: o.revisar ? { tiene_acuerdos: true } : {},
          carta: { plantilla_id: c.plantilla.id, titulo: c.titulo.trim(), cuerpo: c.cuerpo.trim(), firmas: c.firmas },
        },
      },
    ];
    if (o.revisar)
      ops.push({
        table: 'agreements',
        op: 'upsert',
        id: makeId('agr_'),
        expectedRev: 0,
        data: { scope_type: 'student', scope_id: c.studentId, course_id: c.courseId, event_id: id, text: `Revisar «${c.titulo.trim()}» con la familia`, due_date: o.revisar, responsible_id: o.userId, responsible_name: o.userName, status: 'pendiente', history: [] },
      });
    return ops;
  });
}

export function opCarta(e: Rec, patch: Record<string, unknown>, carta: Record<string, unknown> = {}): MutateOp {
  const { id, rev, restricted: _r, ...prev } = e;
  return { table: 'student_events', op: 'upsert', id, expectedRev: rev, data: { ...prev, ...patch, ...(Object.keys(carta).length ? { carta: { ...obj(e.carta), ...carta } } : {}) } };
}
