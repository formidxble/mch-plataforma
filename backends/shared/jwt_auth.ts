/**
 * JWT de sesión HS256 (HMAC-SHA256) stateless compartido por los 3 backends (docs/01 §4, docs/05).
 *
 * - `API_CORE` firma al autenticar (`auth.loginGoogle` / `auth.refresh`, Fase 1).
 * - Los 3 backends verifican localmente: algoritmo fijo HS256, firma en tiempo constante,
 *   emisor, `exp` (máx. 6 h), `iat` y versión de sesión revocable.
 * - `JWT_SECRET` vive solo en `PropertiesService` (≥ 32 caracteres).
 */
import { base64urlDecodeString, base64urlEncode, base64urlEncodeString } from './base64url';
import { ApiError } from './errors';
import type { HmacSha256 } from './types';

export const JWT_ISSUER = 'mch-plataforma';
export const JWT_MAX_TTL_SECONDS = 6 * 60 * 60;
export const JWT_MIN_SECRET_LENGTH = 32;
export const JWT_DEFAULT_LEEWAY_SECONDS = 30;
const MAX_TOKEN_LENGTH = 8192;
const SEGMENT_RE = /^[A-Za-z0-9_-]+$/;

export interface SessionClaims {
  sub: string;
  email: string;
  role: string;
  perms: string[];
  /** Cursos asignados (ya incluye los heredados por reemplazo). `'*'` = todo el establecimiento. */
  courses: string[];
  /** Cursos que tenía en cada año ya cerrado (se guardan al cerrar el año). Solo si su alcance no es todo el colegio. */
  coursesByYear?: Record<string, string[]>;
  replacesUserId: string | null;
  sessionVer: number;
  iss: string;
  iat: number;
  exp: number;
}

export type SessionInput = Omit<SessionClaims, 'iss' | 'iat' | 'exp'>;

export interface SignOptions {
  secret: string;
  hmac: HmacSha256;
  nowMs: number;
  ttlSeconds?: number;
}

export interface VerifyOptions {
  secret: string;
  hmac: HmacSha256;
  nowMs: number;
  issuer?: string;
  leewaySeconds?: number;
  /** Versión mínima vigente de sesión para `sub` (p. ej. desde CacheService); `null` = sin revocación. */
  minSessionVer?: (sub: string) => number | null;
}

export function signJwt(input: SessionInput, opts: SignOptions): string {
  assertSecret(opts.secret);
  const ttl = opts.ttlSeconds ?? JWT_MAX_TTL_SECONDS;
  if (!Number.isInteger(ttl) || ttl <= 0 || ttl > JWT_MAX_TTL_SECONDS) throw new Error(`TTL de JWT inválido: ${ttl}`);
  const iat = Math.floor(opts.nowMs / 1000);
  const claims: SessionClaims = { ...input, iss: JWT_ISSUER, iat, exp: iat + ttl };
  assertClaimsShape(claims);
  const head = base64urlEncodeString(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64urlEncodeString(JSON.stringify(claims));
  return `${head}.${body}.${signature(`${head}.${body}`, opts)}`;
}

export function verifyJwt(token: unknown, opts: VerifyOptions): SessionClaims {
  assertSecret(opts.secret);
  if (token === undefined || token === null || token === '') throw new ApiError('AUTH_REQUIRED', 'Debe iniciar sesión.');
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) throw invalid();
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((p) => SEGMENT_RE.test(p))) throw invalid();
  const [head, body, sig] = parts as [string, string, string];

  const header = decodeJson(head);
  if (header.alg !== 'HS256' || (header.typ !== undefined && header.typ !== 'JWT') || header.crit !== undefined) throw invalid();
  if (!timingSafeEqual(sig, signature(`${head}.${body}`, opts))) throw invalid();

  const claims = decodeJson(body) as unknown as SessionClaims;
  try {
    assertClaimsShape(claims);
  } catch {
    throw invalid();
  }
  if (claims.iss !== (opts.issuer ?? JWT_ISSUER)) throw invalid();

  const now = Math.floor(opts.nowMs / 1000);
  const leeway = opts.leewaySeconds ?? JWT_DEFAULT_LEEWAY_SECONDS;
  if (claims.iat > now + leeway) throw invalid();
  if (claims.exp - claims.iat > JWT_MAX_TTL_SECONDS) throw invalid();
  if (now > claims.exp + leeway) throw new ApiError('AUTH_EXPIRED', 'La sesión expiró. Vuelva a iniciar sesión.');

  const minVer = opts.minSessionVer?.(claims.sub);
  if (minVer !== undefined && minVer !== null && claims.sessionVer < minVer) {
    throw new ApiError('AUTH_INVALID', 'La sesión fue revocada. Vuelva a iniciar sesión.');
  }
  return claims;
}

