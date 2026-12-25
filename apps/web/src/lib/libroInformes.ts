/**
 * Informes del Libro: arma cada informe como datos (cifras, tablas y notas) para verlo, imprimirlo o llevarlo a Excel.
 * Lógica pura. Los cálculos son los de cada área; aquí solo se eligen, se ordenan y se protegen (`libroReserva.ts`).
 */
import { kindLabel } from './eventForm';
import { MESES_NOMBRE, nombreMes, porEstudiante, rangoDeClases, resumen, resumenCurso, SITUACION, type Anio, type Resumen } from './libroAsistencia';
import { aplicaDecreto, BASE_NOTAS, ESTADO_LABEL, fmtNota, fmtPct, rendimiento, situaciones, type Dias, type Situacion } from './libroConsejo';
import { esActa, estudiantesDe as estudiantesDeDoc, tipoDocumento, vigentes } from './libroDocumentos';
import { estadisticas, filasEstadisticas, MINIMO_PERSONAS, protegidas } from './libroEnfermeria';
import { avanceMeta, conteosPapel, entrevistadorDe, esCita, ESTADO_ACUERDO, estamentoLabel, filasRegistro, grupoAcuerdo, metasDe, papelPorCurso, type FilaRegistro } from './libroEntrevistas';
import { firmantesDe, FUNCIONES_FIRMA } from './libroFirmantes';
import { avance, ESTADOS_PLAN, filasPie, leerPlan, nombrePlan } from './libroPlanes';
import { anulado, etiquetaEvento, filasEvento, nombreLista, tipoDeEvento } from './libroRegistro';
import { nivelReserva, origenDe, separar, TEMA_LABEL, temaDe, type Origen, type Tabla, type Tema } from './libroReserva';
import { apoyoDia, filasDe, lecturaDe, periodoLabel, porPeriodo, TIPOS as TIPOS_RESULTADO } from './libroResultados';
import { COLUMNAS, resumenCursos } from './libroSinReportes';
import { estudiantesDe } from './libroTraspaso';
import { datosDelCurso, fmt } from './libroTraspasoDatos';
import { formatDate } from './dates';
import type { Rec } from './sync';
import type { Sheet } from './xlsx';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const persona = (u: Rec | undefined) => `${s(u?.nombres)} ${s(u?.apellidos)}`.trim();
const nn = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const coma = (n: number) => String(n).replace('.', ',');

/* ───────── Catálogo ───────── */

export type TipoInforme =
  | 'ficha' | 'vida'
  | 'curso' | 'nomina' | 'asistencia' | 'asistencia_curso' | 'inasistencias_mes' | 'rendimiento' | 'registros'
  | 'entrevistas' | 'acuerdos' | 'planes' | 'pie' | 'suspensiones' | 'enfermeria'
  | 'funcionario' | 'logro';

export type Alcance = 'todos' | 'ciclo' | 'curso' | 'estudiante';
export interface DefInforme {
  id: TipoInforme;
  grupo: 'Estudiante' | 'Curso' | 'Seguimiento' | 'Funcionarios';
  label: string;
  ayuda: string;
  alcances: Alcance[];
  /** El informe se acota por fechas. */
  periodo?: boolean;
  /** Puede nombrar estudiantes en convivencia, salud o PIE (solo si se elige). */
  nombrar?: boolean;
  sensibles?: boolean;
  /** Puede entregarse a la familia. */
  familia?: boolean;
  filtro?: { label: string; opciones: { id: string; label: string }[] };
  firmas: string[];
  apaisado?: boolean;
}

export const INFORMES: DefInforme[] = [
  { id: 'ficha', grupo: 'Estudiante', label: 'Ficha completa del estudiante', ayuda: 'Datos, asistencia, notas, registros, entrevistas, acuerdos, planes, resultados y documentos. De un curso: una por estudiante.', alcances: ['estudiante', 'curso'], periodo: true, sensibles: true, familia: true, firmas: ['profesor_jefe', 'apoderado'] },
  { id: 'vida', grupo: 'Estudiante', label: 'Hoja de vida o registros', ayuda: 'Los registros del período, en orden de fecha.', alcances: ['estudiante', 'curso', 'ciclo', 'todos'], periodo: true, sensibles: true, nombrar: true, familia: true, firmas: ['profesor_jefe'] },
  { id: 'curso', grupo: 'Curso', label: 'Informe del curso', ayuda: 'Matrícula, asistencia, rendimiento, convivencia, apoyos y resultados, en cifras.', alcances: ['curso', 'ciclo', 'todos'], nombrar: true, firmas: ['profesor_jefe', 'utp'] },
  { id: 'nomina', grupo: 'Curso', label: 'Nómina', ayuda: 'Lista del curso con una columna en blanco para firmar o marcar.', alcances: ['curso', 'ciclo', 'todos'], filtro: { label: 'Columna en blanco', opciones: [{ id: 'firma', label: 'Firma' }, { id: 'marcas', label: 'Cinco columnas para marcar' }, { id: '', label: 'Ninguna' }] }, firmas: [] },
  { id: 'asistencia', grupo: 'Curso', label: 'Asistencia por estudiante', ayuda: 'Porcentaje real y con justificados del año.', alcances: ['todos', 'ciclo', 'curso'], filtro: { label: 'Qué estudiantes', opciones: [{ id: 'bajo85', label: 'Solo bajo 85 %' }, { id: 'riesgo', label: 'Bajo 85 % o cerca' }, { id: 'rescata', label: 'Llegan con justificados' }, { id: 'todos', label: 'Todos' }] }, firmas: [] },
  { id: 'asistencia_curso', grupo: 'Curso', label: 'Asistencia resumida por curso', ayuda: 'Una fila por curso: promedio y cuántos están bajo 85 %.', alcances: ['todos', 'ciclo', 'curso'], firmas: [] },
  { id: 'inasistencias_mes', grupo: 'Curso', label: 'Inasistencias por mes', ayuda: 'Marzo a diciembre, por estudiante.', alcances: ['curso', 'ciclo', 'todos'], firmas: [], apaisado: true },
  { id: 'rendimiento', grupo: 'Curso', label: 'Rendimiento y riesgo de repitencia', ayuda: 'Promedio, asignaturas reprobadas y requisitos de promoción (Decreto 67).', alcances: ['todos', 'ciclo', 'curso'], filtro: { label: 'Qué estudiantes', opciones: [{ id: 'requiere', label: 'Requieren análisis' }, { id: 'rojas', label: 'Con alguna reprobada' }, { id: 'todos', label: 'Todos' }] }, firmas: ['utp'] },
  { id: 'registros', grupo: 'Curso', label: 'Registros por curso', ayuda: 'Cuánto se ha registrado en cada curso, por tipo.', alcances: ['todos', 'ciclo', 'curso'], periodo: true, firmas: [], apaisado: true },
  { id: 'entrevistas', grupo: 'Seguimiento', label: 'Entrevistas', ayuda: 'Cobertura por curso, quién las hizo y el detalle.', alcances: ['todos', 'ciclo', 'curso'], periodo: true, sensibles: true, nombrar: true, firmas: [] },
  { id: 'acuerdos', grupo: 'Seguimiento', label: 'Acuerdos', ayuda: 'Compromisos con su responsable, plazo y estado.', alcances: ['todos', 'ciclo', 'curso'], periodo: true, sensibles: true, nombrar: true, filtro: { label: 'Estado', opciones: [{ id: 'abiertos', label: 'Abiertos' }, { id: 'vencidos', label: 'Vencidos' }, { id: 'todos', label: 'Todos' }] }, firmas: [] },
  { id: 'planes', grupo: 'Seguimiento', label: 'Planes de apoyo', ayuda: 'Planes vigentes por tipo y su avance.', alcances: ['todos', 'ciclo', 'curso'], sensibles: true, nombrar: true, filtro: { label: 'Estado', opciones: [{ id: 'abiertos', label: 'Vigentes y borradores' }, { id: 'todos', label: 'Todos' }] }, firmas: [] },
  { id: 'pie', grupo: 'Seguimiento', label: 'Programa de Integración (PIE)', ayuda: 'Estudiantes con apoyo por curso, con sus planes y documentos.', alcances: ['todos', 'ciclo', 'curso'], nombrar: true, firmas: ['pie'] },
  { id: 'suspensiones', grupo: 'Seguimiento', label: 'Suspensiones', ayuda: 'Medidas y días por curso.', alcances: ['todos', 'ciclo', 'curso'], periodo: true, sensibles: true, nombrar: true, firmas: ['convivencia'] },
  { id: 'enfermeria', grupo: 'Seguimiento', label: 'Atenciones de enfermería', ayuda: 'Solo cifras agregadas, sin estudiantes.', alcances: ['todos', 'ciclo', 'curso'], periodo: true, firmas: [] },
  { id: 'funcionario', grupo: 'Funcionarios', label: 'Historial de un funcionario', ayuda: 'Todo lo que registró en el período, por tipo y fecha.', alcances: ['todos', 'ciclo', 'curso'], periodo: true, sensibles: true, nombrar: true, firmas: ['funcionario', 'direccion'] },
  { id: 'logro', grupo: 'Funcionarios', label: 'Logro de entrevistas y registros', ayuda: 'Avance de la meta de entrevistas y total de registros por funcionario.', alcances: ['todos', 'ciclo', 'curso'], periodo: true, firmas: [] },
];
export const defInforme = (id: string): DefInforme | undefined => INFORMES.find((x) => x.id === id);

