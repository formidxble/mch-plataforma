/**
 * Lógica de `completar.ts` (sin archivos ni red, para poder probarla): compara lo que se cargó (`base`), lo que se
 * quiere tener (`objetivo`) y lo vigente en el servidor, y agrega solo lo que falta.
 */
import { canon, fillMissing, isEmpty, isPlain, replaceIfSame, type Plain, type Replacement } from '../../backends/shared/fill.ts';

export type Rec = Plain & { id: string };
export interface ApiErrorBody {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}
export type Call = (action: string, payload: Plain) => Promise<{ ok: true; data: Plain } | { ok: false; error: ApiErrorBody }>;

export class CompletarError extends Error {}

const SYSTEM = new Set(['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);
const LOTE = 500;
/** Tablas cuyos registros reservados no se entregan ni redactados: que falten no significa que se eliminaran. */
const OCULTA_RESERVADOS = new Set(['agreements']);

export interface Cambio {
  add: Plain;
  replace: Replacement[];
}

/** Qué trae `target` que `base` no tenía (`add`) y qué valores cambió (`replace`). Lo que solo está en `base` se ignora. */
export function diferencia(base: Plain, target: Plain, path: string[] = []): Cambio {
  const add: Plain = {};
  const replace: Replacement[] = [];
  for (const [k, v] of Object.entries(target)) {
    if ((path.length === 0 && SYSTEM.has(k)) || isEmpty(v)) continue;
    const b = base[k];
    if (isEmpty(b)) add[k] = v;
    else if (isPlain(b) && isPlain(v)) {
      const inner = diferencia(b, v, [...path, k]);
      if (Object.keys(inner.add).length) add[k] = inner.add;
      replace.push(...inner.replace);
    } else if (canon(b) !== canon(v)) replace.push({ path: [...path, k], from: b, to: v });
  }
  return { add, replace };
}

export interface Conteos {
  objetivo: number;
  vigentes: number;
  nuevos: number;
  por_completar: number;
  reservados: number;
  al_dia: number;
  correcciones: number;
  omitidos: Record<string, string[]>;
  sin_objetivo: number;
  aplicados: number;
  sin_cambios: number;
}

export interface Entrada {
  tabla: string;
  anio?: number;
  /** Lo que se importó en su momento. */
  base: Rec[];
  /** Lo que se quiere tener. */
  objetivo: Rec[];
  /** `updated_by` de la carga: otro valor significa que alguien editó el registro después. */
  cargador: string;
  /** Aplicar también los valores corregidos, si el vigente sigue siendo el de la carga. */
  corregir?: boolean;
  /** Completar los campos vacíos de registros editados después (nunca corrige valores en ellos). */
  incluirEditados?: boolean;
  enviar?: boolean;
  log?: (linea: string) => void;
}

interface Item {
  id: string;
  rev?: number;
  /** En vez de `rev`, cuando el registro no se puede ver: el servidor exige que siga como lo dejó la carga. */
  loaded_by?: string;
  add?: Plain;
  replace?: Replacement[];
}

export interface Plan {
  nuevos: Rec[];
  items: Item[];
  conteos: Conteos;
}

export function planificar(e: Entrada, vigente: Plain[]): Plan {
  const base = new Map(e.base.map((r) => [r.id, r]));
  const actual = new Map(vigente.map((r) => [String(r.id), r]));
  const omitidos: Record<string, string[]> = {};
  const omitir = (motivo: string, id: string) => void (omitidos[motivo] ??= []).push(id);
  const nuevos: Rec[] = [];
  const items: Item[] = [];
  let alDia = 0;
  let correcciones = 0;
  let reservados = 0;
  for (const target of e.objetivo) {
    const { id } = target;
    const cur = actual.get(id);
    const b = base.get(id);
    if (!cur) {
      if (!b) nuevos.push(target);
      else if (!OCULTA_RESERVADOS.has(e.tabla)) omitir('eliminado_en_la_plataforma', id);
      else {
        // No se sabe si está reservado o eliminado: lo resuelve el servidor, que no devuelve su contenido.
        const { add, replace } = diferencia(b, target);
        const fijar = e.corregir ? replace : [];
        correcciones += replace.length - fijar.length;
        if (!Object.keys(add).length && !fijar.length) alDia++;
        else {
          reservados++;
          items.push({ id, loaded_by: e.cargador, ...(Object.keys(add).length ? { add } : {}), ...(fijar.length ? { replace: fijar } : {}) });
        }
      }
      continue;
    }
    const cambio = diferencia(b ?? {}, target);
    const editado = cur.updated_by !== e.cargador;
    const redactado = cur.restricted === true;
    if (!redactado) {
      const falta = canon(fillMissing(cur, cambio.add)) !== canon(cur);
      const distintos = cambio.replace.filter((r) => canon(valor(cur, r.path)) !== canon(r.to));
      if (!falta && distintos.length === 0) {
        alDia++;
        continue;
      }
      cambio.replace = distintos;
      if (!falta) cambio.add = {};
    } else if (!Object.keys(cambio.add).length && !cambio.replace.length) {
      alDia++;
      continue;
    }
    if (editado && (redactado || !e.incluirEditados)) {
      omitir(redactado ? 'reservado_editado_despues' : 'editado_despues', id);
      continue;
    }
    const replace = e.corregir && !editado ? cambio.replace : [];
    correcciones += cambio.replace.length - replace.length;
    if (!redactado && replace.some((r) => replaceIfSame(cur, r) === null)) {
      omitir('valor_distinto_al_cargado', id);
      continue;
    }
    if (!Object.keys(cambio.add).length && !replace.length) {
      alDia++;
      continue;
    }
    if (redactado) reservados++;
    items.push({ id, rev: Number(cur.rev), ...(Object.keys(cambio.add).length ? { add: cambio.add } : {}), ...(replace.length ? { replace } : {}) });
  }
  const ids = new Set(e.objetivo.map((r) => r.id));
  return {
    nuevos,
    items,
    conteos: {
      objetivo: e.objetivo.length,
      vigentes: vigente.length,
      nuevos: nuevos.length,
      por_completar: items.length,
      reservados,
      al_dia: alDia,
      correcciones,
      omitidos,
      sin_objetivo: e.base.filter((r) => !ids.has(r.id)).length,
      aplicados: 0,
      sin_cambios: 0,
    },
  };
}

function valor(r: Plain, path: string[]): unknown {
  let v: unknown = r;
  for (const p of path) v = isPlain(v) ? v[p] : undefined;
  return v;
}

function trozos<T>(list: T[]): T[][] {
  return Array.from({ length: Math.ceil(list.length / LOTE) }, (_, i) => list.slice(i * LOTE, (i + 1) * LOTE));
}

/** Lee lo vigente, planifica y, con `enviar`, escribe por lotes. Repetirlo es seguro: vuelve a calcular lo que falta. */
export async function completar(e: Entrada, call: Call): Promise<Conteos> {
  const log = e.log ?? (() => {});
  const anio = e.anio ? { year: e.anio } : {};
  const pedir = async (action: string, payload: Plain) => {
    const r = await call(action, payload);
    if (r.ok) return r.data;
    if (action === 'admin.completeBatch' && /Acción desconocida/.test(r.error.message)) throw new CompletarError('El servidor aún no tiene admin.completeBatch: publique la versión nueva antes de enviar.');
    if (r.error.code.startsWith('AUTH_')) throw new CompletarError('El token venció o no es válido: emita otro y repita el mismo comando; retoma donde quedó.');
    if (r.error.code === 'READONLY_ARCHIVE') throw new CompletarError('El libro de ese año está cerrado y ya no admite cambios.');
    throw new CompletarError(`${action}: ${r.error.code}`);
  };
  const data = await pedir('sync', { tables: [e.tabla], sinceRev: 0, ...anio });
  const vigente = (data.changes as Record<string, { upserts: Plain[] }>)[e.tabla]?.upserts ?? [];
  const plan = planificar(e, vigente);
  const c = plan.conteos;
  if (!e.enviar) return c;

  // Primero lo que completa: si el servidor es antiguo, falla aquí sin haber escrito nada.
  for (const [i, items] of trozos(plan.items).entries()) {
    const r = await pedir('admin.completeBatch', { table: e.tabla, items, ...anio });
    c.aplicados += Number(r.applied);
    c.sin_cambios += Number(r.unchanged);
    for (const [id, motivo] of Object.entries((r.skipped ?? {}) as Record<string, string>)) (c.omitidos[`servidor_${motivo}`] ??= []).push(id);
    log(`  completar, lote ${i + 1}: ${String(r.applied)} aplicados, ${String(r.unchanged)} sin cambios, ${Object.keys(r.skipped ?? {}).length} omitidos`);
  }
  for (const [i, lote] of trozos(plan.nuevos).entries()) {
    let records = lote;
    let r = await call('admin.importBatch', { table: e.tabla, records, ...anio });
    if (!r.ok && r.error.code === 'CONFLICT') {
      // Un id eliminado en la plataforma no se recupera: se aparta y se envía el resto.
      const malos = new Set(((r.error.details?.conflicts ?? []) as { id: string }[]).map((x) => x.id));
      for (const id of malos) (c.omitidos.eliminado_en_la_plataforma ??= []).push(id);
      records = records.filter((x) => !malos.has(x.id));
      if (malos.size === 0) throw new CompletarError('admin.importBatch: CONFLICT');
      if (records.length === 0) continue;
      r = await call('admin.importBatch', { table: e.tabla, records, ...anio });
    }
    const d = r.ok ? r.data : await pedir('admin.importBatch', { table: e.tabla, records, ...anio });
    c.aplicados += Number(d.applied);
    c.sin_cambios += Number(d.unchanged);
    log(`  nuevos, lote ${i + 1}: ${String(d.applied)} aplicados`);
  }
  return c;
}
