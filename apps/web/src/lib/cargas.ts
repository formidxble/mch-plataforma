/**
 * Cargas masivas de Mantenimiento sin interfaz: tablas importables, lectura de archivos CSV/JSON (una tabla o
 * varias juntas, como el respaldo), exportación y tabla 65/35 escrita a mano. No se lee formato de Excel.
 */
import type { Service } from './api';
import { toRecords } from './csv';
import type { Rec } from './sync';

export const IMPORTS: { table: string; label: string; service: Service; prefix: string; year?: boolean }[] = [
  { table: 'users', label: 'Funcionarios', service: 'API_CORE', prefix: 'usr_' },
  { table: 'students', label: 'Estudiantes (SIGE)', service: 'API_CORE', prefix: 'stu_' },
  { table: 'courses', label: 'Cursos', service: 'API_CORE', prefix: 'crs_' },
  { table: 'spaces', label: 'Espacios', service: 'API_CORE', prefix: 'spc_' },
  { table: 'school_weeks', label: 'Semanas lectivas', service: 'API_CORE', prefix: 'wk_', year: true },
  { table: 'calendar_events', label: 'Calendario', service: 'API_CORE', prefix: 'cal_', year: true },
  { table: 'weekly_matrix', label: 'Actividades permanentes', service: 'API_CORE', prefix: 'mtx_', year: true },
  { table: 'schedule_blocks', label: 'Horarios (año en curso)', service: 'API_CORE', prefix: 'blk_', year: true },
  { table: 'staffing_config', label: 'DOTACIÓN · configuración del año', service: 'API_CORE', prefix: 'stc_' },
  { table: 'staffing_teachers', label: 'DOTACIÓN · docentes', service: 'API_CORE', prefix: 'stt_' },
  { table: 'staffing_assignments', label: 'DOTACIÓN · asignaciones', service: 'API_CORE', prefix: 'sta_' },
  { table: 'staffing_sessions', label: 'Horarios por curso (año planificado)', service: 'API_CORE', prefix: 'sts_' },
  { table: 'grades', label: 'Notas', service: 'API_LIBRO', prefix: 'grd_', year: true },
  { table: 'attendance', label: 'Asistencia', service: 'API_LIBRO', prefix: 'att_', year: true },
  { table: 'materials', label: 'Banco de material', service: 'API_MATERIAL', prefix: 'mat_' },
  { table: 'unit_plannings', label: 'Planificaciones', service: 'API_MATERIAL', prefix: 'upl_' },
];

/** Tablas de la DOTACIÓN en el orden en que se cargan (los docentes antes que sus asignaciones). */
export const DOTACION_TABLES = ['staffing_config', 'staffing_teachers', 'staffing_assignments'] as const;
const SYSTEM = new Set(['rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);

export interface ImportPlan {
  parts: { table: string; records: Record<string, unknown>[] }[];
  errors: string[];
}

/**
 * Lee un archivo de carga: un JSON con varias tablas (`{"staffing_teachers": [...], ...}`, como el que exporta esta
 * utilidad), o un CSV/JSON de una sola tabla (`fallback`). Solo acepta las tablas indicadas.
 */
export function readImport(text: string, allowed: readonly string[], fallback: string): ImportPlan {
  const t = text.trim();
  if (t.startsWith('{')) {
    try {
      const obj = JSON.parse(t) as Record<string, unknown>;
      const keys = Object.keys(obj).filter((k) => allowed.includes(k));
      if (keys.length) {
        const errors: string[] = [];
        const parts = allowed
          .filter((k) => keys.includes(k))
          .map((table) => {
            const prefix = IMPORTS.find((i) => i.table === table)?.prefix ?? '';
            const list = Array.isArray(obj[table]) ? (obj[table] as unknown[]) : [];
            const records = list.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r));
            records.forEach((r, i) => {
              if (typeof r.id !== 'string' || !r.id.startsWith(prefix)) errors.push(`${table}, registro ${i + 1}: id debe comenzar con ${prefix}`);
            });
            return { table, records: records.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SYSTEM.has(k)))) };
          });
        return { parts, errors };
      }
    } catch {
      return { parts: [], errors: ['El archivo JSON no se pudo leer.'] };
    }
  }
  const prefix = IMPORTS.find((i) => i.table === fallback)?.prefix ?? '';
  const parsed = toRecords(t, prefix);
  const records = fallback === 'staffing_sessions' ? parsed.records.map(sessionNumbers) : parsed.records;
  return { parts: [{ table: fallback, records }], errors: parsed.errors };
}

/** En un CSV todo llega como texto: los bloques de horario llevan año, día, bloque y largo numéricos. */
function sessionNumbers(r: Record<string, unknown>): Record<string, unknown> {
  const out = { ...r };
  for (const k of ['anio', 'dia', 'p', 'len']) if (typeof out[k] === 'string' && /^\d+$/.test(out[k] as string)) out[k] = Number(out[k]);
  if (typeof out.fijo === 'string') out.fijo = /^(true|si|sí|1|x)$/i.test(out.fijo as string);
  return out;
}

/** Exporta las tablas del año como un JSON que la misma carga vuelve a leer. */
export function exportTables(tables: Record<string, Rec[]>): string {
  const clean = (r: Rec) => Object.fromEntries(Object.entries(r).filter(([k]) => !SYSTEM.has(k)));
  return JSON.stringify(Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.map(clean)])), null, 1);
}

/** Texto de la tabla 65/35: «44 = 38», de mayor a menor. */
export const tablaText = (t: Record<string, number>) =>
  Object.entries(t)
    .map(([k, v]) => [Number(k), v] as const)
    .sort((a, b) => b[0] - a[0])
    .map(([k, v]) => `${k} = ${v}`)
    .join('\n');

/** Lee la tabla escrita a mano; devuelve los errores por línea. */
export function parseTabla(txt: string): { tabla: Record<string, number>; errors: string[] } {
  const tabla: Record<string, number> = {};
  const errors: string[] = [];
  txt.split(/\n+/).forEach((line, i) => {
    const l = line.trim();
    if (!l) return;
    const m = /^(\d{1,2})\s*[=:;,\t ]\s*(\d{1,2})$/.exec(l);
    const c = m ? Number(m[1]) : NaN;
    const v = m ? Number(m[2]) : NaN;
    if (!m || c < 1 || c > 60 || v > Math.ceil(c * 1.5)) errors.push(`Línea ${i + 1}: «${l}»`);
    else tabla[String(c)] = v;
  });
  return { tabla, errors };
}
