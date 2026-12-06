import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import type { StegoEmbedOptions, StegoExtractOptions, StegoTechnique, TextCover } from '../types';

// Latin <-> Cyrillic confusable pairs (1 bit per substitutable character)
const HOMOGLYPHS: Array<[string, string]> = [
  ['a', '\u0430'],
  ['c', '\u0441'],
  ['e', '\u0435'],
  ['o', '\u043E'],
  ['p', '\u0440'],
  ['x', '\u0445'],
  ['A', '\u0410'],
  ['E', '\u0415'],
  ['O', '\u041E'],
  ['P', '\u0420'],
  ['C', '\u0421'],
];

const LATIN_TO_CYR = new Map(HOMOGLYPHS);
const CYR_TO_LATIN = new Map(HOMOGLYPHS.map(([l, c]) => [c, l]));

export const textHomoglyphTechnique: StegoTechnique<TextCover> = {
  id: 'text-homoglyph',
  name: 'Unicode Homoglyph Substitution',
  media: 'text',
  maturity: 'EXPERIMENTAL',
  supportedFormats: ['TXT', 'UTF-8'],
  warnings: [
    'EXPERIMENTAL: Replaces Latin characters (a,c,e,o,p,x) with Cyrillic lookalikes. Requires ~800+ substitutable characters.',
    'Fonts or mixed-script detectors may visibly flag Cyrillic characters in Latin prose.',
  ],

  capacity(cover) {
    let slots = 0;
    for (const ch of cover.text) {
      if (LATIN_TO_CYR.has(ch) || CYR_TO_LATIN.has(ch)) slots++;
    }
    return Math.floor(slots / 8);
  },

  validate(cover) {
    if (cover.kind !== 'text') return { ok: false, reason: 'Expected text cover' };
    if (this.capacity(cover) < 1) {
      return { ok: false, reason: 'Cover text has too few substitutable Latin characters' };
    }
    return { ok: true };
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const val = this.validate(cover);
    if (!val.ok) throw new Error(val.reason);

    const capBytes = this.capacity(cover);
    const { blob } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc,
    });

    if (blob.length > capBytes) {
      throw new Error(`PAYLOAD_TOO_LARGE:${blob.length}:${capBytes}`);
    }

    const totalBits = blob.length * 8;
    const chars = Array.from(cover.text);
    let bitIdx = 0;

    for (let i = 0; i < chars.length; i++) {
      const normalized = CYR_TO_LATIN.get(chars[i]) ?? chars[i];
      const cyr = LATIN_TO_CYR.get(normalized);
      if (!cyr) continue;
      if (bitIdx < totalBits) {
        const b = (blob[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
        chars[i] = b === 1 ? cyr : normalized;
        bitIdx++;
      } else {
        chars[i] = normalized;
      }
    }

    return {
      stego: { kind: 'text', text: chars.join('') },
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
      if (CYR_TO_LATIN.has(ch)) bits.push(1);
      else if (LATIN_TO_CYR.has(ch)) bits.push(0);
    }
    if (bits.length < 32) throw new Error('NO_HOMOGLYPH_PAYLOAD');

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
