/**
 * Cargas masivas del Libro (docs/09): lectura de nóminas, matrícula, notas y funcionarios; comparación con lo guardado y
 * exportación. Nada escribe solo: cada función devuelve lo que cambiaría y la persona elige. Lógica pura, sin red ni React.
 */
import { clave, COL_DV, COL_NOMBRE, COL_RUN, cursoDeTexto, emparejar, fechaIso, filaEncabezado, nombreDe, norm, numero, ordenCurso, runFormato, runNorm, runValido, separarNombre, titulo, txt, type Celda, type HojaLeida } from './libroPlanillas';
import { estaActivo } from './pasoCurso';
import type { MutateOp, MutateResultItem, Rec } from './sync';

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const SISTEMA = new Set(['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);
export const contenido = (r: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(r).filter(([k]) => !SISTEMA.has(k)));

/** Valor en una ruta con puntos («contacto.titular.email»). */
export const leer = (r: Record<string, unknown>, ruta: string): unknown => ruta.split('.').reduce<unknown>((o, k) => obj(o)[k], r);
export function poner(r: Record<string, unknown>, ruta: string, v: unknown): Record<string, unknown> {
  const [k = '', ...resto] = ruta.split('.');
  return { ...r, [k]: resto.length ? poner(obj(r[k]), resto.join('.'), v) : v };
}

// ---------- Nómina y matrícula ----------

/** Datos de la ficha que una planilla puede traer. El curso y el estado se tratan aparte. */
export const CAMPOS: { ruta: string; label: string; basico?: boolean }[] = [
  { ruta: 'nombres', label: 'Nombres', basico: true },
  { ruta: 'apellido_paterno', label: 'Apellido paterno', basico: true },
  { ruta: 'apellido_materno', label: 'Apellido materno', basico: true },
  { ruta: 'fecha_nacimiento', label: 'Fecha de nacimiento', basico: true },
  { ruta: 'sexo', label: 'Sexo', basico: true },
  { ruta: 'direccion', label: 'Dirección', basico: true },
  { ruta: 'comuna', label: 'Comuna', basico: true },
  { ruta: 'matricula.fecha_ingreso', label: 'Fecha de ingreso', basico: true },
  { ruta: 'matricula.vive_con', label: 'Vive con' },
  { ruta: 'contacto.titular.nombre', label: 'Apoderado' },
  { ruta: 'contacto.titular.run', label: 'RUN del apoderado' },
  { ruta: 'contacto.titular.parentesco', label: 'Parentesco' },
  { ruta: 'contacto.titular.telefono', label: 'Teléfono del apoderado' },
  { ruta: 'contacto.titular.telefono2', label: 'Segundo teléfono' },
  { ruta: 'contacto.titular.email', label: 'Correo del apoderado' },
  { ruta: 'contacto.suplente.nombre', label: 'Apoderado suplente' },
  { ruta: 'contacto.suplente.telefono', label: 'Teléfono del suplente' },
  { ruta: 'contacto.suplente.email', label: 'Correo del suplente' },
];
export const campoLabel = (ruta: string): string => (ruta === 'course_id' ? 'Curso' : (CAMPOS.find((c) => c.ruta === ruta)?.label ?? ruta));

export interface FilaMatricula {
  /** Fila del archivo, para ubicarla. */
  n: number;
  run: string;
  cursoTexto: string;
  courseId: string;
  retiro: string;
  /** Ruta → valor, solo con lo que el archivo trae escrito. */
  datos: Record<string, string>;
}
export interface Lectura {
  filas: FilaMatricula[];
  /** Año del archivo (0 si no lo dice). */
  anio: number;
  campos: string[];
}
export const nombreFila = (f: FilaMatricula): string => [f.datos.apellido_paterno, f.datos.apellido_materno, f.datos.nombres].filter(Boolean).join(' ');

type Col = { quien: 'est' | 'mad' | 'pad' | 'apo' | 'sup'; que: string };
/** Interpreta un encabezado: a quién se refiere y qué dato trae («Correo madre», «apo_celular», «Dígito Ver.»). */
function columna(titulo: string): Col | null {
  const k = clave(titulo);
  if (!k) return null;
  const quien: Col['quien'] = /\bmad(?:re)?\b/.test(k) ? 'mad' : /\bpad(?:re)?\b/.test(k) ? 'pad' : /\bsup(?:lente)?\b/.test(k) ? 'sup' : /\bapo(?:derad[oa])?\b|\btitular\b/.test(k) ? 'apo' : 'est';
  const r = k.replace(/\b(?:est|mad(?:re)?|pad(?:re)?|sup(?:lente)?|apo(?:derad[oa])?|titular|del?|la|el|estudiante|alumn[oa])\b/g, ' ').replace(/\s+/g, ' ').trim();
  const que = /^es$/.test(r) && quien === 'apo' ? 'es'
    : /^(?:dv|digito)/.test(r) ? 'dv'
    : /^(?:run?|rut|r u n|numero run)\b/.test(r) ? 'run'
    : /ap(?:ellido)?\w* ?pat|^paterno/.test(r) ? 'paterno'
    : /ap(?:ellido)?\w* ?mat|^materno/.test(r) ? 'materno'
    : /^apellidos? (?:y )?nombres?|^nombres? (?:y )?apellidos?|^nombre completo|^nomina/.test(r) ? 'completo'
    : /^apellidos?$/.test(r) ? 'apellidos'
    : /^nombres$/.test(r) ? 'nombres'
    : /^nombre$/.test(r) || (r === '' && quien === 'est') ? 'nombre'
    : r === '' ? 'nombre'
    : /nac(?:im|\b)/.test(r) && /fecha|nac/.test(r) && !/nacionalidad|pais|lugar/.test(r) ? 'nacimiento'
    : /^(?:sexo|genero)/.test(r) ? 'sexo'
    : /^(?:direccion|domicilio)/.test(r) ? 'direccion'
    : /^comuna/.test(r) ? 'comuna'
    : /correo|e ?mail/.test(r) ? 'email'
    : /celular|movil/.test(r) ? 'celular'
    : /telefono|fono/.test(r) ? 'telefono'
    : /^vive/.test(r) ? 'vive'
    : /parentesco|relacion/.test(r) ? 'parentesco'
    : /incorporacion|ingreso|fecha (?:de )?matricula/.test(r) ? 'ingreso'
    : /retiro/.test(r) && !/motivo/.test(r) ? 'retiro'
    : /^(?:desc grado|descripcion grado|curso|grado|nivel)$/.test(r) ? 'curso'
    : /^letra/.test(r) ? 'letra'
    : /^(?:ano|ano escolar)$/.test(r) ? 'anio'
    : '';
  return que ? { quien, que } : null;
}

const SEXO: Record<string, string> = { m: 'Masculino', masculino: 'Masculino', hombre: 'Masculino', f: 'Femenino', femenino: 'Femenino', mujer: 'Femenino' };

/** Lee una nómina o una planilla de matrícula: tablas con encabezado, o las líneas de una lista copiada de un PDF. */
export function leerMatricula(hojas: HojaLeida[], courses: Rec[]): Lectura {
  const filas: FilaMatricula[] = [];
  const campos = new Set<string>();
  let anio = 0;
  for (const h of hojas) {
    const cab = h.rows.slice(0, 40).findIndex((r) => {
      const c = r.map((x) => columna(txt(x)));
      return c.some((x) => x?.quien === 'est' && x.que === 'run') || (c.some((x) => x?.quien === 'est' && ['nombre', 'nombres', 'completo'].includes(x.que)) && c.filter(Boolean).length > 1);
    });
    if (cab < 0) {
      const l = lineasNomina(h, courses);
      filas.push(...l.filas);
      anio ||= l.anio;
      continue;
    }
    const cols = h.rows[cab]!.map((x) => columna(txt(x)));
    const arriba = [h.name, ...h.rows.slice(0, cab).map((r) => r.map(txt).join(' '))].join(' | ');
    const cursoHoja = [h.name, /curso\s*:?\s*([^|]+)/i.exec(arriba)?.[1] ?? ''].map((t) => cursoDeTexto(t, courses)).find(Boolean) ?? '';
    h.rows.slice(cab + 1).forEach((r, i) => {
      const v = (quien: Col['quien'], que: string): Celda => {
        const k = cols.findIndex((c, j) => c?.quien === quien && c.que === que && txt(r[j]));
        return k < 0 ? '' : r[k]!;
      };
      const t = (quien: Col['quien'], ...que: string[]) => que.map((q) => txt(v(quien, q))).find(Boolean) ?? '';
      const conDv = (q: Col['quien']) => (t(q, 'run') ? runNorm(t(q, 'dv') && !/-/.test(t(q, 'run')) ? `${t(q, 'run')}${t(q, 'dv')}` : t(q, 'run')) : '');
      const run = conDv('est');
      const partes = t('est', 'paterno') || t('est', 'apellidos') ? nombrePartes(t('est', 'paterno'), t('est', 'materno'), t('est', 'apellidos'), t('est', 'nombres', 'nombre')) : separarNombre(t('est', 'completo', 'nombre', 'nombres'));
      if (!run && !partes.apellido_paterno) return;
      if (/^(?:total|promedio)/.test(clave(partes.nombres))) return;
      anio ||= Number(t('est', 'anio')) || 0;
      const es = clave(t('apo', 'es'));
      const ap: Col['quien'] = /madre/.test(es) ? 'mad' : /padre/.test(es) ? 'pad' : t('apo', 'nombre', 'nombres', 'completo') ? 'apo' : t('mad', 'nombre', 'nombres', 'completo') ? 'mad' : t('pad', 'nombre', 'nombres', 'completo') ? 'pad' : 'apo';
      const persona = (q: Col['quien']) => titulo([t(q, 'nombre', 'nombres', 'completo'), t(q, 'paterno'), t(q, 'materno'), t(q, 'apellidos')].filter(Boolean).join(' '));
      const correo = (x: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) ? x.toLowerCase() : '');
      const datos: Record<string, string> = {
        nombres: titulo(partes.nombres),
        apellido_paterno: titulo(partes.apellido_paterno),
        apellido_materno: titulo(partes.apellido_materno),
        fecha_nacimiento: fechaIso(v('est', 'nacimiento')),
        sexo: SEXO[clave(t('est', 'sexo'))] ?? '',
        direccion: titulo(t('est', 'direccion')),
        comuna: titulo(t('est', 'comuna')),
        'matricula.fecha_ingreso': fechaIso(v('est', 'ingreso')),
        'matricula.vive_con': t('est', 'vive'),
        'contacto.titular.nombre': persona(ap),
        'contacto.titular.run': conDv(ap) ? runFormato(conDv(ap)) : '',
        'contacto.titular.parentesco': ap === 'mad' ? 'Madre' : ap === 'pad' ? 'Padre' : t('apo', 'parentesco'),
        'contacto.titular.telefono': t(ap, 'celular', 'telefono') || t('est', 'celular', 'telefono'),
        'contacto.titular.telefono2': t(ap, 'celular') ? t(ap, 'telefono') : t('est', 'celular') ? t('est', 'telefono') : '',
        'contacto.titular.email': correo(t(ap, 'email')) || correo(t('est', 'email')),
        'contacto.suplente.nombre': persona('sup'),
        'contacto.suplente.telefono': t('sup', 'celular', 'telefono'),
        'contacto.suplente.email': correo(t('sup', 'email')),
      };
      if (!datos['contacto.titular.nombre']) delete datos['contacto.titular.parentesco'];
      for (const k of Object.keys(datos)) if (datos[k]) campos.add(k);
      else delete datos[k];
      const cursoTexto = [t('est', 'curso'), t('est', 'letra')].filter(Boolean).join(' ') || (cursoHoja ? h.name : '');
      filas.push({ n: cab + 2 + i, run, cursoTexto, courseId: cursoDeTexto(cursoTexto, courses) || (t('est', 'curso') ? '' : cursoHoja), retiro: fechaIso(v('est', 'retiro')), datos });
    });
  }
  return { filas: unicas(filas), anio, campos: [...campos] };
}

function nombrePartes(paterno: string, materno: string, apellidos: string, nombres: string) {
  if (paterno || !apellidos) return { apellido_paterno: paterno, apellido_materno: materno, nombres };
  const s = separarNombre(`${apellidos} x`);
  return { apellido_paterno: s.apellido_paterno, apellido_materno: s.nombres === 'x' ? s.apellido_materno : '', nombres };
}

/** Una línea de la lista de curso copiada de un PDF: número, RUN, apellidos y nombres, y a veces edad, fecha, comuna y «RET. fecha». */
function lineasNomina(h: HojaLeida, courses: Rec[]): { filas: FilaMatricula[]; anio: number } {
  const filas: FilaMatricula[] = [];
  let curso = { id: cursoDeTexto(h.name, courses), texto: h.name };
  let anio = 0;
  h.rows.forEach((r, n) => {
    const l = r.map(txt).filter(Boolean).join(' ');
    const m = /^(?:\d{1,3}[.)]?\s+)?(\d{1,2}\.?\d{3}\.?\d{3}\s?-?\s?[\dkK])\s+(\D{5,}?)(?=\s+\d|$)(.*)$/.exec(l);
    if (!m) {
      const id = cursoDeTexto(/(?:curso|grado|nivel)\s*:?\s*(.+)$/i.exec(l)?.[1] ?? (l.length < 40 ? l : ''), courses);
      if (id) curso = { id, texto: l };
      anio ||= Number(/\b20\d\d\b/.exec(l)?.[0] ?? 0);
      return;
    }
    const resto = m[3]!;
    const ret = /ret(?:irado|iro)?\.?\s*:?\s*(\d{1,2}[/-]\d{1,2}[/-]\d{4})/i.exec(resto)?.[1] ?? '';
    const ingreso = fechaIso(/\d{1,2}[/-]\d{1,2}[/-]\d{4}/.exec(ret ? resto.replace(ret, '') : resto)?.[0] ?? '');
    const comuna = titulo(/\d{4}\s+([\p{L} ]{4,}?)\s*(?:ret\b.*)?$/iu.exec(resto)?.[1] ?? '');
    const p = separarNombre(m[2]);
    filas.push({ n: n + 1, run: runNorm(m[1]), cursoTexto: curso.texto, courseId: curso.id, retiro: fechaIso(ret), datos: Object.fromEntries(Object.entries({ nombres: titulo(p.nombres), apellido_paterno: titulo(p.apellido_paterno), apellido_materno: titulo(p.apellido_materno), comuna, 'matricula.fecha_ingreso': ingreso }).filter(([, v]) => v)) });
  });
  return { filas, anio };
}

