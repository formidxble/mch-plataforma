/**
 * Resultados del curso (tabla `results`, formato en docs/09): DIA, condiciones para la formación integral, dominio lector y
 * prebásica. Cálculos, lectura de planillas y armado del registro. Lógica pura, sin red ni React.
 */
import { clave, COL_DV, COL_NOMBRE, COL_RUN, cursoDeTexto, emparejar, fechaIso, filaEncabezado, nombreDe, norm, numero, txt, type Celda, type HojaLeida } from './libroPlanillas';
import { nivelDe } from './pasoCurso';
import type { MutateOp, Rec } from './sync';

export type Tipo = 'dia' | 'condiciones' | 'lector' | 'prebasica';
export type Periodo = 'inicial' | 'intermedia' | 'final' | 's1' | 's2';

export const TIPOS: { id: Tipo; label: string; largo: string }[] = [
  { id: 'dia', label: 'DIA', largo: 'Resultados DIA' },
  { id: 'condiciones', label: 'Condiciones', largo: 'Condiciones para la formación integral' },
  { id: 'lector', label: 'Dominio lector', largo: 'Dominio lector' },
  { id: 'prebasica', label: 'Prebásica', largo: 'Evaluación de Prebásica' },
];
export const ASIGNATURAS_DIA = ['Lectura', 'Matemática', 'Escritura', 'Historia', 'Ciencias naturales', 'Formación ciudadana', 'Inglés'];

const ORDEN: Periodo[] = ['inicial', 'intermedia', 'final', 's1', 's2'];
export const periodosDe = (t: Tipo): Periodo[] => (t === 'prebasica' ? ['s1', 's2'] : ['inicial', 'intermedia', 'final']);
export function periodoLabel(tipo: string, p: unknown): string {
  const dia = tipo === 'dia' || tipo === 'condiciones';
  const L: Record<string, string> = { inicial: dia ? 'Diagnóstico' : 'Inicial', intermedia: dia ? 'Monitoreo intermedio' : 'Intermedia', final: dia ? 'Cierre' : 'Final', s1: '1° semestre', s2: '2° semestre' };
  return L[txt(p)] ?? txt(p);
}
export const porPeriodo = (a: Rec, b: Rec): number => ORDEN.indexOf(a.periodo as Periodo) - ORDEN.indexOf(b.periodo as Periodo);

export interface Eje {
  nombre: string;
  logro: number;
}
export interface Columna {
  nombre: string;
  eje: string;
}
export interface Fila {
  student_id: string;
  /** Solo si la persona del archivo no tiene ficha. */
  nombre?: string;
  nivel?: string;
  valores?: unknown;
  comentario?: string;
}
export interface Atencion {
  student_id: string;
  motivo: string;
  por?: string;
  fecha?: string;
}

const lista = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const ejesDe = (r: Rec): Eje[] => lista<Eje>(r.ejes).filter((e) => e && txt(e.nombre) && typeof e.logro === 'number');
export const filasDe = (r: Rec): Fila[] => lista<Fila>(r.filas).filter((f) => f && typeof f === 'object');
export const atencionDe = (r: Rec): Atencion[] => lista<Atencion>(r.atencion).filter((a) => a && txt(a.student_id));
const redondo = (n: number) => Math.round(n * 10) / 10;
/** «72,5 %» */
export const pct = (n: number): string => `${String(redondo(n)).replace('.', ',')} %`;
export const media = (l: number[]): number | null => (l.length ? l.reduce((t, x) => t + x, 0) / l.length : null);

/** Tramos de color: el DIA y las condiciones usan cortes distintos. */
export const tramo = (n: number, tipo: Tipo = 'dia'): 'bajo' | 'medio' | 'alto' => (n < 50 ? 'bajo' : n < (tipo === 'condiciones' ? 70 : 75) ? 'medio' : 'alto');

// ---------- DIA ----------

const LOGRA = /^(?:l|si|logrado|adecuado|satisfactorio|nivel iii|iii|alto)$/;
const NO_LOGRA = /^(?:nl|no|no logrado|insuficiente|elemental|requiere apoyo|por lograr|nivel i|i|inicial|bajo)$/;
/** 1 logrado, 0 no logrado, `null` sin dato; un porcentaje cuenta desde 50. */
export function logra(v: unknown): 0 | 1 | null {
  const n = numero(v);
  if (n !== null) return n >= 50 ? 1 : 0;
  const t = clave(v);
  return LOGRA.test(t) ? 1 : NO_LOGRA.test(t) ? 0 : null;
}
const APOYO = /^(?:insuficiente|requiere apoyo|no logrado|por lograr|nivel i|i|bajo)$/;

/** Porcentaje de un indicador en el curso: promedio si son números; si no, proporción de logrados sobre quienes tienen dato. */
function logroColumna(filas: Fila[], i: number): number | null {
  const vals = filas.map((f) => lista<unknown>(f.valores)[i]).filter((v) => txt(v) !== '');
  const nums = vals.map(numero);
  if (vals.length && nums.every((n) => n !== null)) return media(nums as number[]);
  const ev = vals.map(logra).filter((x) => x !== null);
  return ev.length ? (100 * ev.filter((x) => x === 1).length) / ev.length : null;
}

/** Cada eje promedia sus propios indicadores; nunca se mezclan ejes. */
export function ejesDesdeFilas(columnas: Columna[], filas: Fila[]): Eje[] {
  const por = new Map<string, number[]>();
  columnas.forEach((c, i) => {
    const p = logroColumna(filas, i);
    const eje = txt(c.eje) || txt(c.nombre) || `Indicador ${i + 1}`;
    if (p !== null) por.set(eje, [...(por.get(eje) ?? []), p]);
  });
  return [...por].map(([nombre, l]) => ({ nombre, logro: redondo(media(l)!) }));
}

export interface Apoyo {
  fila: Fila;
  motivos: string[];
}
/** Requiere apoyo quien tiene un nivel bajo o no logra al menos la mitad de los indicadores con dato. */
export function apoyoDia(r: Rec): Apoyo[] {
  return filasDe(r).flatMap((fila) => {
    const motivos: string[] = [];
    if (APOYO.test(clave(fila.nivel))) motivos.push(txt(fila.nivel));
    const ev = lista<unknown>(fila.valores).map(logra).filter((x) => x !== null);
    const no = ev.filter((x) => x === 0).length;
    if (no && no >= ev.length / 2) motivos.push(`${no} de ${ev.length} indicadores sin lograr`);
    return motivos.length ? [{ fila, motivos }] : [];
  });
}

