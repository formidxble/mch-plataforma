/** Ingreso con Google y sesión propia. No usa Firebase Authentication (procesa datos solo en EE.UU.). */
import { createHmac } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { ApiError } from '../../../backends/shared/errors';
import { signJwt, verifyJwt } from '../../../backends/shared/jwt_auth';
import type { Usuario } from './politica';

const hmac = (mensaje: string, secreto: string) => createHmac('sha256', secreto).update(mensaje, 'utf8').digest();

export interface ConfigSesion { secreto: string; clienteGoogle: string; dominio: string }

export class Sesiones {
  private google = new OAuth2Client();
  constructor(private cfg: ConfigSesion) {}

  /** Verifica firma, destinatario, vigencia y dominio institucional. Devuelve el correo. */
  async correoDesdeGoogle(idToken: unknown): Promise<string> {
    if (typeof idToken !== 'string' || !idToken || !this.cfg.clienteGoogle) throw new ApiError('AUTH_INVALID', 'No se pudo validar la cuenta de Google.');
    let p;
    try {
      p = (await this.google.verifyIdToken({ idToken, audience: this.cfg.clienteGoogle })).getPayload();
    } catch {
      throw new ApiError('AUTH_INVALID', 'No se pudo validar la cuenta de Google.');
    }
    // `hd` lo firma Google y confirma que la cuenta es del Workspace del colegio.
    if (!p?.email || !p.email_verified || p.hd !== this.cfg.dominio) throw new ApiError('AUTH_INVALID', `Use su cuenta @${this.cfg.dominio}.`);
    return p.email.toLowerCase();
  }

  crear(u: Usuario): string {
    return signJwt(
      { sub: u.id, email: u.correo, role: u.perfil, perms: [], courses: [], replacesUserId: null, sessionVer: u.sesionVer },
      { secret: this.cfg.secreto, hmac, nowMs: Date.now() },
    );
  }

  /** La sesión solo identifica. Perfil, cursos y vigencia se releen de la base en cada solicitud. */
  verificar(token: unknown): { id: string; ver: number } {
    const c = verifyJwt(token, { secret: this.cfg.secreto, hmac, nowMs: Date.now() });
    return { id: c.sub, ver: c.sessionVer };
  }
}
