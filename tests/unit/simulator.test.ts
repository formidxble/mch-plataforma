import { describe, expect, it } from 'vitest';
import { FakeSheetsApi } from './simulator';

/** Fidelidad del simulador frente a la semántica de Sheets API v4 que asume el motor. */
describe('simulador de Sheets API v4', () => {
  function setup() {
    const api = new FakeSheetsApi();
    const id = api.createSpreadsheet('PRUEBA', [{ title: 'datos', rowCount: 3, columnCount: 3 }]);
    return { api, id };
  }

  it('RAW conserva tipos y no interpreta fórmulas', () => {
    const { api, id } = setup();
    api.batchUpdate(id, [{ range: "'datos'!A1", values: [['=1+1', 42, true]] }]);
    expect(api.batchGet(id, ["'datos'!A1:C1"])[0]?.values).toEqual([['=1+1', 42, true]]);
  });

  it('recorta celdas y filas vacías al final y omite values en rangos vacíos', () => {
    const { api, id } = setup();
    api.batchUpdate(id, [{ range: "'datos'!A1", values: [['a', '', '']] }]);
    const [whole, empty] = api.batchGet(id, ["'datos'", "'datos'!A3:C3"]);
    expect(whole?.values).toEqual([['a']]);
    expect(empty?.values).toBeUndefined();
  });

  it('falla al leer o escribir fuera de la grilla', () => {
    const { api, id } = setup();
    expect(() => api.batchGet(id, ["'datos'!A4:C4"])).toThrow(/exceeds grid limits/);
    expect(() => api.batchUpdate(id, [{ range: "'datos'!A1", values: [['a', 'b', 'c', 'd']] }])).toThrow(/exceeds grid limits/);
  });

  it('append con INSERT_ROWS crece la grilla e informa el rango', () => {
    const { api, id } = setup();
    api.batchUpdate(id, [{ range: "'datos'!A1", values: [['h1', 'h2']] }]);
    const res = api.append(id, "'datos'!A1", [['x', 1], ['y', 2], ['z', 3], ['w', 4]]);
    expect(res.updatedRange).toBe('datos!A2:B5');
    expect(api.gridSize(id, 'datos').rowCount).toBe(7);
  });

  it('null no modifica la celda y se rechazan celdas de más de 50.000 caracteres', () => {
    const { api, id } = setup();
    api.batchUpdate(id, [{ range: "'datos'!A1", values: [['a', 'b']] }]);
    api.batchUpdate(id, [{ range: "'datos'!A1", values: [[null as unknown as string, 'B']] }]);
    expect(api.dump(id, 'datos')).toEqual([['a', 'B']]);
    expect(() => api.batchUpdate(id, [{ range: "'datos'!A2", values: [['x'.repeat(50001)]] }])).toThrow(/50000/);
  });

  it('batchUpdate es todo o nada', () => {
    const { api, id } = setup();
    expect(() =>
      api.batchUpdate(id, [
        { range: "'datos'!A1", values: [['ok']] },
        { range: "'datos'!A9", values: [['fuera']] },
      ]),
    ).toThrow();
    expect(api.dump(id, 'datos')).toEqual([]);
  });

  it('inyección de fallas', () => {
    const { api, id } = setup();
    api.failNext('batchGet');
    expect(() => api.batchGet(id, ["'datos'"])).toThrow(/Falla simulada/);
    expect(() => api.batchGet(id, ["'datos'"])).not.toThrow();
  });
});
