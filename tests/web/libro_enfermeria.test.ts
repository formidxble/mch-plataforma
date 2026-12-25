/** Enfermería del Libro: accidentes, declaración, estadísticas y resguardo de casos pequeños (datos ficticios). */
import { describe, expect, it } from 'vitest';
import { cifra, declaracionData, edadEn, estadisticas, estadoSeguro, faltan, filasEstadisticas, formDe, formVacio, grupoMotivo, nivelDe, ocultarPequenos, opAtencion, protegidas, seguroDe, verAtenciones, verSalud, type Fila } from '../../apps/web/src/lib/libroEnfermeria';
import { filasEvento } from '../../apps/web/src/lib/libroRegistro';
import type { Rec } from '../../apps/web/src/lib/sync';
import { effectivePerms, type Role } from '../../backends/shared/rbac';

const u = (role: Role) => ({ role, perms: effectivePerms(role, [], []) });
const courses: Rec[] = [
  { id: 'crs_1a', rev: 1, name: '1° Básico A', ciclo: 'Primer ciclo', orden: 1 },
  { id: 'crs_1b', rev: 1, name: '1° Básico B', ciclo: 'Primer ciclo', orden: 2 },
  { id: 'crs_4m', rev: 1, name: '4° Medio A', ciclo: 'Enseñanza media', orden: 9 },
];
let n = 0;
const at = (student: string, course: string, motivo: string, extra: Record<string, unknown> = {}): Rec => ({ id: `sev_${++n}`, rev: 1, student_id: student, course_id: course, date: '2026-05-04', area: 'enfermeria', kind: 'atencion', status: 'registrado', details: { motivo, hora: '10:20' }, flags: {}, ...extra }) as Rec;
const accidente = () => {
  const f = { ...formVacio('2026-05-04', '10:30'), motivo: 'Caída', intervencion: 'Frío local', accidente: true };
  f.seguro = { hora: '10:15', lugar: 'Patio', tipo: 'escolar', circunstancias: 'Tropieza', testigos: 'Persona Uno\n\nPersona Dos', activado: 'si' };
  return { ...opAtencion(f, { id: 'sev_a', area: 'enfermeria', studentId: 'stu_1', courseId: 'crs_1a' }).data!, id: 'sev_a', rev: 3 } as Rec;
};

describe('perfiles', () => {
  it('solo enfermería y protocolos ven el detalle de salud', () => {
    expect((['asistente_enfermeria', 'convivencia', 'admin', 'directivo_utp', 'docente', 'pie'] as Role[]).map((r) => [verSalud(u(r)), verAtenciones(u(r))])).toEqual([[true, true], [true, true], [false, true], [false, true], [false, false], [false, false]]);
  });
});

