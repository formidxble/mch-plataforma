/** Asignación de secciones: automática para todos los cursos y manual por sección, con aviso por correo opcional. */
import { useMemo, useState } from 'react';
import { asignables, dataDe, encargados, lista, opSeccion, opsAsignar, proponerAsignacion, type SeccionDef } from '../../../../lib/libroTraspaso';
import type { Rec } from '../../../../lib/sync';
import { personName, str, useApp } from '../../../../ui/context';
import { Check, Modal, Select, TextInput } from '../../ui';
import { useGuardar, type Fichas } from './datos';

/** Correo breve, sin datos de estudiantes. */
export function useAvisar() {
  const { call } = useApp();
  return async (list: { email: string; cuerpo: string }[], asunto: string): Promise<number> => {
    let enviados = 0;
    for (const x of list) {
      try {
        await call('API_LIBRO', 'mail.send', { to: [x.email], subject: asunto, body: x.cuerpo });
        enviados++;
      } catch {
        // Un correo que falla no detiene a los demás: se informa el total enviado.
      }
    }
    return enviados;
  };
}
export const cuerpoAviso = (n: number, cursos: string[], plazo: string) =>
  `Tiene ${n} ${n === 1 ? 'sección pendiente' : 'secciones pendientes'} de la ficha de traspaso (${cursos.join(', ')}).${plazo ? ` Plazo: ${plazo}.` : ''}\n\nPara completarlas, entre a la plataforma, Libro de Clases, Ficha de traspaso, «Mis secciones».`;

export function AsignarTodo({ t, onClose, ficha }: { t: Fichas; onClose: () => void; ficha: string }) {
  const { toast } = useApp();
  const { guardar } = useGuardar();
  const avisar = useAvisar();
  const p = useMemo(() => proponerAsignacion(t.courses, t.users, t.filas), [t.courses, t.users, t.filas]);
  const [correo, setCorreo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const personas = [...new Set(p.asignar.map((a) => a.userId))];
  const aplicar = async () => {
    setOcupado(true);
    const ok = await guardar(opsAsignar(ficha, p.asignar, t.filas, t.hoy, true), `${p.asignar.length} secciones asignadas.`);
    if (ok && correo) {
      const n = await avisar(
        personas.flatMap((id) => {
          const suyas = p.asignar.filter((a) => a.userId === id);
          const email = str(t.personas.get(id)?.email);
          return email ? [{ email, cuerpo: cuerpoAviso(suyas.length, [...new Set(suyas.map((a) => str(a.course.name)))], t.config.fecha_tope) }] : [];
        }),
        'Ficha de traspaso: secciones asignadas',
      );
      toast(`Se avisó por correo a ${n} de ${personas.length} personas.`, n === personas.length ? 'ok' : 'info');
    }
    setOcupado(false);
    if (ok) onClose();
  };
  return (
    <Modal title="Asignar automáticamente" onClose={onClose}>
      <p>Las observaciones del curso van al profesor jefe y las de PIE a su profesional. Lo que ya está asignado no cambia.</p>
      <p>
        <strong>{p.asignar.length}</strong> {p.asignar.length === 1 ? 'sección' : 'secciones'} para <strong>{personas.length}</strong> {personas.length === 1 ? 'persona' : 'personas'}.
      </p>
      {p.avisos.length ? (
        <div className="alert warn">
          <p>Quedan por asignar a mano:</p>
          <ul>
            {p.avisos.map((a) => (
              <li key={`${a.course.id}${a.falta}`}>
                {str(a.course.name)}, {a.falta === 'jefe' ? 'profesor jefe' : 'PIE'}: {a.motivo}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {p.asignar.length ? <Check label="Avisar por correo a cada persona" checked={correo} onChange={setCorreo} /> : null}
      <div className="row end">
        <button className="ghost" onClick={onClose}>Cancelar</button>
        <button onClick={() => void aplicar()} disabled={ocupado || !p.asignar.length}>{ocupado ? 'Asignando…' : 'Asignar'}</button>
      </div>
    </Modal>
  );
}

export function AsignarSeccion({ t, course, def, fila, ficha, onClose }: { t: Fichas; course: Rec; def: SeccionDef; fila: Rec | undefined; ficha: string; onClose: () => void }) {
  const { toast } = useApp();
  const { guardar } = useGuardar();
  const avisar = useAvisar();
  const [resp, setResp] = useState(str(fila?.responsible_id));
  const [colab, setColab] = useState<string[]>(lista(fila?.colaborador_ids));
  const [fecha, setFecha] = useState(str(fila?.due_date));
  const [correo, setCorreo] = useState(false);
  const antes = encargados(fila);
  // Quien ya la tiene a cargo sigue en la lista aunque hoy no tenga el curso.
  const base = asignables(t.users, course.id);
  const gente = [...base, ...antes.filter((id) => !base.some((u) => u.id === id)).flatMap((id) => t.personas.get(id) ?? [])];
  const guarda = async () => {
    const colaborador_ids = colab.filter((x) => x !== resp);
    const ok = await guardar([opSeccion(ficha, course.id, def.key, fila, { responsible_id: resp, colaborador_ids, due_date: fecha, data: { ...dataDe(fila), asignado: { fecha: t.hoy, auto: false } } })], 'Asignación guardada.');
    if (!ok) return;
    const nuevos = [resp, ...colaborador_ids].filter((id) => id && !antes.includes(id));
    if (correo && nuevos.length) {
      const n = await avisar(nuevos.flatMap((id) => (str(t.personas.get(id)?.email) ? [{ email: str(t.personas.get(id)?.email), cuerpo: cuerpoAviso(1, [str(course.name)], fecha || t.config.fecha_tope) }] : [])), 'Ficha de traspaso: sección asignada');
      toast(`Se avisó por correo a ${n} de ${nuevos.length} personas.`, n === nuevos.length ? 'ok' : 'info');
    }
    onClose();
  };
  return (
    <Modal title={`Asignar: ${def.titulo}`} onClose={onClose}>
      <div className="form">
        <Select label="Responsable" value={resp} onChange={setResp} placeholder="Sin responsable" options={gente.map((u) => ({ value: u.id, label: personName(u) }))} />
        <fieldset className="tra-gente">
          <legend>También pueden escribirla</legend>
          {gente.filter((u) => u.id !== resp).map((u) => (
            <Check key={u.id} label={personName(u)} checked={colab.includes(u.id)} onChange={(v) => setColab((l) => (v ? [...l, u.id] : l.filter((x) => x !== u.id)))} />
          ))}
        </fieldset>
        <p className="muted small">Aparecen quienes tienen este curso a su cargo. Si falta alguien, agréguele el curso en Usuarios y permisos.</p>
        <TextInput label="Plazo solo para esta sección (opcional)" type="date" value={fecha} onChange={setFecha} />
        <Check label="Avisar por correo a quien se agrega" checked={correo} onChange={setCorreo} />
        <div className="row end">
          <button className="ghost" onClick={onClose}>Cancelar</button>
          <button onClick={() => void guarda()}>Guardar</button>
        </div>
      </div>
    </Modal>
  );
}
