import { describe, expect, it } from 'vitest';
import { cursoDeTexto, decodificar, digitoVerificador, emparejar, fechaIso, filasDeTexto, leerArchivo, numero, runFormato, runNorm, runValido, separarNombre, titulo } from '../../apps/web/src/lib/libroPlanillas';
import type { Rec } from '../../apps/web/src/lib/sync';
import { buildXlsx } from '../../apps/web/src/lib/xlsx';

/** RUN ficticio con dígito correcto, armado en la prueba (el repo no lleva RUN escritos). */
export const run = (cuerpo: number) => `${cuerpo}-${digitoVerificador(String(cuerpo))}`;
const courses = ['Pre-Kínder', 'Kínder', '1° Básico A', '1° Básico B', '8° Básico A', '1° Medio A', '4° Medio C'].map((name, i) => ({ id: `crs_${i}`, rev: 1, name, orden: i, status: 'activo' })) as Rec[];
const st = (id: string, course_id: string, p: string, m: string, n: string, extra = {}) => ({ id, rev: 1, course_id, apellido_paterno: p, apellido_materno: m, nombres: n, status: 'activo', ...extra }) as Rec;
const students = [st('stu_1', 'crs_2', 'Prueba', 'Uno', 'Ana María'), st('stu_2', 'crs_2', 'Prueba', 'Dos', 'Bruno'), st('stu_3', 'crs_3', 'Ñandú', 'Tres', 'Carla', { rut_norm: runNorm(run(11222333)) })];

describe('planillas del Libro', () => {
  it('reconoce cursos escritos de distintas formas', () => {
    const c = (t: string) => cursoDeTexto(t, courses);
    expect(c('1º BÁSICO B')).toBe('crs_3');
    expect(c('Curso: 1 Básico A - Jornada mañana')).toBe('crs_2');
    expect(c('PRE KINDER')).toBe('crs_0');
    expect(c('NT2 A')).toBe('crs_1');
    expect(c('I Medio A')).toBe('crs_5');
    expect(c('4M C')).toBe('crs_6');
    expect(c('1° Básico')).toBe(''); // hay dos paralelos
    expect(c('Hoja1')).toBe('');
  });

  it('empareja por RUN, por nombre en cualquier orden y no adivina entre dos', () => {
    expect(emparejar({ run: run(11222333), nombre: 'otra' }, students)).toEqual({ id: 'stu_3', modo: 'run' });
    expect(emparejar({ nombre: 'ANA MARIA PRUEBA UNO' }, students, 'crs_2')).toEqual({ id: 'stu_1', modo: 'nombre' });
    expect(emparejar({ nombre: 'Carla Nandu' }, students, 'crs_2')).toEqual({ id: 'stu_3', modo: 'parecido' });
    expect(emparejar({ nombre: 'Prueba' }, students, 'crs_2').id).toBe('');
    expect(emparejar({ nombre: 'Zoe Inventada' }, students, 'crs_2').id).toBe('');
  });

  it('RUN, números y fechas', () => {
    expect(runValido(run(11222333))).toBe(true);
    expect(runValido('1-1')).toBe(false);
    expect(runFormato(run(5111222))).toMatch(/^5\.111\.222-/);
    expect(numero('72,5 %')).toBe(72.5);
    expect(numero('L')).toBeNull();
    expect(fechaIso('5/3/2026')).toBe('2026-03-05');
    expect(fechaIso(46086)).toBe('2026-03-05');
    expect(fechaIso('31/02/2026')).toBe('');
  });

  it('separa apellidos con conectores y ordena mayúsculas', () => {
    expect(separarNombre('DE LA PRUEBA SOTO ANA MARIA')).toEqual({ apellido_paterno: 'DE LA PRUEBA', apellido_materno: 'SOTO', nombres: 'ANA MARIA' });
    expect(separarNombre('Prueba Soto, Ana')).toEqual({ apellido_paterno: 'Prueba', apellido_materno: 'Soto', nombres: 'Ana' });
    expect(titulo('MARÍA DE LOS ÁNGELES')).toBe('María de los Ángeles');
  });

  it('lee xlsx, CSV de Windows y HTML con extensión de Excel; explica los que no', async () => {
    const f = (name: string, b: Uint8Array) => ({ name, arrayBuffer: async () => b.slice().buffer as ArrayBuffer });
    expect((await leerArchivo(f('a.xlsx', buildXlsx([{ name: '1° A', rows: [['Nombre'], ['Ana']] }]))))[0]).toMatchObject({ name: '1° A', rows: [['Nombre'], ['Ana']] });
    const latin = Uint8Array.from([...'Año;Curso\n2026;K'].map((c) => c.charCodeAt(0)));
    expect(decodificar(latin)).toContain('Año');
    expect((await leerArchivo(f('sige.csv', latin)))[0]!.rows).toEqual([['Año', 'Curso'], ['2026', 'K']]);
    expect(filasDeTexto('<table><tr><th>Run</th></tr><tr><td>1&amp;2</td></tr></table>')).toEqual([['Run'], ['1&2']]);
    await expect(leerArchivo(f('x.pdf', new TextEncoder().encode('%PDF-1.7')))).rejects.toThrow(/Pegar texto/);
    await expect(leerArchivo(f('x.xls', Uint8Array.from([0xd0, 0xcf, 0x11])))).rejects.toThrow(/xlsx o CSV/);
  });
});
