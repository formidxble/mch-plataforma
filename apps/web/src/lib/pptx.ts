/**
 * PowerPoint sin dependencias: convierte las láminas de una presentación en un `.pptx` con textos, barras y tablas que se
 * pueden editar. Usa el mismo ZIP de `xlsx.ts`. Las medidas siguen a la lámina en pantalla: 1 unidad = 1 % del ancho.
 */
import { formatDate } from './dates';
import type { Lamina } from './libroPresentaciones';
import { xmlText, zipStored } from './xlsx';

export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const ANCHO = 12192000;
const ALTO = 6858000;
const U = ANCHO / 100;
const emu = (n: number) => Math.round(n * U);
/** Tamaño de letra: 1 % del ancho son 9,6 puntos (se escribe en centésimas). */
const letra = (n: number) => Math.round(n * 9.6) * 100;

const AZUL = '1E3A6B';
const DORADO = 'EAB308';
const TEXTO = '1F2937';
const GRIS = '64748B';
const SUAVE = 'F1F5F9';
const LINEA = 'CBD5E1';
const LETRA = 'Arial';

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const GRUPO = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

interface Txt {
  t: string;
  size: number;
  color?: string;
  bold?: boolean;
  align?: 'l' | 'r' | 'ctr';
}
const color = (c: string) => `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>`;
const fuente = (x: Pick<Txt, 'size' | 'bold' | 'color'>) => `lang="es-CL" sz="${letra(x.size)}"${x.bold ? ' b="1"' : ''} dirty="0">${color(x.color ?? TEXTO)}<a:latin typeface="${LETRA}"/>`;
const parrafo = (x: Txt, vineta = false) =>
  `<a:p><a:pPr algn="${x.align ?? 'l'}"${vineta ? ` marL="${emu(2.2)}" indent="-${emu(2.2)}"` : ''}>${vineta ? `<a:spcAft><a:spcPts val="900"/></a:spcAft><a:buFont typeface="Arial"/><a:buChar char="•"/>` : '<a:buNone/>'}</a:pPr><a:r><a:rPr ${fuente(x)}</a:rPr><a:t>${xmlText(x.t)}</a:t></a:r></a:p>`;

/** Formas de una lámina, con su numeración. */
class Lienzo {
  private id = 1;
  xml = '';
  caja(nombre: string, x: number, y: number, w: number, h: number, ps: Txt[], o: { ancla?: 't' | 'ctr' | 'b'; vineta?: boolean; titulo?: boolean } = {}): void {
    const id = ++this.id;
    // El título usa el marcador de la plantilla: así aparece en el esquema y lo leen los lectores de pantalla.
    this.xml += `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${nombre} ${id}"/><p:cNvSpPr${o.titulo ? '><a:spLocks noGrp="1"/></p:cNvSpPr>' : ' txBox="1"/>'}<p:nvPr>${o.titulo ? '<p:ph type="title"/>' : ''}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${o.ancla ?? 't'}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${ps.map((p) => parrafo(p, o.vineta)).join('')}</p:txBody></p:sp>`;
  }
  rect(nombre: string, x: number, y: number, w: number, h: number, c: string): void {
    const id = ++this.id;
    this.xml += `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${nombre} ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${Math.max(1, emu(w))}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${color(c)}<a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="es-CL"/></a:p></p:txBody></p:sp>`;
  }
  tabla(x: number, y: number, anchos: number[], alto: number, filas: (string | number)[][]): void {
    const id = ++this.id;
    const nada = ['lnL', 'lnR', 'lnT'].map((l) => `<a:${l} w="0"><a:noFill/></a:${l}>`).join('');
    const fila = (r: (string | number)[], i: number) =>
      `<a:tr h="${emu(alto)}">${anchos.map((_, j) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${parrafo({ t: String(r[j] ?? ''), size: 1.5, bold: i === 0, color: i === 0 ? AZUL : TEXTO, align: j ? 'r' : 'l' })}</a:txBody><a:tcPr marL="${emu(0.8)}" marR="${emu(0.8)}" marT="${emu(0.3)}" marB="${emu(0.3)}" anchor="ctr">${nada}<a:lnB w="${i === 0 ? 19050 : 6350}">${color(i === 0 ? AZUL : LINEA)}</a:lnB><a:noFill/></a:tcPr></a:tc>`).join('')}</a:tr>`;
    this.xml += `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Tabla ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${anchos.reduce((a, w) => a + emu(w), 0)}" cy="${emu(alto) * filas.length}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${anchos.map((w) => `<a:gridCol w="${emu(w)}"/>`).join('')}</a:tblGrid>${filas.map(fila).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  }
}

