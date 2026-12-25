/**
 * Parte diario de Hoy (ventana «Generar 08:00»), como en la plataforma anterior: una tabla con las ausencias
 * agrupadas por motivo y qué pasa con cada bloque (quién cubre o «POR DEFINIR»), las actividades del día y los
 * talleres. Sin interfaz, para poder probarla y para armar el texto, el HTML del correo y la imagen.
 */
import { absenceOn, coverLabel, type CoverageData, modeOf, tramosOf } from './cobertura';
import { itemText, parseDetail, sectionRank, startMinutes } from './detalle';
import { activeOn, birthdaysBetween, courseNames, jornadaLabel, matrixOn, personName } from './gestionDiaria';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));

export interface ParteLine {
  text: string;
  /** Bloque sin reemplazo: se agrega «POR DEFINIR» en rojo. */
  pending?: boolean;
}
export interface ParteRow {
  /** Columna «Ausente» (o la hora en actividades y talleres). */
  who: string;
  lines: ParteLine[];
  /** Texto en gris (sin clases que cubrir, actividades con detalle). */
  muted?: boolean;
}
export interface ParteGroup {
  title: string;
  rows: ParteRow[];
}

/** Grupos de ausencias por motivo, en el orden del parte de la plataforma anterior. */
const KIND_GROUPS: { title: string; kinds: string[] }[] = [
  { title: 'Licencias médicas', kinds: ['licencia'] },
  { title: 'Administrativos', kinds: ['administrativo', 'admin_medio'] },
  { title: 'Capacitaciones', kinds: ['capacitacion'] },
  { title: 'Salidas pedagógicas', kinds: ['salida_campeonato'] },
];
const OTHER_GROUP = 'Otros permisos';

/** «4° Medio A» → «4ºMA», «6° Básico B» → «6ºB», «Kínder A» → «KA». */
export function courseShort(name: string): string {
  const m = /^(\d)\s*[°º]\s*(medio|b[aá]sico)\s*([a-d])?$/i.exec(name.trim());
  if (m) return `${m[1]}º${/medio/i.test(m[2]!) ? 'M' : ''}${(m[3] ?? '').toUpperCase()}`;
  const p = /^(pre\s*k[ií]nder|k[ií]nder)\s*([a-d])?$/i.exec(name.trim());
  if (p) return `${/^pre/i.test(p[1]!) ? 'PK' : 'K'}${(p[2] ?? '').toUpperCase()}`;
  return name;
}

export interface ParteInput extends CoverageData {
  events: Rec[];
}

function absenceRow(data: ParteInput, a: Rec, date: string, users: Map<string, Rec>, courses: Map<string, Rec>): ParteRow {
  const who = personName(users.get(s(a.user_id))) || s(a.name) || 'Funcionario';
  const nameOf = (id: string) => personName(users.get(id));
  const mode = modeOf(a);
  if (mode === 'full_period') return { who, lines: [{ text: `Reemplazo: ${nameOf(s(a.replacement_user_id)) || s(a.replacement_name) || 'por definir'}` }] };
  if (mode === 'sin_reemplazo') return { who, lines: [{ text: 'Sin reemplazo' }], muted: true };
  const tramos = tramosOf(data, a, date);
  if (!tramos.length) return { who, lines: [{ text: 'Sin clases que cubrir' }], muted: true };
  // «No requiere» no aparece en el parte (así lo indica el botón en Hoy).
  const shown = tramos.filter((t) => t.cover?.special !== 'no_requiere');
  if (!shown.length) return { who, lines: [{ text: 'No requiere reemplazo' }], muted: true };
  return {
    who,
    lines: shown.map((t) => {
      const course = courses.get(s(t.block.course_id));
      const unit = course ? courseShort(s(course.name)) : s(t.block.subject) || 'sin curso';
      const head = `${t.start}–${t.end} (${unit})`;
      return t.cover ? { text: `${head} ${coverLabel(t.cover, nameOf)}` } : { text: head, pending: true };
    }),
  };
}