/** Quien cambió de curso aparece dos veces en el SIGE: vale la fila vigente (o la última retirada). */
function unicas(filas: FilaMatricula[]): FilaMatricula[] {
  const por = new Map<string, FilaMatricula>();
  for (const f of filas) {
    const k = f.run || `${clave(nombreFila(f))}|${f.courseId}`;
    const ya = por.get(k);
    if (!ya || (ya.retiro && (!f.retiro || f.retiro > ya.retiro))) por.set(k, f);
  }
  return [...por.values()];
}

export interface Cambio {
  ruta: string;
  antes: string;
  despues: string;
}
const igual = (ruta: string, a: string, b: string) => (/telefono/.test(ruta) ? a.replace(/\D/g, '').slice(-8) === b.replace(/\D/g, '').slice(-8) : /\.run$/.test(ruta) ? runNorm(a) === runNorm(b) : norm(a) === norm(b));
/** Lo que la fila cambiaría en la ficha. Un dato vacío en el archivo nunca borra el guardado. */
export function cambiosDe(s: Rec, f: FilaMatricula, soloBasicos = false): Cambio[] {
  return CAMPOS.flatMap(({ ruta, basico }) => {
    const despues = f.datos[ruta] ?? '';
    const antes = txt(leer(s, ruta));
    return despues && (basico || !soloBasicos) && !igual(ruta, antes, despues) ? [{ ruta, antes, despues }] : [];
  });
}
export const aplicarCambios = (s: Record<string, unknown>, c: Cambio[]): Record<string, unknown> => c.reduce((r, x) => poner(r, x.ruta, x.despues), s);

