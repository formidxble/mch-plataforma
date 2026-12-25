/**
 * Enrutador unificado del contrato HTTP/JSON (docs/03). Lógica pura: recibe el cuerpo/parámetros y
 * devuelve el objeto de respuesta; `gas_app.ts` lo envuelve en `doGet`/`doPost` de Apps Script.
 *
 * Fase 0: expone `health`, `sync`, `mutate` y `admin.diagnostico`. Hasta que cada servicio implemente sus políticas RBAC por
 * tabla, curso y confidencialidad (Fases 1-3), la política por defecto solo permite `sync`/`mutate`
 * a administradores (seguro por defecto).
 */
import { appendAudit, mutationAuditEntries, type AuditEntry } from './audit';
import { ApiError, isApiError, validation, type ErrorCode } from './errors';
import { isAdmin, verifyJwt, type SessionClaims } from './jwt_auth';
import { bookPropertyKey, findTableBook, type BookDef, type HeadlessSchema, type ServiceName } from './schema';
import { HeadlessBook, type EngineDeps, type HeadlessRecord, type MutateOp, type RecordFilter } from './sheets_engine';
import type { HmacSha256, PropertyStore } from './types';

export interface ApiSuccess {
  ok: true;
  rev?: number;
  data: unknown;
}

export interface ApiFailure {
  ok: false;
  error: { code: ErrorCode; message: string; details?: Record<string, unknown> };
}

export type ApiResponse = ApiSuccess | ApiFailure;

export interface AccessContext {
  action: 'sync' | 'mutate';
  book: BookDef;
  tables: string[];
  ops?: MutateOp[];
  /**
   * Registros vigentes (no eliminados) de una tabla del libro, leídos una vez por solicitud.
   * Para políticas por dueño de fila: exigir además `op.expectedRev === actual.rev`, así el control
   * optimista del motor garantiza que el registro no cambió entre esta revisión y la escritura.
   */
  current(table: string): Map<string, HeadlessRecord>;
}

/** Contexto que reciben las acciones propias de cada servicio (p. ej. `auth.*` en API_CORE). */
export interface ActionContext {
  payload: Record<string, unknown>;
  /** `null` solo en acciones públicas. */
  user: SessionClaims | null;
  service: ServiceName;
  schema: HeadlessSchema;
  deps: RouterConfig['deps'];
  /** Abre un libro atendido por este backend (año activo si es anual y no se indica). */
  openBook(bookKey: string, year?: unknown): HeadlessBook;
  activeYear(): number;
  /** Escribe en la bitácora del año; nunca lanza (fallas quedan en logs). */
  audit(entries: Omit<AuditEntry, 'timestamp' | 'service'>[]): void;
}

export interface ActionDef {
  /** Acción sin JWT (p. ej. `auth.bootstrap`, `auth.loginGoogle`). Por defecto exige sesión. */
  public?: boolean;
  handler(ctx: ActionContext): ApiSuccess;
}

export interface RouterConfig {
  service: ServiceName;
  version: string;
  schema: HeadlessSchema;
  /** Libros que este backend atiende vía sync/mutate. */
  servedBooks: string[];
  deps: EngineDeps & { props: PropertyStore; hmac: HmacSha256 };
  /** Política de acceso por acción/libro/tablas. Por defecto: solo administradores. */
  authorize?: (user: SessionClaims, ctx: AccessContext) => boolean;
  /**
   * Ajusta las operaciones ya autorizadas antes de escribir (sellar autor, forzar confidencialidad,
   * convertir un PIN en hash). Puede lanzar `VALIDATION_ERROR`.
   */
  prepareOps?: (user: SessionClaims, ctx: AccessContext) => MutateOp[];
  /** Filtro de filas por usuario aplicado en `sync` (confidencialidad, alcance de cursos). */
  /** `current`: registros vigentes de otras tablas del mismo libro, por si el acceso a un registro depende de otro. */
  recordFilter?: (user: SessionClaims, current: AccessContext['current']) => RecordFilter | undefined;
  minSessionVer?: (sub: string) => number | null;
  /** Acciones propias del servicio, además de `health`, `sync`, `mutate` y `admin.diagnostico`. */
  actions?: Record<string, ActionDef>;
  /** Acciones públicas por GET (p. ej. `public.webFeed`). Reciben los parámetros de la URL como `payload`. */
  getActions?: Record<string, (ctx: ActionContext) => ApiSuccess>;
  logger?: { error(...args: unknown[]): void; warn(...args: unknown[]): void };
}

