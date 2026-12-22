/** Pruebas de extremo a extremo: HTTP → servidor → emulador oficial de Firestore. */
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { Firestore } from '@google-cloud/firestore';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { USUARIOS, sembrar } from '../src/datos-ficticios';
import { crearServidor } from '../src/servidor';

const EMULADOR = process.env.FIRESTORE_EMULATOR_HOST;
if (!EMULADOR) throw new Error('Ejecute las pruebas con: npm test');
const BASE = `http://${EMULADOR}/v1/projects/demo-mch/databases/(default)/documents`;
const cfg = { demo: true, secreto: 'x'.repeat(40), clienteGoogle: '', dominio: 'example.cl', carpetaPublica: mkdtempSync('/tmp/mch-') };
const db = new Firestore({ projectId: 'demo-mch' });
const servidor = crearServidor(db, cfg);
let url = '';
const tokens: Record<string, string> = {};

const pedir = async (quien: string, metodo: string, ruta: string, body?: unknown) => {
  const r = await fetch(url + ruta, { method: metodo, headers: tokens[quien] ? { Authorization: `Bearer ${tokens[quien]}` } : {}, ...(body ? { body: JSON.stringify(body) } : {}) });
  const texto = await r.text();
  return { estado: r.status, texto, lecturas: Number(r.headers.get('x-lecturas')), ...(JSON.parse(texto) as { data?: any; error?: any }) };
};
const ficha = (quien: string, id = 'e1') => pedir(quien, 'GET', `/api/estudiantes/${id}`);
const bitacora = async () => (await db.collection('bitacora').get()).docs.map((d) => d.data());
const eventosDe = (r: { data?: any }) => r.data.eventos.map((e: any) => e.id).sort();

