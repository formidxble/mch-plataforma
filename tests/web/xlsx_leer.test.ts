import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildXlsx, zipStored } from '../../apps/web/src/lib/xlsx';
import { fechaSerie, leerXlsx, leerZip } from '../../apps/web/src/lib/xlsxLeer';

const enc = (s: string) => new TextEncoder().encode(s);

describe('lector de .xlsx', () => {
  it('lee lo que escribe la plataforma', async () => {
    const hojas = await leerXlsx(buildXlsx([{ name: '1° básico', rows: [['Nombre', 'Días'], ['Ana & «Beto» <x>', 3], ['', 4.5]] }, { name: 'Vacía', rows: [] }]));
    expect(hojas.map((h) => h.name)).toEqual(['1° básico', 'Vacía']);
    expect(hojas[0]!.rows[0]).toEqual(['Nombre', 'Días']);
    expect(hojas[0]!.rows[1]).toEqual(['Ana & «Beto» <x>', 3]);
    expect(hojas[0]!.rows[2]![1]).toBe(4.5);
  });

  it('textos compartidos con formato, celdas y filas saltadas', async () => {
    const zip = zipStored([
      { name: 'xl/workbook.xml', data: enc('<workbook><sheets><sheet name="H" sheetId="1" r:id="rId9"/></sheets></workbook>') },
      { name: 'xl/_rels/workbook.xml.rels', data: enc('<Relationships><Relationship Target="/xl/worksheets/hoja.xml" Id="rId9"/></Relationships>') },
      { name: 'xl/sharedStrings.xml', data: enc('<sst><si><r><rPr><b/></rPr><t>Uno </t></r><r><t xml:space="preserve">dos</t></r></si><si><t>&#243;x</t></si></sst>') },
      { name: 'xl/worksheets/hoja.xml', data: enc('<worksheet><sheetData><row r="2"><c r="B2" t="s"><v>0</v></c><c r="D2" t="s"><v>1</v></c></row><row r="4"><c r="A4"/><c r="B4" t="b"><v>1</v></c></row></sheetData></worksheet>') },
    ]);
    const [h] = await leerXlsx(zip);
    expect(h!.rows).toEqual([[], ['', 'Uno dos', '', 'óx'], [], ['', 'VERDADERO']]);
  });

  it('descomprime y rechaza lo que no es un Excel', async () => {
    const plain = enc('hola '.repeat(50));
    const data = new Uint8Array(deflateRawSync(plain));
    const zip = zipStored([{ name: 'a.txt', data }]);
    const v = new DataView(zip.buffer);
    let cd = 0;
    while (v.getUint32(cd, true) !== 0x02014b50) cd++;
    v.setUint16(cd + 10, 8, true);
    v.setUint32(cd + 24, plain.length, true);
    expect((await leerZip(zip, () => true)).get('a.txt')).toEqual(plain);
    await expect(leerXlsx(new Uint8Array(enc('RUN;Nombre')))).rejects.toThrow('no es un Excel');
  });

  it('fechas en número de serie', () => {
    expect(fechaSerie(46_381)).toBe('2026-12-25');
    expect(fechaSerie(3)).toBe('');
  });
});
