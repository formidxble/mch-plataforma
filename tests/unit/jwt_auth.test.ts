import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { base64urlDecode, base64urlDecodeString, base64urlEncode, base64urlEncodeString } from '../../backends/shared/base64url';
import { ApiError } from '../../backends/shared/errors';
import {
  canAccessCourse,
  hasPerm,
  JWT_MAX_TTL_SECONDS,
  requirePerm,
  signJwt,
  verifyJwt,
  type SessionInput,
} from '../../backends/shared/jwt_auth';
import { nodeHmac, TEST_SECRET } from './simulator';

const NOW = Date.UTC(2026, 2, 2, 12, 0, 0);

const DOCENTE: SessionInput = {
  sub: 'usr_doc1',
  email: 'docente.prueba@example.cl',
  role: 'docente',
  perms: ['libro.create_events'],
  courses: ['crs_1a', 'crs_2b'],
  replacesUserId: null,
  sessionVer: 3,
};

const opts = (nowMs = NOW) => ({ secret: TEST_SECRET, hmac: nodeHmac, nowMs });

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    if (err instanceof ApiError) return err.code;
    throw err;
  }
  return 'OK';
}

/** Firma un token arbitrario con el secreto de prueba (para construir ataques). */
function forge(header: object, payload: object, secret = TEST_SECRET): string {
  const h = base64urlEncodeString(JSON.stringify(header));
  const p = base64urlEncodeString(JSON.stringify(payload));
  const sig = createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}

describe('base64url / UTF-8 sin dependencias', () => {
  it('ida y vuelta con tildes, ñ y emojis', () => {
    const s = 'Ñuñoa · Concepción · 😀 · 中文';
    expect(base64urlDecodeString(base64urlEncodeString(s))).toBe(s);
    expect(base64urlEncodeString(s)).toBe(Buffer.from(s, 'utf8').toString('base64url'));
  });

  it('coincide con Node para todas las longitudes de relleno', () => {
    for (let n = 0; n < 10; n++) {
      const bytes = Array.from({ length: n }, (_, i) => (i * 37 + 250) & 0xff);
      expect(base64urlEncode(bytes)).toBe(Buffer.from(bytes).toString('base64url'));
      expect(base64urlDecode(base64urlEncode(bytes))).toEqual(bytes);
    }
  });

  it('rechaza base64url inválido o no canónico', () => {
    expect(() => base64urlDecode('ab+c')).toThrow();
    expect(() => base64urlDecode('a')).toThrow();
    expect(() => base64urlDecode('QR')).toThrow(); // bits sobrantes ≠ 0
  });
});

