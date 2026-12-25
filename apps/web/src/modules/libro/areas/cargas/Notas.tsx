/** Notas por asignatura (`grades`): lee, permite corregir columnas y estudiantes, y guarda con `admin.importBatch`. */
import { useMemo, useState } from 'react';
import { chunks } from '../../../../lib/csv';
import { leerNotas, nota, notasInvalidas, pendientesNotas, PERIODO_NOTA, registrosNotas, ROL_NOTA, type BloqueNotas, type RolNota } from '../../../../lib/libroCargas';
import { emparejar, nombreDe, type HojaLeida } from '../../../../lib/libroPlanillas';
import { estaActivo } from '../../../../lib/pasoCurso';
import { str, useApp, useTables } from '../../../../ui/context';
import { Select, Status, TextInput } from '../../../../ui/kit';
import { Entrada, Pagina, useNucleo } from './comun';

const LOTE = 200;

export function Notas() {
  const { info, call, sync, run, toast } = useApp();
  const n = useNucleo();
  const libro = useTables(['grades']);
  const [bloques, setBloques] = useState<BloqueNotas[] | null>(null);
  const [archivo, setArchivo] = useState('');
  const [busy, setBusy] = useState(false);
  const llave = (b: BloqueNotas) => [b.courseId, b.periodo, b.asignatura.toLowerCase()].join('|');
  const problemas = (b: BloqueNotas) => [...pendientesNotas(b), ...(bloques!.some((x) => x !== b && x.incluir && llave(x) === llave(b)) ? ['Otra hoja incluida tiene el mismo curso, período y asignatura'] : [])];
  const listos = (bloques ?? []).filter((b) => b.incluir && !problemas(b).length);
  const plan = useMemo(() => registrosNotas(listos, libro.data.grades ?? [], archivo), [listos, libro.data.grades, archivo]);
  const leer = (hojas: HojaLeida[], nombre: string) => {
    const l = hojas.flatMap((h) => leerNotas(h, n.courses, n.students, nombre) ?? []);
    if (!l.length) return 'No se encontraron notas. Se necesita una fila de títulos con el nombre o RUN y las notas en columnas.';
    setArchivo(nombre);
    setBloques(l);
  };
  const guardar = async () => {
    setBusy(true);
    const ok = await run(async () => {
      // Se vuelve a unir con lo último guardado, por si otra persona cargó notas mientras tanto.
      await sync.sync(['grades']);
      const { records } = registrosNotas(listos, sync.select('grades'), archivo);
      for (const lote of chunks(records, LOTE)) await call('API_LIBRO', 'admin.importBatch', { table: 'grades', records: lote, year: info.activeYear });
      await sync.sync(['grades']);
      return records.length;
    });
    setBusy(false);
    if (ok === undefined) return;
    toast(`Notas guardadas de ${ok} ${ok === 1 ? 'estudiante' : 'estudiantes'}.`, 'ok');
    setBloques(null);
  };
  return (
    <Pagina titulo="Notas por asignatura" sub={`Libro de ${info.activeYear}`} nucleo={n}>
      <Status loading={false} error={libro.error} onRetry={() => void libro.refresh()} />
      {!bloques ? (
        <Entrada ayuda="Una fila por estudiante, con cada asignatura en una columna; o una hoja por asignatura con sus notas parciales. También puede pegar el texto copiado del informe de calificaciones en PDF." onLeer={leer} listo={!n.loading || n.students.length > 0} />
      ) : (
        <>
          {bloques.map((b, i) => (
            <Hoja key={i} b={b} problemas={problemas(b)} n={n} set={(x) => setBloques(bloques.map((y, k) => (k === i ? x : y)))} />
          ))}
          <div className="res-pie car-resumen">
            <span>
              <b>{plan.nuevos}</b> estudiantes sin notas en ese período · <b>{plan.cambian}</b> ya tenían: se agregan o cambian solo las asignaturas del archivo
            </span>
            <span className="lib-rapidos">
              <button className="lib-btn" onClick={() => setBloques(null)}>
                Elegir otro archivo
              </button>
              <button className="lib-primary" disabled={busy || libro.loading || !plan.records.length} onClick={() => void guardar()}>
                {busy ? 'Guardando…' : `Guardar notas de ${plan.records.length}`}
              </button>
            </span>
          </div>
        </>
      )}
    </Pagina>
  );
}

