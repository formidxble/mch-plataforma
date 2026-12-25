import { beforeEach, describe, expect, it } from 'vitest';
import { libroActions } from '../../backends/api-libro/src/actions';
import { libroAuthorize, libroPrepareOps, libroRecordFilter } from '../../backends/api-libro/src/policy';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;
const session = (sub: string, role: Role, courses: string[], extra: Partial<SessionInput> = {}): SessionInput => ({ sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0, ...extra });
const JEFE = session('usr_jefe', 'docente', ['crs_1a']);
const COLEGA = session('usr_colega', 'docente', ['crs_1a']);
const OTRO = session('usr_otro', 'docente', ['crs_2a']);
const PIE = session('usr_pie', 'pie', ['crs_1a']);
const CONV = session('usr_conv', 'convivencia', []);
const UTP = session('usr_utp', 'directivo_utp', []);

function post(user: SessionInput, action: string, payload: Record<string, unknown>) {
  const router = createRouter({ service: 'API_LIBRO', version: '0', schema: env.schema, servedBooks: ['DB_LIBRO'], deps: { ...env }, authorize: libroAuthorize, recordFilter: libroRecordFilter, prepareOps: libroPrepareOps, actions: libroActions(), logger: { error: () => {}, warn: () => {} } });
  return router.handlePost(JSON.stringify({ action, token: signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload }));
}
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
const up = (id: string, expectedRev: number, d: Record<string, unknown>) => ({ ops: [{ table: 'course_sections', op: 'upsert', id, expectedRev, data: d }] });
const guardar = (u: SessionInput, id: string, rev: number, d: Record<string, unknown>) => code(post(u, 'mutate', up(id, rev, d)));
const filas = (u: SessionInput, year?: number) => ((post(u, 'sync', { tables: ['course_sections'], ...(year ? { year } : {}) }) as ApiSuccess).data as { changes: Record<string, { upserts: HeadlessRecord[] }> }).changes.course_sections!.upserts;
const rev = (id: string) => filas(UTP).find((r) => r.id === id)!.rev;
const base = { course_id: 'crs_1a', ficha: 'traspaso_2026', seccion: 'pie', responsible_id: 'usr_pie', colaborador_ids: ['usr_jefe'], status: 'pendiente', texto: '', items: [], due_date: '', data: {} };

beforeEach(() => {
  env = createSimEnv();
  bootstrapService(env, 'API_LIBRO', TEST_YEAR);
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('ACTIVE_YEAR', String(TEST_YEAR));
});

describe('ficha de traspaso por secciones', () => {
  it('escriben el responsable y los colaboradores, sin tocar la asignación ni el plazo', () => {
    expect(guardar(UTP, 'cse_1', 0, base)).toBe('OK');
    expect(guardar(PIE, 'cse_1', rev('cse_1'), { ...base, texto: 'Avance' })).toBe('OK');
    expect(guardar(JEFE, 'cse_1', rev('cse_1'), { ...base, texto: 'Complemento', status: 'en_proceso' })).toBe('OK');
    expect(guardar(COLEGA, 'cse_1', rev('cse_1'), { ...base, texto: 'x' })).toBe('FORBIDDEN');
    for (const cambio of [{ colaborador_ids: [] }, { colaborador_ids: ['usr_jefe', 'usr_colega'] }, { due_date: '2026-12-31' }, { responsible_id: 'usr_jefe' }, { seccion: 'otros' }, { lector_ids: ['usr_otro'] }]) {
      expect(guardar(JEFE, 'cse_1', rev('cse_1'), { ...base, ...cambio })).toBe('FORBIDDEN');
    }
    expect(guardar(UTP, 'cse_1', rev('cse_1'), { ...base, due_date: '2026-12-31', colaborador_ids: [] })).toBe('OK');
    expect(guardar(JEFE, 'cse_1', rev('cse_1'), { ...base, due_date: '2026-12-31', colaborador_ids: [] })).toBe('FORBIDDEN');
  });

  it('reiniciar conserva lo anterior y pide filas con otro id', () => {
    guardar(UTP, 'cse_1', 0, { ...base, texto: 'Contenido previo' });
    const r = rev('cse_1');
    const ops = [{ table: 'course_sections', op: 'delete', id: 'cse_1', expectedRev: r }, { table: 'course_sections', op: 'upsert', id: 'cse_2', expectedRev: 0, data: base }];
    expect(code(post(PIE, 'mutate', { ops }))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'mutate', { ops }))).toBe('OK');
    expect(filas(UTP).map((x) => x.id)).toEqual(['cse_2']);
  });

  it('valida estado, plazo, texto y personas; no toca las fichas de otras áreas', () => {
    for (const mal of [{ status: 'terminada' }, { due_date: '20-12-2026' }, { texto: 'x'.repeat(12_001) }, { items: ['texto'] }, { colaborador_ids: ['persona'] }, { ficha: 'traspaso_26' }, { seccion: 'Con Espacio' }]) {
      expect(guardar(UTP, 'cse_x', 0, { ...base, ...mal })).toBe('VALIDATION_ERROR');
    }
    expect(guardar(UTP, 'cse_p', 0, { course_id: 'crs_1a', ficha: 'plan_2026', seccion: 'Diagnóstico', status: 'borrador' })).toBe('OK');
  });
});