const mismaPersona = (s: Rec, f: FilaMatricula) => clave(nombreDe(s)) === clave(nombreFila(f)) && (!f.datos.fecha_nacimiento || !txt(s.fecha_nacimiento) || txt(s.fecha_nacimiento) === f.datos.fecha_nacimiento);

export type TipoNovedad = 'nuevo' | 'curso' | 'reingreso' | 'run' | 'datos' | 'retiro' | 'ausente';
export interface Novedad {
  key: string;
  tipo: TipoNovedad;
  s?: Rec;
  f?: FilaMatricula;
  /** Curso de destino. */
  courseId: string;
  cambios: Cambio[];
}
export interface Comparacion {
  novedades: Novedad[];
  revisar: { f: FilaMatricula; motivo: string }[];
  iguales: number;
  cursos: string[];
}
/** Se marcan solas las altas, cambios de curso y datos; un retiro siempre lo confirma la persona. */
export const MARCADA: Record<TipoNovedad, boolean> = { nuevo: true, curso: true, reingreso: false, run: false, datos: true, retiro: false, ausente: false };

export function compararNomina(filas: FilaMatricula[], students: Rec[]): Comparacion {
  const out: Comparacion = { novedades: [], revisar: [], iguales: 0, cursos: [...new Set(filas.map((f) => f.courseId).filter(Boolean))] };
  const vistos = new Set<string>();
  const add = (tipo: TipoNovedad, s: Rec | undefined, f: FilaMatricula | undefined, courseId: string, cambios: Cambio[] = []) => out.novedades.push({ key: `${tipo}:${s?.id ?? f?.run ?? ''}`, tipo, ...(s ? { s } : {}), ...(f ? { f } : {}), courseId, cambios });
  for (const f of filas) {
    const s = f.run ? students.find((x) => [x.rut_norm ?? x.rut, ...(Array.isArray(x.rutes_anteriores) ? x.rutes_anteriores : [])].some((r) => runNorm(r) === f.run)) : undefined;
    if (s) vistos.add(s.id);
    if (!f.run || !runValido(f.run)) {
      const porNombre = students.find((x) => mismaPersona(x, f));
      if (porNombre) vistos.add(porNombre.id);
      out.revisar.push({ f, motivo: f.run ? 'El dígito verificador del RUN no calza' : 'Sin RUN' });
      continue;
    }
    if (f.retiro) {
      if (s && estaActivo(s)) add('retiro', s, f, txt(s.course_id));
      else out.iguales++;
      continue;
    }
    if (!f.courseId) {
      out.revisar.push({ f, motivo: f.cursoTexto ? `Curso no reconocido: ${f.cursoTexto}` : 'Sin curso' });
      continue;
    }
    if (!s) {
      const otro = students.find((x) => !vistos.has(x.id) && mismaPersona(x, f));
      if (otro) {
        vistos.add(otro.id);
        add('run', otro, f, f.courseId, cambiosDe(otro, f, true));
      } else add('nuevo', undefined, f, f.courseId);
      continue;
    }
    const cambios = cambiosDe(s, f, true);
    if (!estaActivo(s)) add('reingreso', s, f, f.courseId, cambios);
    else if (txt(s.course_id) !== f.courseId) add('curso', s, f, f.courseId, cambios);
    else if (cambios.length) add('datos', s, f, f.courseId, cambios);
    else out.iguales++;
  }
  // Solo se echa de menos a quienes son de un curso que el archivo trae.
  for (const s of students) if (estaActivo(s) && !vistos.has(s.id) && out.cursos.includes(txt(s.course_id))) add('ausente', s, undefined, txt(s.course_id));
  return out;
}