export interface Evolucion {
  periodos: Periodo[];
  filas: { nombre: string; valores: (number | null)[]; cambio: number | null }[];
}
/** Ejes × períodos de una misma asignatura; el cambio compara el primer y el último dato de cada eje. */
export function evolucion(results: Rec[]): Evolucion {
  const orden = results.slice().sort(porPeriodo);
  const nombres = new Map<string, string>();
  for (const r of orden) for (const e of ejesDe(r)) if (!nombres.has(clave(e.nombre))) nombres.set(clave(e.nombre), txt(e.nombre));
  return {
    periodos: orden.map((r) => r.periodo as Periodo),
    filas: [...nombres].map(([k, nombre]) => {
      const valores = orden.map((r) => ejesDe(r).find((e) => clave(e.nombre) === k)?.logro ?? null);
      const con = valores.filter((v): v is number => v !== null);
      return { nombre, valores, cambio: con.length > 1 ? redondo(con.at(-1)! - con[0]!) : null };
    }),
  };
}

// ---------- Condiciones ----------

export interface Pregunta {
  n: number;
  texto: string;
  favorable: number;
  eje?: string;
}
export const preguntasDe = (r: Rec): Pregunta[] => lista<Pregunta>(r.preguntas).filter((p) => p && txt(p.texto) && typeof p.favorable === 'number');
export function focosCondiciones(r: Rec): { bajas: Pregunta[]; altas: Pregunta[] } {
  const l = preguntasDe(r).slice().sort((a, b) => a.favorable - b.favorable);
  return { bajas: l.slice(0, 3), altas: l.slice(Math.max(3, l.length - 2)).reverse() };
}

// ---------- Dominio lector ----------

export const CALIDAD = ['No lector', 'Lectura silábica', 'Lectura palabra a palabra', 'Lectura unidades cortas', 'Lectura fluida'];
export const VELOCIDAD = ['No lector', 'Muy baja', 'Baja', 'Media', 'Alta'];
export interface Lectura {
  calidad: string;
  velocidad: string;
  dificultad: string;
  ppm: number | null;
  obs: string;
}

/** Deja la calidad y la velocidad en las categorías del colegio aunque la planilla las escriba distinto. */
export function categoriaLectora(campo: 'calidad' | 'velocidad', v: unknown): string {
  const t = clave(v);
  if (!t || /^(?:sin dato|sin datos|s d|no evaluad|ausente|ne)/.test(t)) return '';
  if (/^no lee|no lector/.test(t)) return 'No lector';
  if (campo === 'calidad') return /silab/.test(t) ? CALIDAD[1]! : /palabra/.test(t) ? CALIDAD[2]! : /unidad/.test(t) ? CALIDAD[3]! : /fluid/.test(t) ? CALIDAD[4]! : txt(v);
  return /muy (?:baja|lenta)/.test(t) ? 'Muy baja' : /baja|lenta/.test(t) ? 'Baja' : /alta|rapida/.test(t) ? 'Alta' : /media/.test(t) ? 'Media' : txt(v);
}

export function lecturaDe(f: Fila): Lectura {
  const v = (f.valores && typeof f.valores === 'object' ? f.valores : {}) as Record<string, unknown>;
  return { calidad: categoriaLectora('calidad', v.calidad), velocidad: categoriaLectora('velocidad', v.velocidad), dificultad: txt(v.dificultad), ppm: numero(v.ppm), obs: txt(v.obs) };
}
const evaluado = (l: Lectura) => !!(l.calidad || l.velocidad || l.ppm);

export function motivosLectura(l: Lectura): string[] {
  const out: string[] = [];
  if (l.calidad === 'No lector' || l.velocidad === 'No lector') out.push('No lector');
  else {
    if (l.calidad === 'Lectura silábica') out.push('Lectura silábica');
    if (l.velocidad === 'Muy baja' || l.velocidad === 'Baja') out.push(`Velocidad ${l.velocidad.toLowerCase()}`);
  }
  if (l.dificultad && !/^(?:sin|ningun|no presenta)/.test(clave(l.dificultad))) out.push(`Dificultad: ${l.dificultad}`);
  return out;
}

export interface ResumenLector {
  total: number;
  evaluados: number;
  ppm: number | null;
  fluida: number;
  calidad: { nombre: string; n: number }[];
  velocidad: { nombre: string; n: number }[];
  dificultad: { nombre: string; n: number }[];
  apoyo: Apoyo[];
}
const contar = (l: string[], base: string[]) => [...new Set([...base, ...l])].map((nombre) => ({ nombre, n: l.filter((x) => x === nombre).length })).filter((x) => x.n || base.includes(x.nombre));

/** Requieren atención: por su resultado y, además, a quienes indica el equipo con su motivo. */
export function resumenLector(r: Rec): ResumenLector {
  const filas = filasDe(r);
  const L = filas.map(lecturaDe);
  const apoyo: Apoyo[] = filas.map((fila, i) => ({ fila, motivos: motivosLectura(L[i]!) })).filter((a) => a.motivos.length);
  for (const a of atencionDe(r)) {
    const ya = apoyo.find((x) => x.fila.student_id === a.student_id);
    const motivo = `Indicado por el equipo: ${txt(a.motivo)}`;
    if (ya) ya.motivos.push(motivo);
    else apoyo.push({ fila: filas.find((f) => f.student_id === a.student_id) ?? { student_id: a.student_id }, motivos: [motivo] });
  }
  return {
    total: filas.length,
    evaluados: L.filter(evaluado).length,
    ppm: media(L.map((l) => l.ppm ?? 0).filter((n) => n > 0)),
    fluida: L.filter((l) => l.calidad === 'Lectura fluida').length,
    calidad: contar(L.map((l) => l.calidad).filter(Boolean), CALIDAD),
    velocidad: contar(L.map((l) => l.velocidad).filter(Boolean), VELOCIDAD),
    dificultad: contar(L.map((l) => l.dificultad).filter(Boolean), []).sort((a, b) => b.n - a.n),
    apoyo,
  };
}

// ---------- Prebásica ----------