export const PARTES_FICHA = [
  { id: 'asistencia', label: 'Asistencia' },
  { id: 'notas', label: 'Notas' },
  { id: 'registros', label: 'Registros' },
  { id: 'entrevistas', label: 'Entrevistas' },
  { id: 'acuerdos', label: 'Acuerdos' },
  { id: 'planes', label: 'Planes' },
  { id: 'resultados', label: 'Resultados' },
  { id: 'documentos', label: 'Documentos' },
] as const;

/** Quién puede firmar un informe, además de las funciones de Configuración. */
export const FIRMAS_INFORME: { id: string; label: string }[] = [
  { id: 'profesor_jefe', label: 'Profesor(a) jefe' },
  { id: 'apoderado', label: 'Apoderado(a)' },
  { id: 'funcionario', label: 'Funcionario(a)' },
  { id: 'emisor', label: 'Quien emite el informe' },
  ...FUNCIONES_FIRMA.map((f) => ({ id: f.id, label: f.label })),
];

/** Solo dirección y UTP ven lo registrado por otras personas; el resto, lo propio. */
export const veFuncionarios = (u: { role: string }) => u.role === 'admin' || u.role === 'directivo_utp';

/* ───────── Entrada y salida ───────── */

export interface Fuentes {
  year: number;
  activeYear: number;
  hoy: string;
  /** Matrícula del año en los cursos del informe, con `course_id` de ese año. */
  students: Rec[];
  /** Todos los que la persona puede ver (retirados, egresados), para nombres y matrícula. */
  todos: Map<string, Rec>;
  courses: Rec[];
  users: Map<string, Rec>;
  events: Rec[];
  courseEvents: Rec[];
  agreements: Rec[];
  attendance: Rec[];
  grades: Rec[];
  plans: Rec[];
  evidences: Rec[];
  results: Rec[];
  suspensiones: Rec[];
  config: Rec[];
  anio: Anio;
  dias: Dias;
}

export interface Opciones {
  tipo: TipoInforme;
  /** Cursos del informe, en orden. */
  cursos: string[];
  estudianteId: string;
  /** Texto del alcance («Todos los cursos», «Primer ciclo», «1° Básico A»). */
  alcance: string;
  personaId: string;
  desde: string;
  hasta: string;
  periodo: string;
  /** `familia`: se entrega a la familia o a terceros. */
  destino: 'interno' | 'familia';
  sensibles: boolean;
  nombrar: boolean;
  filtro: string;
  detalle: 'resumen' | 'completo';
  partes: string[];
  firmas: string[];
  emisor: { id: string; nombre: string; cargo: string };
}

export type Celda = string | number;
export interface Seccion {
  titulo: string;
  /** Curso de la sección: en Excel, las secciones con el mismo `id` van juntas con esta columna. */
  curso?: string;
  id: string;
  pares?: [string, string][];
  head?: string[];
  rows?: Celda[][];
  vacio?: string;
}
export interface Informe {
  titulo: string;
  subtitulo: string;
  derecha: string;
  cifras: [string, string][];
  secciones: Seccion[];
  /** Van en el documento. */
  notas: string[];
  /** Solo en pantalla: qué quedó fuera y por qué. */
  avisos: string[];
  firmas: { cargo: string; nombre: string }[];
  apaisado: boolean;
  /** El documento lleva la marca «uso interno». */
  interno: boolean;
}

/* ───────── Ayudas ───────── */

const corto = (t: string, max = 180) => {
  const x = t.replace(/\s+/g, ' ').trim();
  return x.length > max ? `${x.slice(0, max - 1).trimEnd()}…` : x;
};
export function textoRegistro(e: Rec, detalle: 'resumen' | 'completo'): string {
  if (e.restricted === true) return '';
  const filas = filasEvento(e);
  if (detalle === 'completo') return filas.length === 1 ? filas[0]!.value : filas.map((f) => `${f.label}: ${f.value}`).join('\n');
  const motivo = s(obj(e.details).motivo).trim();
  const texto = s(e.summary).trim();
  return corto([motivo, texto && texto !== motivo ? texto : ''].filter(Boolean).join('. ') || filas.map((f) => f.value).join(' · '));
}
const porFecha = (a: Rec, b: Rec) => s(a.date).localeCompare(s(b.date)) || a.rev - b.rev;
const enPeriodo = (d: unknown, o: Pick<Opciones, 'desde' | 'hasta'>) => s(d) >= o.desde && s(d) <= o.hasta;
const contar = <T,>(list: T[], clave: (x: T) => string): [string, number][] => {
  const m = new Map<string, number>();
  for (const x of list) m.set(clave(x), (m.get(clave(x)) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'));
};

/** Contexto ya calculado: índices, alcance y filtros de confidencialidad. */
function preparar(f: Fuentes, o: Opciones) {
  const enCursos = new Set(o.cursos);
  const lista = f.students.filter((x) => (o.estudianteId ? x.id === o.estudianteId : enCursos.has(s(x.course_id))));
  const ids = new Set(lista.map((x) => x.id));
  const cursoDe = new Map(f.students.map((x) => [x.id, s(x.course_id)]));
  const cursos = f.courses.filter((c) => enCursos.has(c.id));
  const nombreCurso = new Map(f.courses.map((c) => [c.id, s(c.name)]));
  const origen: Origen = { eventos: new Map(f.events.map((e) => [e.id, e])), cursos: new Map(f.courseEvents.map((e) => [e.id, e])) };
  const uno = !!o.estudianteId;
  // En un documento para la familia o de un solo estudiante no hay a quién proteger de los demás.
  const oculta = (tema: Tema) => !uno && tema !== '' && !o.nombrar;
  return {
    f, o, lista, ids, cursos, origen, uno, oculta,
    curso: (id: unknown) => nombreCurso.get(s(id)) ?? '',
    cursoEst: (id: unknown) => nombreCurso.get(cursoDe.get(s(id)) ?? '') ?? '',
    est: (id: unknown) => nombreLista(f.todos.get(s(id))) || 'Estudiante',
    quien: (id: unknown) => persona(f.users.get(s(id))),
    porCurso: (c: Rec) => lista.filter((x) => x.course_id === c.id).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b), 'es')),
    separa: (t: Tabla, l: Rec[]) => separar(t, l, origen, o.sensibles),
    tema: (t: Tabla, r: Rec) => temaDe(t, r, origen),
  };
}
type Ctx = ReturnType<typeof preparar>;

const NOTA_TEMAS = 'No se nombra a estudiantes en convivencia, salud ni PIE: esos registros van solo en cifras.';
const cuantos = (n: number, que: string) => `${n} ${n === 1 ? que.replace(/(plan|acuerdo|registro|documento)e?s$/, '$1') : que}`;
/** Aviso de lo que quedó fuera (pantalla) y, en lo interno, la nota del documento. En lo que va a la familia no se deja huella. */
function reserva(o: Opciones, x: { sensibles: number; reservados: number }, que = 'registros'): { avisos: string[]; notas: string[] } {
  const avisos: string[] = [];
  const notas: string[] = [];
  if (x.sensibles) avisos.push(`${x.sensibles === 1 ? 'Quedó' : 'Quedaron'} fuera ${cuantos(x.sensibles, que)} ${x.sensibles === 1 ? 'sensible' : 'sensibles'} que usted puede ver${o.destino === 'familia' ? ': este documento se entrega a otras personas' : ''}.`);
  if (x.reservados) avisos.push(`Hay ${cuantos(x.reservados, que)} ${x.reservados === 1 ? 'reservado' : 'reservados'}: no se muestra su contenido.`);
  if (o.destino === 'interno' && x.sensibles + x.reservados) notas.push(`Reservado: ${cuantos(x.sensibles + x.reservados, que)} ${x.sensibles + x.reservados === 1 ? 'no se incluye' : 'no se incluyen'} en este informe.`);
  return { avisos, notas };
}
const junta = (l: { sensibles: number; reservados: number }[]) => l.reduce((a, x) => ({ sensibles: a.sensibles + x.sensibles, reservados: a.reservados + x.reservados }), { sensibles: 0, reservados: 0 });

function firmasDe(c: Ctx, courseId: string, personaId = '', student?: Rec): Informe['firmas'] {
  const { f, o } = c;
  return o.firmas.flatMap((id) => {
    if (id === 'profesor_jefe') return [{ cargo: 'Profesor(a) jefe', nombre: persona(f.users.get(s(f.courses.find((x) => x.id === courseId)?.profesor_jefe_id))) }];
    if (id === 'apoderado') return [{ cargo: 'Apoderado(a)', nombre: s(obj(obj(student?.contacto).titular).nombre) }];
    if (id === 'funcionario') return [{ cargo: s(f.users.get(personaId)?.cargo) || 'Funcionario(a)', nombre: persona(f.users.get(personaId)) }];
    if (id === 'emisor') return [{ cargo: o.emisor.cargo || 'Emite', nombre: o.emisor.nombre }];
    const l = firmantesDe(f.config, courseId, id);
    return l.length ? l.slice(0, 1).map((x) => ({ cargo: x.cargo, nombre: x.nombre })) : [{ cargo: FUNCIONES_FIRMA.find((x) => x.id === id)?.cargo ?? id, nombre: '' }];
  });
}

