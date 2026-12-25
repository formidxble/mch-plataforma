/**
 * Completa registros ya cargados agregando SOLO lo que les falta, sin pisar lo que alguien cambió en la plataforma.
 * Ver `scripts/migracion/README.md`.
 *
 *   MCH_TOKEN=... MCH_API_LIBRO_URL=... node scripts/migracion/completar.ts \
 *     --tabla student_events --anio 2026 --archivo datos/convertido/etapa6/student_events.json [--enviar]
 *
 * - Sin `--enviar` solo simula: lee lo vigente y muestra conteos (nunca nombres ni valores).
 * - `--base`: lo que se importó antes (por defecto `datos/convertido/<tabla>.json`; si no existe, todo es nuevo).
 * - `--corregir`: además cambia los valores corregidos, si el vigente sigue siendo el de la base.
 * - `--incluir-editados`: agrega campos vacíos también en registros editados después de la carga.
 * - `--cargador`: `updated_by` de la carga (por defecto, el de `emitirTokenPrueba`).
 * - `--local`: compara base y archivo sin conectarse.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { normalize } from 'node:path';
import { parseArgs } from 'node:util';
import { toRecords } from '../../apps/web/src/lib/csv.ts';
import schema from '../../schemas/headless-tables.json' with { type: 'json' };
import { completar, CompletarError, planificar, type Call, type Conteos, type Entrada, type Rec } from './completar_lib.ts';

interface BookDef {
  ownerService: string;
  sharding: string;
  tables: Record<string, { idPrefix?: string }>;
}

const { values: args } = parseArgs({
  options: {
    tabla: { type: 'string' },
    archivo: { type: 'string' },
    base: { type: 'string' },
    anio: { type: 'string' },
    cargador: { type: 'string', default: 'usr_prueba_despliegue' },
    corregir: { type: 'boolean', default: false },
    'incluir-editados': { type: 'boolean', default: false },
    simular: { type: 'boolean', default: false },
    enviar: { type: 'boolean', default: false },
    local: { type: 'boolean', default: false },
  },
});

function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

function locate(table: string) {
  for (const def of Object.values((schema as unknown as { books: Record<string, BookDef> }).books)) {
    const t = def.tables[table];
    if (t?.idPrefix) return { service: def.ownerService, prefix: t.idPrefix, yearly: def.sharding === 'yearly' };
  }
  return fail(`Tabla desconocida o no importable: ${table}`);
}

function leer(file: string, prefix: string): Rec[] {
  if (!normalize(file).startsWith('datos/')) fail('Por seguridad, los archivos de datos deben estar en datos/ (carpeta ignorada por Git)');
  if (!existsSync(file)) fail(`No existe ${file}`);
  const text = readFileSync(file, 'utf8');
  if (text.trim() === '[]') return [];
  const parsed = toRecords(text, prefix);
  if (parsed.errors.length) fail(`${file}: ${parsed.errors.length} registros con problemas de formato o de id`);
  return parsed.records as Rec[];
}

const caller = (service: string): Call => {
  const url = process.env[`MCH_${service}_URL`] ?? fail(`Falta la variable MCH_${service}_URL`);
  const token = process.env.MCH_TOKEN ?? fail('Falta MCH_TOKEN (ejecute emitirTokenPrueba en el editor de API_CORE)');
  return async (action, payload) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token, payload }), redirect: 'follow' });
    try {
      return (await res.json()) as Awaited<ReturnType<Call>>;
    } catch {
      throw new CompletarError(`El servidor no respondió como se esperaba (HTTP ${res.status}). Repita el mismo comando: retoma donde quedó.`);
    }
  };
};

function informar(c: Conteos, corregir: boolean) {
  console.log(`  en el archivo ${c.objetivo} · vigentes en el servidor ${c.vigentes} · al día ${c.al_dia}`);
  console.log(`  nuevos ${c.nuevos} · por completar ${c.por_completar} (de ellos, reservados que no se pueden leer: ${c.reservados})`);
  if (c.correcciones) console.log(`  valores distintos que no se cambian: ${c.correcciones}${corregir ? '' : ' (con --corregir se cambian los no editados)'}`);
  for (const [motivo, ids] of Object.entries(c.omitidos)) console.log(`  omitidos · ${motivo}: ${ids.length}`);
  if (c.sin_objetivo) console.log(`  estaban en la base y no en el archivo (no se tocan): ${c.sin_objetivo}`);
}

async function main() {
  const tabla = args.tabla ?? fail('Indique --tabla');
  const { service, prefix, yearly } = locate(tabla);
  const anio = args.anio ? Number(args.anio) : undefined;
  if (yearly && !anio) fail(`La tabla ${tabla} es anual: indique --anio`);
  if (args.enviar && (args.simular || args.local)) fail('--enviar no se combina con --simular ni --local');
  const objetivo = leer(args.archivo ?? fail('Indique --archivo'), prefix);
  const porDefecto = `datos/convertido/${tabla}.json`;
  const base = args.base ? leer(args.base, prefix) : existsSync(porDefecto) ? leer(porDefecto, prefix) : [];
  const entrada: Entrada = {
    tabla,
    ...(anio ? { anio } : {}),
    base,
    objetivo,
    cargador: args.cargador,
    corregir: args.corregir,
    incluirEditados: args['incluir-editados'],
    enviar: args.enviar,
    log: (l) => console.log(l),
  };
  console.log(`${service}.${tabla}${anio ? ` (${anio})` : ''} · ${args.enviar ? 'ENVÍO' : args.local ? 'comparación local' : 'simulación: no se escribe nada'}`);
  const c = args.local ? planificar(entrada, base.map((r) => ({ ...r, rev: 1, updated_by: args.cargador }))).conteos : await completar(entrada, caller(service));
  informar(c, args.corregir);
  if (args.local) return;
  // Solo ids, para revisar a mano en la plataforma lo que se omitió.
  mkdirSync('datos/_estado', { recursive: true });
  writeFileSync(`datos/_estado/completar-${tabla}.json`, JSON.stringify(c.omitidos, null, 1));
  if (args.enviar) console.log(`✔ Listo: ${c.aplicados} aplicados, ${c.sin_cambios} sin cambios.`);
}

try {
  await main();
} catch (e) {
  fail(e instanceof CompletarError ? e.message : 'Falla inesperada de red o de formato. Repita el mismo comando: retoma donde quedó.');
}