export interface Objetivo {
  /** Ámbito. */
  a: string;
  /** Núcleo. */
  n: string;
  /** Objetivo de aprendizaje. */
  o: string;
  /** Indicador. */
  i: string;
}
/** En la fila del estudiante va una letra por objetivo, en el orden del catálogo. */
export type Nivel = 'L' | 'M' | 'P' | 'N';
export const NIVELES: { id: Nivel; sigla: string; label: string }[] = [
  { id: 'L', sigla: 'L', label: 'Logrado' },
  { id: 'M', sigla: 'ML', label: 'Medianamente logrado' },
  { id: 'P', sigla: 'PL', label: 'Por lograr' },
  { id: 'N', sigla: 'NE', label: 'No evaluado' },
];
const DE_SIGLA: Record<string, Nivel> = { l: 'L', logrado: 'L', ml: 'M', 'medianamente logrado': 'M', pl: 'P', 'por lograr': 'P', ne: 'N', 'no evaluado': 'N' };
export const nivelPre = (v: unknown): Nivel | null => DE_SIGLA[clave(v)] ?? null;
const PUNTO: Record<string, number> = { L: 3, M: 2, P: 1 };

export const CATALOGO_ID = 'lcf_catalogo_prebasica';
export type Catalogos = Record<string, Objetivo[]>;
export const catalogosDe = (config: Rec[]): Catalogos => {
  const c = config.find((r) => r.clave === 'catalogo_prebasica')?.catalogos;
  if (!c || typeof c !== 'object' || Array.isArray(c)) return {};
  return Object.fromEntries(Object.entries(c).map(([k, l]) => [k, lista<Record<string, unknown>>(l).map((x) => ({ a: txt(x.ambito), n: txt(x.nucleo), o: txt(x.oa), i: txt(x.indicador) }))]));
};
/** Forma en que se guarda cada objetivo en `libro_config`. */
export const objetivoGuardado = (x: Objetivo) => ({ ambito: x.a, nucleo: x.n, oa: x.o, indicador: x.i });
/** Clave corta y estable del catálogo según su contenido: la misma planilla no lo guarda dos veces. */
export function claveCatalogo(l: Objetivo[]): string {
  let h = 5381;
  for (const c of l.map((x) => clave([x.a, x.n, x.o, x.i].join(' '))).join('~')) h = (Math.imul(h, 33) ^ c.codePointAt(0)!) >>> 0;
  return `c${l.length}_${h.toString(36)}`;
}

/** Clave con que ya está guardada esta pauta, aunque venga de la migración con otra; si es nueva, la suya. */
export function claveGuardada(l: Objetivo[], cat: Catalogos): string {
  const k = claveCatalogo(l);
  return cat[k] ? k : (Object.keys(cat).find((x) => claveCatalogo(cat[x]!) === k) ?? k);
}

export type ObjetivoNivel = Objetivo & { v: Nivel };
export function nivelesDe(r: Rec, studentId: string, cat: Catalogos): ObjetivoNivel[] {
  const fila = filasDe(r).find((f) => f.student_id === studentId);
  const v = typeof fila?.valores === 'string' ? fila.valores : '';
  return v ? (cat[txt(r.catalogo)] ?? []).map((o, i) => ({ ...o, v: (v[i] as Nivel) ?? 'N' })) : [];
}

export interface ResumenAmbito {
  ambito: string;
  L: number;
  M: number;
  P: number;
  N: number;
  /** % logrado sobre lo evaluado. */
  logro: number | null;
}
export function resumenAmbitos(items: { a: string; v: Nivel }[]): ResumenAmbito[] {
  const por = new Map<string, ResumenAmbito>();
  for (const x of items) {
    const r = por.get(x.a) ?? { ambito: x.a, L: 0, M: 0, P: 0, N: 0, logro: null };
    r[x.v]++;
    por.set(x.a, r);
  }
  return [...por.values()].map((r) => {
    const ev = r.L + r.M + r.P;
    return { ...r, logro: ev ? redondo((100 * r.L) / ev) : null };
  });
}

/** % logrado por ámbito de todo el curso. */
export function ejesPrebasica(filas: Fila[], cat: Objetivo[]): Eje[] {
  const items = filas.flatMap((f) => (typeof f.valores === 'string' ? cat.map((o, i) => ({ a: o.a, v: ((f.valores as string)[i] as Nivel) ?? 'N' })) : []));
  return resumenAmbitos(items).flatMap((r) => (r.logro === null ? [] : [{ nombre: r.ambito, logro: r.logro }]));
}

export interface CambioPre {
  avanza: number;
  igual: number;
  baja: number;
}
const claveOa = (o: Objetivo) => clave([o.a, o.n, o.o, o.i.slice(0, 60)].join(' '));
/** Compara los objetivos evaluados en ambos semestres. */
export function cambioPrebasica(s1: ObjetivoNivel[], s2: ObjetivoNivel[]): CambioPre | null {
  const antes = new Map(s1.map((x) => [claveOa(x), x.v]));
  const out = { avanza: 0, igual: 0, baja: 0 };
  let n = 0;
  for (const x of s2) {
    const a = PUNTO[antes.get(claveOa(x)) ?? ''];
    const b = PUNTO[x.v];
    if (!a || !b) continue;
    n++;
    out[b > a ? 'avanza' : b < a ? 'baja' : 'igual']++;
  }
  return n ? out : null;
}
export const nivelAnterior = (s1: ObjetivoNivel[], o: Objetivo): Nivel | undefined => s1.find((x) => claveOa(x) === claveOa(o))?.v;

/** Síntesis calculada (sin IA) para el informe a la familia. */
export function sintesisPrebasica(s1: ObjetivoNivel[], s2: ObjetivoNivel[]): string {
  const ult = s2.length ? s2 : s1;
  const res = resumenAmbitos(ult).filter((r) => r.logro !== null);
  if (!res.length) return '';
  const alto = res.slice().sort((a, b) => b.logro! - a.logro!)[0]!;
  const c = cambioPrebasica(s1, s2);
  const porLograr = [...new Set(ult.filter((x) => x.v === 'P').map((x) => x.n || x.a))].slice(0, 4);
  return [
    `El ámbito con mayor logro es ${alto.ambito} (${pct(alto.logro!)}).`,
    c ? `Entre un semestre y otro, ${c.avanza} objetivos avanzaron, ${c.igual} se mantienen y ${c.baja} bajaron de nivel.` : '',
    porLograr.length ? `Conviene reforzar: ${porLograr.join(', ')}.` : 'No quedan objetivos por lograr entre los evaluados.',
  ]
    .filter(Boolean)
    .join(' ');
}

// ---------- Conclusiones ----------

