/** Metas de entrevistas por persona (`libro_config`, `lcf_metas_entrevistas`). También la usa Configuración. */
import { useState } from 'react';
import { METAS_ID, metaGeneral, metasDe, opConfig, type MetaPersona, type Metas } from '../../../../lib/libroEntrevistas';
import { can } from '../../../../lib/nav';
import { byId, personName, str, useApp, useTables } from '../../../../ui/context';
import { Empty, Status, Table } from '../../../../ui/kit';
import './entrevistas.css';

export function MetasEntrevistas() {
  const { user, sync, run } = useApp();
  const core = useTables(['courses', 'users', 'libro_config']);
  const config = core.data.libro_config ?? [];
  const users = byId(core.data.users ?? []);
  const jefaturas = new Map((core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && c.profesor_jefe_id).map((c) => [str(c.profesor_jefe_id), str(c.name)]));
  const [borrador, setBorrador] = useState<Metas | null>(null);
  const [paraJefes, setParaJefes] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const metas = borrador ?? metasDe(config);
  const general = Math.max(1, Math.min(20, Math.floor(Number(paraJefes ?? metaGeneral(config))) || 1));
  const puede = can(user, 'libro.edit_fichas');
  const activos = [...users.values()].filter((u) => u.status === 'active').sort((a, b) => personName(a).localeCompare(personName(b)));
  const set = (id: string, m: MetaPersona | null) => {
    const { [id]: _x, ...resto } = metas;
    setBorrador(m ? { ...resto, [id]: m } : resto);
  };
  const descartar = () => {
    setBorrador(null);
    setParaJefes(null);
  };
  const guardar = async () => {
    setBusy(true);
    try {
      const prev = config.find((c) => c.id === METAS_ID);
      if (await run(() => sync.mutate([opConfig(prev, METAS_ID, { personas: metas, por_semestre: general })]), 'Metas guardadas.')) descartar();
    } finally {
      setBusy(false);
    }
  };
  if (!puede) return <Empty>Solo el equipo directivo define las metas.</Empty>;
  const conMeta = activos.filter((u) => metas[u.id]);
  return (
    <section className="lib-card">
      <h2 className="lib-h2">Metas de entrevistas</h2>
      <Status loading={core.loading} error={core.error} onRetry={() => void core.refresh()} />
      <p className="muted small">Entrevistas por estudiante en cada semestre; el año pide el doble. Quien no aparece aquí no tiene meta.</p>
      <div className="lib-filtros">
        <select aria-label="Agregar persona" value="" onChange={(e) => e.target.value && set(e.target.value, { por_estudiante: general, alcance: jefaturas.has(e.target.value) ? 'jefatura' : 'asignados' })}>
          <option value="">Agregar persona…</option>
          {activos
            .filter((u) => !metas[u.id])
            .map((u) => (
              <option key={u.id} value={u.id}>
                {personName(u)}
              </option>
            ))}
        </select>
        <span className="ent-lote">
          <input type="number" min={1} max={20} aria-label="Meta general por estudiante" value={paraJefes ?? general} onChange={(e) => setParaJefes(e.target.value)} />
          <span className="small">por estudiante (meta general)</span>
          <button type="button" className="ghost" onClick={() => setBorrador({ ...metas, ...Object.fromEntries(activos.filter((u) => jefaturas.has(u.id)).map((u) => [u.id, { por_estudiante: general, alcance: 'jefatura' as const }])) })}>
            Aplicar a los profesores jefes
          </button>
        </span>
      </div>
      <Table
        head={['Funcionario', 'Por estudiante', 'Estudiantes que cuentan', '']}
        empty="Nadie tiene meta definida."
        rows={conMeta.map((u) => {
          const m = metas[u.id]!;
          return [
            <span>
              {personName(u)}
              {jefaturas.has(u.id) ? <span className="muted small block">Jefatura: {jefaturas.get(u.id)}</span> : null}
            </span>,
            <input type="number" className="ent-num" min={1} max={20} aria-label={`Meta de ${personName(u)}`} value={m.por_estudiante} onChange={(e) => set(u.id, { ...m, por_estudiante: Math.max(1, Math.min(20, Math.floor(Number(e.target.value)) || 1)) })} />,
            <select aria-label={`Estudiantes de ${personName(u)}`} value={m.alcance} onChange={(e) => set(u.id, { ...m, alcance: e.target.value as MetaPersona['alcance'] })}>
              <option value="jefatura">De su jefatura</option>
              <option value="asignados">De todos sus cursos</option>
            </select>,
            <button className="ghost small" onClick={() => set(u.id, null)}>
              Quitar
            </button>,
          ];
        })}
      />
      <div className="row end">
        {borrador || paraJefes !== null ? (
          <button className="ghost" onClick={descartar}>
            Descartar cambios
          </button>
        ) : null}
        <button disabled={(!borrador && paraJefes === null) || busy} onClick={() => void guardar()}>
          Guardar metas
        </button>
      </div>
    </section>
  );
}
export default MetasEntrevistas;
