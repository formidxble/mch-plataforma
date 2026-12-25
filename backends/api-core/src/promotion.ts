/**
 * Paso de curso al año escolar nuevo (docs/03 §2.7), después de cerrar el anterior:
 * - `admin.promoteStudents`: vista previa (`dryRun`) y ejecución por lotes según un mapa curso → curso siguiente y las
 *   excepciones por estudiante. Se puede hacer por partes: quien queda «pendiente» se pasa otro día.
 * - `admin.correctPromotion`: cambia o deshace el paso de un estudiante.
 *
 * Cada estudiante procesado guarda `promoted_year` (no se pasa dos veces) y `paso_curso` (curso y estado de origen, para
 * poder corregir), y su `historial_cursos` recibe la situación con que terminó el año cerrado. Egresados y retirados
 * quedan sin curso: así ningún docente del curso del año nuevo recibe sus datos.
 */
import { ApiError, validation } from '../../shared/errors';
import { courseScope, isRole } from '../../shared/rbac';
import type { ActionContext, ActionDef } from '../../shared/router';
import type { SessionClaims } from '../../shared/jwt_auth';
import { ENGINE_LIMITS, type HeadlessRecord, type MutateOp } from '../../shared/sheets_engine';

export const ACCIONES = ['promueve', 'cambia', 'repite', 'egresa', 'retira', 'nuevo', 'pendiente'] as const;
/**
 * promueve = al curso siguiente del mapa · cambia = pasa a otro curso · repite = mismo curso o su paralelo ·
 * egresa · retira · nuevo = matrícula del año nuevo, ya está en su curso · pendiente = todavía sin decisión.
 */
export type Accion = (typeof ACCIONES)[number];

export interface Decision {
  accion: Accion;
  destino?: string;
}

const SITUACION: Record<Exclude<Accion, 'nuevo' | 'pendiente'>, string> = { promueve: 'promovido', cambia: 'promovido', repite: 'repitente', egresa: 'egresado', retira: 'retirado' };
const CON_DESTINO = new Set<Accion>(['promueve', 'cambia', 'repite']);
/** Destinos del mapa que no son un curso. */
const EGRESADO = 'egresado';
const POR_ESTUDIANTE = 'por_estudiante';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const inactivo = (s: HeadlessRecord) => s.status === 'retirado' || s.status === 'egresado';

export function parseDecision(raw: unknown, courses: Map<string, HeadlessRecord>, id: string): Decision {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const accion = d.accion as Accion;
  if (!ACCIONES.includes(accion)) throw validation(`Decisión inválida para ${id}`, { id });
  const destino = str(d.destino);
  if (!CON_DESTINO.has(accion)) {
    if (destino) throw validation(`La decisión «${accion}» no lleva curso de destino`, { id });
    return { accion };
  }
  if (!destino) {
    if (accion === 'repite') return { accion };
    throw validation(`Falta el curso de destino de ${id}`, { id });
  }
  assertDestino(courses, destino);
  return { accion, destino };
}

function assertDestino(courses: Map<string, HeadlessRecord>, id: string): void {
  const c = courses.get(id);
  if (!c || c.status === 'inactivo') throw validation(`El curso de destino ${id} no existe o está inactivo`, { course: id });
}

/** Registro del estudiante después de aplicar una decisión sobre su curso y estado de origen. */
export function applyDecision(s: HeadlessRecord, d: Decision, toYear: number, courses: Map<string, HeadlessRecord>): Record<string, unknown> {
  const desde = str(s.course_id);
  const estado = str(s.status) || 'activo';
  const base: Record<string, unknown> = { ...s, promoted_year: toYear, paso_curso: { anio: toYear, desde, estado, accion: d.accion } };
  if (d.accion === 'nuevo' || d.accion === 'pendiente') return base;
  const history = (Array.isArray(s.historial_cursos) ? (s.historial_cursos as Record<string, unknown>[]) : []).filter((h) => !(Number(h?.anio) === toYear - 1 && h?.curso === desde));
  base.historial_cursos = [...history, { anio: toYear - 1, curso: desde, curso_nombre: str(courses.get(desde)?.name) || desde, situacion: SITUACION[d.accion] }];
  if (d.accion === 'egresa' || d.accion === 'retira') return { ...base, course_id: '', status: SITUACION[d.accion] };
  return { ...base, course_id: d.destino || desde, status: estado === 'retirado' || estado === 'egresado' ? 'activo' : estado };
}

