/**
 * Lector mínimo de `.xlsx` en el navegador, sin dependencias: hojas con celdas de texto y número (las fechas vienen como
 * número de serie; ver `fechaSerie`). Ignora a propósito colores, negritas y fórmulas: solo se leen valores (AGENTS §2).
 */
export interface HojaLeida {
  name: string;
  rows: (string | number)[][];
}

const MAX_TOTAL = 60 * 1024 * 1024;

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Entradas de un ZIP que cumplen `want`, ya descomprimidas. */
export async function leerZip(bytes: Uint8Array<ArrayBuffer>, want: (name: string) => boolean): Promise<Map<string, Uint8Array>> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('El archivo no es un Excel .xlsx válido.');
  const out = new Map<string, Uint8Array>();
  let at = v.getUint32(end + 16, true);
  let total = 0;
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('El archivo está dañado.');
    const method = v.getUint16(at + 10, true);
    const size = v.getUint32(at + 20, true);
    const plain = v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (!want(name)) continue;
    total += plain;
    if (total > MAX_TOTAL) throw new Error('El archivo es demasiado grande para leerlo en el navegador.');
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = bytes.slice(from, from + size);
    if (method !== 0 && method !== 8) throw new Error('El archivo usa una compresión que no se puede leer.');
    out.set(name, method === 8 ? await inflate(data) : data);
  }
  return out;
}

const unesc = (s: string) =>
  s.replace(/&(?:lt|gt|quot|apos|amp|#x([0-9a-f]+)|#(\d+));/gi, (m, hex: string | undefined, dec: string | undefined) => {
    if (hex || dec) return String.fromCodePoint(parseInt(hex ?? dec!, hex ? 16 : 10));
    return { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&amp;': '&' }[m.toLowerCase()] ?? m;
  });
const attr = (tag: string, name: string) => unesc(new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? '');
/** Texto de un `<si>` o `<is>`: une los tramos y omite la guía fonética. */
const texto = (xml: string) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1]!)).join('');
const columna = (ref: string) => [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

export async function leerXlsx(bytes: Uint8Array<ArrayBuffer>): Promise<HojaLeida[]> {
  const zip = await leerZip(bytes, (n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(n));
  const text = (n: string) => new TextDecoder().decode(zip.get(n) ?? new Uint8Array());
  if (!zip.has('xl/workbook.xml')) throw new Error('El archivo no es un Excel .xlsx válido.');
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => texto(m[1] ?? ''));
  const rels = new Map([...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s([^>]*)>/g)].map((m) => [attr(m[1]!, 'Id'), attr(m[1]!, 'Target')]));
  return [...text('xl/workbook.xml').matchAll(/<sheet\s([^>]*)>/g)].map((m) => {
    const target = (rels.get(attr(m[1]!, 'r:id')) ?? '').replace(/^\/?(xl\/)?/, 'xl/');
    const rows: (string | number)[][] = [];
    let auto = 0;
    for (const r of text(target).matchAll(/<row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const at = Number(attr(r[1] ?? '', 'r')) || auto + 1;
      auto = at;
      const row: (string | number)[] = [];
      for (const c of (r[2] ?? '').matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = c[1] ?? '';
        const ref = attr(tag, 'r');
        const col = ref ? columna(ref) : row.length;
        const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(c[2] ?? '')?.[1];
        const t = attr(tag, 't');
        let value: string | number = '';
        if (t === 'inlineStr') value = texto(c[2] ?? '');
        else if (raw !== undefined) value = t === 's' ? (shared[Number(raw)] ?? '') : t === 'str' || t === 'e' ? unesc(raw) : t === 'b' ? (raw === '1' ? 'VERDADERO' : 'FALSO') : Number(raw);
        while (row.length < col) row.push('');
        row[col] = value;
      }
      while (rows.length < at - 1) rows.push([]);
      rows[at - 1] = row;
    }
    return { name: attr(m[1]!, 'name'), rows };
  });
}

/** Número de serie de Excel → `AAAA-MM-DD` (vacío si no corresponde a una fecha razonable). */
export function fechaSerie(n: number): string {
  if (!Number.isFinite(n) || n < 20_000 || n > 80_000) return '';
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).toISOString().slice(0, 10);
}
