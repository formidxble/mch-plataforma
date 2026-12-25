/**
 * Revisión de un resultado antes de guardarlo: el mismo editor sirve para una planilla leída, para ingresar a mano y para
 * corregir lo guardado. Nada se guarda aquí; quien lo usa recibe el bloque corregido.
 */
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { nombreDe } from '../../../../lib/libroPlanillas';
import { armarResultado, ASIGNATURAS_DIA, CALIDAD, categoriaLectora, ejesDe, filasDelCurso, periodoLabel, periodosDe, reemparejar, ROLES, VELOCIDAD, type Bloque, type FilaLeida, type Periodo, type Rol } from '../../../../lib/libroResultados';
import type { Rec } from '../../../../lib/sync';
import { str } from '../../../../ui/context';
import { Select, TextInput } from '../../../../ui/kit';
import { delCurso, Logro, type Datos } from './comun';

const MODO: Record<string, [string, string]> = { run: ['ok', 'Por RUN'], nombre: ['ok', 'Por nombre'], parecido: ['warn', 'Revisar'], manual: ['', 'A mano'], '': ['warn', 'Sin ficha'] };

export function Editor({ b, set, d, fijo }: { b: Bloque; set: (b: Bloque) => void; d: Datos; /** Al corregir uno guardado no cambia de curso ni período. */ fijo?: boolean }) {
  const [valores, setValores] = useState(b.hoja === '');
  const cursos = d.courses.map((c) => ({ value: c.id, label: str(c.name) }));
  const delaSala = delCurso(d, b.courseId);
  const cambiarCurso = (courseId: string) => {
    const n = { ...b, courseId };
    set(b.hoja === '' && b.tipo === 'lector' ? { ...n, filas: filasDelCurso(delCurso(d, courseId), b.columnas.length) } : { ...n, filas: reemparejar(n, { courses: d.courses, students: d.students }) });
  };
  const fila = (i: number, patch: Partial<FilaLeida>) => set({ ...b, filas: b.filas.map((f, k) => (k === i ? { ...f, ...patch } : f)) });
  const celda = (i: number, c: number, v: string) => fila(i, { celdas: Object.assign(b.filas[i]!.celdas.slice(), { [c]: v }) });
  const roles = b.tipo === 'condiciones' ? [] : ROLES[b.tipo];
  const visibles = b.columnas.filter((c) => !['run', 'dv', 'nombre', 'ignorar'].includes(c.rol));
  const conDetalle = b.tipo !== 'prebasica';
  const calculados = b.tipo === 'dia' && visibles.some((c) => c.rol === 'indicador') ? ejesDe({ id: '', rev: 0, ...armarResultado(b) }) : [];

  return (
    <div className="res-editor">
      <div className="res-campos">
        <Select label="Curso" value={b.courseId} onChange={cambiarCurso} options={fijo ? cursos.filter((c) => c.value === b.courseId) : cursos} placeholder="Elija el curso" />
        {b.tipo === 'dia' ? <Select label="Asignatura" value={b.asignatura} onChange={(asignatura) => set({ ...b, asignatura })} options={[...new Set([...ASIGNATURAS_DIA, b.asignatura].filter(Boolean))].map((a) => ({ value: a, label: a }))} placeholder="Elija la asignatura" /> : null}
        <Select label="Período" value={b.periodo} onChange={(p) => set({ ...b, periodo: p as Periodo })} options={periodosDe(b.tipo).map((p) => ({ value: p, label: periodoLabel(b.tipo, p) }))} />
        <TextInput label="Fecha (opcional)" type="date" value={b.fecha} onChange={(fecha) => set({ ...b, fecha })} />
        {b.tipo === 'condiciones' ? <TextInput label="Estudiantes que respondieron" type="number" value={String(b.respuestas || '')} onChange={(v) => set({ ...b, respuestas: Math.max(0, Number(v) || 0) })} /> : null}
      </div>

      {conDetalle && b.columnas.length && b.hoja !== '' ? (
        <details className="res-det">
          <summary>Columnas del archivo ({visibles.length} en uso)</summary>
          <div className="res-scroll">
            <table className="lib-t res-izq">
              <thead>
                <tr>
                  <th>Columna</th>
                  <th>Se usa como</th>
                  {b.tipo === 'dia' ? <th>Eje</th> : null}
                </tr>
              </thead>
              <tbody>
                {b.columnas.map((c, i) => {
                  const cambia = (patch: Partial<typeof c>) => set({ ...b, columnas: b.columnas.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
                  return (
                    <tr key={c.i}>
                      <td>{c.nombre || `Columna ${c.i + 1}`}</td>
                      <td>
                        <select aria-label={`Uso de ${c.nombre || `columna ${c.i + 1}`}`} value={c.rol} onChange={(e) => cambia({ rol: e.target.value as Rol })}>
                          {(c.rol === 'dv' ? [{ id: 'dv', label: 'Dígito verificador' }, ...roles] : roles).map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      {b.tipo === 'dia' ? <td>{c.rol === 'indicador' ? <input aria-label={`Eje de ${c.nombre}`} value={c.eje} onChange={(e) => cambia({ eje: e.target.value })} /> : null}</td> : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}

      {calculados.length ? (
        <div className="res-calc" aria-label="Porcentaje por eje">
          {calculados.map((e) => (
            <span key={e.nombre}>
              {e.nombre} <Logro n={e.logro} tipo={b.tipo} />
            </span>
          ))}
        </div>
      ) : null}

      {(b.tipo === 'dia' && !calculados.length) || b.tipo === 'condiciones' ? <Ejes b={b} set={set} /> : null}
      {b.tipo === 'condiciones' ? <Preguntas b={b} set={set} /> : null}

      {b.tipo === 'dia' && !b.filas.length && b.courseId ? (
        <button className="lib-btn sm" onClick={() => set({ ...b, columnas: [{ i: 0, nombre: 'Nivel de logro', rol: 'nivel', eje: '' }], filas: filasDelCurso(delaSala, 1) })}>
          Agregar nivel de logro por estudiante
        </button>
      ) : null}

      {b.filas.length ? (
        <>
          <div className="res-barra">
            <b>
              {b.filas.length} estudiantes · {b.filas.filter((f) => !f.student_id).length} sin ficha
            </b>
            {conDetalle && b.hoja !== '' ? (
              <label className="lib-check">
                <input type="checkbox" checked={valores} onChange={(e) => setValores(e.target.checked)} /> Corregir valores
              </label>
            ) : null}
          </div>
          <div className="res-scroll alto">
            <table className="lib-t res-izq">
              <thead>
                <tr>
                  {b.hoja !== '' ? <th>En el archivo</th> : null}
                  <th>Estudiante</th>
                  {conDetalle ? visibles.map((c) => <th key={c.i}>{c.nombre}</th>) : <th>Niveles</th>}
                </tr>
              </thead>
              <tbody>
                {b.filas.map((f, i) => (
                  <tr key={i}>
                    {b.hoja !== '' ? (
                      <td>
                        {f.nombre || f.run} <span className={`reg-tag ${MODO[f.modo]![0]}`}>{MODO[f.modo]![1]}</span>
                      </td>
                    ) : null}
                    <td>{b.hoja === '' && f.student_id ? f.nombre : <ElegirEstudiante f={f} sala={delaSala} d={d} onChange={(student_id) => fila(i, { student_id, modo: 'manual' })} />}</td>
                    {conDetalle ? visibles.map((c) => <td key={c.i}>{valores ? <Celda rol={c.rol} nombre={`${c.nombre} de ${f.nombre}`} v={f.celdas[c.i]} onChange={(v) => celda(i, c.i, v)} /> : str(f.celdas[c.i])}</td>) : <td>{f.celdas.filter((x) => str(x).trim()).length} objetivos</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}

function ElegirEstudiante({ f, sala, d, onChange }: { f: FilaLeida; sala: Rec[]; d: Datos; onChange: (id: string) => void }) {
  const fuera = f.student_id && !sala.some((s) => s.id === f.student_id) ? d.porId.get(f.student_id) : undefined;
  return (
    <select aria-label={`Estudiante de ${f.nombre || f.run}`} value={f.student_id} onChange={(e) => onChange(e.target.value)}>
      <option value="">Sin ficha: guardar con el nombre del archivo</option>
      {fuera ? <option value={fuera.id}>{nombreDe(fuera)} (otro curso)</option> : null}
      {sala.map((s) => (
        <option key={s.id} value={s.id}>
          {nombreDe(s)}
        </option>
      ))}
    </select>
  );
}

function Celda({ rol, nombre, v, onChange }: { rol: Rol; nombre: string; v: unknown; onChange: (v: string) => void }) {
  if (rol === 'calidad' || rol === 'velocidad') {
    const val = categoriaLectora(rol, v);
    const base = rol === 'calidad' ? CALIDAD : VELOCIDAD;
    return (
      <select aria-label={nombre} value={val} onChange={(e) => onChange(e.target.value)}>
        <option value="">Sin dato</option>
        {[...new Set([...base, ...(val ? [val] : [])])].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    );
  }
  return <input aria-label={nombre} className={rol === 'ppm' || rol === 'indicador' ? 'corto' : ''} inputMode={rol === 'ppm' ? 'numeric' : undefined} value={str(v)} onChange={(e) => onChange(e.target.value)} />;
}

const num = (v: string) => (v === '' ? 0 : Number(v.replace(',', '.')));

function Ejes({ b, set }: { b: Bloque; set: (b: Bloque) => void }) {
  const cambia = (i: number, patch: Partial<Bloque['ejes'][number]>) => set({ ...b, ejes: b.ejes.map((e, k) => (k === i ? { ...e, ...patch } : e)) });
  return (
    <fieldset className="res-lista">
      <legend>{b.tipo === 'condiciones' ? 'Dimensiones y % favorable' : 'Ejes y % de logro'}</legend>
      {b.ejes.map((e, i) => (
        <div key={i}>
          <input aria-label={`Nombre ${i + 1}`} placeholder={b.tipo === 'condiciones' ? 'Dimensión' : 'Eje'} value={e.nombre} onChange={(x) => cambia(i, { nombre: x.target.value })} />
          <input aria-label={`Porcentaje ${i + 1}`} type="number" min={0} max={100} step="0.1" value={String(e.logro)} onChange={(x) => cambia(i, { logro: num(x.target.value) })} />
          <button className="icon" aria-label={`Quitar ${e.nombre || i + 1}`} onClick={() => set({ ...b, ejes: b.ejes.filter((_, k) => k !== i) })}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      ))}
      <button className="lib-btn sm" onClick={() => set({ ...b, ejes: [...b.ejes, { nombre: '', logro: 0 }] })}>
        <Plus size={15} aria-hidden="true" /> {b.tipo === 'condiciones' ? 'Agregar dimensión' : 'Agregar eje'}
      </button>
    </fieldset>
  );
}

function Preguntas({ b, set }: { b: Bloque; set: (b: Bloque) => void }) {
  const cambia = (i: number, patch: Partial<Bloque['preguntas'][number]>) => set({ ...b, preguntas: b.preguntas.map((e, k) => (k === i ? { ...e, ...patch } : e)) });
  return (
    <fieldset className="res-lista">
      <legend>Preguntas y % de respuestas favorables (opcional)</legend>
      {b.preguntas.map((p, i) => (
        <div key={i}>
          <input aria-label={`Pregunta ${i + 1}`} value={p.texto} onChange={(x) => cambia(i, { texto: x.target.value })} />
          <input aria-label={`Favorable ${i + 1}`} type="number" min={0} max={100} step="0.1" value={String(p.favorable)} onChange={(x) => cambia(i, { favorable: num(x.target.value) })} />
          <button className="icon" aria-label={`Quitar pregunta ${i + 1}`} onClick={() => set({ ...b, preguntas: b.preguntas.filter((_, k) => k !== i) })}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      ))}
      <button className="lib-btn sm" onClick={() => set({ ...b, preguntas: [...b.preguntas, { n: Math.max(0, ...b.preguntas.map((p) => p.n)) + 1, texto: '', favorable: 0 }] })}>
        <Plus size={15} aria-hidden="true" /> Agregar pregunta
      </button>
    </fieldset>
  );
}
