/** Profesores jefes: con quién se entrevistó cada uno y quién falta, sumando plataforma y papel. */
import { ChevronLeft, Download, FileUp, Pencil, Printer } from 'lucide-react';
import { useRef, useState } from 'react';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { formatDate } from '../../../../lib/dates';
import { buscarPorNombre, conteosPapel, ESTAMENTOS, hojaPapel, importarPapel, informeJefe, opPapel, sumaConteos, type Conteos, type Estamento, type HojaImportada } from '../../../../lib/libroEntrevistas';
import { nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { buildXlsx } from '../../../../lib/xlsx';
import { leerXlsx } from '../../../../lib/xlsxLeer';
import type { SessionUser } from '../../../../lib/session';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Empty, Modal, Table } from '../../../../ui/kit';
import { PrintDoc } from '../../../gestion/PrintDoc';
import { Barra, href, useDatos, veTodas, type Datos } from './datos';
import { useRegistro } from './Registro';

/** Igual que el servidor para `results`: `libro.course_events` y ser autor del conteo, o `libro.edit_fichas`. */
function editaPapel(u: SessionUser, course: Rec, prev: Rec | undefined): boolean {
  if (can(u, 'libro.edit_fichas')) return true;
  return can(u, 'libro.course_events') && course.profesor_jefe_id === u.id && (!prev || prev.author_id === u.id);
}
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const detalle = (c: Conteos) => ESTAMENTOS.filter((e) => e.id !== 'profesor_jefe' && c[e.id]).map((e) => `${e.label} ${c[e.id]}`).join(', ');
const sumar = (a: Conteos, b: Conteos): Conteos => Object.fromEntries(ESTAMENTOS.map((e) => [e.id, (a[e.id] ?? 0) + (b[e.id] ?? 0)]));

export function Jefes({ d, courseId }: { d: Datos; courseId: string }) {
  const { user } = useApp();
  const todas = veTodas(user);
  const { year, filas, recs, papel } = useRegistro(d, 'anio');
  const [importar, setImportar] = useState(false);
  const cursos = d.courses.filter((c) => todas || c.profesor_jefe_id === user.id);
  const course = courseId ? d.coursesById.get(courseId) : undefined;
  if (course) return <CursoJefe d={d} course={course} />;
  const informes = cursos.map((c) => ({ c, students: d.students.filter((s) => s.course_id === c.id) })).map(({ c, students }) => ({ c, students, i: informeJefe(students, filas, papel) }));

  const exportar = () =>
    downloadBytes(
      `profesores-jefes-${year}.xlsx`,
      buildXlsx([
        { name: 'Resumen', rows: [['Curso', 'Profesor(a) jefe', 'Estudiantes', 'Entrevistados', 'Faltan', 'Entrevistas'], ...informes.map(({ c, students, i }) => [str(c.name), d.persona(c.profesor_jefe_id), students.length, i.entrevistados, i.faltan.length, i.total])] },
        ...informes.map(({ c, i }) => ({ name: str(c.name), rows: [['Estudiante', 'Plataforma', 'Papel', 'Total profesor jefe', 'Otros profesionales', 'Detalle de otros', 'Última'], ...i.filas.map((f) => [nombreLista(f.student), f.plataforma.profesor_jefe ?? 0, f.papel.profesor_jefe ?? 0, f.jefe, f.otros, detalle(sumar(f.plataforma, f.papel)), f.ultima])] })),
      ]),
      XLSX_MIME,
    );
  return (
    <>
      <div className="lib-filtros filters">
        <span className="muted">Entrevistas de {year}, en la plataforma y en papel.</span>
        <button className="ghost" onClick={exportar} disabled={!informes.length}>
          <Download size={16} aria-hidden="true" /> Excel
        </button>
        <button className="ghost" onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" /> Imprimir
        </button>
        {can(user, 'libro.edit_fichas') || cursos.some((c) => editaPapel(user, c, recs.get(c.id))) ? (
          <button className="ghost" onClick={() => setImportar(true)}>
            <FileUp size={16} aria-hidden="true" /> Cargar conteo en papel
          </button>
        ) : null}
      </div>
      {cursos.length ? (
        <PrintDoc title="Profesores jefes: entrevistas del año" subtitle={`Año ${year}`} printOnlyHead>
          <section className="lib-card">
            <Table
              head={['Curso', 'Profesor(a) jefe', 'Avance', 'Entrevistados', 'Faltan', 'Entrevistas']}
              rows={informes.map(({ c, students, i }) => [
                <a href={href('jefes', c.id)}>{str(c.name)}</a>,
                d.persona(c.profesor_jefe_id) || <span className="muted">Sin asignar</span>,
                <Barra pct={pct(i.entrevistados, students.length)} />,
                i.entrevistados,
                i.faltan.length,
                i.total,
              ])}
            />
          </section>
        </PrintDoc>
      ) : (
        <Empty>No es profesor(a) jefe de ningún curso. Sus entrevistas están en Registro.</Empty>
      )}
      {importar ? <ImportarPapel d={d} courses={cursos.filter((c) => editaPapel(user, c, recs.get(c.id)))} onClose={() => setImportar(false)} /> : null}
    </>
  );
}

