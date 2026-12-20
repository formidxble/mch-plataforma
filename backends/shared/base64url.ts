/**
 * UTF-8 y base64url sin dependencias (Apps Script V8 no expone TextEncoder, atob ni Buffer).
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const LOOKUP: Record<string, number> = {};
for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET[i] as string] = i;

export function utf8Encode(str: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd; // sustituto huérfano
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return out;
}

/** Decodifica UTF-8 estricto; lanza si la secuencia es inválida. */
export function utf8Decode(bytes: ArrayLike<number>): string {
  let out = '';
  let i = 0;
  const cont = (k: number): number => {
    const b = bytes[k];
    if (b === undefined || (b & 0xc0) !== 0x80) throw new Error('UTF-8 inválido');
    return b & 63;
  };
  while (i < bytes.length) {
    const b = (bytes[i] as number) & 0xff;
    let code: number;
    if (b < 0x80) {
      code = b;
      i += 1;
    } else if (b >= 0xc2 && b < 0xe0) {
      code = ((b & 31) << 6) | cont(i + 1);
      i += 2;
    } else if (b >= 0xe0 && b < 0xf0) {
      code = ((b & 15) << 12) | (cont(i + 1) << 6) | cont(i + 2);
      if (code < 0x800 || (code >= 0xd800 && code <= 0xdfff)) throw new Error('UTF-8 inválido');
      i += 3;
    } else if (b >= 0xf0 && b < 0xf5) {
      code = ((b & 7) << 18) | (cont(i + 1) << 12) | (cont(i + 2) << 6) | cont(i + 3);
      if (code < 0x10000 || code > 0x10ffff) throw new Error('UTF-8 inválido');
      i += 4;
    } else {
      throw new Error('UTF-8 inválido');
    }
    if (code >= 0x10000) {
      code -= 0x10000;
      out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 1023));
    } else {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

/** base64url sin relleno `=` (RFC 7515 §2). */
export function base64urlEncode(bytes: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = (bytes[i] as number) & 0xff;
    const b1 = i + 1 < bytes.length ? (bytes[i + 1] as number) & 0xff : 0;
    const b2 = i + 2 < bytes.length ? (bytes[i + 2] as number) & 0xff : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += ALPHABET[(n >> 18) & 63];
    out += ALPHABET[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += ALPHABET[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += ALPHABET[n & 63];
  }
  return out;
}

/** Decodifica base64url estricto (sin relleno, sin caracteres ajenos). */
export function base64urlDecode(str: string): number[] {
  if (str.length % 4 === 1) throw new Error('base64url inválido');
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of str) {
    const v = LOOKUP[ch];
    if (v === undefined) throw new Error('base64url inválido');
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  // Los bits sobrantes deben ser cero (forma canónica).
  if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) throw new Error('base64url no canónico');
  return out;
}

export function base64urlEncodeString(str: string): string {
  return base64urlEncode(utf8Encode(str));
}

export function base64urlDecodeString(str: string): string {
  return utf8Decode(base64urlDecode(str));
}
