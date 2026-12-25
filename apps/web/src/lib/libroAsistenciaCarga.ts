/**
 * Cargas de asistencia desde Excel o CSV (inasistencias por mes y días justificados), siempre con vista previa.
 * Solo se leen los valores de las celdas: nunca colores ni negritas (AGENTS §2).
 *
 * Admite una fila por estudiante con una columna por mes (cantidad o fechas «6.7.8»), un texto del tipo
 * «Inasistencia Mayo: 6.7.8», una columna de total del año (justificados) o periodos desde/hasta (justificados).
 * El curso sale de su columna o del nombre de la hoja («1BA», «PK», «4° Medio C»).
 */
import type { AttDay } from '../../../../backends/shared/attendance';
import { motivoSinClases, celda, diasDe, fechasEntre, MESES_NOMBRE, nombreMes, opMes, porEstudiante, rangoDeClases, sinFecha, type Anio } from './libroAsistencia';
import { isoWeekday } from './dates';
import { findAttendance } from './libroDiario';
import type { MutateOp, Rec } from './sync';
import { fechaSerie, type HojaLeida } from './xlsxLeer';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
export const plano = (v: unknown) =>
  s(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export type TipoCarga = 'inasistencias' | 'justificados';

/* ───────── Curso y estudiante ───────── */

const ROMANOS: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4' };

/** «1° Básico A», «1BA», «1ro básico a» → `1ba`; «Pre-Kínder» → `pk`; «IV Medio C» → `4mc`. Vacío si no se reconoce. */
export function claveCurso(texto: string): string {
  const t = plano(texto).replace(/[°º.]/g, ' ').replace(/[-_]/g, ' ').replace(/\s+/g, ' ').trim();
  const c = t.replace(/ /g, '');
  let m = /^(prekinder|pk|kinder|k)([a-f])?$/.exec(c);
  if (m) return `${m[1]!.startsWith('p') ? 'pk' : 'k'}${m[2] ?? ''}`;
  m = /^(iv|iii|ii|i)\s?(medio|em|m)\s?([a-f])?$/.exec(t);
  if (m) return `${ROMANOS[m[1]!]}m${m[3] ?? ''}`;
  m = /^([1-8])(?:ero|ro|do|to|mo|vo|er|o)?(basico|basica|eb|b|medio|media|em|m)([a-f])?$/.exec(c);
  return m ? `${m[1]}${m[2]!.includes('m') ? 'm' : 'b'}${m[3] ?? ''}` : '';
}

export function buscarCurso(courses: Rec[], texto: string): Rec | undefined {
  const k = claveCurso(texto);
  if (!k) return undefined;
  const l = courses.filter((c) => claveCurso(s(c.name)) === k || claveCurso(s(c.id).replace(/^crs_/, '')) === k);
  return l.length === 1 ? l[0] : undefined;
}

const runDe = (v: unknown) => s(v).replace(/[^0-9kK]/g, '').toLowerCase();
const palabras = (v: string) => plano(v).replace(/[^a-z0-9ñ ]/g, ' ').split(' ').filter((x) => x.length > 1);

export type Hallazgo = { student: Rec; por: 'run' | 'nombre' | 'parcial' } | { student: null; motivo: 'no_encontrado' | 'ambiguo' };

export function buscarEstudiante(students: Rec[], courseId: string, nombre: string, run: string): Hallazgo {
  const r = runDe(run);
  if (r.length >= 7) {
    const x = students.filter((e) => runDe(e.rut) === r);
    if (x.length === 1) return { student: x[0]!, por: 'run' };
  }
  const w = palabras(nombre);
  if (w.length < 2) return { student: null, motivo: 'no_encontrado' };
  const universo = courseId ? students.filter((e) => e.course_id === courseId) : students;
  const con = universo.map((e) => ({ e, t: palabras(`${s(e.nombres)} ${s(e.apellido_paterno)} ${s(e.apellido_materno)}`), ap: palabras(s(e.apellido_paterno)) }));
  const igual = con.filter(({ t }) => t.length === w.length && w.every((x) => t.includes(x)));
  if (igual.length === 1) return { student: igual[0]!.e, por: 'nombre' };
  if (igual.length > 1) return { student: null, motivo: 'ambiguo' };
  // Nombre incompleto en alguno de los dos lados, siempre con el apellido paterno.
  const parcial = con.filter(({ t, ap }) => ap.every((x) => w.includes(x)) && (w.every((x) => t.includes(x)) || t.every((x) => w.includes(x))));
  if (parcial.length === 1) return { student: parcial[0]!.e, por: 'parcial' };
  return { student: null, motivo: parcial.length ? 'ambiguo' : 'no_encontrado' };
}

/* ───────── Lectura de las hojas ───────── */

export interface DatoMes {
  /** Total del mes. */
  cantidad?: number;
  /** Días del mes («06»). */
  dias?: string[];
}

export interface FilaLeida {
  hoja: string;
  fila: number;
  nombre: string;
  run: string;
  curso: string;
  /** `03` → dato del mes. */
  meses: Record<string, DatoMes>;
  /** Total del año sin detalle (solo justificados). */
  total?: number;
  desde?: string;
  hasta?: string;
}

export interface Lectura {
  filas: FilaLeida[];
  problemas: string[];
}

const MESES_RE = `${MESES_NOMBRE.map((m) => plano(m)).join('|')}|setiembre|ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic`;
const RE_MES = new RegExp(`\\b(${MESES_RE})\\b`);
function mesEn(texto: string): string {
  const m = RE_MES.exec(plano(texto));
  if (!m) return '';
  const p = m[1]!.slice(0, 3).replace('set', 'sep');
  const i = MESES_NOMBRE.findIndex((x) => plano(x).startsWith(p));
  return i < 0 ? '' : String(i + 1).padStart(2, '0');
}

/** Fecha de una celda: número de serie de Excel, `AAAA-MM-DD` o `DD-MM-AAAA` (también con `/` o `.`). */
export function fechaCelda(v: string | number | undefined): string {
  if (typeof v === 'number') return fechaSerie(v);
  const t = s(v).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  const cl = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(t);
  const out = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : cl ? `${cl[3]!.length === 2 ? `20${cl[3]}` : cl[3]}-${cl[2]!.padStart(2, '0')}-${cl[1]!.padStart(2, '0')}` : '';
  const d = new Date(`${out}T12:00:00Z`);
  return out && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === out ? out : '';
}

/** «6.7.8», «6, 7 y 8» → días. Un número solo es una cantidad (`null`). */
export function listaDias(v: string): string[] | null {
  const t = plano(v).replace(/\bdias?\b/g, '').trim();
  if (!/^\d{1,2}(\s*(?:[.,;/-]|\by\b|\s)\s*\d{1,2})+\.?$/.test(t)) return null;
  return [...new Set(t.match(/\d{1,2}/g)!.map((x) => x.padStart(2, '0')))].sort();
}

interface Columnas {
  fila: number;
  run: number;
  nombre: number[];
  curso: number;
  total: number;
  desde: number;
  hasta: number;
  meses: { col: number; mes: string; soloDias: boolean }[];
}

function columnas(rows: (string | number)[][], tipo: TipoCarga): Columnas | null {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const c: Columnas = { fila: i, run: -1, nombre: [], curso: -1, total: -1, desde: -1, hasta: -1, meses: [] };
    const h = (rows[i] ?? []).map((x) => (typeof x === 'string' ? plano(x) : ''));
    const paterno = h.findIndex((x) => /paterno/.test(x));
    h.forEach((x, col) => {
      if (!x) return;
      const just = /justif/.test(x);
      const mes = x.length <= 40 ? mesEn(x) : '';
      if (/^(run|rut)\b/.test(x)) c.run = col;
      else if (/^curso/.test(x)) c.curso = col;
      else if (paterno >= 0 ? /paterno|materno|^nombres?$/.test(x) : /^(nombre|estudiante|alumno|apellidos)/.test(x)) c.nombre.push(col);
      else if (/^(desde|inicio|fecha (de )?inicio)/.test(x)) c.desde = col;
      else if (/^(hasta|termino|fecha (de )?termino)/.test(x)) c.hasta = col;
      // En una planilla con ambas columnas por mes, cada carga toma la suya.
      else if (mes) {
        if (just === (tipo === 'justificados') || (tipo === 'justificados' && !/inasist|falta|ausen/.test(x) && !h.some((y) => /justif/.test(y) && mesEn(y)))) c.meses.push({ col, mes, soloDias: /dias?\b|fechas?/.test(x) && !/cantidad|total/.test(x) });
      } else if (/total|dias justificados|^justificad/.test(x) && c.total < 0) c.total = col;
    });
    if (paterno >= 0) c.nombre.sort((a, b) => Number(/^nombres?$/.test(h[a]!)) - Number(/^nombres?$/.test(h[b]!)));
    if ((c.nombre.length || c.run >= 0) && (c.meses.length || c.total >= 0 || c.desde >= 0 || rows.slice(i + 1, i + 60).some((r) => r.some((x) => RE_TEXTO.test(plano(x)))))) return c;
  }
  return null;
}

