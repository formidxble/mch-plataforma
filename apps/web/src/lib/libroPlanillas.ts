/**
 * Lectura de planillas del Libro (resultados y cargas masivas): Excel `.xlsx`, CSV, texto pegado y el «Excel» en HTML que
 * entregan algunos sistemas, más el reconocimiento de cursos, RUN, fechas y estudiantes. Lógica pura: el archivo se lee en
 * el navegador y solo salen de él los registros que la persona confirma. No se leen colores ni negritas (AGENTS §2.3).
 */
import { parseCsv } from './csv';
import { nivelDe } from './pasoCurso';
import type { Rec } from './sync';
import { fechaSerie, leerXlsx, type HojaLeida } from './xlsxLeer';

export type Celda = string | number;
export type { HojaLeida };

export const txt = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').replace(/\s+/g, ' ').trim();
/** Texto sin tildes, en minúsculas y con espacios simples, para comparar. */
export const norm = (v: unknown): string =>
  txt(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
/** Clave de comparación: solo letras y números. */
export const clave = (v: unknown): string => norm(v).replace(/[^a-z0-9]+/g, ' ').trim();

/** UTF-8 si el archivo lo es; si no, la codificación de Excel en Windows. */
export function decodificar(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const ENTIDAD: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const textoHtml = (h: string) =>
  h
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTIDAD[e.toLowerCase()] ?? m)))
    .replace(/\s+/g, ' ')
    .trim();

/** Tabla HTML con extensión de Excel: se lee como texto, nunca se inserta en la página. */
export function filasHtml(html: string): string[][] {
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1]!.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => textoHtml(c[1]!)));
}

/**
 * Texto pegado o CSV → filas. El separador se busca en las primeras líneas (la primera suele ser un título); un texto copiado
 * de un PDF no tiene separadores y sus comas son decimales, así que cada línea queda como una fila de una celda.
 */
export function filasDeTexto(text: string, csv = false): string[][] {
  if (/<table[\s>]/i.test(text)) return filasHtml(text);
  const cabeza = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 12);
  const veces = (sep: string) => cabeza.filter((l) => l.split(sep).length > (csv || sep === '\t' ? 1 : 2)).length;
  const sep = veces('\t') ? '\t' : veces(';') ? ';' : csv ? ',' : '';
  if (!sep) return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => [l.trim()]);
  // Una primera línea de solo separadores fija cuál se usa; al ser vacía, `parseCsv` la descarta.
  return parseCsv(`${sep.repeat(60)}\n${text.replace(/^\uFEFF/, '')}`);
}

export async function leerArchivo(file: { name: string; arrayBuffer: () => Promise<ArrayBuffer> }): Promise<HojaLeida[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const base = file.name.replace(/\.[^.]+$/, '');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return leerXlsx(bytes);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error(`${file.name} es un Excel antiguo (.xls). Ábralo y guárdelo como .xlsx o CSV.`);
  if (bytes[0] === 0x25 && bytes[1] === 0x50) throw new Error(`${file.name} es un PDF: la plataforma no lo lee. Ábralo, copie el texto y péguelo en «Pegar texto».`);
  return [{ name: base, rows: filasDeTexto(decodificar(bytes), true) }];
}

// ---------- RUN, números y fechas ----------

/** RUN sin puntos ni guion, en mayúsculas (`rut_norm`). */
export const runNorm = (v: unknown): string => txt(v).replace(/[^0-9kK]/g, '').toUpperCase().replace(/^0+/, '');

