import type { Direction } from '../../types';

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * Synchronous pure-TypeScript FIPS 180-4 SHA-256 digest (UTF-8 encoded input).
 * Produces the exact same 64-character lowercase hex string as Web Crypto / Node crypto.
 */
export function sha256HexSync(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;

  // Pad with 0x80, zeros, and 64-bit big-endian length
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hi, false);
  view.setUint32(paddedLen - 4, lo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

export function stripGluedCitySuffix(raw: string): string {
  return (raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    // Strip multi-word merchant + glued CITY+BRA suffix (e.g., "ATACADAO PARAGOMINASBRA" -> "ATACADAO")
    .replace(/^(.+?)\s+([a-zA-ZÀ-ÿ]{5,})bra$/i, (full, head: string, city: string) => {
      const token = `${city}bra`;
      if (/(?:co|o|so|li|fe|no|a|sa|pe|ca|ze|tu|ch|qu)bra$/i.test(token) && token.length <= 8) {
        return full;
      }
      return head.trim();
    })
    // Strip standalone glued city+BRA word if single-token (e.g., "PARAGOMINASBRA" -> "PARAGOMINAS")
    .replace(/([a-zA-ZÀ-ÿ0-9]{6,})bra$/i, (full, prefix: string) => {
      if (/(?:co|o|so|li|fe|no|a|sa|pe|ca|ze|tu|ch|qu)bra$/i.test(full) && full.length <= 8) {
        return full;
      }
      return prefix;
    })
    // Strip trailing "<CITY> BRA" or "<CITY> BR" when preceded by merchant words (preserves 1-word "AMAZON BR")
    .replace(/^(.+?)\s+[A-Za-zÀ-ÿ]{5,}\s+(?:BRA|BR)$/i, '$1')
    .trim();
}

export function normalizeCardMerchantForHash(raw: string): string {
  const withoutCity = stripGluedCitySuffix(raw || '');
  return withoutCity
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bparc(?:ela)?\.?\s*\d{1,2}\s*(?:\/|de)\s*\d{1,2}\b/gi, '')
    .replace(/\(\s*\d{1,2}\s*(?:\/|de)\s*\d{1,2}\s*\)/gi, '')
    .replace(/\b\d{1,2}\s*(?:\/|de)\s*\d{1,2}\b\s*$/gi, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function computeCardImportHash(params: {
  cardId: string;
  date: string;
  amountCents: number;
  cleanDescription: string;
  direction?: Direction;
  installmentCurrent?: number;
  installmentTotal?: number;
}): string {
  const signedCents =
    params.direction === 'INCOME'
      ? -Math.abs(Math.trunc(params.amountCents))
      : Math.abs(Math.trunc(params.amountCents));
  const cleanDesc = normalizeCardMerchantForHash(params.cleanDescription);
  const hasInstallment =
    typeof params.installmentTotal === 'number' &&
    params.installmentTotal > 1 &&
    typeof params.installmentCurrent === 'number' &&
    params.installmentCurrent >= 1;
  const instSuffix = hasInstallment
    ? `|${params.installmentCurrent}/${params.installmentTotal}`
    : '';
  const payload = `${params.cardId.trim()}|${params.date.trim()}|${signedCents}|${cleanDesc}${instSuffix}`;
  return sha256HexSync(payload);
}
