import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import type { StegoEmbedOptions, StegoExtractOptions, StegoTechnique, TextCover } from '../types';

/**
 * Encodes 1 bit per line using trailing space (0) or tab (1) at the end of lines,
 * or 8 bits per line when using space/tab sequences on multi-line text.
 * Uses 4 bits per line (4-char space/tab suffix) so short multi-line documents
 * still hold an encrypted payload.
 */
export const textWhitespaceTechnique: StegoTechnique<TextCover> = {
  id: 'text-whitespace',
  name: 'Whitespace Line-Ending',
  media: 'text',
  maturity: 'BETA',
  supportedFormats: ['TXT', 'MD'],
  warnings: [
    'Editors or formatters that trim trailing whitespace on save will erase the payload.',
    'Requires multi-line text (at least ~200 lines for a small encrypted message at 4 bits/line).',
  ],

  capacity(cover) {
    const lines = cover.text.split(/\r?\n/).length;
    return Math.floor((lines * 4) / 8);
  },

  validate(cover) {
    if (cover.kind !== 'text') return { ok: false, reason: 'Expected text cover' };
    if (cover.text.split(/\r?\n/).length < 2) {
      return { ok: false, reason: 'Whitespace line-ending requires multi-line cover text' };
    }
    return { ok: true };
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const val = this.validate(cover);
    if (!val.ok) throw new Error(val.reason);

    const lines = cover.text.split(/\r?\n/).map((l) => l.replace(/[ \t]+$/, ''));
    const capBytes = Math.floor((lines.length * 4) / 8);
    const { blob } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc,
    });

    if (blob.length > capBytes) {
      throw new Error(`PAYLOAD_TOO_LARGE:${blob.length}:${capBytes}`);
    }

    const totalBits = blob.length * 8;
    let bitIdx = 0;
    for (let li = 0; li < lines.length && bitIdx < totalBits; li++) {
      let suffix = '';
      for (let k = 0; k < 4 && bitIdx < totalBits; k++) {
        const b = (blob[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
        suffix += b === 1 ? '\t' : ' ';
        bitIdx++;
      }
      lines[li] += suffix;
    }

    return {
      stego: { kind: 'text', text: lines.join('\n') },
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

    const lines = stego.text.split(/\r?\n/);
    const bits: number[] = [];
    for (const line of lines) {
      const m = /[ \t]+$/.exec(line);
      if (!m) continue;
      for (const ch of m[0]) {
        bits.push(ch === '\t' ? 1 : 0);
      }
    }
    if (bits.length < 32) throw new Error('NO_WHITESPACE_PAYLOAD');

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
