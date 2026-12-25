/**
 * «Simular y publicar…» (Mantenimiento → Horarios por curso), sin interfaz para poder probarla: compara lo planificado
 * del año (`staffing_sessions`, `staffing_config`, `staffing_assignments`) con el horario que usan Hoy, Semana y
 * Horarios (`schedule_blocks` del libro de ese año) y arma los cambios.
 *
 * - Un registro por docente y bloque de la jornada, con id derivado de la sesión: volver a publicar no duplica.
 * - `origen: 'mantenimiento'` distingue lo publicado de lo creado a mano; `publicado` guarda lo que se publicó, para
 *   notar si después alguien lo cambió en Horarios.
 * - Un electivo o una clase de varios cursos va una vez en el horario del docente (no una por curso: contaría doble).
 */
import { toMin } from './cobertura';
import { actividadAplica, teacherBlocks, type Actividad } from './horarioDocente';
import { ownFields } from './horarios';
import { choques, periodsOf, placedByUnit, unitRooms, type HorarioCtx } from './horariosCurso';
import { pendingUnits, summarizeCourses } from './mantenimiento';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
/** «1º MEDIO  A» y «1° Medio A» son el mismo curso; «Sala 01» y «Sala 1», no: solo se igualan mayúsculas y signos. */
const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[°º.\-_/]/g, ' ').toLowerCase().replace(/\s+/g, ' ').trim();
const slug = (v: string) => v.replace(/^st[ast]_/, '').replace(/[^A-Za-z0-9-]/g, '-');

export const ORIGEN = 'mantenimiento';
const CLASE = 'blk_plc_';
const NO_LECTIVO = 'blk_pln_';

const TIPO_BLOQUE: Record<string, string> = { NOLECT: 'no_lectivo', COLAB: 'colaborativo', COLACION: 'colacion', OTRO: 'coord' };
const TIPO_ACTIVIDAD: Record<Actividad['tipo'], string> = { consejo: 'consejo', depto: 'depto', colab: 'colaborativo', apoderados: 'apod', otro: 'coord' };
const FIELDS = ['user_id', 'day', 'start', 'end', 'type', 'course_id', 'space_id', 'subject'] as const;
const firma = (b: Record<string, unknown>) => FIELDS.map((k) => String(b[k] ?? '')).join('|');

export interface EntradaPublicar {
  ctx: HorarioCtx;
  courses: Rec[];
  spaces: Rec[];
  users: Rec[];
  /** Horario guardado en el libro del año (vacío si el libro aún no existe). */
  actuales: Rec[];
  /** Curso de la plataforma elegido a mano para un curso planificado cuyo nombre no coincide. */
  cursoManual: Record<string, string>;
  /** Incluir bloques no lectivos y reuniones de cada docente. */
  noLectivos: boolean;
  /** Reemplazar también lo publicado que después se cambió a mano en Horarios. */
  pisarCambiados: boolean;
  /** Quitar los bloques del libro que no vienen de aquí. */
  quitarManuales: boolean;
}

export interface Avisos {
  /** Docentes con horario y sin cuenta activa: sus clases quedan «por asignar». */
  sinCuenta: { nombre: string; bloques: number; motivo: string }[];
  /** Clases sin docente o de una vacante. */
  vacantes: { texto: string; bloques: number }[];
  choques: string[];
  sinUbicar: { texto: string; horas: number }[];
  /** Cursos planificados sin su par en la plataforma: sus clases no se publican. */
  sinCurso: { id: string; nombre: string }[];
  /** Cursos de la plataforma que quedan sin ninguna clase. */
  cursosVacios: string[];
  sinSala: string[];
  /** Clases de varios cursos: se ven en el horario del docente, no en el de cada curso. */
  compartidas: number;
  /** Bloques creados a mano que se cruzan con lo que se publica. */
  cruces: string[];
}

export interface PlanPublicar {
  crear: MutateOp[];
  cambiar: MutateOp[];
  quitar: MutateOp[];
  iguales: number;
  clases: number;
  noLectivos: number;
  /** Publicados que alguien cambió después en Horarios y no se tocan. */
  cambiadosAMano: number;
  /** Bloques del libro que no vienen de Mantenimiento. */
  manuales: number;
  avisos: Avisos;
}

const DIAS = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes'];
const cuando = (b: Record<string, unknown>) => `${DIAS[Number(b.day)] ?? ''} ${s(b.start)}`;

/** Curso de la plataforma que corresponde a cada curso planificado (por nombre, o el elegido a mano). */
export function parearCursos(ctx: Pick<HorarioCtx, 'plan'>, courses: Rec[], manual: Record<string, string>): Map<string, string> {
  const activos = courses.filter((c) => c.status !== 'inactivo');
  // Si hay cursos de varios años, manda el del año planificado.
  const orden = [...activos].sort((a, b) => Number(Number(a.anio) === ctx.plan.anio) - Number(Number(b.anio) === ctx.plan.anio));
  const porNombre = new Map(orden.map((c) => [norm(s(c.name)), c.id]));
  const ids = new Set(activos.map((c) => c.id));
  const out = new Map<string, string>();
  for (const c of ctx.plan.cursos) {
    const id = ids.has(manual[c.id] ?? '') ? manual[c.id] : porNombre.get(norm(c.nombre));
    if (id) out.set(c.id, id);
  }
  return out;
}