export function CursoJefe({ d, course, enFicha }: { d: Datos; course: Rec; enFicha?: boolean }) {
  const { user } = useApp();
  const { year, filas, recs, papel } = useRegistro(d, 'anio');
  const [editar, setEditar] = useState(false);
  const [soloFaltan, setSoloFaltan] = useState(false);
  const students = d.students.filter((s) => s.course_id === course.id);
  const i = informeJefe(students, filas, papel);
  const porConfirmar = i.filas.reduce((n, f) => n + f.porConfirmar, 0);
  const jefe = d.persona(course.profesor_jefe_id);
  const puede = editaPapel(user, course, recs.get(course.id));
  if (editar) return <EditarPapel d={d} course={course} students={students} onClose={() => setEditar(false)} />;
  return (
    <>
      <div className="lib-filtros filters">
        {enFicha ? null : (
          <a className="button-like ghost" href={href('jefes')}>
            <ChevronLeft size={16} aria-hidden="true" /> Todos los cursos
          </a>
        )}
        <label className="lib-check">
          <input type="checkbox" checked={soloFaltan} onChange={(e) => setSoloFaltan(e.target.checked)} /> Solo quienes faltan
        </label>
        {puede ? (
          <button className="ghost" onClick={() => setEditar(true)}>
            <Pencil size={16} aria-hidden="true" /> Editar conteo en papel
          </button>
        ) : null}
        <button className="ghost" onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" /> Imprimir
        </button>
      </div>
      <PrintDoc title={`Entrevistas del año · ${str(course.name)}`} subtitle={`Profesor(a) jefe: ${jefe || 'sin asignar'} · ${year}`} printOnlyHead>
        <section className="lib-card">
          <h2 className="lib-h2">
            {str(course.name)} · {jefe || 'sin profesor(a) jefe'}
          </h2>
          <Barra pct={pct(i.entrevistados, students.length)}>
            <span className="muted">
              {i.entrevistados} de {students.length} con entrevista del profesor(a) jefe · faltan {i.faltan.length}
            </span>
          </Barra>
          <Table
            head={['Estudiante', 'Plataforma', 'Papel', 'Total', 'Otros profesionales', 'Última']}
            empty={soloFaltan ? 'No falta nadie.' : 'Sin estudiantes.'}
            rows={i.filas
              .filter((f) => !soloFaltan || f.jefe === 0)
              .map((f) => [
                <a href={href('historial', f.student.id)}>{nombreLista(f.student)}</a>,
                f.plataforma.profesor_jefe ?? 0,
                f.papel.profesor_jefe ?? 0,
                f.jefe ? <strong>{f.jefe}</strong> : <span className="error-text">Falta</span>,
                <span>
                  {f.otros || '—'}
                  <span className="muted small block">{[detalle(sumar(f.plataforma, f.papel)), f.noAsistio ? `no asistió a ${f.noAsistio}` : ''].filter(Boolean).join(' · ')}</span>
                </span>,
                formatDate(f.ultima),
              ])}
          />
          {porConfirmar ? <p className="muted small">{porConfirmar === 1 ? 'Hay 1 entrevista reservada de un docente' : `Hay ${porConfirmar} entrevistas reservadas de docentes`} cuyo autor no puede ver; se cuentan en «Otros».</p> : null}
        </section>
      </PrintDoc>
    </>
  );
}