/** Los cuatro campos que el colegio ya usaba. Se guardan en `conclusiones_detalle` y, unidos como texto, en `conclusiones`. */
export const CONCLUSIONES: { id: string; label: string }[] = [
  { id: 'reforzar', label: 'Reforzar' },
  { id: 'enfatizar', label: 'Enfatizar' },
  { id: 'diversidad', label: 'Atención a la diversidad' },
  { id: 'acuerdos', label: 'Acuerdos' },
];
export function conclusionesDe(r: Rec): Record<string, string> {
  const c = (r.conclusiones_detalle && typeof r.conclusiones_detalle === 'object' ? r.conclusiones_detalle : {}) as Record<string, unknown>;
  const out = Object.fromEntries(CONCLUSIONES.map(({ id }) => [id, txt(c[id]) ? String(c[id]) : '']).filter(([, v]) => v));
  return Object.keys(out).length ? out : txt(r.conclusiones) ? { acuerdos: String(r.conclusiones) } : {};
}
/** Cambio de conclusiones listo para guardar. */
export function parcheConclusiones(f: Record<string, string>): Record<string, unknown> {
  const detalle = Object.fromEntries(CONCLUSIONES.map((c) => [c.id, (f[c.id] ?? '').trim()]).filter(([, v]) => v));
  return { conclusiones: CONCLUSIONES.filter((c) => detalle[c.id]).map((c) => `${c.label}: ${detalle[c.id]}`).join('\n\n'), conclusiones_detalle: detalle, conclusiones_autor: '', conclusiones_fecha: '' };
}

/** Pedido a la IA: solo porcentajes y conteos del curso; nunca nombres, observaciones ni motivos escritos por personas. */
export function promptConclusiones(results: Rec[], actual: Rec, nivel: string): string {
  const tipo = actual.kind as Tipo;
  const lineas = results
    .slice()
    .sort(porPeriodo)
    .map((r) => {
      const partes = ejesDe(r).map((e) => `${txt(e.nombre)}: ${pct(e.logro)}`);
      if (tipo === 'dia' && filasDe(r).length) partes.push(`requieren apoyo ${apoyoDia(r).length} de ${filasDe(r).length}`);
      if (tipo === 'lector') {
        const l = resumenLector(r);
        partes.push(`evaluados ${l.evaluados}`, ...l.calidad.map((x) => `calidad ${x.nombre}: ${x.n}`), ...l.velocidad.map((x) => `velocidad ${x.nombre}: ${x.n}`), l.ppm ? `promedio ${Math.round(l.ppm)} palabras por minuto` : '');
      }
      if (tipo === 'condiciones') partes.push(...focosCondiciones(r).bajas.map((p) => `respuesta favorable más baja: ${p.texto} (${pct(p.favorable)})`));
      return `${periodoLabel(tipo, r.periodo)} → ${partes.filter(Boolean).join('; ')}`;
    });
  return [
    `Resultados agregados de un curso de ${nivel || 'enseñanza escolar'} en ${TIPOS.find((t) => t.id === tipo)?.largo ?? 'evaluación externa'}${actual.asignatura ? ` (${txt(actual.asignatura)})` : ''}.`,
    ...lineas,
    'Con estos datos, y sin inventar otros, redacta conclusiones para el equipo docente. No califiques ni compares cursos ni estudiantes.',
    'Responde exactamente con cuatro líneas que empiecen así:',
    ...CONCLUSIONES.map((c) => `${c.label.toUpperCase()}: `),
  ]
    .join('\n')
    .slice(0, 7800);
}

