import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cursosDeNivel, loadCatalog, nivelDeCurso, oasDe, type Catalog } from '../../apps/web/src/lib/catalog';
import { assertClean, buildCatalog, slug, type CatalogSources } from '../../scripts/catalogo/catalogo';

const OA_HEAD = 'Ciclo,Curso,Asignatura,Unidad,Nombre de la unidad,OA,Eje (Bases Curriculares),Objetivo de Aprendizaje,Programa de estudio (Drive)';
const EL_HEAD = 'oa_key,ciclo,curso,asignatura,unidad,nombre_unidad,oa_codigo,eje,objetivo_aprendizaje,programa_url';
const STD_HEAD = 'doc_id,documento,archivo_pdf,drive_file_id,asignatura,curso_evaluado,cobertura_tramo,puntaje_elemental,puntaje_adecuado,codigo_indicador,eje_simce,tema,nivel_minimo,descriptor_elemental,descriptor_adecuado,descriptor_sobre_adecuado';
const CRUCE_HEAD = 'Ciclo,Curso,Asignatura,Unidad,OA,Eje OA MINEDUC,Descripción OA MINEDUC,Estado Banco Material,Documento Estándares SIMCE,Tipo de Vínculo,Código Estándar,Dimensión / Eje Estándar,Tema del Estándar,Nivel Mínimo Exigido,Requisito Mínimo Elemental (Inicio / Nivelación),Requisito Mínimo Adecuado (Meta Guía / Evaluación),Expectativa Curricular / Sobre Adecuado (Desafío),Orientación para Preparar Guías y Evaluaciones';
const FOLDER = 'https://drive.google.com/drive/folders/carpeta_programa';
/** Ejemplos armados en ejecución para no dejar literales que parezcan IDs o RUT reales en el repositorio. */
const FILE_ID = ['1AbCdEfGhIjKlMnOp', 'QrStUvWxYz012345'].join('');
const FAKE_RUT = ['12.345', '.678-5'].join('');

function sources(over: Partial<CatalogSources> = {}): CatalogSources {
  return {
    oaPorUnidad: [
      OA_HEAD,
      `1° Ciclo,1° Básico,Matemática,Unidad 1,Números hasta 20,OA 1,Números y operaciones,"Contar números del 0 al 100.",${FOLDER}`,
      `1° Ciclo,1° Básico,Matemática,Unidad 2,Glosario,OA 1,Números y operaciones,"Contar  números del 0 al 100. ",${FOLDER}`,
      `1° Ciclo,1° Básico,Matemática,Unidad 2,,OA 12,Geometría,"Describir la posición de objetos. Los estudiantes serán capaces de:",${FOLDER}`,
      `E. Media,1° Medio,Ciencias Naturales,Física · Unidad 1,Ondas y sonido,OA 9,Física,"Explicar fenómenos del sonido.",${FOLDER}`,
      `E. Media,3° y 4° Medio (FG),Filosofía,Transversal (todas las unidades),,OA 1,Filosofía,"Formular preguntas filosóficas.",${FOLDER}`,
    ].join('\n'),
    electivos: [EL_HEAD, `"Electivos|Física|General|OA 1",Enseñanza Media,Electivos,Física,General,Plan Diferenciado HC,OA 1,Plan Diferenciado HC,"Analizar el movimiento.",${FOLDER}`].join('\n'),
    estandares: [STD_HEAD, `2_Mat,Estándares de Aprendizaje — Matemática 4° Básico,4° Mat.pdf,${FILE_ID},Matemática,4° Básico,Contenidos de 1° a 4° básico,200 a 247 puntos,248 puntos o más,M4-NUM-01,Números,Conteo,Elemental,"Contar hasta 100.","Contar hasta 1000.",`].join('\n'),
    cruce: [
      CRUCE_HEAD,
      '1° Ciclo,1° Básico,Matemática,Unidad 1,OA 1,Números,Contar,Con material,4° Mat.pdf,Indirecto,M4-NUM-01,Números,Conteo,Elemental,Texto de la escuela,Texto,Texto,Orientación redactada',
      '1° Ciclo,1° Básico,Matemática,Unidad 2,OA 1,Números,Contar,Con material,4° Mat.pdf,Progresión a Directo,M4-NUM-01,Números,Conteo,Elemental,Texto de la escuela,Texto,Texto,Orientación redactada',
    ].join('\n'),
    ...over,
  };
}

const META = { version: '2026.1', actualizado: '2026-12-22' };

