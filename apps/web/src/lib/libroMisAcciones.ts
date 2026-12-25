/**
 * «Mis acciones»: lo que una persona registró en el Libro (por curso y tipo) y lo que le falta por hacer. Solo reúne lo
 * que ya calculan las demás áreas. Lo reservado de otras personas llega sin autor, así que nunca aparece aquí.
 */
import { kindLabel } from './eventForm';
import { actasPorCarta, estadoCarta, tituloCarta } from './libroCartas';
import { tipoDocumento } from './libroDocumentos';
import { estadoSeguro } from './libroEnfermeria';
import { citasDe, estadoCita, firmadasPorEntrevista, solicitudesDe } from './libroEntrevistas';
import { registrosDe, textoRegistro, type Fuentes } from './libroInformes';
import { accionVencida, estadoPlan, leerPlan, nombrePlan } from './libroPlanes';
import { anulado, etiquetaEvento, pendientesDe, sensibleEv, tipoDeEvento } from './libroRegistro';
import { nivelReserva, origenDe } from './libroReserva';
import { rutaReunion } from './libroReuniones';
import { comoNuevo, cursosNuevos, fichaNuevo, fichaTraspaso, filasDe, leerConfig, tareasDe, type Tarea } from './libroTraspaso';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');

export type GrupoAccion = 'entrevistas' | 'anotaciones' | 'convivencia' | 'enfermeria' | 'otros' | 'planes' | 'documentos' | 'cursos';
export const GRUPOS_ACCION: { id: GrupoAccion; label: string }[] = [
  { id: 'entrevistas', label: 'Entrevistas' },
  { id: 'anotaciones', label: 'Anotaciones y observaciones' },
  { id: 'convivencia', label: 'Cartas, protocolos y suspensiones' },
  { id: 'enfermeria', label: 'Enfermería' },
  { id: 'otros', label: 'Atenciones y derivaciones' },
  { id: 'planes', label: 'Planes' },
  { id: 'documentos', label: 'Documentos' },
  { id: 'cursos', label: 'Reuniones y registros del curso' },
];

export interface Accion {
  id: string;
  grupo: GrupoAccion;
  label: string;
  fecha: string;
  courseId: string;
  studentId: string;
  texto: string;
  sensible: boolean;
  /** Dónde se abre; '' si se despliega aquí mismo (registros de estudiantes). */
  ruta: string;
  /** Impresión propia de su área; '' si se imprime como registro. */
  rutaImprimir: string;
  /** El registro, para verlo, editarlo o imprimirlo (solo `student_events`). */
  ev: Rec | null;
}

const GRUPO_EVENTO: Partial<Record<string, GrupoAccion>> = { entrevista: 'entrevistas', anotacion_pos: 'anotaciones', anotacion_neg: 'anotaciones', observacion: 'anotaciones', carta: 'convivencia', protocolo: 'convivencia', suspension: 'convivencia', enfermeria: 'enfermeria', accidente: 'enfermeria' };
const rutaDe = (r: Rec): string => {
  if (r.scope_type === 'course' && s(r.scope_id)) return `/cursos/${encodeURIComponent(s(r.scope_id))}`;
  const st = s(r.student_id) || (r.scope_type === 'student' ? s(r.scope_id) : '');
  return st ? `/estudiantes/${encodeURIComponent(st)}` : '';
};
const cursoDe = (r: Rec) => s(r.course_id) || (r.scope_type === 'course' ? s(r.scope_id) : '');

type F = Pick<Fuentes, 'events' | 'courseEvents' | 'plans' | 'evidences'>;