export function fichaNueva(f: FilaMatricula, courseId: string): Record<string, unknown> {
  const base: Record<string, unknown> = { rut: runFormato(f.run), rut_norm: runNorm(f.run), course_id: courseId, status: 'activo', matricula: { estado: 'Matriculado' } };
  return Object.entries(f.datos).reduce((r, [ruta, v]) => poner(r, ruta, v), base);
}
export const retirar = (s: Rec, fecha: string, motivo: string): Record<string, unknown> => ({ ...contenido(s), status: 'retirado', matricula: { ...obj(s.matricula), estado: 'Retirado', fecha_retiro: fecha, motivo_retiro: motivo } });

/**
 * Operaciones de lo confirmado: siempre sobre el registro completo, así el paso de curso (`promoted_year`, `paso_curso`) y
 * el historial quedan como estaban.
 */
export function opsNomina(elegidas: Novedad[], hoy: string, newId: (p: string) => string): MutateOp[] {
  return elegidas.map(({ tipo, s, f, courseId, cambios }): MutateOp => {
    if (!s) return { table: 'students', op: 'upsert', id: newId('stu_'), expectedRev: 0, data: fichaNueva(f!, courseId) };
    let data = aplicarCambios(contenido(s), cambios);
    if (tipo === 'retiro' || tipo === 'ausente') data = retirar(s, f?.retiro || hoy, f ? 'Retiro registrado en el SIGE' : 'No figura en la nómina cargada');
    else data.course_id = courseId;
    if (tipo === 'reingreso') {
      const { fecha_retiro: _f, motivo_retiro: _m, ...mat } = obj(data.matricula);
      data = { ...data, status: 'activo', matricula: { ...mat, estado: 'Matriculado' } };
    }
    if (tipo === 'run') data = { ...data, status: 'activo', rut: runFormato(f!.run), rut_norm: runNorm(f!.run), rutes_anteriores: [...new Set([...(Array.isArray(s.rutes_anteriores) ? (s.rutes_anteriores as string[]) : []), txt(s.rut)])].filter(Boolean) };
    return { table: 'students', op: 'upsert', id: s.id, expectedRev: s.rev, data };
  });
}

/** Devuelve cada ficha a como estaba; las creadas en la carga se eliminan. */
export function opsDeshacer(ops: MutateOp[], antes: Map<string, Rec>, res: MutateResultItem[]): MutateOp[] {
  const rev = new Map(res.map((r) => [r.id, r.rev]));
  return ops.flatMap((o): MutateOp[] => {
    const previo = antes.get(o.id);
    const expectedRev = rev.get(o.id);
    if (!expectedRev) return [];
    return [previo ? { table: o.table, op: 'upsert', id: o.id, expectedRev, data: contenido(previo) } : { table: o.table, op: 'delete', id: o.id, expectedRev }];
  });
}

