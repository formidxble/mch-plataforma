/** Plazo común, excepciones y guías de la ficha de traspaso (`libro_config` `traspaso`). Para UTP. */
import { Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { fechaCorta } from '../../../../lib/libroRegistro';
import { cursosEnOrden, guiaDe, leerConfig, opConfig, SECCION, SECCIONES, type Config } from '../../../../lib/libroTraspaso';
import { can } from '../../../../lib/nav';
import { byId, personName, str, useApp, useTables } from '../../../../ui/context';
import { Select, Status, TextArea, TextInput } from '../../ui';
import './traspaso.css';

export function ConfigTraspaso() {
  const { user, sync, run } = useApp();
  const core = useTables(['courses', 'users', 'libro_config']);
  const users = core.data.users ?? [];
  const cursos = cursosEnOrden(core.data.courses ?? []);
  const { rev, ...actual } = useMemo(() => leerConfig(core.data.libro_config ?? []), [core.data.libro_config]);
  const c: Config = actual;
  const nombre = useMemo(() => {
    const u = byId(core.data.users ?? []);
    const k = byId(core.data.courses ?? []);
    return (tipo: string, id: string) => (tipo === 'curso' ? str(k.get(id)?.name) : personName(u.get(id))) || 'Sin registro';
  }, [core.data.users, core.data.courses]);
  const [fecha, setFecha] = useState<string | null>(null);
  const [ex, setEx] = useState({ quien: '', fecha: '', motivo: '' });
  const [sec, setSec] = useState('tray_ped');
  const [guia, setGuia] = useState<{ preguntas: string; ejemplo: string } | null>(null);
  if (!can(user, 'libro.edit_fichas')) return null;
  const guardar = (x: Partial<Config>, ok: string) => run(() => sync.mutate([opConfig({ ...c, ...x }, rev)]), ok);
  const g = guiaDe(sec, c);
  const gv = guia ?? { preguntas: g.preguntas.join('\n'), ejemplo: g.ejemplo };
  const [tipo, id] = ex.quien.split(':') as ['usuario' | 'curso', string];
  return (
    <div className="tra-config">
      <Status loading={core.loading} error={core.error} onRetry={() => void core.refresh()} />
      <section className="lib-card">
        <h2 className="lib-h2">Plazo de la ficha de traspaso</h2>
        <div className="row wrap">
          <TextInput label="Fecha tope para todos" type="date" value={fecha ?? c.fecha_tope} onChange={setFecha} />
          <button disabled={fecha === null || fecha === c.fecha_tope} onClick={() => void guardar({ fecha_tope: fecha ?? '' }, 'Plazo guardado.').then((ok) => ok && setFecha(null))}>Guardar plazo</button>
        </div>
        <h2 className="lib-h2">Excepciones</h2>
        {c.excepciones.length ? (
          <ul className="tra-exc">
            {c.excepciones.map((x, i) => (
              <li key={`${x.tipo}${x.id}`}>
                <span><strong>{nombre(x.tipo, x.id)}</strong>: hasta el {fechaCorta(x.fecha)}{x.motivo ? ` (${x.motivo})` : ''}</span>
                <button className="icon" aria-label={`Quitar excepción de ${nombre(x.tipo, x.id)}`} onClick={() => void guardar({ excepciones: c.excepciones.filter((_, n) => n !== i) }, 'Excepción eliminada.')}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Sin excepciones: todos tienen la misma fecha.</p>
        )}
        <div className="row wrap">
          <Select label="Curso o persona" value={ex.quien} onChange={(quien) => setEx((x) => ({ ...x, quien }))} placeholder="Elegir…" options={[...cursos.map((k) => ({ value: `curso:${k.id}`, label: str(k.name) })), ...users.filter((u) => u.status === 'active').map((u) => ({ value: `usuario:${u.id}`, label: personName(u) })).sort((a, b) => a.label.localeCompare(b.label, 'es'))]} />
          <TextInput label="Nueva fecha" type="date" value={ex.fecha} onChange={(v) => setEx((x) => ({ ...x, fecha: v }))} />
          <TextInput label="Motivo (opcional)" value={ex.motivo} onChange={(motivo) => setEx((x) => ({ ...x, motivo }))} />
          <button
            disabled={!id || !ex.fecha}
            onClick={() => void guardar({ excepciones: [...c.excepciones.filter((x) => !(x.tipo === tipo && x.id === id)), { tipo, id, fecha: ex.fecha, motivo: ex.motivo.trim() }] }, 'Excepción guardada.').then((ok) => ok && setEx({ quien: '', fecha: '', motivo: '' }))}
          >
            Agregar excepción
          </button>
        </div>
      </section>
      <section className="lib-card">
        <h2 className="lib-h2">Guías «¿Qué considerar?»</h2>
        <Select label="Sección" value={sec} onChange={(v) => (setSec(v), setGuia(null))} options={SECCIONES.filter((d) => d.grupo !== 5).map((d) => ({ value: d.key, label: d.titulo }))} />
        <TextArea label="Preguntas orientadoras (una por línea)" value={gv.preguntas} onChange={(preguntas) => setGuia({ ...gv, preguntas })} />
        <TextArea label="Ejemplo" value={gv.ejemplo} onChange={(ejemplo) => setGuia({ ...gv, ejemplo })} rows={3} />
        <div className="row end">
          {c.guias[sec] ? (
            <button className="ghost" onClick={() => void guardar({ guias: Object.fromEntries(Object.entries(c.guias).filter(([k]) => k !== sec)) }, `Se repuso la guía original de «${SECCION[sec]!.titulo}».`).then((ok) => ok && setGuia(null))}>Reponer la original</button>
          ) : null}
          <button disabled={!guia} onClick={() => void guardar({ guias: { ...c.guias, [sec]: { preguntas: gv.preguntas.split('\n').map((x) => x.trim()).filter(Boolean), ejemplo: gv.ejemplo.trim() } } }, 'Guía guardada.').then((ok) => ok && setGuia(null))}>Guardar guía</button>
        </div>
      </section>
    </div>
  );
}
export default ConfigTraspaso;