/** Cabe un archivo de 10 MiB en base64 (~13,98 M caracteres) más el sobre JSON. */
const MAX_BODY_CHARS = 14_500_000;

export function createRouter(cfg: RouterConfig) {
  const logger = cfg.logger ?? console;
  const authorize = cfg.authorize ?? ((user: SessionClaims) => isAdmin(user));
  const actions = cfg.actions ?? {};

  function context(payload: Record<string, unknown>, user: SessionClaims | null): ActionContext {
    return {
      payload,
      user,
      service: cfg.service,
      schema: cfg.schema,
      deps: cfg.deps,
      openBook: (bookKey, year) => {
        const book = cfg.schema.books[bookKey];
        if (!book || !cfg.servedBooks.includes(bookKey)) throw new Error(`Libro no atendido por ${cfg.service}: ${bookKey}`);
        return openBook(book, year);
      },
      activeYear: () => resolveYear(undefined),
      audit: (entries) => writeAudit(entries.map((e) => ({ ...e, timestamp: cfg.deps.clock.now(), service: cfg.service }))),
    };
  }

  function handleGet(params: Record<string, string | undefined>): ApiResponse {
    return respond(() => {
      const action = params.action ?? 'health';
      if (action === 'health') return health();
      const getAction = cfg.getActions && Object.prototype.hasOwnProperty.call(cfg.getActions, action) ? cfg.getActions[action] : undefined;
      if (getAction) return getAction(context({ ...params }, null));
      throw validation(`Acción GET desconocida: ${action}`);
    });
  }

  function handlePost(body: string | undefined): ApiResponse {
    return respond(() => {
      if (typeof body !== 'string' || body === '' || body.length > MAX_BODY_CHARS) throw validation('Cuerpo de solicitud vacío o demasiado grande');
      let req: { action?: unknown; token?: unknown; payload?: unknown };
      try {
        req = JSON.parse(body) as typeof req;
      } catch {
        throw validation('El cuerpo no es JSON válido');
      }
      if (!req || typeof req !== 'object') throw validation('Solicitud inválida');
      if (req.action === 'health') return health();
      const custom = typeof req.action === 'string' && Object.prototype.hasOwnProperty.call(actions, req.action) ? actions[req.action] : undefined;
      const payload = (req.payload && typeof req.payload === 'object' && !Array.isArray(req.payload) ? req.payload : {}) as Record<string, unknown>;
      if (custom?.public) return custom.handler(context(payload, null));

      const user = verifyJwt(req.token, {
        secret: cfg.deps.props.get('JWT_SECRET') ?? '',
        hmac: cfg.deps.hmac,
        nowMs: cfg.deps.clock.now(),
        ...(cfg.minSessionVer ? { minSessionVer: cfg.minSessionVer } : {}),
      });
      if (custom) return custom.handler(context(payload, user));

      switch (req.action) {
        case 'sync':
          return doSync(user, payload);
        case 'mutate':
          return doMutate(user, payload);
        case 'admin.diagnostico':
          return diagnostico(user);
        default:
          throw validation(`Acción desconocida: ${String(req.action)}`);
      }
    });
  }

  function health(): ApiSuccess {
    return { ok: true, data: { service: cfg.service, version: cfg.version, time: cfg.deps.clock.now() } };
  }

  /**
   * Solo administradores: qué libros y bitácora tiene configurados este backend (solo presencia, nunca IDs ni secretos).
   * Si el token se verificó, `JWT_SECRET` coincide con el de quien lo firmó.
   */
  function diagnostico(user: SessionClaims): ApiSuccess {
    if (!isAdmin(user)) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
    const year = resolveYear(undefined);
    const books: Record<string, boolean> = {};
    for (const key of cfg.servedBooks) {
      const book = cfg.schema.books[key];
      if (book) books[key] = cfg.deps.props.get(bookPropertyKey(book, book.sharding === 'yearly' ? year : undefined)) !== null;
    }
    const auditBook = cfg.schema.books.DB_AUDIT;
    const audit = auditBook ? cfg.deps.props.get(bookPropertyKey(auditBook, santiagoYear(cfg.deps.clock.now()))) !== null : false;
    return { ok: true, data: { service: cfg.service, version: cfg.version, activeYear: year, books, audit, jwt: true } };
  }

  function doSync(user: SessionClaims, payload: Record<string, unknown>): ApiSuccess {
    const tables = payload.tables;
    if (!Array.isArray(tables) || tables.length === 0 || !tables.every((t) => typeof t === 'string')) {
      throw validation('tables debe ser una lista no vacía de nombres de tabla');
    }
    const book = resolveBook(tables as string[]);
    const hb = openBook(book, payload.year);
    guard(user, { action: 'sync', book, tables: tables as string[], current: currentReader(hb) });
    const filter = cfg.recordFilter?.(user, currentReader(hb));
    const res = hb.sync({ sinceRev: (payload.sinceRev as number | undefined) ?? 0, tables: tables as string[], ...(filter ? { filter } : {}) });
    return { ok: true, rev: res.rev, data: res };
  }

  function doMutate(user: SessionClaims, payload: Record<string, unknown>): ApiSuccess {
    const ops = payload.ops;
    if (!Array.isArray(ops) || ops.length === 0) throw validation('ops debe ser una lista no vacía');
    const tables = [...new Set(ops.map((o) => (o && typeof o === 'object' ? (o as MutateOp).table : undefined)))];
    if (!tables.every((t) => typeof t === 'string')) throw validation('Cada operación debe indicar su tabla');
    const book = resolveBook(tables as string[]);
    const hb = openBook(book, payload.year);
    const access: AccessContext = { action: 'mutate', book, tables: tables as string[], ops: ops as MutateOp[], current: currentReader(hb) };
    guard(user, access);
    const finalOps = cfg.prepareOps ? cfg.prepareOps(user, access) : (ops as MutateOp[]);
    const result = hb.mutate(finalOps, { userId: user.sub });
    audit(user, result);
    return { ok: true, rev: result.rev, data: { results: result.results } };
  }

  /** Todas las tablas de una solicitud deben pertenecer a un mismo libro atendido (rev independiente por libro). */
  function resolveBook(tables: string[]): BookDef {
    let book: BookDef | undefined;
    for (const t of tables) {
      const b = findTableBook(cfg.schema, t);
      if (!b || !cfg.servedBooks.includes(b.key)) throw validation(`Tabla no disponible en ${cfg.service}: ${t}`);
      if (book && book.key !== b.key) throw validation('Las tablas de una misma solicitud deben pertenecer a un mismo libro');
      book = b;
    }
    return book as BookDef;
  }

  function currentReader(hb: HeadlessBook): AccessContext['current'] {
    const cache = new Map<string, Map<string, HeadlessRecord>>();
    return (table) => {
      let m = cache.get(table);
      if (!m) {
        m = new Map((hb.sync({ sinceRev: 0, tables: [table] }).changes[table]?.upserts ?? []).map((r) => [r.id, r]));
        cache.set(table, m);
      }
      return m;
    };
  }

  function guard(user: SessionClaims, ctx: AccessContext): void {
    const adminOnly = ctx.tables.some((t) => ctx.book.tables[t]?.adminOnly);
    if ((adminOnly && !isAdmin(user)) || !authorize(user, ctx)) {
      throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
    }
  }

  function openBook(book: BookDef, rawYear: unknown): HeadlessBook {
    const year = book.sharding === 'yearly' ? resolveYear(rawYear) : undefined;
    const id = cfg.deps.props.get(bookPropertyKey(book, year));
    if (!id) throw validation(`No existe el libro ${book.key}${year ? ` del año ${year}` : ''}.`);
    return new HeadlessBook(book, id, cfg.deps, cfg.schema.engine);
  }

  function resolveYear(raw: unknown): number {
    if (raw !== undefined && raw !== null) {
      if (!Number.isInteger(raw) || (raw as number) < 2000 || (raw as number) > 2100) throw validation('year inválido');
      return raw as number;
    }
    const active = Number(cfg.deps.props.get('ACTIVE_YEAR'));
    return Number.isInteger(active) && active > 2000 ? active : santiagoYear(cfg.deps.clock.now());
  }

  /** La bitácora se escribe después de liberar el lock; si falla, se registra en logs sin revertir la mutación. */
  function audit(user: SessionClaims, result: ReturnType<HeadlessBook['mutate']>): void {
    writeAudit(mutationAuditEntries(cfg.service, user, result, cfg.deps.clock.now()));
  }

  function writeAudit(entries: AuditEntry[]): void {
    if (entries.length === 0) return;
    const auditBook = cfg.schema.books.DB_AUDIT;
    if (!auditBook) return;
    const id = cfg.deps.props.get(bookPropertyKey(auditBook, santiagoYear(cfg.deps.clock.now())));
    if (!id) {
      logger.warn(`[${cfg.service}] DB_AUDIT del año no configurado: operación sin bitácora`);
      return;
    }
    try {
      appendAudit(cfg.deps.sheets, id, cfg.schema, entries);
    } catch (err) {
      logger.error(`[${cfg.service}] No se pudo escribir la bitácora`, err);
    }
  }

  function respond(fn: () => ApiSuccess): ApiResponse {
    try {
      return fn();
    } catch (err) {
      if (isApiError(err)) {
        const error: ApiFailure['error'] = { code: err.code, message: err.message };
        if (err.details) error.details = err.details;
        return { ok: false, error };
      }
      logger.error(`[${cfg.service}] Error interno`, err);
      return { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor.' } };
    }
  }

  /**
   * Ejecuta una acción propia desde el servidor (tareas programadas), con un usuario de sistema.
   * Nunca se expone por HTTP.
   */
  function invoke(action: string, payload: Record<string, unknown>, user: SessionClaims): ApiResponse {
    return respond(() => {
      const def = Object.prototype.hasOwnProperty.call(actions, action) ? actions[action] : undefined;
      if (!def) throw validation(`Acción desconocida: ${action}`);
      return def.handler(context(payload, user));
    });
  }

  return { handleGet, handlePost, invoke };
}

/** Usuario de sistema para tareas programadas (`tareaDiaria`). */
export const SYSTEM_USER: SessionClaims = {
  sub: 'usr_sistema',
  email: '',
  role: 'admin',
  perms: ['core.admin'],
  courses: ['*'],
  replacesUserId: null,
  sessionVer: 0,
  iss: 'mch-plataforma',
  iat: 0,
  exp: 0,
};

/**
 * Año calendario en America/Santiago. El cambio de año siempre ocurre en horario de verano chileno
 * (UTC-3), así que basta desplazar 3 horas para ubicar exactamente la medianoche del 31-dic.
 */
export function santiagoYear(nowMs: number): number {
  return new Date(nowMs - 3 * 60 * 60 * 1000).getUTCFullYear();
}
