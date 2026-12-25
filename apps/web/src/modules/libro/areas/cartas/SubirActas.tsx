/**
 * Actas firmadas: subir uno o varios archivos y asociarlos a mano a sus estudiantes y cartas, o cambiar la asignación de
 * una ya subida (queda el historial). Un acta puede respaldar a varios estudiantes de un mismo curso.
 */
import { FileUp, X } from 'lucide-react';
import { useState } from 'react';
import { todayIso } from '../../../../lib/dates';
import { areaLabel } from '../../../../lib/eventForm';
import { estadoCarta, ESTADOS_CARTA, tituloCarta } from '../../../../lib/libroCartas';
import { asignacionActa, cartasDeActa, estudiantesDe, KIND_ACTA, opDoc, opReasignar, type DestinoActa } from '../../../../lib/libroDocumentos';
import { areaDocumentos, fechaCorta, nombreLista } from '../../../../lib/libroRegistro';
import { newId, type Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { fileToBase64, MAX_UPLOAD_BYTES, Modal, Select, TextInput } from '../../../../ui/kit';
import { ElegirEstudiantes, type Base } from './comun';

interface Destino {
  studentIds: string[];
  cartaIds: string[];
}
interface Item extends Destino {
  id: string;
  file: File;
  titulo: string;
}

const destinoDe = (base: Base, d: Destino): DestinoActa => ({ students: d.studentIds.map((id) => ({ id, courseId: str(base.studentById.get(id)?.course_id) })), cartaIds: d.cartaIds });

function problema(base: Base, d: Destino): string {
  if (!d.studentIds.length) return 'Elija a quién corresponde.';
  const cursos = new Set(d.studentIds.map((id) => str(base.studentById.get(id)?.course_id)));
  return cursos.size > 1 ? 'Un acta de varios estudiantes debe ser de un mismo curso: súbala una vez por curso.' : '';
}

/** Estudiantes y cartas que respalda un acta. */
function Asignar({ base, cartas, value, onChange }: { base: Base; cartas: Rec[]; value: Destino; onChange: (d: Destino) => void }) {
  const posibles = cartas.filter((c) => value.studentIds.includes(str(c.student_id)) && c.restricted !== true && c.status !== 'anulado');
  const cambiar = (ids: string[]) => {
    const quedan = value.cartaIds.filter((id) => ids.includes(str(cartas.find((c) => c.id === id)?.student_id)));
    // Con una sola carta pendiente, se propone.
    const nuevos = ids.filter((id) => !value.studentIds.includes(id)).flatMap((id) => {
      const p = cartas.filter((c) => c.student_id === id && c.restricted !== true && estadoCarta(c) === 'impresa');
      return p.length === 1 ? [p[0]!.id] : [];
    });
    onChange({ studentIds: ids, cartaIds: [...quedan, ...nuevos] });
  };
  return (
    <>
      <div>
        <strong className="small">Estudiantes</strong>
        <ElegirEstudiantes base={base} ids={value.studentIds} onChange={cambiar} />
      </div>
      {posibles.length ? (
        <fieldset className="ca-lleno">
          <legend className="small">
            <strong>Cartas que respalda</strong>
          </legend>
          {posibles.map((c) => (
            <label key={c.id} className="check">
              <input type="checkbox" checked={value.cartaIds.includes(c.id)} onChange={(e) => onChange({ ...value, cartaIds: e.target.checked ? [...value.cartaIds, c.id] : value.cartaIds.filter((x) => x !== c.id) })} />
              {tituloCarta(c)} · {fechaCorta(c.date)}
              {value.studentIds.length > 1 ? ` · ${nombreLista(base.studentById.get(str(c.student_id)))}` : ''} <small className="muted">({ESTADOS_CARTA[estadoCarta(c)].label.toLowerCase()})</small>
            </label>
          ))}
        </fieldset>
      ) : null}
    </>
  );
}

export function SubirActas({ base, cartas, inicial = { studentIds: [], cartaIds: [] }, onClose }: { base: Base; cartas: Rec[]; inicial?: Destino; onClose: () => void }) {
  const { user, call, run, sync, toast } = useApp();
  const [items, setItems] = useState<Item[]>([]);
  const [conf, setConf] = useState('normal');
  const [busy, setBusy] = useState(false);
  const area = areaDocumentos(user);
  const agregar = (files: FileList | null) => {
    const list = [...(files ?? [])];
    if (list.some((f) => f.size > MAX_UPLOAD_BYTES)) toast('Se omitieron los archivos de más de 10 MB.', 'error');
    setItems((v) => [...v, ...list.filter((f) => f.size <= MAX_UPLOAD_BYTES).map((file) => ({ ...inicial, id: newId('ev_'), file, titulo: file.name.replace(/\.[^.]+$/, '') }))]);
  };
  const set = (id: string, patch: Partial<Item>) => setItems((v) => v.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const listas = items.length > 0 && items.every((x) => !problema(base, x));
  const guardar = async () => {
    setBusy(true);
    let n = 0;
    for (const x of items) {
      const destino = asignacionActa(destinoDe(base, x));
      const textos = Object.fromEntries(Object.entries(destino).filter(([, v]) => typeof v === 'string' && v));
      const ok = await run(async () => {
        const res = await call<{ record: Rec }>('API_LIBRO', 'files.upload', {
          ...textos,
          id: x.id,
          name: x.file.name,
          mimeType: x.file.type || 'application/pdf',
          kind: KIND_ACTA,
          title: (x.titulo.trim() || x.file.name).slice(0, 200),
          confidentiality: conf,
          ...(area ? { area } : {}),
          dataBase64: await fileToBase64(x.file),
        });
        sync.absorb('evidences', [res.record]);
        // El archivo ya quedó guardado: si esto falla, se puede corregir con «Cambiar estudiante».
        setItems((v) => v.filter((y) => y.id !== x.id));
        await sync.mutate([opDoc(res.record, { ...destino, date: todayIso() })]);
        return true;
      });
      if (!ok) break;
      n++;
    }
    setBusy(false);
    if (n) toast(n === 1 ? 'Acta guardada.' : `${n} actas guardadas.`, 'ok');
    if (n === items.length) onClose();
  };
  return (
    <Modal title="Subir actas firmadas" onClose={onClose} wide>
      <div className="field">
        <label htmlFor="ca-archivos">Archivos escaneados o fotografiados (PDF o imagen, máx. 10 MB)</label>
        <input id="ca-archivos" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp" disabled={busy} onChange={(e) => (agregar(e.target.files), (e.target.value = ''))} />
      </div>
      {items.map((x) => (
        <section key={x.id} className="ca-item" aria-label={x.file.name}>
          <header>
            <FileUp size={16} aria-hidden="true" />
            <strong>{x.file.name}</strong>
            <button type="button" className="icon" disabled={busy} aria-label={`Quitar ${x.file.name}`} onClick={() => setItems((v) => v.filter((y) => y.id !== x.id))}>
              <X size={15} aria-hidden="true" />
            </button>
          </header>
          <TextInput label="Título" value={x.titulo} onChange={(titulo) => set(x.id, { titulo })} />
          <Asignar base={base} cartas={cartas} value={x} onChange={(d) => set(x.id, d)} />
          {problema(base, x) ? <small className="muted">{problema(base, x)}</small> : null}
        </section>
      ))}
      {items.length ? (
        <Select
          label="Quién puede verlas"
          value={conf}
          onChange={setConf}
          options={[{ value: 'normal', label: 'Quienes atienden al curso' }, ...(area ? [{ value: 'area', label: `Solo ${areaLabel(area)}` }] : []), { value: 'restricted', label: 'Reservado (equipo de protocolos y quien lo sube)' }]}
        />
      ) : null}
      <div className="ca-barra fin">
        <button type="button" className="ghost" onClick={onClose} disabled={busy}>
          Cancelar
        </button>
        <button type="button" onClick={() => void guardar()} disabled={!listas || busy}>
          {busy ? 'Subiendo…' : items.length > 1 ? `Guardar ${items.length} actas` : 'Guardar acta'}
        </button>
      </div>
    </Modal>
  );
}

export function CambiarAsignacion({ base, cartas, acta, onClose }: { base: Base; cartas: Rec[]; acta: Rec; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const [d, setD] = useState<Destino>({ studentIds: estudiantesDe(acta), cartaIds: cartasDeActa(acta) });
  const falta = problema(base, d);
  const guardar = async () => {
    if (await run(() => sync.mutate([opReasignar(acta, destinoDe(base, d), user.id, Date.now())]), 'Asignación actualizada.')) onClose();
  };
  return (
    <Modal title="Cambiar estudiante del acta" onClose={onClose} wide>
      <p className="muted small">«{str(acta.title) || str(acta.file_name)}». Se conserva a quién estaba asignada antes, quién la cambió y cuándo.</p>
      <Asignar base={base} cartas={cartas} value={d} onChange={setD} />
      {falta ? <small className="muted">{falta}</small> : null}
      <div className="ca-barra fin">
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" disabled={!!falta} onClick={() => void guardar()}>
          Guardar
        </button>
      </div>
    </Modal>
  );
}
