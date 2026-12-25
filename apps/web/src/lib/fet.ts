/**
 * Intercambio con FET (programa libre de horarios): arma el `.fet` con las actividades y reglas del año y lee de vuelta
 * el resultado (`…_data_and_timetable.fet`). FET trabaja con «horas» iguales, así que el día se corta en tramos cortos
 * que calzan con todas las jornadas. Cada actividad lleva su unidad en `Comments` para reconocerla al volver.
 */
import { DIAS, actividadAplica, noDisponible } from './horarioDocente';
import { contiguous, periodsOf, piecesOf, reglasDocente, slotKey, unitRooms, type HorarioCtx, type NuevoBloque } from './horariosCurso';
import { fmtMin, jornadaOf, toMin, type PlanConfig, type Unit } from './mantenimiento';

/** Máximo de «horas» por día que admite FET. */
const MAX_HORAS = 72;
const MARCA = 'mch:';

export interface FetGrid {
  ini: number;
  fin: number;
  tramo: number;
  n: number;
  /** `false`: hay bloques que no calzan con los tramos y se redondean. */
  exacta: boolean;
}
/** Tramos que calzan con las jornadas de los cursos que tienen clases que ubicar (si no hay, con todas). */
export function fetGrid(plan: PlanConfig, units: Pick<Unit, 'cursos'>[]): FetGrid {
  const con = new Set(units.flatMap((u) => u.cursos));
  const usadas = new Set(plan.cursos.filter((c) => con.has(c.id)).map((c) => jornadaOf(plan, c.jornada)?.id));
  const mins = (usadas.size ? plan.jornadas.filter((j) => usadas.has(j.id)) : plan.jornadas).flatMap((j) => j.periodos.flatMap((p) => [toMin(p[0]), toMin(p[1])]));
  const ini = mins.length ? Math.min(...mins) : 480;
  const fin = mins.length ? Math.max(...mins) : 525;
  const sirve = (t: number) => Math.ceil((fin - ini) / t) <= MAX_HORAS;
  const exacto = [15, 10, 5].find((t) => sirve(t) && mins.every((m) => (m - ini) % t === 0));
  const tramo = exacto ?? 15;
  return { ini, fin, tramo, n: Math.max(1, Math.ceil((fin - ini) / tramo)), exacta: exacto !== undefined };
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const tag = (name: string, v: string | number | boolean) => `<${name}>${esc(String(v))}</${name}>`;
const box = (name: string, ...inner: string[]) => `<${name}>${inner.join('')}</${name}>`;
const regla = (name: string, peso: number, ...inner: string[]) => box(name, tag('Weight_Percentage', peso), ...inner, tag('Active', true), tag('Comments', ''));
const limpio = (v: string) => v.replace(/\s+/g, ' ').trim() || '—';

/** Nombres únicos para FET (los repetidos se numeran). */
function nombres<T>(items: T[], id: (x: T) => string, nombre: (x: T) => string): Map<string, string> {
  const used = new Set<string>();
  return new Map(
    items.map((x) => {
      const base = limpio(nombre(x));
      let out = base;
      for (let i = 2; used.has(out); i++) out = `${base} (${i})`;
      used.add(out);
      return [id(x), out];
    }),
  );
}

export function exportFet(ctx: HorarioCtx, institucion: string): { xml: string; actividades: number; avisos: string[] } {
  const { plan, fet } = ctx;
  const g = fetGrid(plan, ctx.units);
  const horas = Array.from({ length: g.n }, (_, k) => fmtMin(g.ini + k * g.tramo));
  const at = (min: number) => Math.round((min - g.ini) / g.tramo);
  const avisos = g.exacta ? [] : [`Hay bloques que no calzan con tramos de ${g.tramo} min: sus horas se redondean en FET.`];
  const docentes = nombres(ctx.teachers, (t) => t.id, (t) => ctx.codes.get(t.id) || String(t.nombre ?? t.id));
  const asignaturas = nombres(plan.asignaturas, (a) => a.id, (a) => a.nombre);
  const sedes = nombres(plan.sedes, (x) => x.id, (x) => x.nombre);
  // Un espacio para varios cursos a la vez se separa en cupos: en FET cada sala recibe una sola actividad.
  const cupos = plan.espacios.flatMap((e) => Array.from({ length: e.capacidad }, (_, k) => ({ id: e.id, sede: e.sede, clave: `${e.id}#${k}`, nombre: e.capacidad > 1 ? `${e.nombre} · cupo ${k + 1}` : e.nombre })));
  const salas = nombres(cupos, (c) => c.clave, (c) => c.nombre);
  const cursoBy = new Map(plan.cursos.map((c) => [c.id, c]));
  const conClases = plan.cursos.filter((c) => ctx.units.some((u) => u.cursos.includes(c.id)));

  const actividades: string[] = [];
  const tiempo: string[] = [];
  const espacio: string[] = [];
  const usados = new Map<string, Unit[]>();
  let id = 0;
  for (const u of ctx.units) {
    const cursos = u.cursos.filter((c) => cursoBy.has(c));
    const per = periodsOf(plan, cursoBy.get(cursos[0] ?? ''));
    if (!per.length) {
      avisos.push(`${u.etiqueta}: sin curso o sin jornada; no se exportó.`);
      continue;
    }
    for (const d of u.docentes) usados.set(d, [...(usados.get(d) ?? []), u]);
    const fijos = ctx.sessions.filter((s) => s.unidad === u.key && s.fijo && contiguous(per, s.p, s.len));
    const pendientes = u.horas - fijos.reduce((n, s) => n + s.len, 0);
    const piezas = [...fijos.map((s) => ({ len: s.len, fijo: s })), ...piecesOf(u, plan, pendientes).map((len) => ({ len, fijo: null }))];
    const dur = (p: number, len: number) => at(toMin(per[p + len - 1]![1])) - at(toMin(per[p]![0]));
    /** Inicios posibles: bloques seguidos, dentro de la jornada de todos sus cursos y fuera de los «sin clases». */
    const inicios = (len: number) => {
      const out: { dia: number; p: number }[] = [];
      for (let dia = 0; dia < 5; dia++)
        for (let p = 0; p + len <= per.length; p++) {
          if (!contiguous(per, p, len)) continue;
          const [a, b] = [toMin(per[p]![0]), toMin(per[p + len - 1]![1])];
          const cabe = cursos.every((c) => {
            const usa = periodsOf(plan, cursoBy.get(c)).map((x, k) => ({ k, ini: toMin(x[0]), fin: toMin(x[1]) })).filter((x) => x.ini < b && a < x.fin);
            return usa.length > 0 && usa[0]!.ini <= a && usa[usa.length - 1]!.fin >= b && !usa.some((x) => cursoBy.get(c)!.sin_clases.includes(slotKey(dia, x.k)));
          });
          if (cabe) out.push({ dia, p });
        }
      return out;
    };
    const grupo = piezas.length > 1 ? id + 1 : 0;
    const datos = piezas.map((x) => {
      const ini = x.fijo ? [{ dia: x.fijo.dia, p: x.fijo.p }] : inicios(x.len);
      const d = ini.length ? dur(ini[0]!.p, x.len) : Math.round((45 * x.len) / g.tramo);
      return { ...x, d, ini: ini.filter((y) => dur(y.p, x.len) === d) };
    });
    const total = datos.reduce((n, x) => n + x.d, 0);
    const ids: number[] = [];
    for (const x of datos) {
      ids.push(++id);
      actividades.push(box('Activity', ...u.docentes.filter((d) => docentes.has(d)).map((d) => tag('Teacher', docentes.get(d)!)), tag('Subject', asignaturas.get(String(u.miembros[0]!.asignatura)) ?? limpio(u.etiqueta)), ...cursos.map((c) => tag('Students', c)), tag('Duration', x.d), tag('Total_Duration', total), tag('Id', id), tag('Activity_Group_Id', grupo), tag('Active', true), tag('Comments', `${MARCA}${u.key}`)));
      const dh = (y: { dia: number; p: number }) => [DIAS[y.dia]!, horas[at(toMin(per[y.p]![0]))]!] as const;
      if (x.fijo) {
        const [dia, hora] = dh(x.ini[0]!);
        tiempo.push(regla('ConstraintActivityPreferredStartingTime', 100, tag('Activity_Id', id), tag('Preferred_Day', dia), tag('Preferred_Hour', hora), tag('Permanently_Locked', true)));
      } else if (x.ini.length) {
        tiempo.push(regla('ConstraintActivityPreferredStartingTimes', 100, tag('Activity_Id', id), tag('Number_of_Preferred_Starting_Times', x.ini.length), ...x.ini.map((y) => box('Preferred_Starting_Time', tag('Preferred_Starting_Day', dh(y)[0]), tag('Preferred_Starting_Hour', dh(y)[1])))));
      } else avisos.push(`${u.etiqueta} (${cursos.map((c) => cursoBy.get(c)!.nombre).join(', ')}): no hay bloques de la jornada donde quepa.`);
      const opciones = fet.salas ? unitRooms(u, plan) : [];
      const cuposDe = opciones.length === 1 ? cupos.filter((c) => c.id === opciones[0]).map((c) => salas.get(c.clave)!) : [];
      if (cuposDe.length === 1) espacio.push(regla('ConstraintActivityPreferredRoom', 100, tag('Activity_Id', id), tag('Room', cuposDe[0]!), tag('Permanently_Locked', false)));
      else if (cuposDe.length) espacio.push(regla('ConstraintActivityPreferredRooms', 100, tag('Activity_Id', id), tag('Number_of_Preferred_Rooms', cuposDe.length), ...cuposDe.map((r) => tag('Preferred_Room', r))));
    }
    if (ids.length > 1 && fet.repartir > 0) tiempo.push(regla('ConstraintMinDaysBetweenActivities', fet.repartir, tag('Consecutive_If_Same_Day', true), tag('Number_of_Activities', ids.length), ...ids.map((x) => tag('Activity_Id', x)), tag('MinDays', 1)));
  }

  const noDisp = (celdas: Set<string>) => [
    tag('Number_of_Not_Available_Times', celdas.size),
    ...[...celdas].map((c) => c.split('|').map(Number)).map(([d, k]) => box('Not_Available_Time', tag('Day', DIAS[d!]!), tag('Hour', horas[k!]!))),
  ];
  /** Tramos sin clases posibles para esos cursos (FET no cuenta los «no disponibles» como ventanas: así los recreos no cuentan). */
  const fuera = (cursos: string[], conSinClases: boolean) => {
    const out = new Set<string>();
    for (let d = 0; d < 5; d++) for (let k = 0; k < g.n; k++) out.add(`${d}|${k}`);
    for (const c of cursos)
      periodsOf(plan, cursoBy.get(c)).forEach((p, i) => {
        for (let d = 0; d < 5; d++) if (!conSinClases || !cursoBy.get(c)!.sin_clases.includes(slotKey(d, i))) for (let k = at(toMin(p[0])); k < at(toMin(p[1])); k++) out.delete(`${d}|${k}`);
      });
    return out;
  };
  for (const c of conClases) tiempo.push(regla('ConstraintStudentsSetNotAvailableTimes', 100, tag('Students', c.id), ...noDisp(fuera([c.id], true))));
  if (fet.cursos_sin_ventanas) tiempo.push(regla('ConstraintStudentsMaxGapsPerWeek', 100, tag('Max_Gaps', 0)));

  const porBloque = Math.max(1, Math.round(45 / g.tramo));
  const enUso = ctx.teachers.filter((t) => usados.has(t.id));
  for (const t of enUso) {
    const nombre = docentes.get(t.id)!;
    const r = reglasDocente(t);
    const ventanas = r.ventanas ?? fet.ventanas;
    const bloques = r.bloques_dia ?? fet.bloques_dia;
    if (ventanas !== null) tiempo.push(regla('ConstraintTeacherMaxGapsPerWeek', 100, tag('Teacher_Name', nombre), tag('Max_Gaps', ventanas * porBloque)));
    if (bloques !== null) tiempo.push(regla('ConstraintTeacherMaxHoursDaily', 100, tag('Teacher_Name', nombre), tag('Maximum_Hours_Daily', bloques * porBloque)));
    if (r.dias_max !== null) tiempo.push(regla('ConstraintTeacherMaxDaysPerWeek', 100, tag('Teacher_Name', nombre), tag('Max_Days_Per_Week', r.dias_max)));
    const na = fuera(usados.get(t.id)!.flatMap((u) => u.cursos).filter((c) => cursoBy.has(c)), false);
    const marcar = (dia: number, ini: string, fin: string) => {
      for (let k = 0; k < g.n; k++) if (g.ini + k * g.tramo < toMin(fin) && toMin(ini) < g.ini + (k + 1) * g.tramo) na.add(`${dia}|${k}`);
    };
    for (const x of noDisponible(t)) marcar(x.dia, x.ini, x.fin);
    for (const a of ctx.actividades) if (actividadAplica(a, t)) for (const d of a.dias) marcar(d, a.ini, a.fin);
    if (na.size) tiempo.push(regla('ConstraintTeacherNotAvailableTimes', 100, tag('Teacher', nombre), ...noDisp(na)));
    if (plan.sedes.length > 1 && fet.salas && fet.cambios_sede !== null) espacio.push(regla('ConstraintTeacherMaxBuildingChangesPerDay', 100, tag('Teacher', nombre), tag('Max_Building_Changes_Per_Day', fet.cambios_sede)));
  }

  const conSedes = plan.sedes.length > 1;
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<fet version="6.0.0">',
    tag('Institution_Name', institucion),
    tag('Comments', `Horarios ${plan.anio}`),
    box('Days_List', tag('Number_of_Days', 5), ...DIAS.map((d) => box('Day', tag('Name', d)))),
    box('Hours_List', tag('Number_of_Hours', g.n), ...horas.map((h) => box('Hour', tag('Name', h)))),
    box('Subjects_List', ...[...new Set([...asignaturas.values(), ...ctx.units.filter((u) => !asignaturas.has(String(u.miembros[0]!.asignatura))).map((u) => limpio(u.etiqueta))])].map((n) => box('Subject', tag('Name', n), tag('Comments', '')))),
    '<Activity_Tags_List></Activity_Tags_List>',
    box('Teachers_List', ...enUso.map((t) => box('Teacher', tag('Name', docentes.get(t.id)!), tag('Target_Number_of_Hours', 0), box('Qualified_Subjects'), tag('Comments', '')))),
    box('Students_List', ...conClases.map((c) => box('Year', tag('Name', c.id), tag('Number_of_Students', 0), tag('Comments', c.nombre)))),
    box('Activities_List', ...actividades),
    box('Buildings_List', ...(conSedes ? plan.sedes.map((x) => box('Building', tag('Name', sedes.get(x.id)!), tag('Comments', ''))) : [])),
    box('Rooms_List', ...cupos.map((c) => box('Room', tag('Name', salas.get(c.clave)!), tag('Building', conSedes ? (sedes.get(c.sede) ?? '') : ''), tag('Capacity', 30000), tag('Virtual', false), tag('Comments', '')))),
    box('Time_Constraints_List', regla('ConstraintBasicCompulsoryTime', 100), ...tiempo),
    box('Space_Constraints_List', regla('ConstraintBasicCompulsorySpace', 100), ...espacio),
    '</fet>',
  ].join('\n');
  return { xml, actividades: id, avisos };
}

