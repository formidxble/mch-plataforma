/**
 * Genera `apps/web/public/catalogo/oa-catalog.json` desde las planillas curriculares públicas exportadas a CSV.
 *
 *   node scripts/catalogo/importar-catalogo.ts --origen <carpeta> --version 2026.1
 *
 * La carpeta de origen debe contener:
 *   bases/oa_por_unidad_mineduc.csv
 *   bases/oa_electivos_hc.csv
 *   relaciones/catalogo_estandares_simce.csv
 *   relaciones/cruce_oa_estandares.csv
 *
 * Los CSV de origen no se guardan en el repositorio; solo el JSON resultante, ya validado.
 * Actualiza también los conteos y la versión en `schemas/oa-catalog.json`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { buildCatalog } from './catalogo.ts';

const { values: args } = parseArgs({ options: { origen: { type: 'string' }, version: { type: 'string' } } });
if (!args.origen || !args.version) {
  console.error('Uso: node scripts/catalogo/importar-catalogo.ts --origen <carpeta> --version <AAAA.N>');
  process.exit(1);
}

const read = (p: string) => readFileSync(join(args.origen!, p), 'utf8');
const actualizado = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
const catalog = buildCatalog(
  {
    oaPorUnidad: read('bases/oa_por_unidad_mineduc.csv'),
    electivos: read('bases/oa_electivos_hc.csv'),
    estandares: read('relaciones/catalogo_estandares_simce.csv'),
    cruce: read('relaciones/cruce_oa_estandares.csv'),
  },
  { version: args.version, actualizado },
);

const OUT = 'apps/web/public/catalogo/oa-catalog.json';
mkdirSync('apps/web/public/catalogo', { recursive: true });
writeFileSync(OUT, `${JSON.stringify(catalog)}\n`);

const SCHEMA = 'schemas/oa-catalog.json';
const schema = JSON.parse(readFileSync(SCHEMA, 'utf8')) as Record<string, unknown>;
schema.catalog_version = catalog.catalog_version;
schema.fuente = catalog.fuente;
schema.actualizado = catalog.actualizado;
schema.conteos = {
  cursos: catalog.cursos.length,
  asignaturas: catalog.asignaturas.length,
  unidades: catalog.unidades.length,
  oas: catalog.oas.length,
  estandares_simce: catalog.estandares_simce.length,
  vinculos_oa_estandar: catalog.oas.reduce((n, o) => n + o.estandares_simce.length, 0),
};
writeFileSync(SCHEMA, `${JSON.stringify(schema, null, 2)}\n`);

console.log(`Catálogo ${catalog.catalog_version}:`, schema.conteos);
