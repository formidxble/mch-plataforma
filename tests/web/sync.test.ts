import { describe, expect, it } from 'vitest';
import { ApiClient, ApiError, type Service } from '../../apps/web/src/lib/api';
import { MemoryStore } from '../../apps/web/src/lib/store';
import { applyMutation, applySync, emptyState, locateTable, newId, sinceRevFor, SyncClient, type Rec, type SyncResponse } from '../../apps/web/src/lib/sync';

const rec = (id: string, rev: number, extra: Record<string, unknown> = {}): Rec => ({ id, rev, ...extra });
const res = (rev: number, changes: SyncResponse['changes'], extra: Partial<SyncResponse> = {}): SyncResponse => ({ unchanged: false, full: false, rev, changes, ...extra });

describe('sync · aplicación de deltas (pura)', () => {
  it('carga completa reemplaza la tabla; delta agrega, actualiza y elimina', () => {
    let s = applySync(emptyState(), ['a'], res(5, { a: { upserts: [rec('x', 3), rec('y', 5)], deletes: [] } }, { full: true }));
    expect(Object.keys(s.tables.a!)).toEqual(['x', 'y']);
    s = applySync(s, ['a'], res(8, { a: { upserts: [rec('x', 7, { v: 2 }), rec('z', 8)], deletes: ['y'] } }));
    expect(s.tables.a).toEqual({ x: rec('x', 7, { v: 2 }), z: rec('z', 8) });
    expect(s.rev.a).toBe(8);
  });

  it('no retrocede un registro con una versión más antigua', () => {
    const s0 = applySync(emptyState(), ['a'], res(9, { a: { upserts: [rec('x', 9, { v: 'nuevo' })], deletes: [] } }, { full: true }));
    const s1 = applySync(s0, ['a'], res(9, { a: { upserts: [rec('x', 4, { v: 'viejo' })], deletes: [] } }));
    expect(s1.tables.a!.x!.v).toBe('nuevo');
  });

  it('unchanged solo avanza el rev; una tabla nueva fuerza sinceRev 0', () => {
    let s = applySync(emptyState(), ['a'], res(4, { a: { upserts: [rec('x', 4)], deletes: [] } }, { full: true }));
    s = applySync(s, ['a'], res(4, {}, { unchanged: true }));
    expect(s.tables.a!.x).toBeDefined();
    expect(sinceRevFor(s, ['a'])).toBe(4);
    expect(sinceRevFor(s, ['a', 'b'])).toBe(0);
  });

  it('una carga completa de varias tablas vacía la que ya no tiene registros', () => {
    let s = applySync(emptyState(), ['a', 'b'], res(2, { a: { upserts: [rec('x', 1)], deletes: [] }, b: { upserts: [rec('w', 2)], deletes: [] } }, { full: true }));
    s = applySync(s, ['a', 'b'], res(3, { a: { upserts: [], deletes: [] }, b: { upserts: [rec('w', 2)], deletes: [] } }, { full: true }));
    expect(s.tables.a).toEqual({});
  });

  it('el resultado de mutate actualiza registros sin mover el rev de sincronización', () => {
    const s0 = applySync(emptyState(), ['a'], res(3, { a: { upserts: [rec('x', 3)], deletes: [] } }, { full: true }));
    const s1 = applyMutation(s0, [
      { table: 'a', id: 'x', op: 'delete', status: 'applied', rev: 4 },
      { table: 'a', id: 'n', op: 'upsert', status: 'applied', rev: 5, record: rec('n', 5) },
    ]);
    expect(Object.keys(s1.tables.a!)).toEqual(['n']);
    expect(s1.rev.a).toBe(3);
  });

  it('copia una sola vez cada tabla afectada sin alterar el estado anterior ni el orden del lote', () => {
    let lecturas = 0;
    const base = emptyState();
    base.tables.a = { get x() { lecturas++; return rec('x', 1); } };
    base.tables.c = { z: rec('z', 1) };
    const final = applyMutation(base, [
      { table: 'a', id: 'x', op: 'delete', status: 'applied', rev: 2 },
      { table: 'b', id: 'y', op: 'upsert', status: 'applied', rev: 2, record: rec('y', 2) },
      { table: 'a', id: 'x', op: 'upsert', status: 'applied', rev: 3, record: rec('x', 3) },
      { table: 'b', id: 'w', op: 'delete', status: 'noop', rev: 2 },
    ]);
    expect(lecturas).toBe(1);
    expect(final.tables.a).toEqual({ x: rec('x', 3) });
    expect(final.tables.b).toEqual({ y: rec('y', 2) });
    expect(final.tables.c).toBe(base.tables.c);
    expect(base.tables.a.x?.rev).toBe(1);
    expect(base.tables.b).toBeUndefined();
  });

  it('ubica cada tabla en su servicio y libro', () => {
    expect(locateTable('student_events')).toEqual({ service: 'API_LIBRO', book: 'DB_LIBRO', yearly: true });
    expect(locateTable('users')).toMatchObject({ service: 'API_CORE', book: 'DB_CORE', yearly: false });
    expect(locateTable('materials').service).toBe('API_MATERIAL');
    expect(() => locateTable('inexistente')).toThrow();
    expect(newId('sev_')).toMatch(/^sev_[a-z0-9]{16,}$/);
  });
});