describe('importador del catálogo curricular', () => {
  const cat = buildCatalog(sources(), META);

  it('un OA por curso, asignatura y número, con todas sus unidades', () => {
    const oa = cat.oas.find((o) => o.id === 'oa_1b_matematica_1')!;
    expect(oa).toMatchObject({ codigo: 'OA 1', numero: 1, curso: '1b', asignatura: 'matematica', eje: 'Números y operaciones', descripcion: 'Contar números del 0 al 100.', unidades: ['1', '2'] });
    expect(cat.oas.map((o) => o.id)).toEqual(['oa_1b_matematica_1', 'oa_1b_matematica_12', 'oa_1m_ciencias-naturales_9', 'oa_3m4m_filosofia_1', 'oa_hc_fisica_1']);
  });

  it('unidades por eje (Ciencias 1°–2° medio), transversales y generales', () => {
    expect(cat.unidades.find((u) => u.curso === '1m')).toEqual({ curso: '1m', asignatura: 'ciencias-naturales', unidad: 'fisica-1', etiqueta: 'Física · Unidad 1', nombre: 'Ondas y sonido' });
    expect(cat.unidades.find((u) => u.curso === '3m4m')).toMatchObject({ unidad: 'transversal' });
    expect(cat.unidades.find((u) => u.curso === 'hc')).toEqual({ curso: 'hc', asignatura: 'fisica', unidad: 'general', etiqueta: 'General' });
  });

  it('quita restos del PDF pegados al final del OA', () => {
    expect(cat.oas.find((o) => o.id === 'oa_1b_matematica_12')!.descripcion).toBe('Describir la posición de objetos.');
  });

  it('descarta nombres de unidad que no son títulos', () => {
    expect(cat.unidades.find((u) => u.curso === '1b' && u.unidad === '2')!.nombre).toBeUndefined();
    expect(cat.unidades.find((u) => u.curso === '1b' && u.unidad === '1')!.nombre).toBe('Números hasta 20');
  });

  it('vínculo OA ↔ estándar sin duplicados, conservando el más fuerte', () => {
    expect(cat.oas.find((o) => o.id === 'oa_1b_matematica_1')!.estandares_simce).toEqual([{ id: 'sim_m4-num-01', vinculo: 'progresion' }]);
    expect(cat.estandares_simce[0]).toMatchObject({ id: 'sim_m4-num-01', codigo: 'M4-NUM-01', curso: '4b', nivel_minimo: 'Elemental', descriptor_sobre_adecuado: '' });
  });

  it('no copia enlaces, IDs de Drive ni orientaciones redactadas a mano', () => {
    const text = JSON.stringify(cat);
    expect(text).not.toContain('drive.google');
    expect(text).not.toContain(FILE_ID);
    expect(text).not.toContain('Orientación redactada');
    expect(text).not.toContain('Texto de la escuela');
  });

  it('rechaza datos inconsistentes', () => {
    expect(() => buildCatalog(sources({ oaPorUnidad: `${OA_HEAD}\nX,Sala Cuna,Matemática,Unidad 1,,OA 1,E,"D",` }), META)).toThrow(/curso desconocido/);
    expect(() => buildCatalog(sources({ oaPorUnidad: `${OA_HEAD}\nX,1° Básico,Matemática,Unidad 1,,OA 1,E,"Uno",\nX,1° Básico,Matemática,Unidad 2,,OA 1,E,"Otro",` }), META)).toThrow(/descripciones distintas/);
    expect(() => buildCatalog(sources({ cruce: `${CRUCE_HEAD}\nX,1° Básico,Matemática,Unidad 1,OA 1,,,,,Directo,M9-XXX-99,,,,,,,` }), META)).toThrow(/estándar inexistente/);
    expect(() => buildCatalog(sources({ cruce: `${CRUCE_HEAD}\nX,1° Básico,Matemática,Unidad 1,OA 99,,,,,Directo,M4-NUM-01,,,,,,,` }), META)).toThrow(/OA inexistente/);
    expect(() => buildCatalog(sources({ estandares: sources().estandares.replace('codigo_indicador', 'codigo') }), META)).toThrow(/falta la columna/);
    expect(() => buildCatalog(sources({ electivos: EL_HEAD }), META)).toThrow(/sin filas/);
  });

  it('el texto publicado no admite correos, RUT, enlaces ni IDs', () => {
    const base = buildCatalog(sources(), META);
    const withText = (descripcion: string): Catalog => ({ ...base, oas: [{ ...base.oas[0]!, descripcion }] });
    expect(() => assertClean(withText('Escriba a profe@example.cl'))).toThrow(/correo/);
    expect(() => assertClean(withText(`RUT ${FAKE_RUT}`))).toThrow(/RUT/);
    expect(() => assertClean(withText('Ver https://ejemplo.cl'))).toThrow(/enlace/);
    expect(() => assertClean(withText(`Archivo ${FILE_ID}`))).toThrow(/identificador/);
    expect(() => assertClean(base)).not.toThrow();
  });

  it('slug sin tildes ni signos', () => {
    expect(slug('Historia, Geografía y Ciencias Sociales')).toBe('historia-geografia-y-ciencias-sociales');
    expect(slug('Educación Física y Salud 1')).toBe('educacion-fisica-y-salud-1');
  });
});