function base(c: Ctx, x: Partial<Informe> & { titulo: string }): Informe {
  const d = defInforme(c.o.tipo)!;
  return {
    subtitulo: [c.o.alcance, d.periodo ? c.o.periodo : `Año ${c.f.year}`].filter(Boolean).join(' · '),
    derecha: '',
    cifras: [],
    secciones: [],
    notas: [],
    avisos: [],
    firmas: firmasDe(c, c.o.cursos.length === 1 ? c.o.cursos[0]! : ''),
    apaisado: d.apaisado === true,
    interno: c.o.destino === 'interno',
    ...x,
  };
}

const resumenAsistencia = (c: Ctx): Map<string, Resumen> => {
  const m = porEstudiante(c.f.attendance);
  return new Map(c.lista.map((x) => [x.id, resumen(m.get(x.id) ?? [], c.f.anio)]));
};
const pct = (n: number) => `${coma(n)} %`;
const NOTA_ASISTENCIA = (a: Anio) => `Porcentajes sobre ${a.total} días de clases del año. La asistencia real no descuenta los días justificados y es la que se usa para el 85 %.`;

/* ───────── Estudiante ───────── */

const RESULTADO = Object.fromEntries(TIPOS_RESULTADO.map((t) => [t.id, t.label])) as Record<string, string>;

function resultadosDe(c: Ctx, id: string): Celda[][] {
  return c.f.results
    .filter((r) => ['dia', 'lector', 'prebasica'].includes(s(r.kind)))
    .sort((a, b) => s(a.kind).localeCompare(s(b.kind)) || s(a.asignatura).localeCompare(s(b.asignatura)) || porPeriodo(a, b))
    .flatMap((r) => {
      const fila = filasDe(r).find((x) => x.student_id === id);
      if (!fila) return [];
      const prueba = [RESULTADO[s(r.kind)] ?? s(r.kind), s(r.asignatura)].filter(Boolean).join(' · ');
      let texto = s(fila.nivel);
      if (r.kind === 'lector') {
        const l = lecturaDe(fila);
        texto = [l.calidad, l.velocidad ? `velocidad ${l.velocidad.toLowerCase()}` : '', l.ppm ? `${l.ppm} palabras por minuto` : ''].filter(Boolean).join(', ') || texto;
      } else if (r.kind === 'dia' && !texto) texto = apoyoDia(r).some((a) => a.fila.student_id === id) ? 'Requiere apoyo' : 'Sin alerta de apoyo';
      else if (r.kind === 'prebasica' && !texto) texto = 'Evaluado (el detalle está en Resultados)';
      return texto ? [[prueba, periodoLabel(s(r.kind), r.periodo), texto]] : [];
    });
}

const filaAcuerdo = (c: Ctx, a: Rec): Celda[] => [formatDate(a.due_date) || 'Sin plazo', s(a.text), s(a.responsible_name) || c.quien(a.responsible_id) || (a.external_party ? (a.external_party === 'estudiante' ? 'Estudiante' : 'Apoderado(a)') : ''), estadoAcuerdo(c, a)];
const estadoAcuerdo = (c: Ctx, a: Rec) => (grupoAcuerdo(a, c.f.hoy) === 'vencidos' ? 'Vencido' : (ESTADO_ACUERDO[s(a.status)] ?? 'Pendiente'));

function ficha(c: Ctx, st: Rec): Informe {
  const { f, o } = c;
  const id = st.id;
  const suyo = (r: Rec) => r.student_id === id || (r.scope_type === 'student' && r.scope_id === id);
  const course = f.courses.find((x) => x.id === st.course_id);
  const tiene = (p: string) => o.partes.includes(p);
  const eventos = c.separa('student_events', f.events.filter((e) => suyo(e) && enPeriodo(e.date, o)));
  const entrevistas = eventos.visibles.filter((e) => tipoDeEvento(e) === 'entrevista').sort(porFecha);
  const otros = eventos.visibles.filter((e) => tipoDeEvento(e) !== 'entrevista').sort(porFecha);
  const acuerdos = c.separa('agreements', f.agreements.filter((a) => suyo(a) && !esCita(a)));
  const planes = c.separa('plans', f.plans.filter((p) => estudiantesDeDoc(p).includes(id)));
  const docs = c.separa('evidences', vigentes(f.evidences).filter((e) => estudiantesDeDoc(e).includes(id)));
  const fuera = junta([eventos, acuerdos, planes, docs]);
  const asis = resumen(f.attendance.filter((a) => a.student_id === id), f.anio);
  const notas = rendimiento(f.grades.filter((g) => g.student_id === id));
  const interno = o.destino === 'interno';
  const titular = obj(obj(st.contacto).titular);
  const pares: [string, string][] = [
    ['Curso', s(course?.name)],
    ['Profesor(a) jefe', c.quien(course?.profesor_jefe_id)],
    ['RUN', s(st.rut)],
    ['Fecha de nacimiento', formatDate(st.fecha_nacimiento)],
    ['Apoderado(a)', s(titular.nombre)],
    ...(interno ? ([['Contacto', [s(titular.telefono), s(titular.correo) || s(titular.email)].filter(Boolean).join(' · ')]] as [string, string][]) : []),
  ];
  const secciones: Seccion[] = [{ id: 'datos', titulo: 'Datos', pares: pares.filter(([, v]) => v) }];
  const flags = obj(st.flags);
  // La marca PIE y la salud son datos sensibles aunque la ficha los traiga abiertos.
  if (interno && o.sensibles) {
    const salud = s(obj(st.salud).resumen);
    secciones.push({ id: 'apoyos', titulo: 'Apoyos y salud', pares: ([['Programa de Integración', flags.pie === true ? 'Sí' : 'No'], ['Salud', salud]] as [string, string][]).filter(([, v]) => v) });
  }
  if (tiene('asistencia'))
    secciones.push({
      id: 'asistencia',
      titulo: 'Asistencia del año',
      pares: [
        ['Asistencia real', pct(asis.real)],
        ['Con justificados', pct(asis.conJustificados)],
        ['Inasistencias', `${asis.ausentes} (${asis.justificados} justificadas)`],
        ['Atrasos', String(asis.atrasos)],
        ['Situación', SITUACION[asis.situacion].label],
      ],
      ...(asis.meses.length ? { head: ['Mes', 'Inasistencias', 'Justificadas', 'Atrasos'], rows: asis.meses.map((m) => [nombreMes(m.month), m.ausentes, m.justificados, m.atrasos]) } : {}),
    });
  if (tiene('notas'))
    secciones.push({
      id: 'notas',
      titulo: 'Rendimiento',
      ...(notas.asignaturas.length ? { pares: [['Promedio general', fmtNota(notas.promedio)], ['Se calcula con', BASE_NOTAS[notas.base]]] as [string, string][] } : {}),
      head: ['Asignatura', 'Nota'],
      rows: notas.asignaturas.map((a) => [a.nombre, fmtNota(a.final)]),
      vacio: 'Sin notas cargadas.',
    });
  if (tiene('registros')) secciones.push({ id: 'registros', titulo: `Registros (${otros.length})`, head: ['Fecha', 'Tipo', 'Detalle', 'Registró'], rows: otros.map((e) => [formatDate(e.date), etiquetaEvento(e).label, textoRegistro(e, o.detalle), c.quien(e.author_id)]), vacio: 'Sin registros en el período.' });
  if (tiene('entrevistas')) secciones.push({ id: 'entrevistas', titulo: `Entrevistas (${entrevistas.length})`, head: ['Fecha', 'Detalle', 'Entrevistó'], rows: entrevistas.map((e) => [formatDate(e.date), textoRegistro(e, o.detalle), c.quien(entrevistadorDe(e))]), vacio: 'Sin entrevistas en el período.' });
  if (tiene('acuerdos')) secciones.push({ id: 'acuerdos', titulo: `Acuerdos (${acuerdos.visibles.length})`, head: ['Plazo', 'Acuerdo', 'Responsable', 'Estado'], rows: acuerdos.visibles.sort((a, b) => (s(a.due_date) || '9').localeCompare(s(b.due_date) || '9')).map((a) => filaAcuerdo(c, a)), vacio: 'Sin acuerdos.' });
  if (tiene('planes')) secciones.push({ id: 'planes', titulo: `Planes (${planes.visibles.length})`, head: ['Plan', 'Objetivo', 'Vigencia', 'Estado'], rows: planes.visibles.map((p) => filaPlan(p)), vacio: 'Sin planes.' });
  if (tiene('resultados')) secciones.push({ id: 'resultados', titulo: 'Resultados de evaluaciones', head: ['Evaluación', 'Momento', 'Resultado'], rows: resultadosDe(c, id), vacio: 'Sin resultados.' });
  if (tiene('documentos')) secciones.push({ id: 'documentos', titulo: `Documentos (${docs.visibles.length})`, head: ['Fecha', 'Tipo', 'Título'], rows: docs.visibles.sort(porFecha).map((e) => [formatDate(e.date), esActa(e) ? 'Acta o carta firmada' : tipoDocumento(e.kind), s(e.title) || s(e.file_name)]), vacio: 'Sin documentos.' });
  const r = reserva(o, fuera);
  return base(c, {
    titulo: 'Ficha del estudiante',
    subtitulo: `${nombreLista(st)} · ${s(course?.name)}`,
    derecha: o.periodo,
    cifras: [
      ['Asistencia real', pct(asis.real)],
      ['Promedio', fmtNota(notas.promedio)],
      ['Registros', String(otros.length)],
      ['Entrevistas', String(entrevistas.length)],
    ],
    secciones,
    ...r,
    firmas: firmasDe(c, s(st.course_id), '', st),
  });
}

