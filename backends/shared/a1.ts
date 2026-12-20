/** Utilidades de notación A1 para construir rangos de Sheets API v4. */

/** Índice de columna base 0 → letra (0 → A, 25 → Z, 26 → AA). */
export function columnLetter(index0: number): string {
  if (!Number.isInteger(index0) || index0 < 0) throw new Error(`Índice de columna inválido: ${index0}`);
  let n = index0 + 1;
  let out = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    out = String.fromCharCode(65 + m) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Nombre de pestaña siempre entre comillas simples (escapando `'` como `''`). */
export function quoteSheet(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

/** Rango de una fila entre dos columnas (base 0, inclusivas). Ej.: `'users'!A5:I5`. */
export function rowRange(title: string, row: number, firstCol0: number, lastCol0: number): string {
  return `${quoteSheet(title)}!${columnLetter(firstCol0)}${row}:${columnLetter(lastCol0)}${row}`;
}

/** Columna completa. Ej.: `'users'!A:A` (siempre válido aunque la grilla tenga 1 fila). */
export function columnRange(title: string, col0: number): string {
  const l = columnLetter(col0);
  return `${quoteSheet(title)}!${l}:${l}`;
}

export function cellRange(title: string, row: number, col0: number): string {
  return `${quoteSheet(title)}!${columnLetter(col0)}${row}`;
}

/** Fila completa sin límite de columnas. Ej.: `'users'!1:1`. */
export function fullRowRange(title: string, row: number): string {
  return `${quoteSheet(title)}!${row}:${row}`;
}

/**
 * Extrae las filas de un `updatedRange` devuelto por `Values.append`
 * (`users!A7:N9`, `'mi hoja'!A7:N9` o `users!A7`).
 */
export function parseRowSpan(a1: string): { startRow: number; endRow: number } {
  const bang = a1.lastIndexOf('!');
  const ref = bang >= 0 ? a1.slice(bang + 1) : a1;
  const m = /^\$?[A-Z]+\$?(\d+)(?::\$?[A-Z]+\$?(\d+))?$/.exec(ref);
  if (!m || m[1] === undefined) throw new Error(`Rango A1 inesperado: ${a1}`);
  const startRow = Number(m[1]);
  const endRow = m[2] !== undefined ? Number(m[2]) : startRow;
  return { startRow, endRow };
}
