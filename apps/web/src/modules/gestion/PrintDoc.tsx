/** Encabezado y hoja imprimible con el formato del colegio (escudo, nombre y título del documento). */
import type { ReactNode } from 'react';

/** `printOnlyHead`: el encabezado del colegio aparece solo al imprimir (para tablas de trabajo en pantalla). */
export function PrintDoc({ title, subtitle, right, landscape, printOnlyHead, children }: { title: string; subtitle: string; right?: string; landscape?: boolean; printOnlyHead?: boolean; children: ReactNode }) {
  return (
    <article className={`print-doc ${landscape ? 'landscape' : ''} ${printOnlyHead ? 'print-only-head' : ''}`}>
      {/* Tamaño carta; la hoja semanal va apaisada. */}
      <style>{`@page { size: letter ${landscape ? 'landscape' : 'portrait'}; margin: 10mm; }`}</style>
      <header className="print-doc-head">
        <img src="./escudo.png" alt="" className="print-doc-crest" />
        <div>
          <strong>Colegio Marina de Chile</strong>
          <h2>{title}</h2>
          <span>{subtitle}</span>
        </div>
        {right ? <span className="print-doc-right">{right}</span> : null}
      </header>
      {children}
    </article>
  );
}
