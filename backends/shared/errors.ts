/**
 * Errores tipados del contrato unificado (docs/03-contrato-api.md §1).
 * Todo error que llega al cliente viaja como `{ ok: false, error: { code, message, details } }`.
 */
export type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_EXPIRED'
  | 'AUTH_INVALID'
  | 'FORBIDDEN'
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'READONLY_ARCHIVE'
  | 'QUOTA_BLOCKED'
  | 'RATE_LIMIT'
  | 'UPSTREAM_ERROR'
  | 'INTERNAL_ERROR';

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

export function validation(message: string, details?: Record<string, unknown>): ApiError {
  return new ApiError('VALIDATION_ERROR', message, details);
}