export function accionesDe(userId: string, f: F): Accion[] {
  const r = registrosDe(userId, f);
  const origen = origenDe(f.events, f.courseEvents);
  const base = { rutaImprimir: '', ruta: '', ev: null };
  return [
    ...r.events.map((e): Accion => {
      const t = tipoDeEvento(e);
      const grupo = GRUPO_EVENTO[t ?? ''] ?? (e.area === 'enfermeria' ? 'enfermeria' : 'otros');
      return { ...base, id: e.id, grupo, label: etiquetaEvento(e).label, fecha: s(e.date), courseId: s(e.course_id), studentId: s(e.student_id), texto: t === 'carta' ? tituloCarta(e) : textoRegistro(e, 'resumen'), sensible: sensibleEv(e), rutaImprimir: t === 'entrevista' ? `/libro/entrevistas/ficha/${encodeURIComponent(e.id)}` : t === 'carta' ? '/libro/cartas' : '', ev: e };
    }),
    ...r.plans.map((p): Accion => ({ ...base, id: p.id, grupo: 'planes', label: nombrePlan(p), fecha: s(p.desde) || s(p.date), courseId: cursoDe(p), studentId: p.scope_type === 'course' ? '' : s(p.scope_id), texto: s(p.objective), sensible: nivelReserva('plans', p, origen) !== 'normal', ruta: rutaDe(p) })),
    // Los adjuntos de un registro propio ya se ven al abrirlo.
    ...r.evidences.map((e): Accion => ({ ...base, id: e.id, grupo: 'documentos', label: tipoDocumento(e.kind), fecha: s(e.date), courseId: cursoDe(e), studentId: e.scope_type === 'student' ? s(e.scope_id) : '', texto: s(e.title), sensible: nivelReserva('evidences', e, origen) !== 'normal', ruta: rutaDe(e) })),
    ...r.courseEvents.map((e): Accion => {
      const ruta = /^(reunion|consejo)/.test(s(e.kind)) ? rutaReunion(e) : s(e.course_id) ? `/cursos/${encodeURIComponent(s(e.course_id))}` : '';
      return { ...base, id: e.id, grupo: 'cursos', label: kindLabel('course', s(e.kind)), fecha: s(e.date), courseId: s(e.course_id), studentId: '', texto: s(e.title), sensible: false, ruta };
    }),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha) || a.id.localeCompare(b.id));
}

export interface FiltroAcciones {
  grupo: GrupoAccion | '';
  desde: string;
  hasta: string;
  q: string;
}
const norm = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Acciones por curso, en el orden de `cursos`; al final, las que no son de un curso a la vista. */
export function porCurso(list: Accion[], f: FiltroAcciones, cursos: Rec[], nombre: (studentId: string) => string): { course: Rec | null; items: Accion[] }[] {
  const palabras = norm(f.q).split(/\s+/).filter(Boolean);
  const pasa = list.filter((a) => {
    if ((f.grupo && a.grupo !== f.grupo) || (a.fecha && (a.fecha < f.desde || a.fecha > f.hasta))) return false;
    const t = palabras.length ? norm(`${a.label} ${a.texto} ${nombre(a.studentId)}`) : '';
    return palabras.every((p) => t.includes(p));
  });
  const ids = new Set(cursos.map((c) => c.id));
  return [...cursos.map((course) => ({ course: course as Rec | null, items: pasa.filter((a) => a.courseId === course.id) })), { course: null, items: pasa.filter((a) => !ids.has(a.courseId)) }].filter((x) => x.items.length);
}

/* ---------- Lo que falta ---------- */

export type GrupoFalta = 'acuerdos' | 'entrevistas' | 'traspaso' | 'firmas' | 'planes';
export const GRUPOS_FALTA: { id: GrupoFalta; label: string; ruta: string; ver: string }[] = [
  { id: 'acuerdos', label: 'Acuerdos a mi cargo', ruta: '/libro/entrevistas/acuerdos', ver: 'Ver y cerrar acuerdos' },
  { id: 'entrevistas', label: 'Entrevistas y solicitudes', ruta: '/libro/entrevistas', ver: 'Ir a Entrevistas' },
  { id: 'traspaso', label: 'Secciones de la ficha de traspaso', ruta: '/libro/traspaso', ver: 'Ver mis secciones' },
  { id: 'firmas', label: 'Firmas', ruta: '/libro/entrevistas/firmadas', ver: 'Copias firmadas de entrevistas' },
  { id: 'planes', label: 'Acciones de planes', ruta: '/libro/pie/planes', ver: 'Ver los planes' },
];
export interface Falta {
  id: string;
  grupo: GrupoFalta;
  texto: string;
  studentId: string;
  courseId: string;
  /** Plazo (AAAA-MM-DD) o ''. */
  plazo: string;
  vencida: boolean;
  ruta: string;
}

export interface FuentesFalta extends F {
  agreements: Rec[];
  sections: Rec[];
  /** Todos los cursos: se puede tener a cargo una sección de un curso que no es propio. */
  cursos: Rec[];
  config: Rec[];
  year: number;
  hoy: string;
  /** Perfil de enfermería: abre el seguro desde su registro. */
  rapido: boolean;
}

function traspasoDe(userId: string, f: FuentesFalta): Tarea[] {
  const c = leerConfig(f.config);
  const nuevos = cursosNuevos(f.sections, fichaNuevo(f.year + 1), f.cursos).flatMap((n) => (n.course ? [comoNuevo(n.course, `${n.nombre} (curso nuevo)`)] : []));
  return [...tareasDe(userId, f.cursos, filasDe(f.sections, fichaTraspaso(f.year)), c, f.hoy), ...tareasDe(userId, nuevos, filasDe(f.sections, fichaNuevo(f.year + 1)), c, f.hoy)].filter((t) => t.estado !== 'lista');
}

