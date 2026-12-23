/**
 * Impresión y copias: el docente pide fotocopias de un material del banco o de un archivo propio, y quien
 * atiende el multicopiado (permiso `material.copies`) las toma, las marca listas y entregadas.
 */
import { Copy, Plus, Printer } from 'lucide-react';
import { useState } from 'react';
import { displayName, driveLinks } from '../../lib/banco';
import { COLORS, FINISH, formatText, nextStatus, queue, QUEUE_FILTERS, requestText, SIDES, statusLabel, statusTone, totals, urgency, validateRequest, type QueueFilter } from '../../lib/copias';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Empty, Modal, Page, Status, Table, Tabs, TextArea, TextInput } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { PrintDoc } from '../gestion/PrintDoc';

let pendingMaterials: string[] | null = null;
/** Abre «Impresión y copias» con una solicitud nueva para esos materiales del banco. */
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

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <span className="seg-buttons" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} className={`seg-btn ${value === o.value ? 'on' : ''}`} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

export function Copias() {
  const { user, toast } = useApp();
  const t = useTables(['copy_requests']);
  const mats = useTables(['materials']);
  const core = useTables(['users']);
  const processor = can(user, 'material.copies');
  const [tab, setTab] = useState(processor ? 'cola' : 'mias');
  const [filter, setFilter] = useState<QueueFilter>('activas');
  const [editing, setEditing] = useState<{ rec: Rec | null; materials: string[] } | null>(() => {
    const m = pendingMaterials;
    pendingMaterials = null;
    return m ? { rec: null, materials: m } : null;
  });
  const users = byId(core.data.users ?? []);
  const materials = mats.data.materials ?? [];
  const all = t.data.copy_requests ?? [];
  const mine = queue(
    all.filter((r) => r.author_id === user.id),
    'todas',
  ).reverse();
  const list = queue(all, filter);
  const sum = totals(list);
  const who = (r: Rec) => personName(users.get(str(r.author_id))) || '—';

  const copyText = async (r: Rec) => {
    try {
      await navigator.clipboard.writeText(requestText(r, who(r)));
      toast('Solicitud copiada.', 'ok');
    } catch {
      toast('No se pudo copiar.', 'error');
    }
  };

  return (
    <Page
      title="Impresión y copias"
      subtitle={processor ? 'Solicitudes de fotocopiado del colegio' : 'Pida fotocopias del material de sus clases'}
      actions={
        <>
          {processor && tab === 'cola' ? (
            <button className="ghost" onClick={() => window.print()}>
              <Printer size={15} aria-hidden="true" /> Imprimir cola
            </button>
          ) : null}
          <button onClick={() => setEditing({ rec: null, materials: [] })}>
            <Plus size={15} aria-hidden="true" /> Nueva solicitud
          </button>
        </>
      }
    >
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      {processor ? (
        <Tabs
          tabs={[
            { id: 'cola', label: 'Cola de impresión' },
            { id: 'mias', label: 'Mis solicitudes' },
          ]}
          value={tab}
          onChange={setTab}
        />
      ) : null}
      {tab === 'cola' && processor ? (
        <>
          <div className="row wrap filters">
            <Seg label="Estado" value={filter} options={QUEUE_FILTERS} onChange={setFilter} />
            <span className="muted small" role="status">
              {sum.solicitudes} {sum.solicitudes === 1 ? 'solicitud' : 'solicitudes'} · {sum.copias} copias
            </span>
          </div>
          <PrintDoc title="Cola de impresión" subtitle={`${QUEUE_FILTERS.find((f) => f.value === filter)!.label} · ${fmt(today())}`} printOnlyHead>
            {list.length === 0 ? (
              <Empty>No hay solicitudes en esta lista.</Empty>
            ) : (
              <Table
                head={['Entrega', 'Solicita', 'Material', 'Curso', 'Copias', 'Formato', 'Estado', '']}
                rows={list.map((r) => [
                  <span className="cpy-date">
                    {fmt(r.needed_by)} {urgency(r, today()) === 'atrasada' ? <Badge tone="danger">Atrasada</Badge> : urgency(r, today()) === 'hoy' ? <Badge tone="warn">Hoy</Badge> : null}
                  </span>,
                  who(r),
                  <MaterialCell r={r} materials={materials} />,
                  str(r.curso) || '—',
                  <strong>{Number(r.copias) || 0}</strong>,
                  <span className="small">
                    {formatText(r)}
                    {r.paginas ? <span className="block muted">Págs. {str(r.paginas)}</span> : null}
                    {r.observaciones ? <span className="block muted">{str(r.observaciones)}</span> : null}
                  </span>,
                  <StatusCell r={r} />,
                  <QueueActions r={r} onCopy={() => void copyText(r)} />,
                ])}
              />
            )}
          </PrintDoc>
        </>
      ) : (
        <>
          {mine.length === 0 ? (
            <Empty>Aún no ha pedido copias. Use «Nueva solicitud» o «Solicitar copias» desde el banco o la cesta.</Empty>
          ) : (
            <Table
              head={['Entrega', 'Material', 'Curso', 'Copias', 'Formato', 'Estado', '']}
              rows={mine.map((r) => [
                fmt(r.needed_by),
                <MaterialCell r={r} materials={materials} />,
                str(r.curso) || '—',
                Number(r.copias) || 0,
                <span className="small">{formatText(r)}</span>,
                <StatusCell r={r} />,
                <span className="row nowrap">
                  <button className="ghost small" onClick={() => void copyText(r)} aria-label={`Copiar texto de ${str(r.recurso)}`}>
                    <Copy size={13} aria-hidden="true" />
                  </button>
                  {r.status === 'pendiente' || !r.status ? (
                    <button className="ghost small" onClick={() => setEditing({ rec: r, materials: [] })}>
                      Editar
                    </button>
                  ) : null}
                </span>,
              ])}
            />
          )}
        </>
      )}
      {editing ? <CopyForm rec={editing.rec} preselected={editing.materials} materials={materials} onClose={() => setEditing(null)} /> : null}
    </Page>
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
      {r.status_note ? <span className="block muted small">{str(r.status_note)}</span> : null}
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
    <span className="row nowrap cpy-actions">
      {next ? (
        <button className="small" onClick={() => void set(next.value)}>
          {next.label}
        </button>
      ) : null}
      {r.status === 'pendiente' || r.status === 'en_proceso' || !r.status ? (
        <button className="ghost small danger" onClick={reject}>
          Rechazar
        </button>
      ) : null}
      <button className="ghost small" onClick={onCopy} aria-label={`Copiar texto de ${str(r.recurso)}`}>
        <Copy size={13} aria-hidden="true" />
      </button>
    </span>
  );
}

