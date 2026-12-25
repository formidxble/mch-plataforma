/** Formulario de atención de enfermería, con los datos del accidente escolar cuando corresponde. */
import { useState } from 'react';
import { DESTINOS, faltan, formDe, formVacio, MOTIVOS_RAPIDOS, opAtencion } from '../../../../lib/libroEnfermeria';
import { nombreLista } from '../../../../lib/libroRegistro';
import { newId, type Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Check, Select, TextArea, TextInput } from '../../ui';
import { BuscarEstudiante } from '../asistencia/comun';
import { horaActual, type DatosEnf } from './comun';

export function FormAtencion({ d, area, soloAccidente, prev, onListo }: { d: DatosEnf; area: string; soloAccidente?: boolean; prev?: Rec; onListo?: (id: string, accidente: boolean) => void }) {
  const { sync, run } = useApp();
  const nuevo = () => ({ ...formVacio(d.today, horaActual()), accidente: !!soloAccidente });
  const [student, setStudent] = useState(str(prev?.student_id));
  const [f, setF] = useState(() => (prev ? formDe(prev) : nuevo()));
  const [busy, setBusy] = useState(false);
  const [intento, setIntento] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const setG = (p: Partial<typeof f.seguro>) => setF((x) => ({ ...x, seguro: { ...x.seguro, ...p } }));
  const x = d.student.get(student);
  const faltantes = faltan(f);
  const guardar = async () => {
    setIntento(true);
    if (!x || faltantes.length) return;
    const id = prev?.id ?? newId('sev_');
    setBusy(true);
    const ok = await run(async () => (await sync.mutate([opAtencion(f, { id, area, studentId: x.id, courseId: str(prev?.course_id) || str(x.course_id), ...(prev ? { prev } : {}) })]), true), f.accidente ? 'Accidente guardado.' : 'Atención guardada.');
    setBusy(false);
    if (!ok) return;
    if (!prev) {
      setStudent('');
      setF(nuevo());
      setIntento(false);
    }
    onListo?.(id, f.accidente);
  };
  return (
    <div className="form">
      {prev ? (
        <p>
          <strong>{nombreLista(x)}</strong> <span className="muted">{str(d.course.get(str(prev.course_id))?.name)}</span>
        </p>
      ) : (
        <BuscarEstudiante d={d} value={student} onChange={setStudent} />
      )}
      {x ? (
        <>
          <div className="row wrap">
            <TextInput label="Fecha" type="date" value={f.date} onChange={(date) => set({ date })} />
            <TextInput label="Hora de atención" type="time" value={f.hora} onChange={(hora) => set({ hora })} />
          </div>
          <TextInput label="Motivo de consulta" value={f.motivo} onChange={(motivo) => set({ motivo })} />
          <div className="enf-chips" aria-label="Motivos frecuentes">
            {MOTIVOS_RAPIDOS.map((m) => (
              <button key={m} type="button" className={f.motivo === m ? 'on' : ''} aria-pressed={f.motivo === m} onClick={() => set({ motivo: m })}>
                {m}
              </button>
            ))}
          </div>
          <TextArea label="Atención realizada" value={f.intervencion} onChange={(intervencion) => set({ intervencion })} rows={3} />
          <Select label="Después de la atención" value={f.destino} onChange={(destino) => set({ destino })} placeholder="Sin indicar" options={DESTINOS.map((v) => ({ value: v, label: v }))} />
          <Check label="Se avisó al apoderado" checked={f.aviso} onChange={(aviso) => set({ aviso })} />
          <Check label="Es un accidente escolar" checked={f.accidente} onChange={(accidente) => set({ accidente })} disabled={!!soloAccidente} />
          {f.accidente ? (
            <fieldset className="asis-cert">
              <legend>Accidente escolar</legend>
              <div className="form">
                <div className="row wrap">
                  <TextInput label="Hora del accidente" type="time" value={f.seguro.hora} onChange={(hora) => setG({ hora })} />
                  <Select label="Tipo" value={f.seguro.tipo} onChange={(tipo) => setG({ tipo })} placeholder="Sin indicar" options={[{ value: 'escolar', label: 'En el establecimiento' }, { value: 'trayecto', label: 'De trayecto' }]} />
                  <TextInput label="Lugar" value={f.seguro.lugar} onChange={(lugar) => setG({ lugar })} placeholder="Patio, sala, gimnasio…" />
                </div>
                <TextArea label="Circunstancias" value={f.seguro.circunstancias} onChange={(circunstancias) => setG({ circunstancias })} rows={3} />
                <TextArea label="Testigos (un nombre por línea)" value={f.seguro.testigos} onChange={(testigos) => setG({ testigos })} rows={2} />
                <Select label="Seguro escolar" value={f.seguro.activado} onChange={(v) => setG({ activado: v as 'si' | 'no' | '' })} placeholder="Por definir" options={[{ value: 'si', label: 'Se activa' }, { value: 'no', label: 'No se activa' }]} />
              </div>
            </fieldset>
          ) : null}
          <Check label="Registro sensible: solo enfermería y el equipo de convivencia ven el detalle" checked={f.sensible} onChange={(sensible) => set({ sensible })} />
          {intento && faltantes.length ? <p className="error-text small">Falta: {faltantes.join(', ')}.</p> : null}
          <div className="row end">
            <button type="button" className="lib-primary" disabled={busy} onClick={() => void guardar()}>
              {busy ? 'Guardando…' : prev ? 'Guardar cambios' : f.accidente ? 'Registrar accidente' : 'Registrar atención'}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
