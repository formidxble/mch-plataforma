/** Documentos de estudiantes (`evidences`, docs/09): tipos, versiones, actas firmadas y vencimientos. Lógica pura. */
import type { TipoDocumento } from './libroConfig';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export const KIND_ACTA = 'acta_firmada';

export const TIPOS_DOCUMENTO: TipoDocumento[] = [
  { id: 'documento', label: 'Documento general' },
  { id: 'informe', label: 'Informe' },
  { id: 'informe_familia', label: 'Informe a la familia' },
  { id: 'informe_psicopedagogico', label: 'Informe psicopedagógico' },
  { id: 'evaluacion_diagnostica', label: 'Evaluación diagnóstica' },
  { id: 'evaluacion_fonoaudiologica', label: 'Evaluación fonoaudiológica' },
  { id: 'pai', label: 'PAI (documento)' },
  { id: 'paci', label: 'PACI (documento)' },
  { id: 'autorizacion', label: 'Autorización de la familia' },
  { id: 'derivacion', label: 'Derivación' },
  { id: 'certificado_medico', label: 'Certificado médico' },
  { id: 'justificativo', label: 'Justificativo' },
  { id: KIND_ACTA, label: 'Acta o carta firmada' },
  { id: 'respaldo', label: 'Respaldo de un registro' },
  { id: 'otro', label: 'Otro' },
];

/** Rótulo del tipo: predeterminado, agregado por el colegio o el texto que traía la plataforma anterior. */
export function tipoDocumento(kind: unknown, propios: TipoDocumento[] = []): string {
  const k = s(kind);
  return [...propios, ...TIPOS_DOCUMENTO].find((t) => t.id === k)?.label ?? (k ? k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' ') : 'Documento');
}

export const esActa = (e: Rec) => e.kind === KIND_ACTA || /^acta\b.*firmad/i.test(s(e.kind));

/** Estudiantes a los que corresponde un documento (uno, o varios en las actas de todo un grupo). */
export function estudiantesDe(e: Rec): string[] {
  const varios = strs(e.student_ids);
  if (varios.length) return varios;
  const uno = s(e.student_id) || (e.scope_type === 'student' ? s(e.scope_id) : '');
  return uno ? [uno] : [];
}
export const documentosDe = (list: Rec[], studentId: string): Rec[] => list.filter((e) => estudiantesDe(e).includes(studentId));

// ---------- Versiones ----------

/** Solo la última versión de cada documento. */
export const vigentes = (list: Rec[]): Rec[] => {
  const ids = new Set(list.map((e) => e.id));
  return list.filter((e) => !e.reemplazado_por || !ids.has(s(e.reemplazado_por)));
};

/** Versiones anteriores de un documento, de la más nueva a la más antigua. */
export function anteriores(list: Rec[], doc: Rec): Rec[] {
  const porId = new Map(list.map((e) => [e.id, e]));
  const out: Rec[] = [];
  let cur = porId.get(s(doc.reemplaza_a));
  while (cur && !out.includes(cur) && cur.id !== doc.id) {
    out.push(cur);
    cur = porId.get(s(cur.reemplaza_a));
  }
  return out;
}

export const sinMeta = ({ id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, restricted: _x, ...rest }: Rec): Record<string, unknown> => rest;
export const opDoc = (e: Rec, patch: Record<string, unknown>): MutateOp => ({ table: 'evidences', op: 'upsert', id: e.id, expectedRev: e.rev, data: { ...sinMeta(e), ...patch } });

/** Datos de `files.upload` de la versión nueva: hereda estudiante, curso, tipo, título, área y confidencialidad. */
export function datosVersion(old: Rec, file: { name: string; type: string }, id: string): Record<string, unknown> {
  const out: Record<string, unknown> = { id, name: file.name, mimeType: file.type || 'application/octet-stream' };
  for (const k of ['scope_type', 'scope_id', 'student_id', 'course_id', 'event_id', 'kind', 'title', 'confidentiality', 'area']) if (s(old[k])) out[k] = s(old[k]);
  if (strs(old.shared_with).length) out.shared_with = strs(old.shared_with);
  return out;
}

