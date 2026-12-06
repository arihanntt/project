import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import type { StegoEmbedOptions, StegoExtractOptions, StegoTechnique, TextCover } from '../types';

const THIN_SPACE = '\u2009'; // bit 0
const HAIR_SPACE = '\u200A'; // bit 1

export const textPunctuationTechnique: StegoTechnique<TextCover> = {
  id: 'text-punctuation',
  name: 'Micro-Space Word-Gap Encoding',
  media: 'text',
  maturity: 'BETA',
  supportedFormats: ['TXT', 'UTF-8'],
  warnings: [
    'Encodes bits in thin/hair spaces between words. Requires a long paragraph (~1,600+ words) for encrypted payloads.',
    'Formatters that collapse all whitespace to ASCII 0x20 will erase the hidden data.',
  ],

  capacity(cover) {
    const gaps = cover.text.trim().split(/\s+/).length - 1;
    return Math.max(0, Math.floor(gaps / 8));
  },

  validate(cover) {
    if (cover.kind !== 'text') return { ok: false, reason: 'Expected text cover' };
    if (this.capacity(cover) < 1) {
      return { ok: false, reason: 'Cover text needs more space-separated words' };
    }
    return { ok: true };
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const val = this.validate(cover);
    if (!val.ok) throw new Error(val.reason);

    const words = cover.text.trim().split(/[\s\u2009\u200A]+/);
    const capBytes = Math.floor((words.length - 1) / 8);
    const { blob } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc,
    });
    if (blob.length > capBytes) {
      throw new Error(`PAYLOAD_TOO_LARGE:${blob.length}:${capBytes}`);
    }

    const totalBits = blob.length * 8;
    const out: string[] = [];
    for (let i = 0; i < words.length; i++) {
      out.push(words[i]);
      if (i < words.length - 1) {
        if (i < totalBits) {
          const b = (blob[i >> 3] >> (7 - (i & 7))) & 1;
          out.push(b === 1 ? HAIR_SPACE : THIN_SPACE);
        } else {
          out.push(' ');
        }
      }
    }

    return {
      stego: { kind: 'text', text: out.join('') },
      metrics: {
        capacityBytes: capBytes,
        usedBytes: blob.length,
        embeddingRatePercent: capBytes > 0 ? (blob.length / capBytes) * 100 : 0,
      },
    };
  },

  async extract(stego, opts: StegoExtractOptions) {
    const val = this.validate(stego);
    if (!val.ok) throw new Error(val.reason);

    const bits: number[] = [];
    for (const ch of stego.text) {
      if (ch === THIN_SPACE) bits.push(0);
      else if (ch === HAIR_SPACE) bits.push(1);
    }
    if (bits.length < 32) throw new Error('NO_MICROSPACE_PAYLOAD');

    const raw = new Uint8Array(Math.floor(bits.length / 8));
    for (let i = 0; i < raw.length * 8; i++) {
      if (bits[i]) raw[i >> 3] |= 1 << (7 - (i & 7));
    }

    const placementKey = await deriveStegoPlacementKey(opts.passwords);
    const bodyLen = unmaskLength(raw.subarray(0, 4), placementKey);
    if (bodyLen < 60 || 4 + bodyLen > raw.length) {
      throw new Error('AUTHENTICATION_FAILED');
    }

    return recoverStegoPayload(raw.subarray(4, 4 + bodyLen), {
      passwords: opts.passwords,
      ecc: opts.ecc,
    });
  },
};
