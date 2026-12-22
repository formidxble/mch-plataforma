import { createServer, type IncomingMessage, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Firestore } from '@google-cloud/firestore';
import { ApiError, isApiError, validation, type ErrorCode } from '../../../backends/shared/errors';
import type { Usuario } from './politica';
import { Repositorio } from './repositorio';
import { Sesiones, type ConfigSesion } from './sesion';

export interface Config extends ConfigSesion { demo: boolean; carpetaPublica: string }

const HTTP: Partial<Record<ErrorCode, number>> = { AUTH_REQUIRED: 401, AUTH_EXPIRED: 401, AUTH_INVALID: 401, FORBIDDEN: 403, VALIDATION_ERROR: 400, CONFLICT: 409 };
const ESTATICOS: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/estilos.css': ['estilos.css', 'text/css; charset=utf-8'],
};
const SEGURIDAD = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' https://accounts.google.com/gsi/style; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'Cache-Control': 'no-store',
};

export function crearServidor(db: Firestore, cfg: Config): Server {
  const sesiones = new Sesiones(cfg);

  async function autenticar(req: IncomingMessage, repo: Repositorio): Promise<Usuario> {
    const { id, ver } = sesiones.verificar(/^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]);
    const u = await repo.usuario(id);
    if (!u?.activo || u.sesionVer !== ver) throw new ApiError('AUTH_INVALID', 'Su sesión ya no es válida. Vuelva a ingresar.');
    return u;
  }

  async function api(req: IncomingMessage, ruta: string, repo: Repositorio): Promise<unknown> {
    const partes = ruta.split('/').slice(2);
    const clave = `${req.method} ${partes[0] ?? ''}`;

    if (clave === 'GET config') {
      return { demo: cfg.demo, clienteGoogle: cfg.clienteGoogle, ...(cfg.demo ? { perfiles: await repo.usuariosDemo() } : {}) };
    }
    if (clave === 'POST ingresar') {
      const b = await cuerpo(req);
      const u = cfg.demo ? await repo.usuario(String(b.usuarioDemo ?? '')) : await repo.usuarioPorCorreo(await sesiones.correoDesdeGoogle(b.idToken));
      if (!u?.activo) throw new ApiError('AUTH_INVALID', 'Su cuenta no está habilitada. Pida acceso a la administración.');
      await repo.anotar(u, 'ingresar', '', {});
      return { token: sesiones.crear(u), usuario: { id: u.id, nombre: u.nombre, perfil: u.perfil } };
    }

    const u = await autenticar(req, repo);
    const [recurso, id = '', sub, eventoId = '', accion] = partes;
    if (req.method === 'GET' && recurso === 'cursos' && partes.length === 1) return repo.cursos(u);
    if (req.method === 'GET' && recurso === 'bitacora' && partes.length === 1) return repo.bitacora(u);
    if (recurso === 'estudiantes') {
      if (req.method === 'GET' && partes.length === 2) return repo.ficha(u, id);
      if (req.method === 'POST' && partes.length === 3 && sub === 'exportar') return repo.exportarTitular(u, id);
      if (req.method === 'POST' && partes.length === 3 && sub === 'eventos') return repo.crear(u, id, await cuerpo(req));
      if (req.method === 'POST' && partes.length === 5 && sub === 'eventos' && accion === 'corregir') return repo.corregir(u, id, eventoId, await cuerpo(req));
      if (req.method === 'POST' && partes.length === 5 && sub === 'eventos' && accion === 'anular') return repo.anular(u, id, eventoId, await cuerpo(req));
    }
    throw validation('Ruta desconocida.');
  }

  return createServer(async (req, res) => {
    const ruta = (req.url ?? '/').split('?')[0]!;
    const responder = (estado: number, tipo: string, texto: string | Buffer, extra: Record<string, string> = {}) =>
      res.writeHead(estado, { ...SEGURIDAD, 'Content-Type': tipo, ...extra }).end(texto);
    const json = (estado: number, obj: unknown, extra = {}) => responder(estado, 'application/json; charset=utf-8', JSON.stringify(obj), extra);
    try {
      if (!ruta.startsWith('/api/')) {
        const f = req.method === 'GET' && Object.hasOwn(ESTATICOS, ruta) ? ESTATICOS[ruta] : undefined;
        return f ? responder(200, f[1], await readFile(join(cfg.carpetaPublica, f[0]))) : responder(404, 'text/plain; charset=utf-8', 'No encontrado');
      }
      const repo = new Repositorio(db);
      const data = await api(req, ruta, repo);
      json(200, { ok: true, data }, cfg.demo ? { 'X-Lecturas': String(repo.lecturas) } : {});
    } catch (err) {
      if (isApiError(err)) return json(HTTP[err.code] ?? 500, { ok: false, error: { code: err.code, message: err.message, details: err.details } });
      // Solo el tipo de error: el mensaje podría arrastrar datos de un estudiante a los registros de Google Cloud.
      console.error('Error interno', err instanceof Error ? err.name : typeof err, (err as { code?: unknown }).code ?? '');
      json(500, { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor.' } });
    }
  });
}

async function cuerpo(req: IncomingMessage): Promise<Record<string, unknown>> {
  const partes: Buffer[] = [];
  let n = 0;
  for await (const p of req) {
    n += (p as Buffer).length;
    if (n > 200_000) throw validation('Solicitud demasiado grande.');
    partes.push(p as Buffer);
  }
  try {
    const v = JSON.parse(Buffer.concat(partes).toString('utf8') || '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch { /* se informa abajo */ }
  throw validation('El cuerpo no es JSON válido.');
}
