/** Cursos, sedes, espacios y bloques del año planificado (todo en `staffing_config`). */
import { Clock, FileText, Plus, Trash2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  addPeriod,
  BLOCK_OPTIONS,
  courseCapacity,
  courseUnitHours,
  editPeriod,
  jefeCurso,
  jornadaRows,
  parsePeriods,
  ROOM_TYPES,
  SEDE_MATRIZ,
  shortId,
  type Curso,
  type Espacio,
  type PlanConfig,
} from '../../lib/mantenimiento';
import { str, useApp } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { assignmentData } from './Asignacion';
import { Chip, MantPage, MTabs, Note } from './parts';
import { useStaffing, type Staffing } from './useStaffing';

const TABS = [
  { id: 'cursos', label: 'Cursos' },
  { id: 'sedes', label: 'Sedes' },
  { id: 'espacios', label: 'Espacios físicos' },
  { id: 'asignaturas', label: 'Asignaturas' },
  { id: 'jornadas', label: 'Bloques de horas' },
];

export function CursosSedes() {
  const s = useStaffing();
  const [tab, setTab] = useState('cursos');
  const [sedeFilter, setSedeFilter] = useState('');
  return (
    <MantPage title="Cursos, sedes, espacios y bloques" lede="Jornada, sala propia y profesor/a jefe de cada curso; sedes del establecimiento, sus espacios físicos y los bloques horarios de cada jornada.">
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      <MTabs tabs={TABS} value={tab} onChange={setTab} label="Sección" />
      {tab === 'cursos' ? <CursosTab s={s} /> : null}
      {tab === 'sedes' ? (
        <SedesTab
          s={s}
          onSpaces={(id) => {
            setSedeFilter(id);
            setTab('espacios');
          }}
        />
      ) : null}
      {tab === 'espacios' ? <EspaciosTab s={s} filter={sedeFilter} setFilter={setSedeFilter} /> : null}
      {tab === 'asignaturas' ? <AsignaturasTab s={s} /> : null}
      {tab === 'jornadas' ? <JornadasTab s={s} /> : null}
    </MantPage>
  );
}

