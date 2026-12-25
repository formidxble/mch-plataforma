/** Descargas en Excel: una ficha completa y el seguimiento de todos los cursos. */
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { nombreLista } from '../../../../lib/libroRegistro';
import { avanceDe, avancePersonas, conclusionDe, dataDe, encargados, ESTADO, estadoDe, filasCurso, GRUPOS, itemsDe, plazoDe, RITMOS, seccionesDe, sugerenciasDe } from '../../../../lib/libroTraspaso';
import type { Rec } from '../../../../lib/sync';
import { buildXlsx, type Cell } from '../../../../lib/xlsx';
import { str } from '../../../../ui/context';
import type { Fichas } from './datos';

export function textoSeccion(key: string, tipo: string, fila: Rec | undefined, porId: Map<string, Rec>): string {
  const d = dataDe(fila);
  if (tipo === 'foco') return itemsDe(fila).map((i) => [i.student_id ? nombreLista(porId.get(i.student_id)) || 'Estudiante' : '', i.texto].filter(Boolean).join(': ')).join('\n') || (d.ninguno === true ? 'No hay estudiantes a focalizar.' : '');
  if (tipo === 'sugerencias') return sugerenciasDe(fila).filter((x) => x.elegida).map((x) => (x.detalle ? `${x.texto}: ${x.detalle}` : x.texto)).join('\n');
  if (key === 'conclusion') {
    const c = conclusionDe(fila);
    return [c.texto, c.fortalezas && `Fortalezas:\n${c.fortalezas}`, c.desafios && `Desafíos:\n${c.desafios}`, c.recomendaciones && `Recomendaciones:\n${c.recomendaciones}`].filter(Boolean).join('\n\n');
  }
  return [RITMOS.find((r) => r.value === d.ritmo)?.label, str(fila?.texto)].filter(Boolean).join('\n');
}
const archivo = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');

export function descargarFicha(titulo: string, course: Rec, filas: ReadonlyMap<string, Rec>, porId: Map<string, Rec>, nombre: (id: string) => string): void {
  const rows: Cell[][] = [['Grupo', 'Sección', 'Estado', 'A cargo', 'Contenido']];
  for (const def of seccionesDe(course, filas)) {
    const r = filas.get(def.key);
    rows.push([GRUPOS[def.grupo].titulo, def.titulo, ESTADO[estadoDe(r)].label, encargados(r).map(nombre).join(', '), textoSeccion(def.key, def.tipo, r, porId)]);
  }
  downloadBytes(`${archivo(titulo)}.xlsx`, buildXlsx([{ name: 'Ficha', rows }]), XLSX_MIME);
}

export function descargarSeguimiento(t: Fichas): void {
  const cursos: Cell[][] = [['Curso', 'Avance %', 'Secciones listas', 'En proceso', 'Total', 'Sin asignar', 'Concluida']];
  const detalle: Cell[][] = [['Curso', 'Sección', 'Estado', 'A cargo', 'Plazo']];
  for (const c of t.courses) {
    const f = filasCurso(t.filas, c.id);
    const a = avanceDe(c, f);
    cursos.push([str(c.name), a.pct, a.listas, a.enProceso, a.total, a.sinAsignar.length, a.concluida ? 'Sí' : 'No']);
    for (const def of seccionesDe(c, f)) detalle.push([str(c.name), def.titulo, ESTADO[estadoDe(f.get(def.key))].label, encargados(f.get(def.key)).map(t.nombre).join(', '), plazoDe(t.config, c.id, f.get(def.key))]);
  }
  const personas: Cell[][] = [['Persona', 'Avance %', 'Listas', 'Total', 'Vencidas', 'Faltan']];
  for (const p of avancePersonas(t.courses, t.filas, t.config, t.hoy)) personas.push([t.nombre(p.userId), p.pct, p.listas, p.total, p.vencidas, p.faltan.map((x) => `${str(x.course.name)}: ${x.def.titulo}`).join('\n')]);
  downloadBytes(`Seguimiento_traspaso_${t.year}.xlsx`, buildXlsx([{ name: 'Cursos', rows: cursos }, { name: 'Personas', rows: personas }, { name: 'Secciones', rows: detalle }]), XLSX_MIME);
}