export function planPublicar(e: EntradaPublicar): PlanPublicar {
  const { ctx } = e;
  const { plan, units, sessions, teachers } = ctx;
  const cursoDe = parearCursos(ctx, e.courses, e.cursoManual);
  const salaPorNombre = new Map(e.spaces.filter((x) => !x.deleted_at).map((x) => [norm(s(x.name)), x.id]));
  const espacio = new Map(plan.espacios.map((x) => [x.id, x]));
  const teacherById = new Map(teachers.map((t) => [t.id, t]));
  const activos = new Set(e.users.filter((u) => u.status !== 'inactive').map((u) => u.id));
  const unitByKey = new Map(units.map((u) => [u.key, u]));
  const asigNombre = new Map(plan.asignaturas.map((a) => [a.id, a.nombre]));
  const nombreCurso = (id: string) => plan.cursos.find((c) => c.id === id)?.nombre ?? id;

  const desired = new Map<string, Record<string, unknown>>();
  const sinCuenta = new Map<string, Avisos['sinCuenta'][number]>();
  const vacantes = new Map<string, number>();
  const sinSala = new Set<string>();
  const usados = new Set<string>();
  const sinCurso = new Set<string>();
  let compartidas = 0;

  const sala = (id: string): string => {
    const x = espacio.get(id);
    if (!x) return '';
    const found = salaPorNombre.get(norm(x.nombre));
    if (!found) sinSala.add(x.nombre);
    return found ?? '';
  };
  /** Cuenta del docente; si no tiene (o está inactiva), la clase queda «por asignar». */
  const cuenta = (id: string, bloques: number): string => {
    const t = teacherById.get(id);
    const uid = s(t?.user_id);
    if (uid && activos.has(uid)) return uid;
    if (t && t.vacante !== true) {
      const cur = sinCuenta.get(id) ?? { nombre: s(t.nombre) || id, bloques: 0, motivo: uid ? 'su cuenta está inactiva o ya no existe' : 'sin cuenta vinculada' };
      cur.bloques += bloques;
      sinCuenta.set(id, cur);
    }
    return '';
  };

  for (const x of sessions) {
    const u = unitByKey.get(x.unidad);
    const per = periodsOf(plan, plan.cursos.find((c) => c.id === u?.cursos[0]));
    if (!u || !per[x.p]) continue;
    for (const m of u.miembros) {
      const cursos = arr(m.cursos);
      const varios = cursos.length > 1;
      const curso = varios ? '' : (cursoDe.get(cursos[0] ?? '') ?? '');
      if (!varios && !curso) {
        sinCurso.add(cursos[0] ?? '');
        continue;
      }
      for (const c of cursos) usados.add(cursoDe.get(c) ?? '');
      const tid = s(m.docente_id);
      const largo = Math.min(x.len, per.length - x.p);
      const user_id = tid ? cuenta(tid, largo) : '';
      const asignatura = s(m.nombre) || asigNombre.get(s(m.asignatura)) || s(m.asignatura);
      // «3° Medio y 4° Medio Electivo 1 · Física»: con esta forma Hoy reconoce el electivo que se cubre.
      const niveles = varios ? [...new Set(cursos.map((c) => nombreCurso(c).replace(/\s+[A-Z]$/, '')))].join(' y ') : '';
      const subject = varios ? `${niveles}${u.franja ? ` ${u.franja}` : ''} · ${asignatura}` : u.franja ? `${u.franja} · ${asignatura}` : asignatura;
      if (varios) compartidas += largo;
      const t = teacherById.get(tid);
      if (!tid || t?.vacante === true) {
        const texto = `${asignatura} · ${summarizeCourses(cursos, plan.cursos)}${t ? ` (${s(t.nombre) || 'vacante'})` : ''}`;
        vacantes.set(texto, (vacantes.get(texto) ?? 0) + largo);
      }
      const space_id = sala(unitRooms({ ...u, miembros: [m], cursos }, plan)[0] ?? '');
      for (let k = 0; k < largo; k++) {
        const [start, end] = per[x.p + k]!;
        desired.set(`${CLASE}${slug(x.id)}_${slug(m.id)}_${k}`, { user_id, day: x.dia + 1, start, end, type: 'clase', course_id: curso, space_id, subject });
      }
    }
  }
  const clases = desired.size;

  if (e.noLectivos)
    for (const t of teachers) {
      if (t.vacante === true) continue;
      const propios = teacherBlocks(t).map((b) => ({ id: `${slug(t.id)}_${slug(b.id)}`, dia: b.dia, ini: b.ini, fin: b.fin, type: TIPO_BLOQUE[b.tipo] ?? 'coord', subject: b.titulo, space_id: b.sala ? sala(b.sala) : '' }));
      const reuniones = ctx.actividades
        .filter((a) => actividadAplica(a, t))
        .flatMap((a) => a.dias.map((dia) => ({ id: `${slug(t.id)}_${slug(a.id)}_${dia}`, dia, ini: a.ini, fin: a.fin, type: /lineal/i.test(a.titulo) ? 'lineal' : TIPO_ACTIVIDAD[a.tipo], subject: a.titulo, space_id: '' })));
      const todos = [...propios, ...reuniones].filter((b) => toMin(b.ini) < toMin(b.fin));
      if (!todos.length) continue;
      const user_id = cuenta(t.id, todos.length);
      // Sin cuenta no hay a quién mostrárselo: a diferencia de una clase, no le falta a ningún curso.
      if (user_id) for (const b of todos) desired.set(`${NO_LECTIVO}${b.id}`, { user_id, day: b.dia + 1, start: b.ini, end: b.fin, type: b.type, course_id: '', space_id: b.space_id, subject: b.subject });
    }

  const out: PlanPublicar = { crear: [], cambiar: [], quitar: [], iguales: 0, clases, noLectivos: desired.size - clases, cambiadosAMano: 0, manuales: 0, avisos: { sinCuenta: [], vacantes: [], choques: [], sinUbicar: [], sinCurso: [], cursosVacios: [], sinSala: [], compartidas, cruces: [] } };
  const actual = new Map(e.actuales.map((b) => [b.id, b]));
  const editado = (b: Rec) => firma(b) !== s(b.publicado);
  const quedan: Rec[] = [];
  for (const [id, d] of desired) {
    const cur = actual.get(id);
    const data = { ...d, origen: ORIGEN, publicado: firma(d) };
    if (!cur) out.crear.push({ table: 'schedule_blocks', op: 'upsert', id, expectedRev: 0, data });
    else if (firma(cur) === firma(d) && s(cur.publicado) === firma(d)) out.iguales++;
    else if (firma(cur) !== firma(d) && editado(cur) && !e.pisarCambiados) out.cambiadosAMano++;
    else out.cambiar.push({ table: 'schedule_blocks', op: 'upsert', id, expectedRev: cur.rev, data: { ...ownFields(cur), ...data } });
  }
  for (const b of e.actuales) {
    if (desired.has(b.id)) continue;
    const quitar: MutateOp = { table: 'schedule_blocks', op: 'delete', id: b.id, expectedRev: b.rev };
    if (b.origen === ORIGEN) {
      // Con «no lectivos» apagado, los ya publicados quedan como están.
      if (b.id.startsWith(NO_LECTIVO) && !e.noLectivos) continue;
      if (editado(b) && !e.pisarCambiados) out.cambiadosAMano++;
      else out.quitar.push(quitar);
    } else {
      out.manuales++;
      if (e.quitarManuales) out.quitar.push(quitar);
      else quedan.push(b);
    }
  }

  const cruzan = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    Number(a.day) === Number(b.day) && toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end) && ((!!a.user_id && a.user_id === b.user_id) || (!!a.course_id && a.course_id === b.course_id && a.type === 'clase' && b.type === 'clase'));
  const publicados = [...desired.values()];
  out.avisos.cruces = quedan.filter((m) => publicados.some((d) => cruzan(m, d))).map((m) => `${cuando(m)} · ${s(m.subject) || s(m.type)}`);
  out.avisos.sinCuenta = [...sinCuenta.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  out.avisos.vacantes = [...vacantes].map(([texto, bloques]) => ({ texto, bloques }));
  const label = (key: string) => {
    const u = unitByKey.get(key);
    return u ? `${u.etiqueta} · ${summarizeCourses(u.cursos, plan.cursos)}` : key;
  };
  out.avisos.choques = [...choques(ctx)].map(([id, motivo]) => `${label(sessions.find((x) => x.id === id)?.unidad ?? '')}: ${motivo}`);
  out.avisos.sinUbicar = pendingUnits(units, placedByUnit(sessions))
    .filter((x) => x.unit.horas > x.ubicadas)
    .map((x) => ({ texto: label(x.unit.key), horas: x.unit.horas - x.ubicadas }));
  out.avisos.sinCurso = [...sinCurso].map((id) => ({ id, nombre: nombreCurso(id) }));
  out.avisos.cursosVacios = e.courses.filter((c) => c.status !== 'inactivo' && !usados.has(c.id) && ![...sinCurso].some((x) => cursoDe.get(x) === c.id)).map((c) => s(c.name) || c.id);
  out.avisos.sinSala = [...sinSala].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  return out;
}