describe('JWT HS256', () => {
  it('firma y verifica un token válido con los claims del contrato', () => {
    const token = signJwt(DOCENTE, opts());
    const claims = verifyJwt(token, opts(NOW + 60_000));
    expect(claims).toMatchObject({ ...DOCENTE, iss: 'mch-plataforma', iat: NOW / 1000, exp: NOW / 1000 + JWT_MAX_TTL_SECONDS });
  });

  it('es compatible con una implementación HS256 estándar', () => {
    const token = signJwt(DOCENTE, opts());
    const [h, p, sig] = token.split('.');
    expect(sig).toBe(createHmac('sha256', TEST_SECRET).update(`${h}.${p}`).digest('base64url'));
    expect(JSON.parse(Buffer.from(h as string, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' });
  });

  it('sin token → AUTH_REQUIRED', () => {
    expect(codeOf(() => verifyJwt(undefined, opts()))).toBe('AUTH_REQUIRED');
    expect(codeOf(() => verifyJwt('', opts()))).toBe('AUTH_REQUIRED');
  });

  it('token expirado → AUTH_EXPIRED (con margen de 30 s)', () => {
    const token = signJwt(DOCENTE, { ...opts(), ttlSeconds: 60 });
    expect(codeOf(() => verifyJwt(token, opts(NOW + 85_000)))).toBe('OK');
    expect(codeOf(() => verifyJwt(token, opts(NOW + 91_000)))).toBe('AUTH_EXPIRED');
  });

  it('payload alterado → AUTH_INVALID', () => {
    const token = signJwt(DOCENTE, opts());
    const [h, , s] = token.split('.');
    const evil = base64urlEncodeString(JSON.stringify({ ...DOCENTE, role: 'admin', iss: 'mch-plataforma', iat: NOW / 1000, exp: NOW / 1000 + 3600 }));
    expect(codeOf(() => verifyJwt(`${h}.${evil}.${s}`, opts()))).toBe('AUTH_INVALID');
  });

  it('firma con otro secreto → AUTH_INVALID', () => {
    const token = signJwt(DOCENTE, { ...opts(), secret: 'otro-secreto-de-prueba-muy-largo-000000' });
    expect(codeOf(() => verifyJwt(token, opts()))).toBe('AUTH_INVALID');
  });

  it('rechaza alg "none" y algoritmos distintos de HS256', () => {
    const claims = { ...DOCENTE, iss: 'mch-plataforma', iat: NOW / 1000, exp: NOW / 1000 + 3600 };
    const none = `${base64urlEncodeString('{"alg":"none","typ":"JWT"}')}.${base64urlEncodeString(JSON.stringify(claims))}.`;
    expect(codeOf(() => verifyJwt(none, opts()))).toBe('AUTH_INVALID');
    expect(codeOf(() => verifyJwt(forge({ alg: 'HS512', typ: 'JWT' }, claims), opts()))).toBe('AUTH_INVALID');
    expect(codeOf(() => verifyJwt(forge({ alg: 'HS256', typ: 'JWT', crit: ['x'] }, claims), opts()))).toBe('AUTH_INVALID');
  });

  it('rechaza emisor ajeno, iat futuro y vigencia mayor a 6 h aunque la firma sea válida', () => {
    const base = { ...DOCENTE, iss: 'mch-plataforma', iat: NOW / 1000, exp: NOW / 1000 + 3600 };
    expect(codeOf(() => verifyJwt(forge({ alg: 'HS256' }, { ...base, iss: 'otro' }), opts()))).toBe('AUTH_INVALID');
    expect(codeOf(() => verifyJwt(forge({ alg: 'HS256' }, { ...base, iat: NOW / 1000 + 600, exp: NOW / 1000 + 900 }), opts()))).toBe('AUTH_INVALID');
    expect(codeOf(() => verifyJwt(forge({ alg: 'HS256' }, { ...base, exp: NOW / 1000 + 7 * 3600 }), opts()))).toBe('AUTH_INVALID');
  });

  it('rechaza claims incompletos o con tipos incorrectos', () => {
    const base = { ...DOCENTE, iss: 'mch-plataforma', iat: NOW / 1000, exp: NOW / 1000 + 3600 };
    for (const bad of [{ ...base, sub: '' }, { ...base, perms: 'core.admin' }, { ...base, sessionVer: '1' }, { ...base, exp: undefined }]) {
      expect(codeOf(() => verifyJwt(forge({ alg: 'HS256' }, bad), opts()))).toBe('AUTH_INVALID');
    }
  });

  it.each(['abc', 'a.b', 'a.b.c.d', 'a.b+.c', `${'a'.repeat(9000)}.b.c`])('rechaza tokens mal formados: %s', (t) => {
    expect(codeOf(() => verifyJwt(t, opts()))).toBe('AUTH_INVALID');
  });

  it('sesión revocada (sessionVer menor al mínimo vigente) → AUTH_INVALID', () => {
    const token = signJwt(DOCENTE, opts());
    expect(codeOf(() => verifyJwt(token, { ...opts(), minSessionVer: () => 3 }))).toBe('OK');
    expect(codeOf(() => verifyJwt(token, { ...opts(), minSessionVer: () => 4 }))).toBe('AUTH_INVALID');
    expect(codeOf(() => verifyJwt(token, { ...opts(), minSessionVer: () => null }))).toBe('OK');
  });

  it('exige un JWT_SECRET de al menos 32 caracteres', () => {
    expect(codeOf(() => verifyJwt('a.b.c', { ...opts(), secret: 'corto' }))).toBe('INTERNAL_ERROR');
    expect(codeOf(() => signJwt(DOCENTE, { ...opts(), secret: '' }))).toBe('INTERNAL_ERROR');
  });

  it('no permite emitir tokens de más de 6 horas', () => {
    expect(() => signJwt(DOCENTE, { ...opts(), ttlSeconds: JWT_MAX_TTL_SECONDS + 1 })).toThrow();
  });
});

describe('RBAC básico', () => {
  const docente = verifyJwt(signJwt(DOCENTE, opts()), opts());
  const admin = verifyJwt(signJwt({ ...DOCENTE, sub: 'usr_adm', role: 'admin', perms: [], courses: [] }, opts()), opts());
  const utp = verifyJwt(signJwt({ ...DOCENTE, sub: 'usr_utp', role: 'directivo_utp', courses: ['*'] }, opts()), opts());

  it('permisos atómicos y bypass de admin', () => {
    expect(hasPerm(docente, 'libro.create_events')).toBe(true);
    expect(hasPerm(docente, 'libro.protocolos')).toBe(false);
    expect(hasPerm(admin, 'libro.protocolos')).toBe(true);
    expect(() => requirePerm(docente, 'core.users')).toThrow(ApiError);
  });

  it('alcance de cursos: asignados, comodín de establecimiento y admin', () => {
    expect(canAccessCourse(docente, 'crs_1a')).toBe(true);
    expect(canAccessCourse(docente, 'crs_3c')).toBe(false);
    expect(canAccessCourse(utp, 'crs_3c')).toBe(true);
    expect(canAccessCourse(admin, 'crs_3c')).toBe(true);
  });
});