export function digitoVerificador(cuerpo: string): string {
  let suma = 0;
  [...cuerpo].reverse().forEach((d, i) => (suma += Number(d) * (2 + (i % 6))));
  const r = 11 - (suma % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

export function runValido(v: unknown): boolean {
  const n = runNorm(v);
  return /^\d{6,9}[\dK]$/.test(n) && digitoVerificador(n.slice(0, -1)) === n.slice(-1);
}

/** RUN sin separadores → con puntos y guion. */
export function runFormato(v: unknown): string {
  const n = runNorm(v);
  return n.length < 2 ? n : `${n.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${n.slice(-1)}`;
}

/** Número en formato chileno o de Excel («72,5 %» → 72.5); `null` si la celda no es un número. */
export function numero(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = txt(v).replace(/%$/, '').trim();
  if (!/^-?\d+(?:[.,]\d+)?$/.test(t)) return null;
  return Number(t.replace(',', '.'));
}

/** Fecha en `AAAA-MM-DD` desde `DD/MM/AAAA`, ISO o número de serie de Excel (vacío si no lo es). */
export function fechaIso(v: unknown): string {
  if (typeof v === 'number') return fechaSerie(v);
  const t = txt(v);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  const [y, mo, d] = m ? [m[1]!, m[2]!, m[3]!] : (m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(t)) ? [m[3]!, m[2]!, m[1]!] : ['', '', ''];
  if (!y) return /^\d{5}$/.test(t) ? fechaSerie(Number(t)) : '';
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const f = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(f.getTime()) && f.toISOString().slice(0, 10) === iso ? iso : '';
}

// ---------- Cursos ----------

const ROMANO: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4 };
const PALABRA: Record<string, number> = { primer: 1, primero: 1, segundo: 2, tercer: 3, tercero: 3, cuarto: 4, quinto: 5, sexto: 6, septimo: 7, octavo: 8 };

/** Nivel (como `nivelDe`) y letra que menciona un texto: «1º BÁSICO A», «I MEDIO B», «NT2», «1B-A», «Hoja 3 básico B». */
export function cursoEnTexto(v: unknown): { nivel: number; letra: string } | null {
  const t = clave(txt(v).replace(/[°ºª]/g, ' '));
  if (!t) return null;
  const letraTras = (resto: string) => /^(?:\s*(?:ano|anos|basica|media|nivel|de|transicion))*\s*([a-f])\b/.exec(resto)?.[1] ?? '';
  let m = /\b(?:pre ?kinder|nt ?1|primer nivel (?:de )?transicion)\b/.exec(t);
  if (m) return { nivel: 0, letra: letraTras(t.slice(m.index + m[0].length)) };
  m = /\b(?:kinder|nt ?2|segundo nivel (?:de )?transicion)\b/.exec(t);
  if (m) return { nivel: 1, letra: letraTras(t.slice(m.index + m[0].length)) };
  m = /\b(\d|i{1,3}|iv|primer|primero|segundo|tercero?|cuarto|quinto|sexto|septimo|octavo)\s*(?:o |er |do |to |vo )?\s*(?:ano |de )*(basic[oa]|medi[oa]|ensenanza basica|ensenanza media|eb|em|b|m)\b/.exec(t);
  if (!m) return null;
  const n = /^\d$/.test(m[1]!) ? Number(m[1]) : (ROMANO[m[1]!] ?? PALABRA[m[1]!] ?? 0);
  const medio = /^(?:m|em$|ensenanza media)/.test(m[2]!);
  if (!n || n > (medio ? 4 : 8)) return null;
  return { nivel: (medio ? 9 : 1) + n, letra: letraTras(t.slice(m.index + m[0].length)) };
}

/** Curso de la plataforma que nombra un texto; vacío si no se reconoce o si falta la letra y hay varios. */
export function cursoDeTexto(v: unknown, courses: Rec[]): string {
  const k = clave(v);
  if (!k) return '';
  const activos = courses.filter((c) => c.status !== 'inactivo');
  const igual = activos.find((c) => clave(c.name) === k || c.id === txt(v));
  if (igual) return igual.id;
  const q = cursoEnTexto(v);
  if (!q) return '';
  const nivel = activos.filter((c) => nivelDe(c)?.nivel === q.nivel);
  const letra = nivel.filter((c) => nivelDe(c)!.letra === q.letra);
  return letra.length === 1 ? letra[0]!.id : nivel.length === 1 && (!q.letra || !nivelDe(nivel[0]!)!.letra) ? nivel[0]!.id : '';
}

export const esPrebasica = (c: Rec | undefined): boolean => !!c && (nivelDe(c)?.nivel ?? 9) <= 1;
/** 1° a 8° básico (dominio lector). */
export const esBasica = (c: Rec | undefined): boolean => {
  const n = c ? (nivelDe(c)?.nivel ?? -1) : -1;
  return n >= 2 && n <= 9;
};
export const ordenCurso = (a: Rec, b: Rec): number => Number(a.orden ?? 0) - Number(b.orden ?? 0) || txt(a.name).localeCompare(txt(b.name), 'es');

// ---------- Estudiantes ----------

const CONECTOR = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'da', 'san', 'santa']);
const palabras = (v: unknown): string[] => clave(v).split(' ').filter((w) => w.length > 1 && !CONECTOR.has(w));
export const nombreDe = (s: Rec | undefined): string => (s ? [s.apellido_paterno, s.apellido_materno, s.nombres].map(txt).filter(Boolean).join(' ') : '');

export interface Emparejado {
  id: string;
  /** `run` y `nombre`: coincidencia única; `parecido`: hay que revisarla; vacío: sin ficha. */
  modo: 'run' | 'nombre' | 'parecido' | '';
}

