/** Paso de curso al año nuevo: mapa, excepciones, historial, lotes, reanudación y corrección (docs/03 §2.7). */
import { beforeEach, describe, expect, it } from 'vitest';
import { coreService } from '../../backends/api-core/src/service';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, FakeMail, TEST_SECRET, type SimEnv } from './simulator';

let env: SimEnv;
const session = (sub: string, role: Role, courses: string[] = []): SessionInput => ({ sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0 });
const ADMIN = session('usr_admin', 'admin');

function post(action: string, payload: Record<string, unknown> = {}, user = ADMIN) {
  const cfg = coreService({ tokenInfo: () => ({ fetch: () => ({}) as never }), drive: () => env.drive, mail: () => new FakeMail() });
  const router = createRouter({ service: 'API_CORE', version: 'prueba', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...cfg });
  return router.handlePost(JSON.stringify({ action, token: signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload }));
}
const data = <T = Record<string, unknown>>(r: unknown) => (r as ApiSuccess).data as T;
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
const book = () => new HeadlessBook(env.schema.books.DB_CORE!, env.props.get('DB_CORE_ID')!, env, env.schema.engine);
const seed = (table: string, records: Record<string, unknown>[]) => book().mutate(records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });
const stu = (id: string) => book().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts.find((s) => s.id === id)! as HeadlessRecord;

interface Preview {
  rev: number;
  total: number;
  pending: number;
  done: number;
  moves: { desde: string; accion: string; destino: string; n: number; previo?: boolean }[];
  result: { course: string; llegan: number; quedan: number }[];
}
const MAPA = { crs_k: 'por_estudiante', crs_1a: 'crs_2a', crs_2a: 'crs_4m', crs_4m: 'egresado' };
const EXCEPCIONES = { stu_repite: { accion: 'repite' }, stu_cambia: { accion: 'cambia', destino: 'crs_2b' }, stu_retira: { accion: 'retira' }, stu_nuevo: { accion: 'nuevo' }, stu_duda: { accion: 'pendiente' } };
const plan = (extra: Record<string, unknown> = {}) => ({ toYear: 2027, mapping: MAPA, exceptions: EXCEPCIONES, ...extra });
const preview = (p = plan()) => data<Preview>(post('admin.promoteStudents', { ...p, dryRun: true }));
const run = (p = plan(), rev = preview(p).rev) => post('admin.promoteStudents', { ...p, expectedRev: rev });

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE', 2026);
  bootstrapService(env, 'API_CORE', 2027);
  env.props.set('ACTIVE_YEAR', '2027');
  seed('courses', [
    { id: 'crs_k', name: 'Kínder', orden: 1, status: 'activo' },
    { id: 'crs_1a', name: '1° Básico A', orden: 2, status: 'activo' },
    { id: 'crs_2a', name: '2° Básico A', orden: 3, status: 'activo' },
    { id: 'crs_2b', name: '2° Básico B', orden: 4, status: 'activo' },
    { id: 'crs_4m', name: '4° Medio A', orden: 5, status: 'activo' },
    { id: 'crs_viejo', name: 'Curso cerrado', orden: 6, status: 'inactivo' },
  ]);
  const s = (id: string, course_id: string, status = 'activo', extra = {}) => ({ id, course_id, status, nombres: id, ...extra });
  seed('students', [
    s('stu_k', 'crs_k'),
    s('stu_uno', 'crs_1a', 'activo', { historial_cursos: [{ anio: 2025, curso: 'crs_k', situacion: 'promovido' }] }),
    s('stu_repite', 'crs_1a'),
    s('stu_cambia', 'crs_1a'),
    s('stu_retira', 'crs_1a'),
    s('stu_nuevo', 'crs_1a'),
    s('stu_duda', 'crs_1a'),
    s('stu_exretirado', 'crs_1a', 'retirado'),
    s('stu_dos', 'crs_2a'),
    s('stu_egresa', 'crs_4m'),
  ]);
});

