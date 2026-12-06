import { buildKeyedPlacement } from '@/lib/crypto/v2/csprng-placement';
import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import { computeImageMetrics } from './image-lsb';
import type { ImageCover, StegoEmbedOptions, StegoExtractOptions, StegoTechnique } from '../types';

function randomSignBit(): number {
  const b = new Uint8Array(1);
  crypto.getRandomValues(b);
  return b[0] & 1;
}

export const imageLsbMatchingTechnique: StegoTechnique<ImageCover> = {
  id: 'image-lsb-matching',
  name: 'Keyed LSB Matching (±1 Stealth)',
  media: 'image',
  maturity: 'BETA',
  supportedFormats: ['PNG', 'BMP'],
  warnings: [
    'Uses ±1 random LSB matching instead of bit replacement, avoiding Chi-square Pairs-of-Values asymmetry.',
    'Requires lossless PNG/BMP transport; social media compression destroys LSBs.',
  ],

  capacity(cover) {
    return Math.floor((cover.width * cover.height * 3) / 8);
  },

  validate(cover) {
    if (cover.kind !== 'image') return { ok: false, reason: 'Expected image cover' };
    if (cover.width < 8 || cover.height < 8) return { ok: false, reason: 'Image too small (< 8×8)' };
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

    const totalBits = blob.length * 8;
    const map = buildKeyedPlacement(placementKey, totalSlots, totalBits);
    const out = new Uint8ClampedArray(cover.data);

    for (let i = 0; i < totalBits; i++) {
      const ch = map[i];
      const byteOffset = Math.floor(ch / 3) * 4 + (ch % 3);
      const targetBit = (blob[i >> 3] >> (7 - (i & 7))) & 1;
      const cur = out[byteOffset];
      if ((cur & 1) !== targetBit) {
        if (cur === 0) out[byteOffset] = 1;
        else if (cur === 255) out[byteOffset] = 254;
        else out[byteOffset] = randomSignBit() ? cur + 1 : cur - 1;
      }
    }

    return {
      stego: { kind: 'image', width: cover.width, height: cover.height, data: out },
      metrics: computeImageMetrics(cover.data, out, capBytes, blob.length),
    };
  },

  async extract(stego, opts: StegoExtractOptions) {
    const val = this.validate(stego);
    if (!val.ok) throw new Error(val.reason);

    const totalSlots = stego.width * stego.height * 3;
    const capBytes = Math.floor(totalSlots / 8);
    const placementKey = await deriveStegoPlacementKey(opts.passwords);

    const lenMap = buildKeyedPlacement(placementKey, totalSlots, 32);
    const lenBytes = new Uint8Array(4);
    for (let i = 0; i < 32; i++) {
      const ch = lenMap[i];
      if (stego.data[Math.floor(ch / 3) * 4 + (ch % 3)] & 1) {
        lenBytes[i >> 3] |= 1 << (7 - (i & 7));
      }
    }
    const bodyLen = unmaskLength(lenBytes, placementKey);
    if (bodyLen < 60 || 4 + bodyLen > capBytes) {
      throw new Error('AUTHENTICATION_FAILED');
    }

    const fullMap = buildKeyedPlacement(placementKey, totalSlots, (4 + bodyLen) * 8);
    const bodyBytes = new Uint8Array(bodyLen);
    for (let i = 0; i < bodyLen * 8; i++) {
      const ch = fullMap[32 + i];
      if (stego.data[Math.floor(ch / 3) * 4 + (ch % 3)] & 1) {
        bodyBytes[i >> 3] |= 1 << (7 - (i & 7));
      }
    }

    return recoverStegoPayload(bodyBytes, { passwords: opts.passwords, ecc: opts.ecc });
  },
};