function CopyForm({ rec, preselected, materials, onClose }: { rec: Rec | null; preselected: string[]; materials: Rec[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const chosen = preselected.map((id) => materials.find((m) => m.id === id)).filter((m): m is Rec => Boolean(m));
  const [f, setF] = useState({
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
  const [tried, setTried] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const fromBank = !rec && chosen.length > 0;
  const errors = validateRequest(fromBank ? { ...f, recurso: 'banco', enlace: '' } : f);
  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length) return;
    const base = { curso: f.curso.trim(), copias: Number(f.copias), needed_by: f.needed_by, paginas: f.paginas.trim(), caras: f.caras, color: f.color, terminacion: f.terminacion, observaciones: f.observaciones.trim() };
    const ops = fromBank
      ? chosen.map((m) => ({ table: 'copy_requests', op: 'upsert' as const, id: newId('cpy_'), expectedRev: 0, data: { ...base, material_id: m.id, recurso: displayName(m), enlace: driveLinks(m)?.open ?? '', status: 'pendiente' } }))
      : [{ table: 'copy_requests', op: 'upsert' as const, id: rec?.id ?? newId('cpy_'), expectedRev: rec?.rev ?? 0, data: { ...(rec ?? {}), ...base, recurso: f.recurso.trim(), enlace: f.enlace.trim(), status: 'pendiente' } }];
    const ok = await run(() => sync.mutate(ops), ops.length > 1 ? `${ops.length} solicitudes enviadas.` : 'Solicitud enviada.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!rec || !window.confirm('¿Anular esta solicitud de copias?')) return;
    const ok = await run(() => sync.mutate([{ table: 'copy_requests', op: 'delete', id: rec.id, expectedRev: rec.rev }]), 'Solicitud anulada.');
    if (ok) onClose();
  };
  const err = (k: string) => (tried ? errors[k] : undefined);
  return (
    <Modal title={rec ? 'Editar solicitud de copias' : 'Nueva solicitud de copias'} onClose={onClose} wide>
      <div className="form">
        {fromBank ? (
          <div className="field">
            <span className="field-label">Material del banco ({chosen.length})</span>
            <ul className="cpy-materials">
              {chosen.map((m) => (
                <li key={m.id}>{displayName(m)}</li>
              ))}
            </ul>
            {chosen.length > 1 ? <small className="muted">Se enviará una solicitud por cada material, con la misma configuración.</small> : null}
          </div>
        ) : (
          <div className="row wrap">
            <TextInput label="Material" value={f.recurso} onChange={set('recurso')} placeholder="p. ej. Guía Unidad 1 Potencias" error={err('recurso')} />
            <TextInput label="Enlace de Drive (opcional)" value={f.enlace} onChange={set('enlace')} placeholder="https://drive.google.com/…" error={err('enlace')} />
          </div>
        )}
        <div className="row wrap">
          <TextInput label="Curso" value={f.curso} onChange={set('curso')} placeholder="p. ej. 1° Medio A" />
          <TextInput label="Cantidad de copias" type="number" value={f.copias} onChange={set('copias')} error={err('copias')} />
          <TextInput label="Fecha de entrega" type="date" value={f.needed_by} onChange={set('needed_by')} error={err('needed_by')} />
        </div>
        <div className="row wrap cpy-format">
          <Seg label="Caras" value={f.caras} options={SIDES} onChange={set('caras')} />
          <Seg label="Color" value={f.color} options={COLORS} onChange={set('color')} />
          <Seg label="Terminación" value={f.terminacion} options={FINISH} onChange={set('terminacion')} />
        </div>
        <TextInput label="Páginas (opcional)" value={f.paginas} onChange={set('paginas')} placeholder="p. ej. 1 a 4" />
        <TextArea label="Observaciones" value={f.observaciones} onChange={set('observaciones')} rows={2} />
        <div className="row between">
          {rec ? (
            <button className="ghost danger" onClick={() => void remove()}>
              Anular solicitud
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={() => void save()}>Enviar solicitud</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

