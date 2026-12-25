/** Accidentes escolares: estado de la declaración y subida de las declaraciones firmadas (una o varias). */
import { FileText, Plus, Upload } from 'lucide-react';
import { useState } from 'react';
import { formatDate } from '../../../../lib/dates';
import { can } from '../../../../lib/nav';
import { declaracionData, declaracionesDe, esAccidente, ESTADO_SEGURO, estadoSeguro, seguroDe, type EstadoSeguro } from '../../../../lib/libroEnfermeria';
import { areasDe, nombreLista, TIPO } from '../../../../lib/libroRegistro';
import { newId, type Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { navigate } from '../../../../ui/router';
import { Card, downloadBase64, fileToBase64, MAX_UPLOAD_BYTES, Modal, Select, Table } from '../../ui';
import { cursoDe, type DatosEnf } from './comun';
import { DetalleAtencion, EstadoSeguroBadge } from './Atenciones';
import { FormAtencion } from './FormAtencion';

export function Accidentes({ d }: { d: DatosEnf }) {
  const { user, call, run } = useApp();
  const [estado, setEstado] = useState('');
  const [curso, setCurso] = useState('');
  const [modal, setModal] = useState<'nuevo' | 'subir' | ''>('');
  const [ver, setVer] = useState('');
  const area = areasDe(user, TIPO.accidente)[0] ?? '';
  const todos = d.eventos.filter((e) => esAccidente(e) && e.restricted !== true);
  const lista = todos.filter((e) => (!curso || e.course_id === curso) && (!estado || estadoSeguro(e, d.evidencias) === estado));
  const pendientes = todos.filter((e) => estadoSeguro(e, d.evidencias) === 'firma_pendiente').length;
  const descargar = (ev: Rec) =>
    void run(async () => {
      const r = await call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id: ev.id });
      downloadBase64(r.name, r.mimeType, r.dataBase64);
    });
  const elegido = todos.find((e) => e.id === ver);
  return (
    <>
      <div className="row wrap filters">
        <Select label="Estado" value={estado} onChange={setEstado} placeholder="Todos" options={(Object.keys(ESTADO_SEGURO) as EstadoSeguro[]).map((k) => ({ value: k, label: ESTADO_SEGURO[k].label }))} />
        <Select label="Curso" value={curso} onChange={setCurso} placeholder="Todos" options={d.cursos.map((c) => ({ value: c.id, label: str(c.name) }))} />
        <a className="lib-btn" href="#/libro/enfermeria/seguro/blanco">
          <FileText size={16} aria-hidden="true" /> Declaración en blanco
        </a>
        {can(user, 'libro.create_events') && todos.length ? (
          <button type="button" className="lib-btn" onClick={() => setModal('subir')}>
            <Upload size={16} aria-hidden="true" /> Subir declaraciones firmadas
          </button>
        ) : null}
        {area ? (
          <button type="button" className="lib-primary" onClick={() => setModal('nuevo')}>
            <Plus size={16} aria-hidden="true" /> Registrar accidente
          </button>
        ) : null}
      </div>
      {pendientes ? (
        <div className="alert warn">
          {pendientes} {pendientes === 1 ? 'accidente espera' : 'accidentes esperan'} la declaración firmada.
        </div>
      ) : null}
      <Card title={`Accidentes escolares (${lista.length})`}>
        <Table
          empty="Sin accidentes registrados."
          head={['Fecha', 'Estudiante', 'Lugar', 'Estado', 'Firmada', '']}
          rows={lista.map((e) => {
            const g = seguroDe(e);
            return [
              <span className="asis-nowrap">
                {formatDate(e.date)} <span className="muted small">{g.hora}</span>
              </span>,
              <span>
                {nombreLista(d.student.get(str(e.student_id))) || 'Estudiante'}
                <span className="muted small block">{cursoDe(d, e)}</span>
              </span>,
              g.lugar || <span className="muted">Sin indicar</span>,
              <EstadoSeguroBadge e={e} d={d} />,
              <span>
                {declaracionesDe(e, d.evidencias)
                  .filter((x) => x.drive_id)
                  .map((x) => (
                    <button key={x.id} type="button" className="link small block" onClick={() => descargar(x)}>
                      Descargar
                    </button>
                  ))}
              </span>,
              <span className="row">
                <button type="button" className="lib-btn sm" onClick={() => setVer(e.id)}>
                  Ver
                </button>
                <a className="lib-btn sm" href={`#/libro/enfermeria/seguro/${encodeURIComponent(e.id)}`}>
                  Declaración
                </a>
              </span>,
            ];
          })}
        />
      </Card>
      {modal === 'nuevo' ? (
        <Modal title="Registrar accidente escolar" onClose={() => setModal('')} wide>
          <FormAtencion d={d} area={area} soloAccidente onListo={(id) => navigate(`/libro/enfermeria/seguro/${id}`)} />
        </Modal>
      ) : null}
      {modal === 'subir' ? <SubirFirmadas d={d} accidentes={todos} onClose={() => setModal('')} /> : null}
      {elegido ? <DetalleAtencion d={d} e={elegido} onClose={() => setVer('')} /> : null}
    </>
  );
}

