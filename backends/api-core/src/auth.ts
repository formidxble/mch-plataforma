/**
 * Autenticación de API_CORE (docs/03 §2.1, docs/05 §1): `auth.bootstrap`, `auth.loginGoogle`,
 * `auth.refresh` y `auth.logout`.
 *
 * - El ingreso es con Google (`@andaliensur.cl`) contrastado contra `DB_CORE.users` (`status === 'active'`).
 * - Primer administrador: si no existe ningún admin activo, la cuenta indicada en la propiedad
 *   `BOOTSTRAP_ADMIN_EMAIL` se crea como admin en su primer ingreso (queda en la bitácora).
 * - Revocación: subir `session_ver` del usuario invalida sus tokens en el siguiente `auth.refresh`.
 */
import { ApiError } from '../../shared/errors';
import { verifyGoogleIdToken } from '../../shared/google_auth';
import { JWT_MAX_TTL_SECONDS, signJwt, type SessionClaims, type SessionInput } from '../../shared/jwt_auth';
import { courseScope, effectivePerms, isRole } from '../../shared/rbac';
import type { ActionContext, ActionDef, ApiSuccess } from '../../shared/router';
import type { HeadlessRecord } from '../../shared/sheets_engine';
import type { GoogleTokenInfo } from '../../shared/types';
import { recordAccess } from './admin_core';

export const DEFAULT_DOMAIN = 'andaliensur.cl';
export const FIRST_ADMIN_ID = 'usr_admin_inicial';
const ARCHIVE_LOOKBACK_YEARS = 10;

