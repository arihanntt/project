import { buildKeyedPlacement } from '@/lib/crypto/v2/csprng-placement';
import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import { computeImageMetrics } from './image-lsb';
import type { ImageCover, StegoEmbedOptions, StegoExtractOptions, StegoTechnique } from '../types';

/**
 * 1-level integer Haar DWT on 2×1 horizontal pairs of the Blue channel:
 *   diff = b0 - b1  (detail coefficient)
 *   Parity of `diff` encodes 1 bit by adjusting b0 or b1 by ±1 (within [0,255]).
 */
function embedHaarBit(data: Uint8ClampedArray, pairOffset: number, bit: number): void {
  const b0Idx = pairOffset * 8 + 2; // pixel 2*pair, Blue
  const b1Idx = pairOffset * 8 + 6; // pixel 2*pair+1, Blue
  const b0 = data[b0Idx];
  const b1 = data[b1Idx];
  const diff = b0 - b1;
  if ((Math.abs(diff) & 1) !== bit) {
    if (b0 < 255) data[b0Idx] = b0 + 1;
    else data[b0Idx] = b0 - 1;
  }
}

function extractHaarBit(data: Uint8ClampedArray, pairOffset: number): number {
  const b0 = data[pairOffset * 8 + 2];
  const b1 = data[pairOffset * 8 + 6];
  return Math.abs(b0 - b1) & 1;
}

export const imageDwtTechnique: StegoTechnique<ImageCover> = {
  id: 'image-dwt',
  name: 'Haar DWT Detail Subband',
  media: 'image',
  maturity: 'EXPERIMENTAL',
  supportedFormats: ['PNG', 'BMP'],
  warnings: [
    'EXPERIMENTAL: Embeds bits into 1-level Haar wavelet detail coefficient parity across 2-pixel pairs.',
    'Requires lossless PNG/BMP transport.',
  ],

  capacity(cover) {
    const pairs = Math.floor((cover.width * cover.height) / 2);
    return Math.floor(pairs / 8);
  },

  validate(cover) {
    if (cover.kind !== 'image') return { ok: false, reason: 'Expected image cover' };
    if (cover.width < 16 || cover.height < 16) return { ok: false, reason: 'Image too small (< 16×16)' };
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

    const totalPairs = Math.floor((cover.width * cover.height) / 2);
    const capBytes = Math.floor(totalPairs / 8);
    if (blob.length > capBytes) {
      throw new Error(`PAYLOAD_TOO_LARGE:${blob.length}:${capBytes}`);
    }

    const totalBits = blob.length * 8;
    const map = buildKeyedPlacement(placementKey, totalPairs, totalBits);
    const out = new Uint8ClampedArray(cover.data);

    for (let i = 0; i < totalBits; i++) {
      const bit = (blob[i >> 3] >> (7 - (i & 7))) & 1;
      embedHaarBit(out, map[i], bit);
    }

    return {
      stego: { kind: 'image', width: cover.width, height: cover.height, data: out },
      metrics: computeImageMetrics(cover.data, out, capBytes, blob.length),
    };
  },

  async extract(stego, opts: StegoExtractOptions) {
    const val = this.validate(stego);
    if (!val.ok) throw new Error(val.reason);

    const totalPairs = Math.floor((stego.width * stego.height) / 2);
    const capBytes = Math.floor(totalPairs / 8);
    const placementKey = await deriveStegoPlacementKey(opts.passwords);

    const lenMap = buildKeyedPlacement(placementKey, totalPairs, 32);
    const lenBytes = new Uint8Array(4);
    for (let i = 0; i < 32; i++) {
      if (extractHaarBit(stego.data, lenMap[i])) {
        lenBytes[i >> 3] |= 1 << (7 - (i & 7));
      }
    }

    const bodyLen = unmaskLength(lenBytes, placementKey);
    if (bodyLen < 60 || 4 + bodyLen > capBytes) {
      throw new Error('AUTHENTICATION_FAILED');
    }

    const fullMap = buildKeyedPlacement(placementKey, totalPairs, (4 + bodyLen) * 8);
    const bodyBytes = new Uint8Array(bodyLen);
    for (let i = 0; i < bodyLen * 8; i++) {
      if (extractHaarBit(stego.data, fullMap[32 + i])) {
        bodyBytes[i >> 3] |= 1 << (7 - (i & 7));
      }
    }

    return recoverStegoPayload(bodyBytes, { passwords: opts.passwords, ecc: opts.ecc });
  },
};
