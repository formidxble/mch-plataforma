/** Certificados y justificativos: subida (uno o varios), asignación, días hábiles y marca de los días justificados. */
import { Paperclip, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDate } from '../../../../lib/dates';
import { can } from '../../../../lib/nav';
import {
  certificados,
  diasConRespaldo,
  fechasTexto,
  opsJustificar,
  opsQuitarJustificacion,
  rangoDeClases,
  RESPALDOS,
  type Certificado,
} from '../../../../lib/libroAsistencia';
import { areaDocumentos, nombreLista } from '../../../../lib/libroRegistro';
import { newId, type Rec } from '../../../../lib/sync';
import { str, useApp, useTables } from '../../../../ui/context';
import { Badge, Card, Check, downloadBase64, Empty, ExternalLink, fileToBase64, MAX_UPLOAD_BYTES, Modal, safeUrl, Select, Table, TextInput } from '../../ui';
import { BuscarEstudiante, CursoSelect, type Datos } from './comun';

const ESTADO: Record<Certificado['estado'], { label: string; tone: 'neutral' | 'ok' | 'warn' | 'info' }> = {
  por_asignar: { label: 'Falta el estudiante', tone: 'warn' },
  sin_fechas: { label: 'Faltan las fechas', tone: 'warn' },
  solo_dias: { label: 'Solo cantidad de días', tone: 'neutral' },
  por_aplicar: { label: 'Días por marcar', tone: 'info' },
  listo: { label: 'Aplicado', tone: 'ok' },
  reservado: { label: 'Reservado', tone: 'neutral' },
};
const rotulo = (tipo: string) => RESPALDOS.find((r) => r.value === tipo)?.label ?? 'Respaldo';

export function Justificaciones({ d }: { d: Datos }) {
  const { user } = useApp();
  const puedeVer = can(user, 'libro.view_fichas');
  const puedeSubir = puedeVer && can(user, 'libro.create_events');
  const ev = useTables(['evidences'], { enabled: puedeVer });
  const [curso, setCurso] = useState('');
  const [estado, setEstado] = useState('');
  const [nuevo, setNuevo] = useState(false);
  const [abierto, setAbierto] = useState<Certificado | null>(null);
  const todos = useMemo(() => certificados(ev.data.evidences ?? [], d.asistencia, d.anio, d.suspensiones), [ev.data.evidences, d.asistencia, d.anio, d.suspensiones]);
  const lista = todos.filter((c) => (!curso || c.courseId === curso) && (!estado || c.estado === estado));
  const porAsignar = todos.filter((c) => c.estado === 'por_asignar').length;
  const porAplicar = todos.filter((c) => c.estado === 'por_aplicar').length;

  return (
    <>
      <div className="row wrap filters">
        {puedeVer ? (
          <>
            <CursoSelect cursos={d.cursos} value={curso} onChange={setCurso} todos />
            <Select label="Estado" value={estado} onChange={setEstado} placeholder="Todos" options={Object.entries(ESTADO).map(([value, x]) => ({ value, label: x.label }))} />
          </>
        ) : null}
        {puedeSubir ? (
          <button type="button" className="lib-primary" onClick={() => setNuevo(true)}>
            <Upload size={16} aria-hidden="true" /> Subir certificados
          </button>
        ) : null}
      </div>
      {d.editable ? <JustificarSinArchivo d={d} /> : null}
      {puedeVer && (porAsignar || porAplicar) ? (
        <div className="alert warn">
          {[porAsignar ? `${porAsignar} ${porAsignar === 1 ? 'certificado espera' : 'certificados esperan'} estudiante` : '', porAplicar ? `${porAplicar} ${porAplicar === 1 ? 'tiene' : 'tienen'} días por marcar en la planilla` : ''].filter(Boolean).join(' · ')}.
        </div>
      ) : null}
      {puedeVer ? (
        <Card title={`Certificados y justificativos (${lista.length})`}>
          <Table
            empty="Sin certificados registrados."
            head={['Estudiante', 'Documento', 'Periodo', 'Días hábiles', 'Estado', '']}
            rows={lista.slice(0, 200).map((c) => [
              c.studentId ? (
                <span>
                  <a href={`#/libro/asistencia/panel/${encodeURIComponent(c.studentId)}`}>{nombreLista(d.student.get(c.studentId)) || 'Estudiante'}</a>
                  <span className="muted small block">{str(d.course.get(c.courseId)?.name)}</span>
                </span>
              ) : (
                <span className="muted">Por asignar</span>
              ),
              rotulo(c.tipo),
              c.inicio ? `${formatDate(c.inicio)}${c.termino !== c.inicio ? ` al ${formatDate(c.termino)}` : ''}` : '—',
              c.dias ?? '',
              <Badge tone={ESTADO[c.estado].tone}>{ESTADO[c.estado].label}</Badge>,
              c.estado === 'reservado' ? null : (
                <button type="button" className="lib-btn sm" onClick={() => setAbierto(c)}>
                  Abrir
                </button>
              ),
            ])}
          />
          {lista.length > 200 ? <p className="muted small">Se muestran 200. Use los filtros para acotar.</p> : null}
        </Card>
      ) : null}
      {nuevo ? <SubirCertificados d={d} onClose={() => setNuevo(false)} /> : null}
      {abierto ? <Detalle d={d} c={todos.find((x) => x.rec.id === abierto.rec.id) ?? abierto} onClose={() => setAbierto(null)} /> : null}
    </>
  );
}

