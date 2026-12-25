/**
 * Cliente HTTP único para los 3 Web Apps (docs/03 §1): `POST` con `text/plain` (sin preflight CORS),
 * sobre `{ action, token, reqId, payload }` y errores tipados.
 */
export type Service = 'API_CORE' | 'API_LIBRO' | 'API_MATERIAL';

export const AUTH_CODES = new Set(['AUTH_REQUIRED', 'AUTH_EXPIRED', 'AUTH_INVALID']);

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Envía el cuerpo ya serializado y devuelve el texto de la respuesta. Inyectable para pruebas y E2E. */
export type Transport = (service: Service, body: string) => Promise<string>;

export function fetchTransport(urls: Record<Service, string | undefined>, timeoutMs = 60_000): Transport {
  return async (service, body) => {
    const url = urls[service];
    if (!url) throw new ApiError('INTERNAL_ERROR', `Falta configurar la dirección de ${service}.`);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, redirect: 'follow', signal: ctrl.signal, credentials: 'omit' });
      if (!res.ok) throw new ApiError('UPSTREAM_ERROR', `El servidor respondió ${res.status}. Intente de nuevo.`);
      return await res.text();
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError('UPSTREAM_ERROR', 'Sin conexión con el servidor. Revise su conexión e intente de nuevo.');
    } finally {
      clearTimeout(timer);
    }
  };
}

export interface ApiResult<T> {
  data: T;
  rev?: number;
}

function reqId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export class ApiClient {
  constructor(
    private readonly transport: Transport,
    private readonly getToken: () => string | null,
    private readonly onAuthError: (code: string) => void = () => {},
  ) {}

  async call<T = Record<string, unknown>>(service: Service, action: string, payload: Record<string, unknown> = {}): Promise<ApiResult<T>> {
    const token = this.getToken();
    const body = JSON.stringify({ action, ...(token ? { token } : {}), reqId: reqId(), payload });
    const text = await this.transport(service, body);
    let parsed: { ok?: boolean; data?: T; rev?: number; error?: { code?: string; message?: string; details?: Record<string, unknown> } };
    try {
      parsed = JSON.parse(text) as typeof parsed;
    } catch {
      throw new ApiError('UPSTREAM_ERROR', 'Respuesta inválida del servidor.');
    }
    if (parsed.ok === true) return { data: parsed.data as T, ...(typeof parsed.rev === 'number' ? { rev: parsed.rev } : {}) };
    const code = parsed.error?.code ?? 'INTERNAL_ERROR';
    if (AUTH_CODES.has(code)) this.onAuthError(code);
    throw new ApiError(code, parsed.error?.message ?? 'Error inesperado.', parsed.error?.details);
  }
}

/** Mensaje para mostrar al usuario según el código (docs/03 §1). */
export function friendlyError(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Ocurrió un error inesperado.';
  switch (err.code) {
    case 'CONFLICT':
      return 'Otra persona modificó este registro. Se actualizaron los datos: revise y vuelva a guardar.';
    case 'FORBIDDEN':
      return 'No tiene permiso para esta acción.';
    case 'READONLY_ARCHIVE':
      return 'Este año escolar está cerrado y es solo de consulta. Si ya empezó el año nuevo, recargue la página para trabajar en él.';
    case 'QUOTA_BLOCKED':
      return 'Las subidas de archivos están pausadas por falta de espacio en Drive. Los registros de texto siguen funcionando.';
    case 'RATE_LIMIT':
    case 'UPSTREAM_ERROR':
      return err.message || 'Servicio ocupado. Intente de nuevo en unos segundos.';
    default:
      return err.message;
  }
}
