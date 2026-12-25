/**
 * Solicitudes de permiso por resolver: el funcionario las envía desde el perfil Docente (`PermisoDocente`, con
 * material por bloque) y gestión las resuelve con `leave.resolve` (crea la ausencia y las coberturas de forma
 * atómica) desde «Permisos administrativos».
 */
import { useState } from 'react';
import { dayMonth2 } from '../../lib/ausencias';
import { isClosedYear } from '../../lib/anios';
import { formatDate, todayIso } from '../../lib/dates';
import { type Rec } from '../../lib/sync';
import { useBooks } from '../../ui/books';
import { personName, str, useApp, useTables } from '../../ui/context';
import { Modal, Select, TextArea } from '../../ui/kit';
import { ABSENCE_REASONS } from './Ausencia';
import { kindLabel, workdays } from './common';
import { CoveragePicker, type Assignment } from './CoveragePicker';

const REQUEST_KINDS = ABSENCE_REASONS.filter((k) => k.value !== 'licencia');

const range = (r: Rec) => `${dayMonth2(str(r.date_from))}${r.date_to && r.date_to !== r.date_from ? ` al ${dayMonth2(str(r.date_to))}` : ''}`;

/** Solicitudes pendientes de otros funcionarios (gestión). */
export function PendingRequests({ nameOf }: { nameOf: (id: string) => string }) {
  const { user, info } = useApp();
  // Incluye lo que quedó pendiente en el libro del año recién cerrado.
  const g = useBooks(['leave_requests'], [todayIso(), `${info.activeYear}-06-15`]);
  const [resolving, setResolving] = useState<Rec | null>(null);
  const pending = (g.data.leave_requests ?? []).filter((r) => r.status === 'pendiente' && r.user_id !== user.id).sort((a, b) => str(a.date_from).localeCompare(str(b.date_from)));
  if (!pending.length) return null;
  return (
    <div className="card g-card">
      <div className="g-ch"><h3>
        Solicitudes por resolver <span className="cnt">{pending.length}</span>
      </h3></div>
      {pending.map((r) => (
        <div key={r.id} className="lic-row">
          <span className="dot amber" aria-hidden="true" />
          <span className="lr-n">{nameOf(str(r.user_id))}</span>
          <span>{REQUEST_KINDS.find((k) => k.value === r.kind)?.label ?? kindLabel(r.kind)}</span>
          <span>{range(r)}</span>
          <span className="muted sm clip">{str(r.reason)}</span>
          <span>
            <button className="btn dark sm" onClick={() => setResolving(r)}>
              Resolver
            </button>
          </span>
        </div>
      ))}
      {resolving ? <Resolve request={resolving} onClose={() => setResolving(null)} /> : null}
    </div>
  );
}

function Resolve({ request, onClose }: { request: Rec; onClose: () => void }) {
  const { sync, info, run, call } = useApp();
  const core = useTables(['users']);
  const users = core.data.users ?? [];
  const person = users.find((u) => u.id === request.user_id);
  const [decision, setDecision] = useState<'aprobada' | 'rechazada'>('aprobada');
  const [resolution, setResolution] = useState('');
  const [mode, setMode] = useState('blocks');
  const [replacement, setReplacement] = useState('');
  const [assign, setAssign] = useState<Assignment[]>([]);
  const dates = workdays(str(request.date_from), str(request.date_to));
  const materials = Array.isArray(request.block_materials) ? (request.block_materials as Record<string, unknown>[]) : [];

  /** `leave.resolve` trabaja en el libro activo: una solicitud de un libro cerrado se copia primero (mismo id). */
  const [copied, setCopied] = useState<Rec | null>(null);
  const inActive = async (): Promise<Rec | null> => {
    if (copied) return copied;
    if (!isClosedYear(sync.originOf('leave_requests', request.id), info.activeYear)) return request;
    const res = await run(() => sync.mutate([{ table: 'leave_requests', op: 'upsert', id: request.id, expectedRev: request.rev, data: request }]));
    const copy = (res?.[0]?.record as Rec | undefined) ?? null;
    setCopied(copy);
    return copy;
  };

  const submit = async () => {
    const target = await inActive();
    if (!target) return;
    const res = await run(
      () =>
        call<{ results: { table: string; record?: Rec }[] }>('API_CORE', 'leave.resolve', {
          id: request.id,
          expectedRev: target.rev,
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
    <Modal title={`Resolver solicitud de ${personName(person)}`} onClose={onClose} wide>
      <div className="form">
        <p>
          {formatDate(request.date_from, true)}
          {request.date_to && request.date_to !== request.date_from ? ` al ${formatDate(request.date_to, true)}` : ''} · {REQUEST_KINDS.find((k) => k.value === request.kind)?.label ?? kindLabel(request.kind)}
        </p>
        {request.reason ? <p className="muted">{str(request.reason)}</p> : null}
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
                { value: 'blocks', label: 'Se cubre por bloques' },
                { value: 'full_period', label: 'Una persona todo el período' },
                { value: 'none', label: 'No requiere reemplazo' },
              ]}
            />
            {mode === 'full_period' ? (
              <Select
                label="Reemplazante"
                value={replacement}
                onChange={setReplacement}
                placeholder="Elegir…"
                options={users.filter((u) => u.status === 'active' && u.id !== request.user_id).map((u) => ({ value: u.id, label: personName(u) }))}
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