// ───────────────────────────── RBAC básico ─────────────────────────────

export function isAdmin(claims: SessionClaims): boolean {
  return claims.role === 'admin' || claims.perms.includes('core.admin');
}

export function hasPerm(claims: SessionClaims, perm: string): boolean {
  return isAdmin(claims) || claims.perms.includes(perm);
}

export function requirePerm(claims: SessionClaims, perm: string): void {
  if (!hasPerm(claims, perm)) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.', { perm });
}

/** Alcance de curso: admin, comodín `'*'` o curso explícito en `courses` (los heredados por reemplazo ya vienen incluidos). */
export function canAccessCourse(claims: SessionClaims, courseId: string): boolean {
  return isAdmin(claims) || claims.courses.includes('*') || claims.courses.includes(courseId);
}

/**
 * Alcance con que se consulta un año anterior: los cursos que la persona tenía ese año, no los de ahora (el id de un
 * curso se reutiliza cada año, con otros estudiantes). Sin registro de ese año no hay acceso por curso.
 */
export function claimsForYear(claims: SessionClaims, year: number, activeYear: number): SessionClaims {
  if (year >= activeYear || claims.courses.includes('*')) return claims;
  return { ...claims, courses: claims.coursesByYear?.[String(year)] ?? [] };
}

// ───────────────────────────── Internos ─────────────────────────────

function signature(data: string, opts: { secret: string; hmac: HmacSha256 }): string {
  return base64urlEncode(opts.hmac(data, opts.secret));
}

function assertSecret(secret: string): void {
  if (typeof secret !== 'string' || secret.length < JWT_MIN_SECRET_LENGTH) {
    throw new ApiError('INTERNAL_ERROR', `JWT_SECRET no configurado o con menos de ${JWT_MIN_SECRET_LENGTH} caracteres.`);
  }
}

function decodeJson(segment: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(base64urlDecodeString(segment));
  } catch {
    throw invalid();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalid();
  return parsed as Record<string, unknown>;
}

function assertClaimsShape(c: SessionClaims): void {
  const isStrArray = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');
  const ok =
    typeof c.sub === 'string' &&
    c.sub !== '' &&
    typeof c.email === 'string' &&
    typeof c.role === 'string' &&
    c.role !== '' &&
    isStrArray(c.perms) &&
    isStrArray(c.courses) &&
    (c.coursesByYear === undefined || (!!c.coursesByYear && typeof c.coursesByYear === 'object' && !Array.isArray(c.coursesByYear) && Object.values(c.coursesByYear).every(isStrArray))) &&
    (c.replacesUserId === null || typeof c.replacesUserId === 'string') &&
    Number.isInteger(c.sessionVer) &&
    typeof c.iss === 'string' &&
    Number.isInteger(c.iat) &&
    Number.isInteger(c.exp);
  if (!ok) throw new Error('Claims de sesión incompletos');
}

function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function invalid(): ApiError {
  return new ApiError('AUTH_INVALID', 'Sesión inválida. Vuelva a iniciar sesión.');
}