/** Fichas de matrícula: solo datos, nunca el curso; quien no existe puede crearse como «ficha sin curso». */
export function compararMatricula(filas: FilaMatricula[], students: Rec[]): { cambios: { s: Rec; f: FilaMatricula; cambios: Cambio[]; modo: string }[]; sinFicha: FilaMatricula[]; iguales: number } {
  const out: ReturnType<typeof compararMatricula> = { cambios: [], sinFicha: [], iguales: 0 };
  for (const f of filas) {
    const m = emparejar({ run: f.run, nombre: nombreFila(f) }, students, f.courseId);
    const s = students.find((x) => x.id === m.id);
    if (!s) out.sinFicha.push(f);
    else {
      const cambios = cambiosDe(s, f);
      if (cambios.length) out.cambios.push({ s, f, cambios, modo: m.modo });
      else out.iguales++;
    }
  }
  return out;
}

// ---------- Notas ----------

export type RolNota = 'asignatura' | 'parcial' | 'final' | 'promedio' | 'ignorar';
export const ROL_NOTA: Record<RolNota, string> = { asignatura: 'Promedio de una asignatura', parcial: 'Nota parcial', final: 'Promedio de la asignatura', promedio: 'Promedio general', ignorar: 'No usar' };
export interface BloqueNotas {
  hoja: string;
  incluir: boolean;
  courseId: string;
  periodo: 'S1' | 'S2' | 'FINAL';
  /** Con notas parciales, la hoja es de una sola asignatura. */
  asignatura: string;
  columnas: { i: number; nombre: string; rol: RolNota }[];
  filas: { nombre: string; run: string; celdas: Celda[]; student_id: string; modo: string }[];
}
export const PERIODO_NOTA: Record<BloqueNotas['periodo'], string> = { S1: '1° semestre', S2: '2° semestre', FINAL: 'Final del año' };

/** «6,5», 65 o «MB» → '6.5' / 'MB'; vacío si no es una nota chilena. */
export function nota(v: unknown): string {
  const t = txt(v).toUpperCase();
  if (/^(?:MB|B|S|I|EX)$/.test(t)) return t;
  const n = numero(v);
  if (n === null) return '';
  const x = n >= 10 && n <= 70 ? n / 10 : n;
  return x >= 1 && x <= 7 ? (Math.round(x * 10) / 10).toFixed(1) : '';
}

/**
 * Informe de calificaciones copiado de un PDF: por cada RUN, una línea por asignatura terminada en sus notas. Se ordena como
 * una tabla (estudiantes × asignaturas) con la última nota de cada línea, que es el promedio.
 */
export function informeATabla(hoja: HojaLeida): HojaLeida | null {
  const est: { run: string; v: Map<string, string> }[] = [];
  const asignaturas: string[] = [];
  const antes: string[] = [];
  for (const r of hoja.rows) {
    const l = r.map(txt).filter(Boolean).join(' ');
    const run = /(?:r\.?\s?u\.?\s?[nt]\.?|run|rut)\s*:?\s*(\d{1,2}\.?\d{3}\.?\d{3}\s?-\s?[\dkK])/i.exec(l)?.[1];
    if (run) {
      if (est.at(-1)?.run !== runNorm(run)) est.push({ run: runNorm(run), v: new Map() });
      continue;
    }
    const m = /^(\p{L}[\p{L}\d ,.:()/-]*?\p{L}[):.]*)\s+((?:(?:\d[.,]\d|\d{2}|MB|B|S|I|EX|--?)\s*)+)$/u.exec(l);
    const valor = m?.[2]!.trim().split(/\s+/).filter((x) => nota(x)).at(-1);
    if (!m || !valor || !est.length) {
      if (!est.length) antes.push(l);
      continue;
    }
    if (/asistencia|a[nñ]o|p[aá]gina/i.test(m[1]!)) continue;
    const nombre = /promedio (?:general|final)/i.test(m[1]!) ? 'Promedio general' : m[1]!.replace(/[:.]+$/, '');
    if (!asignaturas.includes(nombre)) asignaturas.push(nombre);
    est.at(-1)!.v.set(nombre, valor);
  }
  const con = est.filter((e) => e.v.size);
  return con.length ? { name: hoja.name, rows: [...antes.map((l) => [l]), ['RUN', ...asignaturas], ...con.map((e) => [e.run, ...asignaturas.map((a) => e.v.get(a) ?? '')])] } : null;
}