/** Enlaza la versión nueva con la anterior, que se conserva. */
export function opsReemplazo(old: Rec, nuevo: Rec, hoy: string): MutateOp[] {
  const heredado: Record<string, unknown> = {};
  for (const k of ['student_ids', 'carta_ids', 'vence']) if (old[k] !== undefined) heredado[k] = old[k];
  return [opDoc(nuevo, { ...heredado, date: hoy, reemplaza_a: old.id, version: (Number(old.version) || 1) + 1 }), opDoc(old, { reemplazado_por: nuevo.id, version: Number(old.version) || 1 })];
}

// ---------- Actas ----------

export interface DestinoActa {
  students: { id: string; courseId: string }[];
  /** Cartas a las que respalda. */
  cartaIds: string[];
}

/** Campos de asignación de un acta: a un estudiante, o a varios del mismo curso (`student_ids`). */
export function asignacionActa(d: DestinoActa): Record<string, unknown> {
  const [uno] = d.students;
  if (!uno) throw new Error('El acta necesita al menos un estudiante.');
  if (d.students.length === 1) return { scope_type: 'student', scope_id: uno.id, student_id: uno.id, student_ids: [], course_id: uno.courseId, event_id: d.cartaIds[0] ?? '', carta_ids: d.cartaIds };
  if (d.students.some((x) => x.courseId !== uno.courseId)) throw new Error('Un acta de varios estudiantes debe ser de un mismo curso.');
  return { scope_type: 'course', scope_id: uno.courseId, student_id: '', student_ids: d.students.map((x) => x.id), course_id: uno.courseId, event_id: '', carta_ids: d.cartaIds };
}

export const cartasDeActa = (e: Rec): string[] => [...new Set([s(e.event_id), ...strs(e.carta_ids)].filter(Boolean))];

/** Cambia los estudiantes de un acta dejando en `historial_asignacion` de quién era, quién la cambió y cuándo. */
export function opReasignar(acta: Rec, d: DestinoActa, userId: string, now: number): MutateOp {
  const previo = { at: now, by: userId, student_ids: estudiantesDe(acta), course_id: s(acta.course_id), carta_ids: cartasDeActa(acta) };
  return opDoc(acta, { ...asignacionActa(d), historial_asignacion: [...(Array.isArray(acta.historial_asignacion) ? acta.historial_asignacion : []), previo] });
}

/** ¿Puede cambiar este documento? Quien lo subió o `libro.edit_fichas`, con acceso al contenido (igual que el servidor). */
export function puedeEditarDoc(u: { id: string; role: string; perms: string[] }, e: Rec): boolean {
  if (e.restricted === true) return false;
  const edita = u.role === 'admin' || u.perms.includes('libro.edit_fichas');
  return edita || (e.uploaded_by === u.id && u.perms.includes('libro.create_events'));
}

export type Vista = 'pdf' | 'imagen' | 'texto' | 'word' | 'otro';
export function vistaDe(mime: string, name: string): Vista {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (/^image\/(png|jpeg|webp|gif)$/.test(mime)) return 'imagen';
  if (mime === 'text/plain' || ext === 'txt') return 'texto';
  if (ext === 'docx' || mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'word';
  return 'otro';
}

/** Párrafos de un `word/document.xml` (las celdas de una fila van juntas). Solo texto: es una vista rápida, no fiel. */
export function textoWord(xml: string): string[] {
  const dec = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
  const parrafo = (x: string) => dec([...x.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/g)].map((m) => m[1] ?? (m[0].startsWith('<w:br') ? '\n' : ' ')).join(''));
  const filas = xml.replace(/<w:tr\b[\s\S]*?<\/w:tr>/g, (tr) => {
    const celdas = tr.split(/<\/w:tc>/).map((c) => [...c.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => parrafo(p[0])).join(' ').trim());
    const t = celdas.filter(Boolean).join(' | ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<w:p ><w:t>${t}</w:t></w:p>`;
  });
  return [...filas.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => parrafo(p[0]).trim()).filter(Boolean);
}