const RE_CLAVE = 'inasistencias?|ausencias?|faltas?|justificad[oa]s?|justificaciones?';
/** «Inasistencia Mayo: 6.7.8» (el tipo puede faltar en los meses siguientes de la misma celda). */
const RE_TEXTO = new RegExp(`(${RE_CLAVE})\\s*(?:de |en )?(${MESES_RE})\\s*:`);
const RE_TRAMO = new RegExp(`(?:(${RE_CLAVE})\\s*)?(?:de |en )?\\b(${MESES_RE})\\s*:\\s*(\\d[\\d.,;/ y-]*)`, 'g');

export function leerCarga(hojas: HojaLeida[], tipo: TipoCarga): Lectura {
  const filas: FilaLeida[] = [];
  const problemas: string[] = [];
  for (const hoja of hojas) {
    if (!hoja.rows.some((r) => r.some((x) => s(x).trim()))) continue;
    const c = columnas(hoja.rows, tipo);
    if (!c) {
      problemas.push(`Hoja «${hoja.name}»: no se encontraron las columnas del estudiante y de los meses.`);
      continue;
    }
    hoja.rows.slice(c.fila + 1).forEach((r, k) => {
      const fila = c.fila + 2 + k;
      const nombre = c.nombre.map((i) => s(r[i]).trim()).filter(Boolean).join(' ');
      const run = c.run >= 0 ? s(r[c.run]).trim() : '';
      if (!/[a-zñ]{2}/i.test(nombre) && runDe(run).length < 7) return;
      if (/^(total|promedio|firma|observaci)/.test(plano(nombre))) return;
      const donde = `${hoja.name}, fila ${fila}`;
      const out: FilaLeida = { hoja: hoja.name, fila, nombre, run, curso: (c.curso >= 0 ? s(r[c.curso]).trim() : '') || hoja.name, meses: {} };
      const poner = (mes: string, v: string | number, soloDias: boolean) => {
        if (s(v).trim() === '' || /^[-–x]$/i.test(s(v).trim())) return;
        const n = typeof v === 'number' ? v : /^\d+$/.test(v.trim()) ? Number(v) : NaN;
        if (Number.isInteger(n) && !soloDias) {
          if (n >= 0 && n <= 31) out.meses[mes] = { ...out.meses[mes], cantidad: n };
          else problemas.push(`${donde}: ${n} no es una cantidad de días válida.`);
          return;
        }
        const dias = Number.isInteger(n) ? [String(n).padStart(2, '0')] : typeof v === 'string' ? listaDias(v) : null;
        if (dias) out.meses[mes] = { ...out.meses[mes], dias };
        else if (typeof v === 'number') problemas.push(`${donde}: «${String(v)}» puede ser una lista de días leída como número decimal. Escríbala como texto («6, 10»).`);
        else problemas.push(`${donde}: no se entiende el dato de ${nombreMes(`0000-${mes}`).toLowerCase()}.`);
      };
      for (const m of c.meses) poner(m.mes, r[m.col] ?? '', m.soloDias);
      r.forEach((x) => {
        const t = plano(x);
        if (!RE_TEXTO.test(t)) return;
        let clave = '';
        for (const m of t.matchAll(RE_TRAMO)) {
          clave = m[1] ?? clave;
          if (clave.startsWith('justif') === (tipo === 'justificados')) poner(mesEn(m[2]!), m[3]!.replace(/[^\d]+$/, ''), true);
        }
      });
      if (tipo === 'justificados') {
        if (c.desde >= 0) {
          const desde = fechaCelda(r[c.desde]);
          const hasta = c.hasta >= 0 && s(r[c.hasta]).trim() ? fechaCelda(r[c.hasta]) : desde;
          if (desde && hasta && hasta >= desde) Object.assign(out, { desde, hasta });
          else if (s(r[c.desde]).trim()) problemas.push(`${donde}: fechas desde/hasta no válidas.`);
        }
        const total = c.total >= 0 && !c.meses.length ? r[c.total] : '';
        if (s(total).trim() !== '') {
          const n = Number(total);
          if (Number.isInteger(n) && n >= 0 && n <= 200) out.total = n;
          else problemas.push(`${donde}: el total de días justificados no es un número válido.`);
        }
      } else if (c.total >= 0 && c.meses.length && s(r[c.total]).trim() !== '') {
        const suma = Object.values(out.meses).reduce((t, m) => t + (m.cantidad ?? m.dias?.length ?? 0), 0);
        if (Number(r[c.total]) !== suma) problemas.push(`${donde}: los meses suman ${suma} y el total dice ${s(r[c.total])}.`);
      }
      if (Object.keys(out.meses).length || out.total !== undefined || out.desde) filas.push(out);
    });
  }
  if (!filas.length && !problemas.length) problemas.push('El archivo no trae datos que cargar.');
  return { filas, problemas };
}

