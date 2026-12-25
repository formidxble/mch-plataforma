/**
 * Empaqueta cada backend para Apps Script con esbuild.
 *
 * Apps Script no soporta módulos ES: se genera un único `dist/Code.js` (IIFE en la global `MCH`)
 * más funciones de nivel superior que Apps Script reconoce (`doGet`, `doPost`, `bootstrapSpreadsheets`).
 * `dist/` es la carpeta `rootDir` de clasp y no se versiona.
 */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const backends = ['api-core', 'api-libro', 'api-material'];
const entrypoints = ['doGet', 'doPost', 'bootstrapSpreadsheets', 'emitirTokenPrueba', 'reabrirAnio', 'tareaDiaria', 'instalarTriggers'];

const footer = [
  '',
  '// Entradas de Apps Script (deben ser funciones de nivel superior).',
  'function doGet(e) { return MCH.doGet(e); }',
  'function doPost(e) { return MCH.doPost(e); }',
  'function bootstrapSpreadsheets() { return MCH.bootstrapSpreadsheets(); }',
  'function emitirTokenPrueba() { return MCH.emitirTokenPrueba(); }',
  'function reabrirAnio() { return MCH.reabrirAnio(); }',
  'function tareaDiaria() { return MCH.tareaDiaria(); }',
  'function instalarTriggers() { return MCH.instalarTriggers(); }',
].join('\n');

for (const name of backends) {
  const dir = join(root, 'backends', name);
  const outdir = join(dir, 'dist');
  mkdirSync(outdir, { recursive: true });
  await build({
    entryPoints: [join(dir, 'src', 'main.ts')],
    outfile: join(outdir, 'Code.js'),
    bundle: true,
    format: 'iife',
    globalName: 'MCH',
    platform: 'neutral',
    target: 'es2019',
    charset: 'utf8',
    legalComments: 'none',
    footer: { js: footer },
    logLevel: 'warning',
  });
  copyFileSync(join(dir, 'appsscript.json'), join(outdir, 'appsscript.json'));

  const code = readFileSync(join(outdir, 'Code.js'), 'utf8');
  for (const fn of entrypoints) {
    if (!code.includes(`function ${fn}(`)) throw new Error(`${name}: falta la entrada ${fn}`);
  }
  if (/\bSpreadsheetApp\s*\./.test(code)) throw new Error(`${name}: el bundle usa SpreadsheetApp`);
  console.log(`✔ ${name} → backends/${name}/dist/Code.js (${(code.length / 1024).toFixed(1)} KB)`);
}
