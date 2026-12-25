/**
 * Confidencialidad de lo que sale del Libro (informes, presentaciones y «Mis acciones»). El servidor ya redacta lo que la
 * persona no puede leer (`restricted: true`); aquí se decide qué puede quedar en un documento que otros van a leer.
 *
 * - `reservado`: llegó sin contenido. Nunca se muestra; a lo más se cuenta.
 * - `sensible`: la persona lo puede leer, pero no es `normal`. Queda fuera salvo que se elija de forma expresa.
 * - `normal`: puede ir en un informe.
 *
 * Un acuerdo o documento hereda el nivel del registro del que nace (`event_id`).
 */
import { planSensible } from './libroPlanes';
import { anulado, sensibleEv, tipoDeEvento } from './libroRegistro';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export type NivelReserva = 'normal' | 'sensible' | 'reservado';
/** Materias en que un informe de curso no nombra estudiantes. */
export type Tema = '' | 'convivencia' | 'salud' | 'pie';
export const TEMA_LABEL: Record<Exclude<Tema, ''>, string> = { convivencia: 'Convivencia', salud: 'Salud', pie: 'PIE' };

export interface Origen {
  eventos: Map<string, Rec>;
  /** Reuniones y consejos: no tienen reserva. */
  cursos: Map<string, Rec>;
}
export const origenDe = (events: Rec[], courseEvents: Rec[]): Origen => ({ eventos: new Map(events.map((e) => [e.id, e])), cursos: new Map(courseEvents.map((e) => [e.id, e])) });

export type Tabla = 'student_events' | 'agreements' | 'plans' | 'evidences';

export function nivelReserva(tabla: Tabla, r: Rec, o: Origen): NivelReserva {
  if (r.restricted === true) return 'reservado';
  const propio: NivelReserva = sensibleEv(r) || r.kind === 'protocolo' || obj(r.flags).confidencial === true || (tabla === 'plans' && (planSensible(s(r.area)) || /^(pai|paci|pie|convivencia)$/i.test(s(r.type)))) ? 'sensible' : 'normal';
  const id = s(r.event_id);
  if (tabla === 'student_events' || !id || o.cursos.has(id)) return propio;
  const e = o.eventos.get(id);
  // Sin el registro de origen a la vista no se puede saber su nivel: se trata como sensible.
  const heredado = e ? nivelReserva('student_events', e, o) : 'sensible';
  return heredado === 'reservado' || propio === 'normal' ? heredado : propio;
}

const TIPOS_CONVIVENCIA = new Set(['anotacion_neg', 'carta', 'protocolo', 'suspension', 'derivacion']);

export function temaDe(tabla: Tabla, r: Rec, o: Origen): Tema {
  const area = s(r.area);
  if (area === 'enfermeria' || r.kind === 'certificado_medico' || r.kind === 'declaracion_accidente' || obj(r.flags).seguro_escolar === true) return 'salud';
  if (area === 'pie' || (tabla === 'plans' && /^(pai|paci|pie)$/i.test(s(r.type)))) return 'pie';
  if (area === 'convivencia' || area === 'orientacion' || (tabla === 'plans' && /^convivencia$/i.test(s(r.type)))) return 'convivencia';
  if (tabla === 'student_events') return TIPOS_CONVIVENCIA.has(tipoDeEvento(r) ?? '') ? 'convivencia' : '';
  const id = s(r.event_id);
  if (!id || o.cursos.has(id)) return '';
  const e = o.eventos.get(id);
  // Sin su registro de origen no se sabe de qué trata: se protege como convivencia.
  return e ? temaDe('student_events', e, o) : 'convivencia';
}

export interface Separado {
  visibles: Rec[];
  /** Los que la persona puede leer pero quedaron fuera. */
  sensibles: number;
  /** Los que llegaron sin contenido: nunca se incluyen. */
  reservados: number;
}

/** Lo único que un informe puede mostrar. Lo reservado no entra aunque se pidan los sensibles. */
export function separar(tabla: Tabla, list: Rec[], o: Origen, conSensibles: boolean): Separado {
  const out: Separado = { visibles: [], sensibles: 0, reservados: 0 };
  for (const r of list) {
    if (anulado(r)) continue;
    const n = nivelReserva(tabla, r, o);
    if (n === 'reservado') out.reservados++;
    else if (n === 'sensible' && !conSensibles) out.sensibles++;
    else out.visibles.push(r);
  }
  return out;
}
