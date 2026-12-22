/**
 * Permisos y licencias: cada funcionario solicita con material obligatorio por bloque afectado;
 * gestión resuelve con `leave.resolve` (crea la ausencia y las coberturas de forma atómica).
 */
import { useMemo, useState } from 'react';
import { formatDate, todayIso } from '../../lib/dates';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Card, Modal, Page, Select, Status, Table, TextArea, TextInput } from '../../ui/kit';
import { blocksFor, JORNADAS, kindLabel, LEAVE_KINDS, STATUS_TONE, workdays } from './common';
import { CoveragePicker, type Assignment } from './CoveragePicker';

interface BlockMaterial {
  block_id: string;
  date: string;
  instructions: string;
  link: string;
}

export function Permisos() {
  const { user } = useApp();
  const [creating, setCreating] = useState(false);
  const [resolving, setResolving] = useState<Rec | null>(null);
  const core = useTables(['users', 'courses']);
  const g = useTables(['leave_requests', 'schedule_blocks']);
  const users = byId(core.data.users ?? []);
  const gestion = can(user, 'core.gestion_edit');
  const all = (g.data.leave_requests ?? []).slice().sort((a, b) => str(b.date_from).localeCompare(str(a.date_from)));
  const mine = all.filter((r) => r.user_id === user.id);
  const pending = all.filter((r) => r.status === 'pendiente' && r.user_id !== user.id);

  return (
    <Page title="Permisos y licencias" actions={<button onClick={() => setCreating(true)}>Nueva solicitud</button>}>
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      {gestion ? (
        <Card title={`Por resolver (${pending.length})`}>
          <Table
            head={['Funcionario', 'Fechas', 'Tipo', 'Motivo', '']}
            empty="No hay solicitudes pendientes."
            rows={pending.map((r) => [
              personName(users.get(str(r.user_id))),
              `${formatDate(r.date_from)}${r.date_to && r.date_to !== r.date_from ? ` – ${formatDate(r.date_to)}` : ''}`,
              kindLabel(r.kind),
              <span className="clip">{str(r.reason)}</span>,
              <button onClick={() => setResolving(r)}>Resolver</button>,
            ])}
          />
        </Card>
      ) : null}
      <Card title="Mis solicitudes">
        <Table
          head={['Fechas', 'Tipo', 'Estado', 'Resolución', '']}
          empty="Aún no ha enviado solicitudes."
          rows={mine.map((r) => [
            `${formatDate(r.date_from)}${r.date_to && r.date_to !== r.date_from ? ` – ${formatDate(r.date_to)}` : ''}`,
            kindLabel(r.kind),
            <Badge tone={STATUS_TONE[str(r.status)] ?? 'neutral'}>{str(r.status)}</Badge>,
            <span className="clip">{str(r.resolution)}</span>,
            r.status === 'pendiente' ? <Withdraw record={r} /> : null,
          ])}
        />
      </Card>
      {creating ? <RequestForm blocks={g.data.schedule_blocks ?? []} courses={byId(core.data.courses ?? [])} onClose={() => setCreating(false)} /> : null}
      {resolving ? <Resolve request={resolving} users={users} onClose={() => setResolving(null)} /> : null}
    </Page>
  );
}

function Withdraw({ record }: { record: Rec }) {
  const { sync, run } = useApp();
  return (
    <button className="ghost danger" onClick={() => window.confirm('¿Retirar la solicitud?') && void run(() => sync.mutate([{ table: 'leave_requests', op: 'delete', id: record.id, expectedRev: record.rev }]), 'Solicitud retirada.')}>
      Retirar
    </button>
  );
}