const filaPlan = (p: Rec): Celda[] => {
  const d = leerPlan(p);
  return [nombrePlan(p), corto(d.objective, 240), [formatDate(d.desde), formatDate(d.hasta)].filter(Boolean).join(' al '), ESTADOS_PLAN.find((e) => e.value === d.status)?.label ?? ''];
};

/** Tabla de lo que no lleva nombres: curso, materia, tipo y cantidad. */
function soloCifras(c: Ctx, titulo: string, list: { curso: string; tema: Tema; tipo: string }[]): Seccion[] {
  if (!list.length) return [];
  const m = contar(list, (x) => JSON.stringify([x.curso, x.tema ? TEMA_LABEL[x.tema] : '', x.tipo]));
  const orden = new Map(c.f.courses.map((x, i) => [s(x.name), i]));
  const rows = m.map(([k, n]) => [...(JSON.parse(k) as string[]), n] as Celda[]).sort((a, b) => (orden.get(String(a[0])) ?? 999) - (orden.get(String(b[0])) ?? 999) || String(a[1]).localeCompare(String(b[1])) || Number(b[3]) - Number(a[3]));
  return [{ id: 'cifras', titulo, head: ['Curso', 'Materia', 'Tipo', 'Cantidad'], rows }];
}

function vida(c: Ctx): Informe {
  const { f, o } = c;
  const x = c.separa('student_events', f.events.filter((e) => c.ids.has(s(e.student_id)) && enPeriodo(e.date, o)));
  const list = x.visibles.sort(porFecha);
  const listables = list.filter((e) => !c.oculta(c.tema('student_events', e)));
  const cifras = list.filter((e) => c.oculta(c.tema('student_events', e)));
  const r = reserva(o, x);
  const head = ['Fecha', ...(c.uno ? [] : ['Estudiante']), 'Tipo', 'Detalle', 'Registró'];
  const fila = (e: Rec): Celda[] => [formatDate(e.date), ...(c.uno ? [] : [c.est(e.student_id)]), etiquetaEvento(e).label, textoRegistro(e, o.detalle), c.quien(e.author_id)];
  const st = c.uno ? c.lista[0] : undefined;
  return base(c, {
    titulo: c.uno ? 'Hoja de vida' : 'Registros del período',
    ...(st ? { subtitulo: `${nombreLista(st)} · ${c.curso(st.course_id)}`, derecha: o.periodo } : {}),
    cifras: [['Registros', String(list.length)], ...contar(list, (e) => etiquetaEvento(e).label).slice(0, 5).map(([k, n]): [string, string] => [k, String(n)])],
    secciones: [
      ...(c.uno ? [{ id: 'vida', titulo: 'Registros', head, rows: listables.map(fila), vacio: 'Sin registros en el período.' }] : c.cursos.flatMap((k) => {
        const l = listables.filter((e) => c.cursoEst(e.student_id) === s(k.name));
        return l.length ? [{ id: 'vida', curso: s(k.name), titulo: `${s(k.name)} (${l.length})`, head, rows: l.map(fila) }] : [];
      })),
      ...soloCifras(c, 'Convivencia, salud y PIE (sin nombres)', cifras.map((e) => ({ curso: c.cursoEst(e.student_id), tema: c.tema('student_events', e), tipo: etiquetaEvento(e).label }))),
    ],
    avisos: r.avisos,
    notas: [...(cifras.length ? [NOTA_TEMAS] : []), ...r.notas],
    firmas: firmasDe(c, st ? s(st.course_id) : o.cursos.length === 1 ? o.cursos[0]! : '', '', st),
  });
}

/* ───────── Curso ───────── */

function informeCurso(c: Ctx, course: Rec): Informe {
  const { f } = c;
  const list = c.porCurso(course);
  const ids = new Set(list.map((x) => x.id));
  const matricula = estudiantesDe([...f.todos.values()], course.id, f.year, f.activeYear);
  const d = datosDelCurso(course.id, { students: matricula, attendance: f.attendance, grades: f.grades, events: f.events, agreements: f.agreements, plans: f.plans, results: f.results }, f.year, f.hoy);
  const m = porEstudiante(f.attendance);
  const asisDe = new Map(list.map((x) => [x.id, resumen(m.get(x.id) ?? [], f.anio)]));
  const asis = resumenCurso([...asisDe.values()], f.anio);
  const decreto = aplicaDecreto(course);
  const sit = situaciones(list, f.grades, f.attendance, f.dias);
  const requieren = decreto ? list.filter((x) => sit.get(x.id)?.estado === 'requiere') : [];
  const salud = protegidas(estadisticas(f.events.filter((e) => ids.has(s(e.student_id))), f.courses));
  const secciones: Seccion[] = [
    { id: 'matricula', titulo: 'Matrícula', pares: [['Estudiantes', String(d.estudiantes.activos)], ['Ingresos desde abril', String(d.estudiantes.ingresos)], ['Retirados', String(d.estudiantes.retirados)], ['Profesor(a) jefe', c.quien(course.profesor_jefe_id) || 'Sin asignar']] },
    { id: 'asistencia', titulo: 'Asistencia', pares: [['Promedio real', pct(asis.real)], ['Con justificados', pct(asis.conJustificados)], ...(Object.keys(SITUACION) as (keyof typeof SITUACION)[]).map((k): [string, string] => [SITUACION[k].label, String(asis.porSituacion[k])])], head: ['Mes', 'Inasistencias', 'Justificadas', 'Atrasos'], rows: asis.meses.map((x) => [nombreMes(x.month), x.ausentes, x.justificados, x.atrasos]), vacio: 'Sin asistencia registrada.' },
    { id: 'rendimiento', titulo: 'Rendimiento', pares: [['Promedio del curso', fmt(d.notas.promedio)], ...d.notas.distribucion.map((x): [string, string] => [x.label, String(x.valor)]), ...(decreto ? ([['Requieren análisis (Decreto 67)', String(requieren.length)]] as [string, string][]) : [])], head: ['Asignatura', 'Promedio', 'Bajo 4,0'], rows: d.notas.asignaturas.map((a) => [a.nombre, fmt(a.promedio), a.bajo4]), vacio: 'Sin notas cargadas.' },
    { id: 'convivencia', titulo: 'Convivencia y registros', pares: [['Anotaciones positivas', String(d.registros.positivas)], ['Anotaciones negativas', String(d.registros.negativas)], ['Entrevistas', String(d.registros.entrevistas)], ['Cartas y suspensiones', String(d.registros.medidas)], ['Registros reservados', String(d.registros.reservados)], ['Acuerdos abiertos', `${d.acuerdos.abiertos} (${d.acuerdos.vencidos} vencidos)`]] },
    { id: 'apoyos', titulo: 'Apoyos', pares: [['Estudiantes PIE', String(d.estudiantes.pie)], ...d.planes.map((x): [string, string] => [x.label, String(x.valor)]), ...(d.planesReservados ? ([['Planes reservados', String(d.planesReservados)]] as [string, string][]) : []), ['Atenciones de enfermería', salud ? String(salud.total) : `menos de ${MINIMO_PERSONAS} estudiantes`]] },
    { id: 'resultados', titulo: 'Resultados', head: ['Evaluación', 'Logro', 'Por eje'], rows: d.resultados.map((r) => [r.titulo, `${r.logro} %`, r.ejes.map((e) => `${e.label} ${e.valor} %`).join(' · ')]), vacio: 'Sin resultados cargados.' },
  ];
  const notas = [NOTA_ASISTENCIA(f.anio)];
  if (c.o.nombrar) {
    const neg = new Map(contar(f.events.filter((e) => ids.has(s(e.student_id)) && !anulado(e) && nivelReserva('student_events', e, c.origen) === 'normal' && tipoDeEvento(e) === 'anotacion_neg'), (e) => s(e.student_id)));
    const rows = list.flatMap((x) => {
      const por = [asisDe.get(x.id)!.real < 85 ? `Asistencia ${pct(asisDe.get(x.id)!.real)}` : '', requieren.includes(x) ? 'Riesgo de repitencia' : '', (neg.get(x.id) ?? 0) >= 3 ? `${neg.get(x.id)} anotaciones negativas` : '', obj(x.flags).pie === true ? 'PIE' : ''].filter(Boolean);
      return por.length ? [[nombreLista(x), por.join(' · ')]] : [];
    });
    secciones.push({ id: 'seguimiento', titulo: `Estudiantes que requieren seguimiento (${rows.length})`, head: ['Estudiante', 'Motivo'], rows, vacio: 'Ninguno.' });
  } else notas.push('Informe en cifras: no nombra estudiantes.');
  return base(c, {
    titulo: 'Informe del curso',
    subtitulo: `${s(course.name)} · Año ${f.year}`,
    cifras: [['Estudiantes', String(d.estudiantes.activos)], ['Asistencia', pct(asis.real)], ['Promedio', fmt(d.notas.promedio)], ['Bajo 85 %', String([...asisDe.values()].filter((x) => x.real < 85).length)]],
    secciones,
    notas,
    firmas: firmasDe(c, course.id),
  });
}

const seccionesPorCurso = (c: Ctx, id: string, head: string[], filas: (l: Rec[], course: Rec) => Celda[][], titulo?: (course: Rec, n: number) => string): Seccion[] =>
  c.cursos.flatMap((course) => {
    const rows = filas(c.porCurso(course), course);
    return rows.length ? [{ id, curso: s(course.name), titulo: titulo ? titulo(course, rows.length) : `${s(course.name)} (${rows.length})`, head, rows }] : [];
  });

