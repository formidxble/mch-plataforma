/**
 * Documentos del estudiante: por área y tipo, vista previa en la plataforma, versión nueva (la anterior se conserva),
 * datos editables y eliminación. Lo reservado de otras áreas solo se cuenta.
 */
import { Download, Eye, FileUp, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { areaLabel, areasFor, AREAS } from '../../../../lib/eventForm';
import { variablesDe } from '../../../../lib/libroConfig';
import { anteriores, datosVersion, documentosDe, KIND_ACTA, opDoc, opsReemplazo, puedeEditarDoc, tipoDocumento, TIPOS_DOCUMENTO, vigentes } from '../../../../lib/libroDocumentos';
import { documentoData } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { newId, type Rec } from '../../../../lib/sync';
import { personName, str, useApp, useTables, byId } from '../../../../ui/context';
import { Badge, downloadBase64, ExternalLink, fileToBase64, MAX_UPLOAD_BYTES, Modal, Select, TextInput } from '../../../../ui/kit';
import { VistaDocumento } from './VistaDocumento';

const ACEPTA = '.pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx,.pptx';
type Nivel = 'normal' | 'area' | 'restricted';

interface Datos {
  title: string;
  kind: string;
  area: string;
  confidentiality: Nivel;
  vence: string;
}

export default function Documentos({ studentId, courseId, evidences, soloArea }: { studentId: string; courseId: string; evidences: Rec[]; soloArea?: string }) {
  const { user, call, run, sync, toast } = useApp();
  const conf = useTables(['libro_config']);
  const core = useTables(['users']);
  const { tipos_documento: propios, dias_aviso } = variablesDe(conf.data.libro_config);
  const users = byId(core.data.users ?? []);
  const [area, setArea] = useState(soloArea ?? '');
  const [ver, setVer] = useState<Rec | null>(null);
  const [form, setForm] = useState<Rec | 'nuevo' | null>(null);
  const [busy, setBusy] = useState('');
  const elegir = useRef<HTMLInputElement>(null);
  const paraReemplazar = useRef<Rec | null>(null);
  const hoy = todayIso();
  const mios = documentosDe(evidences, studentId);
  const actuales = vigentes(mios);
  const visibles = actuales.filter((e) => e.restricted !== true);
  const reservados = actuales.filter((e) => e.restricted === true && (!soloArea || e.area === soloArea));
  const fecha = (e: Rec) => str(e.date) || (typeof e.updated_at === 'number' ? todayIso(e.updated_at) : '');
  const lista = visibles.filter((e) => !area || str(e.area) === area).sort((a, b) => fecha(b).localeCompare(fecha(a)) || b.rev - a.rev);
  const areas = [...new Set(visibles.map((e) => str(e.area)).filter(Boolean))].sort((a, b) => areaLabel(a).localeCompare(areaLabel(b)));
  const sube = can(user, 'libro.create_events');

  const descargar = async (e: Rec) => {
    const f = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id: e.id }));
    if (f) downloadBase64(f.name, f.mimeType, f.dataBase64);
  };
  const reemplazar = async (old: Rec, file: File) => {
    if (file.size > MAX_UPLOAD_BYTES) return toast('El archivo supera los 10 MB.', 'error');
    setBusy(old.id);
    await run(async () => {
      const res = await call<{ record: Rec }>('API_LIBRO', 'files.upload', { ...datosVersion(old, file, newId('ev_')), dataBase64: await fileToBase64(file) });
      sync.absorb('evidences', [res.record]);
      await sync.mutate(opsReemplazo(old, res.record, hoy));
    }, 'Versión nueva guardada. La anterior se conserva.');
    setBusy('');
  };
  const eliminar = async (e: Rec) => {
    if (!window.confirm(`¿Eliminar «${str(e.title) || str(e.file_name)}»?`)) return;
    await run(() => sync.mutate([{ table: 'evidences', op: 'delete', id: e.id, expectedRev: e.rev }]), 'Documento eliminado.');
  };

  return (
    <div>
      <div className="lib-filtros">
        {areas.length > 1 && !soloArea ? (
          <select aria-label="Área del documento" value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">Todas las áreas</option>
            {areas.map((a) => (
              <option key={a} value={a}>
                {areaLabel(a)}
              </option>
            ))}
          </select>
        ) : null}
        <span className="muted small">
          {lista.length} {lista.length === 1 ? 'documento' : 'documentos'}
        </span>
        {sube ? (
          <button type="button" className="lib-btn" onClick={() => setForm('nuevo')}>
            <FileUp size={15} aria-hidden="true" /> Subir documento
          </button>
        ) : null}
      </div>
      <ul className="ca-lista">
        {lista.map((e) => {
          const previas = anteriores(mios, e);
          const v = str(e.vence);
          const autor = personName(users.get(str(e.uploaded_by)));
          return (
            <li key={e.id} className="sin-marca">
              <div className="dato">
                <strong>{str(e.title) || str(e.file_name) || 'Documento'}</strong>
                <span className="linea1">
                  {[tipoDocumento(e.kind, propios), e.area ? areaLabel(str(e.area)) : '', formatDate(fecha(e)), autor].filter(Boolean).join(' · ')}
                  {e.archivado === true ? <Badge>Archivado</Badge> : null}
                  {e.sin_archivo === true ? <Badge>Sin archivo: solo fechas</Badge> : null}
                  {e.confidentiality === 'area' ? <Badge>Solo su área</Badge> : e.confidentiality === 'restricted' ? <Badge tone="warn">Reservado</Badge> : null}
                  {v && v < hoy ? <Badge tone="danger">Venció el {formatDate(v)}</Badge> : v ? <Badge tone={(Date.parse(v) - Date.parse(hoy)) / 864e5 <= dias_aviso ? 'warn' : 'neutral'}>Vence el {formatDate(v)}</Badge> : null}
                </span>
                {previas.length ? (
                  <details className="small">
                    <summary>Versiones anteriores ({previas.length})</summary>
                    {previas.map((p) => (
                      <div key={p.id}>
                        Versión {Number(p.version) || 1} · {formatDate(fecha(p))}{' '}
                        {p.restricted !== true && p.drive_id ? (
                          <button type="button" className="link" onClick={() => setVer(p)}>
                            Ver
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </details>
                ) : null}
              </div>
              <div className="ca-acc">
                {e.external_url ? <ExternalLink href={e.external_url}>Abrir enlace</ExternalLink> : null}
                {e.drive_id ? (
                  <>
                    <button type="button" className="ghost small" onClick={() => setVer(e)}>
                      <Eye size={14} aria-hidden="true" /> Ver
                    </button>
                    <button type="button" className="ghost small" onClick={() => void descargar(e)}>
                      <Download size={14} aria-hidden="true" /> Descargar
                    </button>
                  </>
                ) : null}
                {puedeEditarDoc(user, e) ? (
                  <>
                    {e.drive_id ? (
                      <button
                        type="button"
                        className="ghost small"
                        disabled={!!busy}
                        onClick={() => {
                          paraReemplazar.current = e;
                          elegir.current?.click();
                        }}
                      >
                        <RefreshCw size={14} aria-hidden="true" /> {busy === e.id ? 'Subiendo…' : 'Reemplazar'}
                      </button>
                    ) : null}
                    <button type="button" className="ghost small" onClick={() => setForm(e)}>
                      <Pencil size={14} aria-hidden="true" /> Editar datos
                    </button>
                    <button type="button" className="ghost danger small" aria-label={`Eliminar ${str(e.title) || 'documento'}`} onClick={() => void eliminar(e)}>
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {lista.length === 0 ? <p className="lib-vacio">Sin documentos.</p> : null}
      {reservados.length ? (
        <p className="muted small">
          {reservados.length === 1 ? 'Hay 1 documento reservado' : `Hay ${reservados.length} documentos reservados`} de {[...new Set(reservados.map((e) => (e.area ? areaLabel(str(e.area)) : 'otra área')))].join(', ')} que no puede ver.
        </p>
      ) : null}
      <input
        ref={elegir}
        type="file"
        hidden
        accept={ACEPTA}
        aria-label="Archivo de la versión nueva"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f && paraReemplazar.current) void reemplazar(paraReemplazar.current, f);
        }}
      />
      {ver ? <VistaDocumento doc={ver} onClose={() => setVer(null)} /> : null}
      {form ? <FormDocumento doc={form === 'nuevo' ? null : form} studentId={studentId} courseId={courseId} propios={propios} onClose={() => setForm(null)} /> : null}
    </div>
  );
}

function FormDocumento({ doc, studentId, courseId, propios, onClose }: { doc: Rec | null; studentId: string; courseId: string; propios: { id: string; label: string }[]; onClose: () => void }) {
  const { user, call, run, sync } = useApp();
  const propias = can(user, 'libro.edit_fichas') ? AREAS.map((a) => a.id) : [...areasFor(user, 'student')];
  const principal = areasFor(user, 'student')[0] ?? '';
  const areas = [...new Set([...(doc?.area ? [str(doc.area)] : []), ...propias])];
  const [f, setF] = useState<Datos>({
    title: str(doc?.title),
    kind: str(doc?.kind) || 'documento',
    area: doc ? str(doc.area) : principal,
    // Los documentos PIE nacen reservados a su equipo.
    confidentiality: doc ? ((str(doc.confidentiality) || 'normal') as Nivel) : principal === 'pie' ? 'area' : 'normal',
    vence: str(doc?.vence),
  });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const tipos = [...propios, ...TIPOS_DOCUMENTO];
  const grande = (file?.size ?? 0) > MAX_UPLOAD_BYTES;
  const set = (p: Partial<Datos>) => setF((v) => ({ ...v, ...p }));
  const guardar = async () => {
    setBusy(true);
    const ok = await run(async () => {
      if (doc) {
        await sync.mutate([opDoc(doc, { ...f, title: f.title.trim() || str(doc.title) })]);
        return true;
      }
      const res = await call<{ record: Rec }>('API_LIBRO', 'files.upload', {
        ...documentoData(user, { scope: 'student', scopeId: studentId, courseId, studentId, file: file!, title: f.title, confidentiality: f.confidentiality }, newId),
        kind: f.kind,
        ...(f.area ? { area: f.area } : {}),
        dataBase64: await fileToBase64(file!),
      });
      sync.absorb('evidences', [res.record]);
      if (f.vence) await sync.mutate([opDoc(res.record, { vence: f.vence, date: todayIso() })]);
      return true;
    }, doc ? 'Documento actualizado.' : 'Archivo subido.');
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal title={doc ? 'Datos del documento' : 'Subir documento'} onClose={onClose}>
      {doc ? null : (
        <div className="field">
          <label htmlFor="doc-archivo">Archivo (máx. 10 MB)</label>
          <input id="doc-archivo" type="file" accept={ACEPTA} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {grande ? <small className="error-text">El archivo supera los 10 MB.</small> : null}
        </div>
      )}
      <TextInput label="Título" value={f.title} onChange={(title) => set({ title })} {...(doc ? {} : { hint: 'Si lo deja vacío, se usa el nombre del archivo.' })} />
      <Select label="Tipo de documento" value={f.kind} onChange={(kind) => set({ kind })} options={[...(tipos.some((t) => t.id === f.kind) ? [] : [{ value: f.kind, label: tipoDocumento(f.kind) }]), ...tipos.filter((t) => t.id !== KIND_ACTA || f.kind === KIND_ACTA).map((t) => ({ value: t.id, label: t.label }))]} />
      {areas.length > 1 ? <Select label="Área" value={f.area} placeholder="Sin área" onChange={(area) => set({ area, ...(area ? {} : { confidentiality: f.confidentiality === 'area' ? 'normal' : f.confidentiality }) })} options={areas.map((a) => ({ value: a, label: areaLabel(a) }))} /> : null}
      <Select
        label="Quién puede verlo"
        value={f.confidentiality}
        onChange={(v) => set({ confidentiality: v as Nivel })}
        options={[{ value: 'normal', label: 'Quienes atienden al curso' }, ...(f.area ? [{ value: 'area', label: `Solo ${areaLabel(f.area)}` }] : []), { value: 'restricted', label: 'Reservado (equipo de protocolos y quien lo sube)' }]}
      />
      <TextInput label="Vence el (opcional)" type="date" value={f.vence} onChange={(vence) => set({ vence })} />
      <div className="ca-barra fin">
        <button type="button" className="ghost" onClick={onClose} disabled={busy}>
          Cancelar
        </button>
        <button type="button" onClick={() => void guardar()} disabled={busy || (!doc && (!file || grande))}>
          {busy ? 'Guardando…' : doc ? 'Guardar' : 'Subir'}
        </button>
      </div>
    </Modal>
  );
}