describe('riesgos del curso', () => {
  const r = { course_id: 'crs_1a', ficha: 'riesgos_2026', seccion: 'academico', status: 'en_proceso', texto: '', items: [{ id: 'r1', texto: 'Lectura', nivel: 'alto', medidas: [] }] };
  it('los registra el equipo del curso y solo UTP los elimina', () => {
    expect(guardar(OTRO, 'cse_r', 0, r)).toBe('FORBIDDEN');
    expect(guardar(JEFE, 'cse_r', 0, r)).toBe('OK');
    expect(guardar(COLEGA, 'cse_r', rev('cse_r'), { ...r, items: [] })).toBe('OK');
    expect(guardar(COLEGA, 'cse_r', rev('cse_r'), { ...r, ficha: 'traspaso_2026' })).toBe('FORBIDDEN');
    expect(guardar(COLEGA, 'cse_r', rev('cse_r'), { ...r, course_id: 'crs_2a' })).toBe('FORBIDDEN');
    const del = { ops: [{ table: 'course_sections', op: 'delete', id: 'cse_r', expectedRev: rev('cse_r') }] };
    expect(code(post(CONV, 'mutate', del))).toBe('FORBIDDEN');
    expect(code(post(UTP, 'mutate', del))).toBe('OK');
  });
  it('una sección de traspaso no se puede convertir en riesgo para saltarse la asignación', () => {
    guardar(UTP, 'cse_1', 0, base);
    expect(guardar(COLEGA, 'cse_1', rev('cse_1'), { ...r })).toBe('FORBIDDEN');
  });
});

describe('curso nuevo', () => {
  const n = { ...base, ficha: 'nuevo_2027', seccion: 'curso_nuevo', responsible_id: '', colaborador_ids: [], lector_ids: ['usr_otro'], data: { student_ids: ['stu_1'] } };
  it('solo lo ven quienes atienden todo el colegio, quien tiene una sección y quien lo recibirá', () => {
    guardar(UTP, 'cse_n', 0, n);
    expect([UTP, CONV, OTRO].map((u) => filas(u).length)).toEqual([1, 1, 1]);
    expect(filas(JEFE)).toHaveLength(0);
    expect(guardar(OTRO, 'cse_n', rev('cse_n'), { ...n, texto: 'x' })).toBe('FORBIDDEN');
    guardar(UTP, 'cse_n', rev('cse_n'), { ...n, responsible_id: 'usr_jefe' });
    expect(filas(JEFE)).toHaveLength(1);
  });
});

describe('ficha de un año cerrado', () => {
  const leer = (u: SessionInput, courseId = 'crs_1a') => ((post(u, 'archive.read', { year: 2025, tables: ['course_sections', 'results'], scope: { courseId } }) as ApiSuccess).data as { tables: Record<string, HeadlessRecord[]> }).tables.course_sections!.map((r) => r.id);
  beforeEach(() => {
    bootstrapService(env, 'API_LIBRO', 2025);
    const libro = new HeadlessBook(env.schema.books.DB_LIBRO!, env.props.get('DB_LIBRO_2025_ID')!, env, env.schema.engine);
    const fila = (id: string, d: Record<string, unknown>) => ({ table: 'course_sections', op: 'upsert' as const, id, expectedRev: 0, data: { ...base, ...d } });
    libro.mutate([fila('cse_t', { ficha: 'traspaso_2025' }), fila('cse_n', { ficha: 'nuevo_2026', lector_ids: ['usr_nuevo'] })], { userId: 'usr_semilla' });
  });
  it('se consulta con los cursos que cada persona tenía ese año; el curso nuevo, por quien lo recibe', () => {
    expect(leer(UTP)).toEqual(['cse_t', 'cse_n']);
    expect(leer(session('usr_antes', 'docente', ['crs_2a'], { coursesByYear: { 2025: ['crs_1a'] } }))).toEqual(['cse_t']);
    expect(leer(JEFE)).toEqual([]);
    const NUEVO = session('usr_nuevo', 'docente', ['crs_1a']);
    expect(leer(NUEVO)).toEqual(['cse_n']);
    expect(filas(NUEVO, 2025).map((r) => r.id)).toEqual(['cse_n']);
  });
});