/** Deshace el paso: curso, estado e historial como estaban antes. */
export function undoPromotion(s: HeadlessRecord, toYear: number): HeadlessRecord {
  const paso = s.paso_curso as { anio?: number; desde?: string; estado?: string } | undefined;
  if (s.promoted_year !== toYear || paso?.anio !== toYear) throw validation(`Este estudiante no tiene un paso de curso a ${toYear} que corregir`, { id: s.id });
  const { promoted_year: _p, paso_curso: _c, ...rest } = s;
  const history = (Array.isArray(s.historial_cursos) ? (s.historial_cursos as Record<string, unknown>[]) : []).filter((h) => !(Number(h?.anio) === toYear - 1 && h?.curso === paso.desde));
  return { ...rest, course_id: str(paso.desde), status: str(paso.estado) || 'activo', historial_cursos: history } as unknown as HeadlessRecord;
}

interface Planned {
  student: HeadlessRecord;
  decision: Decision;
}

export interface PlanInput {
  students: HeadlessRecord[];
  courses: Map<string, HeadlessRecord>;
  mapping: Record<string, string>;
  exceptions: Map<string, Decision>;
  toYear: number;
}

/** Decide qué pasa con cada estudiante de los cursos incluidos en el mapa. Lo usan igual la vista previa y la ejecución. */
export function planPromotion({ students, mapping, exceptions, toYear }: PlanInput): { apply: Planned[]; pending: HeadlessRecord[] } {
  const known = new Set(students.map((s) => s.id));
  for (const id of exceptions.keys()) if (!known.has(id)) throw validation('Una excepción se refiere a un estudiante que no existe', { id });
  const apply: Planned[] = [];
  const pending: HeadlessRecord[] = [];
  for (const s of students) {
    if (s.promoted_year === toYear) continue;
    const from = str(s.course_id);
    const to = from ? mapping[from] : undefined;
    const exception = exceptions.get(s.id);
    if (to === undefined) {
      if (exception) throw validation('Una excepción se refiere a un estudiante de un curso que no está incluido', { id: s.id, course: from });
      continue;
    }
    if (inactivo(s)) {
      // Ya no estaba al cerrar el año: se registra su situación y deja el curso.
      if (exception && exception.accion !== 'pendiente') throw validation('Un estudiante retirado o egresado no se mueve de curso: reincorpórelo antes', { id: s.id });
      apply.push({ student: s, decision: { accion: s.status === 'egresado' ? 'egresa' : 'retira' } });
      continue;
    }
    const decision: Decision = exception ?? (to === EGRESADO ? { accion: 'egresa' } : to === POR_ESTUDIANTE ? { accion: 'pendiente' } : { accion: 'promueve', destino: to });
    if (decision.accion === 'pendiente') pending.push(s);
    else apply.push({ student: s, decision });
  }
  return { apply, pending };
}

function summarize(input: PlanInput, plan: ReturnType<typeof planPromotion>) {
  const moves = new Map<string, { desde: string; accion: Accion; destino: string; n: number }>();
  const result = new Map<string, { llegan: number; quedan: number }>();
  const at = (id: string) => {
    let r = result.get(id);
    if (!r) result.set(id, (r = { llegan: 0, quedan: 0 }));
    return r;
  };
  const planned = new Set<string>();
  for (const { student, decision } of plan.apply) {
    planned.add(student.id);
    const desde = str(student.course_id);
    const destino = CON_DESTINO.has(decision.accion) ? decision.destino || desde : decision.accion === 'nuevo' ? desde : '';
    const key = `${desde}|${decision.accion}|${destino}|${inactivo(student)}`;
    const m = moves.get(key) ?? { desde, accion: decision.accion, destino, n: 0, ...(inactivo(student) ? { previo: true } : {}) };
    m.n++;
    moves.set(key, m);
    if (destino) at(destino).llegan++;
  }
  let done = 0;
  for (const s of input.students) {
    if (s.promoted_year === input.toYear) done++;
    if (planned.has(s.id) || inactivo(s) || !str(s.course_id)) continue;
    // Quien ya pasó está en su curso del año nuevo; el resto sigue en el del año cerrado.
    if (s.promoted_year === input.toYear) at(str(s.course_id)).llegan++;
    else at(str(s.course_id)).quedan++;
  }
  return {
    toYear: input.toYear,
    total: plan.apply.length,
    pending: plan.pending.length,
    done,
    moves: [...moves.values()],
    /** Matrícula resultante: `llegan` = cursan el año nuevo ahí; `quedan` = siguen con el curso del año cerrado. */
    result: [...result.entries()].map(([course, r]) => ({ course, ...r })),
  };
}