function nomina(c: Ctx): Informe {
  const extra = c.o.filtro === 'firma' ? ['Firma'] : c.o.filtro === 'marcas' ? ['', '', '', '', ''] : [];
  return base(c, {
    titulo: 'Nómina de estudiantes',
    cifras: [['Estudiantes', String(c.lista.length)], ['Cursos', String(c.cursos.length)]],
    secciones: seccionesPorCurso(c, 'nomina', ['N°', 'Estudiante', 'RUN', ...extra], (l) => l.map((x, i) => [i + 1, nombreLista(x), s(x.rut), ...extra.map(() => '')]), (k, n) => `${s(k.name)} (${n})${c.quien(k.profesor_jefe_id) ? ` · Profesor(a) jefe: ${c.quien(k.profesor_jefe_id)}` : ''}`),
  });
}

function asistencia(c: Ctx): Informe {
  const r = resumenAsistencia(c);
  const pasa = (x: Rec) => {
    const a = r.get(x.id)!;
    return c.o.filtro === 'todos' ? true : c.o.filtro === 'rescata' ? a.situacion === 'con_justificados' : c.o.filtro === 'riesgo' ? a.situacion !== 'cumple' : a.real < 85;
  };
  const todos = [...r.values()];
  const titulo = c.o.filtro === 'todos' ? 'Asistencia por estudiante' : c.o.filtro === 'riesgo' ? 'Asistencia bajo o cerca de 85 %' : c.o.filtro === 'rescata' ? 'Alcanzan 85 % con días justificados' : 'Asistencia bajo 85 %';
  return base(c, {
    titulo,
    cifras: [['Estudiantes revisados', String(todos.length)], ['Bajo 85 %', String(todos.filter((x) => x.real < 85).length)], ['Llegan con justificados', String(todos.filter((x) => x.situacion === 'con_justificados').length)], ['Cerca del límite', String(todos.filter((x) => x.situacion === 'riesgo').length)]],
    secciones: seccionesPorCurso(c, 'asistencia', ['N°', 'Estudiante', 'Inasist.', 'Justif.', 'Real', 'Con justif.', 'Puede faltar', 'Situación'], (l) =>
      l.filter(pasa).map((x, i) => {
        const a = r.get(x.id)!;
        return [i + 1, nombreLista(x), a.ausentes, a.justificados, pct(a.real), pct(a.conJustificados), Math.max(0, a.puedeFaltar), SITUACION[a.situacion].label];
      }),
    ),
    notas: [NOTA_ASISTENCIA(c.f.anio)],
  });
}

function asistenciaCursos(c: Ctx): Informe {
  const r = resumenAsistencia(c);
  const fila = (nombre: string, l: Resumen[]): Celda[] => {
    const x = resumenCurso(l, c.f.anio);
    return [nombre, l.length, pct(x.real), pct(x.conJustificados), l.filter((a) => a.real < 85).length, x.porSituacion.con_justificados, x.porSituacion.riesgo];
  };
  const todos = [...r.values()];
  return base(c, {
    titulo: 'Asistencia resumida por curso',
    cifras: [['Cursos', String(c.cursos.length)], ['Estudiantes', String(todos.length)], ['Asistencia real', todos.length ? pct(resumenCurso(todos, c.f.anio).real) : '—'], ['Bajo 85 %', String(todos.filter((x) => x.real < 85).length)]],
    secciones: [{ id: 'cursos', titulo: 'Cursos', head: ['Curso', 'Estudiantes', 'Real', 'Con justif.', 'Bajo 85 %', 'Llegan con justif.', 'Cerca del límite'], rows: c.cursos.flatMap((k) => (c.porCurso(k).length ? [fila(s(k.name), c.porCurso(k).map((x) => r.get(x.id)!))] : [])) }],
    notas: [NOTA_ASISTENCIA(c.f.anio)],
  });
}

function inasistenciasMes(c: Ctx): Informe {
  const r = resumenAsistencia(c);
  const meses = Array.from({ length: 10 }, (_, i) => `${c.f.year}-${String(i + 3).padStart(2, '0')}`);
  const total = (m: string) => [...r.values()].reduce((n, x) => n + (x.meses.find((y) => y.month === m)?.ausentes ?? 0), 0);
  return base(c, {
    titulo: 'Inasistencias por mes',
    cifras: [['Estudiantes', String(c.lista.length)], ['Inasistencias', String([...r.values()].reduce((n, x) => n + x.ausentes, 0))]],
    secciones: [
      ...(c.cursos.length > 1 ? [{ id: 'total', titulo: 'Total por mes', head: meses.map((m) => MESES_NOMBRE[Number(m.slice(5)) - 1]!), rows: [meses.map(total)] }] : []),
      ...seccionesPorCurso(c, 'meses', ['N°', 'Estudiante', ...meses.map((m) => MESES_NOMBRE[Number(m.slice(5)) - 1]!.slice(0, 3)), 'Total'], (l) =>
        l.map((x, i) => {
          const a = r.get(x.id)!;
          return [i + 1, nombreLista(x), ...meses.map((m) => a.meses.find((y) => y.month === m)?.ausentes || ''), a.ausentes];
        }),
      ),
    ],
    notas: ['Incluye las inasistencias justificadas.'],
  });
}

function rendimientoYRiesgo(c: Ctx): Informe {
  const cursos = c.cursos.filter(aplicaDecreto);
  const list = c.lista.filter((x) => cursos.some((k) => k.id === x.course_id));
  const sit = situaciones(list, c.f.grades, c.f.attendance, c.f.dias);
  const pasa = (x: Situacion) => (c.o.filtro === 'todos' ? true : c.o.filtro === 'rojas' ? x.reprobadas.length > 0 : x.estado === 'requiere');
  const todos = [...sit.values()];
  const bases = new Set(todos.map((x) => x.base).filter((b) => b !== 'sin_notas'));
  const sinDecreto = c.cursos.length - cursos.length;
  return base(c, {
    titulo: c.o.filtro === 'todos' ? 'Rendimiento por estudiante' : c.o.filtro === 'rojas' ? 'Estudiantes con asignaturas reprobadas' : 'Riesgo de repitencia',
    cifras: [['Estudiantes', String(todos.length)], ['Requieren análisis', String(todos.filter((x) => x.estado === 'requiere').length)], ['Por notas', String(todos.filter((x) => x.porNotas).length)], ['Por asistencia', String(todos.filter((x) => x.porAsistencia).length)]],
    secciones: cursos.flatMap((k) => {
      const l = c.porCurso(k).filter((x) => pasa(sit.get(x.id)!));
      return l.length
        ? [{ id: 'rendimiento', curso: s(k.name), titulo: `${s(k.name)} (${l.length})`, head: ['N°', 'Estudiante', 'Promedio', 'Reprobadas', 'Asistencia', 'Situación', 'Motivo'], rows: l.map((x, i): Celda[] => {
            const y = sit.get(x.id)!;
            return [i + 1, nombreLista(x), fmtNota(y.promedio), y.reprobadas.length, fmtPct(y.asistencia?.pct ?? null), ESTADO_LABEL[y.estado], y.motivos.join('; ')];
          }) }]
        : [];
    }),
    notas: [
      'Criterios: asistencia bajo 85 % y requisitos de promoción por calificaciones (Decreto 67/2018, art. 10). La repitencia la decide el consejo de promoción.',
      ...(bases.size ? [`Notas consideradas: ${[...bases].map((b) => BASE_NOTAS[b]).join('; ')}.`] : []),
      ...(sinDecreto ? [`No incluye ${nn(sinDecreto, 'curso', 'cursos')} de educación parvularia.`] : []),
    ],
  });
}

function registrosPorCurso(c: Ctx): Informe {
  const filas = resumenCursos(c.cursos, { students: c.lista, events: c.f.events, attendance: c.f.attendance, plans: c.f.plans, courseEvents: c.f.courseEvents }, { desde: c.o.desde, hasta: c.o.hasta });
  const suma = (k: (typeof COLUMNAS)[number]['id']) => filas.reduce((n, r) => n + r[k], 0);
  return base(c, {
    titulo: 'Registros por curso',
    cifras: [['Cursos', String(filas.length)], ['Registros', String(suma('registros'))], ['Entrevistas', String(suma('entrevistas'))], ['Inasistencias', String(suma('inasistencias'))]],
    secciones: [{ id: 'registros', titulo: 'Cursos', head: ['Curso', ...COLUMNAS.map((x) => x.label)], rows: [...filas.map((r) => [s(r.course.name), ...COLUMNAS.map((x) => (x.id === 'porEstudiante' ? coma(r[x.id]) : r[x.id]))]), ...(filas.length > 1 ? [['Total', ...COLUMNAS.map((x) => (x.id === 'porEstudiante' ? (suma('matricula') ? coma(Math.round((suma('registros') / suma('matricula')) * 10) / 10) : '') : suma(x.id)))]] : [])] }],
    notas: ['Los registros reservados se cuentan, sin mostrar su contenido.'],
  });
}

/* ───────── Seguimiento ───────── */

const temaEntrevista = (c: Ctx, x: FilaRegistro): Tema => c.tema(x.tipo === 'entrevista' ? 'student_events' : 'agreements', x.rec) || (x.estamento === 'pie' ? 'pie' : x.estamento === 'convivencia' || x.estamento === 'psicologia' ? 'convivencia' : '');