export interface PublicUser {
  id: string;
  email: string;
  nombres: string;
  apellidos: string;
  role: string;
  perms: string[];
  courses: string[];
  replacesUserId: string | null;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function domainOf(ctx: ActionContext): string {
  return (ctx.deps.props.get('ALLOWED_DOMAIN') ?? DEFAULT_DOMAIN).trim().toLowerCase() || DEFAULT_DOMAIN;
}

function loadUsers(ctx: ActionContext): HeadlessRecord[] {
  return ctx.openBook('DB_CORE').sync({ sinceRev: 0, tables: ['users'] }).changes.users?.upserts ?? [];
}

/** Claims de sesión desde el registro vigente; incluye los cursos heredados por reemplazo (docs/05 §3). */
function sessionFor(user: HeadlessRecord, users: HeadlessRecord[]): SessionInput {
  if (!isRole(user.role)) throw new ApiError('FORBIDDEN', 'Su cuenta no tiene un perfil válido. Contacte a administración.');
  const replaces = str(user.replaces_user_id) || null;
  const titular = replaces ? users.find((u) => u.id === replaces && u.status === 'active') : undefined;
  const assigned = [
    ...(Array.isArray(user.assigned_courses) ? user.assigned_courses : []),
    ...(titular && Array.isArray(titular.assigned_courses) ? titular.assigned_courses : []),
  ];
  const sessionVer = Number(user.session_ver ?? 0);
  const courses = courseScope(user.role, assigned);
  const past = user.cursos_por_anio;
  return {
    sub: user.id,
    email: str(user.email).toLowerCase(),
    role: user.role,
    perms: effectivePerms(user.role, user.perms, user.revoked_perms),
    courses,
    ...(past && typeof past === 'object' && !Array.isArray(past) && !courses.includes('*') ? { coursesByYear: past as Record<string, string[]> } : {}),
    replacesUserId: replaces,
    sessionVer: Number.isInteger(sessionVer) && sessionVer >= 0 ? sessionVer : 0,
  };
}

function issue(ctx: ActionContext, user: HeadlessRecord, users: HeadlessRecord[]): ApiSuccess {
  const session = sessionFor(user, users);
  const now = ctx.deps.clock.now();
  const token = signJwt(session, { secret: ctx.deps.props.get('JWT_SECRET') ?? '', hmac: ctx.deps.hmac, nowMs: now });
  const out: PublicUser = {
    id: user.id,
    email: session.email,
    nombres: str(user.nombres),
    apellidos: str(user.apellidos),
    role: session.role,
    perms: session.perms,
    courses: session.courses,
    replacesUserId: session.replacesUserId,
  };
  return { ok: true, data: { token, expiresAt: (Math.floor(now / 1000) + JWT_MAX_TTL_SECONDS) * 1000, user: out } };
}

function denied(ctx: ActionContext, email: string, reason: string, message: string, userId = ''): never {
  ctx.audit([{ user_id: userId, email, role: '', action: 'auth.login_denied', table: 'users', record_id: userId, summary: reason }]);
  if (userId) recordAccess(ctx, { userId, email, ok: false, reason });
  throw new ApiError('FORBIDDEN', message);
}

/** Crea el primer admin si corresponde; devuelve `null` si no aplica. */
function maybeCreateFirstAdmin(ctx: ActionContext, email: string, name: string, users: HeadlessRecord[]): HeadlessRecord | null {
  const wanted = (ctx.deps.props.get('BOOTSTRAP_ADMIN_EMAIL') ?? '').trim().toLowerCase();
  if (!wanted || wanted !== email) return null;
  if (users.some((u) => u.role === 'admin' && u.status === 'active')) return null;
  const existing = users.find((u) => u.id === FIRST_ADMIN_ID);
  const res = ctx.openBook('DB_CORE').mutate(
    [
      {
        table: 'users',
        op: 'upsert',
        id: FIRST_ADMIN_ID,
        expectedRev: existing ? existing.rev : 0,
        data: { email, role: 'admin', status: 'active', nombres: name, apellidos: '', perms: [], assigned_courses: [], session_ver: 0 },
      },
    ],
    { userId: FIRST_ADMIN_ID },
  );
  ctx.audit([{ user_id: FIRST_ADMIN_ID, email, role: 'admin', action: 'auth.first_admin', table: 'users', record_id: FIRST_ADMIN_ID, summary: `rev=${res.rev}` }]);
  return res.results[0]?.record ?? null;
}

export function coreAuthActions(verifier: () => GoogleTokenInfo): Record<string, ActionDef> {
  return {
    'auth.bootstrap': {
      public: true,
      handler(ctx) {
        const vars: Record<string, unknown> = {};
        try {
          for (const r of ctx.openBook('DB_CORE').sync({ sinceRev: 0, tables: ['variables'] }).changes.variables?.upserts ?? []) {
            vars[r.id.replace(/^var_/, '')] = r.value;
          }
        } catch {
          /* sin DB_CORE aún: valores por defecto */
        }
        const activeYear = ctx.activeYear();
        const archivedYears: number[] = [];
        for (let y = activeYear - ARCHIVE_LOOKBACK_YEARS; y < activeYear; y++) {
          if (ctx.deps.props.get(`DB_GESTION_${y}_ID`)) archivedYears.push(y);
        }
        return {
          ok: true,
          data: {
            appName: str(vars.app_name) || 'Plataforma MCH',
            tagline: str(vars.tagline),
            googleClientId: ctx.deps.props.get('GOOGLE_CLIENT_ID') ?? '',
            allowedDomain: domainOf(ctx),
            soloGoogle: vars.solo_google !== false,
            activeYear,
            archivedYears,
          },
        };
      },
    },

    'auth.loginGoogle': {
      public: true,
      handler(ctx) {
        const identity = verifyGoogleIdToken(ctx.payload.idToken, verifier(), {
          clientId: ctx.deps.props.get('GOOGLE_CLIENT_ID') ?? '',
          domain: domainOf(ctx),
          nowMs: ctx.deps.clock.now(),
        });
        const users = loadUsers(ctx);
        let user = users.find((u) => str(u.email).toLowerCase() === identity.email) ?? null;
        if (!user) user = maybeCreateFirstAdmin(ctx, identity.email, identity.name, users);
        if (!user) denied(ctx, identity.email, 'no_registrado', 'Su cuenta no está habilitada en la plataforma. Contacte a administración.');
        if (user.status !== 'active') denied(ctx, identity.email, `estado=${str(user.status)}`, 'Su cuenta no está activa. Contacte a administración.', user.id);
        if (!isRole(user.role)) denied(ctx, identity.email, 'perfil_invalido', 'Su cuenta no tiene un perfil válido. Contacte a administración.', user.id);
        const res = issue(ctx, user, users);
        recordAccess(ctx, { userId: user.id, email: identity.email, ok: true });
        ctx.audit([{ user_id: user.id, email: identity.email, role: str(user.role), action: 'auth.login', table: 'users', record_id: user.id, summary: 'google' }]);
        return res;
      },
    },

    'auth.refresh': {
      handler(ctx) {
        const session = ctx.user as SessionClaims;
        const users = loadUsers(ctx);
        const user = users.find((u) => u.id === session.sub);
        const invalid = () => new ApiError('AUTH_INVALID', 'Su sesión ya no es válida. Vuelva a iniciar sesión.');
        if (!user || user.status !== 'active' || str(user.email).toLowerCase() !== session.email) throw invalid();
        if (Number(user.session_ver ?? 0) > session.sessionVer) throw invalid();
        return issue(ctx, user, users);
      },
    },

    'auth.logout': {
      handler(ctx) {
        const u = ctx.user as SessionClaims;
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'auth.logout', table: '', record_id: '', summary: '' }]);
        return { ok: true, data: { loggedOut: true } };
      },
    },
  };
}

