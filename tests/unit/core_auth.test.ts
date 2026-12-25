import { beforeEach, describe, expect, it } from 'vitest';
import { coreAuthActions, FIRST_ADMIN_ID } from '../../backends/api-core/src/auth';
import { coreAuthorize, coreRecordFilter } from '../../backends/api-core/src/policy';
import { checkGoogleClaims } from '../../backends/shared/google_auth';
import { verifyJwt } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, ROLE_PERMS } from '../../backends/shared/rbac';
import { createRouter, type ApiFailure, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook } from '../../backends/shared/sheets_engine';
import type { GoogleTokenInfo } from '../../backends/shared/types';
import { bootstrapService, createSimEnv, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

const CLIENT_ID = 'cliente-prueba.apps.googleusercontent.com';
const ADMIN_EMAIL = 'direccion.prueba@example.cl';

/** Simula `tokeninfo`: cada "ID token" de prueba apunta a un juego de claims. */
class FakeTokenInfo implements GoogleTokenInfo {
  readonly tokens = new Map<string, Record<string, unknown>>();
  calls = 0;
  fetch(idToken: string): Record<string, unknown> {
    this.calls++;
    const c = this.tokens.get(idToken);
    if (!c) throw Object.assign(new Error('rechazado'), { code: 'AUTH_INVALID' });
    return c;
  }
  add(name: string, email: string, extra: Record<string, unknown> = {}): string {
    const token = `h.${name}.s`;
    this.tokens.set(token, {
      aud: CLIENT_ID,
      iss: 'https://accounts.google.com',
      sub: `g-${name}`,
      email,
      email_verified: 'true',
      hd: email.split('@')[1],
      exp: String(Math.floor(env.clock.now() / 1000) + 3600),
      name: `Persona ${name}`,
      ...extra,
    });
    return token;
  }
}

let env: SimEnv;
let google: FakeTokenInfo;
let logs: unknown[][];

function router() {
  return createRouter({
    service: 'API_CORE',
    version: '0.2.0',
    schema: env.schema,
    servedBooks: ['DB_CORE', 'DB_GESTION'],
    deps: { ...env },
    authorize: coreAuthorize,
    recordFilter: coreRecordFilter,
    actions: coreAuthActions(() => google),
    logger: { error: (...a: unknown[]) => logs.push(a), warn: (...a: unknown[]) => logs.push(a) },
  });
}

function post(action: string, payload: Record<string, unknown> = {}, token?: string) {
  return router().handlePost(JSON.stringify({ action, payload, ...(token ? { token } : {}) }));
}

function core(): HeadlessBook {
  return new HeadlessBook(env.schema.books.DB_CORE!, env.props.get('DB_CORE_ID')!, env, env.schema.engine);
}

function auditActions(): string[] {
  const id = env.props.get(`DB_AUDIT_${TEST_YEAR}_ID`)!;
  return env.sheets.dump(id, 'audit_log').slice(1).map((r) => String(r[5]));
}

function seedUser(id: string, data: Record<string, unknown>) {
  core().mutate([{ table: 'users', op: 'upsert', id, expectedRev: 0, data: { status: 'active', ...data } }], { userId: 'usr_semilla' });
}

function login(idToken: string) {
  return post('auth.loginGoogle', { idToken });
}

beforeEach(() => {
  env = createSimEnv();
  logs = [];
  google = new FakeTokenInfo();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('GOOGLE_CLIENT_ID', CLIENT_ID);
  env.props.set('ALLOWED_DOMAIN', 'example.cl');
  bootstrapService(env, 'API_CORE');
});

describe('rbac', () => {
  it('perfil + perms − revoked_perms, ignorando permisos desconocidos', () => {
    expect(effectivePerms('docente', ['core.pme_view', 'inventado'], ['material.plan_edit'])).toEqual([
      'core.pme_view',
      'libro.view_fichas',
      'libro.create_events',
      'libro.course_events',
      'material.view',
    ]);
    expect(ROLE_PERMS.admin).not.toContain('libro.protocolos');
  });

  it('alcance de cursos: vacío = todo el colegio solo para perfiles de gestión', () => {
    expect(courseScope('directivo_utp', [])).toEqual(['*']);
    expect(courseScope('docente', [])).toEqual([]);
    expect(courseScope('asistente_enfermeria', [])).toEqual(['*']); // atiende a todo el colegio
    expect(courseScope('asistente_enfermeria', ['crs_1a'])).toEqual(['crs_1a']);
    expect(courseScope('docente', ['*', 'crs_1a', 'crs_1a'])).toEqual(['crs_1a']);
    expect(courseScope('convivencia', ['crs_2b'])).toEqual(['crs_2b']);
  });
});

describe('google_auth', () => {
  const base = { aud: CLIENT_ID, iss: 'accounts.google.com', sub: 'g1', email: 'a@example.cl', email_verified: true, hd: 'example.cl', exp: 2_000_000_000 };
  const opts = { clientId: CLIENT_ID, domain: 'example.cl', nowMs: 1_900_000_000_000 };
  const code = (c: Record<string, unknown>) => {
    try {
      checkGoogleClaims(c, opts);
      return 'OK';
    } catch (e) {
      return (e as { code?: string }).code;
    }
  };

  it('acepta una cuenta institucional verificada', () => {
    expect(checkGoogleClaims({ ...base, email: 'Ana.Prueba@example.cl' }, opts).email).toBe('ana.prueba@example.cl');
  });

  it('rechaza audiencia, emisor, vencimiento o correo sin verificar', () => {
    expect(code({ ...base, aud: 'otro' })).toBe('AUTH_INVALID');
    expect(code({ ...base, iss: 'evil.com' })).toBe('AUTH_INVALID');
    expect(code({ ...base, exp: 1_800_000_000 })).toBe('AUTH_INVALID');
    expect(code({ ...base, email_verified: 'false' })).toBe('AUTH_INVALID');
  });

  it('exige el dominio por hd y por correo (no basta el sufijo)', () => {
    expect(code({ ...base, email: 'a@example.org', hd: undefined })).toBe('FORBIDDEN');
    expect(code({ ...base, hd: undefined })).toBe('FORBIDDEN');
    expect(code({ ...base, email: 'a@example.com', hd: 'example.cl' })).toBe('FORBIDDEN');
  });
});

describe('auth.bootstrap', () => {
  it('es público y nunca entrega usuarios ni correos', () => {
    seedUser('usr_x', { email: 'x@example.cl', role: 'docente' });
    env.props.set('DB_GESTION_2024_ID', 'libro-2024');
    const res = post('auth.bootstrap') as ApiSuccess;
    expect(res).toEqual({
      ok: true,
      data: { appName: 'Plataforma MCH', tagline: '', googleClientId: CLIENT_ID, allowedDomain: 'example.cl', soloGoogle: true, activeYear: TEST_YEAR, archivedYears: [2024] },
    });
    expect(JSON.stringify(res)).not.toContain('x@example.cl');
  });

  it('usa las variables de marca si existen', () => {
    core().mutate([{ table: 'variables', op: 'upsert', id: 'var_app_name', expectedRev: 0, data: { value: 'Mi Colegio' } }], { userId: 'usr_semilla' });
    expect((post('auth.bootstrap') as ApiSuccess).data).toMatchObject({ appName: 'Mi Colegio' });
  });
});

describe('auth.loginGoogle', () => {
  it('crea el primer admin desde BOOTSTRAP_ADMIN_EMAIL y lo registra en la bitácora', () => {
    env.props.set('BOOTSTRAP_ADMIN_EMAIL', ADMIN_EMAIL.toUpperCase());
    const res = login(google.add('dir', ADMIN_EMAIL)) as ApiSuccess;
    expect(res.ok).toBe(true);
    const data = res.data as { token: string; user: Record<string, unknown> };
    expect(data.user).toMatchObject({ id: FIRST_ADMIN_ID, email: ADMIN_EMAIL, role: 'admin', courses: ['*'] });
    const claims = verifyJwt(data.token, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
    expect(claims).toMatchObject({ sub: FIRST_ADMIN_ID, role: 'admin', courses: ['*'] });
    expect(auditActions()).toEqual(['auth.first_admin', 'auth.login']);

    // El segundo ingreso no vuelve a crearlo.
    expect((login(google.add('dir2', ADMIN_EMAIL)) as ApiSuccess).ok).toBe(true);
    expect(core().sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts).toHaveLength(1);
  });

  it('BOOTSTRAP_ADMIN_EMAIL no aplica si ya hay un admin activo', () => {
    seedUser('usr_jefe', { email: 'jefe@example.cl', role: 'admin' });
    env.props.set('BOOTSTRAP_ADMIN_EMAIL', ADMIN_EMAIL);
    expect(login(google.add('dir', ADMIN_EMAIL))).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(auditActions()).toEqual(['auth.login_denied']);
  });

  it('rechaza cuentas no registradas, inactivas o con perfil inválido', () => {
    seedUser('usr_baja', { email: 'baja@example.cl', role: 'docente', status: 'inactive' });
    seedUser('usr_raro', { email: 'raro@example.cl', role: 'superusuario' });
    expect(login(google.add('nadie', 'nadie@example.cl'))).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect(login(google.add('baja', 'baja@example.cl'))).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect(login(google.add('raro', 'raro@example.cl'))).toMatchObject({ error: { code: 'FORBIDDEN' } });
  });

  it('rechaza otros dominios y tokens inválidos', () => {
    expect(login(google.add('ext', 'alguien@example.org'))).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect(login('no-es-un-jwt')).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    expect(login(google.add('aud', 'a@example.cl', { aud: 'otro-cliente' }))).toMatchObject({ error: { code: 'AUTH_INVALID' } });
  });

  it('sin GOOGLE_CLIENT_ID responde INTERNAL_ERROR sin consultar a Google', () => {
    env.props.set('GOOGLE_CLIENT_ID', '');
    expect(login(google.add('a', 'a@example.cl'))).toMatchObject({ error: { code: 'INTERNAL_ERROR' } });
    expect(google.calls).toBe(0);
  });

  it('emite permisos del perfil y cursos, incluidos los heredados por reemplazo', () => {
    seedUser('usr_titular', { email: 'titular@example.cl', role: 'docente', assigned_courses: ['crs_3a'] });
    seedUser('usr_reemplazo', {
      email: 'reemplazo@example.cl',
      role: 'docente',
      assigned_courses: ['crs_1a'],
      replaces_user_id: 'usr_titular',
      perms: ['core.pme_view'],
      horas: { contrato: 44 },
    });
    const data = (login(google.add('r', 'reemplazo@example.cl')) as ApiSuccess).data as { user: Record<string, unknown> };
    expect(data.user).toEqual({
      id: 'usr_reemplazo',
      email: 'reemplazo@example.cl',
      nombres: '',
      apellidos: '',
      role: 'docente',
      perms: ['core.pme_view', ...ROLE_PERMS.docente],
      courses: ['crs_1a', 'crs_3a'],
      replacesUserId: 'usr_titular',
    });
  });
});

describe('auth.refresh y auth.logout', () => {
  function tokenFor(email: string): string {
    return ((login(google.add(email.split('@')[0]!, email)) as ApiSuccess).data as { token: string }).token;
  }

  beforeEach(() => seedUser('usr_doc', { email: 'doc@example.cl', role: 'docente', assigned_courses: ['crs_1a'] }));

  it('renueva el token con los permisos vigentes', () => {
    const t = tokenFor('doc@example.cl');
    const rec = core().sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts[0]!;
    core().mutate([{ table: 'users', op: 'upsert', id: 'usr_doc', expectedRev: rec.rev, data: { ...rec, assigned_courses: ['crs_1a', 'crs_2a'] } }], { userId: 'usr_semilla' });
    const res = post('auth.refresh', {}, t) as ApiSuccess;
    expect((res.data as { user: { courses: string[] } }).user.courses).toEqual(['crs_1a', 'crs_2a']);
  });

  it('subir session_ver o desactivar la cuenta invalida el refresh', () => {
    const t = tokenFor('doc@example.cl');
    const rec = core().sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts[0]!;
    core().mutate([{ table: 'users', op: 'upsert', id: 'usr_doc', expectedRev: rec.rev, data: { ...rec, session_ver: 1 } }], { userId: 'usr_semilla' });
    expect(post('auth.refresh', {}, t)).toMatchObject({ ok: false, error: { code: 'AUTH_INVALID' } });
  });

  it('logout exige sesión y queda en la bitácora', () => {
    expect(post('auth.logout')).toMatchObject({ error: { code: 'AUTH_REQUIRED' } });
    const t = tokenFor('doc@example.cl');
    expect(post('auth.logout', {}, t)).toMatchObject({ ok: true });
    expect(auditActions()).toEqual(['auth.login', 'auth.logout']);
  });

  it('el token de login sirve para sync según la política de API_CORE', () => {
    const t = tokenFor('doc@example.cl');
    expect(post('sync', { tables: ['courses'] }, t)).toMatchObject({ ok: true });
    expect(post('sync', { tables: ['pme_projects'] }, t)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    const users = ((post('sync', { tables: ['users'] }, t) as ApiSuccess).data as { changes: { users: { upserts: Record<string, unknown>[] } } }).changes.users.upserts;
    expect(users[0]).toMatchObject({ id: 'usr_doc' });
  });
});

describe('respuestas de error', () => {
  it('una acción privada desconocida sigue respondiendo VALIDATION_ERROR', () => {
    seedUser('usr_doc', { email: 'doc@example.cl', role: 'docente' });
    const t = ((login(google.add('d', 'doc@example.cl')) as ApiSuccess).data as { token: string }).token;
    expect((post('auth.inventada', {}, t) as ApiFailure).error.code).toBe('VALIDATION_ERROR');
  });
});