const aNumero = (v: string) => Math.min(99, Math.max(0, Math.floor(Number(v)) || 0));

function TablaConteos({ filas, onChange }: { filas: { id: string; nombre: string; conteos: Conteos }[]; onChange: (id: string, e: Estamento, n: number) => void }) {
  return (
    <div className="table-wrap">
      <table className="ent-conteos">
        <thead>
          <tr>
            <th>Estudiante</th>
            {ESTAMENTOS.map((e) => (
              <th key={e.id}>{e.label}</th>
            ))}
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.id}>
              <td>{f.nombre}</td>
              {ESTAMENTOS.map((e) => (
                <td key={e.id}>
                  <input type="number" min={0} max={99} inputMode="numeric" aria-label={`${e.label}, ${f.nombre}`} value={f.conteos[e.id] || ''} onChange={(x) => onChange(f.id, e.id, aNumero(x.target.value))} />
                </td>
              ))}
              <td>{sumaConteos(f.conteos)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EditarPapel({ d, course, students, onClose }: { d: Datos; course: Rec; students: Rec[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const { year, recs } = useRegistro(d, 'anio');
  const prev = recs.get(course.id);
  const [c, setC] = useState(() => conteosPapel(prev ? [prev] : []));
  const [busy, setBusy] = useState(false);
  const guardar = async () => {
    setBusy(true);
    try {
      const filas = [...c].map(([student_id, conteos]) => ({ student_id, conteos }));
      if (await run(() => sync.mutate([opPapel(prev, course.id, year, filas, 'manual')]), 'Conteo guardado.')) onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="lib-card">
      <h2 className="lib-h2">Entrevistas en papel · {str(course.name)}</h2>
      <p className="muted small">Cuántas entrevistas hubo en {year} que no están en la plataforma y con quién fueron.</p>
      <TablaConteos filas={students.map((s) => ({ id: s.id, nombre: nombreLista(s), conteos: c.get(s.id) ?? {} }))} onChange={(id, e, n) => setC((m) => new Map(m).set(id, { ...m.get(id), [e]: n }))} />
      <div className="row end">
        <button className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button disabled={busy} onClick={() => void guardar()}>
          Guardar conteo
        </button>
      </div>
    </section>
  );
}

/** Carga desde Excel: se revisa cada hoja, se corrigen los nombres y recién entonces se guarda. */
function ImportarPapel({ d, courses, onClose }: { d: Datos; courses: Rec[]; onClose: () => void }) {
  const { sync, run, toast } = useApp();
  const { year, recs, papel } = useRegistro(d, 'anio');
  const input = useRef<HTMLInputElement>(null);
  const [hojas, setHojas] = useState<HojaImportada[] | null>(null);
  const [archivo, setArchivo] = useState('');
  const [busy, setBusy] = useState(false);
  const delCurso = (id: string) => d.students.filter((s) => s.course_id === id);
  const leer = async (f: File) => {
    try {
      const out = importarPapel(await leerXlsx(new Uint8Array(await f.arrayBuffer())), courses, d.students);
      if (!out.length) return toast('No se encontró una lista con la columna «Nombre».', 'error');
      setArchivo(f.name);
      setHojas(out);
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : 'No se pudo leer el archivo.', 'error');
    } finally {
      if (input.current) input.current.value = '';
    }
  };
  const plantilla = () => downloadBytes(`conteo-entrevistas-${year}.xlsx`, buildXlsx(courses.map((c) => ({ name: str(c.name), rows: hojaPapel(delCurso(c.id), papel) }))), XLSX_MIME);
  const editar = (h: number, cambio: Partial<HojaImportada>) => setHojas((l) => l!.map((x, j) => (j === h ? { ...x, ...cambio } : x)));
  const cambiarCurso = (h: number, courseId: string) => {
    const lista = delCurso(courseId);
    editar(h, { courseId, filas: hojas![h]!.filas.map((f) => ({ ...f, studentId: buscarPorNombre(f.nombre, lista) })) });
  };
  const usables = (hojas ?? []).filter((h) => h.courseId);
  const repetidos = usables.length !== new Set(usables.map((h) => h.courseId)).size;
  const sinNombre = usables.reduce((n, h) => n + h.filas.filter((f) => !f.studentId && sumaConteos(f.conteos)).length, 0);
  const guardar = async () => {
    setBusy(true);
    try {
      const ops = usables.map((h) => {
        // Dos filas del mismo estudiante se suman.
        const m = new Map<string, Conteos>();
        for (const f of h.filas) if (f.studentId) m.set(f.studentId, sumar(m.get(f.studentId) ?? {}, f.conteos));
        return opPapel(recs.get(h.courseId), h.courseId, year, [...m].map(([student_id, conteos]) => ({ student_id, conteos })), 'excel');
      });
      if (await run(() => sync.mutate(ops), ops.length === 1 ? 'Conteo de 1 curso guardado.' : `Conteo de ${ops.length} cursos guardado.`)) onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Cargar conteo en papel" onClose={onClose} wide>
      <p>Un curso por hoja. Sirve la plantilla de aquí o la planilla con «Nombre», «Entrevistas realizadas» y «Observaciones» (por ejemplo, 2=p.jefe). Lo que guarde reemplaza el conteo anterior de ese curso.</p>
      <div className="row wrap">
        <button className="ghost" onClick={plantilla}>
          <Download size={16} aria-hidden="true" /> Descargar plantilla
        </button>
        <label className="ent-archivo">
          <span>Archivo Excel (.xlsx)</span>
          <input ref={input} type="file" accept=".xlsx" onChange={(e) => e.target.files?.[0] && void leer(e.target.files[0])} />
        </label>
      </div>
      {hojas ? (
        <>
          <h3>Vista previa · {archivo}</h3>
          {hojas.map((h, i) => (
            <details key={i} className="ent-bloque" open={hojas.length < 3}>
              <summary>
                {h.hoja} <span className="lib-pill">{h.filas.length}</span> {h.courseId ? '' : <span className="error-text">Falta elegir el curso</span>}
              </summary>
              <select aria-label={`Curso de la hoja ${h.hoja}`} value={h.courseId} onChange={(e) => cambiarCurso(i, e.target.value)}>
                <option value="">No cargar esta hoja</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {str(c.name)}
                  </option>
                ))}
              </select>
              <Table
                head={['En el archivo', 'Estudiante', 'Conteo']}
                rows={h.filas.map((f, j) => [
                  f.nombre,
                  <select aria-label={`Estudiante de la fila ${f.nombre}`} className={f.studentId ? '' : 'ent-falta'} value={f.studentId} onChange={(e) => editar(i, { filas: h.filas.map((x, k) => (k === j ? { ...x, studentId: e.target.value } : x)) })}>
                    <option value="">No cargar</option>
                    {delCurso(h.courseId).map((s) => (
                      <option key={s.id} value={s.id}>
                        {nombreLista(s)}
                      </option>
                    ))}
                  </select>,
                  <span>
                    {[f.conteos.profesor_jefe ? `Profesor jefe ${f.conteos.profesor_jefe}` : '', detalle(f.conteos)].filter(Boolean).join(', ') || '0'}
                    {f.aviso ? <span className="small block ent-aviso-fila">{f.aviso}</span> : null}
                  </span>,
                ])}
              />
            </details>
          ))}
          {repetidos ? <p className="alert error">Hay dos hojas para el mismo curso.</p> : null}
          {sinNombre ? <p className="alert warn">{sinNombre === 1 ? '1 fila con entrevistas no tiene estudiante y no se cargará.' : `${sinNombre} filas con entrevistas no tienen estudiante y no se cargarán.`}</p> : null}
          <div className="row end">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button disabled={busy || !usables.length || repetidos} onClick={() => void guardar()}>
              Guardar {usables.length === 1 ? '1 curso' : `${usables.length} cursos`}
            </button>
          </div>
        </>
      ) : null}
    </Modal>
  );
}

/** Pestaña «Entrevistas» de la ficha del curso. */
export default function PestanaCurso({ course }: { course: Rec; students: Rec[] }) {
  const d = useDatos();
  return <CursoJefe d={d} course={course} enFicha />;
}