/** Texto que se guarda al salir del campo. */
function TextCell({ label, value, onSave, placeholder, required }: { label: string; value: string; onSave: (v: string) => unknown; placeholder?: string; required?: boolean }) {
  return (
    <input
      key={value}
      className="m-input"
      aria-label={label}
      defaultValue={value}
      placeholder={placeholder}
      onBlur={(e) => {
        const v = e.target.value.trim();
        if (v === value || (required && !v)) {
          e.target.value = value;
          return;
        }
        void onSave(v);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function NumCell({ label, value, onSave, min = 0, max = 999, step = 1 }: { label: string; value: number; onSave: (v: number) => unknown; min?: number; max?: number; step?: number }) {
  const shown = value ? String(value) : '';
  return (
    <input
      key={shown}
      className="m-input m-input--num"
      type="number"
      min={min}
      max={max}
      step={step}
      aria-label={label}
      defaultValue={shown}
      onBlur={(e) => {
        const t = e.target.value.trim();
        const v = t === '' ? 0 : Number(t);
        if (t === shown || !Number.isFinite(v) || v < min || v > max) {
          e.target.value = shown;
          return;
        }
        void onSave(v);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

const patchList = <T extends { id: string }>(list: T[], id: string, patch: Partial<T>) => list.map((x) => (x.id === id ? { ...x, ...patch } : x));

function CursosTab({ s }: { s: Staffing }) {
  const { plan, assignments, units } = s;
  const [adding, setAdding] = useState(false);
  const multiSede = plan.sedes.length > 1;
  const sedeName = (id: string) => plan.sedes.find((x) => x.id === id)?.nombre ?? '';
  const setCourse = (id: string, patch: Partial<Curso>) => s.saveConfig((p) => ({ ...p, cursos: patchList(p.cursos, id, patch) }));
  const setJefe = async (c: Curso, docente: string) => {
    // Como en la planilla: el profesor/a jefe es quien hace Orientación en el curso.
    const ori = assignments.find((a) => a.asignatura === 'ori' && (Array.isArray(a.cursos) ? a.cursos : []).length === 1 && (a.cursos as string[])[0] === c.id);
    if (ori) await s.mutate([{ table: 'staffing_assignments', op: 'upsert', id: ori.id, expectedRev: ori.rev, data: { ...assignmentData(ori), docente_id: docente } }]);
    await setCourse(c.id, { jefe: docente });
  };
  const teachers = s.teachers.filter((t) => t.vacante !== true).sort((a, b) => str(a.nombre).localeCompare(str(b.nombre), 'es'));
  return (
    <section className="m-panel">
      {plan.cursos.length === 0 ? (
        <p className="m-empty">Este año aún no tiene cursos. Agréguelos o importe la DOTACIÓN.</p>
      ) : (
        <div className="m-table-wrap">
          <table className="m-table m-table--dense m-form-table">
            <thead>
              <tr>
                <th>Curso</th>
                <th>Jornada</th>
                <th>Sala</th>
                <th>Sede</th>
                <th>Profesor/a jefe</th>
                <th>Plan</th>
                <th className="t-num">En horario</th>
                <th className="t-num">Capacidad</th>
              </tr>
            </thead>
            <tbody>
              {plan.cursos.map((c) => {
                const h = courseUnitHours(units, c.id);
                const cap = courseCapacity(plan, c);
                const sala = plan.espacios.find((e) => e.id === c.sala);
                return (
                  <tr key={c.id}>
                    <td className="w-curso">
                      <TextCell label={`Nombre de ${c.nombre}`} value={c.nombre} required onSave={(v) => setCourse(c.id, { nombre: v })} />
                    </td>
                    <td className="w-jornada">
                      <select className="m-input" aria-label={`Jornada de ${c.nombre}`} value={c.jornada} onChange={(e) => void setCourse(c.id, { jornada: e.target.value })}>
                        {plan.jornadas.map((j) => (
                          <option key={j.id} value={j.id}>
                            {j.nombre}
                          </option>
                        ))}
                        {plan.jornadas.some((j) => j.id === c.jornada) ? null : <option value={c.jornada}>{c.jornada || '—'}</option>}
                      </select>
                    </td>
                    <td className="w-sala">
                      <select className="m-input" aria-label={`Sala de ${c.nombre}`} value={c.sala} onChange={(e) => void setCourse(c.id, { sala: e.target.value })}>
                        <option value="">—</option>
                        {plan.espacios.map((e) => (
                          <option key={e.id} value={e.id}>
                            {multiSede ? `${e.nombre} (${sedeName(e.sede)})` : e.nombre}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="small">{sala ? sedeName(sala.sede) : '—'}</td>
                    <td className="w-jefe">
                      <select className="m-input" aria-label={`Profesor/a jefe de ${c.nombre}`} value={jefeCurso(c, assignments)} onChange={(e) => void setJefe(c, e.target.value)}>
                        <option value="">—</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {str(t.nombre)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="w-plan">
                      <NumCell label={`Horas del plan de ${c.nombre}`} value={c.horas_plan} max={60} onSave={(v) => setCourse(c.id, { horas_plan: v })} />
                    </td>
                    <td className="t-num">{h}</td>
                    <td className={`t-num ${h > cap ? 'is-high' : ''}`}>{cap}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="m-actions m-actions--left">
        <button className="m-btn m-btn--sm" onClick={() => setAdding(true)}>
          <Plus size={15} aria-hidden="true" /> Agregar curso
        </button>
      </div>
      <Note>"Capacidad" son los bloques de la jornada en la semana. Si "En horario" la supera, no caben todas las horas.</Note>
      {adding ? <NewCourse s={s} onClose={() => setAdding(false)} /> : null}
    </section>
  );
}

function NewCourse({ s, onClose }: { s: Staffing; onClose: () => void }) {
  const ciclos = [...new Set(s.plan.cursos.map((c) => c.ciclo).filter(Boolean))];
  const [nombre, setNombre] = useState('');
  const [ciclo, setCiclo] = useState(ciclos.includes('Media') ? 'Media' : (ciclos[0] ?? 'Media'));
  const save = async () => {
    const n = nombre.trim();
    if (!n) return;
    const ok = await s.saveConfig((p) => {
      const id = shortId('c', p.cursos.map((c) => c.id));
      const orden = Math.max(0, ...p.cursos.map((c) => c.orden)) + 1;
      return { ...p, cursos: [...p.cursos, { id, nombre: n, ciclo, orden, jornada: p.jornadas[0]?.id ?? '', horas_plan: 0, sala: '', jefe: '', sin_clases: [] }] };
    }, 'Curso agregado.');
    if (ok) onClose();
  };
  return (
    <Modal title="Agregar curso" onClose={onClose}>
      <div className="m-grid-2 m-grid-2--form">
        <label className="m-field">
          <span className="m-field__label">Nombre</span>
          <input className="m-input" placeholder="Ej.: 1° Medio D" value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus />
        </label>
        <label className="m-field">
          <span className="m-field__label">Ciclo</span>
          <input className="m-input" list="m-ciclos" value={ciclo} onChange={(e) => setCiclo(e.target.value)} />
          <datalist id="m-ciclos">
            {ciclos.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
      </div>
      <div className="row end">
        <button className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button onClick={() => void save()} disabled={!nombre.trim()}>
          Agregar
        </button>
      </div>
    </Modal>
  );
}

function SedesTab({ s, onSpaces }: { s: Staffing; onSpaces: (id: string) => void }) {
  const { plan } = s;
  const [adding, setAdding] = useState(false);
  const remove = (id: string) => {
    const n = plan.espacios.filter((e) => e.sede === id).length;
    if (!window.confirm(`¿Eliminar la sede ${plan.sedes.find((x) => x.id === id)?.nombre ?? ''}?${n ? ` Sus ${n} espacios pasarán a Sede Matriz.` : ''}`)) return;
    void s.saveConfig((p) => ({ ...p, sedes: p.sedes.filter((x) => x.id !== id), espacios: p.espacios.map((e) => (e.sede === id ? { ...e, sede: SEDE_MATRIZ } : e)) }), 'Sede eliminada.');
  };
  return (
    <section className="m-panel">
      <div className="m-table-wrap">
        <table className="m-table m-form-table">
          <thead>
            <tr>
              <th>Nombre de la sede</th>
              <th>Dirección / referencia</th>
              <th title="Minutos mínimos de traslado al cambiar desde o hacia otra sede">Traslado (min)</th>
              <th>Espacios</th>
              <th>Cursos asignados</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {plan.sedes.map((sd) => {
              const esps = plan.espacios.filter((e) => (e.sede || SEDE_MATRIZ) === sd.id);
              const ids = new Set(esps.map((e) => e.id));
              const curs = plan.cursos.filter((c) => ids.has(c.sala));
              return (
                <tr key={sd.id}>
                  <td className="w-sede">
                    <TextCell label="Nombre de la sede" value={sd.nombre} required onSave={(v) => s.saveConfig((p) => ({ ...p, sedes: patchList(p.sedes, sd.id, { nombre: v }) }))} />
                    {sd.id === SEDE_MATRIZ ? <Chip tone="ok">Predeterminada</Chip> : null}
                  </td>
                  <td>
                    <TextCell label="Dirección" value={sd.direccion} placeholder="Ej.: Av. Principal 123" onSave={(v) => s.saveConfig((p) => ({ ...p, sedes: patchList(p.sedes, sd.id, { direccion: v }) }))} />
                  </td>
                  <td className="w-num">
                    <NumCell label="Minutos de traslado" value={sd.traslado} max={240} step={5} onSave={(v) => s.saveConfig((p) => ({ ...p, sedes: patchList(p.sedes, sd.id, { traslado: v }) }))} />
                  </td>
                  <td>
                    <button className="m-link" onClick={() => onSpaces(sd.id)}>
                      {esps.length} espacios
                    </button>
                  </td>
                  <td className="small">{curs.map((c) => c.nombre).join(', ') || '—'}</td>
                  <td>
                    {sd.id === SEDE_MATRIZ ? null : (
                      <button className="m-icon-btn" aria-label={`Eliminar sede ${sd.nombre}`} onClick={() => remove(sd.id)}>
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="m-actions m-actions--left">
        <button className="m-btn m-btn--sm m-btn--primary" onClick={() => setAdding(true)}>
          <Plus size={15} aria-hidden="true" /> Agregar sede
        </button>
      </div>
      <Note>
        Todos los espacios físicos actuales pertenecen por defecto a <strong>Sede Matriz</strong>. Al agregar nuevas sedes, puede asignar salas a cada sede y el generador de horarios respetará el tiempo de traslado y el límite de cambios de sede por docente.
      </Note>
      {adding ? <NewSede s={s} onClose={() => setAdding(false)} /> : null}
    </section>
  );
}

function NewSede({ s, onClose }: { s: Staffing; onClose: () => void }) {
  const [f, setF] = useState({ nombre: '', direccion: '', traslado: '15' });
  const save = async () => {
    if (!f.nombre.trim()) return;
    const ok = await s.saveConfig((p) => ({ ...p, sedes: [...p.sedes, { id: shortId('sd', p.sedes.map((x) => x.id)), nombre: f.nombre.trim(), direccion: f.direccion.trim(), traslado: Number(f.traslado) || 0 }] }), 'Sede creada.');
    if (ok) onClose();
  };
  return (
    <Modal title="Nueva sede" onClose={onClose}>
      <div className="form">
        <label className="m-field">
          <span className="m-field__label">Nombre</span>
          <input className="m-input" placeholder="Ej.: Sede Anexo / Ciclo Menor" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} autoFocus />
        </label>
        <label className="m-field">
          <span className="m-field__label">Dirección o referencia</span>
          <input className="m-input" placeholder="Opcional" value={f.direccion} onChange={(e) => setF({ ...f, direccion: e.target.value })} />
        </label>
        <label className="m-field">
          <span className="m-field__label">Minutos mínimos de traslado entre sedes</span>
          <input className="m-input m-input--num" type="number" min={0} max={240} step={5} value={f.traslado} onChange={(e) => setF({ ...f, traslado: e.target.value })} />
        </label>
      </div>
      <div className="row end">
        <button className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button onClick={() => void save()} disabled={!f.nombre.trim()}>
          Crear sede
        </button>
      </div>
    </Modal>
  );
}

function EspaciosTab({ s, filter, setFilter }: { s: Staffing; filter: string; setFilter: (id: string) => void }) {
  const { plan } = s;
  const list = filter ? plan.espacios.filter((e) => (e.sede || SEDE_MATRIZ) === filter) : plan.espacios;
  const setSpace = (id: string, patch: Partial<Espacio>) => s.saveConfig((p) => ({ ...p, espacios: patchList(p.espacios, id, patch) }));
  const add = () =>
    void s.saveConfig((p) => ({ ...p, espacios: [...p.espacios, { id: shortId('e', p.espacios.map((e) => e.id)), nombre: 'Nuevo espacio', sede: filter || SEDE_MATRIZ, tipo: 'aula', ubicacion: '', capacidad: 1, reservable: false }] }), 'Espacio agregado.');
  const remove = (e: Espacio) => {
    if (!window.confirm(`¿Eliminar ${e.nombre}?`)) return;
    void s.saveConfig((p) => ({ ...p, espacios: p.espacios.filter((x) => x.id !== e.id), cursos: p.cursos.map((c) => (c.sala === e.id ? { ...c, sala: '' } : c)) }), 'Espacio eliminado.');
  };
  return (
    <section className="m-panel">
      <div className="m-toolbar m-toolbar--between">
        <span className="m-segs" role="group" aria-label="Filtrar por sede">
          <button className="m-seg" aria-pressed={!filter} onClick={() => setFilter('')}>
            Todas las sedes ({plan.espacios.length})
          </button>
          {plan.sedes.map((sd) => (
            <button key={sd.id} className="m-seg" aria-pressed={filter === sd.id} onClick={() => setFilter(sd.id)}>
              {sd.nombre} ({plan.espacios.filter((e) => (e.sede || SEDE_MATRIZ) === sd.id).length})
            </button>
          ))}
        </span>
        <button className="m-btn m-btn--sm m-btn--primary" onClick={add}>
          <Plus size={15} aria-hidden="true" /> Agregar espacio
        </button>
      </div>
      <div className="m-table-wrap">
        <table className="m-table m-table--dense m-form-table">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Sede</th>
              <th>Tipo</th>
              <th>Ubicación / piso</th>
              <th>Cursos a la vez</th>
              <th>Reservable</th>
              <th>Cursos asignados</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((e) => (
              <tr key={e.id}>
                <td>
                  <TextCell label="Nombre del espacio" value={e.nombre} required onSave={(v) => setSpace(e.id, { nombre: v })} />
                </td>
                <td className="w-sel">
                  <select className="m-input" aria-label={`Sede de ${e.nombre}`} value={e.sede || SEDE_MATRIZ} onChange={(ev) => void setSpace(e.id, { sede: ev.target.value })}>
                    {plan.sedes.map((sd) => (
                      <option key={sd.id} value={sd.id}>
                        {sd.nombre}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="w-tipo">
                  <select className="m-input" aria-label={`Tipo de ${e.nombre}`} value={e.tipo} onChange={(ev) => void setSpace(e.id, { tipo: ev.target.value })}>
                    {ROOM_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <TextCell label={`Ubicación de ${e.nombre}`} value={e.ubicacion} placeholder="Ej.: Piso 1, Ala Norte" onSave={(v) => setSpace(e.id, { ubicacion: v })} />
                </td>
                <td className="w-num">
                  <NumCell label={`Cursos a la vez en ${e.nombre}`} value={e.capacidad} min={1} max={10} onSave={(v) => setSpace(e.id, { capacidad: v })} />
                </td>
                <td className="t-center">
                  <input type="checkbox" aria-label={`${e.nombre} reservable`} checked={e.reservable} onChange={(ev) => void setSpace(e.id, { reservable: ev.target.checked })} />
                </td>
                <td className="small">
                  {plan.cursos
                    .filter((c) => c.sala === e.id)
                    .map((c) => c.nombre)
                    .join(', ')}
                </td>
                <td>
                  <button className="m-icon-btn" aria-label={`Eliminar ${e.nombre}`} onClick={() => remove(e)}>
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note>
        Todos los espacios comienzan en <strong>Sede Matriz</strong>. Las asignaturas con recinto especial (ej. Ed. Física → Gimnasio) usan automáticamente el recinto del mismo tipo.
      </Note>
    </section>
  );
}

function AsignaturasTab({ s }: { s: Staffing }) {
  const { plan, assignments } = s;
  const set = (id: string, patch: Partial<PlanConfig['asignaturas'][number]>) => s.saveConfig((p) => ({ ...p, asignaturas: patchList(p.asignaturas, id, patch) }));
  const add = () => void s.saveConfig((p) => ({ ...p, asignaturas: [...p.asignaturas, { id: shortId('x', p.asignaturas.map((a) => a.id)), nombre: 'Nueva asignatura', corto: 'Nueva', sala: 'aula', bloque: 2 }] }), 'Asignatura agregada.');
  const remove = (id: string) => void s.saveConfig((p) => ({ ...p, asignaturas: p.asignaturas.filter((a) => a.id !== id) }), 'Asignatura eliminada.');
  return (
    <section className="m-panel">
      <div className="m-table-wrap">
        <table className="m-table m-form-table">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Abreviatura</th>
              <th>Tipo de sala</th>
              <th>Bloque preferido</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {plan.asignaturas.map((a) => (
              <tr key={a.id}>
                <td>
                  <TextCell label="Nombre de la asignatura" value={a.nombre} required onSave={(v) => set(a.id, { nombre: v })} />
                </td>
                <td>
                  <TextCell label={`Abreviatura de ${a.nombre}`} value={a.corto} onSave={(v) => set(a.id, { corto: v })} />
                </td>
                <td>
                  <select className="m-input" aria-label={`Tipo de sala de ${a.nombre}`} value={a.sala} onChange={(e) => void set(a.id, { sala: e.target.value })}>
                    {ROOM_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select className="m-input" aria-label={`Bloque preferido de ${a.nombre}`} value={String(a.bloque)} onChange={(e) => void set(a.id, { bloque: Number(e.target.value) })}>
                    {BLOCK_OPTIONS.map((b) => (
                      <option key={b.value} value={b.value}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  {assignments.some((x) => x.asignatura === a.id) ? null : (
                    <button className="m-icon-btn" aria-label={`Eliminar ${a.nombre}`} onClick={() => remove(a.id)}>
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="m-actions m-actions--left">
        <button className="m-btn m-btn--sm" onClick={add}>
          <Plus size={15} aria-hidden="true" /> Agregar asignatura
        </button>
      </div>
    </section>
  );
}

function JornadasTab({ s }: { s: Staffing }) {
  const { plan } = s;
  const { toast } = useApp();
  const [asText, setAsText] = useState<string | null>(null);
  const setPeriods = (id: string, periodos: PlanConfig['jornadas'][number]['periodos']) => s.saveConfig((p) => ({ ...p, jornadas: patchList(p.jornadas, id, { periodos }) }));
  return (
    <>
      {plan.jornadas.map((j) => {
        const enUso = plan.cursos.filter((c) => c.jornada === j.id).length;
        return (
          <section key={j.id} className="m-panel" aria-label={j.nombre}>
            <div className="m-panel__head">
              <h2 className="m-jornada-name">
                <Clock size={18} aria-hidden="true" />
                <TextCell label="Nombre de la jornada" value={j.nombre} required onSave={(v) => s.saveConfig((p) => ({ ...p, jornadas: patchList(p.jornadas, j.id, { nombre: v }) }))} />
              </h2>
              <div className="m-panel__acts">
                <Chip tone="ink">{j.periodos.length} bloques</Chip>
                <Chip tone={enUso ? 'ok' : 'neutral'}>{enUso} cursos</Chip>
                {enUso ? null : (
                  <button className="m-icon-btn" aria-label={`Eliminar jornada ${j.nombre}`} onClick={() => window.confirm('¿Eliminar esta jornada?') && void s.saveConfig((p) => ({ ...p, jornadas: p.jornadas.filter((x) => x.id !== j.id) }), 'Jornada eliminada.')}>
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            <div className="m-table-wrap">
              <table className="m-table m-table--dense m-blocks">
                <thead>
                  <tr>
                    <th className="w-bloque">Bloque</th>
                    <th>Inicio</th>
                    <th>Término</th>
                    <th>Duración</th>
                    <th className="w-x" />
                  </tr>
                </thead>
                <tbody>
                  {j.periodos.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="small">
                        Sin bloques configurados.
                      </td>
                    </tr>
                  ) : null}
                  {jornadaRows(j.periodos).map((r): ReactNode =>
                    r.kind === 'pausa' ? (
                      <tr key={`p${r.desde}`} className="m-blocks__sep">
                        <td colSpan={5}>
                          {r.label} · {r.min} min ({r.desde}–{r.hasta})
                        </td>
                      </tr>
                    ) : (
                      <tr key={`b${r.idx}`}>
                        <td>
                          <strong>{r.idx + 1}°</strong>
                        </td>
                        {([0, 1] as const).map((pos) => (
                          <td key={pos}>
                            <input
                              key={pos ? r.fin : r.ini}
                              type="time"
                              className="m-input m-input--sm"
                              aria-label={`${pos ? 'Término' : 'Inicio'} bloque ${r.idx + 1} de ${j.nombre}`}
                              defaultValue={pos ? r.fin : r.ini}
                              onBlur={(e) => {
                                if (!e.target.value || e.target.value === (pos ? r.fin : r.ini)) return;
                                const next = editPeriod(j.periodos, r.idx, pos, e.target.value);
                                if (!next) {
                                  toast('La hora de término debe ser posterior al inicio.', 'error');
                                  e.target.value = pos ? r.fin : r.ini;
                                  return;
                                }
                                void setPeriods(j.id, next);
                              }}
                            />
                          </td>
                        ))}
                        <td className="small">{r.dur} min</td>
                        <td>
                          <button
                            className="m-icon-btn"
                            aria-label={`Quitar bloque ${r.idx + 1} de ${j.nombre}`}
                            onClick={() => (j.periodos.length > 1 ? void setPeriods(j.id, j.periodos.filter((_, i) => i !== r.idx)) : toast('La jornada debe tener al menos un bloque.', 'error'))}
                          >
                            <X size={15} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
            <div className="m-actions m-actions--left">
              <button className="m-btn m-btn--sm" onClick={() => void setPeriods(j.id, addPeriod(j.periodos, 0))}>
                <Plus size={15} aria-hidden="true" /> Agregar bloque seguido (+45 min)
              </button>
              <button className="m-btn m-btn--sm" onClick={() => void setPeriods(j.id, addPeriod(j.periodos, 15))}>
                <Plus size={15} aria-hidden="true" /> Agregar tras recreo (+15 min)
              </button>
              <button className="m-btn m-btn--sm m-btn--ghost" onClick={() => setAsText(j.id)}>
                <FileText size={15} aria-hidden="true" /> Editar como texto
              </button>
            </div>
            <Note>Los recreos y la colación se detectan automáticamente de los espacios entre bloques. Los bloques dobles se forman con pares contiguos (sin recreo en medio).</Note>
          </section>
        );
      })}
      <div className="m-actions m-actions--left">
        <button
          className="m-btn m-btn--sm m-btn--primary"
          onClick={() =>
            void s.saveConfig(
              (p) => ({
                ...p,
                jornadas: [
                  ...p.jornadas,
                  {
                    id: shortId('j', p.jornadas.map((x) => x.id)),
                    nombre: 'Nueva jornada',
                    orden: p.jornadas.length + 1,
                    periodos: [
                      ['08:00', '08:45'],
                      ['08:45', '09:30'],
                    ],
                  },
                ],
              }),
              'Jornada agregada.',
            )
          }
        >
          <Plus size={15} aria-hidden="true" /> Agregar jornada
        </button>
      </div>
      {asText ? <PeriodsText s={s} id={asText} onClose={() => setAsText(null)} /> : null}
    </>
  );
}

function PeriodsText({ s, id, onClose }: { s: Staffing; id: string; onClose: () => void }) {
  const j = s.plan.jornadas.find((x) => x.id === id)!;
  const [txt, setTxt] = useState(j.periodos.map((p) => p.join('-')).join('\n'));
  const parsed = parsePeriods(txt);
  const save = async () => {
    if (!parsed.length) return;
    if (await s.saveConfig((p) => ({ ...p, jornadas: patchList(p.jornadas, id, { periodos: parsed }) }), `Jornada actualizada: ${parsed.length} bloques.`)) onClose();
  };
  return (
    <Modal title={`Bloques de ${j.nombre}`} onClose={onClose}>
      <label className="m-field">
        <span className="m-field__label">Un bloque por línea (inicio-fin)</span>
        <textarea className="m-input m-textarea" rows={10} value={txt} onChange={(e) => setTxt(e.target.value)} />
      </label>
      <p className="small muted">{parsed.length ? `${parsed.length} bloques reconocidos.` : 'No se reconocieron bloques (use el formato 08:00-08:45).'}</p>
      <div className="row end">
        <button className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button onClick={() => void save()} disabled={!parsed.length}>
          Guardar
        </button>
      </div>
    </Modal>
  );
}

