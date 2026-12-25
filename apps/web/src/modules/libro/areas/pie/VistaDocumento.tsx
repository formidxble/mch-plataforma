/** Vista previa de un documento dentro de la plataforma (PDF, imagen, texto o texto de un Word). */
import { Download, ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { textoWord, vistaDe } from '../../../../lib/libroDocumentos';
import type { Rec } from '../../../../lib/sync';
import { leerZip } from '../../../../lib/xlsxLeer';
import { str, useApp } from '../../../../ui/context';
import { downloadBase64, Modal } from '../../../../ui/kit';
import '../cartas/cartas.css';

interface Archivo {
  name: string;
  mimeType: string;
  dataBase64: string;
}
type Contenido = { tipo: 'pdf' | 'imagen'; url: string } | { tipo: 'texto'; parrafos: string[]; word: boolean } | { tipo: 'otro' };

const bytesDe = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function preparar(f: Archivo): Promise<Contenido> {
  const vista = vistaDe(f.mimeType, f.name);
  if (vista === 'pdf' || vista === 'imagen') return { tipo: vista, url: URL.createObjectURL(new Blob([bytesDe(f.dataBase64)], { type: vista === 'pdf' ? 'application/pdf' : f.mimeType })) };
  if (vista === 'texto') return { tipo: 'texto', word: false, parrafos: new TextDecoder().decode(bytesDe(f.dataBase64)).split(/\n{2,}/) };
  if (vista === 'word') {
    try {
      const xml = (await leerZip(bytesDe(f.dataBase64), (n) => n === 'word/document.xml')).get('word/document.xml');
      if (xml) return { tipo: 'texto', word: true, parrafos: textoWord(new TextDecoder().decode(xml)) };
    } catch {
      /* se ofrece descargarlo */
    }
  }
  return { tipo: 'otro' };
}

export function VistaDocumento({ doc, onClose }: { doc: Rec; onClose: () => void }) {
  const { call, run } = useApp();
  const [archivo, setArchivo] = useState<Archivo | null>(null);
  const [c, setC] = useState<Contenido | null>(null);
  const [fallo, setFallo] = useState(false);
  useEffect(() => {
    let vivo = true;
    let url = '';
    void (async () => {
      const f = await run(() => call<Archivo>('API_LIBRO', 'files.get', { id: doc.id }));
      const x = f ? await preparar(f) : null;
      if (x && 'url' in x) url = x.url;
      if (!vivo) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      if (!f || !x) return setFallo(true);
      setArchivo(f);
      setC(x);
    })();
    return () => {
      vivo = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc.id, call, run]);
  const titulo = str(doc.title) || str(doc.file_name) || 'Documento';
  return (
    <Modal title={titulo} onClose={onClose} wide>
      <div className="ca-amplio">
        <div className="ca-barra" style={{ marginBottom: 10 }}>
          <span className="muted small" style={{ flex: 1 }}>
            {archivo?.name ?? (fallo ? '' : 'Abriendo…')}
          </span>
          {c?.tipo === 'pdf' ? (
            <a className="button-like ghost small" href={c.url} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={14} aria-hidden="true" /> Abrir en otra pestaña
            </a>
          ) : null}
          {archivo ? (
            <button type="button" className="ghost small" onClick={() => downloadBase64(archivo.name, archivo.mimeType, archivo.dataBase64)}>
              <Download size={14} aria-hidden="true" /> Descargar
            </button>
          ) : null}
        </div>
        {fallo ? <p className="empty">No se pudo abrir el documento.</p> : null}
        {c?.tipo === 'pdf' ? <iframe className="ca-marco" src={c.url} title={titulo} /> : null}
        {c?.tipo === 'imagen' ? <img className="ca-imagen" src={c.url} alt={titulo} /> : null}
        {c?.tipo === 'texto' ? (
          <>
            {c.word ? <p className="muted small">Vista rápida del texto. Descárguelo para verlo con su formato o editarlo.</p> : null}
            <div className="ca-texto">
              {c.parrafos.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          </>
        ) : null}
        {c?.tipo === 'otro' ? <p className="empty">Este tipo de archivo no tiene vista previa: descárguelo para abrirlo.</p> : null}
      </div>
    </Modal>
  );
}