function entrevistas(c: Ctx): Informe {
  const { f, o } = c;
  const filas = filasRegistro(f.events, f.agreements, { users: f.users, courses: new Map(f.courses.map((x) => [x.id, x])) }, [o.desde, o.hasta]).filter((x) => c.ids.has(x.studentId));
  const hechas = filas.filter((x) => x.tipo === 'entrevista');
  const sev = c.separa('student_events', hechas.map((x) => x.rec));
  const sci = c.separa('agreements', filas.filter((x) => x.tipo === 'no_asistio').map((x) => x.rec));
  const ok = new Set([...sev.visibles, ...sci.visibles].map((x) => x.id));
  const visibles = filas.filter((x) => ok.has(x.id)).reverse();
  const listables = visibles.filter((x) => !c.oculta(temaEntrevista(c, x)));
  const cifras = visibles.filter((x) => c.oculta(temaEntrevista(c, x)));
  const r = reserva(o, junta([sev, sci]), 'entrevistas');
  const estudiantes = new Set(hechas.map((x) => x.studentId));
  return base(c, {
    titulo: 'Informe de entrevistas',
    cifras: [['Realizadas', String(hechas.length)], ['No asistió', String(filas.length - hechas.length)], ['Estudiantes entrevistados', String(estudiantes.size)], ['Cobertura', c.lista.length ? `${Math.round((estudiantes.size / c.lista.length) * 100)} %` : '—']],
    secciones: [
      { id: 'cobertura', titulo: 'Por curso', head: ['Curso', 'Matrícula', 'Realizadas', 'No asistió', 'Estudiantes', 'Cobertura'], rows: c.cursos.map((k) => {
        const l = c.porCurso(k);
        const e = hechas.filter((x) => c.cursoEst(x.studentId) === s(k.name));
        const n = new Set(e.map((x) => x.studentId)).size;
        return [s(k.name), l.length, e.length, filas.filter((x) => x.tipo === 'no_asistio' && c.cursoEst(x.studentId) === s(k.name)).length, n, l.length ? `${Math.round((n / l.length) * 100)} %` : '—'];
      }) },
      { id: 'estamento', titulo: 'Quién entrevista', head: ['Estamento', 'Entrevistas'], rows: contar(hechas, (x) => (x.reservada ? 'Reservadas' : estamentoLabel(x.estamento))) },
      { id: 'detalle', titulo: `Detalle (${listables.length})`, head: ['Fecha', 'Curso', 'Estudiante', 'Entrevistó', 'Motivo', 'Estado'], rows: listables.map((x) => [formatDate(x.date), c.cursoEst(x.studentId), c.est(x.studentId), c.quien(x.userId), corto(x.motivo, 120), x.tipo === 'entrevista' ? 'Realizada' : 'No asistió']), vacio: 'Sin entrevistas que se puedan detallar.' },
      ...soloCifras(c, 'Convivencia, salud y PIE (sin nombres)', cifras.map((x) => ({ curso: c.cursoEst(x.studentId), tema: temaEntrevista(c, x), tipo: x.tipo === 'entrevista' ? 'Entrevista' : 'No asistió' }))),
    ],
    avisos: r.avisos,
    notas: [...(cifras.length ? [NOTA_TEMAS] : []), ...r.notas],
  });
}

function acuerdos(c: Ctx): Informe {
  const { f, o } = c;
  const enCurso = new Set(o.cursos);
  const deAlcance = (a: Rec) => (a.scope_type === 'student' ? c.ids.has(s(a.scope_id)) : enCurso.has(s(a.course_id) || s(a.scope_id)));
  // El plazo manda; los que no tienen, entran siempre: siguen por cumplir.
  const todos = f.agreements.filter((a) => !esCita(a) && deAlcance(a) && (!s(a.due_date) || enPeriodo(a.due_date, o)));
  const grupo = (a: Rec) => grupoAcuerdo(a, f.hoy);
  const x = c.separa('agreements', todos.filter((a) => (o.filtro === 'todos' ? true : o.filtro === 'vencidos' ? grupo(a) === 'vencidos' : grupo(a) !== 'cerrados')));
  const list = x.visibles.sort((a, b) => (s(a.due_date) || '9').localeCompare(s(b.due_date) || '9'));
  const listables = list.filter((a) => !c.oculta(c.tema('agreements', a)));
  const cifras = list.filter((a) => c.oculta(c.tema('agreements', a)));
  const cursoA = (a: Rec) => (a.scope_type === 'student' ? c.cursoEst(a.scope_id) : c.curso(s(a.course_id) || s(a.scope_id)));
  const r = reserva(o, x, 'acuerdos');
  const vivos = todos.filter((a) => !anulado(a));
  return base(c, {
    titulo: 'Informe de acuerdos',
    cifras: [['Acuerdos', String(vivos.length)], ['Abiertos', String(vivos.filter((a) => grupo(a) !== 'cerrados').length)], ['Vencidos', String(vivos.filter((a) => grupo(a) === 'vencidos').length)], ['Cumplidos', String(vivos.filter((a) => a.status === 'cumplido').length)]],
    secciones: [
      { id: 'acuerdos', titulo: `Detalle (${listables.length})`, head: ['Plazo', 'Curso', 'Estudiante', 'Acuerdo', 'Responsable', 'Estado'], rows: listables.map((a) => {
        const [plazo, ...resto] = filaAcuerdo(c, a);
        return [plazo!, cursoA(a), a.scope_type === 'student' ? c.est(a.scope_id) : 'Del curso', ...resto];
      }), vacio: 'Sin acuerdos con este criterio.' },
      ...soloCifras(c, 'Convivencia, salud y PIE (sin nombres)', cifras.map((a) => ({ curso: cursoA(a), tema: c.tema('agreements', a), tipo: `Acuerdo ${estadoAcuerdo(c, a).toLowerCase()}` }))),
    ],
    avisos: r.avisos,
    notas: [...(cifras.length ? [NOTA_TEMAS] : []), ...r.notas],
  });
}

function planes(c: Ctx): Informe {
  const { f, o } = c;
  const enCurso = new Set(o.cursos);
  const todos = f.plans.filter((p) => !anulado(p) && (p.scope_type === 'course' ? enCurso.has(s(p.scope_id)) : estudiantesDeDoc(p).some((id) => c.ids.has(id))) && (o.filtro === 'todos' || p.restricted === true || leerPlan(p).status !== 'cerrado'));
  const x = c.separa('plans', todos);
  const cursoP = (p: Rec) => (p.scope_type === 'course' ? c.curso(p.scope_id) : c.cursoEst(estudiantesDeDoc(p).find((id) => c.ids.has(id))));
  const listables = x.visibles.filter((p) => !c.oculta(c.tema('plans', p)));
  // Un plan sensible igual cuenta en cifras: su tipo y su curso no identifican a nadie.
  const cifras = todos.filter((p) => !listables.includes(p));
  const orden = new Map(f.courses.map((k, i) => [s(k.name), i]));
  return base(c, {
    titulo: 'Informe de planes de apoyo',
    cifras: [['Planes', String(todos.length)], ...contar(todos, nombrePlan).slice(0, 4).map(([k, n]): [string, string] => [k, String(n)])],
    secciones: [
      { id: 'planes', titulo: `Detalle (${listables.length})`, head: ['Curso', 'Estudiante', 'Plan', 'Vigencia', 'Estado', 'Acciones cumplidas', 'Responsable'], rows: listables.map((p): Celda[] => {
        const d = leerPlan(p);
        const a = avance(d.actions);
        return [cursoP(p), p.scope_type === 'course' ? 'Del curso' : c.est(estudiantesDeDoc(p).find((id) => c.ids.has(id))), nombrePlan(p), [formatDate(d.desde), formatDate(d.hasta)].filter(Boolean).join(' al '), ESTADOS_PLAN.find((e) => e.value === d.status)?.label ?? '', a.total ? `${a.cumplidas} de ${a.total}` : '—', c.quien(d.responsible_id)];
      }).sort((a, b) => (orden.get(String(a[0])) ?? 999) - (orden.get(String(b[0])) ?? 999) || String(a[1]).localeCompare(String(b[1]), 'es')), vacio: 'Sin planes que se puedan detallar.' },
      ...soloCifras(c, 'Convivencia, PIE y reservados (sin nombres)', cifras.map((p) => ({ curso: cursoP(p), tema: p.restricted === true ? '' : c.tema('plans', p), tipo: nombrePlan(p) }))),
    ],
    avisos: reserva(o, x, 'planes').avisos,
    notas: cifras.length ? ['Los planes PIE, de convivencia y reservados van solo en cifras.'] : [],
  });
}

