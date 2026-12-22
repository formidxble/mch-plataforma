/**
 * Copia a la carpeta restringida de evidencias (LIBRO_EVIDENCIAS_FOLDER_ID) los documentos del sistema anterior
 * que pertenecen a otras cuentas, vía `admin.copyLegacyFiles` de API_LIBRO.
 *
 *   MCH_TOKEN=... MCH_API_LIBRO_URL=https://script.google.com/macros/s/.../exec \
 *   node scripts/migracion/copiar-archivos.ts --archivo datos/drive-ids.json [--simular]
 *
 * - `--archivo`: lista JSON de ids de Drive (en `datos/`, ignorada por Git).
 * - Guarda `datos/mapa-drive.json` (id original → id de la copia) después de cada lote: si el token vence
 *   (10 minutos), se emite otro y se vuelve a ejecutar; retoma donde quedó y no duplica copias.
 * - Solo imprime conteos y códigos de error, nunca nombres de archivo.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chunks } from '../../apps/web/src/lib/csv.ts';

const MAP_FILE = 'datos/mapa-drive.json';
const LOTE = 20;
const PARALELO = 4;

const { values: args } = parseArgs({ options: { archivo: { type: 'string' }, simular: { type: 'boolean', default: false } } });

function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

interface Result {
  drive_id: string;
  ok: boolean;
  new_id?: string;
  code?: string;
}

class AuthError extends Error {}

async function copy(ids: string[]): Promise<Result[]> {
  const res = await fetch(process.env.MCH_API_LIBRO_URL!, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'admin.copyLegacyFiles', token: process.env.MCH_TOKEN, payload: { drive_ids: ids } }),
    redirect: 'follow',
  });
  const body = (await res.json()) as { ok: boolean; data?: { results: Result[] }; error?: { code: string; message: string } };
  if (!body.ok) {
    if (body.error?.code.startsWith('AUTH')) throw new AuthError(body.error.message);
    fail(`admin.copyLegacyFiles: ${body.error?.code} ${body.error?.message}`);
  }
  return body.data!.results;
}

async function main() {
  const file = args.archivo ?? fail('Indique --archivo');
  if (!file.startsWith('datos/')) fail('Por seguridad, los archivos de datos deben estar en datos/ (carpeta ignorada por Git)');
  if (!process.env.MCH_API_LIBRO_URL) fail('Falta la variable MCH_API_LIBRO_URL');
  if (!process.env.MCH_TOKEN) fail('Falta MCH_TOKEN (ejecute emitirTokenPrueba en el editor de API_CORE)');
  const all = [...new Set((JSON.parse(readFileSync(file, 'utf8')) as unknown[]).filter((x): x is string => typeof x === 'string' && x !== ''))];
  const map: Record<string, string> = existsSync(MAP_FILE) ? JSON.parse(readFileSync(MAP_FILE, 'utf8')) : {};
  const pending = all.filter((id) => !map[id]);
  console.log(`${all.length} archivos: ${all.length - pending.length} ya copiados, ${pending.length} pendientes.`);
  if (args.simular || pending.length === 0) return;

  const errors = new Map<string, number>();
  let done = 0;
  const batches = chunks(pending, LOTE);
  try {
    for (const group of chunks(batches, PARALELO)) {
      const results = (await Promise.all(group.map((b) => copy(b)))).flat();
      for (const r of results) {
        if (r.ok && r.new_id) map[r.drive_id] = r.new_id;
        else errors.set(r.code ?? 'DESCONOCIDO', (errors.get(r.code ?? 'DESCONOCIDO') ?? 0) + 1);
      }
      done += results.length;
      writeFileSync(MAP_FILE, JSON.stringify(map, null, 1));
      console.log(`  ${done}/${pending.length} procesados`);
    }
  } catch (e) {
    writeFileSync(MAP_FILE, JSON.stringify(map, null, 1));
    if (e instanceof AuthError) fail(`El token venció o no es válido (${e.message}). Emita otro y vuelva a ejecutar: se retoma donde quedó.`);
    throw e;
  }
  const ok = all.filter((id) => map[id]).length;
  console.log(`✔ Copiados en total: ${ok} de ${all.length}.`);
  for (const [c, n] of errors) console.log(`  sin copiar (${c}): ${n}`);
}

await main();