/* ───────── Comparación con lo que hay ───────── */

export interface Aviso {
  nivel: 'alta' | 'media';
  texto: string;
}

export interface CambioMes {
  key: string;
  student: Rec;
  month: string;
  antes: { ausentes: number; justificados: number };
  despues: { ausentes: number; justificados: number };
  /** Con contradicción alta no se aplica nunca; con media hay que confirmarla. */
  avisos: Aviso[];
  op: MutateOp | null;
}

export interface VistaPrevia {
  cambios: CambioMes[];
  /** Estudiantes cuyo dato ya coincide con lo guardado (en todos sus meses). */
  iguales: number;
  sinPareja: { fila: FilaLeida; motivo: string }[];
  repetidos: string[];
  estudiantes: number;
}

export interface CtxCarga {
  students: Rec[];
  courses: Rec[];
  attendance: Rec[];
  anio: Anio;
  suspensiones: Rec[];
  today: string;
}

export const aplicable = (c: CambioMes) => !!c.op && !c.avisos.some((a) => a.nivel === 'alta');

export function comparar(filas: FilaLeida[], tipo: TipoCarga, ctx: CtxCarga): VistaPrevia {
  const out: VistaPrevia = { cambios: [], iguales: 0, sinPareja: [], repetidos: [], estudiantes: 0 };
  const porEst = porEstudiante(ctx.attendance);
  const agrupado = new Map<string, { student: Rec; filas: FilaLeida[] }>();
  for (const f of filas) {
    const curso = buscarCurso(ctx.courses, f.curso);
    const h = buscarEstudiante(ctx.students, curso?.id ?? '', f.nombre, f.run);
    if (!h.student) out.sinPareja.push({ fila: f, motivo: h.motivo === 'ambiguo' ? 'Coincide con más de un estudiante' : curso ? 'No está en la nómina del curso' : 'No está en la nómina' });
    else {
      const g = agrupado.get(h.student.id) ?? { student: h.student, filas: [] };
      g.filas.push(f);
      agrupado.set(h.student.id, g);
    }
  }
  out.estudiantes = agrupado.size;
  for (const { student, filas: l } of agrupado.values()) {
    const regs = porEst.get(student.id) ?? [];
    const meses = juntar(l, student, regs, tipo, ctx, out);
    let hubo = false;
    for (const [mes, dato] of [...meses].sort(([a], [b]) => a.localeCompare(b))) {
      const c = cambioDe(student, `${ctx.anio.year}-${mes}`, dato, regs, tipo, ctx);
      if (!c) continue;
      hubo = true;
      out.cambios.push(c);
    }
    if (!hubo) out.iguales++;
  }
  return out;
}