function RequestForm({ blocks, courses, onClose }: { blocks: Rec[]; courses: Map<string, Rec>; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const [f, setF] = useState({ date_from: todayIso(), date_to: todayIso(), jornada: 'completa', kind: 'administrativo', reason: '' });
  const [materials, setMaterials] = useState<Record<string, BlockMaterial>>({});
  const [tried, setTried] = useState(false);
  const affected = useMemo(() => workdays(f.date_from, f.date_to).flatMap((d) => blocksFor(blocks, [user.id], d).filter((b) => b.type === undefined || b.type === 'clase' || b.type === '').map((b) => ({ date: d, block: b }))), [blocks, f.date_from, f.date_to, user.id]);
  const key = (d: string, id: string) => `${d}|${id}`;
  const missing = affected.filter(({ date, block }) => !(materials[key(date, block.id)]?.instructions ?? '').trim());
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const submit = async () => {
    setTried(true);
    if (!f.reason.trim() || missing.length > 0 || f.date_to < f.date_from) return;
    const block_materials = affected.map(({ date, block }) => {
      const m = materials[key(date, block.id)]!;
      return { block_id: block.id, date, instructions: m.instructions.trim(), link: m.link.trim() };
    });
    const ok = await run(
      () => sync.mutate([{ table: 'leave_requests', op: 'upsert', id: newId('req_'), expectedRev: 0, data: { user_id: user.id, status: 'pendiente', ...f, reason: f.reason.trim(), block_materials } }]),
      'Solicitud enviada.',
    );
    if (ok) onClose();
  };

  return (
    <Modal title="Nueva solicitud" onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <TextInput label="Desde" type="date" value={f.date_from} onChange={(v) => setF((x) => ({ ...x, date_from: v, date_to: x.date_to < v ? v : x.date_to }))} />
          <TextInput label="Hasta" type="date" value={f.date_to} onChange={set('date_to')} error={f.date_to < f.date_from ? 'Debe ser posterior' : undefined} />
          <Select label="Jornada" value={f.jornada} onChange={set('jornada')} options={JORNADAS} />
          <Select label="Tipo" value={f.kind} onChange={set('kind')} options={LEAVE_KINDS} />
        </div>
        <TextArea label="Motivo" value={f.reason} onChange={set('reason')} rows={2} error={tried && !f.reason.trim() ? 'Obligatorio' : undefined} />
        <h3>Material para los bloques afectados</h3>
        {affected.length === 0 ? <p className="muted">No tiene clases en esas fechas según su horario.</p> : null}
        {affected.map(({ date, block }) => {
          const k = key(date, block.id);
          const m = materials[k] ?? { block_id: block.id, date, instructions: '', link: '' };
          const upd = (patch: Partial<BlockMaterial>) => setMaterials((x) => ({ ...x, [k]: { ...m, ...patch } }));
          return (
            <div key={k} className="block-material">
              <strong>
                {formatDate(date, true)} · {str(block.start)}–{str(block.end)} · {str(block.subject)} {str(courses.get(str(block.course_id))?.name)}
              </strong>
              <TextArea label="Instrucciones para quien cubre" value={m.instructions} onChange={(v) => upd({ instructions: v })} rows={2} error={tried && !m.instructions.trim() ? 'Obligatorio' : undefined} />
              <TextInput label="Enlace al material (opcional)" value={m.link} onChange={(v) => upd({ link: v })} placeholder="https://drive.google.com/…" />
            </div>
          );
        })}
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={submit}>Enviar solicitud</button>
        </div>
      </div>
    </Modal>
  );
}

function Resolve({ request, users, onClose }: { request: Rec; users: Map<string, Rec>; onClose: () => void }) {
  const { sync, run, call } = useApp();
  const [decision, setDecision] = useState<'aprobada' | 'rechazada'>('aprobada');
  const [resolution, setResolution] = useState('');
  const [mode, setMode] = useState('blocks');
  const [replacement, setReplacement] = useState('');
  const [assign, setAssign] = useState<Assignment[]>([]);
  const dates = workdays(str(request.date_from), str(request.date_to));
  const materials = Array.isArray(request.block_materials) ? (request.block_materials as Record<string, unknown>[]) : [];

  const submit = async () => {
    const res = await run(
      () =>
        call<{ results: { table: string; record?: Rec }[] }>('API_CORE', 'leave.resolve', {
          id: request.id,
          expectedRev: request.rev,
          decision,
          resolution,
          ...(decision === 'aprobada' ? { replacementMode: mode, replacementUserId: replacement, blockCoverages: mode === 'blocks' ? assign : [] } : {}),
        }),
      decision === 'aprobada' ? 'Solicitud aprobada.' : 'Solicitud rechazada.',
    );
    if (!res) {
      void sync.sync(['leave_requests']).catch(() => {});
      return;
    }
    for (const r of res.results) if (r.record) sync.absorb(r.table, [r.record]);
    onClose();
  };

  return (
    <Modal title={`Resolver solicitud de ${personName(users.get(str(request.user_id)))}`} onClose={onClose} wide>
      <div className="form">
        <p>
          {formatDate(request.date_from, true)}
          {request.date_to && request.date_to !== request.date_from ? ` al ${formatDate(request.date_to, true)}` : ''} · {kindLabel(request.kind)} · {str(request.jornada)}
        </p>
        <p className="muted">{str(request.reason)}</p>
        {materials.length ? (
          <details>
            <summary>Material entregado ({materials.length} bloques)</summary>
            <ul>
              {materials.map((m, i) => (
                <li key={i}>
                  {formatDate(m.date)} — {str(m.instructions)}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        <Select label="Decisión" value={decision} onChange={(v) => setDecision(v as typeof decision)} options={[{ value: 'aprobada', label: 'Aprobar' }, { value: 'rechazada', label: 'Rechazar' }]} />
        <TextArea label="Comentario (visible para quien solicita)" value={resolution} onChange={setResolution} rows={2} />
        {decision === 'aprobada' ? (
          <>
            <Select
              label="Reemplazo"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'blocks', label: 'Cobertura por bloques' },
                { value: 'full_period', label: 'Un reemplazo para todo el periodo' },
                { value: 'none', label: 'Sin reemplazo' },
              ]}
            />
            {mode === 'full_period' ? (
              <Select
                label="Reemplazante"
                value={replacement}
                onChange={setReplacement}
                placeholder="Elegir…"
                options={[...users.values()].filter((u) => u.status === 'active' && u.id !== request.user_id).map((u) => ({ value: u.id, label: personName(u) }))}
              />
            ) : null}
            {mode === 'blocks' ? <CoveragePicker userId={str(request.user_id)} dates={dates} value={assign} onChange={setAssign} /> : null}
          </>
        ) : null}
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={submit} disabled={decision === 'aprobada' && mode === 'full_period' && !replacement}>
            Confirmar
          </button>
        </div>
      </div>
    </Modal>
  );
}
