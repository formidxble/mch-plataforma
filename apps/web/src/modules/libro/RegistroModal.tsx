/**
 * Modal «Nuevo registro» del Libro de Clases, como en la plataforma anterior: tipo, fecha, estudiantes (hasta 8,
 * o 60 en asistencia con «Curso completo»), campos del tipo, acuerdos con responsable y «Registro sensible».
 * Lo abren el botón amarillo del menú lateral, «Nuevo registro» de cada página y el «Registro rápido».
 */
import { Lock, Plus, Trash2, Users, X } from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { todayIso } from '../../lib/dates';
import { areaLabel } from '../../lib/eventForm';
import {
  areasDe,
  coincideEstudiante,
  confidencialidad,
  faltantes,
  nombreLista,
  notaAsistencia,
  opsAsistencia,
  opsEditarEvento,
  opsNuevoEvento,
  TIPO,
  tipoDeEvento,
  tiposDisponibles,
  valoresDe,
  type AcuerdoBorrador,
  type TipoDef,
  type TipoId,
} from '../../lib/libroRegistro';
import { can } from '../../lib/nav';
import { onPrimaryAction } from '../../lib/primaryAction';
import { displayName } from '../../lib/session';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Modal } from '../../ui/kit';

export interface NuevoOpts {
  tipo?: TipoId;
  studentIds?: string[];
  courseId?: string;
}

interface LibroCtx {
  nuevo: (o?: NuevoOpts) => void;
  editar: (e: Rec) => void;
  /** ¿Hay algún tipo de registro que el usuario pueda crear? */
  puede: boolean;
}

const Ctx = createContext<LibroCtx>({ nuevo: () => {}, editar: () => {}, puede: false });

export const useLibro = () => useContext(Ctx);

export function LibroProvider({ children }: { children: ReactNode }) {
  const { user, toast } = useApp();
  const [open, setOpen] = useState<(NuevoOpts & { registro?: Rec }) | null>(null);
  const puede = tiposDisponibles(user).length > 0;
  const value = useMemo<LibroCtx>(
    () => ({
      puede,
      nuevo: (o = {}) => (puede ? setOpen(o) : toast('Su perfil no tiene tipos de registro habilitados.', 'info')),
      editar: (registro) => setOpen({ registro }),
    }),
    [puede, toast],
  );
  useEffect(() => onPrimaryAction('libro', () => value.nuevo()), [value]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {open ? <RegistroModal {...open} onClose={() => setOpen(null)} /> : null}
    </Ctx.Provider>
  );
}

const GRUPOS = ['Entrevistas', 'Anotaciones', 'Asistencia', 'Salud', 'Convivencia', 'Seguimiento'] as const;