interface DatoFinal extends DatoMes {
  avisos: Aviso[];
}

function juntar(l: FilaLeida[], student: Rec, regs: Rec[], tipo: TipoCarga, ctx: CtxCarga, out: VistaPrevia): Map<string, DatoFinal> {
  const meses = new Map<string, DatoFinal>();
  const de = (mes: string) => {
    let x = meses.get(mes);
    if (!x) meses.set(mes, (x = { avisos: [] }));
    return x;
  };
  const unir = (x: DatoFinal, dias: string[]) => (x.dias = [...new Set([...(x.dias ?? []), ...dias])].sort());
  for (const f of l) {
    for (const [mes, v] of Object.entries(f.meses)) {
      const x = de(mes);
      if (v.cantidad !== undefined) {
        if (x.cantidad !== undefined && x.cantidad !== v.cantidad) {
          x.avisos.push({ nivel: 'alta', texto: `El archivo trae dos datos distintos para el mes (${x.cantidad} y ${v.cantidad})` });
          out.repetidos.push(student.id);
        }
        x.cantidad = v.cantidad;
      }
      if (v.dias) unir(x, v.dias);
    }
    if (f.desde && f.hasta) {
      if (!f.desde.startsWith(`${ctx.anio.year}-`) || !f.hasta.startsWith(`${ctx.anio.year}-`)) {
        out.sinPareja.push({ fila: f, motivo: `El periodo no es de ${ctx.anio.year}` });
        continue;
      }
      const habiles = rangoDeClases(ctx.anio, ctx.suspensiones, s(student.course_id), f.desde, f.hasta).habiles;
      if (!habiles.length) out.sinPareja.push({ fila: f, motivo: 'El periodo no tiene días de clases' });
      for (const d of habiles) unir(de(d.slice(5, 7)), [d.slice(8)]);
    }
    if (f.total !== undefined) repartirTotal(f.total, regs, ctx.anio, de);
  }
  return tipo === 'inasistencias' || meses.size ? meses : new Map();
}

