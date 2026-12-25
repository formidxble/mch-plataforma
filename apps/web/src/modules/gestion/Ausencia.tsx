/**
 * Registro de una ausencia (Hoy → «+ Ausencia», Permisos administrativos y Licencias médicas), como en la
 * plataforma publicada, y la ficha de reemplazo para todo el período. Conserva el modelo de `absences`:
 * `jornada`, `replacement_mode`, `block_coverages` y `course_rules` (los reemplazos por bloque se asignan en Hoy).
 */
import { AlertTriangle, Check as CheckIcon, User } from 'lucide-react';
import { useMemo, useState } from 'react';
import { calendarDays, workDays } from '../../lib/ausencias';
import { absenceKind, affectedBlocks, type CoverageData, jornadaText, modeOf, noClassesReason } from '../../lib/cobertura';
import { canContinue, isClosedDate, isClosedYear } from '../../lib/anios';
import { addDays, isoWeekday, todayIso } from '../../lib/dates';
import { dayMonth2 } from '../../lib/ausencias';
import { fullName, shortName } from '../../lib/revisionDatos';
import { newId, type Rec } from '../../lib/sync';
import { useSelectedDay } from '../../lib/vista';
import { useBooks } from '../../ui/books';
import { str, useApp, useTables } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { Fld, ModalFoot, Seg } from './ActForm';

export const ABSENCE_REASONS = [
  { value: 'administrativo', label: 'Día administrativo' },
  { value: 'licencia', label: 'Licencia médica' },
  { value: 'admin_medio', label: '½ día administrativo' },
  { value: 'salida_campeonato', label: 'Salida pedagógica / Campeonato / Ensayo' },
  { value: 'capacitacion', label: 'Capacitación' },
  { value: 'permiso', label: 'Otro permiso' },
];

const TRAMOS = [
  { value: 'completa', label: 'Día completo' },
  { value: 'mañana', label: 'Mañana' },
  { value: 'tarde', label: 'Tarde (desde 14:00)' },
  { value: 'horas', label: 'Por horas' },
];

const RE_HOURS = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/;
const HELP = {
  licencia: 'Ingresa el período completo una sola vez. Al guardar eliges el reemplazo para todo el período (contratado o sin reemplazo); si se cubre por bloques, se hace cada día en «Hoy».',
  otro: 'Aparecerá en «Hoy» y en el parte diario cada día hábil del período. Los reemplazos de sus bloques se asignan en «Hoy».',
};
const DIAS = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

const ABSENCE_TABLES = ['schedule_blocks', 'absences', 'class_suspensions'];

function tramoOf(v: unknown): { tramo: string; from: string; to: string } {
  const j = str(v).trim();
  const m = RE_HOURS.exec(j);
  if (m) return { tramo: 'horas', from: m[1]!, to: m[2]! };
  if (j === 'manana' || j === 'mañana') return { tramo: 'mañana', from: '', to: '' };
  return { tramo: j === 'tarde' ? 'tarde' : 'completa', from: '', to: '' };
}

/** Funcionario por nombre completo o por «Nombre Apellido» (sin tildes ni mayúsculas). */
function userByName(users: Rec[], name: string): Rec | undefined {
  const n = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!n) return undefined;
  const k = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return users.find((u) => k(fullName(u)) === n) ?? users.find((u) => k(shortName(u)) === n);
}

const daysBetween = (a: string, b: string) => (a && b && b >= a ? Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000) + 1 : 1);

/** Libro del que sale la ausencia y si todavía se puede cambiar (ver `canContinue`). */
function useOrigin(a: Rec | null): { origin: number; active: number; editable: boolean } {
  const { sync, info } = useApp();
  const active = info.activeYear;
  const origin = a ? sync.originOf('absences', a.id) : active;
  return { origin, active, editable: !a || canContinue(a, origin, active, todayIso()) };
}

/** Aviso de una ausencia registrada en un año ya cerrado: el cambio se guarda en el activo y el libro cerrado no se toca. */
function OriginNote({ origin, active, editable }: ReturnType<typeof useOrigin>) {
  if (!isClosedYear(origin, active)) return null;
  return (
    <div className="alert info note-wide">
      <span>
        Se registró en {origin}, que ya está cerrado. {editable ? `Los cambios se guardan en ${active} y reemplazan a esta ficha; el libro ${origin} no se modifica.` : `Terminó antes de ${active}: solo se puede consultar.`}
      </span>
    </div>
  );
}

