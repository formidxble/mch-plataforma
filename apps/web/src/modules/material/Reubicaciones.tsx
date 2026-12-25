/**
 * Reubicaciones y correcciones curriculares (solo UTP, `material.relocate`): historial de lo reubicado o
 * marcado como «No corresponde» (con deshacer), aportes de docentes por revisar y material fuera del banco.
 * A diferencia del banco anterior, cada cambio se aplica de inmediato en el servidor (no queda en el navegador).
 */
import { CircleCheck, Eye, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { asigKey, cursoKey } from '../../lib/bancoCiclos';
import { can } from '../../lib/nav';
import { ACTION_LABEL, logOf, placeText, relocationRows, undone } from '../../lib/reubicacion';
import type { Rec } from '../../lib/sync';
import { byId, personName, useApp, useTables } from '../../ui/context';
import { Modal, Select, Status, TextArea } from '../../ui/kit';
import { MtHead, useBanco, type BancoData } from './bancoComun';
import { VistaPrevia } from './VistaPrevia';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const fecha = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
};
const TONE: Record<string, string> = { reubicar: 'navy', eliminar: 'warn', pii: 'err', deshacer: 'neutral', publicar: 'ok' };

export function Reubicaciones() {
  const { user, sync, run } = useApp();
  const data = useBanco();
  const core = useTables(['users']);
  const users = byId(core.data.users ?? []);
  const [tab, setTab] = useState<'cambios' | 'pendientes' | 'fuera'>('cambios');
  const [preview, setPreview] = useState<Rec | null>(null);
  const [moving, setMoving] = useState<Rec | null>(null);
  const rows = useMemo(() => relocationRows(data.all), [data.all]);
  const pendientes = useMemo(() => data.all.filter((m) => m.status === 'pendiente'), [data.all]);
  const fuera = useMemo(() => data.all.filter((m) => m.status === 'archivado' || m.status === 'cuarentena'), [data.all]);
  const names = { curso: data.labels.curso, asig: data.labels.asig, unidad: data.unitName };
  const where = (m: Rec) => [data.labels.curso(cursoKey(m)), data.labels.asig(asigKey(m)), data.unitOf(m)].filter(Boolean).join(' · ') || 'Sin curso asignado';

  const undo = async (m: Rec) => {
    const next = undone(m, { at: new Date().toISOString(), by: user.id, reason: 'Se deshizo la reubicación' });
    if (!next) return;
    await run(() => sync.mutate([{ table: 'materials', op: 'upsert', id: m.id, expectedRev: m.rev, data: next }]), 'Reubicación deshecha.');
  };
  /** Solo se deshace la última reubicación vigente del material. */
  const canUndo = (m: Rec, at: string) => {
    const last = logOf(m).find((e) => e.action === 'reubicar' || e.action === 'deshacer');
    return m.status === 'activo' && last?.action === 'reubicar' && last.at === at;
  };

  const tabs = [
    { id: 'cambios' as const, label: `Correcciones (${rows.length})` },
    { id: 'pendientes' as const, label: `Por revisar (${pendientes.length})` },
    { id: 'fuera' as const, label: `Archivo y cuarentena (${fuera.length})` },
  ];

  return (
    <section className="mt-page" aria-label="Reubicaciones y correcciones curriculares">
      <MtHead title={`Reubicaciones y Correcciones Curriculares (${rows.length})`} subtitle="Los cambios que marcas con «Reubicar» se aplican de inmediato en el banco para todo el colegio. Desde aquí puedes revisarlos o deshacerlos, publicar los aportes de los docentes y devolver material archivado." />
      <Status loading={data.t.loading && !data.all.length} error={data.t.error} onRetry={() => void data.t.refresh()} />
      <div className="mt-seg tabs" role="tablist" aria-label="Secciones">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'cambios' ? (
        rows.length === 0 ? (
          <div className="mt-panel mt-plan-empty">
            <CircleCheck size={30} aria-hidden="true" className="ok" />
            <h2>No hay reubicaciones pendientes</h2>
            <p>
              Si encuentras una guía o prueba ubicada en un curso, asignatura o unidad que no corresponde, haz clic en el botón <strong>"Reubicar"</strong> en la tarjeta o dentro de la vista previa para moverla al lugar correcto.
            </p>
          </div>
        ) : (
          <div className="mt-panel mt-table-wrap">
            <table className="mt-table">
              <thead>
                <tr>
                  <th>Material</th>
                  <th>Cambio</th>
                  <th>Desde → Hacia</th>
                  <th>Motivo / Reportado por</th>
                  <th>Fecha y responsable</th>
                  <th className="right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ material: m, entry }) => (
                  <tr key={`${m.id}-${entry.at}`}>
                    <td>
                      <strong className="mt-title sm">{s(m.name)}</strong>
                    </td>
                    <td>
                      <span className={`mt-badge ${TONE[entry.action] ?? 'neutral'}`}>{ACTION_LABEL[entry.action]}</span>
                    </td>
                    <td className="small">{entry.from && entry.to ? `${placeText(entry.from, names)} → ${placeText(entry.to, names)}` : where(m)}</td>
                    <td className="small">
                      {entry.reason || '—'}
                      {entry.reported_by ? <div className="mt-muted">Reportado por: {entry.reported_by}</div> : null}
                    </td>
                    <td className="small">
                      {fecha(entry.at)}
                      <div className="mt-muted">{personName(users.get(entry.by)) || 'UTP'}</div>
                    </td>
                    <td>
                      <div className="mt-row-actions">
                        <button className="mt-btn sm" onClick={() => setPreview(m)} aria-label={`Vista previa de ${s(m.name)}`}>
                          <Eye size={12} aria-hidden="true" />
                        </button>
                        {canUndo(m, entry.at) ? (
                          <button className="mt-btn sm" onClick={() => void undo(m)}>
                            <Undo2 size={12} aria-hidden="true" /> Deshacer
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <MaterialList list={tab === 'pendientes' ? pendientes : fuera} data={data} users={users} where={where} onPreview={setPreview} onMove={setMoving} empty={tab === 'pendientes' ? 'No hay aportes por revisar.' : 'No hay material archivado ni en cuarentena.'} />
      )}

      {preview ? <VistaPrevia material={preview} data={data} onClose={() => setPreview(null)} /> : null}
      {moving ? <Mover material={moving} onClose={() => setMoving(null)} /> : null}
    </section>
  );
}

const STATUS: Record<string, { label: string; tone: string }> = { pendiente: { label: 'Por revisar', tone: 'warn' }, archivado: { label: 'Archivado', tone: 'neutral' }, cuarentena: { label: 'Cuarentena', tone: 'err' } };

function MaterialList({ list, users, where, onPreview, onMove, empty }: { list: Rec[]; data: BancoData; users: Map<string, Rec>; where: (m: Rec) => string; onPreview: (m: Rec) => void; onMove: (m: Rec) => void; empty: string }) {
  const { user } = useApp();
  const quarantineAdmin = user.role === 'admin' && user.perms.includes('material.quarantine_admin');
  if (!list.length) return <div className="mt-panel mt-empty">{empty}</div>;
  return (
    <div className="mt-panel mt-table-wrap">
      <table className="mt-table">
        <thead>
          <tr>
            <th>Material</th>
            <th>Curso / Asignatura / Unidad</th>
            <th>Estado</th>
            <th>Aporte de</th>
            <th className="right">Acciones</th>
          </tr>
        </thead>
        <tbody>
          {list.map((m) => (
            <tr key={m.id}>
              <td>
                <strong className="mt-title sm">{s(m.name) || 'Sin nombre'}</strong>
              </td>
              <td className="small">{where(m)}</td>
              <td>
                <span className={`mt-badge ${STATUS[s(m.status)]?.tone ?? 'neutral'}`}>{STATUS[s(m.status)]?.label ?? s(m.status)}</span>
              </td>
              <td className="small">{personName(users.get(s(m.author_id))) || '—'}</td>
              <td>
                <div className="mt-row-actions">
                  <button className="mt-btn sm" onClick={() => onPreview(m)}>
                    <Eye size={12} aria-hidden="true" /> Ver
                  </button>
                  {m.status !== 'cuarentena' || quarantineAdmin ? (
                    <button className="mt-btn sm" onClick={() => onMove(m)} disabled={!can(user, 'material.relocate')}>
                      Mover
                    </button>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Publicar en el banco, archivar o enviar a cuarentena (mueve el archivo en Drive). */
function Mover({ material, onClose }: { material: Rec; onClose: () => void }) {
  const { call, run, sync } = useApp();
  const [destino, setDestino] = useState(material.status === 'activo' ? 'archivo' : 'banco');
  const [reason, setReason] = useState('');
  const submit = async () => {
    const res = await run(() => call<{ record: Rec }>('API_MATERIAL', 'files.relocate', { id: material.id, expectedRev: material.rev, destino, reason }), 'Material actualizado.');
    if (res?.record) {
      sync.absorb('materials', [res.record]);
      onClose();
    } else void sync.sync(['materials']).catch(() => {});
  };
  return (
    <Modal title={`Mover «${s(material.name)}»`} onClose={onClose}>
      <div className="form">
        <Select
          label="Destino"
          value={destino}
          onChange={setDestino}
          options={[
            { value: 'banco', label: 'Publicar en el banco' },
            { value: 'archivo', label: 'Archivar' },
            { value: 'cuarentena', label: 'Cuarentena (contiene datos personales)' },
          ]}
        />
        {destino === 'cuarentena' ? <TextArea label="Motivo (sin copiar los datos personales)" value={reason} onChange={setReason} rows={2} /> : null}
        <div className="row end">
          <button onClick={() => void submit()} disabled={destino === 'cuarentena' && !reason.trim()}>
            Confirmar
          </button>
        </div>
      </div>
    </Modal>
  );
}