function RegistroModal({ tipo: tipoInicial, studentIds, courseId, registro, onClose }: NuevoOpts & { registro?: Rec; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const editando = !!registro;
  const disponibles = useMemo(() => tiposDisponibles(user), [user]);
  const inicial = (registro ? tipoDeEvento(registro) : null) ?? (tipoInicial && disponibles.some((t) => t.id === tipoInicial) ? tipoInicial : disponibles[0]?.id) ?? 'observacion';
  const [tipoId, setTipoId] = useState<TipoId>(inicial);
  const t: TipoDef = TIPO[tipoId];
  const [date, setDate] = useState(str(registro?.date) || todayIso());
  const [ids, setIds] = useState<string[]>(registro ? [str(registro.student_id)] : (studentIds ?? []));
  const [values, setValues] = useState<Record<string, string>>(() => (registro ? valoresDe(registro, t) : {}));
  const [acuerdos, setAcuerdos] = useState<AcuerdoBorrador[]>([]);
  const [sensible, setSensible] = useState<boolean | null>(registro ? str(registro.confidentiality) !== 'normal' && str(registro.confidentiality) !== '' : null);
  const [nivel, setNivel] = useState<'area' | 'restricted'>(registro && registro.confidentiality === 'restricted' ? 'restricted' : 'area');
  const [shared, setShared] = useState<string[]>(Array.isArray(registro?.shared_with) ? (registro.shared_with as string[]) : []);
  const [areaSel, setArea] = useState(str(registro?.area));
  const [busca, setBusca] = useState('');
  const [cursoMasivo, setCursoMasivo] = useState(courseId ?? '');
  const [errores, setErrores] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const studentsT = useTables(['students']);
  const core = useTables(['courses', 'users']);
  const att = useTables(['attendance'], { enabled: can(user, 'libro.attendance_edit') });
  const students = useMemo(() => (studentsT.data.students ?? []).filter((x) => x.status !== 'retirado' && (user.courses.includes('*') || user.courses.includes(str(x.course_id)))), [studentsT.data.students, user.courses]);
  const porId = useMemo(() => byId(studentsT.data.students ?? []), [studentsT.data.students]);
  const courses = useMemo(
    () => (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (user.courses.includes('*') || user.courses.includes(c.id))).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name))),
    [core.data.courses, user.courses],
  );
  const courseName = useMemo(() => new Map(courses.map((c) => [c.id, str(c.name)])), [courses]);
  const staff = useMemo(() => (core.data.users ?? []).filter((u) => u.status === 'active').sort((a, b) => personName(a).localeCompare(personName(b))), [core.data.users]);
  const responsables = useMemo(() => new Map(staff.map((u) => [u.id, personName(u)])), [staff]);

  const areas = editando ? [str(registro?.area)] : areasDe(user, t);
  const area = areas.includes(areaSel) ? areaSel : (areas[0] ?? '');
  const conf = t.kind ? confidencialidad(t.kind, sensible, nivel) : { value: 'normal' as const, locked: false };
  const max = t.max;
  const elegidos = ids.map((id) => porId.get(id)).filter((x): x is Rec => !!x);
  const resultados = useMemo(() => (busca.trim().length < 2 ? [] : students.filter((x) => !ids.includes(x.id) && coincideEstudiante(x, busca)).slice(0, 8)), [busca, students, ids]);

  const cambiarTipo = (id: TipoId) => {
    setTipoId(id);
    setValues({});
    setSensible(null);
    setErrores([]);
    setIds((l) => l.slice(0, TIPO[id].max));
  };
  const agregarCurso = () => {
    const del = students.filter((x) => x.course_id === cursoMasivo && !ids.includes(x.id)).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b)));
    setIds((l) => [...l, ...del.map((x) => x.id)].slice(0, max));
  };
  const setVal = (k: string, v: string) => setValues((x) => ({ ...x, [k]: v }));

  const guardar = async () => {
    const faltan = faltantes(t, values);
    setErrores(faltan);
    if (faltan.length || !ids.length) return;
    const dest = elegidos.map((x) => ({ id: x.id, courseId: str(x.course_id) }));
    setSaving(true);
    try {
      let ops;
      if (t.destino === 'asistencia') {
        ops = opsAsistencia(att.data.attendance ?? [], date, dest, t.st!, notaAsistencia(t, values));
        if (!ops.length) {
          onClose();
          return;
        }
      } else if (registro) {
        ops = opsEditarEvento(registro, { tipo: t, date, values, nivel: conf.value, sharedWith: shared, acuerdos, responsables, userId: user.id, userName: displayName(user) }, newId);
      } else {
        ops = opsNuevoEvento({ tipo: t, area, date, values, students: dest, nivel: conf.value, sharedWith: shared, acuerdos, responsables, userId: user.id, userName: displayName(user) }, newId);
      }
      const ok = await run(() => sync.mutate(ops), editando ? 'Registro actualizado.' : dest.length > 1 ? `${dest.length} registros guardados.` : 'Registro guardado.');
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  const err = (k: string) => (errores.includes(k) ? <small className="error-text">{k === 'fecha_termino' ? 'Debe ser posterior al inicio' : 'Obligatorio'}</small> : null);

  return (
    <Modal title={editando ? `Editar: ${t.label}` : 'Nuevo registro'} onClose={onClose}>
      <div className="reg-form">
        <label className="reg-fld half">
          <span>Tipo</span>
          <select aria-label="Tipo" value={tipoId} disabled={editando} onChange={(e) => cambiarTipo(e.target.value as TipoId)}>
            {GRUPOS.map((g) => {
              const list = disponibles.filter((x) => x.grupo === g);
              return list.length ? (
                <optgroup key={g} label={g}>
                  {list.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
            {editando && !disponibles.some((x) => x.id === tipoId) ? <option value={tipoId}>{t.label}</option> : null}
          </select>
        </label>
        <label className="reg-fld half">
          <span>Fecha</span>
          <input type="date" aria-label="Fecha" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        {!editando && areas.length > 1 ? (
          <label className="reg-fld half">
            <span>Área</span>
            <select aria-label="Área" value={area} onChange={(e) => setArea(e.target.value)}>
              {areas.map((a) => (
                <option key={a} value={a}>
                  {areaLabel(a)}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <div className="reg-fld">
          <span>{editando ? 'Estudiante' : `Estudiantes (hasta ${max})`}</span>
          <div className="reg-chips">
            {elegidos.map((x) => (
              <span key={x.id} className="reg-chip">
                {nombreLista(x)} <small>{courseName.get(str(x.course_id))}</small>
                {!editando ? (
                  <button type="button" onClick={() => setIds((l) => l.filter((y) => y !== x.id))} aria-label={`Quitar a ${nombreLista(x)}`}>
                    <X size={13} aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            ))}
            {!elegidos.length ? <span className="muted small">Busque por nombre o RUN.</span> : null}
          </div>
          {!editando && ids.length < max ? (
            <div className="reg-busca">
              <input placeholder="Buscar estudiante…" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar estudiante" />
              {resultados.length ? (
                <ul className="reg-sug">
                  {resultados.map((x) => (
                    <li key={x.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setIds((l) => [...l, x.id]);
                          setBusca('');
                        }}
                      >
                        {nombreLista(x)} <small>{courseName.get(str(x.course_id))}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {!editando && max > 8 ? (
            <div className="reg-masivo">
              <select value={cursoMasivo} onChange={(e) => setCursoMasivo(e.target.value)} aria-label="Curso completo">
                <option value="">Curso completo…</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {str(c.name)}
                  </option>
                ))}
              </select>
              <button type="button" className="ghost small" disabled={!cursoMasivo} onClick={agregarCurso}>
                <Users size={14} aria-hidden="true" /> Agregar curso
              </button>
            </div>
          ) : null}
        </div>

        {t.campos.map((c) => (
          <label key={c.key} className={`reg-fld ${c.half ? 'half' : ''}`}>
            <span>{c.label}</span>
            {c.type === 'textarea' ? (
              <textarea rows={5} aria-label={c.label} value={values[c.key] ?? ''} onChange={(e) => setVal(c.key, e.target.value)} />
            ) : c.type === 'select' ? (
              <select aria-label={c.label} value={values[c.key] ?? ''} onChange={(e) => setVal(c.key, e.target.value)}>
                <option value="">—</option>
                {(c.options ?? []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input type={c.type} aria-label={c.label} value={values[c.key] ?? ''} onChange={(e) => setVal(c.key, e.target.value)} />
            )}
            {err(c.key)}
          </label>
        ))}

        {t.acuerdos ? (
          <div className="reg-fld">
            <span>
              Acuerdos <small className="muted">(con responsable, aparecen en su bandeja de Pendientes)</small>
            </span>
            {acuerdos.map((a, i) => (
              <div key={i} className="reg-acuerdo">
                <input placeholder="Acuerdo" aria-label="Acuerdo" value={a.texto} onChange={(e) => setAcuerdos((l) => l.map((x, j) => (j === i ? { ...x, texto: e.target.value } : x)))} />
                <select aria-label="Responsable" value={a.responsableId} onChange={(e) => setAcuerdos((l) => l.map((x, j) => (j === i ? { ...x, responsableId: e.target.value } : x)))}>
                  {staff.map((u) => (
                    <option key={u.id} value={u.id}>
                      {personName(u)}
                    </option>
                  ))}
                  {!responsables.has(a.responsableId) ? <option value={a.responsableId}>{displayName(user)}</option> : null}
                </select>
                <input type="date" aria-label="Plazo" value={a.plazo} onChange={(e) => setAcuerdos((l) => l.map((x, j) => (j === i ? { ...x, plazo: e.target.value } : x)))} />
                <button type="button" className="icon" aria-label="Quitar acuerdo" onClick={() => setAcuerdos((l) => l.filter((_, j) => j !== i))}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
            <button type="button" className="ghost small reg-self" onClick={() => setAcuerdos((l) => [...l, { texto: '', responsableId: user.id, plazo: '' }])}>
              <Plus size={14} aria-hidden="true" /> Agregar acuerdo
            </button>
          </div>
        ) : null}

        {t.destino === 'evento' ? (
          <div className="reg-fld">
            <label className="reg-check">
              <input type="checkbox" checked={conf.value !== 'normal'} disabled={conf.locked} onChange={(e) => setSensible(e.target.checked)} />
              <Lock size={14} aria-hidden="true" /> Registro sensible
            </label>
            <small className="muted">
              {conf.locked
                ? 'Este tipo siempre es sensible: solo lo ven quien lo registra, las personas con quienes se comparta y el equipo de protocolos.'
                : 'El detalle solo lo ven usted, su área (o las personas que elija) y el equipo de protocolos. El resto ve que se realizó.'}
            </small>
            {conf.value !== 'normal' && !conf.locked ? (
              <div className="reg-nivel" role="radiogroup" aria-label="Quién ve el detalle">
                <label>
                  <input type="radio" name="nivel" checked={nivel === 'area'} onChange={() => setNivel('area')} /> Solo mi área ({areaLabel(area)})
                </label>
                <label>
                  <input type="radio" name="nivel" checked={nivel === 'restricted'} onChange={() => setNivel('restricted')} /> Reservado: solo yo y las personas que elija
                </label>
              </div>
            ) : null}
            {conf.value === 'restricted' ? (
              <div className="reg-masivo">
                <select value="" onChange={(e) => e.target.value && setShared((l) => [...l, e.target.value])} aria-label="Compartir con">
                  <option value="">Compartir con…</option>
                  {staff
                    .filter((u) => u.id !== user.id && !shared.includes(u.id))
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {personName(u)}
                      </option>
                    ))}
                </select>
                {shared.map((id) => (
                  <span key={id} className="reg-chip">
                    {responsables.get(id) ?? 'Funcionario'}
                    <button type="button" onClick={() => setShared((l) => l.filter((x) => x !== id))} aria-label="Dejar de compartir">
                      <X size={13} aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <p className="muted small reg-full">Se guarda en la asistencia del día de cada estudiante.</p>
        )}

        <div className="reg-foot">
          <button type="button" className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" disabled={saving || !ids.length} onClick={() => void guardar()}>
            {saving ? 'Guardando…' : editando ? 'Guardar cambios' : ids.length > 1 ? `Guardar ${ids.length} registros` : 'Guardar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
