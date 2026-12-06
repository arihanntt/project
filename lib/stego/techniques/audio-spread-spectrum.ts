import { ChaCha20Csprng } from '@/lib/crypto/v2/csprng-placement';
import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import { parsePcmWav } from './audio-wav-lsb';
import type { AudioCover, StegoEmbedOptions, StegoExtractOptions, StegoTechnique } from '../types';

const SAMPLES_PER_BIT = 64;

export const audioSpreadSpectrumTechnique: StegoTechnique<AudioCover> = {
  id: 'audio-spread-spectrum',
  name: 'Audio Spread-Spectrum (16-bit PCM)',
  media: 'audio',
  maturity: 'EXPERIMENTAL',
  supportedFormats: ['WAV (16-bit PCM)'],
  warnings: [
    'EXPERIMENTAL: Spreads each bit across 64 PCM samples using a ChaCha20 PN chip sequence (±4 amplitude).',
    'Requires uncompressed 16-bit PCM WAV; lossy MP3/AAC encoding is not supported.',
  ],

  capacity(cover) {
    const info = parsePcmWav(cover.wavBytes);
    const totalSamples = Math.floor(info.dataLength / 2);
    const totalBits = Math.floor(totalSamples / SAMPLES_PER_BIT);
    return Math.floor(totalBits / 8);
  },

  validate(cover) {
    if (cover.kind !== 'audio') return { ok: false, reason: 'Expected audio cover' };
    try {
      const info = parsePcmWav(cover.wavBytes);
      if (Math.floor(info.dataLength / 2) < SAMPLES_PER_BIT * 64) {
        return { ok: false, reason: 'WAV too short for spread-spectrum' };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : 'Invalid WAV' };
    }
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const info = parsePcmWav(cover.wavBytes);
    const capBytes = this.capacity(cover);

    const { blob, placementKey } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc ?? 'high',
    });

    if (blob.length > capBytes) {
      throw new Error(`PAYLOAD_TOO_LARGE:${blob.length}:${capBytes}`);
    }

    const out = new Uint8Array(cover.wavBytes);
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    const rng = new ChaCha20Csprng(placementKey);
    const totalBits = blob.length * 8;
    const strength = 6;

    for (let i = 0; i < totalBits; i++) {
      const bit = (blob[i >> 3] >> (7 - (i & 7))) & 1;
      const sign = bit === 1 ? 1 : -1;
      const baseSample = i * SAMPLES_PER_BIT;
      for (let k = 0; k < SAMPLES_PER_BIT; k++) {
        const chip = (rng.nextUint32() & 1) === 1 ? 1 : -1;
        const bytePos = info.dataOffset + (baseSample + k) * 2;
        const sample = view.getInt16(bytePos, true);
        const next = Math.max(-32768, Math.min(32767, sample + sign * chip * strength));
        view.setInt16(bytePos, next, true);
      }
    }

    return {
      stego: { kind: 'audio', wavBytes: out },
      metrics: {
        capacityBytes: capBytes,
        usedBytes: blob.length,
        embeddingRatePercent: capBytes > 0 ? (blob.length / capBytes) * 100 : 0,
      },
    };
  },

  async extract(stego, opts: StegoExtractOptions) {
    const info = parsePcmWav(stego.wavBytes);
    const capBytes = this.capacity(stego);
    const placementKey = await deriveStegoPlacementKey(opts.passwords);
    const rng = new ChaCha20Csprng(placementKey);
    const view = new DataView(stego.wavBytes.buffer, stego.wavBytes.byteOffset, stego.wavBytes.byteLength);

    let bitCursor = 0;
    const readBytes = (byteCount: number): Uint8Array => {
      const out = new Uint8Array(byteCount);
      for (let i = 0; i < byteCount * 8; i++) {
        const baseSample = bitCursor * SAMPLES_PER_BIT;
        bitCursor++;
        let sum = 0;
        const vals = new Float32Array(SAMPLES_PER_BIT);
        const chips = new Int8Array(SAMPLES_PER_BIT);
        for (let k = 0; k < SAMPLES_PER_BIT; k++) {
          const s = view.getInt16(info.dataOffset + (baseSample + k) * 2, true);
          vals[k] = s;
          chips[k] = (rng.nextUint32() & 1) === 1 ? 1 : -1;
          sum += s;
        }
        const mean = sum / SAMPLES_PER_BIT;
        let corr = 0;
        for (let k = 0; k < SAMPLES_PER_BIT; k++) corr += (vals[k] - mean) * chips[k];
        if (corr >= 0) out[i >> 3] |= 1 << (7 - (i & 7));
      }
      return out;
    };

    const lenBytes = readBytes(4);
    const bodyLen = unmaskLength(lenBytes, placementKey);
    if (bodyLen < 60 || 4 + bodyLen > capBytes) {
      throw new Error('AUTHENTICATION_FAILED');
    }

    const bodyBytes = readBytes(bodyLen);
    return recoverStegoPayload(bodyBytes, {
      passwords: opts.passwords,
      ecc: opts.ecc ?? 'high',
    });
  },
};