function pie(c: Ctx): Informe {
  const { f, o } = c;
  const datos = c.cursos.map((k) => ({ k, l: filasPie(c.porCurso(k), { plans: f.plans, evidences: f.evidences, events: f.events }, f.hoy, 0) })).filter((x) => x.l.length);
  const conPlan = (x: { planes: Rec[] }) => x.planes.length > 0;
  const todos = datos.flatMap((x) => x.l);
  return base(c, {
    titulo: 'Programa de Integración Escolar',
    cifras: [['Estudiantes con apoyo', String(todos.length)], ['Con marca PIE', String(todos.filter((x) => x.pie).length)], ['Con plan', String(todos.filter(conPlan).length)], ['Sin plan', String(todos.filter((x) => !conPlan(x)).length)]],
    secciones: [
      { id: 'cursos', titulo: 'Por curso', head: ['Curso', 'Con apoyo', 'Con marca PIE', 'Con plan', 'Atenciones', 'Documentos'], rows: datos.map(({ k, l }) => [s(k.name), l.length, l.filter((x) => x.pie).length, l.filter(conPlan).length, l.reduce((n, x) => n + x.atenciones.length, 0), l.reduce((n, x) => n + x.documentos.length, 0)]), vacio: 'Sin estudiantes con apoyo PIE.' },
      ...(o.nombrar ? datos.map(({ k, l }) => ({ id: 'pie', curso: s(k.name), titulo: `${s(k.name)} (${l.length})`, head: ['N°', 'Estudiante', 'Planes', 'Documentos', 'Atenciones', 'Última atención'], rows: l.map((x, i): Celda[] => [i + 1, nombreLista(x.student), x.planes.length, x.documentos.length, x.atenciones.length, formatDate(x.atenciones.map((a) => s(a.date)).sort().at(-1))]) })) : []),
    ],
    notas: o.nombrar ? [] : ['Informe en cifras: no nombra estudiantes.'],
  });
}

function suspensionesInforme(c: Ctx): Informe {
  const { f, o } = c;
  const x = c.separa('student_events', f.events.filter((e) => tipoDeEvento(e) === 'suspension' && c.ids.has(s(e.student_id)) && enPeriodo(e.date, o)));
  const list = x.visibles.sort(porFecha);
  const dias = (e: Rec) => {
    const [a, b] = [s(obj(e.details).fecha_inicio), s(obj(e.details).fecha_termino)];
    return a ? rangoDeClases(f.anio, f.suspensiones, s(e.course_id), a, b || a).habiles.length : 0;
  };
  const medida = (e: Rec) => s(obj(e.details).tipo_medida) || 'Suspensión de clases';
  const r = reserva(o, x, 'suspensiones');
  return base(c, {
    titulo: 'Informe de suspensiones',
    cifras: [['Medidas', String(list.length)], ['Estudiantes', String(new Set(list.map((e) => e.student_id)).size)], ['Días hábiles', String(list.reduce((n, e) => n + dias(e), 0))]],
    secciones: [
      { id: 'cursos', titulo: 'Por curso', head: ['Curso', 'Medidas', 'Estudiantes', 'Días hábiles'], rows: c.cursos.flatMap((k) => {
        const l = list.filter((e) => c.cursoEst(e.student_id) === s(k.name));
        return l.length ? [[s(k.name), l.length, new Set(l.map((e) => e.student_id)).size, l.reduce((n, e) => n + dias(e), 0)]] : [];
      }), vacio: 'Sin suspensiones en el período.' },
      ...(list.length ? [{ id: 'medidas', titulo: 'Por medida', head: ['Medida', 'Cantidad'], rows: contar(list, medida) as Celda[][] }] : []),
      ...(o.nombrar && list.length ? [{ id: 'detalle', titulo: 'Detalle', head: ['Fecha', 'Curso', 'Estudiante', 'Medida', 'Desde', 'Hasta', 'Días', 'Motivo'], rows: list.map((e): Celda[] => [formatDate(e.date), c.cursoEst(e.student_id), c.est(e.student_id), medida(e), formatDate(obj(e.details).fecha_inicio), formatDate(obj(e.details).fecha_termino), dias(e), textoRegistro(e, 'resumen')]) }] : []),
    ],
    avisos: r.avisos,
    notas: [...(o.nombrar ? [] : ['Informe en cifras: no nombra estudiantes.']), ...r.notas],
  });
}

function enfermeria(c: Ctx): Informe {
  const { f, o } = c;
  // Siempre la versión protegida: grupos de menos de cinco personas no se muestran, tampoco a quien puede ver el detalle.
  const x = protegidas(estadisticas(f.events.filter((e) => c.ids.has(s(e.student_id)) && enPeriodo(e.date, o)), c.cursos));
  const hojas = x ? filasEstadisticas('', x) : [];
  return base(c, {
    titulo: 'Atenciones de enfermería',
    cifras: x ? (hojas[0]!.rows.slice(1) as Celda[][]).map((r): [string, string] => [String(r[0]), String(r[1])]) : [],
    secciones: x
      ? hojas.slice(1).flatMap((h) => {
          // La hoja «Cursos» trae ciclo, nivel y curso separados por filas vacías.
          const grupos: Celda[][][] = [[]];
          for (const r of h.rows) r.length ? grupos.at(-1)!.push(r) : grupos.push([]);
          return grupos.filter((g) => g.length > 1).map((g): Seccion => ({ id: String(g[0]![0]).toLowerCase(), titulo: `Por ${String(g[0]![0]).toLowerCase()}`, head: g[0]!.map(String), rows: g.slice(1) }));
        })
      : [{ id: 'nada', titulo: 'Atenciones', vacio: `Hay menos de ${MINIMO_PERSONAS} estudiantes atendidos: no se muestran cifras para no identificarlos.` }],
    notas: [`Informe agregado: no nombra estudiantes y oculta los grupos de menos de ${MINIMO_PERSONAS} personas.`],
  });
}

/* ───────── Funcionarios ───────── */

/** Registros de una persona: los que escribió y las entrevistas que hizo aunque las cargara otra. */
export function registrosDe(userId: string, f: Pick<Fuentes, 'events' | 'courseEvents' | 'plans' | 'evidences'>) {
  return {
    events: f.events.filter((e) => e.restricted !== true && !anulado(e) && (e.author_id === userId || (tipoDeEvento(e) === 'entrevista' && entrevistadorDe(e) === userId))),
    courseEvents: f.courseEvents.filter((e) => e.author_id === userId && !anulado(e)),
    plans: f.plans.filter((p) => p.restricted !== true && !anulado(p) && (p.responsible_id === userId || p.author_id === userId || p.created_by === userId)),
    evidences: vigentes(f.evidences).filter((e) => e.restricted !== true && !anulado(e) && e.uploaded_by === userId),
  };
}