describe('catálogo publicado (apps/web/public/catalogo)', () => {
  const cat = JSON.parse(readFileSync('apps/web/public/catalogo/oa-catalog.json', 'utf8')) as Catalog;
  const schema = JSON.parse(readFileSync('schemas/oa-catalog.json', 'utf8')) as { catalog_version: string; conteos: Record<string, number> };

  it('versión y conteos coinciden con schemas/oa-catalog.json', () => {
    expect(cat.catalog_version).toBe(schema.catalog_version);
    expect(schema.conteos).toEqual({
      cursos: cat.cursos.length,
      asignaturas: cat.asignaturas.length,
      unidades: cat.unidades.length,
      oas: cat.oas.length,
      estandares_simce: cat.estandares_simce.length,
      vinculos_oa_estandar: cat.oas.reduce((n, o) => n + o.estandares_simce.length, 0),
    });
    expect(cat.oas.length).toBeGreaterThan(1000);
    expect(cat.estandares_simce.length).toBeGreaterThan(100);
  });

  it('integridad: ids únicos y todas las referencias existen', () => {
    const ids = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
    const cursos = ids(cat.cursos);
    const asigs = ids(cat.asignaturas);
    const stds = ids(cat.estandares_simce);
    expect(ids(cat.oas).size).toBe(cat.oas.length);
    expect(stds.size).toBe(cat.estandares_simce.length);
    const unidades = new Set(cat.unidades.map((u) => `${u.curso}|${u.asignatura}|${u.unidad}`));
    expect(unidades.size).toBe(cat.unidades.length);
    for (const o of cat.oas) {
      expect(o.id).toMatch(/^oa_[a-z0-9]+_[a-z0-9-]+_\d+$/);
      expect(cursos.has(o.curso) && asigs.has(o.asignatura)).toBe(true);
      expect(o.descripcion.length).toBeGreaterThan(10);
      expect(o.unidades.length).toBeGreaterThan(0);
      for (const u of o.unidades) expect(unidades.has(`${o.curso}|${o.asignatura}|${u}`)).toBe(true);
      for (const e of o.estandares_simce) {
        expect(stds.has(e.id)).toBe(true);
        expect(['directo', 'progresion', 'indirecto']).toContain(e.vinculo);
      }
    }
    for (const s of cat.estandares_simce) expect(cursos.has(s.curso)).toBe(true);
  });

  it('es público: sin enlaces, correos, RUT ni IDs de Drive', () => {
    expect(() => assertClean(cat)).not.toThrow();
  });

  it('niveles del colegio → cursos del catálogo', () => {
    expect(nivelDeCurso('crs_1ba')).toBe('1b');
    expect(nivelDeCurso('crs_pk')).toBe('pk');
    expect(nivelDeCurso('3° Medio C')).toBe('3m');
    expect(nivelDeCurso('Kínder')).toBe('k');
    expect(nivelDeCurso('Taller')).toBe('');
    expect(cursosDeNivel(cat, '3m').map((c) => c.id)).toEqual(['3m', '3m4m', 'hc']);
    expect(oasDe(cat, '1b', 'matematica', '1').every((o) => o.unidades.includes('1'))).toBe(true);
  });
});

describe('carga del catálogo en el navegador', () => {
  it('una sola descarga por versión y reintento tras un error', async () => {
    let calls = 0;
    const failing = (async () => {
      calls++;
      return new Response('', { status: 404 });
    }) as typeof fetch;
    await expect(loadCatalog('x', failing)).rejects.toThrow(/404/);
    const ok = (async (url: string | URL | Request) => {
      calls++;
      expect(String(url)).toBe('./catalogo/oa-catalog.json?v=x');
      return new Response(JSON.stringify({ catalog_version: 'x' }), { status: 200 });
    }) as typeof fetch;
    await new Promise((r) => setTimeout(r, 0));
    const a = await loadCatalog('x', ok);
    const b = await loadCatalog('x', ok);
    expect(a).toBe(b);
    expect(calls).toBe(2);
  });
});