function lamina(x: Lamina, n: number): string {
  const l = new Lienzo();
  const portada = x.tipo === 'portada';
  const M = 4.4;
  const W = 100 - 2 * M;
  if (x.tipo === 'portada') {
    l.caja('Título', 8, 12, 84, 9, [{ t: x.titulo, size: 5.2, bold: true, color: 'FFFFFF' }], { ancla: 'b', titulo: true });
    l.caja('Subtítulo', 8, 22, 84, 4, [{ t: x.sub, size: 2.6, color: DORADO }]);
    l.caja('Datos', 8, 28, 84, 12, x.lineas.map((t) => ({ t, size: 1.9, color: 'FFFFFF' })));
  } else {
    l.caja('Título', M, 3.4, W, 4.4, [{ t: x.titulo, size: 3.2, bold: true, color: AZUL }], { titulo: true });
    if (x.sub) l.caja('Subtítulo', M, 7.9, W, 2.8, [{ t: x.sub, size: 1.9, color: GRIS }]);
    const y = x.sub ? 12 : 10.5;
    if (x.tipo === 'cifras') {
      const w = (W - 3 * 2.4) / 4;
      x.cifras.forEach(([k, v], i) => {
        const cx = M + (i % 4) * (w + 2.4);
        const cy = y + Math.floor(i / 4) * 12.5;
        l.rect('Línea', cx, cy, w, 0.25, DORADO);
        l.caja('Cifra', cx, cy + 1, w, 5, [{ t: v, size: 4, bold: true, color: AZUL }]);
        l.caja('Nombre', cx, cy + 6, w, 4.6, [{ t: k, size: 1.6 }]);
      });
    } else if (x.tipo === 'barras') {
      const pista = W - 25 - 13 - 2.8;
      x.barras.forEach((b, i) => {
        const cy = y + i * 3.2;
        const parte = Math.min(1, Math.max(0, b.valor / x.max));
        l.caja('Nombre', M, cy, 25, 2.6, [{ t: b.label, size: 1.6, align: 'r' }], { ancla: 'ctr' });
        l.rect('Fondo', M + 26.4, cy + 0.35, pista, 1.9, SUAVE);
        if (parte > 0) l.rect('Barra', M + 26.4, cy + 0.35, pista * parte, 1.9, AZUL);
        l.caja('Valor', M + 26.4 + pista + 1.4, cy, 13, 2.6, [{ t: b.texto, size: 1.6, bold: true }], { ancla: 'ctr' });
      });
    } else if (x.tipo === 'puntos') {
      l.caja('Puntos', M, y, W, 52 - y, x.puntos.map((t) => ({ t, size: 2 })), { vineta: true });
    } else {
      const cols = Math.max(1, x.head.length);
      const primera = cols === 1 ? W : Math.max(26, W - (cols - 1) * 15);
      l.tabla(M, y, x.head.map((_, i) => (i ? (W - primera) / (cols - 1) : primera)), 3.1, [x.head, ...x.rows]);
    }
  }
  const nota = 'nota' in x ? (x.nota ?? '') : '';
  if (nota) l.caja('Nota', M, 52.4, 62, 2.4, [{ t: nota, size: 1.25, color: GRIS }], { ancla: 'b' });
  l.caja('Pie', 68, 52.4, 100 - 68 - M, 2.4, [{ t: `Colegio Marina de Chile · ${n}`, size: 1.25, color: portada ? LINEA : GRIS, align: 'r' }], { ancla: 'b' });
  return `${CAB}<p:sld ${NS}><p:cSld><p:bg><p:bgPr>${color(portada ? AZUL : 'FFFFFF')}<a:effectLst/></p:bgPr></p:bg><p:spTree>${GRUPO}${l.xml}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

const relaciones = (l: [string, string][]) => `${CAB}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${l.map(([tipo, destino], i) => `<Relationship Id="rId${i + 1}" Type="${tipo.startsWith('http') ? tipo : `${REL}/${tipo}`}" Target="${destino}"/>`).join('')}</Relationships>`;

/** Marcador de título (plantilla y diseño): de él heredan los títulos de las láminas. */
const TITULO = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Título"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${emu(4.4)}" y="${emu(3.4)}"/><a:ext cx="${emu(91.2)}" cy="${emu(4.4)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0"/><a:lstStyle/><a:p><a:r><a:rPr lang="es-CL"/><a:t>Título</a:t></a:r></a:p></p:txBody></p:sp>`;

function tema(): string {
  const c = (n: string, v: string) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
  const letraTema = (n: string) => `<a:${n}><a:latin typeface="${LETRA}"/><a:ea typeface=""/><a:cs typeface=""/></a:${n}>`;
  const ph = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const ln = (w: number) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${ph}<a:prstDash val="solid"/></a:ln>`;
  const ef = '<a:effectStyle><a:effectLst/></a:effectStyle>';
  return `${CAB}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Colegio"><a:themeElements><a:clrScheme name="Colegio">${c('dk1', TEXTO)}${c('lt1', 'FFFFFF')}${c('dk2', AZUL)}${c('lt2', SUAVE)}${c('accent1', AZUL)}${c('accent2', DORADO)}${c('accent3', '64748B')}${c('accent4', '0F766E')}${c('accent5', 'B45309')}${c('accent6', '9F1239')}${c('hlink', '1D4ED8')}${c('folHlink', '6D28D9')}</a:clrScheme><a:fontScheme name="Colegio">${letraTema('majorFont')}${letraTema('minorFont')}</a:fontScheme><a:fmtScheme name="Colegio"><a:fillStyleLst>${ph.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${ln(6350)}${ln(12700)}${ln(19050)}</a:lnStyleLst><a:effectStyleLst>${ef.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${ph.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

export function buildPptx(laminas: Lamina[], titulo: string, hoy: string): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const f: { name: string; data: Uint8Array }[] = [];
  const pon = (name: string, xml: string) => f.push({ name, data: enc.encode(xml) });
  const tipo = (parte: string, t: string) => `<Override PartName="${parte}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`;
  const vacia = `<p:cSld><p:bg><p:bgPr>${color('FFFFFF')}<a:effectLst/></p:bgPr></p:bg><p:spTree>${GRUPO}${TITULO}</p:spTree></p:cSld>`;
  const nivel = (sz: number, b: string) => `<a:lvl1pPr algn="l"><a:buNone/><a:defRPr sz="${sz}"${b}><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="${LETRA}"/></a:defRPr></a:lvl1pPr>`;

  pon('[Content_Types].xml', `${CAB}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${tipo('/ppt/presentation.xml', 'presentationml.presentation.main')}${tipo('/ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster')}${tipo('/ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout')}${tipo('/ppt/theme/theme1.xml', 'theme')}${laminas.map((_, i) => tipo(`/ppt/slides/slide${i + 1}.xml`, 'presentationml.slide')).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${tipo('/docProps/app.xml', 'extended-properties')}</Types>`);
  pon('_rels/.rels', relaciones([['officeDocument', 'ppt/presentation.xml'], ['http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'], ['extended-properties', 'docProps/app.xml']]));
  pon('docProps/core.xml', `${CAB}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlText(titulo)}</dc:title><dc:subject>${xmlText(formatDate(hoy))}</dc:subject><dc:creator>Colegio Marina de Chile</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${hoy}T12:00:00Z</dcterms:created></cp:coreProperties>`);
  pon('docProps/app.xml', `${CAB}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Slides>${laminas.length}</Slides></Properties>`);
  pon('ppt/presentation.xml', `${CAB}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${laminas.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${ANCHO}" cy="${ALTO}"/><p:notesSz cx="${ALTO}" cy="9144000"/></p:presentation>`);
  pon('ppt/_rels/presentation.xml.rels', relaciones([['slideMaster', 'slideMasters/slideMaster1.xml'], ['theme', 'theme/theme1.xml'], ...laminas.map((_, i): [string, string] => ['slide', `slides/slide${i + 1}.xml`])]));
  pon('ppt/slideMasters/slideMaster1.xml', `${CAB}<p:sldMaster ${NS}>${vacia}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${nivel(3100, ' b="1"')}</p:titleStyle><p:bodyStyle>${nivel(1900, '')}</p:bodyStyle><p:otherStyle>${nivel(1800, '')}</p:otherStyle></p:txStyles></p:sldMaster>`);
  pon('ppt/slideMasters/_rels/slideMaster1.xml.rels', relaciones([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']]));
  pon('ppt/slideLayouts/slideLayout1.xml', `${CAB}<p:sldLayout ${NS} type="titleOnly" preserve="1">${vacia.replace('<p:cSld>', '<p:cSld name="Solo título">')}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
  pon('ppt/slideLayouts/_rels/slideLayout1.xml.rels', relaciones([['slideMaster', '../slideMasters/slideMaster1.xml']]));
  pon('ppt/theme/theme1.xml', tema());
  laminas.forEach((x, i) => {
    pon(`ppt/slides/slide${i + 1}.xml`, lamina(x, i + 1));
    pon(`ppt/slides/_rels/slide${i + 1}.xml.rels`, relaciones([['slideLayout', '../slideLayouts/slideLayout1.xml']]));
  });
  return zipStored(f);
}
