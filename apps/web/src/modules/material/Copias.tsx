/**
 * Enviar material a copiar: el docente prepara la solicitud de fotocopiado (de Mi planificación, del banco o con un
 * enlace propio) y la envía; queda en su historial y en la cola de quien atiende el multicopiado (permiso
 * `material.copies`), que la toma, la marca lista y entregada. También puede copiar el texto o abrir un correo.
 */
import { Copy, Mail, Printer, Send } from 'lucide-react';
import { useMemo, useState } from 'react';
import { displayName, driveLinks } from '../../lib/banco';
import { COLORS, FINISH, formatText, nextStatus, queue, QUEUE_FILTERS, requestText, SIDES, statusLabel, statusTone, totals, urgency, validateRequest, type QueueFilter } from '../../lib/copias';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { PrintDoc } from '../gestion/PrintDoc';
import { MtField, MtHead, MtPills, MtTabs, useCopy } from './bancoComun';

let pendingMaterials: string[] | null = null;
/** Abre «Enviar material a copiar» con una solicitud nueva para esos materiales del banco. */
export function openCopiasWith(materialIds: string[]): void {
  pendingMaterials = materialIds;
  navigate('/copias');
}

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const tomorrow = () => {
  const d = new Date(`${today()}T12:00:00`);
  d.setDate(d.getDate() + (d.getDay() === 5 ? 3 : d.getDay() === 6 ? 2 : 1));
  return d.toISOString().slice(0, 10);
};
const fmt = (d: unknown) => (typeof d === 'string' && d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '—');

