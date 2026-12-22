/**
 * Lectura local de CSV/JSON para cargas masivas: el archivo nunca sale del navegador salvo como
 * registros hacia `admin.importBatch`. Sin parseo de colores ni formatos de Excel (AGENTS.md §2.3).
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const sep = detectSeparator(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

/** `;` es común en planillas exportadas con configuración regional chilena. */
function detectSeparator(text: string): string {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => first.split(ch).length - 1;
  return count(';') > count(',') ? ';' : count('\t') > count(',') ? '\t' : ',';
}

/** Convierte una celda: JSON si parece objeto/lista, booleanos y números enteros; el resto texto. */
export function cellValue(v: string): unknown {
  const s = v.trim();
  if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'))) {
    try {
      return JSON.parse(s);
    } catch {
      return s;
    }
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  return s;
}

export interface ParsedImport {
  records: Record<string, unknown>[];
  errors: string[];
}

/** Primera fila = nombres de campo; exige `id` con el prefijo de la tabla (salvo `requireId: false`). */
export function toRecords(input: string, idPrefix: string, opts: { requireId?: boolean } = {}): ParsedImport {
  const requireId = opts.requireId ?? true;
  const trimmed = input.trim();
  const errors: string[] = [];
  let records: Record<string, unknown>[] = [];
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed) as unknown;
      if (!Array.isArray(arr)) throw new Error();
      records = arr.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r));
    } catch {
      return { records: [], errors: ['El JSON no es una lista de objetos válida.'] };
    }
  } else {
    const rows = parseCsv(trimmed);
    const head = (rows[0] ?? []).map((h) => h.trim());
    if (requireId && !head.includes('id')) return { records: [], errors: ['La primera fila debe tener los nombres de campo e incluir «id».'] };
    records = rows.slice(1).map((r) => {
      const o: Record<string, unknown> = {};
      head.forEach((h, i) => {
        if (h && r[i] !== undefined && r[i] !== '') o[h] = cellValue(r[i]!);
      });
      return o;
    });
  }
  if (!requireId) return { records, errors: [] };
  const seen = new Set<string>();
  records.forEach((r, i) => {
    const id = r.id;
    if (typeof id !== 'string' || !id.startsWith(idPrefix)) errors.push(`Fila ${i + 2}: id debe comenzar con «${idPrefix}».`);
    else if (seen.has(id)) errors.push(`Fila ${i + 2}: id repetido (${id}).`);
    else seen.add(id);
  });
  return { records, errors: errors.slice(0, 20) };
}

export function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