/**
 * Busca a un estudiante por RUN (también los anteriores) y, si no, por nombre: primero en su curso y luego en el colegio.
 * El nombre calza si todas las palabras del más corto (mínimo dos) están en el otro y hay un solo candidato.
 */
export function emparejar(q: { run?: unknown; nombre?: unknown }, students: Rec[], courseId = ''): Emparejado {
  const run = runNorm(q.run);
  if (run.length >= 7) {
    const s = students.find((x) => runNorm(x.rut_norm ?? x.rut) === run || (Array.isArray(x.rutes_anteriores) && x.rutes_anteriores.some((r) => runNorm(r) === run)));
    if (s) return { id: s.id, modo: 'run' };
  }
  const A = palabras(q.nombre);
  if (!A.length) return { id: '', modo: '' };
  const calza = (s: Rec) => {
    const B = palabras(nombreDe(s));
    const [corto, largo] = A.length <= B.length ? [A, new Set(B)] : [B, new Set(A)];
    return corto.length >= 2 && corto.every((w) => largo.has(w));
  };
  const unico = (l: Rec[]) => {
    const hits = l.filter(calza);
    if (hits.length <= 1) return hits[0];
    const exactos = hits.filter((s) => clave(nombreDe(s)).split(' ').sort().join(' ') === clave(q.nombre).split(' ').sort().join(' '));
    return exactos.length === 1 ? exactos[0] : null;
  };
  const curso = courseId ? students.filter((s) => s.course_id === courseId) : [];
  const enCurso = unico(curso);
  if (enCurso) return { id: enCurso.id, modo: 'nombre' };
  if (enCurso === null) return { id: '', modo: '' };
  const enColegio = unico(students);
  if (enColegio) return { id: enColegio.id, modo: courseId ? 'parecido' : 'nombre' };
  // Con una sola palabra en común de más, dentro del curso, se propone para que la persona lo confirme.
  const cerca = curso.map((s) => ({ s, n: palabras(nombreDe(s)).filter((w) => A.includes(w)).length })).filter((x) => x.n >= 2);
  return cerca.length === 1 ? { id: cerca[0]!.s.id, modo: 'parecido' } : { id: '', modo: '' };
}

/** «SOTO DE LA CRUZ ANA MARÍA» → apellidos y nombres (los dos primeros apellidos, con sus conectores). */
export function separarNombre(v: unknown): { apellido_paterno: string; apellido_materno: string; nombres: string } {
  const t = txt(v);
  if (t.includes(',')) {
    const [ap = '', no = ''] = t.split(',', 2);
    const w = separarNombre(`${ap} x`);
    return { apellido_paterno: w.apellido_paterno, apellido_materno: w.apellido_materno === 'x' ? '' : w.apellido_materno, nombres: txt(no) };
  }
  const w = t.split(' ').filter(Boolean);
  const apellido = () => {
    const out: string[] = [];
    while (w.length > 1 && CONECTOR.has(norm(w[0]))) out.push(w.shift()!);
    if (w.length) out.push(w.shift()!);
    return out.join(' ');
  };
  if (w.length <= 1) return { apellido_paterno: '', apellido_materno: '', nombres: t };
  const apellido_paterno = apellido();
  const apellido_materno = w.length > 1 ? apellido() : '';
  return { apellido_paterno, apellido_materno, nombres: w.join(' ') };
}

/** Mayúsculas iniciales, para nombres escritos todo en mayúsculas (los demás se respetan). */
export function titulo(v: unknown): string {
  const t = txt(v);
  if (t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/(^|[\s'-])(\p{L})(\p{L}*)/gu, (m, a: string, b: string, c: string) => (a && CONECTOR.has(norm(b + c)) && !['san', 'santa'].includes(norm(b + c)) ? m : a + b.toUpperCase() + c));
}

// ---------- Encabezados ----------

/** Primera fila (de las 40 iniciales) en que calzan al menos `minimo` de los patrones, uno por celda; -1 si no hay. */
export function filaEncabezado(rows: Celda[][], patrones: RegExp[], minimo = 1): number {
  return rows.slice(0, 40).findIndex((r) => patrones.filter((p) => r.some((c) => p.test(clave(c)))).length >= minimo);
}

export const COL_RUN = /^(?:run|rut|r u n|r u t|run estudiante|run alumno|rut alumno|rut estudiante|numero de run)\b/;
export const COL_DV = /^(?:dv|digito ver|digito verificador)\b/;
export const COL_NOMBRE = /^(?:nombre|nombres|nombre completo|estudiante|estudiantes|alumno|alumna|alumnos|nomina|apellidos y nombres|nombre (?:del )?(?:estudiante|alumno).*)$/;
