import { buildKeyedPlacement } from '@/lib/crypto/v2/csprng-placement';
import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import type { AudioCover, StegoEmbedOptions, StegoExtractOptions, StegoTechnique } from '../types';

interface ParsedWav {
  dataOffset: number;
  dataLength: number;
  bitsPerSample: number;
  sampleRate: number;
  channels: number;
}

export function parsePcmWav(wav: Uint8Array): ParsedWav {
  if (wav.length < 44) throw new Error('WAV_TOO_SHORT');
  const ascii = (o: number, len: number) =>
    String.fromCharCode(...wav.subarray(o, o + len));
  if (ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WAVE') {
    throw new Error('INVALID_WAV_HEADER');
  }

  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let pos = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataLength = 0;

  while (pos + 8 <= wav.length) {
    const chunkId = ascii(pos, 4);
    const chunkSize = view.getUint32(pos + 4, true);
    const bodyPos = pos + 8;
    if (bodyPos + chunkSize > wav.length) break;

    if (chunkId === 'fmt ') {
      audioFormat = view.getUint16(bodyPos, true);
      channels = view.getUint16(bodyPos + 2, true);
      sampleRate = view.getUint32(bodyPos + 4, true);
      bitsPerSample = view.getUint16(bodyPos + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = bodyPos;
      dataLength = chunkSize;
      break;
    }

    pos = bodyPos + chunkSize + (chunkSize % 2);
  }

  if (audioFormat !== 1) {
    throw new Error('WAV_NOT_PCM: Only uncompressed PCM WAV is supported.');
  }
  if (bitsPerSample !== 16) {
    throw new Error(`WAV_UNSUPPORTED_BIT_DEPTH:${bitsPerSample}: Only 16-bit PCM WAV is supported.`);
  }
  if (dataOffset < 0 || dataLength < 16) {
    throw new Error('WAV_MISSING_DATA_CHUNK');
  }

  return { dataOffset, dataLength, bitsPerSample, sampleRate, channels };
}

export const audioWavLsbTechnique: StegoTechnique<AudioCover> = {
  id: 'audio-wav-lsb',
  name: 'Keyed PCM WAV LSB (16-bit)',
  media: 'audio',
  maturity: 'STABLE',
  supportedFormats: ['WAV (16-bit PCM)'],
  warnings: [
    'Lossy MP3/AAC encoding destroys sample-exact LSBs and is intentionally not supported for this method.',
  ],

  capacity(cover) {
    const info = parsePcmWav(cover.wavBytes);
    const totalSamples = Math.floor(info.dataLength / 2);
    return Math.floor(totalSamples / 8);
  },

  validate(cover) {
    if (cover.kind !== 'audio') return { ok: false, reason: 'Expected audio cover' };
    try {
      parsePcmWav(cover.wavBytes);
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : 'Invalid WAV' };
    }
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const info = parsePcmWav(cover.wavBytes);
    const totalSamples = Math.floor(info.dataLength / 2);
    const capBytes = Math.floor(totalSamples / 8);

    const { blob, placementKey } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc,
    });
    if (blob.length > capBytes) {
      throw new Error(`PAYLOAD_TOO_LARGE:${blob.length}:${capBytes}`);
    }

    const totalBits = blob.length * 8;
    const map = buildKeyedPlacement(placementKey, totalSamples, totalBits);
    const out = new Uint8Array(cover.wavBytes);

    for (let i = 0; i < totalBits; i++) {
      const sampleIdx = map[i];
      // 16-bit little-endian PCM: LSB is bit 0 of the first byte (even offset)
      const bytePos = info.dataOffset + sampleIdx * 2;
      const bit = (blob[i >> 3] >> (7 - (i & 7))) & 1;
      out[bytePos] = (out[bytePos] & 0xfe) | bit;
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
    const totalSamples = Math.floor(info.dataLength / 2);
    const capBytes = Math.floor(totalSamples / 8);
    const placementKey = await deriveStegoPlacementKey(opts.passwords);

    const readBytes = (map: Uint32Array, start: number, byteCount: number): Uint8Array => {
      const out = new Uint8Array(byteCount);
      for (let i = 0; i < byteCount * 8; i++) {
        const sampleIdx = map[start + i];
        const bit = stego.wavBytes[info.dataOffset + sampleIdx * 2] & 1;
        if (bit) out[i >> 3] |= 1 << (7 - (i & 7));
      }
      return out;
    };

    const lenMap = buildKeyedPlacement(placementKey, totalSamples, 32);
    const bodyLen = unmaskLength(readBytes(lenMap, 0, 4), placementKey);
    if (bodyLen < 60 || 4 + bodyLen > capBytes) {
      throw new Error('AUTHENTICATION_FAILED');
    }

    const fullMap = buildKeyedPlacement(placementKey, totalSamples, (4 + bodyLen) * 8);
    const bodyBytes = readBytes(fullMap, 32, bodyLen);
    return recoverStegoPayload(bodyBytes, { passwords: opts.passwords, ecc: opts.ecc });
  },
};
