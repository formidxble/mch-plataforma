/**
 * Borrador de correo al apoderado: se revisa aquí y se abre en Gmail o en el programa de correo. El colegio no envía
 * correos externos desde el servidor (docs/05): lo manda la persona desde su cuenta.
 */
import { useState } from 'react';
import { apoderadoDe, enlaceGmail, enlaceMailto, plantillasDe, PLANTILLAS, PLANTILLA_IDS, rellenar, type PlantillaId } from '../../../../lib/libroEntrevistas';
import type { Rec } from '../../../../lib/sync';
import { useApp } from '../../../../ui/context';
import { Modal, Select, TextArea, TextInput } from '../../../../ui/kit';

export function CorreoModal({ student, inicial, valores, config, soloEsta, onClose }: { student: Rec | undefined; inicial: PlantillaId; valores: Record<string, string>; config: Rec[]; soloEsta?: boolean; onClose: () => void }) {
  const { toast } = useApp();
  const plantillas = plantillasDe(config);
  const [cual, setCual] = useState<PlantillaId>(inicial);
  const [para, setPara] = useState(apoderadoDe(student).correo);
  const [m, setM] = useState(() => rellenar(plantillas[inicial], valores));
  const cambiar = (id: PlantillaId) => (setCual(id), setM(rellenar(plantillas[id], valores)));
  const valido = /^[^\s@,;?&]+@[^\s@,;?&]+\.[^\s@,;?&]+$/.test(para.trim());
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(`${m.asunto}\n\n${m.texto}`);
      toast('Texto copiado.', 'ok');
    } catch {
      toast('No se pudo copiar. Seleccione el texto y cópielo a mano.', 'error');
    }
  };
  return (
    <Modal title="Correo al apoderado" onClose={onClose} wide>
      <div className="form">
        {soloEsta ? null : <Select label="Plantilla" value={cual} onChange={(v) => cambiar(v as PlantillaId)} options={PLANTILLA_IDS.filter((id) => id !== 'acuerdos').map((id) => ({ value: id, label: PLANTILLAS[id].label }))} />}
        <TextInput label="Para" type="email" value={para} onChange={setPara} {...(apoderadoDe(student).correo ? {} : { hint: 'La ficha no tiene correo del apoderado.' })} />
        <TextInput label="Asunto" value={m.asunto} onChange={(v) => setM((x) => ({ ...x, asunto: v }))} />
        <TextArea label="Mensaje" rows={12} value={m.texto} onChange={(v) => setM((x) => ({ ...x, texto: v }))} />
        <p className="muted small">Se abre como borrador en su correo. Usted lo revisa y lo envía.</p>
        <div className="row end wrap">
          <button className="ghost" onClick={() => void copiar()}>
            Copiar texto
          </button>
          {valido ? (
            <>
              <a className="button-like ghost" href={enlaceMailto(para.trim(), m)}>
                Otro programa de correo
              </a>
              <a className="button-like" href={enlaceGmail(para.trim(), m)} target="_blank" rel="noopener noreferrer">
                Abrir en Gmail
              </a>
            </>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