export function leerNotas(entrada: HojaLeida, courses: Rec[], students: Rec[], archivo = ''): BloqueNotas | null {
  const hoja = informeATabla(entrada) ?? entrada;
  const h = filaEncabezado(hoja.rows, [COL_NOMBRE, COL_RUN], 1);
  if (h < 0) return null;
  const cab = hoja.rows[h]!.map(txt);
  const cuerpo = hoja.rows.slice(h + 1);
  const arriba = [hoja.name, archivo, ...hoja.rows.slice(0, h).map((r) => r.map(txt).filter(Boolean).join(' '))];
  const courseId = arriba.flatMap((t) => [/curso\s*:?\s*(.+)/i.exec(t)?.[1] ?? '', t]).map((t) => cursoDeTexto(t, courses)).find(Boolean) ?? '';
  const k = clave(arriba.join(' '));
  const periodo = /(?:segundo|2o?|ii) semestre|\bs2\b/.test(k) ? 'S2' : /anual|\bfinal\b/.test(k) ? 'FINAL' : 'S1';
  const at = (re: RegExp) => cab.findIndex((c) => re.test(clave(c)));
  const [iRun, iDv, iNom] = [at(COL_RUN), at(COL_DV), at(COL_NOMBRE)];
  const apellidos = cab.flatMap((c, i) => (/^apellidos?\b/.test(clave(c)) && i !== iNom ? [i] : []));
  const columnas = cab.flatMap((nombre, i): BloqueNotas['columnas'] => {
    if (!nombre || [iRun, iDv, iNom, ...apellidos].includes(i)) return [];
    const c = clave(nombre);
    const datos = cuerpo.map((r) => r[i]).filter((v) => txt(v) !== '');
    const sirve = datos.length > 0 && datos.filter((v) => nota(v)).length >= datos.length / 2;
    const rol: RolNota = !sirve || /^(?:n|no|nro|numero|lista|asistencia|porcentaje|situacion|curso|edad|dias)\b(?! ?\d)/.test(c) ? 'ignorar' : /^(?:n|nota|e|ev|eval|evaluacion|c)? ?\d{1,2}$/.test(c) ? 'parcial' : /^(?:promedio general|prom general|pg|prom gral|promedio gral|general)$/.test(c) ? 'promedio' : /^(?:promedio|prom|final|nota final|pf|promedio final)$/.test(c) ? 'final' : 'asignatura';
    return [{ i, nombre, rol }];
  });
  const parciales = columnas.some((c) => c.rol === 'parcial');
  // «Promedio» junto a varias asignaturas es el general; junto a notas parciales, el de la asignatura.
  for (const c of columnas) if (!parciales && c.rol === 'final') c.rol = 'promedio';
  if (!columnas.some((c) => c.rol !== 'ignorar')) return null;
  const filas = cuerpo.flatMap((r) => {
    const run = iRun < 0 ? '' : runNorm(iDv >= 0 && !/-/.test(txt(r[iRun])) ? `${txt(r[iRun])}${txt(r[iDv])}` : txt(r[iRun]));
    const nombre = [...apellidos, iNom].filter((i) => i >= 0).map((i) => txt(r[i])).filter(Boolean).join(' ');
    if ((!run && nombre.split(' ').length < 2) || /^(?:promedio|total|maxim|minim)/.test(clave(nombre))) return [];
    const m = emparejar({ run, nombre }, students, courseId);
    return [{ nombre, run, celdas: r, student_id: m.id, modo: m.modo }];
  });
  const asignatura = parciales ? titulo(/asignatura\s*:?\s*([^|]+)/i.exec(arriba.join(' | '))?.[1]?.trim() ?? (cursoDeTexto(hoja.name, courses) ? '' : hoja.name)) : '';
  return filas.length ? { hoja: hoja.name, incluir: true, courseId, periodo, asignatura, columnas, filas } : null;
}

export function pendientesNotas(b: BloqueNotas): string[] {
  const out: string[] = [];
  if (!b.courseId) out.push('Elija el curso');
  if (b.columnas.some((c) => c.rol === 'parcial' || c.rol === 'final') && !b.asignatura.trim()) out.push('Escriba la asignatura');
  if (!b.columnas.some((c) => c.rol !== 'ignorar')) out.push('No hay columnas de notas');
  const ids = b.filas.map((f) => f.student_id).filter(Boolean);
  if (!ids.length) out.push('Ninguna fila tiene estudiante');
  if (new Set(ids).size < ids.length) out.push('Hay un estudiante en dos filas');
  return out;
}

interface Asignatura {
  nombre: string;
  notas: string[];
  final: string;
}
/** Celdas escritas que no son una nota válida. */
export const notasInvalidas = (b: BloqueNotas): number => b.filas.flatMap((f) => b.columnas.filter((c) => c.rol !== 'ignorar').map((c) => f.celdas[c.i])).filter((v) => txt(v) && !nota(v)).length;

/**
 * Registros `grades` para `admin.importBatch`: une lo leído con lo guardado. Solo cambian las asignaturas del archivo y una
 * celda vacía no borra. `cambian` cuenta a quienes ya tenían ese período.
 */
export function registrosNotas(bloques: BloqueNotas[], grades: Rec[], fuente: string): { records: Record<string, unknown>[]; nuevos: number; cambian: number } {
  const por = new Map<string, Record<string, unknown>>();
  let nuevos = 0;
  let cambian = 0;
  for (const b of bloques) {
    for (const f of b.filas) {
      if (!f.student_id) continue;
      const de = (rol: RolNota) => b.columnas.filter((c) => c.rol === rol).map((c) => ({ nombre: c.nombre, v: nota(f.celdas[c.i]) }));
      const parciales = de('parcial').map((x) => x.v).filter(Boolean);
      const final = de('final')[0]?.v ?? '';
      const leidas: Asignatura[] = [...de('asignatura').filter((x) => x.v).map((x) => ({ nombre: titulo(x.nombre), notas: [], final: x.v })), ...(parciales.length || final ? [{ nombre: b.asignatura.trim(), notas: parciales, final }] : [])];
      const general = de('promedio')[0]?.v.replace('.', ',') ?? '';
      if (!leidas.length && !general) continue;
      const k = `${f.student_id}|${b.periodo}`;
      const cur = grades.find((g) => g.student_id === f.student_id && g.period === b.periodo);
      if (!por.has(k)) cur ? cambian++ : nuevos++;
      const base = por.get(k) ?? (cur ? { id: cur.id, ...contenido(cur) } : { id: `grd_${f.student_id}_${b.periodo}`, student_id: f.student_id, course_id: b.courseId, period: b.periodo, promedio_general: '', asignaturas: [] });
      const lista = (Array.isArray(base.asignaturas) ? (base.asignaturas as Asignatura[]) : []).map((a) => {
        const n = leidas.find((x) => clave(x.nombre) === clave(a.nombre));
        return n ? { ...a, notas: n.notas.length ? n.notas : a.notas, final: n.final || a.final } : a;
      });
      const faltan = leidas.filter((x) => !lista.some((a) => clave(a.nombre) === clave(x.nombre)));
      por.set(k, { ...base, asignaturas: [...lista, ...faltan], ...(general ? { promedio_general: general } : {}), updated_source: fuente });
    }
  }
  return { records: [...por.values()], nuevos, cambian };
}

