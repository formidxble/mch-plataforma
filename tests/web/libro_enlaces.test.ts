import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../../apps/web/src');
const AREAS = join(SRC, 'modules/libro/areas');
const archivos = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? archivos(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
const areas = readdirSync(AREAS, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

/** Segunda parte de la ruta que cada área atiende con un nombre fijo. Un área nueva o una vista nueva se agrega aquí. */
const VISTAS: Record<string, string[]> = {
  asistencia: ['planilla', 'panel', 'justificaciones', 'suspensiones', 'control'],
  cargas: ['nomina', 'matricula', 'sin-curso', 'notas', 'funcionarios', 'exportar'],
  cartas: ['generar', 'actas'],
  configuracion: ['cartas', 'correos', 'metas', 'traspaso', 'firmantes', 'normativas', 'variables'],
  enfermeria: ['atenciones', 'accidentes', 'estadisticas', 'seguro'],
  entrevistas: ['registrar', 'cita', 'ficha', 'ficha-en-blanco', 'historial', 'registro', 'jefes', 'firmadas', 'acuerdos', 'solicitudes', 'metas', 'correos'],
  informes: ['ficha', 'presentaciones'],
  pie: ['planes'],
  resultados: ['dia', 'lector', 'prebasica', 'condiciones'],
  riesgos: ['curso', 'imprimir'],
  traspaso: ['mis', 'personas', 'nuevos', 'plazo', 'curso', 'nuevo', 'imprimir'],
};

describe('enlaces entre áreas del Libro', () => {
  const textos = archivos(SRC).map((f) => ({ f: f.slice(SRC.length + 1), t: readFileSync(f, 'utf8') }));
  it('todos llegan a un área y a una vista que existen', () => {
    const rotos: string[] = [];
    let total = 0;
    for (const { f, t } of textos) {
      for (const m of t.matchAll(/["'`#]\/libro\/([a-z-]+)(?:\/([a-z-]+))?(?=["'`/?])/g)) {
        total++;
        const [, area = '', vista] = m;
        if (area === 'panel' && !vista) continue;
        if (!areas.includes(area) || (vista && !VISTAS[area]?.includes(vista))) rotos.push(`${f}: ${m[0].slice(1)}`);
      }
    }
    expect(rotos).toEqual([]);
    expect(total).toBeGreaterThan(60);
  });
  it('no quedan áreas por construir', () => {
    expect(textos.filter((x) => /PorConstruir/.test(x.t)).map((x) => x.f)).toEqual([]);
  });
});
