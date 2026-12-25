/** Curso nuevo: se eligen estudiantes de varios cursos y se proyecta su ficha con lo que dejó escrito cada origen. */
import { FileUp, Plus, Sparkles, Trash2, Wand } from 'lucide-react';
import { useMemo, useState } from 'react';
import { asignables, calzarEstudiantes, comoNuevo, composicion, cursosEnOrden, fichaNuevo, filasCurso, filasDe, opBorrador, opsCursoNuevo, SECCION, tieneContenido, traerDeOrigen, type Coincidencias } from '../../../../lib/libroTraspaso';
import { nombresOcultos, pedidoFusion } from '../../../../lib/libroTraspasoIa';
import { coincideEstudiante, nombreLista } from '../../../../lib/libroRegistro';
import { estaActivo, nivelDe } from '../../../../lib/pasoCurso';
import { newId, type Rec } from '../../../../lib/sync';
import { leerXlsx } from '../../../../lib/xlsxLeer';
import { byId, personName, str, useApp } from '../../../../ui/context';
import { navigate } from '../../../../ui/router';
import { Badge, Empty, Modal, Select, TextArea, TextInput } from '../../ui';
import { rutaFicha, useGuardar, useIa, type Detalle, type Fichas } from './datos';
import { Ficha } from './Ficha';

export function Nuevos({ t, det }: { t: Fichas; det: Detalle }) {
  const [crear, setCrear] = useState(false);
  const cursos = useMemo(() => byId(t.todos), [t.todos]);
  return (
    <>
      <p className="muted">Para un curso de {t.year + 1} que se arma con estudiantes de distintos cursos. No cambia la matrícula: solo prepara su ficha.</p>
      {t.utp ? (
        <div className="lib-filtros">
          <button className="lib-primary" onClick={() => setCrear(true)}>
            <Plus size={16} aria-hidden="true" /> Preparar curso nuevo
          </button>
        </div>
      ) : null}
      {t.nuevos.length === 0 ? <Empty>{t.loading ? 'Cargando…' : 'No hay cursos nuevos en preparación.'}</Empty> : null}
      <ul className="tra-cursos">
        {t.nuevos.map((n) => (
          <li key={n.fila.id} className="lib-card">
            <a href={rutaFicha(str(n.fila.course_id), str(n.fila.ficha), t.year)}>
              <strong>{n.nombre}</strong>
              <span className="muted small">
                {n.studentIds.length} estudiantes · {composicion(n.studentIds, det.porId, cursos).map((o) => `${str(o.course?.name) || 'otro curso'} (${o.n})`).join(', ')}
              </span>
            </a>
            <span className="tra-etq">{n.jefeId ? <Badge>{t.nombre(n.jefeId)}</Badge> : <Badge tone="warn">Sin profesor jefe</Badge>}</span>
          </li>
        ))}
      </ul>
      {crear ? <EditarNuevo t={t} det={det} courseId="" onClose={() => setCrear(false)} /> : null}
    </>
  );
}

