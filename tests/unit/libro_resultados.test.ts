import { beforeEach, describe, expect, it } from 'vitest';
import { libroAuthorize, libroPrepareOps, libroRecordFilter } from '../../backends/api-libro/src/policy';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import type { HeadlessRecord } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from './simulator';

let env: SimEnv;
const session = (sub: string, role: Role, courses: string[]): SessionInput => ({ sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0 });
const A = session('usr_a', 'docente', ['crs_1a']);
const B = session('usr_b', 'docente', ['crs_1a']);
const OTRO = session('usr_c', 'docente', ['crs_2a']);

function post(user: SessionInput, action: string, payload: Record<string, unknown>) {
  const router = createRouter({ service: 'API_LIBRO', version: '0', schema: env.schema, servedBooks: ['DB_LIBRO'], deps: { ...env }, authorize: libroAuthorize, recordFilter: libroRecordFilter, prepareOps: libroPrepareOps, logger: { error: () => {}, warn: () => {} } });
  return router.handlePost(JSON.stringify({ action, token: signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload }));
}
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
const up = (user: SessionInput, expectedRev: number, data: Record<string, unknown>) => post(user, 'mutate', { ops: [{ table: 'results', op: 'upsert', id: 'res_1', expectedRev, data }] });
const fila = () => ((post(A, 'sync', { tables: ['results'] }) as ApiSuccess).data as { changes: Record<string, { upserts: HeadlessRecord[] }> }).changes.results!.upserts[0]!;
const datos = (r: HeadlessRecord) => Object.fromEntries(Object.entries(r).filter(([k]) => !['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v'].includes(k)));
const base = { course_id: 'crs_1a', kind: 'dia', asignatura: 'Lectura', periodo: 'inicial', ejes: [{ nombre: 'Localizar', logro: 50 }], filas: [{ student_id: 'stu_1', valores: ['L'] }] };

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('ALLOWED_DOMAIN', 'example.cl');
  bootstrapService(env, 'API_LIBRO');
});

describe('reglas de `results`', () => {
  it('las condiciones nunca llevan filas; enlaces y tipo válidos', () => {
    expect(code(up(A, 0, { ...base, kind: 'condiciones' }))).toBe('VALIDATION_ERROR');
    expect(code(up(A, 0, { ...base, kind: 'condiciones', filas: undefined }))).toBe('OK');
    expect(code(up(A, 1, { ...base, external_url: 'javascript:alert(1)' }))).toBe('VALIDATION_ERROR');
    expect(code(up(A, 0, { ...base, kind: 'Otro Tipo' }))).toBe('VALIDATION_ERROR');
  });

  it('el equipo del curso escribe conclusiones y atención ajenas, y nada más; el servidor sella quién', () => {
    expect(code(up(A, 0, { ...base, conclusiones_por: 'usr_falso' }))).toBe('OK');
    const r = fila();
    expect(r).toMatchObject({ author_id: 'usr_a' });
    expect(r.conclusiones_por).toBeUndefined();
    const nota = { ...datos(r), conclusiones: 'Reforzar: vocabulario', conclusiones_detalle: { reforzar: 'vocabulario' }, atencion: [{ student_id: 'stu_1', motivo: 'Lee con dificultad', por: 'usr_falso' }] };
    expect(code(up(OTRO, r.rev, nota))).toBe('FORBIDDEN');
    expect(code(up(B, r.rev, { ...nota, ejes: [] }))).toBe('FORBIDDEN');
    expect(code(up(B, r.rev, datos(r)))).toBe('FORBIDDEN');
    expect(code(up(B, r.rev, { ...nota, atencion: [{ student_id: 'stu_1', motivo: '' }] }))).toBe('VALIDATION_ERROR');
    expect(code(up(B, r.rev, nota))).toBe('OK');
    const s = fila(); // quien no cargó el resultado también puede anotar
    expect(s).toMatchObject({ author_id: 'usr_a', conclusiones_por: 'usr_b', atencion: [{ student_id: 'stu_1', motivo: 'Lee con dificultad', por: 'usr_b' }] });
    // Quien corrige otra cosa no cambia la autoría de lo ya escrito.
    expect(code(up(A, s.rev, { ...datos(s), fecha: '2026-04-01' }))).toBe('OK');
    expect(fila()).toMatchObject({ conclusiones_por: 'usr_b', atencion: [{ por: 'usr_b' }] });
    expect(code(post(B, 'mutate', { ops: [{ table: 'results', op: 'delete', id: 'res_1', expectedRev: fila().rev }] }))).toBe('FORBIDDEN');
  });
});
