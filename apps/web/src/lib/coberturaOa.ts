/**
 * Cobertura curricular OA (sin interfaz, para poder probarlo): por curso, asignatura y unidad del programa, cuántos
 * OA tienen material publicado en el banco, y el resumen por ciclo. Más el verificador de privacidad que revisa un
 * texto antes de subir un archivo a Drive (PII y datos de necesidades educativas especiales).
 */
import { cicloDeNivel } from './bancoCiclos';
import type { Catalog } from './catalog';
import type { Rec } from './sync';

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const s = (v: unknown) => (typeof v === 'string' ? v : '');

export interface CovOa {
  id: string;
  codigo: string;
  descripcion: string;
  count: number;
}
export interface CovRow {
  key: string;
  ciclo: string;
  curso: string;
  asignatura: string;
  unidad: string;
  etiqueta: string;
  oas: CovOa[];
  covered: number;
  pct: number;
  archivos: number;
}
export interface CicloCov {
  ciclo: string;
  covered: number;
  total: number;
  pct: number;
  recursos: number;
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

/** Filas de la tabla: una por curso, asignatura y unidad del catálogo que tenga OA. */
export function coverageRows(cat: Catalog, materials: Rec[]): CovRow[] {
  const active = materials.filter((m) => (s(m.status) || 'activo') === 'activo');
  const perOa = new Map<string, number>();
  const perUnit = new Map<string, number>();
  for (const m of active) {
    for (const id of arr(m.oas)) perOa.set(id, (perOa.get(id) ?? 0) + 1);
    const k = `${s(m.curso)}|${s(m.asignatura)}|${s(m.unidad)}`;
    perUnit.set(k, (perUnit.get(k) ?? 0) + 1);
  }
  const rank = new Map(cat.cursos.map((c, i) => [c.id, i]));
  const asigName = new Map(cat.asignaturas.map((a) => [a.id, a.nombre]));
  const rows: CovRow[] = [];
  for (const u of cat.unidades) {
    const oas = cat.oas
      .filter((o) => o.curso === u.curso && o.asignatura === u.asignatura && o.unidades.includes(u.unidad))
      .sort((a, b) => a.numero - b.numero)
      .map((o) => ({ id: o.id, codigo: o.codigo, descripcion: o.descripcion, count: perOa.get(o.id) ?? 0 }));
    if (!oas.length) continue;
    const covered = oas.filter((o) => o.count > 0).length;
    rows.push({ key: `${u.curso}|${u.asignatura}|${u.unidad}`, ciclo: cicloDeNivel(u.curso), curso: u.curso, asignatura: u.asignatura, unidad: u.unidad, etiqueta: u.etiqueta, oas, covered, pct: pct(covered, oas.length), archivos: perUnit.get(`${u.curso}|${u.asignatura}|${u.unidad}`) ?? 0 });
  }
  return rows.sort((a, b) => (rank.get(a.curso) ?? 99) - (rank.get(b.curso) ?? 99) || (asigName.get(a.asignatura) ?? '').localeCompare(asigName.get(b.asignatura) ?? '', 'es') || a.unidad.localeCompare(b.unidad, 'es', { numeric: true }));
}

/** Resumen por ciclo: OA distintos cubiertos sobre el total del ciclo y recursos publicados. */
export function cicloSummary(cat: Catalog, materials: Rec[], ciclos: string[]): CicloCov[] {
  const active = materials.filter((m) => (s(m.status) || 'activo') === 'activo');
  const withMat = new Set(active.flatMap((m) => arr(m.oas)));
  return ciclos.map((ciclo) => {
    const oas = cat.oas.filter((o) => cicloDeNivel(o.curso) === ciclo);
    const covered = oas.filter((o) => withMat.has(o.id)).length;
    const recursos = active.filter((m) => (s(m.ciclo) || cicloDeNivel(s(m.curso))) === ciclo).length;
    return { ciclo, covered, total: oas.length, pct: pct(covered, oas.length), recursos };
  });
}

/* ---------- Verificador de privacidad ---------- */

export interface PrivacyFinding {
  kind: string;
  label: string;
  count: number;
}

const CHECKS: { kind: string; label: string; re: RegExp }[] = [
  { kind: 'rut', label: 'RUN o RUT', re: /\b\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]\b/g },
  { kind: 'correo', label: 'Correo electrónico', re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  { kind: 'telefono', label: 'Teléfono', re: /(?:\+?56\s?)?9\s?\d{4}\s?\d{4}\b/g },
  { kind: 'nee', label: 'Diagnóstico o necesidad educativa especial (PIE/NEE)', re: /\b(?:PIE|NEE|TEA|TDAH|TEL|asperger|autismo|d[eé]ficit atencional|diagn[oó]stico|informe psicol[oó]gico|psicopedag[oó]gic[oa]|medicamento|neur[oó]log[oa])\b/gi },
  { kind: 'ficha', label: 'Campos de ficha personal (nombre del estudiante, apoderado, dirección)', re: /\b(?:nombre del (?:estudiante|alumno|alumna)|apoderad[oa]|direcci[oó]n|fecha de nacimiento)\s*:/gi },
];

/** Revisa un texto y cuenta lo que no debe subirse al banco. No devuelve los datos encontrados. */
export function privacyCheck(text: string): PrivacyFinding[] {
  return CHECKS.map((c) => ({ kind: c.kind, label: c.label, count: (text.match(c.re) ?? []).length })).filter((f) => f.count > 0);
}