export function Copias() {
  const { user } = useApp();
  const copy = useCopy();
  const t = useTables(['copy_requests']);
  const mats = useTables(['materials']);
  const core = useTables(['users', 'courses']);
  const processor = can(user, 'material.copies');
  const [preselected] = useState<string[]>(() => {
    const m = pendingMaterials ?? [];
    pendingMaterials = null;
    return m;
  });
  const [tab, setTab] = useState<'solicitar' | 'cola'>(processor && !preselected.length ? 'cola' : 'solicitar');
  const [filter, setFilter] = useState<QueueFilter>('activas');
  const [editing, setEditing] = useState<Rec | null>(null);
  const users = byId(core.data.users ?? []);
  const courses = useMemo(() => (core.data.courses ?? []).filter((c) => c.status !== 'inactivo').sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name), 'es')), [core.data.courses]);
  const materials = mats.data.materials ?? [];
  const all = t.data.copy_requests ?? [];
  const mine = queue(
    all.filter((r) => r.author_id === user.id),
    'todas',
  ).reverse();
  const list = queue(all, filter);
  const sum = totals(list);
  const who = (r: Rec) => personName(users.get(str(r.author_id))) || '—';
  const copyText = (r: Rec) => copy(requestText(r, who(r)), 'Solicitud copiada.');

  return (
    <section className="mt-page" aria-label="Enviar material a copiar">
      <MtHead
        title="Enviar material a copiar"
        subtitle="Prepara solicitudes de fotocopiado desde Mi planificación o con un enlace externo."
        actions={
          <>
            {processor && tab === 'cola' ? (
              <button className="mt-btn sm" onClick={() => window.print()}>
                <Printer size={14} aria-hidden="true" /> Imprimir cola
              </button>
            ) : null}
            <button className="mt-btn sm" onClick={() => navigate('/banco')}>
              Ir al Banco Docente
            </button>
          </>
        }
      />
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      {processor ? (
        <MtTabs
          label="Secciones"
          className="tabs"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'solicitar', label: 'Solicitar copias' },
            { id: 'cola', label: `Cola de impresión (${queue(all, 'activas').length})` },
          ]}
        />
      ) : null}

      {tab === 'cola' && processor ? (
        <div className="mt-panel mt-list-panel">
          <div className="mt-panel-head">
            <h2 className="mt-panel-title">
              <Printer size={17} aria-hidden="true" /> Cola de impresión
            </h2>
            <div className="mt-panel-tools">
              <MtPills label="Estado" value={filter} options={QUEUE_FILTERS.map((f) => ({ value: f.value, label: f.label }))} onChange={setFilter} />
              <span className="mt-summary" role="status">
                {sum.solicitudes} {sum.solicitudes === 1 ? 'solicitud' : 'solicitudes'} · {sum.copias} copias
              </span>
            </div>
          </div>
          <PrintDoc title="Cola de impresión" subtitle={`${QUEUE_FILTERS.find((f) => f.value === filter)!.label} · ${fmt(today())}`} printOnlyHead>
            {list.length === 0 ? (
              <p className="mt-muted center">No hay solicitudes en esta lista.</p>
            ) : (
              <div className="mt-table-wrap">
                <table className="mt-table">
                  <thead>
                    <tr>
                      <th>Entrega</th>
                      <th>Solicita</th>
                      <th>Material</th>
                      <th>Curso</th>
                      <th>Copias</th>
                      <th>Formato</th>
                      <th>Estado</th>
                      <th className="right">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((r) => (
                      <tr key={r.id}>
                        <td className="tabular nowrap">
                          {fmt(r.needed_by)} {urgency(r, today()) === 'atrasada' ? <Badge tone="danger">Atrasada</Badge> : urgency(r, today()) === 'hoy' ? <Badge tone="warn">Hoy</Badge> : null}
                        </td>
                        <td>{who(r)}</td>
                        <td>
                          <MaterialCell r={r} materials={materials} />
                        </td>
                        <td>{str(r.curso) || '—'}</td>
                        <td className="tabular">
                          <strong>{Number(r.copias) || 0}</strong>
                        </td>
                        <td className="small">
                          {formatText(r)}
                          {r.paginas ? <span className="block mt-muted small">Págs. {str(r.paginas)}</span> : null}
                          {r.observaciones ? <span className="block mt-muted small">{str(r.observaciones)}</span> : null}
                        </td>
                        <td>
                          <StatusCell r={r} />
                        </td>
                        <td>
                          <QueueActions r={r} onCopy={() => copyText(r)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PrintDoc>
        </div>
      ) : (
        <>
          <CopyForm key={editing?.id ?? 'nueva'} rec={editing} preselected={editing ? [] : preselected} materials={materials} courses={courses} onDone={() => setEditing(null)} />
          <div className="mt-panel mt-list-panel">
            <div className="mt-panel-head">
              <h2 className="mt-panel-title">
                <Printer size={17} aria-hidden="true" /> Historial de solicitudes ({mine.length})
              </h2>
            </div>
            {mine.length === 0 ? (
              <p className="mt-muted center">Las solicitudes que envíes quedarán guardadas aquí y las verá quien atiende el multicopiado.</p>
            ) : (
              <div className="mt-table-wrap">
                <table className="mt-table">
                  <thead>
                    <tr>
                      <th>Entrega</th>
                      <th>Material</th>
                      <th>Curso</th>
                      <th>Copias</th>
                      <th>Formato</th>
                      <th>Estado</th>
                      <th className="right">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mine.map((r) => (
                      <tr key={r.id}>
                        <td className="tabular">{fmt(r.needed_by)}</td>
                        <td>
                          <MaterialCell r={r} materials={materials} />
                        </td>
                        <td>{str(r.curso) || '—'}</td>
                        <td className="tabular">{Number(r.copias) || 0}</td>
                        <td className="small">{formatText(r)}</td>
                        <td>
                          <StatusCell r={r} />
                        </td>
                        <td>
                          <span className="mt-row-actions">
                            <button className="mt-btn xs" onClick={() => copyText(r)} aria-label={`Copiar texto de ${str(r.recurso)}`}>
                              <Copy size={12} aria-hidden="true" />
                            </button>
                            {r.status === 'pendiente' || !r.status ? (
                              <button className="mt-btn xs" onClick={() => (setEditing(r), window.scrollTo?.({ top: 0, behavior: 'smooth' }))}>
                                Editar
                              </button>
                            ) : null}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function MaterialCell({ r, materials }: { r: Rec; materials: Rec[] }) {
  const m = r.material_id ? materials.find((x) => x.id === r.material_id) : undefined;
  const href = str(r.enlace) || (m ? driveLinks(m)?.open : '') || '';
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {str(r.recurso)}
    </a>
  ) : (
    <span>{str(r.recurso)}</span>
  );
}

function StatusCell({ r }: { r: Rec }) {
  return (
    <span>
      <Badge tone={statusTone(r.status)}>{statusLabel(r.status)}</Badge>
      {r.status_note ? <span className="block mt-muted small">{str(r.status_note)}</span> : null}
    </span>
  );
}

function QueueActions({ r, onCopy }: { r: Rec; onCopy: () => void }) {
  const { sync, run } = useApp();
  const next = nextStatus(r.status || 'pendiente');
  const set = (status: string, note = str(r.status_note)) => run(() => sync.mutate([{ table: 'copy_requests', op: 'upsert', id: r.id, expectedRev: r.rev, data: { ...r, status, status_note: note } }]), `Solicitud: ${statusLabel(status).toLowerCase()}.`);
  const reject = () => {
    const note = window.prompt('Motivo del rechazo (se le mostrará a quien solicitó):', '');
    if (note !== null) void set('rechazada', note.trim());
  };
  return (
    <span className="mt-row-actions">
      {next ? (
        <button className="mt-btn xs primary" onClick={() => void set(next.value)}>
          {next.label}
        </button>
      ) : null}
      {r.status === 'pendiente' || r.status === 'en_proceso' || !r.status ? (
        <button className="mt-btn xs" onClick={reject}>
          Rechazar
        </button>
      ) : null}
      <button className="mt-btn xs" onClick={onCopy} aria-label={`Copiar texto de ${str(r.recurso)}`}>
        <Copy size={12} aria-hidden="true" />
      </button>
    </span>
  );
}

/** Panel «Datos de la solicitud» (nueva o en edición). */
function CopyForm({ rec, preselected, materials, courses, onDone }: { rec: Rec | null; preselected: string[]; materials: Rec[]; courses: Rec[]; onDone: () => void }) {
  const { sync, run } = useApp();
  const copy = useCopy();
  const chosen = preselected.map((id) => materials.find((m) => m.id === id)).filter((m): m is Rec => Boolean(m));
  const initial = () => ({
    recurso: str(rec?.recurso),
    enlace: str(rec?.enlace),
    curso: str(rec?.curso),
    copias: rec ? String(rec.copias ?? '') : '',
    needed_by: str(rec?.needed_by) || tomorrow(),
    paginas: str(rec?.paginas),
    caras: str(rec?.caras) || 'doble',
    color: str(rec?.color) || 'bn',
    terminacion: str(rec?.terminacion) || 'corchete',
    observaciones: str(rec?.observaciones),
  });
  const [f, setF] = useState(initial);
  const [fromBank, setFromBank] = useState(!rec && preselected.length > 0);
  const [tried, setTried] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const bank = fromBank && chosen.length > 0;
  const errors = validateRequest(bank ? { ...f, recurso: 'banco', enlace: '' } : f);
  const err = (k: string) => (tried ? errors[k] : undefined);
  const base = { curso: f.curso.trim(), copias: Number(f.copias), needed_by: f.needed_by, paginas: f.paginas.trim(), caras: f.caras, color: f.color, terminacion: f.terminacion, observaciones: f.observaciones.trim() };
  const draft = (m?: Rec) => ({ ...base, recurso: m ? displayName(m) : f.recurso.trim(), enlace: m ? (driveLinks(m)?.open ?? '') : f.enlace.trim() });
  const asRec = (d: Record<string, unknown>): Rec => ({ id: '', rev: 0, ...d });
  const text = () => (bank ? chosen.map((m) => requestText(asRec(draft(m)))).join('\n\n') : requestText(asRec(draft())));

  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length) return;
    const ops = bank
      ? chosen.map((m) => ({ table: 'copy_requests', op: 'upsert' as const, id: newId('cpy_'), expectedRev: 0, data: { ...draft(m), material_id: m.id, status: 'pendiente' } }))
      : [{ table: 'copy_requests', op: 'upsert' as const, id: rec?.id ?? newId('cpy_'), expectedRev: rec?.rev ?? 0, data: { ...(rec ?? {}), ...draft(), status: 'pendiente' } }];
    const ok = await run(() => sync.mutate(ops), rec ? 'Solicitud actualizada.' : ops.length > 1 ? `${ops.length} solicitudes enviadas.` : 'Solicitud enviada.');
    if (ok) {
      setTried(false);
      setFromBank(false);
      setF({ ...initial(), recurso: '', enlace: '', copias: '', observaciones: '', paginas: '' });
      onDone();
    }
  };
  const remove = async () => {
    if (!rec || !window.confirm('¿Anular esta solicitud de copias?')) return;
    const ok = await run(() => sync.mutate([{ table: 'copy_requests', op: 'delete', id: rec.id, expectedRev: rec.rev }]), 'Solicitud anulada.');
    if (ok) onDone();
  };
  const mail = () => {
    setTried(true);
    if (Object.keys(errors).length) return;
    const subject = `Solicitud de fotocopiado${f.curso ? ` · ${f.curso}` : ''}`;
    window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text())}`;
  };

  return (
    <div className="mt-panel mt-form-panel" aria-label="Datos de la solicitud" role="region">
      <div className="mt-step">{rec ? 'Editar solicitud' : 'Datos de la solicitud'}</div>
      {bank ? (
        <div className="mt-cpy-bank">
          <span className="mt-flabel">Material del banco ({chosen.length})</span>
          <ul>
            {chosen.map((m) => (
              <li key={m.id}>{displayName(m)}</li>
            ))}
          </ul>
          <span className="mt-muted small">
            {chosen.length > 1 ? 'Se enviará una solicitud por cada material, con la misma configuración. ' : ''}
            <button className="mt-link" onClick={() => setFromBank(false)}>
              Usar otro archivo
            </button>
          </span>
        </div>
      ) : (
        <div className="mt-form-grid c2">
          <MtField label="Material / nombre del archivo">
            <input value={f.recurso} onChange={(e) => set('recurso')(e.target.value)} maxLength={160} placeholder="Ej.: Guía Unidad 1 Potencias.pdf" aria-invalid={Boolean(err('recurso'))} />
            {err('recurso') ? <span className="mt-ferr">{err('recurso')}</span> : null}
          </MtField>
          <MtField label="Enlace Drive o archivo (opcional)">
            <input type="url" value={f.enlace} onChange={(e) => set('enlace')(e.target.value)} placeholder="https://drive.google.com/..." aria-invalid={Boolean(err('enlace'))} />
            {err('enlace') ? <span className="mt-ferr">{err('enlace')}</span> : null}
          </MtField>
        </div>
      )}
      <div className="mt-form-grid c6">
        <MtField label="Curso">
          <select value={f.curso} onChange={(e) => set('curso')(e.target.value)}>
            <option value="">Elegir curso…</option>
            {courses.map((c) => (
              <option key={c.id} value={str(c.name)}>
                {str(c.name)}
              </option>
            ))}
            {f.curso && !courses.some((c) => str(c.name) === f.curso) ? <option value={f.curso}>{f.curso}</option> : null}
          </select>
        </MtField>
        <MtField label="Cantidad de copias">
          <input type="number" min={1} max={2000} className="tabular" value={f.copias} onChange={(e) => set('copias')(e.target.value)} aria-invalid={Boolean(err('copias'))} />
          {err('copias') ? <span className="mt-ferr">{err('copias')}</span> : null}
        </MtField>
        <MtField label="Fecha de entrega">
          <input type="date" value={f.needed_by} onChange={(e) => set('needed_by')(e.target.value)} aria-invalid={Boolean(err('needed_by'))} />
          {err('needed_by') ? <span className="mt-ferr">{err('needed_by')}</span> : null}
        </MtField>
        <MtField label="Caras">
          <select value={f.caras} onChange={(e) => set('caras')(e.target.value)}>
            {SIDES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </MtField>
        <MtField label="Impresión">
          <select value={f.color} onChange={(e) => set('color')(e.target.value)}>
            {COLORS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </MtField>
        <MtField label="Terminación">
          <select value={f.terminacion} onChange={(e) => set('terminacion')(e.target.value)}>
            {FINISH.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </MtField>
      </div>
      <MtField label="Observaciones (opcional)">
        <textarea rows={2} value={f.observaciones} onChange={(e) => set('observaciones')(e.target.value)} maxLength={400} placeholder="Ej.: Imprimir solo páginas 1 a 4, dejar en casillero UTP..." />
      </MtField>
      <div className="mt-form-actions">
        <button className="mt-btn primary" onClick={() => void save()}>
          <Send size={14} aria-hidden="true" /> {rec ? 'Guardar cambios' : 'Enviar solicitud'}
        </button>
        <button className="mt-btn" onClick={() => copy(text(), 'Solicitud copiada.')}>
          <Copy size={14} aria-hidden="true" /> Copiar solicitud
        </button>
        <button className="mt-btn" onClick={mail}>
          <Mail size={14} aria-hidden="true" /> Abrir borrador de correo
        </button>
        {rec ? (
          <>
            <button className="mt-btn" onClick={onDone}>
              Cancelar edición
            </button>
            <button className="mt-btn danger push" onClick={() => void remove()}>
              Anular solicitud
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
