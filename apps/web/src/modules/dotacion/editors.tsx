/** Ventanas de edición compartidas por las pantallas de Mantenimiento: ficha del docente y asignación. */
import { useState } from 'react';
import { contractTotal, fmtN, HOUR_TYPES, hoursOf, type HourKey, type HourType } from '../../lib/dotacion';
import type { Asignatura, Curso, Espacio } from '../../lib/mantenimiento';
import { DIAS, noDisponible, type NoDisponible } from '../../lib/horarioDocente';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Check, Modal, Select, TextArea, TextInput } from '../../ui/kit';

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const DOT: Record<HourType, string> = { SR: 'dot-sr', SEP: 'dot-sep', PIE: 'dot-pie' };

export function Dot({ type }: { type: HourType }) {
  return <span className={`hdot ${DOT[type]}`} aria-hidden="true" />;
}

const HOUR_LABEL: Record<HourKey, string> = { sr_tit: 'SR titular', sr_cta: 'SR contrata', sep_tit: 'SEP titular', sep_cta: 'SEP contrata', pie_tit: 'PIE titular', pie_cta: 'PIE contrata' };

export function TeacherEditor({ anio, record, users, onClose, preset, title }: { anio: number; record: Rec | null; users: Rec[]; onClose: () => void; preset?: { depto?: string }; title?: string }) {
  const { sync, run } = useApp();
  const h0 = record ? hoursOf(record) : null;
  const [f, setF] = useState({
    nombre: str(record?.nombre),
    codigo: str(record?.codigo),
    user_id: str(record?.user_id),
    depto: str(record?.depto) || (preset?.depto ?? ''),
    ciclo: str(record?.ciclo),
    vacante: record?.vacante === true,
    obs: str(record?.obs),
    otras: str(record?.otras),
    no_disponible: noDisponible(record ?? undefined),
    horas: Object.fromEntries(Object.keys(HOUR_LABEL).map((k) => [k, h0 ? fmtN(h0[k as HourKey]).replace(/^0$/, '') : ''])) as Record<HourKey, string>,
  });
  const parse = (v: string) => (v.trim() === '' ? 0 : Number(v.replace(',', '.')));
  const horas = Object.fromEntries(Object.entries(f.horas).map(([k, v]) => [k, parse(v)])) as Record<HourKey, number>;
  const hoursOk = Object.values(horas).every((n) => Number.isFinite(n) && n >= 0 && n <= 44);
  const total = contractTotal({ id: 'x', rev: 0, horas });
  const totalOk = total <= 60;
  const ndOk = f.no_disponible.every((x) => x.ini && x.fin && x.ini < x.fin);
  const setNd = (i: number, patch: Partial<NoDisponible>) => setF((x) => ({ ...x, no_disponible: x.no_disponible.map((y, k) => (k === i ? { ...y, ...patch } : y)) }));
  const teachers = users.filter((u) => u.status !== 'inactive').sort((a, b) => `${str(a.apellidos)} ${str(a.nombres)}`.localeCompare(`${str(b.apellidos)} ${str(b.nombres)}`, 'es'));
  const linkUser = (id: string) => {
    const u = users.find((x) => x.id === id);
    setF((x) => ({ ...x, user_id: id, nombre: u && !x.nombre ? `${str(u.nombres)} ${str(u.apellidos)}`.trim() : x.nombre }));
  };
  const save = async () => {
    const id = record?.id ?? newId('stt_');
    const data = { ...(record ?? {}), anio, nombre: f.nombre.trim(), codigo: f.codigo.trim(), user_id: f.user_id, depto: f.depto.trim(), ciclo: f.ciclo.trim(), vacante: f.vacante, obs: f.obs, otras: f.otras, no_disponible: f.no_disponible, horas };
    const ok = await run(() => sync.mutate([{ table: 'staffing_teachers', op: 'upsert', id, expectedRev: record?.rev ?? 0, data }]), 'Docente guardado.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Quitar a este docente de la dotación del año? Sus asignaciones quedan sin docente.')) return;
    const ok = await run(() => sync.mutate([{ table: 'staffing_teachers', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Docente quitado.');
    if (ok) onClose();
  };
  return (
    <Modal title={title ?? (record ? 'Ficha del docente' : 'Nuevo docente')} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <TextInput label="Nombre" value={f.nombre} onChange={(v) => setF((x) => ({ ...x, nombre: v }))} />
          <TextInput label="Código (como en la dotación, opcional)" value={f.codigo} placeholder="APELLIDO-N" onChange={(v) => setF((x) => ({ ...x, codigo: v }))} />
          <Select label="Cuenta en la plataforma" value={f.user_id} placeholder="Sin cuenta" onChange={linkUser} options={teachers.map((u) => ({ value: u.id, label: `${str(u.apellidos)} ${str(u.nombres)}`.trim() || str(u.email) }))} />
        </div>
        <div className="row wrap">
          <TextInput label="Departamento" value={f.depto} onChange={(v) => setF((x) => ({ ...x, depto: v }))} />
          <TextInput label="Ciclo" value={f.ciclo} onChange={(v) => setF((x) => ({ ...x, ciclo: v }))} />
        </div>
        <Check label="Cargo vacante" checked={f.vacante} onChange={(v) => setF((x) => ({ ...x, vacante: v }))} />
        <fieldset className="hours-grid">
          <legend>Horas de contrato (total {fmtN(total)} de 44)</legend>
          {(Object.keys(HOUR_LABEL) as HourKey[]).map((k) => (
            <TextInput key={k} label={HOUR_LABEL[k]} value={f.horas[k]} onChange={(v) => setF((x) => ({ ...x, horas: { ...x.horas, [k]: v } }))} />
          ))}
        </fieldset>
        {!hoursOk || !totalOk ? <div className="alert warn">Cada tipo de hora debe estar entre 0 y 44, y el total no puede superar 60.</div> : total > 44 ? <div className="alert warn">El contrato total supera las 44 horas semanales: revise la ficha.</div> : null}
        <TextArea label="Otras funciones" value={f.otras} onChange={(v) => setF((x) => ({ ...x, otras: v }))} rows={2} />
        <fieldset className="m-nd">
          <legend>No disponible (los horarios no usan estas horas)</legend>
          {f.no_disponible.map((x, i) => (
            <div key={i} className="m-nd__row" role="group" aria-label={`No disponible ${i + 1}`}>
              <select aria-label="Día" value={x.dia} onChange={(e) => setNd(i, { dia: Number(e.target.value) })}>
                {DIAS.map((d, k) => (
                  <option key={d} value={k}>
                    {d}
                  </option>
                ))}
              </select>
              <input type="time" aria-label="Desde" value={x.ini} onChange={(e) => setNd(i, { ini: e.target.value })} />
              <input type="time" aria-label="Hasta" value={x.fin} onChange={(e) => setNd(i, { fin: e.target.value })} />
              <input aria-label="Motivo" placeholder="Motivo (opcional)" maxLength={80} value={x.motivo} onChange={(e) => setNd(i, { motivo: e.target.value })} />
              <button type="button" className="ghost danger" onClick={() => setF((y) => ({ ...y, no_disponible: y.no_disponible.filter((_, k) => k !== i) }))}>
                Quitar
              </button>
            </div>
          ))}
          <button type="button" className="ghost" disabled={f.no_disponible.length >= 30} onClick={() => setF((x) => ({ ...x, no_disponible: [...x.no_disponible, { dia: 0, ini: '08:00', fin: '13:00', motivo: '' }] }))}>
            Agregar horario no disponible
          </button>
          {ndOk ? null : <div className="alert warn">En cada horario, «Hasta» debe ser posterior a «Desde».</div>}
        </fieldset>
        <TextArea label="Observaciones" value={f.obs} onChange={(v) => setF((x) => ({ ...x, obs: v }))} rows={2} />
        <div className="row between">
          {record ? (
            <button className="ghost danger" onClick={remove}>
              Quitar de la dotación
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={save} disabled={!f.nombre.trim() || !hoursOk || !totalOk || !ndOk}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export interface AssignmentPreset {
  asignatura?: string;
  cursos?: string[];
  franja?: string;
  horas?: number;
  docente_id?: string;
}

export interface TeacherOption {
  id: string;
  label: string;
  apellido: string;
}

export function AssignmentEditor({ anio, record, preset, teachers, courses, subjects, spaces, onClose }: { anio: number; record: Rec | null; preset?: AssignmentPreset; teachers: TeacherOption[]; courses: Pick<Curso, 'id' | 'nombre' | 'ciclo'>[]; subjects: Pick<Asignatura, 'id' | 'nombre'>[]; spaces?: Pick<Espacio, 'id' | 'nombre'>[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({
    asignatura: str(record?.asignatura) || preset?.asignatura || 'len',
    nombre: str(record?.nombre),
    tipo: (str(record?.tipo) || 'SR') as HourType,
    horas: record ? fmtN(Number(record.horas) || 0) : preset?.horas ? fmtN(preset.horas) : '',
    cursos: record ? arr(record.cursos) : (preset?.cursos ?? []),
    docente_id: record ? str(record.docente_id) : (preset?.docente_id ?? ''),
    franja: record ? str(record.franja) : (preset?.franja ?? ''),
    horas_franja: record && record.horas_franja !== null && record.horas_franja !== undefined ? fmtN(Number(record.horas_franja) || 0) : '',
    espacio: str(record?.espacio),
  });
  const horas = Number(f.horas.replace(',', '.'));
  const horasFranja = f.horas_franja.trim() === '' ? null : Number(f.horas_franja.replace(',', '.'));
  const valid = f.cursos.length > 0 && Number.isFinite(horas) && horas > 0 && horas <= 44 && (horasFranja === null || (Number.isFinite(horasFranja) && horasFranja >= 0 && horasFranja <= 44));
  const ciclos = [...new Set(courses.map((c) => c.ciclo))];
  const toggle = (id: string) => setF((x) => ({ ...x, cursos: x.cursos.includes(id) ? x.cursos.filter((c) => c !== id) : [...x.cursos, id] }));
  const save = async () => {
    const id = record?.id ?? newId('sta_');
    const data = { ...(record ?? {}), anio, asignatura: f.asignatura, nombre: f.nombre.trim(), tipo: f.tipo, horas, cursos: f.cursos, docente_id: f.docente_id, franja: f.franja.trim(), horas_franja: f.franja.trim() ? horasFranja : null, espacio: f.espacio };
    const ok = await run(() => sync.mutate([{ table: 'staffing_assignments', op: 'upsert', id, expectedRev: record?.rev ?? 0, data }]), 'Asignación guardada.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!record) return;
    const ok = await run(() => sync.mutate([{ table: 'staffing_assignments', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Asignación eliminada.');
    if (ok) onClose();
  };
  return (
    <Modal title={record ? 'Editar asignación' : 'Nueva asignación'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <Select label="Asignatura" value={f.asignatura} onChange={(v) => setF((x) => ({ ...x, asignatura: v }))} options={subjects.map((s) => ({ value: s.id, label: s.nombre }))} />
          <TextInput label="Nombre (electivo o taller, opcional)" value={f.nombre} onChange={(v) => setF((x) => ({ ...x, nombre: v }))} />
        </div>
        <div className="row wrap">
          <TextInput label="Horas" value={f.horas} onChange={(v) => setF((x) => ({ ...x, horas: v }))} />
          <div className="field">
            <span className="field-label">Tipo de hora</span>
            <span className="seg-buttons" role="group" aria-label="Tipo de hora">
              {HOUR_TYPES.map((ty) => (
                <button key={ty} className={`seg-btn ${f.tipo === ty ? 'on' : ''}`} aria-pressed={f.tipo === ty} onClick={() => setF((x) => ({ ...x, tipo: ty }))}>
                  <Dot type={ty} />
                  {ty}
                </button>
              ))}
            </span>
          </div>
          <Select label="Docente" value={f.docente_id} placeholder="Sin docente" onChange={(v) => setF((x) => ({ ...x, docente_id: v }))} options={teachers.slice().sort((a, b) => a.apellido.localeCompare(b.apellido, 'es')).map((r) => ({ value: r.id, label: r.label }))} />
        </div>
        <div className="field">
          <span className="field-label">Cursos ({f.cursos.length})</span>
          {courses.length === 0 ? <p className="small muted">Este año aún no tiene cursos configurados.</p> : null}
          {ciclos.map((ci) => (
            <div key={ci || 'sin-ciclo'} className="chips-row" role="group" aria-label={ci || 'Cursos'}>
              {courses
                .filter((c) => c.ciclo === ci)
                .map((c) => (
                  <button key={c.id} className={`chip ${f.cursos.includes(c.id) ? 'active' : ''}`} aria-pressed={f.cursos.includes(c.id)} onClick={() => toggle(c.id)}>
                    {c.nombre}
                  </button>
                ))}
            </div>
          ))}
        </div>
        <div className="row wrap">
          <TextInput label="Franja (electivos o grupos que van a la misma hora, opcional)" value={f.franja} onChange={(v) => setF((x) => ({ ...x, franja: v }))} />
          {f.franja.trim() ? <TextInput label="Horas de la franja en el horario (opcional)" value={f.horas_franja} onChange={(v) => setF((x) => ({ ...x, horas_franja: v }))} /> : null}
          {spaces?.length ? <Select label="Sala (opcional)" value={f.espacio} placeholder="Según la asignatura o el curso" onChange={(v) => setF((x) => ({ ...x, espacio: v }))} options={spaces.map((e) => ({ value: e.id, label: e.nombre }))} /> : null}
        </div>
        <div className="row between">
          {record ? (
            <button className="ghost danger" onClick={remove}>
              Eliminar asignación
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={save} disabled={!valid}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
