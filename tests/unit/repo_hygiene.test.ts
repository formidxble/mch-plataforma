/**
 * Guardas automáticas de las reglas innegociables de AGENTS.md:
 * 0 PII / 0 secretos en el repositorio público y prohibiciones del motor headless.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');

/** Archivos versionados + nuevos no ignorados (lo que terminaría en GitHub). */
function repoFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\n').filter((f) => f !== '' && f !== 'package-lock.json');
}

function read(f: string): string {
  try {
    return readFileSync(join(ROOT, f), 'utf8');
  } catch {
    return ''; // archivo listado pero eliminado del árbol de trabajo
  }
}

// Los patrones se arman por partes para que este archivo no se detecte a sí mismo.
const FORBIDDEN_IN_BACKENDS: [string, RegExp][] = [
  ['SpreadsheetApp (usar Sheets API v4)', new RegExp(['\\bSpreadsheet', 'App\\s*\\.'].join(''))],
  ['deleteRow (usar soft-delete con deleted_at)', new RegExp(['\\.delete', 'Rows?\\s*\\('].join(''))],
  ['detección de ediciones manuales', new RegExp(['function\\s+onEd', 'it\\b|cambio', 'Externo_?\\s*\\('].join(''))],
];

describe('higiene del repositorio público', () => {
  const files = repoFiles();

  it('no versiona planillas, documentos ni configuración local con secretos', () => {
    const bad = files.filter((f) => /\.(xlsx?|csv|pdf|docx?)$/i.test(f) || /(^|\/)(\.env(\..+)?|\.clasp\.json|\.clasprc\.json)$/.test(f));
    expect(bad.filter((f) => !f.endsWith('.env.example'))).toEqual([]);
  });

  it('no contiene RUTs, claves de API, llaves privadas ni correos reales', () => {
    const rut = /\b\d{1,2}\.\d{3}\.\d{3}-[\dkK]\b|\b\d{7,8}-[\dkK]\b/;
    const apiKey = new RegExp(['gsk', '_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE', ' KEY'].join(''));
    const email = /[A-Za-z0-9._%+-]+@(?!example\.(?:com|cl|org)\b)[A-Za-z0-9-]+\.[A-Za-z.]{2,}/;
    const offenders: string[] = [];
    for (const f of files) {
      const text = read(f);
      if (rut.test(text)) offenders.push(`${f}: posible RUT`);
      if (apiKey.test(text)) offenders.push(`${f}: posible clave o llave privada`);
      const m = email.exec(text);
      if (m) offenders.push(`${f}: correo ${m[0]}`);
    }
    expect(offenders).toEqual([]);
  });

  it('no incrusta IDs de planillas o carpetas de Google en el código', () => {
    const driveId = /\b1[A-Za-z0-9_-]{32,43}\b/;
    const offenders = files.filter((f) => /\.(ts|js|mjs|json)$/.test(f) && driveId.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it('los backends respetan las prohibiciones del motor headless', () => {
    const offenders: string[] = [];
    for (const f of files.filter((x) => x.startsWith('backends/') && x.endsWith('.ts'))) {
      const text = read(f);
      for (const [rule, re] of FORBIDDEN_IN_BACKENDS) if (re.test(text)) offenders.push(`${f}: ${rule}`);
    }
    expect(offenders).toEqual([]);
  });

  it('el frontend no inyecta HTML, no evalúa código y no persiste el token fuera de sessionStorage', () => {
    const rules: [string, RegExp][] = [
      ['HTML sin escapar', new RegExp(['dangerously', 'SetInnerHTML|\\.inner', 'HTML\\s*='].join(''))],
      ['evaluación de código', new RegExp(['\\bev', 'al\\s*\\(|new\\s+Func', 'tion\\s*\\('].join(''))],
      ['localStorage (usar sessionStorage + IndexedDB)', new RegExp(['local', 'Storage'].join(''))],
    ];
    const offenders: string[] = [];
    for (const f of files.filter((x) => x.startsWith('apps/web/src/'))) {
      const text = read(f);
      for (const [rule, re] of rules) if (re.test(text)) offenders.push(`${f}: ${rule}`);
    }
    expect(offenders).toEqual([]);
  });

  it('solo los adaptadores tocan globales de Apps Script', () => {
    const globals = /\b(Sheets|Drive|CacheService|LockService|PropertiesService|Utilities|ContentService|UrlFetchApp|ScriptApp|DriveApp|MailApp|GmailApp)\./;
    const allowed = new Set(['backends/shared/gas_adapters.ts', 'backends/shared/gas_app.ts']);
    const offenders = files.filter((f) => f.startsWith('backends/') && f.endsWith('.ts') && !f.endsWith('.d.ts') && !allowed.has(f) && globals.test(read(f)));
    expect(offenders).toEqual([]);
  });
});