/** Reparte la respuesta de la IA en los cuatro campos; si no respetó el formato, todo queda en el primero. */
export function repartirConclusiones(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  let campo = '';
  for (const l of text.split(/\r?\n/)) {
    const limpio = l.replace(/[*#]+/g, '').trim();
    const c = CONCLUSIONES.find((x) => norm(limpio).startsWith(`${norm(x.label)}:`));
    if (c) campo = c.id;
    const cuerpo = c ? limpio.slice(limpio.indexOf(':') + 1).trim() : limpio;
    if (campo && cuerpo) out[campo] = out[campo] ? `${out[campo]}\n${cuerpo}` : cuerpo;
  }
  return Object.keys(out).length ? out : { [CONCLUSIONES[0]!.id]: text.trim() };
}

// ---------- Lectura de planillas ----------

export type Rol = 'run' | 'dv' | 'nombre' | 'nivel' | 'indicador' | 'calidad' | 'velocidad' | 'dificultad' | 'ppm' | 'obs' | 'ignorar';
export const ROLES: Record<Exclude<Tipo, 'condiciones'>, { id: Rol; label: string }[]> = {
  dia: [
    { id: 'nombre', label: 'Nombre' },
    { id: 'run', label: 'RUN' },
    { id: 'nivel', label: 'Nivel de logro' },
    { id: 'indicador', label: 'Indicador o eje' },
    { id: 'ignorar', label: 'No usar' },
  ],
  lector: [
    { id: 'nombre', label: 'Nombre' },
    { id: 'run', label: 'RUN' },
    { id: 'calidad', label: 'Calidad lectora' },
    { id: 'velocidad', label: 'Velocidad lectora' },
    { id: 'dificultad', label: 'Dificultad' },
    { id: 'ppm', label: 'Palabras por minuto' },
    { id: 'obs', label: 'Observaciones' },
    { id: 'ignorar', label: 'No usar' },
  ],
  prebasica: [
    { id: 'nombre', label: 'Nombre' },
    { id: 'run', label: 'RUN' },
    { id: 'indicador', label: 'Objetivo' },
    { id: 'ignorar', label: 'No usar' },
  ],
};

export interface ColumnaLeida {
  i: number;
  nombre: string;
  rol: Rol;
  eje: string;
}
export interface FilaLeida {
  run: string;
  nombre: string;
  celdas: Celda[];
  /** Estudiante elegido (vacío: sin ficha). */
  student_id: string;
  modo: string;
}
export interface Bloque {
  hoja: string;
  tipo: Tipo;
  incluir: boolean;
  courseId: string;
  asignatura: string;
  periodo: Periodo;
  fecha: string;
  /** Año escrito en la planilla (0 si no lo dice). */
  anio: number;
  columnas: ColumnaLeida[];
  filas: FilaLeida[];
  /** Resultados que el archivo ya trae agregados. */
  ejes: Eje[];
  preguntas: Pregunta[];
  respuestas: number;
  /** Prebásica: un objetivo por columna de indicador. */
  catalogo: Objetivo[];
}

function periodoDeTexto(t: string, tipo: Tipo): Periodo {
  const k = clave(t);
  if (tipo === 'prebasica') return /(?:segundo|2o?|ii) semestre/.test(k) ? 's2' : 's1';
  if (/cierre|final/.test(k)) return 'final';
  if (/intermedi|monitoreo/.test(k)) return 'intermedia';
  return 'inicial';
}
const MATERIA: [RegExp, string][] = [
  [/lectura|lenguaje|lengua/, 'Lectura'],
  [/matematica/, 'Matemática'],
  [/escritura/, 'Escritura'],
  [/historia/, ASIGNATURAS_DIA[3]!],
  [/ciencias naturales/, ASIGNATURAS_DIA[4]!],
  [/ciudadan/, ASIGNATURAS_DIA[5]!],
  [/ingles/, 'Inglés'],
];
const asignaturaDeTexto = (t: string) => MATERIA.find(([re]) => re.test(clave(t)))?.[1] ?? '';

function rolDe(tipo: Tipo, titulo: string, valores: Celda[]): Rol {
  const k = clave(titulo);
  if (COL_RUN.test(k)) return 'run';
  if (COL_DV.test(k)) return 'dv';
  if (COL_NOMBRE.test(k)) return 'nombre';
  if (tipo === 'lector') return /velocidad/.test(k) ? 'velocidad' : /calidad/.test(k) ? 'calidad' : /dificultad/.test(k) ? 'dificultad' : /palabras|ppm|pp ?min|p p m/.test(k) ? 'ppm' : /observ|comentario/.test(k) ? 'obs' : 'ignorar';
  const datos = valores.filter((v) => txt(v) !== '');
  if (!datos.length || /^(?:n|no|nro|numero|lista|total|puntaje|promedio|pie|curso|edad)\b/.test(k)) return 'ignorar';
  if (tipo === 'prebasica') return datos.filter((v) => nivelPre(v)).length > datos.length / 2 ? 'indicador' : 'ignorar';
  if (/^(?:nivel|nivel de logro|desempeno|resultado)/.test(k)) return 'nivel';
  return datos.filter((v) => logra(v) !== null || APOYO.test(clave(v)) || /^(?:intermedio|nivel ii|ii|na)$/.test(clave(v))).length > datos.length / 2 ? 'indicador' : 'ignorar';
}

/** Filas con la celda anterior repetida hacia la derecha: un título combinado abarca varias columnas. */
function tituloSobre(fila: Celda[] | undefined, i: number, desde: number): string {
  for (let j = i; j >= desde; j--) if (txt(fila?.[j])) return txt(fila![j]);
  return '';
}

export interface Contexto {
  courses: Rec[];
  students: Rec[];
  /** Curso abierto, si la carga se hizo desde su ficha. */
  courseId?: string;
}

const EXCLUIR = /^(?:total|promedio|porcentaje|curso|nota|observaciones|fecha)\b/;

/** Interpreta una hoja; `null` si no tiene nada del tipo pedido. La persona corrige todo antes de guardar. */
export function leerHoja(tipo: Tipo, hoja: HojaLeida, ctx: Contexto, archivo = ''): Bloque | null {
  const rows = hoja.rows;
  const h = tipo === 'condiciones' ? -1 : filaEncabezado(rows, [COL_NOMBRE, COL_RUN], 1);
  const arriba = [archivo, hoja.name, ...rows.slice(0, h > 0 ? h : 12).map((r) => r.map(txt).filter(Boolean).join(' '))].join(' | ');
  const conCurso = [hoja.name, ...arriba.split(' | ').slice(2), archivo].flatMap((t) => [t, /curso\s*:?\s*([^|]+)/i.exec(t)?.[1] ?? '', /nivel\s*:\s*([^|]+)/i.exec(t)?.[1] ?? '']);
  const base: Bloque = {
    hoja: hoja.name,
    tipo,
    incluir: true,
    courseId: ctx.courseId || conCurso.map((t) => cursoDeTexto(t, ctx.courses)).find(Boolean) || '',
    asignatura: tipo === 'dia' ? asignaturaDeTexto(arriba) : tipo === 'lector' ? 'Dominio lector' : tipo === 'prebasica' ? 'Prebásica' : 'Condiciones',
    periodo: periodoDeTexto(arriba.replace(/diagn[oó]stico integral[^|]*/i, ''), tipo),
    fecha: fechaIso(/\d{1,2}[/-]\d{1,2}[/-]\d{4}/.exec(arriba)?.[0] ?? ''),
    anio: Number(/\b20\d\d\b/.exec(arriba)?.[0] ?? 0),
    columnas: [],
    filas: [],
    ejes: [],
    preguntas: [],
    respuestas: Number(/contestaron[^|]*?:\s*(\d{1,3})/i.exec(rows.map((r) => r.map(txt).join(' ')).join(' | '))?.[1] ?? 0),
    catalogo: [],
  };
  const vincular = (filas: Omit<FilaLeida, 'student_id' | 'modo'>[]): FilaLeida[] =>
    filas.map((f) => {
      const m = emparejar(f, ctx.students, base.courseId);
      return { ...f, student_id: m.id, modo: m.modo };
    });

  if (tipo === 'prebasica') {
    const p = leerPauta(rows);
    if (p) return { ...base, ...p, filas: vincular(p.filas) };
  }
  if (h >= 0) {
    const cab = rows[h]!;
    const cuerpo = rows.slice(h + 1);
    const ancho = Math.max(cab.length, ...cuerpo.map((r) => r.length));
    let nombreVisto = false;
    const columnas: ColumnaLeida[] = Array.from({ length: ancho }, (_, i) => {
      const nombre = txt(cab[i]);
      let rol = rolDe(tipo, nombre, cuerpo.map((r) => r[i] ?? ''));
      if (rol === 'nombre' && nombreVisto) rol = 'ignorar';
      if (rol === 'nombre') nombreVisto = true;
      return { i, nombre, rol, eje: '' };
    }).filter((c) => c.nombre || c.rol !== 'ignorar');
    const ind = columnas.filter((c) => c.rol === 'indicador');
    ind.forEach((c, k) => {
      c.nombre ||= `Indicador ${k + 1}`;
      // Un título repartido sobre las columnas es el eje; si no hay fila de títulos, cada columna es su propio eje.
      const titulos = h > 0 && (rows[h - 1] ?? []).filter((x, j) => txt(x) && j >= ind[0]!.i).length ? tituloSobre(rows[h - 1], c.i, ind[0]!.i) : '';
      c.eje = titulos || c.nombre;
    });
    const at = (rol: Rol) => columnas.find((c) => c.rol === rol)?.i ?? -1;
    // Apellidos y nombres en columnas separadas se leen juntos.
    const partes = columnas.some((c) => /^apellido/.test(clave(c.nombre))) ? columnas.filter((c) => /^(?:apellidos?|nombres?)\b/.test(clave(c.nombre))).map((c) => c.i) : [at('nombre')].filter((i) => i >= 0);
    const filas = cuerpo
      .map((r) => ({ run: at('run') < 0 ? '' : txt(r[at('run')]) + (at('dv') >= 0 && !/[-]/.test(txt(r[at('run')])) ? `-${txt(r[at('dv')])}` : ''), nombre: partes.map((i) => txt(r[i])).filter(Boolean).join(' '), celdas: r }))
      .filter((f) => (f.run.length > 6 || f.nombre.split(' ').length > 1) && !EXCLUIR.test(clave(f.nombre)));
    if (filas.length && columnas.some((c) => !['run', 'dv', 'nombre', 'ignorar'].includes(c.rol))) {
      return { ...base, columnas, filas: vincular(filas), catalogo: tipo === 'prebasica' ? ind.map((c) => ({ a: c.eje, n: '', o: c.nombre, i: '' })) : [] };
    }
  }
  if (tipo === 'lector' || tipo === 'prebasica') return null;

  // Sin tabla por estudiante: líneas «12 PRUEBA SOTO ANA L NL L» copiadas del informe, o «Eje 72,5 %».
  const lineas = rows.map((r) => r.map(txt).filter(Boolean).join(' ')).filter(Boolean);
  if (tipo === 'dia') {
    const filas = lineas.flatMap((l) => {
      const m = /^\d{1,3}[.)]?\s+(\p{Lu}[\p{L}'. -]+?)((?:\s+(?:NL|L|\d{1,3}(?:[.,]\d+)?\s?%)){2,})$/u.exec(l);
      return m ? [{ run: '', nombre: m[1]!.trim(), celdas: m[2]!.trim().replace(/\s+%/g, '%').split(/\s+/) as Celda[] }] : [];
    });
    if (filas.length) {
      const n = Math.max(...filas.map((f) => f.celdas.length));
      return { ...base, columnas: Array.from({ length: n }, (_, i) => ({ i, nombre: `Indicador ${i + 1}`, rol: 'indicador' as Rol, eje: `Indicador ${i + 1}` })), filas: vincular(filas) };
    }
  }
  let eje = '';
  const ejes: Eje[] = [];
  const preguntas: Pregunta[] = [];
  for (const l of lineas) {
    const sobre = /preguntas (?:sobre|de|del|en)\s+(?:la |las |el |los )?(.+)$/i.exec(l)?.[1];
    if (sobre && !/\d$/.test(l)) eje = txt(sobre);
    if (/^(?:tabla|gr[aá]fico|p[aá]gina|informe|curso|a[nñ]o|fecha|rbd|n°|total|contestaron|estudiantes)\b/i.test(l)) continue;
    const q = /^(\d{1,2})[.)]?\s+(\D.{7,}?)\s+(\d{1,3}(?:[.,]\d+)?)\s*%?(?:\s+\d{1,3}(?:[.,]\d+)?\s*%?){0,2}$/.exec(l);
    if (tipo === 'condiciones' && q && numero(q[3])! <= 100) preguntas.push({ n: Number(q[1]), texto: q[2]!.trim(), favorable: numero(q[3])!, ...(eje ? { eje } : {}) });
    else {
      const e = /^(\D{4,}?)\s+(\d{1,3}(?:[.,]\d+)?)\s*%?$/.exec(l);
      if (e && numero(e[2])! <= 100 && !ejes.some((x) => clave(x.nombre) === clave(e[1]))) ejes.push({ nombre: e[1]!.replace(/[:.]+$/, '').trim(), logro: numero(e[2])! });
    }
  }
  return ejes.length || preguntas.length ? { ...base, ejes, preguntas } : null;
}

/** Pauta de Prebásica: ámbitos con una fila de encabezado «Núcleo / OA / Indicador» y un estudiante por columna. */
function leerPauta(rows: Celda[][]): { catalogo: Objetivo[]; filas: Omit<FilaLeida, 'student_id' | 'modo'>[]; columnas: ColumnaLeida[] } | null {
  const catalogo: Objetivo[] = [];
  const est = new Map<string, Celda[]>();
  let ambito = '';
  let nucleo = '';
  let cab: { nuc: number; oa: number; ind: number; cols: { i: number; nombre: string }[] } | null = null;
  for (const r of rows) {
    const amb = r.map(txt).find((c) => /^[áa]mbito\b/i.test(c));
    if (amb && !r.some((c) => /^nucleo$/.test(clave(c)))) {
      ambito = amb.replace(/^[áa]mbito\s*(?:de\b)?[^:]*:?\s*/i, '').trim() || r.map(txt).filter(Boolean)[1] || amb;
      cab = null;
      nucleo = '';
      continue;
    }
    const nuc = r.findIndex((c) => /^nucleos?$/.test(clave(c)));
    if (nuc >= 0) {
      const oa = r.findIndex((c, i) => i > nuc && /^(?:oa|oat|objetivos?)\b/.test(clave(c)));
      const ind = r.findIndex((c, i) => i > nuc && /^(?:indicador|descripcion)/.test(clave(c)));
      const desde = Math.max(nuc, oa, ind) + 1;
      // Tras los estudiantes suelen venir los conteos («N° L», «% ML»…).
      const cols = r.map((c, i) => ({ i, nombre: txt(c) })).filter((c) => c.i >= desde && c.nombre && !/^(?:n|no|nro|total|suma)? ?(?:l|ml|pl|ne)$|^total|^%/.test(clave(c.nombre)) && !/^[%]/.test(c.nombre));
      cab = { nuc, oa, ind, cols };
      for (const c of cols) if (!est.has(c.nombre)) est.set(c.nombre, []);
      continue;
    }
    if (!cab || !cab.cols.length) continue;
    if (txt(r[cab.nuc])) nucleo = txt(r[cab.nuc]);
    const o = cab.oa < 0 ? '' : txt(r[cab.oa]);
    const i = cab.ind < 0 ? '' : txt(r[cab.ind]);
    if ((!o && !i) || !cab.cols.some((c) => nivelPre(r[c.i]))) continue;
    const k = catalogo.push({ a: ambito || 'Sin ámbito', n: nucleo, o, i }) - 1;
    for (const c of cab.cols) est.get(c.nombre)![k] = txt(r[c.i]);
  }
  if (!catalogo.length || !est.size) return null;
  const columnas = catalogo.map((o, i): ColumnaLeida => ({ i, nombre: o.o || o.i, rol: 'indicador', eje: o.a }));
  return { catalogo, columnas, filas: [...est].map(([nombre, v]) => ({ run: '', nombre, celdas: Array.from({ length: catalogo.length }, (_, i) => v[i] ?? '') })) };
}

/** Repite el emparejamiento al cambiar el curso, sin tocar lo corregido a mano. */
export const reemparejar = (b: Bloque, ctx: Contexto): FilaLeida[] =>
  b.filas.map((f) => {
    if (f.modo === 'manual') return f;
    const m = emparejar(f, ctx.students, b.courseId);
    return { ...f, student_id: m.id, modo: m.modo };
  });

/** Lo que falta para poder guardar un bloque (vacío si está listo). */
export function pendientes(b: Bloque): string[] {
  const out: string[] = [];
  if (!b.courseId) out.push('Elija el curso');
  if (b.tipo === 'dia' && !txt(b.asignatura)) out.push('Indique la asignatura');
  const ids = b.filas.map((f) => f.student_id).filter(Boolean);
  if (new Set(ids).size < ids.length) out.push('Hay un estudiante asignado a dos filas');
  if (b.filas.length && !ids.length) out.push('Ninguna fila tiene estudiante');
  const ejes = b.ejes.filter((e) => txt(e.nombre));
  if (!b.filas.length && !ejes.length && !b.preguntas.some((p) => txt(p.texto))) out.push('No hay datos');
  if ([...ejes.map((e) => e.logro), ...b.preguntas.map((p) => p.favorable)].some((n) => !(n >= 0 && n <= 100))) out.push('Los porcentajes van de 0 a 100');
  return out;
}

/** Datos del registro `results` a partir de lo revisado. Las condiciones nunca llevan filas por estudiante. */
export function armarResultado(b: Bloque): Record<string, unknown> {
  const comun = { course_id: b.courseId, kind: b.tipo, asignatura: txt(b.asignatura), periodo: b.periodo, fecha: b.fecha };
  const ejes = b.ejes.filter((e) => txt(e.nombre)).map((e) => ({ nombre: txt(e.nombre), logro: e.logro }));
  if (b.tipo === 'condiciones') return { ...comun, ejes, preguntas: b.preguntas.filter((p) => txt(p.texto)), n_estudiantes: b.respuestas };
  const quien = (f: FilaLeida) => ({ student_id: f.student_id, ...(f.student_id ? {} : { nombre: f.nombre }) });
  const at = (rol: Rol) => b.columnas.find((c) => c.rol === rol)?.i ?? -1;
  const de = (f: FilaLeida, rol: Rol) => (at(rol) < 0 ? '' : (f.celdas[at(rol)] ?? ''));
  if (b.tipo === 'lector') {
    const filas: Fila[] = b.filas.map((f) => ({
      ...quien(f),
      valores: { calidad: categoriaLectora('calidad', de(f, 'calidad')), velocidad: categoriaLectora('velocidad', de(f, 'velocidad')), dificultad: /^sin datos?$/i.test(txt(de(f, 'dificultad'))) ? '' : txt(de(f, 'dificultad')), ppm: numero(de(f, 'ppm')) || null, obs: txt(de(f, 'obs')) },
    }));
    return { ...comun, ejes: [], filas };
  }
  const ind = b.columnas.filter((c) => c.rol === 'indicador');
  if (b.tipo === 'prebasica') {
    const cat = b.catalogo.filter((_, k) => k < ind.length);
    const filas: Fila[] = b.filas.map((f) => ({ ...quien(f), valores: ind.map((c) => nivelPre(f.celdas[c.i]) ?? 'N').join('') })).filter((f) => /[LMP]/.test(f.valores));
    return { ...comun, catalogo: claveCatalogo(cat), ejes: ejesPrebasica(filas, cat), filas };
  }
  const columnas: Columna[] = ind.map((c) => ({ nombre: txt(c.nombre), eje: txt(c.eje) || txt(c.nombre) }));
  const filas: Fila[] = b.filas.map((f) => ({ ...quien(f), ...(at('nivel') >= 0 ? { nivel: txt(de(f, 'nivel')) } : {}), valores: ind.map((c) => f.celdas[c.i] ?? '') })).filter((f) => f.nivel || f.valores.some((v) => txt(v)));
  return { ...comun, columnas, ejes: ejes.length ? ejes : ejesDesdeFilas(columnas, filas), filas };
}

const slug = (v: unknown) => clave(v);
/** El mismo resultado ya guardado (curso, tipo, asignatura y período): se reemplaza en vez de duplicarse. */
export const existente = (results: Rec[], d: Record<string, unknown>): Rec | undefined =>
  results.find((r) => r.kind === d.kind && r.course_id === d.course_id && r.periodo === d.periodo && (d.kind !== 'dia' || slug(r.asignatura) === slug(d.asignatura)));

/** En Prebásica se guarda una sigla por objetivo (`['L','ML']`); aquí se trabaja con una letra (`'LM'`). */
const guardable = (d: Record<string, unknown>, kind: unknown): Record<string, unknown> =>
  kind === 'prebasica' && Array.isArray(d.filas) ? { ...d, filas: (d.filas as Fila[]).map((f) => (typeof f.valores === 'string' ? { ...f, valores: [...f.valores].map((x) => NIVELES.find((n) => n.id === x)?.sigla ?? 'NE') } : f)) } : d;

const CRUDO = new WeakMap<Rec, Rec>();
/** El registro tal como está guardado: es la base de toda escritura, para no tocar campos que la persona no cambió. */
export const crudoDe = (r: Rec): Rec => CRUDO.get(r) ?? r;
/** Deja en una sola forma lo cargado aquí y lo migrado (columnas como texto, valores por nombre de columna, sin ejes). */
export function normalizar(r: Rec, cat: Catalogos): Rec {
  let out = r;
  if (r.kind === 'dia') {
    const cols = lista<Columna | string>(r.columnas);
    const conIndicadores = lista<{ nombre: string; indicadores?: { nombre: string }[] }>(r.ejes);
    const columnas = cols.map((c): Columna => (typeof c === 'string' ? { nombre: c, eje: txt(conIndicadores.find((e) => lista<{ nombre: string }>(e?.indicadores).some((i) => i.nombre === c))?.nombre) || c } : c));
    out = { ...r, columnas, filas: filasDe(r).map((f) => (f.valores && typeof f.valores === 'object' && !Array.isArray(f.valores) ? { ...f, valores: columnas.map((c) => (f.valores as Record<string, unknown>)[c.nombre] ?? '') } : f)) };
  } else if (r.kind === 'prebasica') {
    const filas = filasDe(r).map((f) => (Array.isArray(f.valores) ? { ...f, valores: f.valores.map((v) => nivelPre(v) ?? 'N').join('') } : f));
    out = { ...r, filas, ejes: ejesDe(r).length ? r.ejes : ejesPrebasica(filas, cat[txt(r.catalogo)] ?? []) };
  }
  if (out !== r) CRUDO.set(out, r);
  return out;
}

export interface PreguntaDia {
  n: number;
  eje: string;
  logro: number;
}
/** Preguntas del informe DIA con su porcentaje de respuestas correctas, de menor a mayor. */
export const preguntasDia = (r: Rec): PreguntaDia[] => lista<PreguntaDia>(r.preguntas).filter((p) => p && typeof p.logro === 'number').sort((a, b) => a.logro - b.logro);

const SISTEMA = new Set(['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);
export const contenido = (r: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(r).filter(([k]) => !SISTEMA.has(k)));

/** Crea o reemplaza conservando lo que escribió el equipo: conclusiones, estudiantes en atención, informe y comentarios. */
export function opResultado(results: Rec[], data: Record<string, unknown>, newId: (p: string) => string): MutateOp {
  const cur = existente(results, data);
  if (!cur) return { table: 'results', op: 'upsert', id: newId('res_'), expectedRev: 0, data: guardable(data, data.kind) };
  const previos = new Map(filasDe(cur).filter((f) => f.student_id && f.comentario).map((f) => [f.student_id, f.comentario]));
  const filas = data.filas ? lista<Fila>(data.filas).map((f) => (previos.has(f.student_id) && !f.comentario ? { ...f, comentario: previos.get(f.student_id)! } : f)) : undefined;
  return { table: 'results', op: 'upsert', id: cur.id, expectedRev: cur.rev, data: { ...contenido(crudoDe(cur)), ...guardable({ ...data, fecha: data.fecha || cur.fecha || '', ...(filas ? { filas } : {}) }, data.kind), sin_vincular: null } };
}
export const opParche = (r: Rec, patch: Record<string, unknown>): MutateOp => ({ table: 'results', op: 'upsert', id: r.id, expectedRev: r.rev, data: { ...contenido(crudoDe(r)), ...guardable(patch, r.kind) } });

/** «1° Básico» sin paralelo: lo único del curso que se nombra ante la IA. */
export function nivelSinLetra(c: Rec | undefined): string {
  const n = c ? nivelDe(c)?.nivel : undefined;
  return n === undefined ? '' : n === 0 ? 'Pre-Kínder' : n === 1 ? 'Kínder' : n <= 9 ? `${n - 1}° básico` : `${n - 9}° medio`;
}

// ---------- Ingreso a mano y corrección ----------

const COL_LECTOR: { rol: Rol; nombre: string }[] = [
  { rol: 'calidad', nombre: 'Calidad' },
  { rol: 'velocidad', nombre: 'Velocidad' },
  { rol: 'dificultad', nombre: 'Dificultad' },
  { rol: 'ppm', nombre: 'Palabras por minuto' },
  { rol: 'obs', nombre: 'Observaciones' },
];
const colLector = (): ColumnaLeida[] => COL_LECTOR.map((c, i) => ({ ...c, i, eje: '' }));
export const filasDelCurso = (students: Rec[], ancho: number): FilaLeida[] => students.map((s) => ({ run: '', nombre: nombreDe(s), student_id: s.id, modo: 'manual', celdas: Array.from({ length: ancho }, () => '') }));

/** Bloque vacío para ingresar sin planilla: dominio lector con todo el curso; DIA y condiciones, con sus ejes. */
export function bloqueNuevo(tipo: Tipo, courseId: string, periodo: Periodo, students: Rec[], asignatura = ''): Bloque {
  const base: Bloque = { hoja: '', tipo, incluir: true, courseId, asignatura: tipo === 'dia' ? asignatura : tipo === 'lector' ? 'Dominio lector' : tipo === 'prebasica' ? 'Prebásica' : 'Condiciones', periodo, fecha: '', anio: 0, columnas: [], filas: [], ejes: [], preguntas: [], respuestas: 0, catalogo: [] };
  return tipo === 'lector' ? { ...base, columnas: colLector(), filas: filasDelCurso(students, COL_LECTOR.length) } : { ...base, ejes: [{ nombre: '', logro: 0 }] };
}

/** Un resultado guardado, de vuelta en el editor. */
export function bloqueDe(r: Rec, students: Rec[]): Bloque {
  const tipo = r.kind as Tipo;
  const nombre = (f: Fila) => nombreDe(students.find((s) => s.id === f.student_id)) || txt(f.nombre) || f.student_id;
  const fila = (f: Fila, celdas: Celda[]): FilaLeida => ({ run: '', nombre: nombre(f), student_id: txt(f.student_id), modo: 'manual', celdas });
  const base: Bloque = { ...bloqueNuevo(tipo, txt(r.course_id), r.periodo as Periodo, [], txt(r.asignatura)), fecha: txt(r.fecha), ejes: ejesDe(r), preguntas: preguntasDe(r), respuestas: Number(r.n_estudiantes) || 0 };
  if (tipo === 'lector') {
    return { ...base, ejes: [], filas: filasDe(r).map((f) => { const l = lecturaDe(f); return fila(f, [l.calidad, l.velocidad, l.dificultad, l.ppm ?? '', l.obs]); }) };
  }
  if (tipo !== 'dia') return base;
  const cols = lista<Columna>(r.columnas);
  const conNivel = filasDe(r).some((f) => txt(f.nivel));
  const columnas: ColumnaLeida[] = cols.map((c, i) => ({ i, nombre: txt(c.nombre), eje: txt(c.eje), rol: 'indicador' }));
  if (conNivel || !cols.length) columnas.push({ i: cols.length, nombre: 'Nivel de logro', eje: '', rol: 'nivel' });
  return { ...base, columnas, ejes: cols.length ? [] : ejesDe(r), filas: filasDe(r).map((f) => fila(f, [...cols.map((_, i) => (lista<Celda>(f.valores)[i] ?? '') as Celda), txt(f.nivel)])) };
}