interface FormCert {
  tipo: string;
  student: string;
  inicio: string;
  termino: string;
  aplicar: boolean;
}
const vacio = (): FormCert => ({ tipo: 'certificado_medico', student: '', inicio: '', termino: '', aplicar: true });

/** Días que quedarían justificados con ese periodo, según el calendario del curso. */
function Alcance({ d, f }: { d: Datos; f: FormCert }) {
  const x = d.student.get(f.student);
  if (!x || !f.inicio) return null;
  const r = rangoDeClases(d.anio, d.suspensiones, str(x.course_id), f.inicio, f.termino || f.inicio);
  const c = opsJustificar(d.asistencia, { id: x.id, courseId: str(x.course_id) }, r.habiles, {});
  return (
    <p className="small" role="status">
      <strong>{r.habiles.length === 1 ? '1 día hábil' : `${r.habiles.length} días hábiles`}</strong>
      {r.habiles.length ? `: ${fechasTexto(r.habiles)}` : ''}.
      {r.omitidos.length ? ` Sin clases: ${fechasTexto(r.omitidos.map((o) => o.date))}.` : ''}
      {c.presentes.length ? <span className="error-text"> Figura presente el {fechasTexto(c.presentes)}: esos días no se cambian.</span> : null}
    </p>
  );
}

function CamposCert({ d, f, set, conEstudiante = true }: { d: Datos; f: FormCert; set: (x: Partial<FormCert>) => void; conEstudiante?: boolean }) {
  return (
    <>
      <div className="row wrap">
        <Select label="Documento" value={f.tipo} onChange={(tipo) => set({ tipo })} options={RESPALDOS} />
        <TextInput label="Desde" type="date" value={f.inicio} onChange={(inicio) => set({ inicio, ...(f.termino && f.termino < inicio ? { termino: inicio } : {}) })} />
        <TextInput label="Hasta" type="date" value={f.termino} onChange={(termino) => set({ termino })} />
      </div>
      {conEstudiante ? <BuscarEstudiante d={d} value={f.student} onChange={(student) => set({ student })} /> : null}
      <Alcance d={d} f={f} />
    </>
  );
}
const fechasMalas = (f: FormCert) => (!!f.termino && !f.inicio) || (!!f.termino && f.termino < f.inicio);

