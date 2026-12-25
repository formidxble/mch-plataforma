/**
 * Acciones propias de API_LIBRO (docs/03 §2.4 y §2.6):
 * - `course.setPin`: el autor de una reunión (o quien edita fichas) genera un PIN de 6 dígitos con vigencia.
 *   Solo se guarda su HMAC; el PIN se muestra una vez.
 * - `course.checkInPin`: el funcionario autenticado marca su asistencia con el PIN (máx. 5 intentos / 10 min).
 * - `course.close` / `course.reopen`: cierre y reapertura de una reunión (`reuniones_rules.ts`).
 * - `archive.read`: consulta de un año cerrado, con los mismos filtros de confidencialidad y el alcance de cursos que la
 *   persona tenía ese año.
 */
import { base64urlEncode } from '../../shared/base64url';
import { ApiError, validation } from '../../shared/errors';
import { claimsForYear, hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { ActionContext, ActionDef } from '../../shared/router';
import type { HeadlessRecord } from '../../shared/sheets_engine';
import { courseOf, libroRecordFilter } from './policy';
import { assertAbierta, reunionActions } from './reuniones_rules';

export const PIN_TTL_MINUTES_DEFAULT = 90;
const MAX_PIN_TRIES = 5;
const LIBRO_TABLES = ['student_events', 'course_events', 'agreements', 'attendance', 'grades', 'plans', 'evidences', 'course_sections', 'results'];

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function secret(ctx: ActionContext): string {
  const s = ctx.deps.props.get('JWT_SECRET') ?? '';
  if (s.length < 32) throw new ApiError('INTERNAL_ERROR', 'JWT_SECRET no configurado.');
  return s;
}

export function pinHash(ctx: ActionContext, eventId: string, pin: string): string {
  return base64urlEncode(ctx.deps.hmac(`pin:${eventId}:${pin}`, secret(ctx)));
}

function constantEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function findEvent(ctx: ActionContext, id: string): HeadlessRecord {
  if (!/^cev_[A-Za-z0-9_-]+$/.test(id)) throw validation('eventId inválido', { field: 'eventId' });
  const ev = (ctx.openBook('DB_LIBRO').sync({ sinceRev: 0, tables: ['course_events'] }).changes.course_events?.upserts ?? []).find((r) => r.id === id);
  if (!ev) throw validation('La reunión no existe', { id });
  return ev;
}

export function libroActions(): Record<string, ActionDef> {
  return {
    ...reunionActions(findEvent, courseOf),

    'course.setPin': {
      handler(ctx) {
        const u = ctx.user as SessionClaims;
        const ev = findEvent(ctx, str(ctx.payload.eventId));
        const canEdit = isAdmin(u) || ev.author_id === u.sub || hasPerm(u, 'libro.edit_fichas');
        const inScope = u.courses.includes('*') || u.courses.includes(courseOf(ev));
        if (!canEdit || !inScope) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
        assertAbierta(ev);
        const minutes = Number.isInteger(ctx.payload.minutes) ? Math.min(600, Math.max(5, ctx.payload.minutes as number)) : PIN_TTL_MINUTES_DEFAULT;
        const now = ctx.deps.clock.now();
        // PIN derivado de un HMAC (impredecible sin el secreto): 6 dígitos.
        const raw = ctx.deps.hmac(`pin-gen:${ev.id}:${now}:${ev.rev}`, secret(ctx));
        const pin = String((((raw[0] ?? 0) << 16) | ((raw[1] ?? 0) << 8) | (raw[2] ?? 0)) % 1_000_000).padStart(6, '0');
        const res = ctx.openBook('DB_LIBRO').mutate(
          [{ table: 'course_events', op: 'upsert', id: ev.id, expectedRev: ev.rev, data: { ...ev, pin_hash: pinHash(ctx, ev.id, pin), pin_expires_at: now + minutes * 60_000 } }],
          { userId: u.sub },
        );
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'course.setPin', table: 'course_events', record_id: ev.id, summary: `vigencia=${minutes}min` }]);
        return { ok: true, rev: res.rev, data: { pin, expiresAt: now + minutes * 60_000 } };
      },
    },

    'course.checkInPin': {
      handler(ctx) {
        const u = ctx.user as SessionClaims;
        const eventId = str(ctx.payload.eventId);
        const pin = str(ctx.payload.pin);
        if (!/^\d{6}$/.test(pin)) throw validation('El PIN tiene 6 dígitos', { field: 'pin' });
        const triesKey = `mch:pin:${u.sub}:${eventId}`;
        const tries = Number(ctx.deps.cache.get(triesKey)) || 0;
        if (tries >= MAX_PIN_TRIES) throw new ApiError('RATE_LIMIT', 'Demasiados intentos. Espere unos minutos.');
        for (let attempt = 0; attempt < 2; attempt++) {
          const ev = findEvent(ctx, eventId);
          assertAbierta(ev);
          const valid = typeof ev.pin_hash === 'string' && Number(ev.pin_expires_at) > ctx.deps.clock.now() && constantEq(ev.pin_hash, pinHash(ctx, ev.id, pin));
          if (!valid) {
            ctx.deps.cache.put(triesKey, String(tries + 1), 600);
            throw new ApiError('FORBIDDEN', 'PIN incorrecto o vencido.');
          }
          const attendees = Array.isArray(ev.attendees) ? (ev.attendees as { user_id: string }[]) : [];
          if (attendees.some((a) => a.user_id === u.sub)) return { ok: true, data: { alreadyCheckedIn: true } };
          try {
            const res = ctx.openBook('DB_LIBRO').mutate(
              [{ table: 'course_events', op: 'upsert', id: ev.id, expectedRev: ev.rev, data: { ...ev, attendees: [...attendees, { user_id: u.sub, at: ctx.deps.clock.now() }] } }],
              { userId: u.sub },
            );
            ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'course.checkInPin', table: 'course_events', record_id: ev.id, summary: '' }]);
            return { ok: true, rev: res.rev, data: { alreadyCheckedIn: false } };
          } catch (err) {
            // Dos funcionarios marcando a la vez: se relee y se reintenta una vez.
            if (!(err instanceof ApiError && err.code === 'CONFLICT') || attempt === 1) throw err;
          }
        }
        throw new ApiError('RATE_LIMIT', 'Reintente en unos segundos.');
      },
    },

    'archive.read': {
      handler(ctx) {
        const u = ctx.user as SessionClaims;
        const year = ctx.payload.year;
        if (!Number.isInteger(year) || (year as number) >= ctx.activeYear()) throw validation('year debe ser un año cerrado anterior al activo');
        const tables = ctx.payload.tables;
        if (!Array.isArray(tables) || tables.length === 0 || !tables.every((t) => typeof t === 'string' && LIBRO_TABLES.includes(t))) {
          throw validation('tables inválido');
        }
        const scope = (ctx.payload.scope && typeof ctx.payload.scope === 'object' ? ctx.payload.scope : {}) as Record<string, unknown>;
        const studentId = str(scope.studentId);
        const courseId = str(scope.courseId);
        if (!studentId && !courseId) throw validation('scope debe indicar studentId o courseId');
        if (!isAdmin(u) && !hasPerm(u, 'libro.view_fichas')) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
        const book = ctx.openBook('DB_LIBRO', year);
        // Un acuerdo hereda la reserva del registro del que nace: hacen falta los registros aunque no se hayan pedido.
        const res = book.sync({ sinceRev: 0, tables: [...new Set([...(tables as string[]), ...(tables.includes('agreements') ? ['student_events'] : [])])] });
        const filter = libroRecordFilter(claimsForYear(u, year as number, ctx.activeYear()), (t) => new Map((res.changes[t]?.upserts ?? []).map((r) => [r.id, r])));
        const data: Record<string, HeadlessRecord[]> = {};
        for (const t of tables as string[]) {
          data[t] = (res.changes[t]?.upserts ?? [])
            .filter((r) => (studentId ? r.student_id === studentId || (r.scope_type === 'student' && r.scope_id === studentId) : courseOf(r) === courseId))
            .map((r) => filter(t, r))
            .filter((r): r is HeadlessRecord => r !== null);
        }
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'archive.read', table: (tables as string[]).join(','), record_id: studentId || courseId, summary: `año=${String(year)}` }]);
        return { ok: true, data: { year, tables: data } };
      },
    },
  };
}
