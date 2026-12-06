// ============================================================
// GF(2^8) Reed-Solomon Error Correction Codec (primitive poly 0x11d)
// Supports configurable parity bytes per 255-byte block.
// ============================================================

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGaloisTables() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function gfDiv(a: number, b: number): number {
  if (b === 0) throw new Error('GF_DIV_ZERO');
  if (a === 0) return 0;
  return GF_EXP[(GF_LOG[a] + 255 - GF_LOG[b]) % 255];
}

function gfPow(x: number, power: number): number {
  return GF_EXP[(GF_LOG[x] * power) % 255];
}

function gfPolyMul(p: Uint8Array, q: Uint8Array): Uint8Array {
  const r = new Uint8Array(p.length + q.length - 1);
  for (let j = 0; j < q.length; j++) {
    for (let i = 0; i < p.length; i++) {
      r[i + j] ^= gfMul(p[i], q[j]);
    }
  }
  return r;
}

function gfPolyEval(poly: Uint8Array, x: number): number {
  let y = poly[0];
  for (let i = 1; i < poly.length; i++) {
    y = gfMul(y, x) ^ poly[i];
  }
  return y;
}

function rsGeneratorPoly(nsym: number): Uint8Array {
  let g: Uint8Array<ArrayBufferLike> = new Uint8Array([1]);
  for (let i = 0; i < nsym; i++) {
    g = gfPolyMul(g, new Uint8Array([1, gfPow(2, i)]));
  }
  return g;
}

function rsEncodeBlock(msg: Uint8Array, nsym: number): Uint8Array {
  const gen = rsGeneratorPoly(nsym);
  const res = new Uint8Array(msg.length + nsym);
  res.set(msg, 0);
  for (let i = 0; i < msg.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  res.set(msg, 0);
  return res;
}

function gfPolyEvalAsc(poly: Uint8Array, x: number): number {
  let y = 0;
  let xPow = 1;
  for (let i = 0; i < poly.length; i++) {
    y ^= gfMul(poly[i], xPow);
    xPow = gfMul(xPow, x);
  }
  return y;
}

function rsDecodeBlock(msgIn: Uint8Array, nsym: number): Uint8Array {
  const msg = new Uint8Array(msgIn);
  const synd = new Uint8Array(nsym);
  let hasError = false;
  for (let i = 0; i < nsym; i++) {
    synd[i] = gfPolyEval(msg, gfPow(2, i));
    if (synd[i] !== 0) hasError = true;
  }
  if (!hasError) return msg.slice(0, msg.length - nsym);

  // Berlekamp-Massey for error locator polynomial (ascending powers: errLoc[0] = 1)
  let errLoc: number[] = [1];
  let oldLoc: number[] = [1];
  for (let i = 0; i < nsym; i++) {
    let delta = synd[i];
    for (let j = 1; j < errLoc.length; j++) {
      delta ^= gfMul(errLoc[j], synd[i - j]);
    }
    oldLoc.unshift(0);
    if (delta !== 0) {
      if (oldLoc.length > errLoc.length) {
        const newLoc = oldLoc.map((c) => gfMul(c, delta));
        oldLoc = errLoc.map((c) => gfDiv(c, delta));
        errLoc = newLoc;
      }
      for (let j = 0; j < oldLoc.length; j++) {
        errLoc[j] ^= gfMul(delta, oldLoc[j]);
      }
    }
  }

  const errs = errLoc.length - 1;
  if (errs * 2 > nsym) throw new Error('RS_UNCORRECTABLE');

  const errLocArr = new Uint8Array(errLoc);
  const errPos: number[] = [];
  for (let p = 0; p < msg.length; p++) {
    const X = gfPow(2, msg.length - 1 - p);
    const Xinv = gfDiv(1, X);
    if (gfPolyEvalAsc(errLocArr, Xinv) === 0) {
      errPos.push(p);
    }
  }
  if (errPos.length !== errs) throw new Error('RS_UNCORRECTABLE');

  // Forney algorithm (ascending powers mod x^nsym)
  const errEval = gfPolyMul(synd, errLocArr).slice(0, nsym);
  for (const p of errPos) {
    const X = gfPow(2, msg.length - 1 - p);
    const Xinv = gfDiv(1, X);
    let errLocPrime = 0;
    let xPow = 1;
    for (let j = 1; j < errLocArr.length; j++) {
      if ((j & 1) === 1) {
        errLocPrime ^= gfMul(errLocArr[j], xPow);
      }
      xPow = gfMul(xPow, Xinv);
    }
    if (errLocPrime === 0) throw new Error('RS_UNCORRECTABLE');
    const y = gfPolyEvalAsc(errEval, Xinv);
    const mag = gfDiv(gfMul(X, y), errLocPrime);
    msg[p] ^= mag;
  }

  for (let i = 0; i < nsym; i++) {
    if (gfPolyEval(msg, gfPow(2, i)) !== 0) throw new Error('RS_UNCORRECTABLE');
  }
  return msg.slice(0, msg.length - nsym);
}

export type EccLevel = 'none' | 'low' | 'high';

export function eccParityBytes(level: EccLevel): number {
  if (level === 'none') return 0;
  if (level === 'low') return 16;  // corrects up to 8 byte errors per 239-byte block
  return 32;                       // corrects up to 16 byte errors per 223-byte block
}

/**
 * Frames arbitrary-length data with a 4-byte length prefix + chunked RS(255, k) blocks.
 */
export function rsEncode(data: Uint8Array, level: EccLevel): Uint8Array {
  const nsym = eccParityBytes(level);
  if (nsym === 0) return data;

  const framed = new Uint8Array(4 + data.length);
  framed[0] = (data.length >>> 24) & 0xff;
  framed[1] = (data.length >>> 16) & 0xff;
  framed[2] = (data.length >>> 8) & 0xff;
  framed[3] = data.length & 0xff;
  framed.set(data, 4);

  const k = 255 - nsym;
  const blocks: Uint8Array[] = [];
  let total = 0;
  for (let i = 0; i < framed.length; i += k) {
    const block = rsEncodeBlock(framed.subarray(i, Math.min(framed.length, i + k)), nsym);
    blocks.push(block);
    total += block.length;
  }

  const out = new Uint8Array(total);
  let pos = 0;
  for (const b of blocks) {
    out.set(b, pos);
    pos += b.length;
  }
  return out;
}

export function rsDecode(encoded: Uint8Array, level: EccLevel): Uint8Array {
  const nsym = eccParityBytes(level);
  if (nsym === 0) return encoded;

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (let i = 0; i < encoded.length; i += 255) {
    const slice = encoded.subarray(i, Math.min(encoded.length, i + 255));
    if (slice.length <= nsym) throw new Error('RS_BLOCK_TOO_SHORT');
    const dec = rsDecodeBlock(slice, nsym);
    chunks.push(dec);
    total += dec.length;
  }

  const framed = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    framed.set(c, pos);
    pos += c.length;
  }
  if (framed.length < 4) throw new Error('RS_MISSING_LENGTH');
  const len =
    ((framed[0] << 24) | (framed[1] << 16) | (framed[2] << 8) | framed[3]) >>> 0;
  if (4 + len > framed.length) throw new Error('RS_INVALID_LENGTH');
  return framed.subarray(4, 4 + len);
}
