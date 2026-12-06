import { unzlibSync, zlibSync } from 'fflate';
import type { ImageCover } from './types';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePngToCover(png: Uint8Array): ImageCover {
  for (let i = 0; i < 8; i++) {
    if (png[i] !== PNG_SIG[i]) throw new Error('INVALID_PNG_SIGNATURE');
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts: Uint8Array[] = [];
  let totalIdat = 0;

  while (pos + 12 <= png.length) {
    const len = view.getUint32(pos, false);
    const type = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7]);
    const body = png.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;

    if (type === 'IHDR') {
      const iv = new DataView(body.buffer, body.byteOffset, body.byteLength);
      width = iv.getUint32(0, false);
      height = iv.getUint32(4, false);
      bitDepth = body[8];
      colorType = body[9];
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
        throw new Error(`UNSUPPORTED_PNG_FORMAT: depth=${bitDepth}, colorType=${colorType}`);
      }
    } else if (type === 'IDAT') {
      idatParts.push(body);
      totalIdat += body.length;
    } else if (type === 'IEND') {
      break;
    }
  }

  const compressed = new Uint8Array(totalIdat);
  let p = 0;
  for (const part of idatParts) {
    compressed.set(part, p);
    p += part.length;
  }
  const raw = unzlibSync(compressed);
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const prevRow = new Uint8Array(stride);
  const currRow = new Uint8Array(stride);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + 1 + x];
      const a = x >= bpp ? currRow[x - bpp] : 0;
      const b = prevRow[x];
      const c = x >= bpp ? prevRow[x - bpp] : 0;
      if (filter === 0) currRow[x] = val;
      else if (filter === 1) currRow[x] = (val + a) & 0xff;
      else if (filter === 2) currRow[x] = (val + b) & 0xff;
      else if (filter === 3) currRow[x] = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) currRow[x] = (val + paeth(a, b, c)) & 0xff;
      else throw new Error(`UNSUPPORTED_PNG_FILTER:${filter}`);
    }
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      const src = x * bpp;
      rgba[dst] = currRow[src];
      rgba[dst + 1] = currRow[src + 1];
      rgba[dst + 2] = currRow[src + 2];
      rgba[dst + 3] = bpp === 4 ? currRow[src + 3] : 255;
    }
    prevRow.set(currRow);
  }

  return { kind: 'image', width, height, data: rgba };
}

export function encodeCoverToPng(cover: ImageCover): Uint8Array {
  const { width, height, data } = cover;
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const dstRow = y * (stride + 1);
    raw[dstRow] = 0; // filter None
    raw.set(data.subarray(y * stride, (y + 1) * stride), dstRow + 1);
  }

  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array(PNG_SIG);
  const cIhdr = makeChunk('IHDR', ihdr);
  const cIdat = makeChunk('IDAT', zlibSync(raw));
  const cIend = makeChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let o = 0;
  for (const part of [sig, cIhdr, cIdat, cIend]) {
    out.set(part, o);
    o += part.length;
  }
  return out;
}
