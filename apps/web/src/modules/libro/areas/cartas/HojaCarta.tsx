import { bloques, type FirmaCarta } from '../../../../lib/libroCartas';
import { LineasFirma, Membrete } from './comun';

/** Una carta lista para imprimir (también es la vista previa en pantalla). */
export function HojaCarta({ titulo, cuerpo, firmas }: { titulo: string; cuerpo: string; firmas: FirmaCarta[] }) {
  return (
    <article className="ca-doc">
      <Membrete titulo={titulo} />
      {bloques(cuerpo).map((b, i) =>
        b.tipo === 'lista' ? (
          <ul key={i}>
            {b.items.map((x, j) => (
              <li key={j}>{x}</li>
            ))}
          </ul>
        ) : b.tipo === 'titulo' ? (
          <h2 key={i}>{b.texto}</h2>
        ) : (
          <p key={i}>{b.texto}</p>
        ),
      )}
      <LineasFirma firmas={firmas} />
    </article>
  );
}
