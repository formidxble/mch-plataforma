/** Revisión de material por docente (sin interfaz, para poder probarlo): etiquetas, filtros y resumen por docente. */
import type { Rec } from './sync';

export const SEVERITY = {
  critico: { label: 'Crítico', tone: 'danger' },
  moderado: { label: 'Moderado', tone: 'warn' },
  limpio: { label: 'Sin errores relevantes', tone: 'ok' },
} as const;
export type Severity = keyof typeof SEVERITY;
export const severityOf = (v: unknown): Severity => (v === 'critico' || v === 'moderado' ? v : 'limpio');

export const CATEGORY_LABEL: Record<string, string> = {
  oa_incoherente: 'Incoherencia OA ↔ Contenido',
  oa_numero_erroneo: 'N° de OA erróneo (MINEDUC)',
  oa_ausente: 'Sin OA / objetivo declarado',
  desfase_curso_asig: 'Desfase curso / asignatura',
  plantilla_copypaste: 'Plantilla mal copiada',
  puntaje_inconsistente: 'Puntaje inconsistente',
  error_disciplinar: 'Error conceptual / disciplinar',
  estructura_rota: 'Ítems incompletos / duplicados',
  ortografia_redaccion: 'Ortografía / redacción',
};
/** Etiqueta corta para las tarjetas de docente. */
export const CATEGORY_SHORT: Record<string, string> = {
  oa_incoherente: 'OA incoherente',
  oa_numero_erroneo: 'N° OA erróneo',
  oa_ausente: 'Sin OA',
  desfase_curso_asig: 'Desfase curso',
  plantilla_copypaste: 'Copy-paste',
  puntaje_inconsistente: 'Puntaje erróneo',
  error_disciplinar: 'Error disciplinar',
  estructura_rota: 'Estructura rota',
  ortografia_redaccion: 'Ortografía',
};
export const categoryLabel = (c: string) => CATEGORY_LABEL[c] ?? c;

export const FOLLOW_UP = [
  { value: 'pendiente', label: 'Por conversar' },
  { value: 'conversado', label: 'Conversado' },
  { value: 'corregido', label: 'Corregido' },
  { value: 'descartado', label: 'Descartado' },
] as const;
export const followLabel = (v: unknown) => FOLLOW_UP.find((f) => f.value === v)?.label ?? 'Por conversar';

const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** «1 crítico», «3 críticos». */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export interface Finding {
  categoria: string;
  severidad: string;
  titulo: string;
  evidencia: string;
}
export function findingsOf(r: Rec): Finding[] {
  return Array.isArray(r.findings) ? (r.findings as Finding[]).filter((f) => f && typeof f.titulo === 'string') : [];
}

/** Docentes de una revisión: id de usuario o, si no se vinculó, `nombre:<texto>`. */
export function teacherKeys(r: Rec): string[] {
  return [...arr(r.teacher_ids), ...arr(r.teacher_names).map((n) => `nombre:${n}`)];
}
export const keyName = (key: string, nameOf: (id: string) => string) => (key.startsWith('nombre:') ? key.slice(7) : nameOf(key) || key);

export interface ReviewFilters {
  q: string;
  anio: string;
  ciclo: string;
  asignatura: string;
  severidad: '' | 'errores' | Severity;
}
export const EMPTY_REVIEW_FILTERS: ReviewFilters = { q: '', anio: '', ciclo: '', asignatura: '', severidad: '' };

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function filterReviews(list: Rec[], f: ReviewFilters, nameOf: (id: string) => string): Rec[] {
  const q = norm(f.q.trim());
  return list.filter((r) => {
    if (f.anio && String(r.anio) !== f.anio) return false;
    if (f.ciclo && r.ciclo !== f.ciclo) return false;
    if (f.asignatura && r.asignatura !== f.asignatura) return false;
    const sev = severityOf(r.severity);
    if (f.severidad === 'errores' ? sev === 'limpio' : f.severidad && sev !== f.severidad) return false;
    if (!q) return true;
    const hay = [str(r.name), str(r.curso), str(r.asignatura), str(r.tipo), str(r.recomendacion), ...teacherKeys(r).map((k) => keyName(k, nameOf)), ...findingsOf(r).flatMap((x) => [x.titulo, x.evidencia, categoryLabel(x.categoria)])].join(' ');
    return norm(hay).includes(q);
  });
}

export interface TeacherSummary {
  key: string;
  name: string;
  total: number;
  criticos: number;
  moderados: number;
  limpios: number;
  conErrores: number;
  tasa: number;
  porConversar: number;
  categories: [string, number][];
}

