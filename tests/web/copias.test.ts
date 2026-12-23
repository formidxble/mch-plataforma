import { describe, expect, it } from 'vitest';
import { formatText, nextStatus, queue, requestText, statusLabel, totals, urgency, validateRequest } from '../../apps/web/src/lib/copias';
import type { Rec } from '../../apps/web/src/lib/sync';

const r = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 1, recurso: `Guía ${id}`, copias: 10, needed_by: '2026-05-12', status: 'pendiente', ...extra });

describe('impresión y copias', () => {
  it('cola por fecha de entrega y filtros por estado', () => {
    const list = [r('a', { needed_by: '2026-05-14' }), r('b', { needed_by: '2026-05-11', status: 'en_proceso' }), r('c', { status: 'lista' }), r('d', { status: 'entregada' }), r('e', { status: 'rechazada' })];
    expect(queue(list, 'activas').map((x) => x.id)).toEqual(['b', 'a']);
    expect(queue(list, 'lista').map((x) => x.id)).toEqual(['c']);
    expect(queue(list, 'todas')).toHaveLength(5);
    expect(totals(queue(list, 'activas'))).toEqual({ solicitudes: 2, copias: 20 });
  });

  it('pasos de la cola, urgencia y etiquetas', () => {
    expect(nextStatus('pendiente')).toEqual({ value: 'en_proceso', label: 'Tomar' });
    expect(nextStatus('en_proceso')?.value).toBe('lista');
    expect(nextStatus('lista')?.value).toBe('entregada');
    expect(nextStatus('entregada')).toBeNull();
    expect(urgency(r('a', { needed_by: '2026-05-10' }), '2026-05-12')).toBe('atrasada');
    expect(urgency(r('a', {}), '2026-05-12')).toBe('hoy');
    expect(urgency(r('a', { status: 'lista', needed_by: '2026-05-01' }), '2026-05-12')).toBe('');
    expect(statusLabel('lista')).toBe('Lista para retirar');
    expect(formatText(r('a', { caras: 'una', color: 'color', terminacion: 'suelto' }))).toBe('Una cara · Color · Suelto');
    expect(formatText(r('a', {}))).toBe('Doble cara · Blanco y negro · Corcheteado');
  });

  it('texto para copiar y validación en el navegador', () => {
    const txt = requestText(r('a', { curso: '1° Medio A', paginas: '1 a 4', enlace: 'https://drive.google.com/file/d/x/view' }), 'Daniela Prueba');
    expect(txt.split('\n')).toEqual([
      'Solicitud de fotocopiado · Colegio Marina de Chile',
      'Material: Guía a',
      'Enlace: https://drive.google.com/file/d/x/view',
      'Curso: 1° Medio A',
      'Copias: 10',
      'Entrega: 12/05/2026',
      'Formato: Doble cara · Blanco y negro · Corcheteado',
      'Páginas: 1 a 4',
      'Solicita: Daniela Prueba',
    ]);
    expect(validateRequest({ recurso: 'x', copias: '30', needed_by: '2026-05-12', enlace: '' })).toEqual({});
    expect(Object.keys(validateRequest({ recurso: ' ', copias: '0', needed_by: '', enlace: 'http://otro.cl' })).sort()).toEqual(['copias', 'enlace', 'needed_by', 'recurso']);
  });
});