/** Se guarda siempre en el libro activo: lo que venía de un libro cerrado sigue ahí como copia (`SyncClient.mutate`). */
export function AbsenceEditor({ record, users, defaultDate, defaultKind, onClose }: { record: Rec | null; users: Rec[]; defaultDate: string; defaultKind?: string; onClose: () => void }) {
  const { sync, run, toast } = useApp();
  const core = useTables(['courses']);
  const from = useOrigin(record);
  const active = users.filter((u) => u.status !== 'inactive');
  const initialUser = users.find((u) => u.id === record?.user_id);
  const t0 = tramoOf(record?.jornada);
  const [f, setF] = useState({
    name: initialUser ? fullName(initialUser) : str(record?.name),
    kind: str(record?.kind) || defaultKind || 'administrativo',
    tramo: t0.tramo,
    h_from: t0.from,
    h_to: t0.to,
    date_from: str(record?.date_from) || defaultDate,
    date_to: record && str(record.date_to) !== str(record.date_from) ? str(record.date_to) : '',
    note: str(record?.note),
  });
  const [reemplazo, setReemplazo] = useState<Rec | null>(null);
  // Los bloques que deja sin docente salen del horario del año de la fecha de inicio.
  const g = useBooks(ABSENCE_TABLES, [f.date_from]);
  const set = (k: keyof typeof f) => (v: string) =>
    setF((x) => {
      const next = { ...x, [k]: v };
      // El medio día administrativo es de mañana o de tarde.
      if (k === 'kind' && v === 'admin_medio' && x.tramo === 'completa') next.tramo = 'mañana';
      return next;
    });
  const days = daysBetween(f.date_from, f.date_to || f.date_from);
  const who = userByName(users, f.name);
  const jornada = f.tramo === 'horas' ? (f.h_from && f.h_to ? `${f.h_from}-${f.h_to}` : 'completa') : f.tramo;

  const data: CoverageData = useMemo(
    () => ({ users, blocks: g.data.schedule_blocks ?? [], courses: core.data.courses ?? [], absences: g.data.absences ?? [], suspensions: g.data.class_suspensions ?? [], matrix: [], bookings: [] }),
    [users, g.data, core.data],
  );
  const draft = { id: record?.id ?? 'nueva', rev: 0, user_id: who?.id ?? '', jornada } as Rec;
  const affected = who && f.date_from ? affectedBlocks(data, draft, f.date_from) : [];
  const overlapping = who && f.date_from ? (g.data.absences ?? []).filter((a) => a.id !== record?.id && a.user_id === who.id && str(a.date_from) <= (f.date_to || f.date_from) && (str(a.date_to) || str(a.date_from)) >= f.date_from) : [];

  const save = async () => {
    if (!f.name.trim()) return toast('Indica quién se ausenta', 'error');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date_from)) return toast('Indica la fecha de inicio', 'error');
    if (f.date_to && f.date_to < f.date_from) return toast('La fecha de término es anterior al inicio', 'error');
    if (f.tramo === 'horas' && (!f.h_from || !f.h_to || f.h_to <= f.h_from)) return toast('Indica el horario de la ausencia (desde y hasta)', 'error');
    const userId = who?.id ?? '';
    const samePerson = !record || str(record.user_id) === userId;
    const base: Record<string, unknown> = { ...(record ?? {}) };
    const out = {
      ...base,
      user_id: userId,
      name: userId ? '' : f.name.trim(),
      kind: f.kind,
      jornada,
      date_from: f.date_from,
      date_to: f.date_to || f.date_from,
      note: f.note.trim(),
      replacement_mode: str(base.replacement_mode) || 'blocks',
      // Los reemplazos asignados son de esa persona: si cambia, se vuelven a asignar en «Hoy».
      block_coverages: samePerson && Array.isArray(base.block_coverages) ? base.block_coverages : [],
      course_rules: samePerson && Array.isArray(base.course_rules) ? base.course_rules : [],
    };
    const id = record?.id ?? newId('abs_');
    const res = await run(() => sync.mutate([{ table: 'absences', op: 'upsert', id, expectedRev: record?.rev ?? 0, data: out }]), record ? 'Ausencia guardada.' : 'Ausencia registrada.');
    if (!res) return;
    const saved = res[0]?.record as Rec | undefined;
    if (!record && f.kind === 'licencia' && saved) setReemplazo(saved);
    else onClose();
  };

  if (reemplazo) return <ReplacementModal absence={reemplazo} users={users} isNew onClose={onClose} />;

  return (
    <Modal title={record ? 'Editar ausencia' : 'Registrar ausencia'} onClose={onClose}>
      <div className="tf-form">
        <p className="note-box">{f.kind === 'licencia' ? HELP.licencia : HELP.otro}</p>
        <OriginNote {...from} />
        {!record && isClosedDate(f.date_from, from.active) ? (
          <div className="alert info note-wide">
            <span>
              {f.date_from.slice(0, 4)} ya está cerrado: esta ausencia queda guardada en {from.active} y se cuenta en el año de sus fechas.
            </span>
          </div>
        ) : null}
        <Fld label="Docente o funcionario/a">
          {(id) => (
            <>
              <input id={id} autoFocus list={`${id}-dl`} value={f.name} autoComplete="off" placeholder="Escribe para buscar o ingresa un nombre libre" onChange={(e) => set('name')(e.target.value)} />
              <datalist id={`${id}-dl`}>
                {active.map((u) => (
                  <option key={u.id} value={fullName(u)} />
                ))}
              </datalist>
            </>
          )}
        </Fld>
        <Fld label="Motivo">
          {(id) => (
            <select id={id} value={f.kind} onChange={(e) => set('kind')(e.target.value)}>
              {ABSENCE_REASONS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
              {ABSENCE_REASONS.some((k) => k.value === f.kind) ? null : <option value={f.kind}>{absenceKind(f.kind)}</option>}
            </select>
          )}
        </Fld>
        <Seg label="Tramo" value={f.tramo} options={TRAMOS} onChange={set('tramo')} />
        {f.tramo === 'horas' ? (
          <>
            <Fld label="Desde la hora" w="half">
              {(id) => <input id={id} type="time" value={f.h_from} onChange={(e) => set('h_from')(e.target.value)} />}
            </Fld>
            <Fld label="Hasta la hora" w="half">
              {(id) => <input id={id} type="time" value={f.h_to} onChange={(e) => set('h_to')(e.target.value)} />}
            </Fld>
          </>
        ) : null}
        <Fld label="Desde" w="third">
          {(id) => <input id={id} type="date" required value={f.date_from} onChange={(e) => set('date_from')(e.target.value)} />}
        </Fld>
        <Fld label="Hasta (vacío = un día)" w="third">
          {(id) => <input id={id} type="date" value={f.date_to} onChange={(e) => set('date_to')(e.target.value)} />}
        </Fld>
        <Fld label="Días corridos" w="third" hint="Calcula la fecha de término">
          {(id) => (
            <input
              id={id}
              type="number"
              min={1}
              value={days}
              onChange={(e) => {
                const n = Math.max(1, Math.min(400, Number(e.target.value) || 1));
                setF((x) => ({ ...x, date_to: n > 1 && x.date_from ? addDays(x.date_from, n - 1) : '' }));
              }}
            />
          )}
        </Fld>
        <Fld label="Observación">{(id) => <input id={id} value={f.note} placeholder="Ej.: licencia N°, deja guía en UTP" onChange={(e) => set('note')(e.target.value)} />}</Fld>
        {f.name.trim() ? (
          <div className="aus-prev">
            {overlapping.length ? (
              <div className="alert warn">
                <AlertTriangle size={16} aria-hidden="true" /> Ya tiene registrada: {overlapping.map((a) => `${absenceKind(a.kind)} ${dayMonth2(str(a.date_from))}${str(a.date_to) && a.date_to !== a.date_from ? ` al ${dayMonth2(str(a.date_to))}` : ''}`).join(' · ')}. Revisa que no sea la misma.
              </div>
            ) : null}
            {!who ? (
              <div className="alert info">
                <User size={16} aria-hidden="true" /> Nombre libre (fuera de la nómina): se registrará sin cruce de horario.
              </div>
            ) : !g.ready ? (
              <p className="muted sm">Consultando el horario…</p>
            ) : affected.length ? (
              <div className="alert error">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>
                  <b>
                    Deja {affected.length} bloque{affected.length > 1 ? 's' : ''} de clases sin docente el {DIAS[isoWeekday(f.date_from)]}
                  </b>
                  : {affected.map((x) => `${str(x.block.start)}–${str(x.block.end)}`).join(' · ')}
                </span>
              </div>
            ) : (
              <div className="alert ok">
                <CheckIcon size={16} aria-hidden="true" /> {noClassesReason(data, draft, f.date_from)}
              </div>
            )}
          </div>
        ) : null}
      </div>
      <ModalFoot
        left={
          record && from.editable ? (
            <button
              className="btn danger"
              onClick={async () => {
                if (!window.confirm('¿Eliminar la ausencia?')) return;
                const ok = await run(() => sync.mutate([{ table: 'absences', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Ausencia eliminada.');
                if (ok) onClose();
              }}
            >
              Eliminar
            </button>
          ) : null
        }
      >
        <button className="btn dark" disabled={!from.editable} onClick={() => void save()}>
          Guardar
        </button>
      </ModalFoot>
    </Modal>
  );
}

type Modo = 'blocks' | 'full_period' | 'sin_reemplazo';

/**
 * Ficha de una licencia o permiso: inicio, término, días y cómo se reemplaza durante todo el período
 * (por bloques en «Hoy», una persona todo el período o sin reemplazo).
 */
export function ReplacementModal({ absence, users, isNew, onClose }: { absence: Rec; users: Rec[]; isNew?: boolean; onClose: () => void }) {
  const { sync, run } = useApp();
  const [, setDay] = useSelectedDay();
  const [editing, setEditing] = useState(false);
  const origin = useOrigin(absence);
  const person = users.find((u) => u.id === absence.user_id);
  const current = modeOf(absence);
  const [mode, setMode] = useState<Modo>(current);
  const replacer = users.find((u) => u.id === absence.replacement_user_id);
  const [name, setName] = useState(replacer ? fullName(replacer) : str(absence.replacement_name));
  const lic = absence.kind === 'licencia';
  const from = str(absence.date_from);
  const to = str(absence.date_to) || from;

  if (editing) return <AbsenceEditor record={absence} users={users} defaultDate={from} onClose={onClose} />;

  const save = async () => {
    const u = userByName(users, name);
    const data: Record<string, unknown> = { ...absence, replacement_mode: mode };
    if (mode === 'full_period') {
      data.replacement_user_id = u?.id ?? '';
      data.replacement_name = u ? '' : name.trim();
    } else {
      data.replacement_user_id = '';
      data.replacement_name = '';
    }
    const ok = await run(() => sync.mutate([{ table: 'absences', op: 'upsert', id: absence.id, expectedRev: absence.rev, data }]), 'Reemplazo guardado.');
    if (ok) onClose();
  };
  const OPTIONS: { value: Modo; title: string; help: string }[] = [
    { value: 'blocks', title: 'Se cubre por bloques en «Hoy»', help: 'Cada día aparece en «Hoy» con sus bloques para asignar quién toma cada curso.' },
    { value: 'full_period', title: 'Una persona todo el período', help: 'Reemplazante contratado (o un funcionario) que toma todas sus horas. Ya no aparece en «Hoy»; sí en el parte diario.' },
    { value: 'sin_reemplazo', title: 'No requiere reemplazo', help: 'Queda resuelta para todo el período y no aparece en «Hoy».' },
  ];
  return (
    <Modal title={`${absenceKind(absence.kind) || 'Ausencia'} · ${shortName(person) || str(absence.name)}`} onClose={onClose}>
      <div className="tf-form">
        {isNew ? (
          <div className="alert ok note-wide">
            <CheckIcon size={16} aria-hidden="true" /> Registrada. Indica cómo se reemplaza durante el período.
          </div>
        ) : null}
        <OriginNote {...origin} />
        <div className="lic-ficha">
          <div className="stat">
            <b>{dayMonth2(from)}</b>
            <small>Inicio</small>
          </div>
          <div className="stat">
            <b>{dayMonth2(to)}</b>
            <small>Término</small>
          </div>
          <div className="stat">
            <b>{lic ? calendarDays(absence) : absence.kind === 'admin_medio' ? '½' : workDays(absence)}</b>
            <small>{lic ? 'Días corridos' : 'Días hábiles'}</small>
          </div>
          <div className="stat">
            <b>{jornadaText(absence.jornada) || 'Día completo'}</b>
            <small>Tramo</small>
          </div>
        </div>
        {absence.note ? <p className="muted sm note-wide">{str(absence.note)}</p> : null}
        <div className="rp-opc">
          {OPTIONS.map((o) => (
            <label key={o.value} className={`rp-op${mode === o.value ? ' on' : ''}`}>
              <input type="radio" name="rp-modo" disabled={!origin.editable} checked={mode === o.value} onChange={() => setMode(o.value)} />
              <span>
                <b>{o.title}</b>
                <small>{o.help}</small>
              </span>
            </label>
          ))}
        </div>
        {mode === 'full_period' ? (
          <Fld label="Nombre de quien reemplaza">
            {(id) => (
              <>
                <input id={id} list={`${id}-dl`} value={name} disabled={!origin.editable} autoComplete="off" placeholder="Ej.: reemplazante contratado" onChange={(e) => setName(e.target.value)} />
                <datalist id={`${id}-dl`}>
                  {users
                    .filter((u) => u.status !== 'inactive' && u.id !== absence.user_id)
                    .map((u) => (
                      <option key={u.id} value={fullName(u)} />
                    ))}
                </datalist>
              </>
            )}
          </Fld>
        ) : null}
      </div>
      <ModalFoot
        left={
          <>
            {origin.editable ? (
              <button className="btn" onClick={() => setEditing(true)}>
                Editar fechas y datos
              </button>
            ) : null}
            <button
              className="btn"
              onClick={() => {
                const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
                setDay(from > today ? from : today <= to ? today : from);
                navigate('/hoy');
              }}
            >
              Ver en «Hoy»
            </button>
          </>
        }
      >
        <button className="btn dark" onClick={() => void save()} disabled={!origin.editable || (mode === 'full_period' && !name.trim())}>
          <CheckIcon size={15} aria-hidden="true" /> Guardar
        </button>
      </ModalFoot>
    </Modal>
  );
}
