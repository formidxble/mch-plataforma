import { describe, expect, it } from 'vitest';
import { buildXlsx, crc32, sheetName, tableRows, xmlText, zipStored } from '../../apps/web/src/lib/xlsx';

/** Lee las entradas de un ZIP «stored» por su directorio central. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(dv.getUint32(end, true)).toBe(0x06054b50);
  const count = dv.getUint16(end + 10, true);
  let at = dv.getUint32(end + 16, true);
  const dec = new TextDecoder();
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(dv.getUint32(at, true)).toBe(0x02014b50);
    const crc = dv.getUint32(at + 16, true);
    const size = dv.getUint32(at + 24, true);
    const nameLen = dv.getUint16(at + 28, true);
    const off = dv.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    expect(dv.getUint32(off, true)).toBe(0x04034b50);
    const localName = dv.getUint16(off + 26, true);
    const data = bytes.subarray(off + 30 + localName, off + 30 + localName + size);
    expect(crc32(data)).toBe(crc);
    out.set(name, dec.decode(data));
    at += 46 + nameLen;
  }
  return out;
}

describe('xlsx mínimo (Descargar base unificada)', () => {
  it('crc32 coincide con el valor de referencia', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('el ZIP lista cada archivo con su CRC y su contenido', () => {
    const files = unzip(zipStored([{ name: 'a.txt', data: new TextEncoder().encode('hola') }, { name: 'ñ/b.xml', data: new TextEncoder().encode('<x/>') }]));
    expect([...files.keys()]).toEqual(['a.txt', 'ñ/b.xml']);
    expect(files.get('a.txt')).toBe('hola');
  });

  it('arma el libro con una hoja por tabla, encabezado e inline strings escapados', () => {
    const rows = tableRows([
      { id: 'crs_1', name: '1° Básico <A> & B', orden: 1, tags: ['x'] },
      { id: 'crs_2', ciclo: 'Primer ciclo' },
    ]);
    expect(rows[0]).toEqual(['id', 'name', 'orden', 'tags', 'ciclo']);
    expect(rows[1]).toEqual(['crs_1', '1° Básico <A> & B', 1, '["x"]', '']);
    const files = unzip(buildXlsx([{ name: 'LEEME', rows: [['Respaldo']] }, { name: 'courses', rows }]));
    expect(files.get('xl/workbook.xml')).toContain('<sheet name="courses" sheetId="2" r:id="rId2"/>');
    const sheet = files.get('xl/worksheets/sheet2.xml')!;
    expect(sheet).toContain('1° Básico &lt;A&gt; &amp; B');
    expect(sheet).toContain('<c r="C2"><v>1</v></c>');
    expect(files.get('[Content_Types].xml')).toContain('/xl/worksheets/sheet2.xml');
  });

  it('nombres de hoja válidos y únicos', () => {
    const used = new Set<string>();
    expect(sheetName('a/b:c', used)).toBe('a b c');
    expect(sheetName('a b c', used)).toBe('a b c 2');
    expect(sheetName('x'.repeat(40), used)).toHaveLength(31);
    expect(xmlText('a\u0001b"')).toBe('ab&quot;');
  });
});