function activeToYear(ctx: ActionContext): number {
  const toYear = ctx.payload.toYear;
  if (!Number.isInteger(toYear)) throw validation('toYear es obligatorio');
  if (toYear !== ctx.activeYear()) throw validation(`El paso de curso a ${String(toYear)} se hace con ${String(toYear)} como año activo: cierre antes el año anterior.`, { activeYear: ctx.activeYear() });
  return toYear as number;
}

export function promotionActions(requirePromoter: (u: SessionClaims | null) => SessionClaims): Record<string, ActionDef> {
  return {
    /**
     * `{ toYear, mapping: { crs_origen: crs_destino | "egresado" | "por_estudiante" }, exceptions?: { stu_id: { accion, destino? } }, dryRun?, expectedRev? }`.
     * La ejecución exige el `rev` de la vista previa (o del lote anterior): si la nómina cambió entre medio, responde 409.
     */
    'admin.promoteStudents': {
      handler(ctx) {
        const u = requirePromoter(ctx.user);
        const toYear = activeToYear(ctx);
        const book = ctx.openBook('DB_CORE');
        const rev = book.getMeta().tableRevs.students ?? 0; // antes de leer: lo leído incluye al menos esto
        const changes = book.sync({ sinceRev: 0, tables: ['students', 'courses'] }).changes;
        const students = changes.students?.upserts ?? [];
        const courses = new Map((changes.courses?.upserts ?? []).map((c) => [c.id, c]));

        const rawMap = ctx.payload.mapping;
        if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap) || Object.keys(rawMap).length === 0) throw validation('mapping debe ser un objeto curso → curso | "egresado" | "por_estudiante"');
        const mapping = rawMap as Record<string, string>;
        for (const [from, to] of Object.entries(mapping)) {
          if (!courses.has(from)) throw validation(`El curso de origen ${from} no existe`, { course: from });
          if (to === EGRESADO || to === POR_ESTUDIANTE) continue;
          if (typeof to !== 'string' || to === from) throw validation(`Mapa inválido en ${from}: indique otro curso, "egresado" o "por_estudiante"`, { course: from });
          assertDestino(courses, to);
        }
        const rawEx = ctx.payload.exceptions ?? {};
        if (typeof rawEx !== 'object' || Array.isArray(rawEx)) throw validation('exceptions debe ser un objeto estudiante → decisión');
        const exceptions = new Map(Object.entries(rawEx as Record<string, unknown>).map(([id, d]) => [id, parseDecision(d, courses, id)]));

        const input: PlanInput = { students, courses, mapping, exceptions, toYear };
        const plan = planPromotion(input);
        if (ctx.payload.dryRun === true) return { ok: true, data: { rev, ...summarize(input, plan) } };

        if (!Number.isInteger(ctx.payload.expectedRev)) throw validation('expectedRev es obligatorio: pida antes la vista previa (dryRun)');
        if (ctx.payload.expectedRev !== rev) throw new ApiError('CONFLICT', 'La nómina cambió desde la vista previa. Revísela de nuevo antes de continuar.', { serverRev: rev });
        const batch = plan.apply.slice(0, ENGINE_LIMITS.maxOpsPerBatch);
        if (batch.length === 0) return { ok: true, data: { promoted: 0, remaining: 0, pending: plan.pending.length, rev } };
        const ops: MutateOp[] = batch.map(({ student, decision }) => ({ table: 'students', op: 'upsert', id: student.id, expectedRev: student.rev, data: applyDecision(student, decision, toYear, courses) }));
        const res = book.mutate(ops, { userId: u.sub });
        const count = (a: Accion) => batch.filter((b) => b.decision.accion === a).length;
        ctx.audit([
          {
            user_id: u.sub,
            email: u.email,
            role: u.role,
            action: 'admin.promoteStudents',
            table: 'students',
            record_id: '',
            summary: `año=${toYear} procesados=${batch.length} ${ACCIONES.filter((a) => count(a)).map((a) => `${a}=${count(a)}`).join(' ')} quedan=${plan.apply.length - batch.length}`,
          },
        ]);
        return { ok: true, rev: res.rev, data: { promoted: batch.length, remaining: plan.apply.length - batch.length, pending: plan.pending.length, rev: res.rev } };
      },
    },

    /** `{ toYear, id, expectedRev, accion, destino? }`: vuelve al estudiante a su curso de origen y aplica la decisión correcta. */
    'admin.correctPromotion': {
      handler(ctx) {
        const u = requirePromoter(ctx.user);
        const toYear = activeToYear(ctx);
        const id = str(ctx.payload.id);
        const book = ctx.openBook('DB_CORE');
        const changes = book.sync({ sinceRev: 0, tables: ['students', 'courses'] }).changes;
        const courses = new Map((changes.courses?.upserts ?? []).map((c) => [c.id, c]));
        const s = (changes.students?.upserts ?? []).find((x) => x.id === id);
        if (!s) throw validation('El estudiante no existe', { id });
        if (!Number.isInteger(ctx.payload.expectedRev)) throw validation('expectedRev es obligatorio');
        if (ctx.payload.expectedRev !== s.rev) throw new ApiError('CONFLICT', 'El registro fue modificado por otro usuario. Actualice antes de guardar.', { id, serverRev: s.rev });
        const decision = parseDecision(ctx.payload, courses, id);
        const before = undoPromotion(s, toYear);
        if (decision.accion === 'promueve' && decision.destino === before.course_id) throw validation('Para quedar en el mismo curso use «repite»', { id });
        const data = decision.accion === 'pendiente' ? before : applyDecision(before, decision, toYear, courses);
        const res = book.mutate([{ table: 'students', op: 'upsert', id, expectedRev: s.rev, data }], { userId: u.sub });
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'admin.correctPromotion', table: 'students', record_id: id, summary: `año=${toYear} decisión=${decision.accion} rev=${res.rev}` }]);
        return { ok: true, rev: res.rev, data: { record: res.results[0]?.record ?? null } };
      },
    },
  };
}