export function counts(list: Rec[]): { total: number; criticos: number; moderados: number; limpios: number; conErrores: number; tasa: number; porConversar: number } {
  const criticos = list.filter((r) => severityOf(r.severity) === 'critico').length;
  const moderados = list.filter((r) => severityOf(r.severity) === 'moderado').length;
  const conErrores = criticos + moderados;
  return {
    total: list.length,
    criticos,
    moderados,
    limpios: list.length - conErrores,
    conErrores,
    tasa: list.length ? Math.round((conErrores / list.length) * 100) : 0,
    porConversar: list.filter((r) => severityOf(r.severity) !== 'limpio' && (r.follow_up ?? 'pendiente') === 'pendiente').length,
  };
}

export function teachersSummary(list: Rec[], nameOf: (id: string) => string): TeacherSummary[] {
  const groups = new Map<string, Rec[]>();
  for (const r of list) for (const k of teacherKeys(r)) groups.set(k, [...(groups.get(k) ?? []), r]);
  return [...groups.entries()].map(([key, docs]) => {
    const cats = new Map<string, number>();
    for (const r of docs) for (const c of arr(r.categories)) cats.set(c, (cats.get(c) ?? 0) + 1);
    return { key, name: keyName(key, nameOf), ...counts(docs), categories: [...cats].sort((a, b) => b[1] - a[1]) };
  });
}

export type TeacherSort = 'criticos' | 'tasa' | 'docs' | 'nombre';
export const TEACHER_SORTS: { value: TeacherSort; label: string }[] = [
  { value: 'criticos', label: 'Más críticos' },
  { value: 'tasa', label: 'Mayor % con errores' },
  { value: 'docs', label: 'Más documentos' },
  { value: 'nombre', label: 'Alfabético' },
];
export function sortTeachers(list: TeacherSummary[], by: TeacherSort): TeacherSummary[] {
  const byName = (a: TeacherSummary, b: TeacherSummary) => a.name.localeCompare(b.name, 'es');
  return list.slice().sort((a, b) => (by === 'criticos' ? b.criticos - a.criticos : by === 'tasa' ? b.tasa - a.tasa : by === 'docs' ? b.total - a.total : 0) || byName(a, b));
}

/** Documentos de un docente: primero los críticos y moderados, luego por año y nombre. */
export function docsOf(list: Rec[], key: string): Rec[] {
  const rank: Record<Severity, number> = { critico: 0, moderado: 1, limpio: 2 };
  return list.filter((r) => teacherKeys(r).includes(key)).sort((a, b) => rank[severityOf(a.severity)] - rank[severityOf(b.severity)] || Number(b.anio ?? 0) - Number(a.anio ?? 0) || str(a.name).localeCompare(str(b.name), 'es'));
}

/** Pauta de retroalimentación para una reunión con el docente: patrones y ejemplos críticos. */
export function feedbackText(t: TeacherSummary, docs: Rec[]): string {
  const lines = [`Retroalimentación de material · ${t.name}`, `${plural(t.total, 'documento revisado', 'documentos revisados')}: ${plural(t.criticos, 'crítico', 'críticos')}, ${plural(t.moderados, 'moderado', 'moderados')}, ${t.limpios} sin errores relevantes (${t.tasa}% con errores).`, ''];
  if (t.categories.length) {
    lines.push('Patrones recurrentes:');
    for (const [c, n] of t.categories.slice(0, 4)) lines.push(`• ${categoryLabel(c)}: ${n} ${n === 1 ? 'documento' : 'documentos'}`);
    lines.push('');
  }
  const ejemplos = docs.filter((r) => severityOf(r.severity) === 'critico').slice(0, 3);
  if (ejemplos.length) {
    lines.push('Ejemplos para revisar juntos:');
    for (const r of ejemplos) {
      const f = findingsOf(r)[0];
      lines.push(`• ${str(r.name)} (${[str(r.curso), str(r.asignatura)].filter(Boolean).join(', ')})${f ? `: ${f.titulo}` : ''}`);
      if (r.recomendacion) lines.push(`  Sugerencia: ${str(r.recomendacion)}`);
    }
  }
  return lines.join('\n').trimEnd();
}

/** Copia del documento con los hallazgos destacados para ese docente (o la primera disponible). */
export function highlightedFor(r: Rec, key: string): string {
  const list = Array.isArray(r.highlighted) ? (r.highlighted as { teacher_id?: string; teacher_name?: string; drive_id?: string }[]) : [];
  const mine = list.find((h) => (key.startsWith('nombre:') ? h.teacher_name === key.slice(7) : h.teacher_id === key));
  return str((mine ?? list[0])?.drive_id);
}

export function options(list: Rec[], field: 'anio' | 'ciclo' | 'asignatura'): { value: string; label: string }[] {
  const vals = [...new Set(list.map((r) => String(r[field] ?? '')).filter(Boolean))];
  vals.sort((a, b) => (field === 'anio' ? b.localeCompare(a) : a.localeCompare(b, 'es')));
  return vals.map((v) => ({ value: v, label: v }));
}