function useGuardarCert(d: Datos) {
  const { user, sync } = useApp();
  /** Fechas y estudiante del respaldo, y las marcas `J` si el perfil edita la asistencia (todo en un lote). */
  return async (rec: Rec, f: FormCert) => {
    const x = d.student.get(f.student);
    const curso = str(x?.course_id);
    const habiles = x && f.inicio ? rangoDeClases(d.anio, d.suspensiones, curso, f.inicio, f.termino || f.inicio).habiles : [];
    const { id, rev, restricted: _r, ...prev } = rec;
    const data = {
      ...prev,
      kind: f.tipo,
      ...(x ? { scope_type: 'student', scope_id: x.id, student_id: x.id, course_id: curso } : { scope_type: 'por_asignar' }),
      cert_dates: f.inicio ? { inicio: f.inicio, termino: f.termino || f.inicio, dias_habiles: x ? habiles.length : null } : (rec.cert_dates ?? null),
    };
    const marcas = x && f.aplicar && d.editable && can(user, 'libro.attendance_edit') ? opsJustificar(d.asistencia, { id: x.id, courseId: curso }, habiles, { note: RESPALDOS.find((r) => r.value === f.tipo)?.label ?? '', evId: id }).ops : [];
    await sync.mutate([{ table: 'evidences', op: 'upsert', id, expectedRev: rev, data }, ...marcas]);
  };
}