function Hoja({ b, set, problemas, n }: { b: BloqueNotas; set: (b: BloqueNotas) => void; problemas: string[]; n: ReturnType<typeof useNucleo> }) {
  const [columnas, setColumnas] = useState(false);
  const sala = n.students.filter((s) => s.course_id === b.courseId && estaActivo(s)).sort((x, y) => nombreDe(x).localeCompare(nombreDe(y), 'es'));
  const usa = b.columnas.filter((c) => c.rol !== 'ignorar');
  const malas = notasInvalidas(b);
  const conAsignatura = usa.some((c) => c.rol === 'parcial' || c.rol === 'final');
  return (
    <section className="lib-card res-form" aria-label={b.hoja}>
      <div className="car-grupo">
        <label className="lib-check">
          <input type="checkbox" checked={b.incluir} onChange={(e) => set({ ...b, incluir: e.target.checked })} /> <b>{b.hoja}</b>
        </label>
        {problemas.length ? <span className="reg-tag err">{problemas.join(' · ')}</span> : <span className="reg-tag ok">Lista para guardar</span>}
      </div>
      <div className="res-campos">
        <Select label="Curso" value={b.courseId} onChange={(courseId) => set({ ...b, courseId, filas: b.filas.map((f) => { if (f.modo === 'manual') return f; const m = emparejar(f, n.students, courseId); return { ...f, student_id: m.id, modo: m.modo }; }) })} options={n.courses.map((c) => ({ value: c.id, label: str(c.name) }))} placeholder="Elija el curso" />
        <Select label="Período" value={b.periodo} onChange={(p) => set({ ...b, periodo: p as BloqueNotas['periodo'] })} options={Object.entries(PERIODO_NOTA).map(([value, label]) => ({ value, label }))} />
        {conAsignatura ? <TextInput label="Asignatura" value={b.asignatura} onChange={(asignatura) => set({ ...b, asignatura })} /> : null}
      </div>
      {malas ? <p className="alert warn">{malas} {malas === 1 ? 'celda no es una nota' : 'celdas no son notas'} de 1,0 a 7,0 y no se {malas === 1 ? 'guardará' : 'guardarán'}.</p> : null}
      <label className="lib-check">
        <input type="checkbox" checked={columnas} onChange={(e) => setColumnas(e.target.checked)} /> Cambiar el uso de las columnas
      </label>
      <div className="res-scroll alto">
        <table className="lib-t res-izq">
          <thead>
            <tr>
              <th>En el archivo</th>
              <th>Estudiante</th>
              {(columnas ? b.columnas : usa).map((c) => (
                <th key={c.i}>
                  {c.nombre}
                  {columnas ? (
                    <select aria-label={`Uso de ${c.nombre}`} value={c.rol} onChange={(e) => set({ ...b, columnas: b.columnas.map((x) => (x.i === c.i ? { ...x, rol: e.target.value as RolNota } : x)) })}>
                      {Object.entries(ROL_NOTA).map(([k, l]) => (
                        <option key={k} value={k}>
                          {l}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.filas.map((f, i) => {
              const elegido = n.students.find((s) => s.id === f.student_id);
              return (
                <tr key={i}>
                  <td>{f.nombre || f.run}</td>
                  <td>
                    <select aria-label={`Estudiante de ${f.nombre || f.run}`} value={f.student_id} onChange={(e) => set({ ...b, filas: b.filas.map((x, k) => (k === i ? { ...x, student_id: e.target.value, modo: 'manual' } : x)) })}>
                      <option value="">No cargar</option>
                      {elegido && !sala.includes(elegido) ? <option value={elegido.id}>{nombreDe(elegido)} (otro curso)</option> : null}
                      {sala.map((s) => (
                        <option key={s.id} value={s.id}>
                          {nombreDe(s)}
                        </option>
                      ))}
                    </select>
                    {f.modo === 'parecido' ? <span className="reg-tag warn">Revisar</span> : null}
                  </td>
                  {(columnas ? b.columnas : usa).map((c) => {
                    const v = str(f.celdas[c.i]);
                    return (
                      <td key={c.i} className={v.trim() && !nota(v) && c.rol !== 'ignorar' ? 'res-no' : ''}>
                        {c.rol === 'ignorar' ? <span className="muted">{v}</span> : nota(v).replace('.', ',') || v || '—'}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
