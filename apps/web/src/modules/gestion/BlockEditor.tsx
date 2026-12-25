/**
 * Bloque de horario (`schedule_blocks`): editor para `core.gestion_edit` (crear, editar y eliminar con
 * `expectedRev`; eliminar es borrado lógico en el motor) y ficha de solo lectura para el resto.
 */
import { useState } from 'react';
import { toMin } from '../../lib/cobertura';
import { BLOCK_KINDS, blockKind, bySpaceOrder, dayNum, DIAS, ownFields, sortCourses } from '../../lib/horarios';
import { shortName } from '../../lib/semana';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Modal, Select, TextInput } from '../../ui/kit';

export interface BlockDefaults {
  day: number;
  start: string;
  end: string;
  user_id?: string;
  course_id?: string;
  space_id?: string;
}

interface Lists {
  users: Rec[];
  courses: Rec[];
  spaces: Rec[];
}

export function BlockEditor({ record, defaults, users, courses, spaces, onClose }: Lists & { record: Rec | null; defaults?: BlockDefaults; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({
    user_id: str(record?.user_id) || defaults?.user_id || '',
    type: str(record?.type) || 'clase',
    day: String(dayNum(record?.day) || defaults?.day || 1),
    start: str(record?.start) || defaults?.start || '08:00',
    end: str(record?.end) || defaults?.end || '08:45',
    course_id: str(record?.course_id) || defaults?.course_id || '',
    space_id: str(record?.space_id) || defaults?.space_id || '',
    subject: str(record?.subject),
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const badTime = !(toMin(f.start) < toMin(f.end));
  const people = users.filter((u) => u.status !== 'inactive' && !u.deleted_at).sort((a, b) => shortName(a).localeCompare(shortName(b), 'es'));

  const save = async () => {
    if (badTime) return;
    const data = { ...(record ? ownFields(record) : {}), user_id: f.user_id, type: f.type, day: Number(f.day), start: f.start, end: f.end, course_id: f.course_id, space_id: f.space_id, subject: f.subject.trim() };
    const ok = await run(() => sync.mutate([{ table: 'schedule_blocks', op: 'upsert', id: record?.id ?? newId('blk_'), expectedRev: record?.rev ?? 0, data }]), record ? 'Bloque actualizado.' : 'Bloque creado.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Eliminar este bloque del horario?')) return;
    const ok = await run(() => sync.mutate([{ table: 'schedule_blocks', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Bloque eliminado.');
    if (ok) onClose();
  };

  return (
    <Modal title={record ? 'Editar bloque' : 'Nuevo bloque'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <Select label="Funcionario/a" value={f.user_id} onChange={set('user_id')} placeholder="— Por asignar —" options={people.map((u) => ({ value: u.id, label: shortName(u) }))} />
          <Select label="Tipo de actividad" value={f.type} onChange={set('type')} options={Object.entries(BLOCK_KINDS).map(([value, k]) => ({ value, label: k.label }))} />
        </div>
        <div className="row wrap">
          <Select label="Día" value={f.day} onChange={set('day')} options={[1, 2, 3, 4, 5].map((d) => ({ value: String(d), label: DIAS[d]! }))} />
          <TextInput label="Inicio" type="time" value={f.start} onChange={set('start')} />
          <TextInput label="Fin" type="time" value={f.end} onChange={set('end')} error={badTime ? 'Debe ser posterior al inicio' : undefined} />
        </div>
        <div className="row wrap">
          <Select label="Curso" value={f.course_id} onChange={set('course_id')} placeholder="— Sin curso —" options={sortCourses(courses).map((c) => ({ value: c.id, label: str(c.name) || c.id }))} />
          <Select label="Sala" value={f.space_id} onChange={set('space_id')} placeholder="— Sin sala —" options={spaces.filter((x) => !x.deleted_at).sort(bySpaceOrder).map((x) => ({ value: x.id, label: str(x.name) }))} />
        </div>
        <TextInput label="Asignatura / detalle" value={f.subject} onChange={set('subject')} />
        <div className="row between">
          {record ? (
            <button className="ghost danger" onClick={remove}>
              Eliminar
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={save} disabled={badTime}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Ficha de solo lectura de un bloque (sin permiso de edición). */
export function BlockInfo({ record, users, courses, spaces, onClose }: Lists & { record: Rec; onClose: () => void }) {
  const k = blockKind(record.type);
  const course = courses.find((c) => c.id === record.course_id);
  const sala = spaces.find((x) => x.id === (str(record.space_id) || str(course?.sala_id)));
  return (
    <Modal title="Bloque" onClose={onClose}>
      <div className="org">
        <div className="sel flat">
          <div className="stat grow2">
            <b>{course ? str(course.name) : k.label}</b>
            <small>{str(record.subject)}</small>
          </div>
          <div className="stat">
            <b>{DIAS[dayNum(record.day)] ?? ''}</b>
            <small>
              {str(record.start)}–{str(record.end)}
            </small>
          </div>
        </div>
        <p>
          <b>{shortName(users.find((u) => u.id === record.user_id)) || 'Por asignar'}</b>
          <br />
          <span className="muted">
            {k.label}
            {sala ? ` · ${str(sala.name)}` : ''}
          </span>
        </p>
      </div>
    </Modal>
  );
}
