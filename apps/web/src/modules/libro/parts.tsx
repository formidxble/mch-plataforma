/** Piezas compartidas del Libro: línea de tiempo, acuerdos, evidencias, asistencia y notas. */
import { useMemo, useState } from 'react';
import { formatDate, todayIso } from '../../lib/dates';
import { areaLabel, AREAS, kindLabel, type Scope } from '../../lib/eventForm';
import { attendanceMonthOps, findAttendance, monthAbsences } from '../../lib/libroDiario';
import { cerrada, esReunion, rutaReunion } from '../../lib/libroReuniones';
import { areaDocumentos, documentoData, type Nivel } from '../../lib/libroRegistro';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { personName, str, useApp } from '../../ui/context';
import { Badge, downloadBase64, Empty, ExternalLink, fileToBase64, MAX_UPLOAD_BYTES, Modal, Select, Table, TextInput } from '../../ui/kit';

const CONF_TONE: Record<string, 'neutral' | 'warn' | 'danger'> = { area: 'warn', restricted: 'danger' };
const CONF_LABEL: Record<string, string> = { area: 'Área', restricted: 'Restringido' };

export function Timeline({ scope, events, users }: { scope: Scope; events: Rec[]; users: Map<string, Rec> }) {
  const [area, setArea] = useState('');
  const list = events.filter((e) => !area || e.area === area).sort((a, b) => str(b.date).localeCompare(str(a.date)) || b.rev - a.rev);
  const used = [...new Set(events.map((e) => str(e.area)))];
  return (
    <div>
      {used.length > 1 ? (
        <div className="chips-row" role="tablist" aria-label="Filtrar por área">
          <button className={area === '' ? 'chip active' : 'chip'} onClick={() => setArea('')}>
            Todas
          </button>
          {AREAS.filter((a) => used.includes(a.id)).map((a) => (
            <button key={a.id} className={area === a.id ? 'chip active' : 'chip'} onClick={() => setArea(a.id)}>
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
      {list.length === 0 ? <Empty>Sin registros.</Empty> : null}
      <ol className="events">
        {list.map((e) => (
          <EventItem key={e.id} scope={scope} e={e} users={users} />
        ))}
      </ol>
    </div>
  );
}

function EventItem({ scope, e, users }: { scope: Scope; e: Rec; users: Map<string, Rec> }) {
  const color = AREAS.find((a) => a.id === e.area)?.color ?? '#64748b';
  const reunion = scope === 'course' && esReunion(e);
  // En una reunión, los bloques y los casos se leen en su propia página.
  const details = Object.fromEntries(Object.entries(e.details && typeof e.details === 'object' ? (e.details as Record<string, unknown>) : {}).filter(([, v]) => !(reunion || e.kind === 'repitencia') || typeof v !== 'object'));
  const flags = e.flags && typeof e.flags === 'object' ? Object.keys(e.flags as object) : [];
  return (
    <li className="event" style={{ borderLeftColor: color }}>
      <div className="event-head">
        <strong>{e.restricted === true ? 'Registro reservado' : str(e.title) || kindLabel(scope, str(e.kind))}</strong>
        <span className="muted small">
          {formatDate(e.date)} · {areaLabel(str(e.area))} {e.author_id ? `· ${personName(users.get(str(e.author_id)))}` : ''}
        </span>
        {CONF_LABEL[str(e.confidentiality)] ? <Badge tone={CONF_TONE[str(e.confidentiality)] ?? 'neutral'}>{CONF_LABEL[str(e.confidentiality)]}</Badge> : null}
        {flags.includes('requiere_seguimiento') ? <Badge tone="warn">Seguimiento</Badge> : null}
      </div>
      {e.restricted === true ? (
        <p className="muted small">
          {e.confidentiality === 'area'
            ? `Existe un registro reservado del área ${areaLabel(str(e.area))} (${kindLabel(scope, str(e.kind)).toLowerCase()}). Solo lo ven su autor y esa área.`
            : `Existe un registro reservado de ${kindLabel(scope, str(e.kind)).toLowerCase()}. Solo lo ven su autor, las personas indicadas y el equipo de protocolos.`}
        </p>
      ) : (
        <>
          {e.summary ? <p className="pre">{str(e.summary)}</p> : null}
          {Object.entries(details).length ? (
            <dl className="details">
              {Object.entries(details).map(([k, v]) => (
                <div key={k}>
                  <dt>{k.replace(/_/g, ' ')}</dt>
                  <dd className="pre">{str(v)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </>
      )}
      {reunion ? <a href={`#${rutaReunion(e)}`}>{e.kind === 'consejo_evaluacion' ? 'Abrir consejo' : 'Abrir reunión'}</a> : null}
      {scope === 'course' && e.kind === 'repitencia' ? <a href="#/libro/consejo">Ver la lista de repitentes</a> : null}
      {scope === 'course' && !cerrada(e) ? <CourseEventActions e={e} /> : null}
    </li>
  );
}

function CourseEventActions({ e }: { e: Rec }) {
  const { user, run, call, sync } = useApp();
  const [pin, setPin] = useState<{ pin: string; expiresAt: number } | null>(null);
  const [checkin, setCheckin] = useState(false);
  const [code, setCode] = useState('');
  const flags = e.flags && typeof e.flags === 'object' ? (e.flags as Record<string, unknown>) : {};
  if (!flags.asistencia_pin) return null;
  const attendees = Array.isArray(e.attendees) ? (e.attendees as { user_id: string }[]) : [];
  const owner = e.author_id === user.id || can(user, 'libro.edit_fichas');
  const already = attendees.some((a) => a.user_id === user.id);
  return (
    <div className="row wrap event-actions">
      <span className="muted small">Asistentes con PIN: {attendees.length}</span>
      {owner ? (
        <button className="ghost small" onClick={async () => setPin((await run(() => call<{ pin: string; expiresAt: number }>('API_LIBRO', 'course.setPin', { eventId: e.id }))) ?? null)}>
          Generar PIN
        </button>
      ) : null}
      {!already ? (
        <button className="ghost small" onClick={() => setCheckin(true)}>
          Marcar mi asistencia
        </button>
      ) : (
        <Badge tone="ok">Asistencia registrada</Badge>
      )}
      {pin ? (
        <Modal title="PIN de asistencia" onClose={() => setPin(null)}>
          <p className="pin">{pin.pin}</p>
          <p className="muted">Muéstrelo en la reunión. Vence a las {new Date(pin.expiresAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}. No se volverá a mostrar.</p>
        </Modal>
      ) : null}
      {checkin ? (
        <Modal title="Marcar asistencia" onClose={() => setCheckin(false)}>
          <TextInput label="PIN de 6 dígitos" value={code} onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} />
          <div className="row end">
            <button
              disabled={code.length !== 6}
              onClick={async () => {
                const ok = await run(() => call('API_LIBRO', 'course.checkInPin', { eventId: e.id, pin: code }), 'Asistencia registrada.');
                if (ok) {
                  setCheckin(false);
                  void sync.sync(['course_events']).catch(() => {});
                }
              }}
            >
              Confirmar
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

const AGR_STATUS = [
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'en_proceso', label: 'En proceso' },
  { value: 'cumplido', label: 'Cumplido' },
  { value: 'no_cumplido', label: 'No cumplido' },
  { value: 'reprogramado', label: 'Reprogramado' },
];
export const AGR_LABEL: Record<string, string> = Object.fromEntries(AGR_STATUS.map((x) => [x.value, x.label]));
const AGR_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = { pendiente: 'warn', en_proceso: 'info', cumplido: 'ok', no_cumplido: 'danger', reprogramado: 'neutral' };

export function AgreementsList({ agreements, label }: { agreements: Rec[]; label?: (a: Rec) => string }) {
  const { user, sync, run } = useApp();
  const today = todayIso();
  const sorted = agreements.slice().sort((a, b) => str(a.due_date).localeCompare(str(b.due_date)));
  const update = (a: Rec, status: string, due?: string) =>
    run(
      () =>
        sync.mutate([
          {
            table: 'agreements',
            op: 'upsert',
            id: a.id,
            expectedRev: a.rev,
            data: { ...a, status, ...(due ? { due_date: due } : {}), history: [...(Array.isArray(a.history) ? a.history : []), { at: Date.now(), by: user.id, from: a.status, to: status }] },
          },
        ]),
      'Acuerdo actualizado.',
    );
  return (
    <Table
      head={['Fecha', 'Acuerdo', 'Responsable', 'Estado']}
      empty="Sin acuerdos."
      rows={sorted.map((a) => [
        <span className={str(a.due_date) < today && (a.status === 'pendiente' || a.status === 'en_proceso') ? 'overdue' : ''}>{formatDate(a.due_date)}</span>,
        <span>
          {str(a.text)}
          {label ? <span className="muted small block">{label(a)}</span> : null}
        </span>,
        str(a.responsible_name) || str(a.external_party),
        <select aria-label="Estado del acuerdo" value={str(a.status)} onChange={(e) => void update(a, e.target.value)}>
          {AGR_STATUS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>,
      ])}
    />
  );
}

export function agreementTone(status: unknown) {
  return AGR_TONE[str(status)] ?? 'neutral';
}

export function Evidencias({ scope, scopeId, courseId, studentId, evidences }: { scope: Scope; scopeId: string; courseId: string; studentId?: string; evidences: Rec[] }) {
  const { user, call, run, sync } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [conf, setConf] = useState<Nivel>('normal');
  const miArea = areaDocumentos(user);
  const [busy, setBusy] = useState(false);
  const canUpload = can(user, 'libro.create_events');

  const open = async (e: Rec) => {
    const res = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id: e.id }));
    if (res) downloadBase64(res.name, res.mimeType, res.dataBase64);
  };
  const upload = async () => {
    if (!file || file.size > MAX_UPLOAD_BYTES) return;
    setBusy(true);
    try {
      const dataBase64 = await fileToBase64(file);
      const res = await run(
        () =>
          call<{ record: Rec }>('API_LIBRO', 'files.upload', {
            ...documentoData(user, { scope, scopeId, courseId, ...(studentId ? { studentId } : {}), file, title, confidentiality: conf }, newId),
            dataBase64,
          }),
        'Archivo subido.',
      );
      if (res?.record) {
        sync.absorb('evidences', [res.record]);
        setFile(null);
        setTitle('');
      }
    } finally {
      setBusy(false);
    }
  };
  const list = evidences.slice().sort((a, b) => b.rev - a.rev);
  return (
    <div>
      <Table
        head={['Documento', 'Tipo', '']}
        empty="Sin documentos."
        rows={list.map((e) => [
          e.restricted === true ? (e.confidentiality === 'area' ? `Documento reservado · ${areaLabel(str(e.area))}` : 'Documento reservado') : str(e.title) || str(e.file_name),
          e.external_url ? 'Enlace' : str(e.kind),
          e.restricted === true ? null : e.external_url ? (
            <ExternalLink href={e.external_url}>Abrir</ExternalLink>
          ) : e.drive_id ? (
            <button className="ghost small" onClick={() => void open(e)}>
              Descargar
            </button>
          ) : null,
        ])}
      />
      {canUpload ? (
        <div className="row wrap upload-row">
          <TextInput label="Título" value={title} onChange={setTitle} />
          {scope === 'student' ? (
            <Select
              label="Confidencialidad"
              value={conf}
              onChange={(v) => setConf(v as Nivel)}
              options={[
                { value: 'normal', label: 'Normal' },
                ...(miArea ? [{ value: 'area', label: `Área (solo ${areaLabel(miArea)})` }] : []),
                { value: 'restricted', label: 'Restringido' },
              ]}
            />
          ) : null}
          <div className="field">
            <label htmlFor={`f-${scopeId}`}>Archivo (máx. 10 MB)</label>
            <input id={`f-${scopeId}`} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx,.pptx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <button onClick={upload} disabled={!file || busy || (file?.size ?? 0) > MAX_UPLOAD_BYTES}>
            {busy ? 'Subiendo…' : 'Subir'}
          </button>
        </div>
      ) : null}
    </div>
  );
}

const ST_CYCLE = ['', 'A', 'T', 'J'];
const ST_LABEL: Record<string, string> = { '': '·', P: 'P', A: 'A', T: 'T', J: 'J' };

function daysInMonth(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate();
  const out: string[] = [];
  for (let d = 1; d <= n; d++) {
    const wd = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d)).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(String(d).padStart(2, '0'));
  }
  return out;
}

/** Asistencia mensual: una fila por estudiante (`att_<stuId>_<YYYYMM>`), A = ausente, T = atraso, J = justificado. */
export function Asistencia({ courseId, students, attendance }: { courseId: string; students: Rec[]; attendance: Rec[] }) {
  const { user, sync, run } = useApp();
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [draft, setDraft] = useState<Record<string, Record<string, string>>>({});
  const editable = can(user, 'libro.attendance_edit');
  const days = useMemo(() => daysInMonth(month), [month]);
  const rec = (stuId: string) => findAttendance(attendance, stuId, month);
  const st = (stuId: string, d: string) => draft[stuId]?.[d] ?? str(((rec(stuId)?.days as Record<string, { st?: string }> | undefined) ?? {})[d]?.st);
  const cycle = (stuId: string, d: string) => {
    const cur = st(stuId, d);
    const next = cur === 'P' ? 'A' : ST_CYCLE[(ST_CYCLE.indexOf(cur) + 1) % ST_CYCLE.length]!;
    setDraft((x) => ({ ...x, [stuId]: { ...(x[stuId] ?? {}), [d]: next } }));
  };
  const save = async () => {
    const ops = attendanceMonthOps(attendance, courseId, month, draft);
    if (ops.length === 0) return;
    const ok = await run(() => sync.mutate(ops), 'Asistencia guardada.');
    if (ok) setDraft({});
  };
  return (
    <div>
      <div className="row wrap">
        <TextInput label="Mes" type="month" value={month} onChange={(v) => (setMonth(v), setDraft({}))} />
        {editable ? (
          <button onClick={save} disabled={Object.keys(draft).length === 0}>
            Guardar cambios
          </button>
        ) : null}
        <span className="muted small">P = presente · A = ausente · T = atraso · J = justificado{editable ? ' · toque una celda para cambiarla' : ''}</span>
      </div>
      <div className="table-wrap">
        <table className="attendance">
          <thead>
            <tr>
              <th>Estudiante</th>
              {days.map((d) => (
                <th key={d}>{d}</th>
              ))}
              <th>Aus.</th>
            </tr>
          </thead>
          <tbody>
            {students.map((s) => (
              <tr key={s.id}>
                <td className="name">{`${str(s.apellido_paterno)} ${str(s.nombres)}`.trim()}</td>
                {days.map((d) => {
                  const v = st(s.id, d);
                  return (
                    <td key={d} className={`st-${v || 'p'}`}>
                      {editable ? (
                        <button className="cell" onClick={() => cycle(s.id, d)} aria-label={`Día ${d}: ${v || 'presente'}`}>
                          {ST_LABEL[v] ?? v}
                        </button>
                      ) : (
                        ST_LABEL[v] ?? v
                      )}
                    </td>
                  );
                })}
                <td>{monthAbsences(rec(s.id), draft[s.id])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Notas({ grades }: { grades: Rec[] }) {
  if (grades.length === 0) return <Empty>Sin notas cargadas.</Empty>;
  return (
    <>
      {grades
        .slice()
        .sort((a, b) => str(a.period).localeCompare(str(b.period)))
        .map((g) => (
          <div key={g.id} className="grades">
            <h4>
              {str(g.period)} · Promedio {str(g.promedio_general)}
            </h4>
            <Table
              head={['Asignatura', 'Notas', 'Final']}
              rows={(Array.isArray(g.asignaturas) ? (g.asignaturas as Record<string, unknown>[]) : []).map((a) => [str(a.nombre), (Array.isArray(a.notas) ? a.notas : []).join(' · '), str(a.final)])}
            />
          </div>
        ))}
    </>
  );
}