describe('admin.promoteStudents', () => {
  it('la vista previa cuenta por origen y destino sin escribir nada', () => {
    const rev = book().getMeta().globalRev;
    const p = preview();
    expect(p).toMatchObject({ total: 8, pending: 2, done: 0 });
    expect(p.moves).toEqual(
      expect.arrayContaining([
        { desde: 'crs_1a', accion: 'promueve', destino: 'crs_2a', n: 1 },
        { desde: 'crs_1a', accion: 'repite', destino: 'crs_1a', n: 1 },
        { desde: 'crs_1a', accion: 'cambia', destino: 'crs_2b', n: 1 },
        { desde: 'crs_1a', accion: 'retira', destino: '', n: 1 },
        { desde: 'crs_1a', accion: 'retira', destino: '', n: 1, previo: true },
        { desde: 'crs_1a', accion: 'nuevo', destino: 'crs_1a', n: 1 },
        { desde: 'crs_4m', accion: 'egresa', destino: '', n: 1 },
      ]),
    );
    // 1°A: llegan el repitente y el nuevo; queda quien no tiene decisión.
    expect(p.result.find((r) => r.course === 'crs_1a')).toEqual({ course: 'crs_1a', llegan: 2, quedan: 1 });
    expect(p.result.find((r) => r.course === 'crs_2a')).toEqual({ course: 'crs_2a', llegan: 1, quedan: 0 });
    expect(book().getMeta().globalRev).toBe(rev);
  });

  it('guarda curso, estado e historial según la situación de cada estudiante', () => {
    expect(data(run())).toMatchObject({ promoted: 8, remaining: 0, pending: 2 });
    const fin = (curso: string, curso_nombre: string, situacion: string) => ({ anio: 2026, curso, curso_nombre, situacion });
    expect(stu('stu_uno')).toMatchObject({ course_id: 'crs_2a', status: 'activo', promoted_year: 2027 });
    expect(stu('stu_uno').historial_cursos).toEqual([{ anio: 2025, curso: 'crs_k', situacion: 'promovido' }, fin('crs_1a', '1° Básico A', 'promovido')]);
    expect(stu('stu_repite')).toMatchObject({ course_id: 'crs_1a', status: 'activo', historial_cursos: [fin('crs_1a', '1° Básico A', 'repitente')] });
    expect(stu('stu_cambia')).toMatchObject({ course_id: 'crs_2b', historial_cursos: [fin('crs_1a', '1° Básico A', 'promovido')] });
    expect(stu('stu_retira')).toMatchObject({ course_id: '', status: 'retirado', historial_cursos: [fin('crs_1a', '1° Básico A', 'retirado')] });
    expect(stu('stu_exretirado')).toMatchObject({ course_id: '', status: 'retirado', historial_cursos: [fin('crs_1a', '1° Básico A', 'retirado')] });
    expect(stu('stu_egresa')).toMatchObject({ course_id: '', status: 'egresado', historial_cursos: [fin('crs_4m', '4° Medio A', 'egresado')] });
    expect(stu('stu_nuevo')).toMatchObject({ course_id: 'crs_1a', promoted_year: 2027 });
    expect(stu('stu_nuevo').historial_cursos).toBeUndefined();
    for (const id of ['stu_duda', 'stu_k']) expect(stu(id).promoted_year).toBeUndefined();
  });

  it('repetir no pasa a nadie dos veces, y lo pendiente se resuelve días después', () => {
    run();
    const antes = book().getMeta().globalRev;
    expect(data(run())).toMatchObject({ promoted: 0, remaining: 0, pending: 2 });
    expect(book().getMeta().globalRev).toBe(antes);
    env.clock.t += 20 * 86_400_000;
    const p = plan({ mapping: { crs_1a: 'crs_2a' }, exceptions: { stu_duda: { accion: 'repite', destino: 'crs_1a' } } });
    expect(data(run(p))).toMatchObject({ promoted: 1 });
    expect(stu('stu_duda')).toMatchObject({ course_id: 'crs_1a', promoted_year: 2027 });
    expect(stu('stu_uno').course_id).toBe('crs_2a');
  });

  it('por lotes de 500, encadenando el rev; si la nómina cambia entre medio responde 409', () => {
    for (let i = 0; i < 2; i++) seed('students', Array.from({ length: 400 }, (_, j) => ({ id: `stu_l${i}_${j}`, course_id: 'crs_2a', status: 'activo' })));
    const p = plan({ mapping: { crs_2a: 'crs_4m' }, exceptions: {} });
    const uno = data<{ promoted: number; remaining: number; rev: number }>(run(p));
    expect(uno).toMatchObject({ promoted: 500, remaining: 301 });
    seed('students', [{ id: 'stu_llega', course_id: 'crs_2a', status: 'activo' }]);
    expect(code(run(p, uno.rev))).toBe('CONFLICT');
    expect(preview(p)).toMatchObject({ total: 302, done: 500 });
    expect(data(run(p))).toMatchObject({ promoted: 302, remaining: 0 });
    expect(code(post('admin.promoteStudents', p))).toBe('VALIDATION_ERROR');
  });

  it('valida año activo, cursos, excepciones y permiso', () => {
    const malo = (p: Record<string, unknown>) => code(post('admin.promoteStudents', { ...plan(), ...p, dryRun: true }));
    expect(malo({ toYear: 2028 })).toBe('VALIDATION_ERROR');
    expect(malo({ toYear: 2026 })).toBe('VALIDATION_ERROR');
    expect(malo({ mapping: {} })).toBe('VALIDATION_ERROR');
    expect(malo({ mapping: { crs_1a: 'crs_1a' } })).toBe('VALIDATION_ERROR');
    expect(malo({ mapping: { crs_1a: 'crs_nada' } })).toBe('VALIDATION_ERROR');
    expect(malo({ mapping: { crs_1a: 'crs_viejo' } })).toBe('VALIDATION_ERROR');
    expect(malo({ mapping: { crs_nada: 'crs_2a' } })).toBe('VALIDATION_ERROR');
    expect(malo({ exceptions: { stu_uno: { accion: 'cambia' } } })).toBe('VALIDATION_ERROR');
    expect(malo({ exceptions: { stu_uno: { accion: 'vuela' } } })).toBe('VALIDATION_ERROR');
    expect(malo({ exceptions: { stu_nadie: { accion: 'repite' } } })).toBe('VALIDATION_ERROR');
    expect(malo({ exceptions: { stu_exretirado: { accion: 'repite' } } })).toBe('VALIDATION_ERROR');
    expect(malo({ mapping: { crs_2a: 'crs_4m' }, exceptions: { stu_uno: { accion: 'repite' } } })).toBe('VALIDATION_ERROR');
    expect(malo({})).toBe('OK');
    expect(code(post('admin.promoteStudents', plan({ dryRun: true }), session('usr_utp', 'directivo_utp')))).toBe('FORBIDDEN');
  });

  it('un docente del curso no recibe a egresados ni retirados del año anterior', () => {
    run();
    const visibles = (c: string) => data<{ changes: { students: { upserts: { id: string }[] } } }>(post('sync', { tables: ['students'] }, session('usr_doc', 'docente', [c]))).changes.students.upserts.map((s) => s.id).sort();
    expect(visibles('crs_4m')).toEqual(['stu_dos']);
    expect(visibles('crs_1a')).toEqual(['stu_duda', 'stu_nuevo', 'stu_repite']);
  });

  it('volver a importar la nómina no borra el paso ni el historial', () => {
    run();
    post('admin.importBatch', { table: 'students', records: [{ id: 'stu_uno', course_id: 'crs_2a', status: 'activo', nombres: 'Nombre corregido', historial_cursos: [] }] });
    expect(stu('stu_uno')).toMatchObject({ nombres: 'Nombre corregido', promoted_year: 2027 });
    expect(stu('stu_uno').historial_cursos).toHaveLength(2);
    expect(preview(plan({ exceptions: {} })).moves.some((m) => m.desde === 'crs_2a' && m.n > 0)).toBe(false);
  });
});