const unesc = (v: string) => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const blocks = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => m[1]!);
const first = (xml: string, name: string) => unesc((blocks(xml, name)[0] ?? '').trim());

/** Lee el resultado de FET: la unidad de cada actividad y el inicio que FET le asignó. */
export function importFet(xml: string, ctx: Pick<HorarioCtx, 'plan' | 'units'>): { bloques: NuevoBloque[]; errores: string[] } {
  if (!/<fet[\s>]/.test(xml)) return { bloques: [], errores: ['El archivo no es de FET (.fet).'] };
  const acts = new Map(blocks(xml, 'Activity').filter((a) => first(a, 'Comments').startsWith(MARCA)).map((a) => [first(a, 'Id'), { unidad: first(a, 'Comments').slice(MARCA.length), dur: Number(first(a, 'Duration')) || 1 }]));
  if (!acts.size) return { bloques: [], errores: ['El archivo no tiene actividades exportadas desde la plataforma.'] };
  // Los tramos son los del archivo: la planificación puede haber cambiado desde que se exportó.
  const horas = blocks(blocks(xml, 'Hours_List')[0] ?? '', 'Hour').map((h) => toMin(first(h, 'Name')));
  const tramo = horas.length > 1 ? horas[1]! - horas[0]! : 0;
  if (tramo <= 0) return { bloques: [], errores: ['El archivo no trae las horas del día que exporta la plataforma.'] };
  const at = (hora: string) => Math.round((toMin(hora) - horas[0]!) / tramo);
  const unitBy = new Map(ctx.units.map((u) => [u.key, u]));
  const errores: string[] = [];
  const bloques: NuevoBloque[] = [];
  const vistas = new Set<string>();
  for (const c of blocks(xml, 'ConstraintActivityPreferredStartingTime')) {
    const id = first(c, 'Activity_Id');
    const act = acts.get(id);
    if (!act || vistas.has(id)) continue;
    vistas.add(id);
    const unit = unitBy.get(act.unidad);
    if (!unit) {
      errores.push(`Actividad ${id}: su asignación ya no existe en ${ctx.plan.anio}. Exporte de nuevo.`);
      continue;
    }
    const curso = ctx.plan.cursos.find((x) => x.id === unit.cursos[0]);
    const per = periodsOf(ctx.plan, curso);
    const dia = (DIAS as readonly string[]).indexOf(first(c, 'Preferred_Day'));
    const hora = first(c, 'Preferred_Hour');
    const p = per.findIndex((x) => at(x[0]) === at(hora));
    let len = 1;
    while (p >= 0 && contiguous(per, p, len + 1) && at(per[p + len - 1]![1]) - at(per[p]![0]) < act.dur) len++;
    if (dia < 0 || p < 0 || at(per[p + len - 1]![1]) - at(per[p]![0]) !== act.dur) errores.push(`${unit.etiqueta} (${curso?.nombre ?? 'sin curso'}): ${first(c, 'Preferred_Day')} ${hora} no calza con los bloques de su jornada.`);
    else bloques.push({ unidad: unit.key, dia, p, len });
  }
  const faltan = [...acts.keys()].filter((x) => !vistas.has(x)).length;
  if (faltan) errores.push(`${faltan} actividades no tienen hora en el archivo. Use el resultado de FET («…_data_and_timetable.fet»), no el archivo exportado.`);
  return { bloques, errores };
}
