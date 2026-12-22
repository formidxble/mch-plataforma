/**
 * Servicios salientes compartidos (docs/03 §2.6, docs/05 §4.2):
 * - `ai.complete`: pool multi-clave de Groq (`GROQ_KEYS`, separadas por coma, solo en PropertiesService).
 *   Exige `anonymized: true` y rechaza textos con RUT, correos o teléfonos. La bitácora guarda solo largos.
 * - `mail.send`: correo institucional solo a destinatarios del dominio permitido, con control de cuota.
 */
import { ApiError, validation } from './errors';
import { hasPerm, isAdmin, type SessionClaims } from './jwt_auth';
import type { ActionContext, ActionDef } from './router';
import type { HttpClient, MailSender } from './types';

export const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';
const MAX_PROMPT = 8000;
const MAX_RECIPIENTS = 10;

const PII_PATTERNS: [string, RegExp][] = [
  ['RUT', /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/],
  ['correo', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ['teléfono', /(?:\+?56\s?)?9[\s.-]?\d{4}[\s.-]?\d{4}\b/],
];

/** Motivos por los que un texto no está anonimizado (vacío si pasa). */
export function piiFindings(text: string): string[] {
  return PII_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
}

function requireAny(u: SessionClaims | null, perms: string[]): SessionClaims {
  if (!u || !(isAdmin(u) || perms.some((p) => hasPerm(u, p)))) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
  return u;
}

function keys(ctx: ActionContext): string[] {
  return (ctx.deps.props.get('GROQ_KEYS') ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k !== '');
}

export function aiActions(opts: { perms: string[]; http: () => HttpClient }): Record<string, ActionDef> {
  return {
    'ai.complete': {
      handler(ctx) {
        const u = requireAny(ctx.user, opts.perms);
        const prompt = ctx.payload.prompt;
        const purpose = typeof ctx.payload.purpose === 'string' ? ctx.payload.purpose.slice(0, 60) : 'general';
        if (ctx.payload.anonymized !== true) throw validation('Debe confirmar que el texto está anonimizado (anonymized: true)');
        if (typeof prompt !== 'string' || prompt.trim() === '' || prompt.length > MAX_PROMPT) throw validation(`prompt debe tener entre 1 y ${MAX_PROMPT} caracteres`);
        const found = piiFindings(prompt);
        if (found.length > 0) throw validation(`El texto contiene datos personales (${found.join(', ')}). Reemplácelos por [ESTUDIANTE], [RUN], etc.`, { found });
        const pool = keys(ctx);
        if (pool.length === 0) throw new ApiError('INTERNAL_ERROR', 'GROQ_KEYS no configurado.');

        // Rotación: comienza en la clave siguiente a la última usada; ante 429/401 prueba la siguiente.
        const start = (Number(ctx.deps.cache.get('mch:groq:next')) || 0) % pool.length;
        const http = opts.http();
        let lastStatus = 0;
        for (let i = 0; i < pool.length; i++) {
          const idx = (start + i) % pool.length;
          const res = http.request(GROQ_URL, {
            method: 'post',
            headers: { Authorization: `Bearer ${pool[idx]}` },
            json: {
              model: ctx.deps.props.get('GROQ_MODEL') || DEFAULT_GROQ_MODEL,
              temperature: 0.3,
              max_tokens: 1024,
              messages: [
                { role: 'system', content: 'Eres un asistente pedagógico de un colegio chileno. Responde en español de Chile, breve y claro. El texto viene anonimizado: no intentes inferir identidades.' },
                { role: 'user', content: prompt },
              ],
            },
          });
          lastStatus = res.status;
          if (res.status === 429 || res.status === 401 || res.status === 403) continue;
          if (res.status !== 200) break;
          ctx.deps.cache.put('mch:groq:next', String(idx + 1), 21600);
          let text = '';
          try {
            const body = JSON.parse(res.body) as { choices?: { message?: { content?: string } }[] };
            text = body.choices?.[0]?.message?.content ?? '';
          } catch {
            throw new ApiError('UPSTREAM_ERROR', 'Respuesta inesperada del servicio de IA.');
          }
          ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'ai.complete', table: '', record_id: '', summary: `proposito=${purpose} entrada=${prompt.length} salida=${text.length}` }]);
          return { ok: true, data: { text } };
        }
        if (lastStatus === 429) throw new ApiError('RATE_LIMIT', 'El servicio de IA está saturado. Reintente en unos minutos.');
        throw new ApiError('UPSTREAM_ERROR', 'El servicio de IA no respondió correctamente.');
      },
    },
  };
}

export function mailActions(opts: { perms: string[]; mail: () => MailSender }): Record<string, ActionDef> {
  return {
    'mail.send': {
      handler(ctx) {
        const u = requireAny(ctx.user, opts.perms);
        const domain = (ctx.deps.props.get('ALLOWED_DOMAIN') ?? 'andaliensur.cl').trim().toLowerCase();
        const to = ctx.payload.to;
        const subject = ctx.payload.subject;
        const body = ctx.payload.body;
        if (!Array.isArray(to) || to.length === 0 || to.length > MAX_RECIPIENTS) throw validation(`to debe tener entre 1 y ${MAX_RECIPIENTS} destinatarios`);
        const recipients = [...new Set(to.map((x) => (typeof x === 'string' ? x.trim().toLowerCase() : '')))];
        if (recipients.some((r) => !/^[a-z0-9._%+-]+@[a-z0-9.-]+$/.test(r) || !r.endsWith(`@${domain}`))) {
          throw validation(`Solo se puede escribir a cuentas @${domain}`);
        }
        if (typeof subject !== 'string' || subject.trim() === '' || subject.length > 200) throw validation('Asunto inválido');
        if (typeof body !== 'string' || body.trim() === '' || body.length > 10000) throw validation('Mensaje inválido');
        const mail = opts.mail();
        if (mail.remainingQuota() < recipients.length) throw new ApiError('RATE_LIMIT', 'Se alcanzó la cuota diaria de correos. Reintente mañana.');
        mail.send(recipients, subject.replace(/[\r\n]+/g, ' '), body);
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'mail.send', table: '', record_id: '', summary: `destinatarios=${recipients.length}` }]);
        return { ok: true, data: { sent: recipients.length } };
      },
    },
  };
}