function funcionario(c: Ctx, userId: string): Informe {
  const { f, o } = c;
  const u = f.users.get(userId);
  const r = registrosDe(userId, f);
  const todosLosCursos = o.cursos.length === f.courses.length;
  const enCurso = (id: string) => (todosLosCursos ? true : o.cursos.includes(id));
  const ev = c.separa('student_events', r.events.filter((e) => enPeriodo(e.date, o) && enCurso(s(e.course_id))));
  const pl = c.separa('plans', r.plans.filter((p) => enPeriodo(p.desde || p.date, o) && enCurso(s(p.course_id) || s(p.scope_id))));
  const doc = c.separa('evidences', r.evidences.filter((e) => enPeriodo(e.date, o) && enCurso(s(e.course_id) || s(e.scope_id))));
  const cur = r.courseEvents.filter((e) => enPeriodo(e.date, o) && enCurso(s(e.course_id)));
  type Fila = { fecha: string; tipo: string; curso: string; estudiante: string; detalle: string };
  const est = (t: Tabla, x: Rec, id: unknown) => (c.oculta(c.tema(t, x)) ? { estudiante: '—', oculto: true } : { estudiante: s(id) ? c.est(id) : '', oculto: false });
  const filas: Fila[] = [
    ...ev.visibles.map((e) => {
      const n = est('student_events', e, e.student_id);
      return { fecha: s(e.date), tipo: etiquetaEvento(e).label, curso: c.curso(e.course_id), estudiante: n.estudiante, detalle: n.oculto ? '' : textoRegistro(e, o.detalle) };
    }),
    ...cur.map((e) => ({ fecha: s(e.date), tipo: kindLabel('course', s(e.kind)), curso: c.curso(e.course_id), estudiante: '', detalle: corto(s(e.title)) })),
    ...pl.visibles.map((p) => {
      const n = est('plans', p, p.scope_type === 'course' ? '' : p.scope_id);
      return { fecha: s(p.desde) || s(p.date), tipo: nombrePlan(p), curso: c.curso(p.course_id || p.scope_id), estudiante: n.estudiante, detalle: n.oculto ? '' : corto(s(p.objective)) };
    }),
    ...doc.visibles.map((e) => {
      const n = est('evidences', e, e.scope_type === 'student' ? e.scope_id : '');
      return { fecha: s(e.date), tipo: 'Documento', curso: c.curso(e.course_id || e.scope_id), estudiante: n.estudiante, detalle: n.oculto ? '' : s(e.title) || tipoDocumento(e.kind) };
    }),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const total = filas.length;
  const oculto = filas.some((x) => x.estudiante === '—');
  const res = reserva(o, junta([ev, pl, doc]));
  return base(c, {
    titulo: 'Historial del funcionario',
    subtitulo: [persona(u) || 'Funcionario', s(u?.cargo), todosLosCursos ? '' : o.alcance].filter(Boolean).join(' · '),
    derecha: o.periodo,
    cifras: [['Registros', String(total)], ['Entrevistas', String(ev.visibles.filter((e) => tipoDeEvento(e) === 'entrevista').length)], ['Estudiantes', String(new Set(ev.visibles.map((e) => s(e.student_id))).size)], ['Cursos', String(new Set(filas.map((x) => x.curso).filter(Boolean)).size)]],
    secciones: [
      { id: 'tipos', titulo: 'Por tipo', head: ['Tipo', 'Cantidad'], rows: contar(filas, (x) => x.tipo), vacio: 'Sin registros en el período.' },
      ...(total ? [{ id: 'cursos', titulo: 'Por curso', head: ['Curso', 'Cantidad'], rows: contar(filas, (x) => x.curso || 'Sin curso') as Celda[][] }, { id: 'detalle', titulo: 'Detalle', head: ['Fecha', 'Tipo', 'Curso', 'Estudiante', 'Detalle'], rows: filas.map((x): Celda[] => [formatDate(x.fecha), x.tipo, x.curso, x.estudiante, x.detalle]) }] : []),
    ],
    avisos: [...res.avisos, ...(userId === o.emisor.id ? [] : ['Los registros reservados de otras personas llegan sin autor: no se pueden atribuir ni contar aquí.'])],
    notas: [...(oculto ? [NOTA_TEMAS] : []), ...res.notas],
    firmas: firmasDe(c, '', userId),
  });
}

function logro(c: Ctx): Informe {
  const { f, o } = c;
  const filas = filasRegistro(f.events, f.agreements, { users: f.users, courses: new Map(f.courses.map((x) => [x.id, x])) }, [o.desde, o.hasta]);
  const metas = metasDe(f.config);
  const papel = conteosPapel(papelPorCurso(f.results, f.year).values());
  const s1 = o.hasta <= `${f.year}-07-31`;
  const s2 = o.desde >= `${f.year}-08-01`;
  const periodo = s1 ? 's1' : s2 ? 's2' : 'anio';
  const deCursos = new Set(c.cursos.map((k) => k.id));
  const otros = new Map<string, number>();
  for (const e of f.events) if (e.restricted !== true && !anulado(e) && deCursos.has(s(e.course_id)) && enPeriodo(e.date, o) && tipoDeEvento(e) !== 'entrevista') otros.set(s(e.author_id), (otros.get(s(e.author_id)) ?? 0) + 1);
  const ids = new Set([...Object.keys(metas), ...filas.filter((x) => deCursos.has(x.courseId)).map((x) => x.userId), ...otros.keys()].filter((id) => id && f.users.has(id)));
  const l = [...ids]
    .map((id) => {
      const m = metas[id];
      const a = m ? avanceMeta(id, m, { periodo, filas, papel, students: c.lista, courses: c.cursos, users: f.users }) : null;
      const suyas = filas.filter((x) => x.userId === id && deCursos.has(x.courseId));
      const e = suyas.filter((x) => x.tipo === 'entrevista');
      return { id, a, e: e.length, est: new Set(e.map((x) => x.studentId)).size, no: suyas.length - e.length, otros: otros.get(id) ?? 0 };
    })
    .filter((x) => (x.a?.estudiantes ?? 0) + x.e + x.no + x.otros > 0)
    .sort((a, b) => c.quien(a.id).localeCompare(c.quien(b.id), 'es'));
  const con = l.filter((x) => x.a && x.a.meta);
  const hechas = con.reduce((n, x) => n + x.a!.hechas, 0);
  const meta = con.reduce((n, x) => n + x.a!.meta, 0);
  return base(c, {
    titulo: 'Logro de entrevistas por funcionario',
    cifras: [['Funcionarios', String(l.length)], ['Con meta', String(con.length)], ['Logro general', meta ? `${Math.round((hechas / meta) * 100)} %` : '—'], ['Cumplen la meta', String(con.filter((x) => x.a!.pct >= 100).length)]],
    secciones: [{ id: 'logro', titulo: 'Funcionarios', head: ['Funcionario', 'Entrevistas', 'Estudiantes', 'No asistió', 'Meta', 'Logro', 'Otros registros'], rows: l.map((x) => [c.quien(x.id), x.e, x.est, x.no, x.a?.meta ? `${x.a.hechas} de ${x.a.meta}` : 'Sin meta', x.a?.meta ? `${x.a.pct} %` : '—', x.otros]), vacio: 'Sin registros en el período.' }],
    notas: ['La meta se define por semestre en Entrevistas › Metas; en el año se exige el doble. Lo reservado de otras personas llega sin autor y no se puede atribuir.'],
  });
}

/* ───────── Entrada única ───────── */

/** Un solo registro, para imprimirlo desde «Mis acciones» si su área no tiene impresión propia. */
export function informeRegistro(f: Fuentes, e: Rec, emisor: Opciones['emisor']): Informe {
  const reservado = e.restricted === true;
  const sensible = !reservado && nivelReserva('student_events', e, origenDe(f.events, f.courseEvents)) !== 'normal';
  const acuerdos = reservado ? [] : f.agreements.filter((a) => a.event_id === e.id && a.kind !== 'entrevista');
  return {
    titulo: reservado ? 'Registro reservado' : etiquetaEvento(e).label,
    subtitulo: [nombreLista(f.todos.get(s(e.student_id))), s(f.courses.find((c) => c.id === e.course_id)?.name)].filter(Boolean).join(' · '),
    derecha: formatDate(s(e.date)),
    cifras: [],
    secciones: [
      { id: 'registro', titulo: 'Registro', head: ['Campo', 'Detalle'], rows: reservado ? [] : filasEvento(e).map((x) => [x.label, x.value]), vacio: reservado ? 'Su contenido es reservado.' : 'Sin detalle.' },
      ...(acuerdos.length ? [{ id: 'acuerdos', titulo: 'Acuerdos', head: ['Plazo', 'Acuerdo', 'Responsable'], rows: acuerdos.map((a) => [s(a.due_date) ? formatDate(s(a.due_date)) : '', s(a.text), persona(f.users.get(s(a.responsible_id)))]) }] : []),
    ],
    notas: sensible ? ['Registro sensible: solo para quienes participan del caso.'] : [],
    avisos: sensible ? ['Es un registro sensible. No lo entregue a la familia ni a terceros sin confirmarlo con convivencia escolar o UTP.'] : [],
    firmas: [{ cargo: s(f.users.get(s(e.author_id))?.cargo) || 'Funcionario(a)', nombre: persona(f.users.get(s(e.author_id))) }],
    apaisado: false,
    interno: true,
  };
}

/** Uno o más documentos (uno por página) con las opciones elegidas. */
export function armarInforme(f: Fuentes, o: Opciones): Informe[] {
  // La entrega a la familia es siempre de un estudiante: un informe de curso es de uso interno.
  const d = defInforme(o.tipo)!;
  const opt: Opciones = { ...o, destino: d.familia && (o.estudianteId || o.tipo === 'ficha') ? o.destino : 'interno' };
  const c = preparar(f, opt);
  switch (o.tipo) {
    case 'ficha':
      return c.lista.slice().sort((a, b) => nombreLista(a).localeCompare(nombreLista(b), 'es')).map((x) => ficha(c, x));
    case 'vida':
      return [vida(c)];
    case 'curso':
      return c.cursos.map((k) => informeCurso(c, k));
    case 'nomina':
      return [nomina(c)];
    case 'asistencia':
      return [asistencia(c)];
    case 'asistencia_curso':
      return [asistenciaCursos(c)];
    case 'inasistencias_mes':
      return [inasistenciasMes(c)];
    case 'rendimiento':
      return [rendimientoYRiesgo(c)];
    case 'registros':
      return [registrosPorCurso(c)];
    case 'entrevistas':
      return [entrevistas(c)];
    case 'acuerdos':
      return [acuerdos(c)];
    case 'planes':
      return [planes(c)];
    case 'pie':
      return [pie(c)];
    case 'suspensiones':
      return [suspensionesInforme(c)];
    case 'enfermeria':
      return [enfermeria(c)];
    case 'logro':
      return [logro(c)];
    case 'funcionario': {
      if (o.personaId !== 'todos') return o.personaId ? [funcionario(c, o.personaId)] : [];
      const ids = [...f.users.values()].filter((u) => {
        const r = registrosDe(u.id, f);
        return [...r.events, ...r.courseEvents, ...r.plans, ...r.evidences].some((x) => enPeriodo(x.date || x.desde, o));
      });
      return ids.sort((a, b) => persona(a).localeCompare(persona(b), 'es')).map((u) => funcionario(c, u.id));
    }
  }
}

/* ───────── Excel ───────── */

const fueraDeExcel = new Set(['datos']);
/** Una hoja «Resumen» y otra por tabla; las tablas iguales de varios cursos o estudiantes van juntas. */
export function hojasInforme(list: Informe[]): Sheet[] {
  const varios = list.length > 1;
  const resumen: Celda[][] = [];
  const hojas = new Map<string, { name: string; rows: Celda[][] }>();
  for (const x of list) {
    resumen.push([x.titulo], [x.subtitulo, x.derecha], ...x.cifras.map(([k, v]): Celda[] => [k, v]));
    for (const y of x.secciones) {
      if (y.pares) resumen.push(...y.pares.map(([k, v]): Celda[] => [`${y.titulo}: ${k}`, v]));
      if (!y.head || !y.rows?.length || fueraDeExcel.has(y.id)) continue;
      const pre = [...(varios ? [x.subtitulo] : []), ...(y.curso ? [y.curso] : [])];
      const h = hojas.get(y.id) ?? { name: y.curso ? x.titulo : y.titulo.replace(/ \(\d+\)$/, ''), rows: [[...(varios ? ['Informe'] : []), ...(y.curso ? ['Curso'] : []), ...y.head]] };
      h.rows.push(...y.rows.map((r) => [...pre, ...r]));
      hojas.set(y.id, h);
    }
    resumen.push(...x.notas.map((n): Celda[] => [n]), []);
  }
  return [{ name: 'Resumen', rows: resumen }, ...hojas.values()];
}

export const nombreArchivo = (i: Informe, ext: string) =>
  `${`${i.titulo} ${i.subtitulo}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)}.${ext}`;