export function parteDiario(data: ParteInput, date: string): ParteGroup[] {
  const users = new Map(data.users.map((u) => [u.id, u]));
  const courses = new Map(data.courses.map((c) => [c.id, c]));
  const groups: ParteGroup[] = [];

  const today = data.absences.filter((a) => absenceOn(a, date)).sort((x, y) => s(x.date_from).localeCompare(s(y.date_from)));
  const used = new Set<string>();
  for (const g of KIND_GROUPS) {
    const list = today.filter((a) => g.kinds.includes(s(a.kind)));
    list.forEach((a) => used.add(a.id));
    if (list.length) groups.push({ title: g.title, rows: list.map((a) => absenceRow(data, a, date, users, courses)) });
  }
  const others = today.filter((a) => !used.has(a.id));
  if (others.length) groups.push({ title: OTHER_GROUP, rows: others.map((a) => absenceRow(data, a, date, users, courses)) });

  const sus = activeOn(data.suspensions, date);
  if (sus.length) groups.push({ title: 'Cursos sin clases', rows: sus.map((x) => ({ who: jornadaLabel(x.jornada), lines: [{ text: [courseNames(x.courses, courses), s(x.reason)].filter(Boolean).join(' · ') }] })) });

  // Todo el día primero; luego estudiantes por hora y al final funcionarios por hora.
  const evs = data.events.filter((e) => e.date === date);
  const allDay = evs.filter((e) => !s(e.time)).sort((x, y) => sectionRank(x.section) - sectionRank(y.section));
  const timed = (list: Rec[]) => list.filter((e) => s(e.time)).sort((x, y) => startMinutes(x) - startMinutes(y));
  const ordered = [...allDay, ...timed(evs.filter((e) => s(e.section) === 'ESTUDIANTES' || !s(e.section))), ...timed(evs.filter((e) => s(e.section) && s(e.section) !== 'ESTUDIANTES'))];
  if (ordered.length) {
    groups.push({
      title: 'Actividades del día',
      rows: ordered.map((e) => {
        const items = parseDetail(e.detail_lines).map((i) => ('sub' in i ? i.sub : [i.hora, itemText(i)].filter(Boolean).join(' ')));
        return { who: s(e.time).replace('-', '–') || 'Todo el día', lines: [{ text: s(e.title) }, ...items.map((text) => ({ text }))], muted: items.length > 0 };
      }),
    });
  }

  const tal = matrixOn(data.matrix, date, ['TALLER_ACLE']);
  if (tal.length) groups.push({ title: 'Talleres', rows: tal.map((m) => ({ who: `${s(m.start)}–${s(m.end)}`, lines: [{ text: s(m.title) }] })) });

  const cum = birthdaysBetween(data.users, date, date);
  if (cum.length) groups.push({ title: 'Cumpleaños', rows: [{ who: 'Todo el día', lines: [{ text: cum.map((b) => personName(b.user)).join(', ') }] }] });
  return groups;
}

const PENDING = 'POR DEFINIR';
const lineText = (l: ParteLine) => (l.pending ? `${l.text} ${PENDING}` : l.text);

/** Texto para WhatsApp: título, fecha y una línea por fila. */
export function parteText(title: string, subtitle: string, groups: ParteGroup[]): string {
  const out = [`*${title}*`, subtitle, ''];
  for (const g of groups) {
    out.push(`*${g.title.toUpperCase()}*`);
    for (const r of g.rows) {
      const [first, ...rest] = r.lines;
      out.push(`- ${r.who}: ${first ? lineText(first) : ''}`, ...rest.map((l) => `   ${lineText(l)}`));
    }
    out.push('');
  }
  if (!groups.length) out.push('Sin novedades registradas.');
  return out.join('\n').trim();
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Tabla HTML con estilos en línea, para pegar en Gmail con el formato. */
export function parteHtml(title: string, subtitle: string, groups: ParteGroup[]): string {
  const td = 'border:1px solid #94a3b8;padding:6px 10px;vertical-align:top;font:13px Arial,sans-serif;color:#0f172a';
  const rows = groups.flatMap((g) =>
    g.rows.map((r, i) => {
      const lines = r.lines.map((l) => `${esc(l.text)}${l.pending ? ` <b style="color:#b91c1c">${PENDING}</b>` : ''}`).join('<br>');
      const head = i === 0 ? `<td rowspan="${g.rows.length}" style="${td};font-weight:bold">${esc(g.title.toUpperCase())}</td>` : '';
      return `<tr>${head}<td style="${td}">${esc(r.who)}</td><td style="${td}${r.muted ? ';color:#64748b' : ''}">${lines}</td></tr>`;
    }),
  );
  return [
    `<p style="font:bold 15px Arial,sans-serif;margin:0">${esc(title)}</p>`,
    `<p style="font:14px Arial,sans-serif;margin:2px 0 10px">${esc(subtitle)}</p>`,
    `<table style="border-collapse:collapse"><tr><th style="${td}"></th><th style="${td};text-align:left">Ausente</th><th style="${td};text-align:left">Reemplazo</th></tr>${rows.join('')}</table>`,
  ].join('');
}
