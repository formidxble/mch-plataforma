/**
 * Revisión de datos (Actividades → Administración), como en la plataforma publicada: busca datos con errores,
 * cosas por revisar y datos por completar en las tablas migradas (funcionarios, horario, cursos, espacios,
 * matriz fija, ausencias, calendario y semanas). También arma el panel «Acciones pendientes» del menú.
 * Funciones puras, sin E/S.
 */
import { addDays, isoWeekday } from './dates';
import { BLOCK_TYPE_LABEL } from './gestionDiaria';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const list = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.map(s).filter(Boolean)
    : s(v)
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
const norm = (v: unknown) =>
  s(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const toMin = (v: unknown) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s(v).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

export type Severity = 'error' | 'aviso' | 'info';
export const SEVERITIES: Severity[] = ['error', 'aviso', 'info'];
export const SEVERITY_LABEL: Record<Severity, string> = { error: 'Error', aviso: 'Revisar', info: 'Completar' };

/** Tipos de dato, en el orden de los filtros. */
export const GROUPS = ['Funcionarios', 'Horario', 'Cursos', 'Espacios', 'Matriz fija', 'Ausencias', 'Calendario', 'Semanas'] as const;
export type Group = (typeof GROUPS)[number];

export interface Finding {
  /** Clave estable (para ignorar el aviso). */
  key: string;
  group: Group;
  severity: Severity;
  title: string;
  detail: string;
  /** Tabla y registro que hay que abrir para corregirlo. */
  table: string;
  id: string;
}

export interface ReviewData {
  users: Rec[];
  blocks: Rec[];
  courses: Rec[];
  spaces: Rec[];
  matrix: Rec[];
  absences: Rec[];
  events: Rec[];
  weeks: Rec[];
}

const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const shortDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${Number(iso.slice(8, 10))} ${MESES[Number(iso.slice(5, 7)) - 1]}` : iso);
const ABSENCE_KINDS = new Set(['administrativo', 'admin_medio', 'licencia', 'salida_campeonato', 'capacitacion', 'permiso', 'otro']);
/** Bloques que no ocupan a la persona (no cuentan como cruce de horario). */
const FREE_TYPES = new Set(['colacion', 'no_lectivo']);
const ELECTIVE = /electivo/i;

export const fullName = (u: Rec | undefined) => `${s(u?.nombres)} ${s(u?.apellidos)}`.replace(/\s+/g, ' ').trim();
/** «Karina Filun»: primer nombre y primer apellido. */
export const shortName = (u: Rec | undefined) => `${s(u?.nombres).trim().split(/\s+/)[0] ?? ''} ${s(u?.apellidos).trim().split(/\s+/)[0] ?? ''}`.trim() || s(u?.email);
export const estamentosOf = (u: Rec) => list(u.estamento);
const isPieUser = (u: Rec) => s(u.role) === 'pie' || /\bpie\b/i.test(`${s(u.departamento)} ${s(u.cargo)}`);

/** Busca todos los hallazgos en los datos. */
export function reviewData(d: ReviewData): Finding[] {
  const out: Finding[] = [];
  const add = (group: Group, severity: Severity, key: string, title: string, detail: string, table: string, id: string) => out.push({ key, group, severity, title, detail, table, id });
  const users = new Map(d.users.map((u) => [u.id, u]));
  const active = d.users.filter((u) => s(u.status) !== 'inactive');
  const courseIds = new Set(d.courses.map((c) => c.id));
  const spaceIds = new Set(d.spaces.map((x) => x.id));
  const withBlocks = new Set(d.blocks.map((b) => s(b.user_id)));
  const nameOf = (id: string) => shortName(users.get(id)) || id;
  const courseName = (id: string) => s(d.courses.find((c) => c.id === id)?.name) || id;

  // ---------- Funcionarios ----------
  const byName = new Map<string, string>();
  const byMail = new Map<string, string>();
  for (const u of active) {
    const n = fullName(u);
    const nm = shortName(u) || n;
    if (!n) {
      add('Funcionarios', 'error', `f-sin-nombre|${u.id}`, 'Funcionario sin nombre', s(u.email), 'users', u.id);
      continue;
    }
    if (!s(u.nombres).trim() || !s(u.apellidos).trim()) add('Funcionarios', 'aviso', `f-partes|${u.id}`, `${nm}: falta nombre o apellido`, '', 'users', u.id);
    const k = norm(n);
    if (byName.has(k)) add('Funcionarios', 'error', `f-dup|${u.id}`, `Nombre repetido: «${n}»`, 'Hay dos fichas con el mismo nombre. Une los datos en una sola.', 'users', u.id);
    else byName.set(k, u.id);
    if (n === n.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3}/.test(n)) add('Funcionarios', 'aviso', `f-mayus|${u.id}`, `Nombre en mayúsculas: «${n}»`, 'Escríbelo como «Nombre Apellido».', 'users', u.id);
    const bd = s(u.cumpleanos);
    if (bd && !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(bd)) add('Funcionarios', 'error', `f-cum|${u.id}`, `${nm}: cumpleaños no válido «${bd}»`, 'Usa MM-DD (ej.: 03-15).', 'users', u.id);
    const est = estamentosOf(u);
    if (!est.length) add('Funcionarios', 'aviso', `f-est|${u.id}`, `${nm}: sin estamento`, 'Docente, asistente o gestión.', 'users', u.id);
    if (!s(u.cargo).trim() || /por completar/i.test(s(u.cargo))) add('Funcionarios', 'info', `f-cargo|${u.id}`, `${nm}: cargo por completar`, '', 'users', u.id);
    const mail = s(u.email).trim().toLowerCase();
    if (!mail) {
      if (est.includes('Docente') || isPieUser(u)) add('Funcionarios', 'info', `f-mail|${u.id}`, `${nm}: sin correo institucional`, 'Sin correo no puede entrar a su vista docente.', 'users', u.id);
    } else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) add('Funcionarios', 'error', `f-mail-mal|${u.id}`, `${nm}: correo no válido «${mail}»`, '', 'users', u.id);
    else if (byMail.has(mail)) add('Funcionarios', 'error', `f-mail-dup|${u.id}`, `Correo repetido: ${mail}`, `Lo tienen ${nameOf(byMail.get(mail)!)} y ${nm}.`, 'users', u.id);
    else byMail.set(mail, u.id);
    if (!withBlocks.has(u.id)) {
      if (est.includes('Docente')) add('Funcionarios', 'aviso', `f-sinhor|${u.id}`, `${nm}: docente sin horario`, 'No tiene bloques en el horario. Si ya no trabaja en el colegio, elimínalo de la nómina.', 'users', u.id);
      else if (est.length) add('Funcionarios', 'aviso', `f-sinhor|${u.id}`, `${nm}: ${est.join(' y ').toLowerCase()} sin horario`, 'Falta cargar su horario de entrada y salida. Si ya no trabaja en el colegio, elimínalo de la nómina.', 'users', u.id);
    }
  }

  // ---------- Horario ----------
  const asClass = new Map<string, { b: Rec; subject: string; n: number }>();
  const inactiveBlocks = new Map<string, Rec[]>();
  const byPersonDay = new Map<string, Rec[]>();
  for (const b of d.blocks) {
    const uid = s(b.user_id);
    const day = Number(b.day);
    const who = users.has(uid) ? nameOf(uid) : uid || 'sin docente';
    const when = `${DIAS[day] ?? `día ${s(b.day)}`} ${s(b.start)}–${s(b.end)}`;
    if (!uid) add('Horario', 'error', `b-func|${b.id}`, `Bloque sin docente (${when})`, `${courseName(s(b.course_id))} ${s(b.subject)}`.trim(), 'schedule_blocks', b.id);
    else if (!users.has(uid)) add('Horario', 'error', `b-func|${b.id}`, `Bloque de una ficha que no existe (${when})`, 'Asigna a alguien de la nómina o elimina el bloque.', 'schedule_blocks', b.id);
    else if (s(users.get(uid)!.status) === 'inactive') inactiveBlocks.set(uid, [...(inactiveBlocks.get(uid) ?? []), b]);
    if (!(day >= 1 && day <= 6) || Number.isNaN(toMin(b.start)) || Number.isNaN(toMin(b.end)) || toMin(b.end) <= toMin(b.start)) add('Horario', 'error', `b-hora|${b.id}`, `${who}: horario inválido (${when})`, '', 'schedule_blocks', b.id);
    const type = s(b.type);
    if (!BLOCK_TYPE_LABEL[type]) add('Horario', 'error', `b-tipo|${b.id}`, `${who}: tipo de bloque desconocido «${type || '—'}»`, when, 'schedule_blocks', b.id);
    if (type === 'clase' && s(b.course_id) && !courseIds.has(s(b.course_id))) add('Horario', 'error', `b-curso|${b.id}`, `${who}: clase con un curso que no existe`, `${when}. Si no es una clase, cambia el tipo de bloque.`, 'schedule_blocks', b.id);
    if (type === 'clase' && !s(b.course_id) && uid && !ELECTIVE.test(s(b.subject))) {
      const subject = s(b.subject).split('·')[0]!.trim() || '(sin detalle)';
      const k = `${uid}|${norm(subject)}`;
      const prev = asClass.get(k);
      asClass.set(k, { b: prev?.b ?? b, subject, n: (prev?.n ?? 0) + 1 });
    }
    if (s(b.space_id) && !spaceIds.has(s(b.space_id))) add('Horario', 'aviso', `b-sala|${b.id}`, `${who}: sala que no existe`, when, 'schedule_blocks', b.id);
    if (uid && !FREE_TYPES.has(type) && day >= 1) byPersonDay.set(`${uid}|${day}`, [...(byPersonDay.get(`${uid}|${day}`) ?? []), b]);
  }
  for (const { b, subject, n } of asClass.values())
    add('Horario', 'aviso', `b-sincurso|${s(b.user_id)}|${norm(subject)}`, `${nameOf(s(b.user_id))}: «${subject}» está como clase sin curso${n > 1 ? ` (${n} bloques)` : ''}`, 'Asígnale el curso o cambia el tipo de bloque para que no se cuente como clase que hay que reemplazar.', 'schedule_blocks', b.id);
  for (const [uid, l] of inactiveBlocks)
    add('Horario', 'aviso', `b-inactivo|${uid}`, `${nameOf(uid)}: ${l.length} bloque${l.length > 1 ? 's' : ''} de una ficha inactiva`, 'Asigna esos bloques a quien la reemplaza o elimínalos.', 'schedule_blocks', l[0]!.id);
  const crosses = new Map<string, { b: Rec; txt: string }[]>();
  for (const l of byPersonDay.values()) {
    l.sort((x, y) => toMin(x.start) - toMin(y.start));
    for (let i = 1; i < l.length; i++) {
      const x = l[i - 1]!;
      const b = l[i]!;
      if (toMin(b.start) < toMin(x.end) && !(x.type === b.type && x.course_id === b.course_id)) {
        const uid = s(b.user_id);
        const label = (r: Rec) => `${BLOCK_TYPE_LABEL[s(r.type)] ?? s(r.type)}${r.course_id ? ` ${courseName(s(r.course_id))}` : ''}`;
        crosses.set(uid, [...(crosses.get(uid) ?? []), { b, txt: `${(DIAS[Number(b.day)] ?? '').slice(0, 3)} ${s(b.start)}: ${label(x)} y ${label(b)}` }]);
      }
    }
  }
  for (const [uid, l] of crosses)
    add('Horario', 'aviso', `b-choque|${uid}|${l.length}`, `${nameOf(uid)}: ${l.length} cruce${l.length > 1 ? 's' : ''} de horario (dos bloques a la misma hora)`, l.slice(0, 3).map((x) => x.txt).join(' · ') + (l.length > 3 ? ' …' : ''), 'schedule_blocks', l[0]!.b.id);

  // ---------- Cursos ----------
  for (const c of d.courses) {
    const n = s(c.name) || c.id;
    const pj = s(c.profesor_jefe_id);
    const pp = s(c.profesor_pie_id);
    if (!pj) add('Cursos', 'aviso', `c-pj|${c.id}`, `${n}: sin profesor/a jefe`, '', 'courses', c.id);
    else if (!users.has(pj)) add('Cursos', 'error', `c-pj-mal|${c.id}`, `${n}: profesor/a jefe no está en la nómina`, '', 'courses', c.id);
    if (!pp) add('Cursos', 'aviso', `c-ppie|${c.id}`, `${n}: sin profesor/a PIE`, '', 'courses', c.id);
    else if (!users.has(pp)) add('Cursos', 'error', `c-ppie-mal|${c.id}`, `${n}: profesor/a PIE no está en la nómina`, '', 'courses', c.id);
    else if (!d.blocks.some((b) => b.course_id === c.id && b.user_id === pp && (b.type === 'codocencia' || b.type === 'recurso')))
      add('Cursos', 'info', `c-ppie-blq|${c.id}`, `${n}: profesor/a PIE sin bloques en el horario de este curso`, nameOf(pp), 'courses', c.id);
    for (const p of list(c.equipo_pie_ids)) if (!users.has(p)) add('Cursos', 'error', `c-pie|${c.id}|${p}`, `${n}: integrante PIE que no está en la nómina`, '', 'courses', c.id);
    if (!s(c.ciclo)) add('Cursos', 'aviso', `c-ciclo|${c.id}`, `${n}: sin ciclo`, '', 'courses', c.id);
    if (s(c.sala_id) && !spaceIds.has(s(c.sala_id))) add('Cursos', 'aviso', `c-sala|${c.id}`, `${n}: sala base que no existe`, '', 'courses', c.id);
    if (!d.blocks.some((b) => b.course_id === c.id && b.type === 'clase')) add('Cursos', 'aviso', `c-sinhor|${c.id}`, `${n}: sin clases en el horario`, '', 'courses', c.id);
  }

  // ---------- Espacios ----------
  const spaceNames = new Map<string, string>();
  for (const x of d.spaces) {
    const n = s(x.name) || x.id;
    const k = norm(n);
    const enc = s(x.encargado_id);
    if (spaceNames.has(k)) add('Espacios', 'aviso', `e-dup|${x.id}`, `Espacio repetido: «${n}»`, 'Hay dos fichas con el mismo nombre.', 'spaces', x.id);
    else spaceNames.set(k, x.id);
    if (!s(x.edificio)) add('Espacios', 'aviso', `e-edif|${x.id}`, `${n}: sin edificio`, '', 'spaces', x.id);
    if (enc && !users.has(enc)) add('Espacios', 'error', `e-enc-mal|${x.id}`, `${n}: encargado/a no está en la nómina`, '', 'spaces', x.id);
    if (x.reservable === true && !enc) add('Espacios', 'info', `e-enc|${x.id}`, `${n}: se puede pedir pero no tiene encargado/a`, '', 'spaces', x.id);
    if (x.reservable === true && !s(x.capacidad)) add('Espacios', 'info', `e-cap|${x.id}`, `${n}: se puede pedir pero no tiene capacidad`, '', 'spaces', x.id);
  }

  // ---------- Matriz fija ----------
  for (const m of d.matrix) {
    const t = s(m.title) || m.id;
    if (s(m.space_id) && !spaceIds.has(s(m.space_id))) add('Matriz fija', 'aviso', `m-sala|${m.id}`, `${t}: sala que no existe`, '', 'weekly_matrix', m.id);
    for (const p of list(m.participant_ids)) if (!users.has(p)) add('Matriz fija', 'error', `m-part|${m.id}|${p}`, `${t}: participante que no está en la nómina`, '', 'weekly_matrix', m.id);
  }

  // ---------- Ausencias ----------
  const absDup = new Map<string, string>();
  for (const a of d.absences) {
    const uid = s(a.user_id);
    const df = s(a.date_from);
    const dt = s(a.date_to);
    const who = users.has(uid) ? nameOf(uid) : s(a.name) || uid || '—';
    const per = `${shortDate(df)}${dt && dt !== df ? ` al ${shortDate(dt)}` : ''}`;
    if (!users.has(uid)) add('Ausencias', s(a.name) ? 'info' : 'aviso', `a-func|${a.id}`, `Ausencia sin ficha: «${who}» (${per})`, 'No está en la nómina: no se calculan sus bloques. Ábrela y elige a la persona de la lista.', 'absences', a.id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(df) || (dt && !/^\d{4}-\d{2}-\d{2}$/.test(dt))) add('Ausencias', 'error', `a-ffmt|${a.id}`, `${who}: fecha no válida «${df || '—'}${dt ? ` → ${dt}` : ''}»`, '', 'absences', a.id);
    else if (dt && dt < df) add('Ausencias', 'error', `a-fechas|${a.id}`, `${who}: termina antes de empezar (${per})`, '', 'absences', a.id);
    if (!ABSENCE_KINDS.has(s(a.kind))) add('Ausencias', 'aviso', `a-tipo|${a.id}`, `${who}: motivo desconocido «${s(a.kind) || '—'}»`, per, 'absences', a.id);
    const k = `${uid || norm(a.name)}|${df}|${norm(a.jornada) || 'completa'}`;
    if (absDup.has(k)) add('Ausencias', 'aviso', `a-dup|${a.id}`, `Ausencia registrada dos veces: ${who} el ${shortDate(df)}`, 'Revisa y elimina una.', 'absences', a.id);
    else absDup.set(k, a.id);
  }

  // ---------- Calendario ----------
  const evDup = new Map<string, string>();
  for (const e of d.events) {
    const t = s(e.title).trim();
    const date = s(e.date);
    if (!t || /^[\d\s:/.\-–()]+$/.test(t)) add('Calendario', 'aviso', `ev-tit|${e.id}`, `Actividad sin título (${shortDate(date)})`, t ? `Solo dice «${t}».` : '', 'calendar_events', e.id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) add('Calendario', 'error', `ev-fecha|${e.id}`, `Actividad con fecha inválida: «${t}»`, date || '—', 'calendar_events', e.id);
    for (const sid of list(e.space_id)) if (!spaceIds.has(sid)) add('Calendario', 'info', `ev-esp|${e.id}|${sid}`, `«${t}»: espacio que no existe`, shortDate(date), 'calendar_events', e.id);
    const k = `${date}|${norm(t)}|${s(e.time)}`;
    if (t && evDup.has(k)) add('Calendario', 'aviso', `ev-dup|${e.id}`, `Actividad repetida: «${t}» (${shortDate(date)})`, '', 'calendar_events', e.id);
    else evDup.set(k, e.id);
  }

  // ---------- Semanas ----------
  const weeks = d.weeks.slice().sort((a, b) => s(a.inicio).localeCompare(s(b.inicio)));
  weeks.forEach((w, i) => {
    const ini = s(w.inicio);
    if (/^\d{4}-\d{2}-\d{2}$/.test(ini) && isoWeekday(ini) !== 1) add('Semanas', 'aviso', `w-lunes|${w.id}`, `Semana que no empieza en lunes (${ini})`, '', 'school_weeks', w.id);
    if (i && s(weeks[i - 1]!.inicio) === ini) add('Semanas', 'error', `w-dup|${w.id}`, `Semana repetida (${ini})`, '', 'school_weeks', w.id);
  });

  return out;
}

/** Hallazgos ordenados por gravedad (errores primero) y luego por tipo de dato. */
export function sortFindings(list: Finding[]): Finding[] {
  return list.slice().sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
}

export function countBy<K extends string>(list: Finding[], key: (f: Finding) => K): Map<K, number> {
  const m = new Map<K, number>();
  for (const f of list) m.set(key(f), (m.get(key(f)) ?? 0) + 1);
  return m;
}

/* ---------- Acciones pendientes (pie del menú) ---------- */

export interface PendingItem {
  group: 'Reemplazos sin cubrir' | 'Solicitudes por responder' | 'Datos por completar' | 'Datos por revisar';
  /** r = reemplazos, s = solicitudes, m = datos por completar, d = datos por revisar. */
  kind: 'r' | 's' | 'm' | 'd';
  title: string;
  detail: string;
  /** Fecha a la que lleva (reemplazos), solicitud o tipo de dato de la revisión. */
  date?: string;
  requestId?: string;
  reviewGroup?: Group;
}

export interface UncoveredDay {
  date: string;
  missing: number;
  names: string[];
}

/** Próximos días hábiles a revisar (desde hoy, o el lunes siguiente si es fin de semana). */
export function nextWorkdays(today: string, n: number): string[] {
  const out: string[] = [];
  for (let d = today; out.length < n; d = addDays(d, 1)) if (isoWeekday(d) <= 5) out.push(d);
  return out;
}

const LONG_DAYS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/**
 * Lo que alguien del equipo debería resolver: reemplazos sin cubrir de los próximos días, solicitudes de
 * permiso por responder, funcionarios sin correo y el resto de la revisión de datos agrupado por tipo.
 */
export function pendingActions(input: { uncovered: UncoveredDay[]; requests: { id: string; title: string; detail: string }[]; findings: Finding[] }): PendingItem[] {
  const out: PendingItem[] = [];
  for (const u of input.uncovered) {
    if (u.missing <= 0) continue;
    out.push({ group: 'Reemplazos sin cubrir', kind: 'r', title: `${LONG_DAYS[isoWeekday(u.date)]} ${shortDate(u.date)}: ${u.missing} bloque${u.missing > 1 ? 's' : ''} sin cubrir`, detail: u.names.join(', '), date: u.date });
  }
  for (const r of input.requests) out.push({ group: 'Solicitudes por responder', kind: 's', title: r.title, detail: r.detail, requestId: r.id });
  const noMail = input.findings.filter((f) => f.key.startsWith('f-mail|'));
  if (noMail.length) {
    const names = noMail.map((f) => f.title.split(':')[0]!);
    out.push({
      group: 'Datos por completar',
      kind: 'm',
      title: `${noMail.length} funcionario${noMail.length > 1 ? 's' : ''} sin correo: no pueden entrar a la plataforma`,
      detail: names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : ''),
      reviewGroup: 'Funcionarios',
    });
  }
  const byGroup = new Map<Group, Finding[]>();
  for (const f of input.findings) if (f.severity !== 'info') byGroup.set(f.group, [...(byGroup.get(f.group) ?? []), f]);
  for (const g of GROUPS) {
    const l = byGroup.get(g);
    if (!l?.length) continue;
    const errors = l.filter((f) => f.severity === 'error').length;
    out.push({ group: 'Datos por revisar', kind: 'd', title: `${g}: ${l.length} por revisar${errors ? ` (${errors} error${errors > 1 ? 'es' : ''})` : ''}`, detail: l.slice(0, 2).map((f) => f.title).join(' · '), reviewGroup: g });
  }
  return out;
}
