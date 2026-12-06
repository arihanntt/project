import { buildKeyedPlacement } from '@/lib/crypto/v2/csprng-placement';
import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import type { ImageCover, StegoEmbedOptions, StegoExtractOptions, StegoTechnique } from '../types';

function bytesToBits(bytes: Uint8Array): Uint8Array {
  const bits = new Uint8Array(bytes.length * 8);
  for (let i = 0; i < bytes.length; i++) {
    for (let b = 7; b >= 0; b--) {
      bits[i * 8 + (7 - b)] = (bytes[i] >> b) & 1;
    }
  }
  return bits;
}

function bitsToBytes(bits: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | (bits[i * 8 + b] & 1);
    bytes[i] = v;
  }
  return bytes;
}

export function computeImageMetrics(
  orig: Uint8ClampedArray,
  stego: Uint8ClampedArray,
  capacityBytes: number,
  usedBytes: number
) {
  let sse = 0;
  const pixels = orig.length / 4;
  for (let i = 0; i < pixels; i++) {
    const o = i * 4;
    for (let c = 0; c < 3; c++) {
      const d = orig[o + c] - stego[o + c];
      sse += d * d;
    }
  }
  const mse = sse / (pixels * 3);
  const psnr: number | 'infinity' = mse === 0 ? 'infinity' : 10 * Math.log10((255 * 255) / mse);
  return {
    capacityBytes,
    usedBytes,
    embeddingRatePercent: capacityBytes > 0 ? (usedBytes / capacityBytes) * 100 : 0,
    mse,
    psnr,
  };
}

export const imageKeyedLsbTechnique: StegoTechnique<ImageCover> = {
  id: 'image-keyed-lsb',
  name: 'Keyed ChaCha20 LSB (RGB)',
  media: 'image',
  maturity: 'STABLE',
  supportedFormats: ['PNG', 'BMP'],
  warnings: [
    'Lossy re-compression (JPEG, WhatsApp, social media) will destroy LSB payloads. Always share as lossless PNG/BMP.',
  ],

  capacity(cover) {
    return Math.floor((cover.width * cover.height * 3) / 8);
  },

  validate(cover) {
    if (cover.kind !== 'image') return { ok: false, reason: 'Expected image cover' };
    if (cover.width < 8 || cover.height < 8) return { ok: false, reason: 'Image too small (< 8x8)' };
    if (cover.data.length !== cover.width * cover.height * 4) {
      return { ok: false, reason: 'Invalid RGBA buffer length' };
    }
    return { ok: true };
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const val = this.validate(cover);
    if (!val.ok) throw new Error(val.reason);

    const { blob, placementKey } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc,
    });

    const totalSlots = cover.width * cover.height * 3;
    const capBytes = Math.floor(totalSlots / 8);
    if (blob.length > capBytes) {
      throw new Error(`PAYLOAD_TOO_LARGE:${blob.length}:${capBytes}`);
    }

    const bits = bytesToBits(blob);
    const map = buildKeyedPlacement(placementKey, totalSlots, bits.length);
    const out = new Uint8ClampedArray(cover.data);

    for (let i = 0; i < bits.length; i++) {
      const ch = map[i];
      const byteOffset = Math.floor(ch / 3) * 4 + (ch % 3);
      out[byteOffset] = (out[byteOffset] & 0xfe) | bits[i];
    }

    const stego: ImageCover = { kind: 'image', width: cover.width, height: cover.height, data: out };
    return {
      stego,
      metrics: computeImageMetrics(cover.data, out, capBytes, blob.length),
    };
  },

  async extract(stego, opts: StegoExtractOptions) {
    const val = this.validate(stego);
    if (!val.ok) throw new Error(val.reason);

    const totalSlots = stego.width * stego.height * 3;
    const capBytes = Math.floor(totalSlots / 8);
    const placementKey = await deriveStegoPlacementKey(opts.passwords);

    // Step 1: read 32 bits (4 masked length bytes)
    const lenMap = buildKeyedPlacement(placementKey, totalSlots, 32);
    const lenBits = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      const ch = lenMap[i];
      lenBits[i] = stego.data[Math.floor(ch / 3) * 4 + (ch % 3)] & 1;
    }
    const bodyLen = unmaskLength(bitsToBytes(lenBits), placementKey);
    if (bodyLen < 60 || 4 + bodyLen > capBytes) {
      throw new Error('AUTHENTICATION_FAILED');
    }

    // Step 2: read exact 4 + bodyLen bytes
    const totalBits = (4 + bodyLen) * 8;
    const fullMap = buildKeyedPlacement(placementKey, totalSlots, totalBits);
    const bodyBits = new Uint8Array(bodyLen * 8);
    for (let i = 0; i < bodyBits.length; i++) {
      const ch = fullMap[32 + i];
      bodyBits[i] = stego.data[Math.floor(ch / 3) * 4 + (ch % 3)] & 1;
    }

    return recoverStegoPayload(bitsToBytes(bodyBits), {
      passwords: opts.passwords,
      ecc: opts.ecc,
    });
  },
};