/** Lo vencido primero, luego por plazo. */
export function faltaDe(userId: string, f: FuentesFalta): Falta[] {
  const out: Falta[] = [];
  const mas = (x: Omit<Falta, 'studentId' | 'courseId' | 'plazo' | 'vencida'> & Partial<Falta>) => out.push({ studentId: '', courseId: '', plazo: '', vencida: false, ...x });
  const de = (r: Rec) => ({ studentId: s(r.student_id) || (r.scope_type === 'student' ? s(r.scope_id) : ''), courseId: cursoDe(r) });

  for (const a of pendientesDe(f.agreements, userId)) mas({ id: a.id, grupo: 'acuerdos', texto: s(a.text) || 'Acuerdo', ...de(a), plazo: s(a.due_date), vencida: s(a.due_date) !== '' && s(a.due_date) < f.hoy, ruta: '/libro/entrevistas/acuerdos' });
  for (const a of citasDe(f.agreements, { userId })) if (estadoCita(a, f.hoy) === 'por_cerrar') mas({ id: a.id, grupo: 'entrevistas', texto: 'Entrevista agendada sin cerrar', ...de(a), plazo: s(a.due_date), vencida: true, ruta: `/libro/entrevistas/cita/${encodeURIComponent(a.id)}` });
  for (const x of solicitudesDe(f.events, userId)) if (x.estado === 'pendiente') mas({ id: `${x.ev.id}/${x.userId}`, grupo: 'entrevistas', texto: 'Solicitud de acceso a un registro suyo', ...de(x.ev), ruta: '/libro/entrevistas/solicitudes' });
  for (const t of traspasoDe(userId, f)) {
    const nuevo = s(t.fila.ficha).startsWith('nuevo_');
    mas({ id: t.fila.id, grupo: 'traspaso', texto: nuevo ? `${t.def.titulo} (curso nuevo)` : t.def.titulo, courseId: t.course.id, plazo: t.plazo, vencida: t.vencida, ruta: `/libro/traspaso/${nuevo ? 'nuevo' : 'curso'}/${encodeURIComponent(t.course.id)}/${f.year}` });
  }

  const mios = registrosDe(userId, f);
  const actas = actasPorCarta(f.evidences);
  const firmadas = firmadasPorEntrevista(f.evidences);
  let sinCopia = 0;
  for (const e of mios.events) {
    const t = tipoDeEvento(e);
    if (t === 'carta') {
      const estado = estadoCarta(e, actas.get(e.id) ?? []);
      if (estado === 'borrador' || estado === 'impresa') mas({ id: e.id, grupo: 'firmas', texto: `${tituloCarta(e)}: ${estado === 'borrador' ? 'en borrador' : 'por firmar'}`, ...de(e), ruta: '/libro/cartas' });
    } else if (t === 'accidente' && estadoSeguro(e, f.evidences) === 'firma_pendiente') {
      mas({ id: e.id, grupo: 'firmas', texto: 'Declaración de accidente por firmar', ...de(e), ruta: `/${f.rapido ? 'registro' : 'libro'}/enfermeria/seguro/${encodeURIComponent(e.id)}` });
    } else if (t === 'entrevista' && !firmadas.has(e.id)) sinCopia++;
  }
  // Son muchas y no todas se firman: van en una sola línea.
  if (sinCopia) mas({ id: 'sin_copia', grupo: 'firmas', texto: sinCopia === 1 ? '1 entrevista sin copia firmada' : `${sinCopia} entrevistas sin copia firmada`, ruta: '/libro/entrevistas/firmadas' });

  const responsable = new Set(mios.plans.map((p) => p.id));
  for (const p of f.plans) {
    if (p.restricted === true || anulado(p) || estadoPlan(p) === 'cerrado') continue;
    const d = leerPlan(p);
    const ruta = rutaDe(p) || '/libro/pie/planes';
    if (responsable.has(p.id) && estadoPlan(p) === 'vigente' && d.signatures.some((x) => !x.fecha)) mas({ id: p.id, grupo: 'firmas', texto: `${nombrePlan(p)}: faltan firmas`, ...de(p), ruta });
    d.actions.forEach((a, i) => {
      if (a.responsable_id === userId && (a.estado === 'pendiente' || a.estado === 'en_proceso')) mas({ id: `${p.id}/${i}`, grupo: 'planes', texto: a.texto || nombrePlan(p), ...de(p), plazo: a.plazo, vencida: accionVencida(a, f.hoy), ruta });
    });
  }
  return out.sort((a, b) => Number(b.vencida) - Number(a.vencida) || (a.plazo || '9999').localeCompare(b.plazo || '9999'));
}