// ---------- Funcionarios ----------

export interface Funcionario {
  key: string;
  email: string;
  nombres: string;
  apellidos: string;
  cargo: string;
  estamento: string;
  role: string;
  u?: Rec;
  cambios: Cambio[];
  problema: string;
}
/** Perfil sugerido por el cargo; nunca Administración. Si no es claro, lo elige la persona. */
export function perfilSugerido(cargo: string): string {
  const k = clave(cargo);
  return /diferencial|\bpie\b|psicopedagog|fonoaudiolog|terapeuta/.test(k) ? 'pie' : /convivencia|psicosocial|trabajador/.test(k) ? 'convivencia' : /enfermer|tens|primeros auxilios/.test(k) ? 'asistente_enfermeria' : /paradocente|inspector/.test(k) ? 'paradocente' : /director|utp|jefe tecnic|jefatura tecnic|coordinador/.test(k) ? 'directivo_utp' : /docente|profesor|educadora/.test(k) ? 'docente' : '';
}
const CAMPO_USER: { ruta: 'email' | 'nombres' | 'apellidos' | 'cargo' | 'estamento'; label: string }[] = [
  { ruta: 'email', label: 'Correo' },
  { ruta: 'nombres', label: 'Nombres' },
  { ruta: 'apellidos', label: 'Apellidos' },
  { ruta: 'cargo', label: 'Cargo' },
  { ruta: 'estamento', label: 'Estamento' },
];
export const campoUsuario = (ruta: string): string => CAMPO_USER.find((c) => c.ruta === ruta)?.label ?? ruta;

export function leerFuncionarios(hojas: HojaLeida[], users: Rec[], dominio: string): Funcionario[] {
  const out: Funcionario[] = [];
  for (const h of hojas) {
    const cab = h.rows.slice(0, 40).findIndex((r) => r.some((c) => /correo|e ?mail/.test(clave(c))) && r.some((c) => /nombre|funcionari|apellido|docente/.test(clave(c))));
    if (cab < 0) continue;
    const t = h.rows[cab]!.map(clave);
    const col = (re: RegExp) => t.findIndex((c) => re.test(c));
    const iMail = [col(/correo.*institucional|e ?mail.*institucional/), col(/correo|e ?mail/)].find((i) => i >= 0)!;
    const iPat = col(/paterno/);
    const iMat = col(/materno/);
    const iAp = col(/^apellidos?$/);
    const iNom = col(/^nombres?$/);
    const iFull = col(/nombre completo|apellidos? y nombres?|nombres? y apellidos?|funcionari|^docente$/);
    const iCargo = col(/^(?:cargo|funcion(?:es)?\b)/);
    const iEst = col(/^estamento/);
    for (const [n, r] of h.rows.slice(cab + 1).entries()) {
      const v = (i: number) => (i < 0 ? '' : txt(r[i]));
      const email = v(iMail).toLowerCase();
      let apellidos = titulo([v(iPat), v(iMat), v(iAp)].filter(Boolean).join(' '));
      let nombres = titulo(v(iNom));
      if (!apellidos) {
        const full = v(iFull) || v(iNom);
        // «Nombre y apellido» va en ese orden; una lista sin aclarar, con los apellidos primero (como el SIGE).
        const alReves = /^nombres? y/.test(t[iFull] ?? '');
        const w = full.split(' ').filter(Boolean);
        const p = alReves ? { a: w.slice(w.length > 3 ? 2 : 1).join(' '), n: w.slice(0, w.length > 3 ? 2 : 1).join(' ') } : (({ apellido_paterno, apellido_materno, nombres: x }) => ({ a: [apellido_paterno, apellido_materno].filter(Boolean).join(' '), n: x }))(separarNombre(full));
        apellidos = titulo(p.a);
        nombres = titulo(p.n);
      }
      if (!email && !apellidos) continue;
      const palabras = (x: string) => clave(x).split(' ').filter((w) => w.length > 2).sort().join(' ');
      const porCorreo = email ? users.find((u) => txt(u.email).toLowerCase() === email) : undefined;
      const porNombre = porCorreo ? [] : users.filter((u) => palabras(`${txt(u.nombres)} ${txt(u.apellidos)}`) === palabras(`${nombres} ${apellidos}`));
      const u = porCorreo ?? (porNombre.length === 1 ? porNombre[0] : undefined);
      const f = { email, nombres, apellidos, cargo: v(iCargo), estamento: v(iEst) };
      const cambios = u ? CAMPO_USER.flatMap(({ ruta }) => (f[ruta] && norm(f[ruta]) !== norm(u[ruta]) && !(ruta !== 'email' && palabras(f[ruta]) === palabras(txt(u[ruta]))) ? [{ ruta, antes: txt(u[ruta]), despues: f[ruta] }] : [])) : [];
      const malo = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? (email ? 'Correo inválido' : 'Sin correo') : dominio && !email.endsWith(`@${dominio.toLowerCase()}`) ? `El correo no es @${dominio}` : '';
      const repetido = out.some((x) => (email && x.email === email) || (u && x.u?.id === u.id));
      out.push({ key: `${h.name}:${n}`, ...f, role: perfilSugerido(f.cargo), ...(u ? { u } : {}), cambios: malo ? cambios.filter((c) => c.ruta !== 'email') : cambios, problema: repetido ? 'Repetido en el archivo' : u ? '' : malo });
    }
  }
  return out;
}

