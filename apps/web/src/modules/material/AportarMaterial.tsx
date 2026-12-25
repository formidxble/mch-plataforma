/** Aportar material: el archivo entra como «Por revisar» hasta que UTP lo publica en el banco (Reubicaciones). */
import { useState } from 'react';
import { MATERIAL_KINDS } from '../../lib/banco';
import { newId, type Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import { fileToBase64, MAX_UPLOAD_BYTES, Modal, Select, TextArea, TextInput } from '../../ui/kit';
import { CurriculoFields, OaPicker } from './CurriculoFields';
import type { CatalogIndex } from './useCatalog';

export function AportarMaterial({ index, onClose }: { index: CatalogIndex | null; onClose: () => void }) {
  const { call, run, sync } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ curso: '', asignatura: '', unidad: '', kind: 'guia', oas: [] as string[], extracto: '', anio: String(new Date().getFullYear()) });
  const [busy, setBusy] = useState(false);
  const tooBig = (file?.size ?? 0) > MAX_UPLOAD_BYTES;
  const submit = async () => {
    if (!file || tooBig) return;
    setBusy(true);
    try {
      const dataBase64 = await fileToBase64(file);
      const res = await run(
        () =>
          call<{ record: Rec }>('API_MATERIAL', 'files.upload', {
            id: newId('mat_'),
            name: file.name,
            mimeType: file.type,
            dataBase64,
            curso: f.curso.trim(),
            asignatura: f.asignatura.trim(),
            unidad: f.unidad.trim(),
            kind: f.kind,
            oas: f.oas,
            extracto: f.extracto.trim(),
            ...(/^\d{4}$/.test(f.anio) ? { anio: Number(f.anio) } : {}),
          }),
        'Material enviado a revisión.',
      );
      if (res?.record) {
        sync.absorb('materials', [res.record]);
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Aportar material" onClose={onClose} wide>
      <div className="form">
        <div className="field">
          <label htmlFor="mat-file">Archivo (PDF, imagen u Office, máx. 10 MB)</label>
          <input id="mat-file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx,.pptx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {tooBig ? <small className="error-text">Supera los 10 MB</small> : null}
        </div>
        <div className="row wrap">
          <CurriculoFields index={index} curso={f.curso} asignatura={f.asignatura} unidad={f.unidad} onChange={(p) => setF((x) => ({ ...x, ...p, ...(p.curso !== undefined || p.asignatura !== undefined ? { oas: [] } : {}) }))} />
        </div>
        <div className="row wrap">
          <Select label="Tipo" value={f.kind} onChange={(v) => setF((x) => ({ ...x, kind: v }))} options={MATERIAL_KINDS} />
          <TextInput label="Año" value={f.anio} onChange={(v) => setF((x) => ({ ...x, anio: v.replace(/\D/g, '').slice(0, 4) }))} />
        </div>
        <div className="field">
          <span className="field-label">Objetivos de Aprendizaje ({f.oas.length})</span>
          <OaPicker index={index} curso={f.curso} asignatura={f.asignatura} unidad={f.unidad} value={f.oas} onChange={(oas) => setF((x) => ({ ...x, oas }))} disabled={false} />
        </div>
        <TextArea label="Descripción breve (sin datos de estudiantes)" value={f.extracto} onChange={(v) => setF((x) => ({ ...x, extracto: v }))} rows={2} />
        <p className="muted small">El material queda pendiente hasta que UTP lo revise y lo publique en el banco.</p>
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={submit} disabled={!file || tooBig || busy}>
            {busy ? 'Subiendo…' : 'Enviar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