describe('admin.correctPromotion', () => {
  const corregir = (id: string, d: Record<string, unknown>, rev = stu(id).rev) => post('admin.correctPromotion', { toYear: 2027, id, expectedRev: rev, ...d });

  it('cambia la decisión desde el curso de origen, sin duplicar el historial', () => {
    run();
    expect(code(corregir('stu_uno', { accion: 'repite' }))).toBe('OK');
    expect(stu('stu_uno')).toMatchObject({ course_id: 'crs_1a', status: 'activo', promoted_year: 2027 });
    expect((stu('stu_uno').historial_cursos as Record<string, unknown>[]).map((h) => [h.anio, h.situacion])).toEqual([[2025, 'promovido'], [2026, 'repitente']]);
    expect(code(corregir('stu_egresa', { accion: 'repite' }))).toBe('OK');
    expect(stu('stu_egresa')).toMatchObject({ course_id: 'crs_4m', status: 'activo' });
    expect(code(corregir('stu_retira', { accion: 'promueve', destino: 'crs_2a' }))).toBe('OK');
    expect(stu('stu_retira')).toMatchObject({ course_id: 'crs_2a', status: 'activo' });
  });

  it('«pendiente» deshace el paso y permite pasarlo de nuevo', () => {
    const antes = stu('stu_uno');
    run();
    expect(code(corregir('stu_uno', { accion: 'pendiente' }))).toBe('OK');
    const { rev: _a, updated_at: _b, updated_by: _c, ...x } = stu('stu_uno');
    const { rev: _d, updated_at: _e, updated_by: _f, ...y } = antes;
    expect(x).toEqual(y);
    expect(data(run())).toMatchObject({ promoted: 1 });
  });

  it('exige el rev vigente, un paso previo y un destino válido', () => {
    expect(code(corregir('stu_uno', { accion: 'repite' }))).toBe('VALIDATION_ERROR');
    run();
    expect(code(corregir('stu_uno', { accion: 'repite' }, 1))).toBe('CONFLICT');
    expect(code(corregir('stu_uno', { accion: 'cambia' }))).toBe('VALIDATION_ERROR');
    expect(code(corregir('stu_uno', { accion: 'promueve', destino: 'crs_1a' }))).toBe('VALIDATION_ERROR');
    expect(code(post('admin.correctPromotion', { toYear: 2027, id: 'stu_uno', expectedRev: stu('stu_uno').rev, accion: 'repite' }, session('usr_doc', 'docente', ['crs_2a'])))).toBe('FORBIDDEN');
  });
});