function EditarNuevo({ t, det, courseId, onClose }: { t: Fichas; det: Detalle; courseId: string; onClose: () => void }) {
  const { toast } = useApp();
  const { guardar } = useGuardar();
  const ficha = fichaNuevo(t.year + 1);
  const previo = t.nuevos.find((n) => str(n.fila.course_id) === courseId);
  const [destino, setDestino] = useState(courseId);
  const [nombre, setNombre] = useState(previo?.nombre ?? '');
  const [jefe, setJefe] = useState(previo?.jefeId ?? '');
  const [ids, setIds] = useState<string[]>(previo?.studentIds ?? []);
  const [origen, setOrigen] = useState('');
  const [q, setQ] = useState('');
  const [pegado, setPegado] = useState('');
  const [res, setRes] = useState<Coincidencias | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const cursos = useMemo(() => byId(t.todos), [t.todos]);
  const usados = new Set(t.nuevos.map((n) => str(n.fila.course_id)));
  const nivel = cursos.get(destino) ? nivelDe(cursos.get(destino)!)?.nivel : undefined;
  // Primero el nivel anterior al de destino: de ahí viene la mayoría.
  const origenes = cursosEnOrden(t.todos).sort((a, b) => Number(nivelDe(b)?.nivel === (nivel ?? -9) - 1) - Number(nivelDe(a)?.nivel === (nivel ?? -9) - 1));
  const marcados = new Set(ids);
  const ver = det.students.filter((x) => estaActivo(x) && (origen ? x.course_id === origen : q.trim().length > 1) && coincideEstudiante(x, q)).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b), 'es'));
  const sumar = (l: string[]) => setIds((p) => [...new Set([...p, ...l])]);
  const buscar = (lineas: string[]) => {
    const r = calzarEstudiantes(lineas, det.students);
    sumar(r.ids);
    setRes(r);
  };
  const archivo = async (f: File | undefined) => {
    if (!f) return;
    try {
      const filas = /\.xlsx$/i.test(f.name) ? (await leerXlsx(new Uint8Array(await f.arrayBuffer()))).flatMap((h) => h.rows.map((r) => r.map(String).join(' '))) : (await f.text()).split(/\r?\n/).map((l) => l.replace(/[;,"\t]+/g, ' '));
      buscar(filas);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo leer el archivo.', 'error');
    }
  };
  const guarda = async () => {
    setOcupado(true);
    const filas = filasCurso(filasDe(t.rows, ficha), destino);
    const ok = await guardar(opsCursoNuevo(ficha, destino, filas, { nombre: nombre || str(cursos.get(destino)?.name), studentIds: ids, jefeId: jefe }, newId), 'Curso nuevo guardado.');
    setOcupado(false);
    if (!ok) return;
    onClose();
    navigate(`/libro/traspaso/nuevo/${destino}/${t.year}`);
  };
  return (
    <Modal title={previo ? `Editar ${previo.nombre}` : 'Preparar curso nuevo'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          {previo ? null : <Select label="Curso de destino" value={destino} onChange={setDestino} placeholder="Elegir…" options={cursosEnOrden(t.todos).filter((c) => !usados.has(c.id)).map((c) => ({ value: c.id, label: `${str(c.name)} ${t.year + 1}` }))} />}
          <TextInput label="Nombre (opcional)" value={nombre} onChange={setNombre} placeholder={str(cursos.get(destino)?.name)} />
          <Select label={`Profesor jefe ${t.year + 1}`} value={jefe} onChange={setJefe} placeholder="Por definir" options={t.users.filter((u) => asignables([{ ...u, assigned_courses: ['x'] }], 'x').length > 0).map((u) => ({ value: u.id, label: personName(u) })).sort((a, b) => a.label.localeCompare(b.label, 'es'))} />
        </div>
        <p className="muted small">Quien quede como profesor jefe podrá consultar esta ficha también después del cambio de año.</p>
        <fieldset className="tra-elegir">
          <legend>Estudiantes ({ids.length})</legend>
          <div className="row wrap">
            <Select label="Curso de origen" value={origen} onChange={setOrigen} placeholder="Todos" options={origenes.map((c) => ({ value: c.id, label: str(c.name) }))} />
            <TextInput label="Buscar por nombre o RUN" value={q} onChange={setQ} />
            {origen && ver.length ? <button type="button" className="lib-btn" onClick={() => sumar(ver.map((x) => x.id))}>Agregar los {ver.length}</button> : null}
          </div>
          <div className="tra-check-lista">
            {ver.slice(0, 80).map((x) => (
              <label key={x.id} className="check">
                <input type="checkbox" checked={marcados.has(x.id)} onChange={(e) => setIds((p) => (e.target.checked ? [...p, x.id] : p.filter((i) => i !== x.id)))} /> {nombreLista(x)} {origen ? null : <small className="muted">{str(cursos.get(str(x.course_id))?.name)}</small>}
              </label>
            ))}
            {ver.length === 0 ? <p className="muted small">Elija un curso de origen o busque por nombre.</p> : null}
          </div>
          <details>
            <summary>Desde una lista (SIGE, Excel o pegada)</summary>
            <TextArea label="Pegue un estudiante por línea: RUN o nombre completo" value={pegado} onChange={setPegado} rows={4} />
            <div className="tra-acts">
              <button type="button" className="lib-btn sm" disabled={!pegado.trim()} onClick={() => buscar(pegado.split('\n'))}>Buscar en la matrícula</button>
              <label className="lib-btn sm">
                <FileUp size={14} aria-hidden="true" /> Leer Excel o CSV
                <input type="file" accept=".xlsx,.csv,.txt" className="tra-file" onChange={(e) => void archivo(e.target.files?.[0])} />
              </label>
            </div>
            {res ? (
              <div className="small">
                <p>{res.ids.length} encontrados{res.sinCalce.length ? `, ${res.sinCalce.length} líneas sin coincidencia` : ''}.</p>
                {res.dudosas.map((d) => (
                  <p key={d.linea}>
                    {d.linea}: {d.ids.map((id) => <button type="button" key={id} className="lib-btn sm" onClick={() => sumar([id])}>{nombreLista(det.porId.get(id))}</button>)}
                  </p>
                ))}
                {res.sinCalce.length ? <p className="muted">Sin coincidencia: {res.sinCalce.slice(0, 12).join(' · ')}{res.sinCalce.length > 12 ? '…' : ''}</p> : null}
              </div>
            ) : null}
          </details>
          {ids.length ? (
            <div className="tra-elegidos">
              {composicion(ids, det.porId, cursos).map((o) => <Badge key={o.courseId} tone="info">{str(o.course?.name) || 'Otro curso'}: {o.n}</Badge>)}
              <ul>
                {ids.map((id) => (
                  <li key={id}>
                    {nombreLista(det.porId.get(id)) || 'Estudiante'}
                    <button type="button" className="icon" aria-label={`Quitar a ${nombreLista(det.porId.get(id))}`} onClick={() => setIds((p) => p.filter((x) => x !== id))}>
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </fieldset>
        <div className="row end">
          <button className="ghost" onClick={onClose}>Cancelar</button>
          <button disabled={!destino || !ids.length || ocupado} onClick={() => void guarda()}>{ocupado ? 'Guardando…' : 'Guardar curso'}</button>
        </div>
      </div>
    </Modal>
  );
}

export function FichaNuevo({ t, det, courseId }: { t: Fichas; det: Detalle; courseId: string }) {
  const { toast } = useApp();
  const { guardar } = useGuardar();
  const ia = useIa();
  const ficha = fichaNuevo(t.year + 1);
  const [edita, setEdita] = useState(false);
  const [elimina, setElimina] = useState(false);
  const [paso, setPaso] = useState('');
  const n = t.nuevos.find((x) => str(x.fila.course_id) === courseId);
  const filas = useMemo(() => filasCurso(filasDe(t.rows, ficha), courseId), [t.rows, ficha, courseId]);
  const cursos = useMemo(() => byId(t.todos), [t.todos]);
  const students = useMemo(() => {
    const van = new Set(n?.studentIds);
    return det.students.filter((x) => van.has(x.id)).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b), 'es'));
  }, [det.students, n]);
  if (!n) return <Empty>{t.loading ? 'Cargando…' : 'No hay un curso nuevo con ese nombre, o no está a su alcance.'}</Empty>;
  const comp = composicion(n.studentIds, det.porId, cursos);
  const course = comoNuevo(n.course ?? ({ id: courseId, rev: 0 } as Rec), n.nombre);
  const aportes = traerDeOrigen(n.studentIds, comp, t.filas);
  const vacias = Object.keys(aportes).filter((k) => !tieneContenido(filas.get(k)));
  const lector_ids = n.fila.lector_ids;

  const traer = async (conIa: boolean) => {
    const nombres = nombresOcultos(det.students, t.users);
    let hechas = 0;
    for (const k of vacias) {
      const def = SECCION[k]!;
      let x = aportes[k]!;
      let origen: 'ia' | 'origen' = 'origen';
      if (conIa && x.texto) {
        setPaso(`Proyectando ${def.titulo.toLowerCase()} (${hechas + 1} de ${vacias.length})…`);
        const texto = await ia(pedidoFusion(def.titulo, x.texto, nombres), 'traspaso_curso_nuevo');
        if (!texto) break;
        x = { texto };
        origen = 'ia';
      }
      const op = opBorrador(ficha, courseId, k, filas.get(k), x, origen, t.hoy);
      if (!(await guardar([{ ...op, data: { ...op.data, ...(lector_ids ? { lector_ids } : {}) } }]))) break;
      hechas++;
    }
    setPaso('');
    toast(`${hechas} de ${vacias.length} secciones con borrador. Revíselas y márquelas como listas.`, hechas === vacias.length ? 'ok' : 'info');
  };
  const eliminar = async () => {
    if (await guardar([...filas.values()].map((r) => ({ table: 'course_sections', op: 'delete' as const, id: r.id, expectedRev: r.rev })), 'Preparación eliminada.')) navigate('/libro/traspaso/nuevos');
  };
  return (
    <>
      <div className="lib-card tra-cab">
        <div>
          <strong>{students.length} estudiantes</strong>
          <span className="tra-etq">{comp.map((o) => <Badge key={o.courseId} tone="info">{str(o.course?.name) || 'Otro curso'}: {o.n}</Badge>)}</span>
          <p className="muted small">Profesor jefe {t.year + 1}: {n.jefeId ? t.nombre(n.jefeId) : 'por definir'}</p>
        </div>
        {t.utp ? (
          <div className="tra-acts">
            <button className="lib-btn sm" onClick={() => setEdita(true)}>Editar curso</button>
            {vacias.length ? (
              <>
                <button className="lib-btn sm" disabled={paso !== ''} onClick={() => void traer(false)}><Wand size={14} aria-hidden="true" /> Traer de las fichas de origen</button>
                <button className="lib-btn sm" disabled={paso !== ''} onClick={() => void traer(true)}><Sparkles size={14} aria-hidden="true" /> Proyectar con IA</button>
              </>
            ) : null}
            <button className="lib-btn sm" onClick={() => setElimina(true)}>Eliminar</button>
          </div>
        ) : null}
        {paso ? <p className="muted small" aria-live="polite">{paso}</p> : null}
      </div>
      <Ficha t={t} det={det} course={course} ficha={ficha} filas={filas} students={students} titulo={`Curso nuevo ${n.nombre} ${t.year + 1}`} />
      {edita ? <EditarNuevo t={t} det={det} courseId={courseId} onClose={() => setEdita(false)} /> : null}
      {elimina ? (
        <Modal title="Eliminar preparación" onClose={() => setElimina(false)}>
          <p>Se elimina la lista y lo escrito para {n.nombre}. Los estudiantes y sus cursos no cambian.</p>
          <div className="row end">
            <button className="ghost" onClick={() => setElimina(false)}>Cancelar</button>
            <button className="danger" onClick={() => void eliminar()}>Eliminar</button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
