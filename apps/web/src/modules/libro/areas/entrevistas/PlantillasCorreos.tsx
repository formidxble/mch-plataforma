/** Plantillas de correo a apoderados (`libro_config`, `lcf_plantillas_correos`) con vista previa. También la usa Configuración. */
import { useState } from 'react';
import { EJEMPLO, MARCADORES, marcadoresDesconocidos, opConfig, plantillasDe, PLANTILLAS, PLANTILLAS_ID, PLANTILLA_IDS, rellenar, type PlantillaId } from '../../../../lib/libroEntrevistas';
import { can } from '../../../../lib/nav';
import { useApp, useTables } from '../../../../ui/context';
import { Empty, Select, Status, TextArea, TextInput } from '../../../../ui/kit';
import './entrevistas.css';

export function PlantillasCorreos() {
  const { user, sync, run } = useApp();
  const core = useTables(['libro_config']);
  const config = core.data.libro_config ?? [];
  const [cual, setCual] = useState<PlantillaId>('citacion');
  const [borrador, setBorrador] = useState<Partial<ReturnType<typeof plantillasDe>>>({});
  const [busy, setBusy] = useState(false);
  if (!can(user, 'libro.edit_fichas')) return <Empty>Solo el equipo directivo edita las plantillas.</Empty>;
  const guardadas = plantillasDe(config);
  const p = borrador[cual] ?? guardadas[cual];
  const set = (v: Partial<typeof p>) => setBorrador((b) => ({ ...b, [cual]: { ...p, ...v } }));
  const malos = marcadoresDesconocidos(p);
  const vista = rellenar(p, EJEMPLO);
  const cambios = Object.keys(borrador).length > 0;
  const original = p.asunto === PLANTILLAS[cual].asunto && p.texto === PLANTILLAS[cual].texto;
  const guardar = async () => {
    setBusy(true);
    try {
      const prev = config.find((c) => c.id === PLANTILLAS_ID);
      if (await run(() => sync.mutate([opConfig(prev, PLANTILLAS_ID, { plantillas: { ...guardadas, ...borrador } })]), 'Plantillas guardadas.')) setBorrador({});
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="lib-grid2">
      <section className="lib-card form">
        <h2 className="lib-h2">Plantillas de correo</h2>
        <Status loading={core.loading} error={core.error} onRetry={() => void core.refresh()} />
        <Select label="Plantilla" value={cual} onChange={(v) => setCual(v as PlantillaId)} options={PLANTILLA_IDS.map((id) => ({ value: id, label: PLANTILLAS[id].label }))} />
        <TextInput label="Asunto" value={p.asunto} onChange={(v) => set({ asunto: v })} />
        <TextArea label="Texto" rows={14} value={p.texto} onChange={(v) => set({ texto: v })} />
        {malos.length ? <p className="alert warn">No existe: {malos.map((m) => `{${m}}`).join(', ')}. Se vería tal cual en el correo.</p> : null}
        <details className="ent-bloque">
          <summary>Datos que se completan solos</summary>
          <dl className="ent-marcadores">
            {MARCADORES.map((m) => (
              <div key={m.id}>
                <dt>
                  <code>{`{${m.id}}`}</code>
                </dt>
                <dd>{m.label}</dd>
              </div>
            ))}
          </dl>
        </details>
        <div className="row end wrap">
          {original ? null : (
            <button className="ghost" onClick={() => set({ asunto: PLANTILLAS[cual].asunto, texto: PLANTILLAS[cual].texto })}>
              Volver al texto original
            </button>
          )}
          {cambios ? (
            <button className="ghost" onClick={() => setBorrador({})}>
              Descartar cambios
            </button>
          ) : null}
          <button disabled={!cambios || busy || !p.asunto.trim() || !p.texto.trim()} onClick={() => void guardar()}>
            Guardar plantillas
          </button>
        </div>
      </section>
      <section className="lib-card" aria-label="Vista previa">
        <h2 className="lib-h2">Vista previa</h2>
        <p className="muted small">Con datos de ejemplo.</p>
        <p>
          <strong>{vista.asunto}</strong>
        </p>
        <p className="pre">{vista.texto}</p>
      </section>
    </div>
  );
}
export default PlantillasCorreos;