/** Total del año sin detalle: se reparte en los meses con inasistencias sin justificar, desde el primero. */
function repartirTotal(total: number, regs: Rec[], anio: Anio, de: (mes: string) => DatoFinal): void {
  const l = regs
    .filter((r) => s(r.month).startsWith(String(anio.year)))
    .map((r) => {
      const sf = sinFecha(r);
      const fechadosJ = Object.values(diasDe(r)).filter((d) => d.st === 'J').length;
      return { mes: s(r.month).slice(-2), fechadosJ, ya: sf.justificados + fechadosJ, libres: sf.ausentes - sf.justificados };
    })
    .sort((a, b) => a.mes.localeCompare(b.mes));
  const ya = l.reduce((n, x) => n + x.ya, 0);
  let resto = total - ya;
  if (resto === 0) return;
  if (resto < 0) {
    const x = l.find((y) => y.ya > 0)!;
    de(x.mes).avisos.push({ nivel: 'alta', texto: `Ya hay ${ya} días justificados y el archivo dice ${total}` });
    return;
  }
  for (const x of l) {
    const n = Math.min(resto, x.libres);
    if (n <= 0) continue;
    de(x.mes).cantidad = x.ya + n;
    resto -= n;
  }
  if (resto > 0) {
    const x = de(l.at(-1)?.mes ?? anio.inicio.slice(5, 7));
    x.avisos.push({ nivel: l.some((y) => y.libres > 0) ? 'media' : 'alta', texto: `Quedan ${resto} días justificados sin inasistencias a las que asignarlos` });
  }
}