describe('accidente escolar', () => {
  it('guarda details.seguro y los campos simples, y los vuelve a leer', () => {
    const e = accidente();
    expect(e).toMatchObject({ confidentiality: 'normal', flags: { seguro_escolar: true }, details: { lugar_accidente: 'Patio', seguro: { activado: true, testigos: [{ nombre: 'Persona Uno' }, { nombre: 'Persona Dos' }] } } });
    expect(formDe(e).seguro).toMatchObject({ testigos: 'Persona Uno\nPersona Dos', activado: 'si' });
    // El registro simple que edita el modal manda sobre la copia de `seguro`.
    expect(seguroDe({ ...e, details: { ...(e.details as object), lugar_accidente: 'Gimnasio' } }).lugar).toBe('Gimnasio');
    expect(filasEvento(e).some((f) => f.value.includes('[object'))).toBe(false);
  });
  it('estado de la declaración', () => {
    const e = accidente();
    expect(estadoSeguro(e, [])).toBe('firma_pendiente');
    expect(estadoSeguro(e, [{ id: 'ev_1', rev: 1, ...declaracionData(e, { name: 'a.pdf', type: 'application/pdf' }, 'ev_1') } as Rec])).toBe('firmada');
    expect(estadoSeguro({ ...e, details: { seguro: { activado: false } } }, [])).toBe('no_activado');
    expect(estadoSeguro({ ...e, details: { seguro: { activado: null } } }, [])).toBe('por_definir');
    // Registro simple anterior, sin `details.seguro`.
    expect(estadoSeguro({ ...e, details: { hora_accidente: '10:00' } }, [])).toBe('firma_pendiente');
  });
  it('la edición conserva la reserva mayor y quita los datos del seguro si ya no es accidente', () => {
    const e = { ...accidente(), confidentiality: 'restricted' };
    const op = opAtencion({ ...formDe(e), accidente: false, sensible: false }, { id: e.id, area: 'enfermeria', studentId: 'stu_1', courseId: 'crs_1a', prev: e });
    expect(op).toMatchObject({ expectedRev: 3, data: { confidentiality: 'restricted' } });
    expect(op.data!.details).not.toHaveProperty('seguro');
    expect(op.data!.flags).toEqual({});
  });
  it('campos obligatorios y edad', () => {
    expect(faltan({ ...formVacio('2026-05-04', ''), accidente: true })).toEqual(['motivo', 'atención realizada', 'hora del accidente', 'lugar', 'circunstancias']);
    expect([edadEn('2016-05-05', '2026-05-04'), edadEn('2016-05-04', '2026-05-04'), edadEn('', '2026-05-04')]).toEqual(['9', '10', '']);
  });
});

describe('estadísticas', () => {
  it('agrupa motivos, niveles y horas', () => {
    expect([grupoMotivo(at('a', 'crs_1a', 'Dolor de cabeza')), grupoMotivo(at('a', 'crs_1a', 'Se cayó en el patio, caída')), grupoMotivo(at('a', 'crs_1a', 'Consulta'))]).toEqual(['Dolor de cabeza', 'Golpe o caída', 'Otro motivo']);
    expect(courses.map(nivelDe)).toEqual(['1° Básico', '1° Básico', '4° Medio']);
    const x = estadisticas([at('a', 'crs_1a', 'cefalea'), at('a', 'crs_1b', 'cefalea'), at('b', 'crs_4m', 'tos'), at('c', 'crs_4m', '', { status: 'anulado' }), accidente()], courses);
    expect(x).toMatchObject({ total: 4, personas: 3, accidentes: 1, seguros: 1 });
    expect(x.niveles.map((f) => [f.label, f.n])).toEqual([['1° Básico', 3], ['4° Medio', 1]]);
    expect(x.horas.map((f) => f.label)).toEqual(['10:00']);
  });
  it('oculta grupos pequeños y uno más para que no se deduzca por resta', () => {
    const f = (id: string, personas: number, grupo = 'g'): Fila => ({ id, label: id, n: personas + 1, personas, seguro: 1, grupo });
    const out = ocultarPequenos([f('a', 20), f('b', 8), f('c', 2), f('d', 9, 'h')]);
    expect(out.map((x) => [x.id, x.oculta, x.n])).toEqual([['a', false, 21], ['b', true, 0], ['c', true, 0], ['d', false, 10]]);
    expect(out[0]!.seguro).toBe(-1);
    expect(cifra(-1)).toBe('menos de 5');
  });
  it('con muy pocos casos no se muestra nada; el Excel protegido no trae cifras ocultas', () => {
    expect(protegidas(estadisticas([at('a', 'crs_1a', 'tos')], courses))).toBeNull();
    const muchos = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => at(x, 'crs_1a', 'tos')).concat(at('g', 'crs_4m', 'cefalea'));
    const p = protegidas(estadisticas(muchos, courses))!;
    expect(p.cursos.every((c) => c.oculta || c.personas >= 5)).toBe(true);
    expect(JSON.stringify(filasEstadisticas('Prueba', p))).toContain('Pocos casos');
  });
});