function SubirCertificados({ d, onClose }: { d: Datos; onClose: () => void }) {
  const { user, call, sync, toast, run } = useApp();
  const guardar = useGuardarCert(d);
  const [filas, setFilas] = useState<{ id: string; file: File | null; url: string; f: FormCert }[]>([]);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const todoColegio = user.courses.includes('*') || user.role === 'admin';
  const agregar = (l: FileList | null) => {
    const files = [...(l ?? [])];
    const grandes = files.filter((x) => x.size > MAX_UPLOAD_BYTES);
    if (grandes.length) toast(`No se agregaron ${grandes.length} archivos: superan los 10 MB.`, 'error');
    setFilas((x) => [...x, ...files.filter((y) => y.size <= MAX_UPLOAD_BYTES).map((file) => ({ id: newId('ev_'), file, url: '', f: vacio() }))]);
  };
  const set = (id: string, p: Partial<FormCert>) => setFilas((l) => l.map((x) => (x.id === id ? { ...x, f: { ...x.f, ...p } } : x)));
  const listas = filas.filter((x) => (x.f.student || todoColegio) && !fechasMalas(x.f));
  const subir = async () => {
    setBusy(true);
    let ok = 0;
    for (const x of listas) {
      const st = d.student.get(x.f.student);
      const area = areaDocumentos(user);
      const base = {
        id: x.id,
        ...(st ? { scope_type: 'student', scope_id: st.id, student_id: st.id, course_id: str(st.course_id) } : { scope_type: 'por_asignar' }),
        kind: x.f.tipo,
        title: RESPALDOS.find((r) => r.value === x.f.tipo)!.label,
        confidentiality: 'area',
        ...(area ? { area } : {}),
      };
      const done = await run(async () => {
        // Si la subida anterior quedó a medias, se retoma sin repetir el archivo.
        let rec = sync.get('evidences', x.id);
        if (!rec) {
          if (x.file) await call('API_LIBRO', 'files.upload', { ...base, name: x.file.name, mimeType: x.file.type || 'application/octet-stream', dataBase64: await fileToBase64(x.file) });
          else await sync.mutate([{ table: 'evidences', op: 'upsert', id: x.id, expectedRev: 0, data: { ...base, external_url: x.url } }]);
          await sync.sync(['evidences']);
          rec = sync.get('evidences', x.id);
        }
        if (rec && x.f.inicio) await guardar(rec, x.f);
        return true;
      });
      if (!done) break;
      ok++;
      setFilas((l) => l.filter((y) => y.id !== x.id));
    }
    setBusy(false);
    if (ok) toast(ok === 1 ? 'Certificado guardado.' : `${ok} certificados guardados.`, 'ok');
    if (ok === filas.length) onClose();
  };
  return (
    <Modal title="Subir certificados y justificativos" onClose={onClose} wide>
      <div className="form">
        <p className="muted small">Quedan visibles solo para su área y el equipo de convivencia. No escriba diagnósticos: basta el periodo. {todoColegio ? 'Si todavía no sabe de quién es, déjelo sin estudiante y asígnelo después.' : ''}</p>
        <div className="row wrap">
          <label className="lib-btn asis-archivo">
            <Paperclip size={16} aria-hidden="true" /> Elegir archivos
            <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.docx" onChange={(e) => (agregar(e.target.files), (e.target.value = ''))} />
          </label>
          <TextInput label="O un enlace de Drive" value={url} onChange={setUrl} placeholder="https://…" />
          <button type="button" className="lib-btn" disabled={!safeUrl(url)} onClick={() => (setFilas((l) => [...l, { id: newId('ev_'), file: null, url: safeUrl(url)!, f: vacio() }]), setUrl(''))}>
            Agregar enlace
          </button>
        </div>
        {filas.map((x) => (
          <fieldset key={x.id} className="asis-cert">
            <legend>
              {x.file?.name ?? 'Enlace'}{' '}
              <button type="button" className="link" onClick={() => setFilas((l) => l.filter((y) => y.id !== x.id))}>
                Quitar
              </button>
            </legend>
            <CamposCert d={d} f={x.f} set={(p) => set(x.id, p)} />
            {d.editable ? <Check label="Marcar estos días como justificados en la planilla" checked={x.f.aplicar} onChange={(aplicar) => set(x.id, { aplicar })} /> : <p className="muted small">Su perfil no marca la asistencia: los días quedan pendientes para inspectoría.</p>}
          </fieldset>
        ))}
        <div className="row end">
          <button type="button" className="lib-btn" onClick={onClose}>
            Cerrar
          </button>
          <button type="button" className="lib-primary" disabled={busy || !filas.length || listas.length < filas.length} onClick={() => void subir()}>
            {busy ? 'Guardando…' : filas.length > 1 ? `Guardar ${filas.length} certificados` : 'Guardar certificado'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Detalle({ d, c, onClose }: { d: Datos; c: Certificado; onClose: () => void }) {
  const { user, call, run, sync } = useApp();
  const guardar = useGuardarCert(d);
  const [f, setF] = useState<FormCert>({ tipo: c.tipo, student: c.studentId, inicio: c.inicio, termino: c.termino, aplicar: true });
  const [borrar, setBorrar] = useState(false);
  const [busy, setBusy] = useState(false);
  const edita = c.rec.uploaded_by === user.id || can(user, 'libro.edit_fichas');
  const marcados = diasConRespaldo(d.asistencia, c.rec.id);
  const cambio = f.student !== c.studentId || f.inicio !== c.inicio || f.termino !== c.termino;
  const accion = async (fn: () => Promise<unknown>, ok: string, cerrar = true) => {
    setBusy(true);
    const r = await run(async () => (await fn(), true), ok);
    setBusy(false);
    if (r && cerrar) onClose();
  };
  const descargar = () =>
    void run(async () => {
      const r = await call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id: c.rec.id });
      downloadBase64(r.name, r.mimeType, r.dataBase64);
    });
  const x = d.student.get(c.studentId);
  return (
    <Modal title={rotulo(c.tipo)} onClose={onClose} wide>
      <div className="form">
        <p className="row wrap">
          <Badge tone={ESTADO[c.estado].tone}>{ESTADO[c.estado].label}</Badge>
          {c.rec.drive_id ? (
            <button type="button" className="link" onClick={descargar}>
              Descargar archivo
            </button>
          ) : c.rec.external_url ? (
            <ExternalLink href={c.rec.external_url}>Abrir enlace</ExternalLink>
          ) : (
            <span className="muted small">Se registró sin archivo.</span>
          )}
        </p>
        {edita ? (
          <CamposCert d={d} f={f} set={(p) => setF((y) => ({ ...y, ...p }))} />
        ) : (
          <p>
            {nombreLista(x) || 'Sin estudiante'} · {c.inicio ? `${formatDate(c.inicio)} al ${formatDate(c.termino)}` : 'sin fechas'}
          </p>
        )}
        {marcados.length ? <p className="small">Días justificados con este respaldo: {fechasTexto(marcados)}.</p> : null}
        {cambio && marcados.length ? <div className="alert warn">Ya hay días marcados con este certificado. Quite la justificación antes de cambiar el estudiante o las fechas.</div> : null}
        {!d.editable && c.pendientes.length ? <p className="muted small">Días por marcar en la planilla: {fechasTexto(c.pendientes)}.</p> : null}
        <div className="row wrap end">
          {edita ? (
            borrar ? (
              <>
                <span className="small">¿Eliminar el certificado{marcados.length ? ' y volver sus días a inasistencia' : ''}?</span>
                <button
                  type="button"
                  className="danger small"
                  disabled={busy || (marcados.length > 0 && !d.editable)}
                  onClick={() => void accion(() => sync.mutate([{ table: 'evidences', op: 'delete', id: c.rec.id, expectedRev: c.rec.rev }, ...opsQuitarJustificacion(d.asistencia, c.studentId, c.rec.id)]), 'Certificado eliminado.')}
                >
                  Sí, eliminar
                </button>
                <button type="button" className="lib-btn sm" onClick={() => setBorrar(false)}>
                  No
                </button>
              </>
            ) : (
              <button type="button" className="lib-btn sm" onClick={() => setBorrar(true)}>
                Eliminar
              </button>
            )
          ) : null}
          {d.editable && marcados.length ? (
            <button type="button" className="lib-btn sm" disabled={busy} onClick={() => void accion(() => sync.mutate(opsQuitarJustificacion(d.asistencia, c.studentId, c.rec.id)), 'Los días vuelven a ser inasistencias.', false)}>
              Quitar la justificación
            </button>
          ) : null}
          {!edita && d.editable && c.pendientes.length ? (
            <button type="button" className="lib-primary" disabled={busy} onClick={() => void accion(() => sync.mutate(opsJustificar(d.asistencia, { id: c.studentId, courseId: c.courseId }, c.pendientes, { note: rotulo(c.tipo), evId: c.rec.id }).ops), 'Días justificados en la planilla.')}>
              Marcar {c.pendientes.length} días
            </button>
          ) : null}
          {edita ? (
            <button type="button" className="lib-primary" disabled={busy || fechasMalas(f) || (cambio && marcados.length > 0) || (!f.student && !user.courses.includes('*'))} onClick={() => void accion(() => guardar(c.rec, f), 'Certificado guardado.')}>
              {d.editable && f.student && f.inicio ? 'Guardar y marcar los días' : 'Guardar'}
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

/** Justificación sin archivo (aviso por teléfono, libreta…): también para paradocentes, que no ven los respaldos. */
function JustificarSinArchivo({ d }: { d: Datos }) {
  const { sync, run } = useApp();
  const [f, setF] = useState(vacio());
  const [nota, setNota] = useState('');
  const [busy, setBusy] = useState(false);
  const x = d.student.get(f.student);
  const habiles = x && f.inicio && !fechasMalas(f) ? rangoDeClases(d.anio, d.suspensiones, str(x.course_id), f.inicio, f.termino || f.inicio).habiles : [];
  const cambio = x ? opsJustificar(d.asistencia, { id: x.id, courseId: str(x.course_id) }, habiles, { note: nota }) : null;
  const guardar = async () => {
    setBusy(true);
    const ok = await run(async () => (await sync.mutate(cambio!.ops), true), cambio!.marcados.length === 1 ? '1 día justificado.' : `${cambio!.marcados.length} días justificados.`);
    setBusy(false);
    if (ok) {
      setF(vacio());
      setNota('');
    }
  };
  return (
    <details className="lib-card asis-plegable">
      <summary>Justificar días sin archivo</summary>
      <div className="form">
        <BuscarEstudiante d={d} value={f.student} onChange={(student) => setF((y) => ({ ...y, student }))} />
        <div className="row wrap">
          <TextInput label="Desde" type="date" value={f.inicio} onChange={(inicio) => setF((y) => ({ ...y, inicio }))} />
          <TextInput label="Hasta" type="date" value={f.termino} onChange={(termino) => setF((y) => ({ ...y, termino }))} />
          <TextInput label="Nota (opcional)" value={nota} onChange={setNota} placeholder="Avisa el apoderado" />
        </div>
        <Alcance d={d} f={f} />
        {x && habiles.length && !cambio?.marcados.length ? <Empty>Esos días ya están justificados o figura presente.</Empty> : null}
        <div className="row end">
          <button type="button" className="lib-primary" disabled={busy || !cambio?.marcados.length} onClick={() => void guardar()}>
            Marcar como justificados
          </button>
        </div>
      </div>
    </details>
  );
}
