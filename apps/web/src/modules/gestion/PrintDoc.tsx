/** Encabezado y hoja imprimible con el formato del colegio (escudo, nombre y título del documento). */
import type { ReactNode } from 'react';

export function PrintDoc({ title, subtitle, right, landscape, children }: { title: string; subtitle: string; right?: string; landscape?: boolean; children: ReactNode }) {
  return (
    <article className={`print-doc ${landscape ? 'landscape' : ''}`}>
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
