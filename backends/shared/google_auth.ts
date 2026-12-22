/**
 * Validación de un ID token de Google Identity Services (docs/03 §2.1, docs/05 §1).
 *
 * La firma y la vigencia las verifica Google (`tokeninfo`, adaptador en `gas_adapters.ts`): Apps Script
 * no puede verificar firmas RS256. Aquí se exige además audiencia, emisor, correo verificado y dominio
 * institucional, sin confiar solo en el sufijo del correo (`hd` debe coincidir).
 */
import { ApiError, validation } from './errors';
import type { GoogleTokenInfo } from './types';

export interface GoogleIdentity {
  /** Correo en minúsculas. */
  email: string;
  name: string;
  googleSub: string;
}

export interface GoogleCheckOptions {
  clientId: string;
  /** Dominio permitido, p. ej. `andaliensur.cl`. */
  domain: string;
  nowMs: number;
  leewaySeconds?: number;
}

const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const MAX_ID_TOKEN = 4096;

export function verifyGoogleIdToken(idToken: unknown, verifier: GoogleTokenInfo, opts: GoogleCheckOptions): GoogleIdentity {
  if (typeof idToken !== 'string' || idToken === '' || idToken.length > MAX_ID_TOKEN || idToken.split('.').length !== 3) {
    throw validation('idToken inválido', { field: 'idToken' });
  }
  if (!opts.clientId) throw new ApiError('INTERNAL_ERROR', 'GOOGLE_CLIENT_ID no configurado.');
  return checkGoogleClaims(verifier.fetch(idToken), opts);
}

export function checkGoogleClaims(c: Record<string, unknown>, opts: GoogleCheckOptions): GoogleIdentity {
  const invalid = () => new ApiError('AUTH_INVALID', 'No se pudo verificar la cuenta de Google. Vuelva a intentarlo.');
  const leeway = opts.leewaySeconds ?? 30;
  const exp = Number(c.exp);
  if (c.aud !== opts.clientId || !ISSUERS.has(String(c.iss)) || !Number.isFinite(exp) || exp * 1000 < opts.nowMs - leeway * 1000) {
    throw invalid();
  }
  if (c.email_verified !== true && c.email_verified !== 'true') throw invalid();
  const email = typeof c.email === 'string' ? c.email.trim().toLowerCase() : '';
  const domain = opts.domain.toLowerCase();
  if (!email || c.hd !== domain || !email.endsWith(`@${domain}`)) {
    throw new ApiError('FORBIDDEN', `Solo se puede ingresar con una cuenta @${domain}.`);
  }
  if (typeof c.sub !== 'string' || c.sub === '') throw invalid();
  return { email, name: typeof c.name === 'string' ? c.name.slice(0, 200) : '', googleSub: c.sub };
}
