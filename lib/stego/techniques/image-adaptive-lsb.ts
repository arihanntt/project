import { ChaCha20Csprng } from '@/lib/crypto/v2/csprng-placement';
import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import { computeImageMetrics } from './image-lsb';
import type { ImageCover, StegoEmbedOptions, StegoExtractOptions, StegoTechnique } from '../types';

/**
 * Computes deterministic local texture score per pixel using ONLY the upper 6 MSBs
 * (immune to 1–2 LSB modifications), so encoder and decoder rank pixels identically.
 */
function rankTexturedChannels(cover: ImageCover, placementKey: Uint8Array): Uint32Array {
  const { width, height, data } = cover;
  const pixelCount = width * height;
  const scores = new Float32Array(pixelCount);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * 4;
      // Mask out 2 LSBs (0xfc) so score is invariant before/after embedding
      const luma =
        ((data[o] & 0xfc) * 3 + (data[o + 1] & 0xfc) * 6 + (data[o + 2] & 0xfc)) / 10;
      const nx = x + 1 < width ? o + 4 : o - 4;
      const ny = y + 1 < height ? o + width * 4 : o - width * 4;
      const lumaX = ((data[nx] & 0xfc) * 3 + (data[nx + 1] & 0xfc) * 6 + (data[nx + 2] & 0xfc)) / 10;
      const lumaY = ((data[ny] & 0xfc) * 3 + (data[ny + 1] & 0xfc) * 6 + (data[ny + 2] & 0xfc)) / 10;
      scores[idx] = Math.abs(luma - lumaX) + Math.abs(luma - lumaY);
    }
  }

  // Bucket pixels into high-texture (top 50%) vs low-texture, and shuffle each bucket with ChaCha20
  const indices = Array.from({ length: pixelCount }, (_, i) => i);
  indices.sort((a, b) => scores[b] - scores[a]);

  const rng = new ChaCha20Csprng(placementKey);
  const split = Math.floor(pixelCount / 2);
  for (const [start, end] of [
    [0, split],
    [split, pixelCount],
  ]) {
    for (let i = end - 1; i > start; i--) {
      const j = start + rng.nextIntBelow(i - start + 1);
      const tmp = indices[i];
      indices[i] = indices[j];
      indices[j] = tmp;
    }
  }

  const channels = new Uint32Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i++) {
    const p = indices[i];
    channels[i * 3] = p * 3;
    channels[i * 3 + 1] = p * 3 + 1;
    channels[i * 3 + 2] = p * 3 + 2;
  }
  return channels;
}

export const imageAdaptiveLsbTechnique: StegoTechnique<ImageCover> = {
  id: 'image-adaptive-lsb',
  name: 'Adaptive Texture LSB (1–2 bpc)',
  media: 'image',
  maturity: 'BETA',
  supportedFormats: ['PNG', 'BMP'],
  warnings: [
    'Prioritizes high-texture pixels (edges/noise). Density=2 doubles capacity at higher statistical detectability.',
    'Lossy compression destroys LSBs; export as PNG/BMP.',
  ],

  capacity(cover, opts) {
    const bpc = opts?.density === 2 ? 2 : 1;
    return Math.floor((cover.width * cover.height * 3 * bpc) / 8);
  },

  validate(cover) {
    if (cover.kind !== 'image') return { ok: false, reason: 'Expected image cover' };
    if (cover.width < 8 || cover.height < 8) return { ok: false, reason: 'Image too small (< 8x8)' };
    return { ok: true };
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const val = this.validate(cover);
    if (!val.ok) throw new Error(val.reason);

    const bpc = opts.density === 2 ? 2 : 1;
    const { blob, placementKey } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc,
    });

    const capBytes = this.capacity(cover, { density: bpc });
    if (blob.length > capBytes) {
      throw new Error(`PAYLOAD_TOO_LARGE:${blob.length}:${capBytes}`);
    }

    const channels = rankTexturedChannels(cover, placementKey);
    const out = new Uint8ClampedArray(cover.data);
    const totalBits = blob.length * 8;
    const maskClear = bpc === 2 ? 0xfc : 0xfe;

    let bitIdx = 0;
    let slotIdx = 0;
    while (bitIdx < totalBits) {
      const ch = channels[slotIdx++];
      const byteOffset = Math.floor(ch / 3) * 4 + (ch % 3);
      let valBits = 0;
      for (let k = 0; k < bpc; k++) {
        const b =
          bitIdx < totalBits
            ? (blob[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1
            : 0;
        valBits = (valBits << 1) | b;
        bitIdx++;
      }
      out[byteOffset] = (out[byteOffset] & maskClear) | valBits;
    }

    return {
      stego: { kind: 'image', width: cover.width, height: cover.height, data: out },
      metrics: computeImageMetrics(cover.data, out, capBytes, blob.length),
    };
  },

  async extract(stego, opts: StegoExtractOptions) {
    const val = this.validate(stego);
    if (!val.ok) throw new Error(val.reason);

    const bpc = opts.density === 2 ? 2 : 1;
    const capBytes = this.capacity(stego, { density: bpc });
    const placementKey = await deriveStegoPlacementKey(opts.passwords);
    const channels = rankTexturedChannels(stego, placementKey);

    const readBits = (bitCount: number, startSlot = 0): { bytes: Uint8Array; nextSlot: number } => {
      const out = new Uint8Array(Math.ceil(bitCount / 8));
      let bitIdx = 0;
      let slot = startSlot;
      while (bitIdx < bitCount) {
        const ch = channels[slot++];
        const byteVal = stego.data[Math.floor(ch / 3) * 4 + (ch % 3)];
        for (let k = bpc - 1; k >= 0 && bitIdx < bitCount; k--) {
          const bit = (byteVal >> k) & 1;
          if (bit) out[bitIdx >> 3] |= 1 << (7 - (bitIdx & 7));
          bitIdx++;
        }
      }
      return { bytes: out, nextSlot: slot };
    };

    const { bytes: lenBytes, nextSlot } = readBits(32, 0);
    const bodyLen = unmaskLength(lenBytes, placementKey);
    if (bodyLen < 60 || 4 + bodyLen > capBytes) {
      throw new Error('AUTHENTICATION_FAILED');
    }

    const { bytes: bodyBytes } = readBits(bodyLen * 8, nextSlot);
    return recoverStegoPayload(bodyBytes, { passwords: opts.passwords, ecc: opts.ecc });
  },
};
