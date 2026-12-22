/**
 * Anonimización previa al envío a IA externa (docs/05 §4): reemplaza nombres conocidos por
 * `[ESTUDIANTE]`/`[PERSONA]` y RUN, correos y teléfonos por marcadores. El servidor vuelve a revisar.
 */
const RUT_RE = /\b\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]\b/g;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_RE = /(?:\+?56\s?)?(?:9\s?\d{4}\s?\d{4}|\d{2}\s?\d{3}\s?\d{4})\b/g;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function anonymize(text: string, names: { value: string; tag: string }[]): string {
  let out = text.replace(EMAIL_RE, '[CORREO]').replace(RUT_RE, '[RUN]').replace(PHONE_RE, '[TELÉFONO]');
  // Primero los nombres más largos ("Ana María Soto" antes que "Ana").
  const sorted = names.filter((n) => n.value.trim().length >= 3).sort((a, b) => b.value.length - a.value.length);
  for (const n of sorted) out = out.replace(new RegExp(`(?<![\\p{L}])${escapeRe(n.value.trim())}(?![\\p{L}])`, 'giu'), n.tag);
  return out;
}

/** Nombres y apellidos sueltos de un conjunto de estudiantes, para anonimizar. */
export function studentNameParts(students: Record<string, unknown>[]): { value: string; tag: string }[] {
  const out: { value: string; tag: string }[] = [];
  for (const s of students) {
    const parts = [s.nombres, s.apellido_paterno, s.apellido_materno].filter((p): p is string => typeof p === 'string' && p.trim() !== '');
    if (parts.length) out.push({ value: parts.join(' '), tag: '[ESTUDIANTE]' });
    for (const p of parts) for (const w of p.split(/\s+/)) out.push({ value: w, tag: '[ESTUDIANTE]' });
  }
  return out;
}
