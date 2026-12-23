/**
 * Migración idempotente de datos del colegio hacia los libros headless (docs/06 §3).
 * Se ejecuta en un equipo de confianza con los archivos en `datos/` (ignorada por Git) y un token de
 * administrador de 10 minutos (`emitirTokenPrueba` en el editor de API_CORE).
 *
 *   MCH_TOKEN=... MCH_API_CORE_URL=https://script.google.com/macros/s/.../exec \
 *   node scripts/migracion/importar.ts --tabla students --archivo datos/estudiantes.csv [--anio 2026] [--ids rut] [--simular]
 *
 * - CSV (coma, punto y coma o tabulador) o JSON con los campos del esquema (`docs/02`).
 * - `--ids rut|email`: asigna `id` estables sin exponer el RUT ni el correo en el identificador; el mapa
 *   queda en `datos/mapa-ids.json` (local) para que reimportar no duplique.
 * - Lotes de 500 vía `admin.importBatch` (idempotente: lo que no cambió no se reescribe).
 * - `--conteo`: solo cuenta registros por curso en el servidor (verificación cruzada previa al corte).
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { chunks, toRecords } from '../../apps/web/src/lib/csv.ts';
import schema from '../../schemas/headless-tables.json' with { type: 'json' };

type Service = 'API_CORE' | 'API_LIBRO' | 'API_MATERIAL';
interface BookDef {
  ownerService: Service;
  sharding: string;
  tables: Record<string, { idPrefix?: string }>;
}
const BOOKS = (schema as unknown as { books: Record<string, BookDef> }).books;
const MAP_FILE = 'datos/mapa-ids.json';

const { values: args } = parseArgs({
  options: {
    tabla: { type: 'string' },
    archivo: { type: 'string' },
    anio: { type: 'string' },
    ids: { type: 'string' },
    simular: { type: 'boolean', default: false },
    conteo: { type: 'boolean', default: false },
  },
});

function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

export function normRut(v: unknown): string {
  return String(v ?? '').replace(/[^0-9kK]/g, '').toUpperCase();
}

function locate(table: string) {
  for (const def of Object.values(BOOKS)) {
    const t = def.tables[table];
    if (t?.idPrefix) return { service: def.ownerService, prefix: t.idPrefix, yearly: def.sharding === 'yearly' };
  }
  return fail(`Tabla desconocida o no importable: ${table}`);
}

async function call(service: Service, action: string, payload: Record<string, unknown>) {
  const url = process.env[`MCH_${service}_URL`];
  const token = process.env.MCH_TOKEN;
  if (!url) fail(`Falta la variable MCH_${service}_URL`);
  if (!token) fail('Falta MCH_TOKEN (ejecute emitirTokenPrueba en el editor de API_CORE)');
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token, payload }), redirect: 'follow' });
  const body = (await res.json()) as { ok: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } };
  if (!body.ok) fail(`${action}: ${body.error?.code} ${body.error?.message}`);
  return body.data!;
}

function assignIds(records: Record<string, unknown>[], prefix: string, by: 'rut' | 'email'): number {
  const map: Record<string, string> = existsSync(MAP_FILE) ? JSON.parse(readFileSync(MAP_FILE, 'utf8')) : {};
  let created = 0;
  for (const r of records) {
    const key = by === 'rut' ? normRut(r.rut) : String(r.email ?? '').trim().toLowerCase();
    if (!key) fail(`Registro sin ${by}: no se puede asignar id estable`);
    if (by === 'rut') r.rut_norm = key;
    const mapKey = `${prefix}${by}:${key}`;
    if (!map[mapKey]) {
      map[mapKey] = `${prefix}${randomUUID().replace(/-/g, '')}`;
      created++;
    }
    r.id = r.id ?? map[mapKey];
  }
  mkdirSync(dirname(MAP_FILE), { recursive: true });
  writeFileSync(MAP_FILE, JSON.stringify(map, null, 1));
  return created;
}

async function main() {
  const table = args.tabla ?? fail('Indique --tabla');
  const { service, prefix, yearly } = locate(table);
  const year = args.anio ? Number(args.anio) : undefined;
  if (yearly && !year) fail(`La tabla ${table} es anual: indique --anio`);

  if (args.conteo) {
    const data = await call(service, 'sync', { tables: [table], sinceRev: 0, ...(year ? { year } : {}) });
    const rows = ((data.changes as Record<string, { upserts: Record<string, unknown>[] }>)[table]?.upserts ?? []);
    const byCourse = new Map<string, number>();
    for (const r of rows) byCourse.set(String(r.course_id ?? r.scope_id ?? '—'), (byCourse.get(String(r.course_id ?? r.scope_id ?? '—')) ?? 0) + 1);
    console.log(`${table}: ${rows.length} registros`);
    for (const [k, n] of [...byCourse].sort()) console.log(`  ${k}\t${n}`);
    return;
  }

  const file = args.archivo ?? fail('Indique --archivo');
  if (!file.startsWith('datos/')) fail('Por seguridad, los archivos de datos deben estar en datos/ (carpeta ignorada por Git)');
  const text = readFileSync(file, 'utf8');
  let records: Record<string, unknown>[];
  if (args.ids === 'rut' || args.ids === 'email') {
    const parsed = toRecords(text, '', { requireId: false });
    records = parsed.records.map(({ id: _id, ...rest }) => rest);
    const created = assignIds(records, prefix, args.ids);
    console.log(`ids: ${created} nuevos, ${records.length - created} ya conocidos (${MAP_FILE})`);
  } else {
    const parsed = toRecords(text, prefix);
    if (parsed.errors.length) fail(`Problemas en el archivo:\n  ${parsed.errors.join('\n  ')}`);
    records = parsed.records;
  }
  console.log(`${records.length} registros para ${service}.${table}${year ? ` (${year})` : ''}`);
  if (args.simular) {
    // Solo nombres de campo: nunca valores (pueden ser nombres, RUN o textos libres reales).
    console.log(`Simulación: no se envió nada. Campos: ${Object.keys(records[0] ?? {}).sort().join(', ')}`);
    return;
  }
  let applied = 0;
  let unchanged = 0;
  for (const [i, batch] of chunks(records, 500).entries()) {
    const res = await call(service, 'admin.importBatch', { table, records: batch, ...(year ? { year } : {}) });
    applied += Number(res.applied ?? 0);
    unchanged += Number(res.unchanged ?? 0);
    console.log(`  lote ${i + 1}: aplicados ${String(res.applied)}, sin cambios ${String(res.unchanged)}`);
  }
  console.log(`✔ Listo: ${applied} aplicados, ${unchanged} sin cambios.`);
}

await main();