/** Servidor falso que responde según la acción y registra las solicitudes. */
function fakeApi(handler: (service: Service, body: Record<string, unknown>) => unknown) {
  const calls: { service: Service; body: Record<string, unknown> }[] = [];
  const api = new ApiClient(
    async (service, raw) => {
      const body = JSON.parse(raw) as Record<string, unknown>;
      calls.push({ service, body });
      return JSON.stringify(handler(service, body));
    },
    () => 'token-de-prueba',
  );
  return { api, calls };
}

describe('SyncClient', () => {
  it('pide primero todo y luego solo el delta; persiste en la caché local', async () => {
    let rev = 3;
    const { api, calls } = fakeApi((_s, b) => {
      const p = b.payload as { sinceRev: number };
      if (p.sinceRev === rev) return { ok: true, rev, data: { unchanged: true, full: false, rev, changes: {} } };
      return { ok: true, rev, data: res(rev, { users: { upserts: [rec('usr_1', 3)], deletes: [] } }, { full: p.sinceRev === 0 }) };
    });
    const store = new MemoryStore();
    const sync = new SyncClient(api, store, () => 2026);
    await sync.sync(['users']);
    await sync.sync(['users']);
    expect(calls.map((c) => (c.body.payload as { sinceRev: number }).sinceRev)).toEqual([0, 3]);
    expect(calls[0]!.body.token).toBe('token-de-prueba');
    expect(sync.select('users').map((r) => r.id)).toEqual(['usr_1']);

    // Otra sesión de la misma pestaña parte desde la caché local, no desde cero.
    rev = 4;
    const sync2 = new SyncClient(api, store, () => 2026);
    await sync2.sync(['users']);
    expect((calls.at(-1)!.body.payload as { sinceRev: number }).sinceRev).toBe(3);
  });

  it('libros anuales envían el año activo; libros únicos no', async () => {
    const { api, calls } = fakeApi(() => ({ ok: true, rev: 1, data: res(1, {}, { full: true }) }));
    const sync = new SyncClient(api, new MemoryStore(), () => 2031);
    await sync.sync(['student_events']);
    await sync.sync(['users']);
    expect(calls[0]).toMatchObject({ service: 'API_LIBRO', body: { payload: { year: 2031 } } });
    expect(calls[1]!.service).toBe('API_CORE');
    expect(calls[1]!.body.payload).not.toHaveProperty('year');
  });

  it('`isSynced` distingue una tabla vacía de un año que nunca se consultó o falló', async () => {
    const { api } = fakeApi((_s, b) =>
      (b.payload as { year: number }).year === 2026 ? { ok: true, rev: 0, data: res(0, { absences: { upserts: [], deletes: [] } }, { full: true }) } : { ok: false, error: { code: 'VALIDATION', message: 'No existe el libro' } },
    );
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    expect(sync.isSynced('absences')).toBe(false);
    await sync.sync(['absences']);
    expect(sync.isSynced('absences')).toBe(true);
    expect(sync.select('absences')).toEqual([]);
    await expect(sync.sync(['absences'], { year: 2027 })).rejects.toThrow();
    expect(sync.isSynced('absences', 2027)).toBe(false);
  });

  it('rechaza mezclar tablas de libros distintos', async () => {
    const sync = new SyncClient(fakeApi(() => ({})).api, new MemoryStore(), () => 2026);
    await expect(sync.sync(['users', 'student_events'])).rejects.toThrow(/mismo libro/);
  });

  it('ante CONFLICT resincroniza y propaga el error', async () => {
    const { api, calls } = fakeApi((_s, b) =>
      b.action === 'mutate' ? { ok: false, error: { code: 'CONFLICT', message: 'cambió', details: { id: 'cal_1' } } } : { ok: true, rev: 7, data: res(7, { calendar_events: { upserts: [rec('cal_1', 7)], deletes: [] } }, { full: true }) },
    );
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    const err = await sync.mutate([{ table: 'calendar_events', op: 'upsert', id: 'cal_1', expectedRev: 2, data: {} }]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('CONFLICT');
    expect(calls.map((c) => c.body.action)).toEqual(['mutate', 'sync']);
    expect(sync.get('calendar_events', 'cal_1')?.rev).toBe(7);
  });

  it('los errores de sesión avisan para cerrar la sesión', async () => {
    const codes: string[] = [];
    const api = new ApiClient(async () => JSON.stringify({ ok: false, error: { code: 'AUTH_EXPIRED', message: 'x' } }), () => null, (c) => codes.push(c));
    await expect(api.call('API_CORE', 'sync', {})).rejects.toBeInstanceOf(ApiError);
    expect(codes).toEqual(['AUTH_EXPIRED']);
  });

  it('«Recargar todo» pide la tabla completa y el historial registra sincronizaciones y guardados', async () => {
    const { api, calls } = fakeApi((_s, b) =>
      b.action === 'mutate'
        ? { ok: false, error: { code: 'VALIDATION', message: 'falta el nombre' } }
        : { ok: true, rev: 5, data: res(5, { users: { upserts: [rec('usr_1', 5)], deletes: [] } }, { full: (b.payload as { sinceRev: number }).sinceRev === 0 }) },
    );
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    await sync.sync(['users']);
    await sync.sync(['users'], { full: true });
    expect(calls.map((c) => (c.body.payload as { sinceRev: number }).sinceRev)).toEqual([0, 0]);
    await sync.mutate([{ table: 'users', op: 'upsert', id: 'usr_2', expectedRev: 0, data: {} }]).catch(() => {});
    await Promise.resolve();
    const h = sync.history();
    expect(h.map((e) => [e.kind, e.ok])).toEqual([
      ['mutate', false],
      ['sync', true],
      ['sync', true],
    ]);
    expect(h[0]).toMatchObject({ tables: ['users'], count: 1, error: 'falta el nombre' });
  });

  it('la caché local se limpia por completo', async () => {
    const store = new MemoryStore();
    const { api } = fakeApi(() => ({ ok: true, rev: 1, data: res(1, { users: { upserts: [rec('usr_1', 1)], deletes: [] } }, { full: true }) }));
    await new SyncClient(api, store, () => 2026).sync(['users']);
    expect(store.size).toBeGreaterThan(0);
    await store.clear();
    expect(store.size).toBe(0);
  });
});
