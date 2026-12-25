/** Reinicio de una ficha (solo UTP): pide motivo y confirmación escrita; lo anterior queda eliminado, no borrado. */
import { useState } from 'react';
import { FRASE_REINICIO, opsReiniciar, SECCION } from '../../../../lib/libroTraspaso';
import { newId, type Rec } from '../../../../lib/sync';
import { str } from '../../../../ui/context';
import { Check, Modal, Select, TextInput } from '../../ui';
import { useGuardar } from './datos';

export function Reiniciar({ course, filas, evento, hoy, onClose, onDescargar }: { course: Rec; filas: ReadonlyMap<string, Rec>; evento: Rec | undefined; hoy: string; onClose: () => void; onDescargar: () => void }) {
  const { guardar, por } = useGuardar();
  const [que, setQue] = useState('');
  const [motivo, setMotivo] = useState('');
  const [frase, setFrase] = useState('');
  const [conserva, setConserva] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const rows = [...filas.values()].filter((r) => r.seccion !== 'curso_nuevo' && (que ? r.seccion === que : true));
  const listo = motivo.trim().length >= 5 && frase.trim() === FRASE_REINICIO && rows.length > 0;
  const aplicar = async () => {
    setOcupado(true);
    const ops = opsReiniciar(rows, { conservarAsignacion: conserva, motivo, hoy, por }, newId);
    if (evento && (!que || que === 'conclusion')) ops.push({ table: 'course_events', op: 'delete', id: evento.id, expectedRev: evento.rev });
    const ok = await guardar(ops, 'Ficha reiniciada.');
    setOcupado(false);
    if (ok) onClose();
  };
  return (
    <Modal title={`Reiniciar ficha de ${str(course.name)}`} onClose={onClose}>
      <div className="form">
        <p className="alert warn">Se vacía lo escrito para comenzar de nuevo. Lo anterior sale de la plataforma y queda en la planilla con su fecha de eliminación.</p>
        <Select label="Qué reiniciar" value={que} onChange={setQue} options={[{ value: '', label: 'Toda la ficha' }, ...[...filas.values()].flatMap((r) => (SECCION[str(r.seccion)] ? [{ value: str(r.seccion), label: SECCION[str(r.seccion)]!.titulo }] : []))]} />
        <Check label="Conservar a quién está asignada cada sección y su plazo" checked={conserva} onChange={setConserva} />
        <TextInput label="Motivo" value={motivo} onChange={setMotivo} />
        <TextInput label={`Para confirmar, escriba ${FRASE_REINICIO}`} value={frase} onChange={setFrase} />
        <div className="row end">
          <button className="lib-btn" onClick={onDescargar}>Descargar antes una copia</button>
          <button className="ghost" onClick={onClose}>Cancelar</button>
          <button className="danger" disabled={!listo || ocupado} onClick={() => void aplicar()}>{ocupado ? 'Reiniciando…' : 'Reiniciar'}</button>
        </div>
      </div>
    </Modal>
  );
}
