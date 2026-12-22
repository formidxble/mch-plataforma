/**
 * Sesión (docs/05 §1): JWT solo en memoria + `sessionStorage` (se pierde al cerrar la pestaña),
 * cierre por 20 minutos de inactividad con aviso 60 segundos antes y renovación antes de expirar.
 */
export interface SessionUser {
  id: string;
  email: string;
  nombres: string;
  apellidos: string;
  role: string;
  perms: string[];
  courses: string[];
  replacesUserId: string | null;
}

export interface Session {
  token: string;
  expiresAt: number;
  user: SessionUser;
}

const KEY = 'mch:sesion';

export function loadSession(storage: Pick<Storage, 'getItem'>, now: number): Session | null {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    if (typeof s.token !== 'string' || typeof s.expiresAt !== 'number' || !s.user || s.expiresAt <= now) return null;
    return s;
  } catch {
    return null;
  }
}

export function saveSession(storage: Pick<Storage, 'setItem'>, s: Session): void {
  storage.setItem(KEY, JSON.stringify(s));
}

export const IDLE_TIMEOUT_MS = 20 * 60_000;
export const IDLE_WARNING_MS = 60_000;
/** Renovar el token cuando le quede menos que esto. */
export const REFRESH_BEFORE_MS = 30 * 60_000;

export type IdleState = 'active' | 'warning' | 'expired';

/** Rastreador de inactividad independiente del DOM (reloj inyectable). */
export class IdleTracker {
  private last: number;
  constructor(
    private readonly now: () => number,
    private readonly timeoutMs = IDLE_TIMEOUT_MS,
    private readonly warningMs = IDLE_WARNING_MS,
  ) {
    this.last = now();
  }

  /** Registra actividad del usuario (no revive una sesión ya vencida). */
  touch(): void {
    if (this.state() !== 'expired') this.last = this.now();
  }

  state(): IdleState {
    const idle = this.now() - this.last;
    if (idle >= this.timeoutMs) return 'expired';
    if (idle >= this.timeoutMs - this.warningMs) return 'warning';
    return 'active';
  }

  /** Segundos que faltan para el cierre. */
  secondsLeft(): number {
    return Math.max(0, Math.ceil((this.timeoutMs - (this.now() - this.last)) / 1000));
  }
}

export function needsRefresh(s: Session, now: number): boolean {
  return s.expiresAt - now < REFRESH_BEFORE_MS;
}

export function displayName(u: Pick<SessionUser, 'nombres' | 'apellidos' | 'email'>): string {
  const n = `${u.nombres} ${u.apellidos}`.trim();
  return n || u.email;
}