function cambioDe(student: Rec, month: string, dato: DatoFinal, regs: Rec[], tipo: TipoCarga, ctx: CtxCarga): CambioMes | null {
  const cur = findAttendance(regs, student.id, month);
  const courseId = s(student.course_id);
  const avisos = [...dato.avisos];
  const alta = (texto: string) => avisos.push({ nivel: 'alta', texto });
  const media = (texto: string) => avisos.push({ nivel: 'media', texto });
  const days: Record<string, AttDay> = { ...diasDe(cur) };
  const base = sinFecha(cur);
  const cuenta = (d: Record<string, AttDay>) => ({ a: Object.values(d).filter((x) => x.st === 'A' || x.st === 'J').length, j: Object.values(d).filter((x) => x.st === 'J').length });
  const f0 = cuenta(days);
  const antes = { ausentes: base.ausentes + f0.a, justificados: base.justificados + f0.j };
  const clases = fechasEntre(`${month}-01`, `${month}-31`).filter((d) => d.startsWith(month) && isoWeekday(d) <= 5 && !motivoSinClases(ctx.anio, ctx.suspensiones, courseId, d)).length;

  // Fechas exactas.
  const malos: Record<string, string[]> = {};
  const anotar = (k: string, d: string) => (malos[k] ??= []).push(String(Number(d)));
  for (const d of dato.dias ?? []) {
    const date = `${month}-${d}`;
    if (Number(d) < 1 || Number(d) > new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()) anotar('no existen en el mes', d);
    else if (tipo === 'inasistencias' && date > ctx.today) anotar('todavía no ocurren', d);
    else if (isoWeekday(date) > 5) anotar('son fin de semana', d);
    else if (motivoSinClases(ctx.anio, ctx.suspensiones, courseId, date)) anotar('no tuvieron clases', d);
    else {
      const c = celda(cur, d);
      if (c.st === 'P' || c.st === 'T') anotar('tienen al estudiante presente (no se cambian)', d);
      else if (tipo === 'inasistencias') days[d] = days[d] ?? { st: 'A' };
      else if (c.st !== 'J') days[d] = { st: 'J' };
    }
  }
  for (const [k, l] of Object.entries(malos)) media(`Los días ${l.join(', ')} ${k}`);

  const f1 = cuenta(days);
  // Lo recién fechado sale primero del total sin fecha.
  let ausentes = Math.max(0, base.ausentes - Math.max(0, f1.a - f0.a));
  let justificados = Math.min(ausentes, Math.max(0, base.justificados - Math.max(0, f1.j - f0.j)));
  if (dato.cantidad !== undefined) {
    const n = dato.cantidad;
    if (n > clases) alta(`${n} días superan los ${clases} días de clases del mes`);
    if (tipo === 'inasistencias') {
      if (n < f1.a) alta(`Ya hay ${f1.a} inasistencias con fecha y el archivo dice ${n}`);
      ausentes = Math.max(0, n - f1.a);
      if (justificados > ausentes) {
        media(`Había ${justificados} días justificados sin fecha: quedan ${ausentes}`);
        justificados = ausentes;
      }
    } else {
      if (n < f1.j) alta(`Ya hay ${f1.j} días justificados con fecha y el archivo dice ${n}`);
      else if (n - f1.j > ausentes) alta(`${n} días justificados superan las inasistencias sin fecha disponibles (${ausentes}); justifique por fecha`);
      justificados = Math.min(ausentes, Math.max(0, n - f1.j));
    }
  }
  const despues = { ausentes: ausentes + f1.a, justificados: justificados + f1.j };
  if (tipo === 'inasistencias' && despues.ausentes < antes.ausentes) media(`Baja de ${antes.ausentes} a ${despues.ausentes} inasistencias`);
  if (tipo === 'justificados' && despues.justificados < antes.justificados) media(`Baja de ${antes.justificados} a ${despues.justificados} días justificados`);
  if (tipo === 'justificados' && despues.ausentes > antes.ausentes) media(`Agrega ${despues.ausentes - antes.ausentes} inasistencias que no estaban registradas`);
  if (despues.ausentes > clases && !avisos.some((a) => a.nivel === 'alta')) alta(`Quedarían ${despues.ausentes} inasistencias en ${clases} días de clases`);

  const cambia = JSON.stringify(days) !== JSON.stringify(diasDe(cur)) || ausentes !== base.ausentes || justificados !== base.justificados;
  if (!cambia && !avisos.length) return null;
  const op = cambia ? opMes(cur, courseId, student.id, month, days, false) : null;
  if (op) op.data = { ...op.data, sin_fecha: { ausentes, justificados } };
  return { key: `${student.id}|${month}`, student, month, antes, despues, avisos, op };
}

/** Plantilla para completar: una hoja por curso con la nómina y lo que ya está guardado. */
export function filasPlantilla(input: { students: { id: string; nombre: string; run: string }[]; attendance: Rec[]; meses: string[]; tipo: TipoCarga; conRun: boolean }): (string | number)[][] {
  const porEst = porEstudiante(input.attendance);
  return [
    [...(input.conRun ? ['RUN'] : []), 'Estudiante', ...input.meses.map(nombreMes)],
    ...input.students.map((x) => [
      ...(input.conRun ? [x.run] : []),
      x.nombre,
      ...input.meses.map((m) => {
        const r = findAttendance(porEst.get(x.id) ?? [], x.id, m);
        if (!r) return '';
        const t = (r.totals ?? {}) as Record<string, number>;
        return (input.tipo === 'inasistencias' ? t.ausentes : t.justificados) ?? 0;
      }),
    ]),
  ];
}
