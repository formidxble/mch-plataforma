/**
 * Revisión de material por docente (`material_reviews`, DB_MATERIAL): hallazgos de calidad de un documento
 * (coherencia con los OA, errores disciplinares, estructura, redacción) y su seguimiento por UTP.
 * Solo UTP/admin leen y escriben (`material.relocate`). La auditoría histórica entra por importación; por
 * `mutate` UTP registra revisiones nuevas o actualiza el seguimiento sin reescribir los hallazgos.
 */
import { validation } from '../../shared/errors';

export const REVIEW_SEVERITIES = ['critico', 'moderado', 'limpio'] as const;
export const REVIEW_CATEGORIES = ['oa_incoherente', 'oa_numero_erroneo', 'oa_ausente', 'desfase_curso_asig', 'plantilla_copypaste', 'puntaje_inconsistente', 'error_disciplinar', 'estructura_rota', 'ortografia_redaccion'] as const;
export const FOLLOW_UPS = ['pendiente', 'conversado', 'corregido', 'descartado'] as const;

type Data = Record<string, unknown>;
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const pick = <T extends string>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);
const USER_RE = /^usr_[A-Za-z0-9_-]{1,60}$/;

function findings(v: unknown): Data[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 20).flatMap((f) => {
    if (!f || typeof f !== 'object') return [];
    const o = f as Data;
    const titulo = text(o.titulo, 160);
    if (!titulo) return [];
    return [{ categoria: pick(o.categoria, REVIEW_CATEGORIES, 'ortografia_redaccion'), severidad: pick(o.severidad, ['critico', 'moderado'] as const, 'moderado'), titulo, evidencia: text(o.evidencia, 400) }];
  });
}

/**
 * Sobre una revisión existente solo cambia el seguimiento (`follow_up`, `follow_note`); una revisión nueva
 * se arma con los campos conocidos y queda a nombre de quien la registra.
 */
export function prepareMaterialReview(d: Data, opts: { current: Data | undefined; userId: string }): Data {
  const cur = opts.current;
  if (cur) {
    const { id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...kept } = cur;
    return { ...kept, follow_up: pick(d.follow_up, FOLLOW_UPS, 'pendiente'), follow_note: text(d.follow_note, 600), follow_by: opts.userId };
  }
  const material = text(d.material_id, 60);
  if (!/^mat_[A-Za-z0-9_-]{1,56}$/.test(material)) throw validation('Indique el material revisado.', { field: 'material_id' });
  const severity = pick(d.severity, REVIEW_SEVERITIES, 'limpio');
  const fs = findings(d.findings);
  if (severity !== 'limpio' && fs.length === 0) throw validation('Registre al menos un hallazgo.', { field: 'findings' });
  const teachers = Array.isArray(d.teacher_ids) ? [...new Set(d.teacher_ids.filter((x): x is string => typeof x === 'string' && USER_RE.test(x)))].slice(0, 20) : [];
  if (!teachers.length) throw validation('Indique el o los docentes autores.', { field: 'teacher_ids' });
  const anio = Number(d.anio);
  return {
    material_id: material,
    drive_id: text(d.drive_id, 80),
    name: text(d.name, 200),
    anio: Number.isInteger(anio) && anio >= 2000 && anio <= 2100 ? anio : new Date().getFullYear(),
    ciclo: text(d.ciclo, 40),
    curso: text(d.curso, 40),
    asignatura: text(d.asignatura, 80),
    unidad: text(d.unidad, 40),
    tipo: text(d.tipo, 40),
    teacher_ids: teachers,
    teacher_names: [],
    severity,
    categories: [...new Set(fs.map((f) => f.categoria as string))],
    findings: fs,
    objetivo_declarado: text(d.objetivo_declarado, 400),
    contenido_real: text(d.contenido_real, 400),
    recomendacion: text(d.recomendacion, 600),
    highlighted: [],
    source: 'utp',
    reviewer_id: opts.userId,
    follow_up: pick(d.follow_up, FOLLOW_UPS, 'pendiente'),
    follow_note: text(d.follow_note, 600),
    follow_by: '',
  };
}
