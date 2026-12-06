import { ChaCha20Csprng } from '@/lib/crypto/v2/csprng-placement';
import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import { computeImageMetrics } from './image-lsb';
import type { ImageCover, StegoEmbedOptions, StegoExtractOptions, StegoTechnique } from '../types';

const BLOCK_SIZE = 16; // 16x16 pixels = 256 samples per bit for high-SNR correlation

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function getBlockCoords(width: number, height: number) {
  const bx = Math.floor(width / BLOCK_SIZE);
  const by = Math.floor(height / BLOCK_SIZE);
  return { bx, by, totalBlocks: bx * by };
}

function embedBitInBlock(
  data: Uint8ClampedArray,
  width: number,
  blockIdx: number,
  bx: number,
  bit: number,
  rng: ChaCha20Csprng
): void {
  const row = Math.floor(blockIdx / bx);
  const col = blockIdx % bx;
  const x0 = col * BLOCK_SIZE;
  const y0 = row * BLOCK_SIZE;
  const sign = bit === 1 ? 1 : -1;
  const strength = 28; // ±28 paired-diff amplitude for reliable extraction even on noisy covers

  for (let dy = 0; dy < BLOCK_SIZE; dy++) {
    for (let dx = 0; dx < BLOCK_SIZE; dx += 2) {
      const chip = (rng.nextUint32() & 1) === 1 ? 1 : -1;
      const o1 = ((y0 + dy) * width + (x0 + dx)) * 4 + 2;
      const o2 = ((y0 + dy) * width + (x0 + dx + 1)) * 4 + 2;
      data[o1] = clampByte(data[o1] + sign * chip * strength);
      data[o2] = clampByte(data[o2] - sign * chip * strength);
    }
  }
}

function extractBitFromBlock(
  data: Uint8ClampedArray,
  width: number,
  blockIdx: number,
  bx: number,
  rng: ChaCha20Csprng
): number {
  const row = Math.floor(blockIdx / bx);
  const col = blockIdx % bx;
  const x0 = col * BLOCK_SIZE;
  const y0 = row * BLOCK_SIZE;

  let corr = 0;
  for (let dy = 0; dy < BLOCK_SIZE; dy++) {
    for (let dx = 0; dx < BLOCK_SIZE; dx += 2) {
      const chip = (rng.nextUint32() & 1) === 1 ? 1 : -1;
      const o1 = ((y0 + dy) * width + (x0 + dx)) * 4 + 2;
      const o2 = ((y0 + dy) * width + (x0 + dx + 1)) * 4 + 2;
      corr += (data[o1] - data[o2]) * chip;
    }
  }
  return corr >= 0 ? 1 : 0;
}

export const imageSpreadSpectrumTechnique: StegoTechnique<ImageCover> = {
  id: 'image-spread-spectrum',
  name: 'Spread-Spectrum PN (8×8 Blocks)',
  media: 'image',
  maturity: 'EXPERIMENTAL',
  supportedFormats: ['PNG', 'BMP'],
  warnings: [
    'EXPERIMENTAL: Spreads each bit across a 64-pixel 8×8 block using a ChaCha20 PN chip sequence (±3 amplitude).',
    'Lower capacity (1 bit per 64 pixels) and high-variance blocks may occasionally flip bits; use ECC=high.',
  ],

  capacity(cover) {
    const { totalBlocks } = getBlockCoords(cover.width, cover.height);
    return Math.floor(totalBlocks / 8);
  },

  validate(cover) {
    if (cover.kind !== 'image') return { ok: false, reason: 'Expected image cover' };
    if (cover.width < 64 || cover.height < 64) {
      return { ok: false, reason: 'Spread-spectrum requires at least 64×64 image' };
    }
    return { ok: true };
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const val = this.validate(cover);
    if (!val.ok) throw new Error(val.reason);

    const { blob, placementKey } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc ?? 'high',
    });

    const { bx, totalBlocks } = getBlockCoords(cover.width, cover.height);
    const capBytes = Math.floor(totalBlocks / 8);
    if (blob.length > capBytes) {
      throw new Error(`PAYLOAD_TOO_LARGE:${blob.length}:${capBytes}`);
    }

    const out = new Uint8ClampedArray(cover.data);
    const rng = new ChaCha20Csprng(placementKey);
    const totalBits = blob.length * 8;

    for (let i = 0; i < totalBits; i++) {
      const bit = (blob[i >> 3] >> (7 - (i & 7))) & 1;
      embedBitInBlock(out, cover.width, i, bx, bit, rng);
    }

    return {
      stego: { kind: 'image', width: cover.width, height: cover.height, data: out },
      metrics: computeImageMetrics(cover.data, out, capBytes, blob.length),
    };
  },

  async extract(stego, opts: StegoExtractOptions) {
    const val = this.validate(stego);
    if (!val.ok) throw new Error(val.reason);

    const { bx, totalBlocks } = getBlockCoords(stego.width, stego.height);
    const capBytes = Math.floor(totalBlocks / 8);
    const placementKey = await deriveStegoPlacementKey(opts.passwords);
    const rng = new ChaCha20Csprng(placementKey);

    const readBytes = (byteCount: number, startBlock: number): Uint8Array => {
      const out = new Uint8Array(byteCount);
      for (let i = 0; i < byteCount * 8; i++) {
        const bit = extractBitFromBlock(stego.data, stego.width, startBlock + i, bx, rng);
        if (bit) out[i >> 3] |= 1 << (7 - (i & 7));
      }
      return out;
    };

    // Note: extractBitFromBlock advances rng sequentially, so read 4-byte len then body!
    const lenBytes = readBytes(4, 0);
    const bodyLen = unmaskLength(lenBytes, placementKey);
    if (bodyLen < 60 || 4 + bodyLen > capBytes) {
      throw new Error('AUTHENTICATION_FAILED');
    }

    const bodyBytes = readBytes(bodyLen, 32);
    return recoverStegoPayload(bodyBytes, {
      passwords: opts.passwords,
      ecc: opts.ecc ?? 'high',
    });
  },
};