beforeAll(async () => {
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
beforeEach(async () => {
  await fetch(`http://${EMULADOR}/emulator/v1/projects/demo-mch/databases/(default)/documents`, { method: 'DELETE' });
  await sembrar(db);
  for (const u of USUARIOS) tokens[u.id] = (await pedir('', 'POST', '/api/ingresar', { usuarioDemo: u.id })).data.token;
});
afterAll(async () => { servidor.close(); await db.terminate(); });

test('la base rechaza lecturas y escrituras directas desde un navegador', async () => {
  expect((await fetch(`${BASE}/estudiantes/e1`)).status).toBe(403);
  expect((await fetch(`${BASE}/usuarios/admin`)).status).toBe(403);
  expect((await fetch(`${BASE}/bitacora`, { method: 'POST', body: '{"fields":{}}' })).status).toBe(403);
});

test('sin sesión, o con una sesión falsa, no se entrega nada', async () => {
  for (const r of ['/api/cursos', '/api/estudiantes/e1', '/api/bitacora']) expect((await pedir('', 'GET', r)).estado).toBe(401);
  tokens.falso = `${tokens.docente1!.slice(0, -4)}AAAA`;
  expect((await ficha('falso')).estado).toBe(401);
});

test('un docente sin ese curso no ve al estudiante, y el intento queda registrado', async () => {
  const r = await ficha('docente2');
  expect(r.estado).toBe(403);
  expect(r.texto).not.toContain('Alerce');
  expect((await pedir('docente2', 'GET', '/api/cursos')).data.map((c: any) => c.id)).toEqual(['2A']);
  expect(await bitacora()).toContainEqual(expect.objectContaining({ usuario_id: 'docente2', accion: 'ver_ficha', estudiante_id: 'e1', permitido: false }));
});

test('un estudiante inexistente responde igual que uno ajeno', async () => {
  const [a, b] = [await ficha('docente2', 'e1'), await ficha('docente2', 'no-existe')];
  expect([b.estado, b.error]).toEqual([a.estado, a.error]);
});

test('cada perfil recibe solo las secciones que necesita', async () => {
  const claves = async (q: string) => { const d = (await ficha(q)).data; return ['rut', 'contacto', 'pie', 'salud'].filter((k) => k in d); };
  expect(await claves('docente1')).toEqual(['contacto', 'pie']);
  expect(await claves('pie')).toEqual(['contacto', 'pie']);
  expect(await claves('enfermeria')).toEqual(['contacto', 'salud']);
  expect(await claves('convivencia')).toEqual(['rut', 'contacto', 'pie', 'salud']);
  const docente = await ficha('docente1');
  expect(docente.data.pie).toEqual({ apoyosEnAula: expect.any(String) });
  expect(docente.texto).not.toMatch(/DIAGNÓSTICO|ALERGIA|RUT-FICTICIO/);
  expect((await ficha('pie')).texto).toContain('DIAGNÓSTICO FICTICIO');
});

test('los registros reservados se omiten sin revelar que existen', async () => {
  expect(eventosDe(await ficha('docente1'))).toEqual(['sev_anot', 'sev_entr']);
  expect(eventosDe(await ficha('pie'))).toEqual(['sev_anot', 'sev_deri', 'sev_entr']);
  expect(eventosDe(await ficha('enfermeria'))).toEqual(['sev_enfe']);
  expect(eventosDe(await ficha('convivencia'))).toContain('sev_prot');
  for (const q of ['docente1', 'pie', 'enfermeria', 'utp', 'admin']) expect((await ficha(q)).texto).not.toMatch(/RESERVADO|sev_prot/);
});

test('abrir una ficha deja constancia de qué se vio, sin copiar contenido ni nombres', async () => {
  await ficha('docente1');
  const fila = (await bitacora()).find((b) => b.accion === 'ver_ficha');
  expect(fila).toMatchObject({ usuario_id: 'docente1', estudiante_id: 'e1', permitido: true, detalle: { secciones: ['contacto', 'pie'] } });
  expect(JSON.stringify(fila)).not.toMatch(/Alerce|lectura|pizarra/);
});

test('si la bitácora falla, la ficha no se entrega', async () => {
  const original = db.collection.bind(db);
  db.collection = ((n: string) => { if (n === 'bitacora') throw new Error('sin bitácora: Estudiante Alerce'); return original(n); }) as typeof db.collection;
  try {
    const r = await ficha('docente1');
    expect(r.estado).toBe(500);
    expect(r.texto).not.toContain('Alerce');
  } finally { db.collection = original; }
});

const nuevo = { kind: 'observacion', date: '2026-12-01', details: { summary: 'Trabajo en grupo' } };

test('crear: valida tipo, área, curso, campos y fecha', async () => {
  const crear = (q: string, cambios = {}, id = 'e1') => pedir(q, 'POST', `/api/estudiantes/${id}/eventos`, { ...nuevo, ...cambios });
  expect((await crear('docente1')).estado).toBe(200);
  expect((await crear('docente1', {}, 'e4')).estado).toBe(403);
  expect((await crear('docente1', { kind: 'protocolo' })).estado).toBe(403);
  expect((await crear('docente1', { kind: '__proto__' })).estado).toBe(400);
  expect((await crear('docente1', { details: {} })).estado).toBe(400);
  expect((await crear('docente1', { kind: 'anotacion', details: { polaridad: 'otra', summary: 'x' } })).estado).toBe(400);
  expect((await crear('docente1', { date: '2026-02-31' })).estado).toBe(400);
});

test('el cliente no puede rebajar la reserva de un protocolo ni falsear autoría', async () => {
  const r = await pedir('convivencia', 'POST', '/api/estudiantes/e2/eventos', {
    kind: 'protocolo', date: '2026-12-01', confidentiality: 'normal', author_id: 'admin', shared_with: ['docente1'],
    details: { tipo_protocolo: 'x', hechos: 'y', acciones_inmediatas: 'z', extra: 'no permitido' },
  });
  const e = (await db.doc(`estudiantes/e2/eventos/${r.data.id}`).get()).data()!;
  expect(e).toMatchObject({ confidentiality: 'restricted', author_id: 'convivencia', shared_with: [] });
  expect(e.details).not.toHaveProperty('extra');
});

test('dos ediciones simultáneas: una gana y la otra recibe aviso, sin perder datos', async () => {
  const editar = (t: string) => pedir('docente1', 'POST', '/api/estudiantes/e1/eventos/sev_anot/corregir', { expectedRev: 1, details: { polaridad: 'Positiva', summary: t } });
  const r = await Promise.all([editar('A'), editar('B')]);
  expect(r.map((x) => x.estado).sort()).toEqual([200, 409]);
  expect((await db.doc('estudiantes/e1/eventos/sev_anot').get()).get('rev')).toBe(2);
});

test('nadie modifica lo ajeno, y lo reservado responde igual que lo inexistente', async () => {
  const anular = (q: string, ev: string) => pedir(q, 'POST', `/api/estudiantes/e1/eventos/${ev}/anular`, { expectedRev: 1, motivo: 'Error de registro' });
  expect((await anular('docente1', 'sev_entr')).estado).toBe(403);
  const [oculto, inexistente] = [await anular('docente1', 'sev_prot'), await anular('docente1', 'sev_nada')];
  expect(oculto.texto).toBe(inexistente.texto);
  expect((await anular('docente1', 'sev_anot')).estado).toBe(200);
  expect(eventosDe(await ficha('docente1'))).toEqual(['sev_entr']);
  expect((await db.doc('estudiantes/e1/eventos/sev_anot').get()).get('delete_reason')).toBe('Error de registro');
});

test('desactivar a alguien o cambiar su sesión corta el acceso de inmediato', async () => {
  await db.doc('usuarios/docente1').update({ activo: false });
  expect((await ficha('docente1')).estado).toBe(401);
  await db.doc('usuarios/pie').update({ sesionVer: 2 });
  expect((await ficha('pie')).estado).toBe(401);
});

test('exportar datos del titular y ver la bitácora: solo administración', async () => {
  for (const q of ['docente1', 'utp', 'convivencia']) {
    expect((await pedir(q, 'POST', '/api/estudiantes/e1/exportar')).estado).toBe(403);
    expect((await pedir(q, 'GET', '/api/bitacora')).estado).toBe(403);
  }
  const r = await pedir('admin', 'POST', '/api/estudiantes/e1/exportar');
  expect(Object.keys(r.data.secciones).sort()).toEqual(['contacto', 'identidad', 'pie', 'salud']);
  expect(r.data.pendientesDeRevision).toBe(3);
  expect(r.texto).not.toContain('RESERVADO');
  expect((await pedir('admin', 'GET', '/api/bitacora')).data.length).toBeGreaterThan(0);
});

test('fuera del modo demostración no se entra eligiendo un perfil ni se listan funcionarios', async () => {
  const real = crearServidor(db, { ...cfg, demo: false, clienteGoogle: 'cliente-de-prueba' });
  await new Promise<void>((ok) => real.listen(0, '127.0.0.1', ok));
  const u = `http://127.0.0.1:${(real.address() as AddressInfo).port}`;
  try {
    for (const b of [{ usuarioDemo: 'admin' }, { idToken: 'a.b.c' }]) expect((await fetch(`${u}/api/ingresar`, { method: 'POST', body: JSON.stringify(b) })).status).toBe(401);
    expect(await (await fetch(`${u}/api/config`)).json()).toEqual({ ok: true, data: { demo: false, clienteGoogle: 'cliente-de-prueba' } });
  } finally { real.close(); }
});

test('consumo de lecturas por acción (base del cálculo de costos)', async () => {
  expect((await pedir('docente1', 'GET', '/api/cursos')).lecturas).toBe(2);
  expect((await pedir('utp', 'GET', '/api/cursos')).lecturas).toBe(3);
  expect((await ficha('docente1')).lecturas).toBe(9);
});