export function opsFuncionarios(l: Funcionario[], newId: (p: string) => string): MutateOp[] {
  return l.map((f): MutateOp =>
    f.u
      ? { table: 'users', op: 'upsert', id: f.u.id, expectedRev: f.u.rev, data: aplicarCambios(contenido(f.u), f.cambios) }
      : { table: 'users', op: 'upsert', id: newId('usr_'), expectedRev: 0, data: { email: f.email, nombres: f.nombres, apellidos: f.apellidos, cargo: f.cargo, estamento: f.estamento, role: f.role, status: 'active', assigned_courses: [], perms: [], revoked_perms: [] } },
  );
}

// ---------- Fichas sin curso ----------

export function sinCurso(students: Rec[], courses: Rec[]): Rec[] {
  const vigentes = new Set(courses.filter((c) => c.status !== 'inactivo').map((c) => c.id));
  return students.filter((s) => estaActivo(s) && !vigentes.has(txt(s.course_id))).sort((a, b) => nombreDe(a).localeCompare(nombreDe(b), 'es'));
}

// ---------- Exportación ----------

/** CSV para Excel en español (`;` y BOM). Un texto que parece fórmula se neutraliza. */
export function aCsv(rows: Celda[][]): string {
  const celda = (v: Celda) => {
    const t = typeof v === 'number' ? String(v).replace('.', ',') : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return `\uFEFF${rows.map((r) => r.map(celda).join(';')).join('\r\n')}\r\n`;
}
const partesRun = (s: Rec): [string, string] => {
  const n = runNorm(s.rut_norm ?? s.rut);
  return n.length > 1 ? [n.slice(0, -1), n.slice(-1)] : ['', ''];
};
const chilena = (iso: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(txt(iso)) ? txt(iso).slice(0, 10).split('-').reverse().join('/') : '');
const porCurso = (students: Rec[], courses: Rec[], ids: string[]) =>
  courses
    .filter((c) => ids.includes(c.id))
    .sort(ordenCurso)
    .flatMap((c) => students.filter((s) => s.course_id === c.id).sort((a, b) => nombreDe(a).localeCompare(nombreDe(b), 'es')).map((s) => ({ c, s })));

export function exportarNomina(students: Rec[], courses: Rec[], ids: string[], anio: number, conRetirados = false): Celda[][] {
  return [
    ['Año', 'Curso', 'Run', 'Dígito Ver.', 'Género', 'Nombres', 'Apellido Paterno', 'Apellido Materno', 'Dirección', 'Comuna Residencia', 'Email', 'Teléfono', 'Fecha Nacimiento', 'Fecha Incorporación Curso', 'Fecha Retiro'],
    ...porCurso(students.filter((s) => estaActivo(s) || (conRetirados && s.status === 'retirado')), courses, ids).map(({ c, s }) => {
      const [run, dv] = partesRun(s);
      return [anio, txt(c.name), run, dv, txt(s.sexo).slice(0, 1), txt(s.nombres), txt(s.apellido_paterno), txt(s.apellido_materno), txt(s.direccion), txt(s.comuna), txt(leer(s, 'contacto.titular.email')), txt(leer(s, 'contacto.titular.telefono')), chilena(s.fecha_nacimiento), chilena(leer(s, 'matricula.fecha_ingreso')), chilena(leer(s, 'matricula.fecha_retiro'))];
    }),
  ];
}

/** Asistencia de un mes: matriz por estudiante (P, A, T, J; vacío si no se marcó) y detalle de inasistencias por fecha. */
export function exportarAsistencia(students: Rec[], courses: Rec[], ids: string[], attendance: Rec[], mes: string): { matriz: Celda[][]; detalle: Celda[][] } {
  const [y = 0, m = 0] = mes.split('-').map(Number);
  const dias = Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => String(i + 1).padStart(2, '0'));
  const por = new Map(attendance.filter((a) => txt(a.month).replace(/^(\d{4})(\d{2})$/, '$1-$2') === mes).map((a) => [txt(a.student_id), a]));
  const matriz: Celda[][] = [['Curso', 'Run', 'Dígito Ver.', 'Nombre', ...dias.map(Number), 'Ausentes', 'Justificadas', 'Atrasos']];
  const detalle: Celda[][] = [['Curso', 'Run', 'Dígito Ver.', 'Nombre', 'Fecha', 'Estado']];
  const activos = students.filter((s) => estaActivo(s) || por.has(s.id));
  for (const { c, s } of porCurso(activos, courses, ids)) {
    const a = por.get(s.id);
    const t = obj(a?.totals);
    const marca = (d: string) => txt(obj(obj(a?.days)[d]).st);
    const id: Celda[] = [txt(c.name), ...partesRun(s), nombreDe(s)];
    matriz.push([...id, ...dias.map(marca), Number(t.ausentes) || 0, Number(t.justificados) || 0, Number(t.atrasos) || 0]);
    for (const d of dias) if (['A', 'J'].includes(marca(d))) detalle.push([...id, `${d}/${mes.slice(5)}/${mes.slice(0, 4)}`, marca(d) === 'J' ? 'Ausente justificado' : 'Ausente']);
  }
  return { matriz, detalle };
}