/**
 * Al cerrar el año: guarda en cada usuario los cursos que tuvo (los propios y los del titular que reemplaza), para que
 * después pueda consultar ese año con ese mismo alcance. No toca a quien ya lo tiene guardado.
 */
export function saveCoursesOfYear(ctx: ActionContext, year: number, u: SessionClaims): void {
  const book = ctx.openBook('DB_CORE');
  for (let attempt = 0; ; attempt++) {
    const users = book.sync({ sinceRev: 0, tables: ['users'] }).changes.users?.upserts ?? [];
    const byId = new Map(users.map((x) => [x.id, x]));
    const ops: MutateOp[] = [];
    for (const x of users) {
      const saved = (x.cursos_por_anio && typeof x.cursos_por_anio === 'object' ? x.cursos_por_anio : {}) as Record<string, string[]>;
      if (saved[String(year)] || !isRole(x.role)) continue;
      const own = Array.isArray(x.assigned_courses) ? x.assigned_courses : [];
      const titular = byId.get(str(x.replaces_user_id));
      const heredados = titular?.status === 'active' && Array.isArray(titular.assigned_courses) ? titular.assigned_courses : [];
      const cursos = courseScope(x.role, [...own, ...heredados]);
      if (cursos.length) ops.push({ table: 'users', op: 'upsert', id: x.id, expectedRev: x.rev, data: { ...x, cursos_por_anio: { ...saved, [String(year)]: cursos } } });
    }
    try {
      for (let i = 0; i < ops.length; i += ENGINE_LIMITS.maxOpsPerBatch) book.mutate(ops.slice(i, i + ENGINE_LIMITS.maxOpsPerBatch), { userId: u.sub });
      return;
    } catch (err) {
      if (!(err instanceof ApiError && err.code === 'CONFLICT') || attempt >= 2) throw err;
    }
  }
}
