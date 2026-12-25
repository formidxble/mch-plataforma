/** Agendar, cambiar y cerrar una cita de entrevista. */
import { useMemo, useState } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { avisosDia, citaCompleta, citadores, citasCercanas, FECHA, HORA, opAgendar, opCancelarCita, opEditarCita, opsNoAsistio } from '../../../../lib/libroEntrevistas';
import { displayName } from '../../../../lib/session';
import { newId, type Rec } from '../../../../lib/sync';
import { str, useApp, useTables } from '../../../../ui/context';
import { Modal, Select, TextInput } from '../../../../ui/kit';
import { ElegirPersonas, useDatos } from './datos';

/** Feriados y suspensiones de Actividades. */
export function useCalendario() {
  const t = useTables(['calendar_events', 'class_suspensions']);
  const events = t.data.calendar_events;
  const suspensions = t.data.class_suspensions;
  return useMemo(() => ({ events: events ?? [], suspensions: suspensions ?? [] }), [events, suspensions]);
}

/** Agenda una cita o, con `cita`, cambia su fecha, tema o participantes. */
export function CitaModal({ studentId, fecha, cita, onClose }: { studentId?: string; fecha?: string; cita?: Rec; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const d = useDatos();
  const cal = useCalendario();
  const fijo = str(cita?.scope_id) || studentId || '';
  const preset = fijo ? d.studentsById.get(fijo) : undefined;
  const [course, setCourse] = useState('');
  const [student, setStudent] = useState(fijo);
  const [f, setF] = useState({ date: str(cita?.due_date) || fecha || todayIso(), time: str(cita?.time), motivo: str(cita?.motivo), with: str(cita?.with) || 'Apoderado(a)' });
  const [personas, setPersonas] = useState<string[]>(Array.isArray(cita?.participantes) ? (cita.participantes as string[]) : []);
  const [busy, setBusy] = useState(false);
  const courseId = str(cita?.course_id) || str(preset?.course_id) || course;
  const ok = !!student && !!courseId && citaCompleta(f);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const duenio = str(cita?.responsible_id) || user.id;

  const dia = FECHA.test(f.date) ? avisosDia(f.date, cal).filter((a) => !a.courseIds.length || a.courseIds.includes(courseId)) : [];
  const cerca = FECHA.test(f.date) && HORA.test(f.time) ? citasCercanas(d.agreements, { ...(cita ? { id: cita.id } : {}), date: f.date, time: f.time, studentId: student, personas: [duenio, ...personas] }) : [];

  const guardar = async () => {
    setBusy(true);
    try {
      const op = cita ? opEditarCita(cita, { ...f, participantes: personas }, user.id, Date.now()) : opAgendar({ ...f, studentId: student, courseId, participantes: personas, userId: user.id, userName: displayName(user) }, newId);
      if (await run(() => sync.mutate([op]), cita ? 'Cita actualizada.' : 'Entrevista agendada.')) onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={cita ? 'Cambiar cita' : 'Agendar entrevista'} onClose={onClose}>
      <div className="form">
        {fijo ? (
          <p>
            <strong>{d.estudiante(fijo)}</strong> <span className="muted">{d.curso(courseId)}</span>
          </p>
        ) : (
          <>
            <Select label="Curso" value={course} placeholder="Elegir curso…" onChange={(v) => (setCourse(v), setStudent(''))} options={d.courses.map((c) => ({ value: c.id, label: str(c.name) }))} />
            <Select label="Estudiante" value={student} placeholder="Elegir estudiante…" onChange={setStudent} options={d.students.filter((x) => x.course_id === course).map((x) => ({ value: x.id, label: d.estudiante(x.id) }))} />
          </>
        )}
        <div className="row wrap">
          <TextInput label="Fecha" type="date" value={f.date} onChange={set('date')} />
          <TextInput label="Hora" type="time" value={f.time} onChange={set('time')} />
        </div>
        {dia.map((a, i) => (
          <p key={i} className="alert warn">
            {a.tipo === 'fin_de_semana' ? 'Es fin de semana.' : `Ese día no hay clases: ${a.label}.`}
          </p>
        ))}
        {cerca.length ? (
          <p className="alert warn">
            Hay otra entrevista a esa hora: {cerca.map((a) => `${str(a.time)} ${d.estudiante(a.scope_id)}`).join(', ')}.
          </p>
        ) : null}
        <TextInput label="Con quién" value={f.with} onChange={set('with')} />
        <TextInput label="Motivo" value={f.motivo} onChange={set('motivo')} />
        <ElegirPersonas label="Funcionarios que también participan" d={d} value={personas} onChange={setPersonas} excluir={[duenio]} />
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={() => void guardar()} disabled={!ok || busy}>
            {cita ? 'Guardar' : 'Agendar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** El apoderado no asistió (con o sin fecha nueva) o la cita se cancela. */
export function CerrarCitaModal({ cita, cancelar, onClose }: { cita: Rec; cancelar?: boolean; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const d = useDatos();
  const cal = useCalendario();
  const [motivo, setMotivo] = useState('');
  const [otra, setOtra] = useState(false);
  const [n, setN] = useState({ date: '', time: str(cita.time) });
  const [busy, setBusy] = useState(false);
  const ok = cancelar ? motivo.trim().length > 2 : !otra || (FECHA.test(n.date) && HORA.test(n.time) && n.date >= todayIso());
  const dia = otra && FECHA.test(n.date) ? avisosDia(n.date, cal).filter((a) => !a.courseIds.length || a.courseIds.includes(str(cita.course_id))) : [];
  const guardar = async () => {
    setBusy(true);
    try {
      const ops = cancelar ? [opCancelarCita(cita, motivo, user.id, Date.now())] : opsNoAsistio(cita, { motivo, nueva: otra ? n : null }, user.id, Date.now(), newId);
      if (await run(() => sync.mutate(ops), cancelar ? 'Cita cancelada.' : otra ? 'Inasistencia registrada y entrevista reagendada.' : 'Inasistencia registrada.')) onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={cancelar ? 'Cancelar cita' : 'No asistió a la entrevista'} onClose={onClose}>
      <div className="form">
        <p>
          <strong>{d.estudiante(cita.scope_id)}</strong>{' '}
          <span className="muted">
            {formatDate(cita.due_date)} {str(cita.time)} · {citadores(cita).map(d.persona).filter(Boolean).join(', ')}
          </span>
        </p>
        <TextInput label={cancelar ? 'Motivo' : 'Motivo u observación (opcional)'} value={motivo} onChange={setMotivo} />
        {cancelar ? null : (
          <>
            <label className="check">
              <input type="checkbox" checked={otra} onChange={(e) => setOtra(e.target.checked)} /> Reagendar ahora
            </label>
            {otra ? (
              <div className="row wrap">
                <TextInput label="Nueva fecha" type="date" value={n.date} onChange={(v) => setN((x) => ({ ...x, date: v }))} />
                <TextInput label="Nueva hora" type="time" value={n.time} onChange={(v) => setN((x) => ({ ...x, time: v }))} />
              </div>
            ) : null}
            {dia.length ? <p className="alert warn">Ese día no hay clases: {dia.map((a) => a.label).join(', ')}.</p> : null}
          </>
        )}
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Volver
          </button>
          <button onClick={() => void guardar()} disabled={!ok || busy}>
            {cancelar ? 'Cancelar la cita' : 'Guardar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
