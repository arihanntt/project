import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import type { StegoEmbedOptions, StegoExtractOptions, StegoTechnique, TextCover } from '../types';

// 2 bits per invisible character
const ZWC_ALPHABET = ['\u200B', '\u200C', '\u200D', '\uFEFF'] as const;
const ZWC_TO_BITS: Record<string, number> = {
  '\u200B': 0,
  '\u200C': 1,
  '\u200D': 2,
  '\uFEFF': 3,
};

export interface UnicodeInspectionResult {
  invisibleCharCount: number;
  positions: Array<{ index: number; codePoint: string; name: string }>;
  normalizationChanged: boolean;
  warnings: string[];
}

export function inspectUnicodeText(text: string): UnicodeInspectionResult {
  const names: Record<string, string> = {
    '\u200B': 'ZERO WIDTH SPACE',
    '\u200C': 'ZERO WIDTH NON-JOINER',
    '\u200D': 'ZERO WIDTH JOINER',
    '\uFEFF': 'ZERO WIDTH NO-BREAK SPACE (BOM)',
    '\u200E': 'LEFT-TO-RIGHT MARK',
    '\u200F': 'RIGHT-TO-LEFT MARK',
  };
  const positions: Array<{ index: number; codePoint: string; name: string }> = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (names[ch]) {
      positions.push({
        index: i,
        codePoint: `U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
        name: names[ch],
      });
    }
  }
  const normalizationChanged = text.normalize('NFC') !== text;
  const warnings: string[] = [];
  if (positions.length > 0) {
    warnings.push(`Detected ${positions.length} invisible Unicode character(s).`);
  }
  if (normalizationChanged) {
    warnings.push('Text is not NFC-normalized; some platforms normalize strings and may alter characters.');
  }
  return {
    invisibleCharCount: positions.length,
    positions,
    normalizationChanged,
    warnings,
  };
}

function encodeBytesToZwc(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    out += ZWC_ALPHABET[(b >> 6) & 3];
    out += ZWC_ALPHABET[(b >> 4) & 3];
    out += ZWC_ALPHABET[(b >> 2) & 3];
    out += ZWC_ALPHABET[b & 3];
  }
  return out;
}

function decodeZwcToBytes(zwcChars: string[]): Uint8Array {
  const byteCount = Math.floor(zwcChars.length / 4);
  const out = new Uint8Array(byteCount);
  for (let i = 0; i < byteCount; i++) {
    const a = ZWC_TO_BITS[zwcChars[i * 4]] ?? 0;
    const b = ZWC_TO_BITS[zwcChars[i * 4 + 1]] ?? 0;
    const c = ZWC_TO_BITS[zwcChars[i * 4 + 2]] ?? 0;
    const d = ZWC_TO_BITS[zwcChars[i * 4 + 3]] ?? 0;
    out[i] = (a << 6) | (b << 4) | (c << 2) | d;
  }
  return out;
}

export const textZeroWidthTechnique: StegoTechnique<TextCover> = {
  id: 'text-zero-width',
  name: 'Zero-Width Unicode (UTF-8)',
  media: 'text',
  maturity: 'STABLE',
  supportedFormats: ['TXT', 'UTF-8'],
  warnings: [
    'Messaging apps or rich-text editors that strip zero-width characters (U+200B..U+FEFF) will erase the payload.',
    'Do not apply to text that already contains unrelated zero-width joiners (e.g. ZWJ emoji sequences).',
  ],

  capacity(cover) {
    // Virtually unlimited in plain UTF-8, bounded practically by cover length * 4 for stealth
    return Math.max(256, cover.text.length * 4);
  },

  validate(cover) {
    if (cover.kind !== 'text') return { ok: false, reason: 'Expected text cover' };
    if (cover.text.trim().length < 2) return { ok: false, reason: 'Cover text must contain at least 2 characters' };
    return { ok: true };
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const val = this.validate(cover);
    if (!val.ok) throw new Error(val.reason);

    // Strip any pre-existing ZWC markers so extraction is deterministic
    const cleanText = cover.text.replace(/[\u200B\u200C\u200D\uFEFF]/g, '');
    const { blob } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc,
    });

    const zwc = encodeBytesToZwc(blob);
    // Distribute evenly across whitespace boundaries or after first character
    const parts = cleanText.split(' ');
    let stegoText: string;
    if (parts.length > 1) {
      const perGap = Math.ceil(zwc.length / (parts.length - 1));
      const rebuilt: string[] = [];
      let cursor = 0;
      for (let i = 0; i < parts.length; i++) {
        rebuilt.push(parts[i]);
        if (i < parts.length - 1) {
          rebuilt.push(' ');
          if (cursor < zwc.length) {
            rebuilt.push(zwc.slice(cursor, cursor + perGap));
            cursor += perGap;
          }
        }
      }
      stegoText = rebuilt.join('');
    } else {
      stegoText = cleanText[0] + zwc + cleanText.slice(1);
    }

    return {
      stego: { kind: 'text', text: stegoText },
      metrics: {
        capacityBytes: this.capacity(cover),
        usedBytes: blob.length,
        embeddingRatePercent: Math.min(100, (blob.length / this.capacity(cover)) * 100),
      },
    };
  },

  async extract(stego, opts: StegoExtractOptions) {
    const val = this.validate(stego);
    if (!val.ok) throw new Error(val.reason);

    const zwcChars: string[] = [];
    for (const ch of stego.text) {
      if (ch in ZWC_TO_BITS) zwcChars.push(ch);
    }
    if (zwcChars.length < 16) {
      throw new Error('NO_ZWC_PAYLOAD_FOUND');
    }

    const raw = decodeZwcToBytes(zwcChars);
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