/** Cada archivo se asocia a mano a su accidente (sin lectura automática del documento). */
export function SubirFirmadas({ d, accidentes, fijo, onClose }: { d: DatosEnf; accidentes: Rec[]; fijo?: Rec; onClose: () => void }) {
  const { call, sync, run, toast } = useApp();
  const [filas, setFilas] = useState<{ id: string; file: File; ev: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const orden = [...accidentes].sort((a, b) => Number(estadoSeguro(b, d.evidencias) === 'firma_pendiente') - Number(estadoSeguro(a, d.evidencias) === 'firma_pendiente') || str(b.date).localeCompare(str(a.date)));
  const agregar = (l: FileList | null) => {
    const files = [...(l ?? [])];
    if (files.some((x) => x.size > MAX_UPLOAD_BYTES)) toast('Se omitieron archivos de más de 10 MB.', 'error');
    setFilas((x) => [...x, ...files.filter((y) => y.size <= MAX_UPLOAD_BYTES).map((file) => ({ id: newId('ev_'), file, ev: fijo?.id ?? '' }))]);
  };
  const subir = async () => {
    setBusy(true);
    let n = 0;
    for (const x of filas) {
      const e = accidentes.find((y) => y.id === x.ev)!;
      const ok = await run(async () => (await call('API_LIBRO', 'files.upload', { ...declaracionData(e, x.file, x.id), dataBase64: await fileToBase64(x.file) }), true));
      if (!ok) break;
      n++;
      setFilas((l) => l.filter((y) => y.id !== x.id));
    }
    await sync.sync(['evidences']).catch(() => {});
    setBusy(false);
    if (n) toast(n === 1 ? 'Declaración guardada.' : `${n} declaraciones guardadas.`, 'ok');
    if (n === filas.length) onClose();
  };
  return (
    <Modal title="Subir declaraciones firmadas" onClose={onClose} wide>
      <div className="form">
        <p className="muted small">Elija el escaneo o la foto (PDF o imagen) y el accidente al que pertenece. Cada archivo hereda la reserva de su accidente.</p>
        <div className="row">
          <label className="lib-btn asis-archivo">
            <Upload size={16} aria-hidden="true" /> Elegir archivos
            <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => (agregar(e.target.files), (e.target.value = ''))} />
          </label>
        </div>
        {filas.map((x) => (
          <div key={x.id} className="enf-firmada">
            <span className="small">{x.file.name}</span>
            {fijo ? null : (
              <Select
                label="Accidente"
                value={x.ev}
                placeholder="Elegir…"
                onChange={(ev) => setFilas((l) => l.map((y) => (y.id === x.id ? { ...y, ev } : y)))}
                options={orden.map((e) => ({ value: e.id, label: `${formatDate(e.date)} · ${nombreLista(d.student.get(str(e.student_id)))}${estadoSeguro(e, d.evidencias) === 'firma_pendiente' ? ' (pendiente)' : ''}` }))}
              />
            )}
            <button type="button" className="link" onClick={() => setFilas((l) => l.filter((y) => y.id !== x.id))}>
              Quitar
            </button>
          </div>
        ))}
        <div className="row end">
          <button type="button" className="lib-btn" onClick={onClose}>
            Cerrar
          </button>
          <button type="button" className="lib-primary" disabled={busy || !filas.length || filas.some((x) => !x.ev)} onClick={() => void subir()}>
            {busy ? 'Subiendo…' : 'Subir'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
