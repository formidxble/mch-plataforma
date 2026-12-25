/**
 * Detalle por hora de una actividad (`detail_lines` de `calendar_events`), como lo escribe UTP:
 *   «## E. Media»                         → subsección
 *   «08:10 | 2° Medios | Acto | Gimnasio» → hora | curso | actividad | lugar (cualquiera puede ir vacío)
 *   «08:00 Ingreso estudiantes»           → hora + actividad
 */
export type DetailItem = { sub: string } | { hora: string; curso: string; act: string; lugar: string };

const RE_START = /^(\d{1,2}[:.]\d{2}(?:\s*(?:-|–|a)\s*\d{1,2}[:.]\d{2})?)\s*/;
const RE_CICLO = /^(e\.?\s*media|ense[nñ]anza media|(1|2|primer|segundo)\s*[°ºª]?\s*ciclo|p[aá]rvulos?|ed\.?\s*parvularia|educaci[oó]n parvularia|todos los ciclos|b[aá]sica)\b[\s:.-]*$/i;

export function parseDetail(lines: unknown): DetailItem[] {
  const raw = Array.isArray(lines) ? lines.map(String) : typeof lines === 'string' ? lines.split('\n') : [];
  const out: DetailItem[] = [];
  for (const r of raw) {
    const l = r.trim();
    if (!l) continue;
    if (/^(==|##)/.test(l)) {
      out.push({ sub: l.replace(/^(==|##)\s*/, '') });
      continue;
    }
    if (l.includes('|')) {
      const [hora = '', curso = '', act = '', lugar = ''] = l.split('|').map((x) => x.trim());
      out.push({ hora: hora.replace(/\./g, ':').replace(/\s*-\s*/, '–'), curso, act, lugar });
      continue;
    }
    const m = RE_START.exec(l);
    const hora = m ? m[1]!.replace(/\./g, ':').replace(/\s*(-|–|a)\s*/, '–') : '';
    const rest = m ? l.slice(m[0].length) : l;
    if (!hora && RE_CICLO.test(rest)) {
      out.push({ sub: rest.replace(/[\s:.-]+$/, '') });
      continue;
    }
    out.push({ hora, curso: '', act: rest, lugar: '' });
  }
  return out;
}

/** «2° Medios · Acto (Gimnasio)». */
export function itemText(i: { curso: string; act: string; lugar: string }): string {
  const a = [i.curso, i.act].filter(Boolean).join(' · ');
  return i.lugar ? (a ? `${a} (${i.lugar})` : `(${i.lugar})`) : a;
}

/** Hora de inicio (minutos) para ordenar actividades: la propia, la menor del detalle o la del título; -1 si no tiene. */
export function startMinutes(e: Record<string, unknown>): number {
  const fromText = (v: unknown) => {
    const m = /(\d{1,2})[:.](\d{2})/.exec(typeof v === 'string' ? v : '');
    return m && Number(m[1]) <= 23 && Number(m[2]) <= 59 ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const own = fromText(e.time);
  if (!Number.isNaN(own)) return own;
  let min = Infinity;
  for (const i of parseDetail(e.detail_lines)) if (!('sub' in i) && i.hora) min = Math.min(min, fromText(i.hora) || Infinity);
  if (min < Infinity) return min;
  const t = /^(\d{1,2})[:.](\d{2})\b/.exec(typeof e.title === 'string' ? e.title.trim() : '');
  return t ? Number(t[1]) * 60 + Number(t[2]) : -1;
}

/** Orden de las secciones en Hoy: información primero, actividades externas al final. */
export const sectionRank = (section: unknown) => (section === 'INFO' ? -1 : section === 'EXTERNA' ? 1 : 0);

/** Clase de color de cada sección (igual en Hoy, Semana y Calendario). */
export const SECTION_CLASS: Record<string, string> = { INFO: 'k-nota', ESTUDIANTES: 'k-est', UTP: 'k-func', PIE: 'k-pie', COLEGIO: 'k-col', EXTERNA: 'k-ext' };
export const SECTION_LABEL: Record<string, string> = { INFO: 'Información', ESTUDIANTES: 'Estudiantes', UTP: 'UTP', PIE: 'PIE', COLEGIO: 'Colegio', EXTERNA: 'Externa' };
