/**
 * «Mi planificación de clase» (sin interfaz, para poder probarla): materiales elegidos en el banco, ordenados
 * por momento de la clase, con los datos de cabecera. Se guarda solo en esta pestaña (`sessionStorage`).
 */
import type { Rec } from './sync';

export type Moment = 'inicio' | 'desarrollo' | 'evaluacion';

export interface PlanItem {
  materialId: string;
  moment: Moment;
  note: string;
}

export interface LessonPlan {
  title: string;
  courseLabel: string;
  teacher: string;
  dateRange: string;
  methodNotes: string;
  items: PlanItem[];
}

export const EMPTY_PLAN: LessonPlan = { title: '', courseLabel: '', teacher: '', dateRange: '', methodNotes: '', items: [] };

export const MOMENTS: { id: Moment; title: string; subtitle: string; short: string }[] = [
  { id: 'inicio', title: '1. Inicio / Activación', subtitle: 'Diagnósticos, presentaciones o lecturas motivadoras', short: 'Inicio' },
  { id: 'desarrollo', title: '2. Desarrollo / Práctica', subtitle: 'Guías, talleres, actividades y ejercitación', short: 'Desarrollo' },
  { id: 'evaluacion', title: '3. Evaluación / Cierre', subtitle: 'Pruebas, controles, rúbricas y pautas', short: 'Evaluación' },
];

export const PLAN_KEY = 'mch-mi-planificacion';
const KEY = PLAN_KEY;
/** Clave de la antigua «cesta de clase»: sus materiales pasan a la planificación. */
const LEGACY_BASKET_KEY = 'mch-cesta-material';
const MAX_ITEMS = 50;
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const isMoment = (v: unknown): v is Moment => v === 'inicio' || v === 'desarrollo' || v === 'evaluacion';

/** Momento sugerido según el tipo de material (como el banco anterior). */
export function defaultMoment(m: Rec): Moment {
  const t = `${String(m.tipo ?? '')} ${String(m.kind ?? '')}`.toLowerCase();
  if (/diagn|present|lectura/.test(t)) return 'inicio';
  if (/evalua|r[úu]brica|pauta/.test(t)) return 'evaluacion';
  return 'desarrollo';
}

export function normalizePlan(v: unknown): LessonPlan {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const items = (Array.isArray(o.items) ? o.items : [])
    .map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {}))
    .filter((x) => typeof x.materialId === 'string' && x.materialId && !seen.has(x.materialId) && (seen.add(x.materialId), true))
    .slice(0, MAX_ITEMS)
    .map((x) => ({ materialId: x.materialId as string, moment: isMoment(x.moment) ? x.moment : 'desarrollo', note: txt(x.note, 300) }));
  return { title: txt(o.title, 200), courseLabel: txt(o.courseLabel, 200), teacher: txt(o.teacher, 120), dateRange: txt(o.dateRange, 120), methodNotes: txt(o.methodNotes, 3000), items };
}

export function loadPlan(store: Pick<Storage, 'getItem'> | null): LessonPlan {
  try {
    const raw = store?.getItem(KEY);
    if (raw) return normalizePlan(JSON.parse(raw));
    const legacy = JSON.parse(store?.getItem(LEGACY_BASKET_KEY) ?? '[]') as unknown;
    const ids = Array.isArray(legacy) ? legacy.filter((x): x is string => typeof x === 'string') : [];
    return normalizePlan({ items: ids.map((materialId) => ({ materialId, moment: 'desarrollo', note: '' })) });
  } catch {
    return EMPTY_PLAN;
  }
}

export function savePlan(store: Pick<Storage, 'setItem' | 'removeItem'> | null, plan: LessonPlan): void {
  if (!store) return;
  store.removeItem(LEGACY_BASKET_KEY);
  const empty = !plan.items.length && !plan.title && !plan.courseLabel && !plan.teacher && !plan.dateRange && !plan.methodNotes;
  if (empty) store.removeItem(KEY);
  else store.setItem(KEY, JSON.stringify(normalizePlan(plan)));
}

/** Agrega o quita un material; al agregar el primero propone «Curso · Asignatura» como cabecera. */
export function togglePlanItem(plan: LessonPlan, m: Rec, courseLabel = ''): LessonPlan {
  if (plan.items.some((x) => x.materialId === m.id)) return { ...plan, items: plan.items.filter((x) => x.materialId !== m.id) };
  if (plan.items.length >= MAX_ITEMS) return plan;
  return { ...plan, courseLabel: plan.courseLabel || courseLabel, items: [...plan.items, { materialId: m.id, moment: defaultMoment(m), note: '' }] };
}

export interface PlanOa {
  curso: string;
  asig: string;
  codigo: string;
  descripcion: string;
}

export interface ShareLine {
  name: string;
  detail: string;
  url: string;
  note: string;
  moment: Moment;
}

/** Texto para pegar en Classroom o en un correo. */
export function planShareText(plan: LessonPlan, oas: PlanOa[], lines: ShareLine[]): string {
  const out = ['PLANIFICACIÓN DE CLASE — COLEGIO MARINA DE CHILE', `Título: ${plan.title || 'Secuencia didáctica'}`];
  if (plan.courseLabel) out.push(`Curso / Asignatura: ${plan.courseLabel}`);
  if (plan.teacher) out.push(`Docente: ${plan.teacher}`);
  if (plan.dateRange) out.push(`Fecha / Semanas: ${plan.dateRange}`);
  out.push('', 'OBJETIVOS DE APRENDIZAJE MINEDUC:');
  out.push(...(oas.length ? oas.map((o) => `- [${o.curso} · ${o.asig}] ${o.codigo}: ${o.descripcion}`) : ['- (Sin OA explícito en los recursos seleccionados)']));
  out.push('', 'RECURSOS SELECCIONADOS:');
  for (const mom of MOMENTS) {
    const group = lines.filter((l) => l.moment === mom.id);
    if (!group.length) continue;
    out.push('', `${mom.title}:`);
    for (const g of group) {
      out.push(`• ${g.name}${g.detail ? ` (${g.detail})` : ''}`);
      if (g.url) out.push(`  Drive: ${g.url}`);
      if (g.note) out.push(`  Nota docente: ${g.note}`);
    }
  }
  if (plan.methodNotes) out.push('', 'NOTAS METODOLÓGICAS / ADECUACIONES:', plan.methodNotes);
  return out.join('\n');
}
