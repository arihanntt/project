import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import type { DocumentCover, StegoEmbedOptions, StegoExtractOptions, StegoTechnique } from '../types';

const COMMENT_PREFIX = '%SD:';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const docPdfCommentTechnique: StegoTechnique<DocumentCover> = {
  id: 'doc-pdf-comment',
  name: 'PDF Comment Trailer Embedding',
  media: 'document',
  maturity: 'BETA',
  supportedFormats: ['PDF'],
  warnings: [
    'Appends an opaque encrypted comment after %%EOF; re-saving or linearizing the PDF in an editor will strip trailing comments.',
    'Do not rely on this for stealth against file-size/trailing-data inspectors.',
  ],

  capacity() {
    return 1024 * 1024; // 1 MiB practical comment limit
  },

  validate(cover) {
    if (cover.kind !== 'document') return { ok: false, reason: 'Expected document cover' };
    const head = new TextDecoder().decode(cover.pdfBytes.subarray(0, 8));
    if (!head.startsWith('%PDF-')) {
      return { ok: false, reason: 'Not a valid PDF (%PDF- header missing)' };
    }
    return { ok: true };
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const val = this.validate(cover);
    if (!val.ok) throw new Error(val.reason);

    const { blob } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc,
    });

    const line = new TextEncoder().encode(`\n${COMMENT_PREFIX}${toBase64Url(blob)}\n`);
    const out = new Uint8Array(cover.pdfBytes.length + line.length);
    out.set(cover.pdfBytes, 0);
    out.set(line, cover.pdfBytes.length);

    return {
      stego: { kind: 'document', pdfBytes: out },
      metrics: {
        capacityBytes: this.capacity(cover),
        usedBytes: blob.length,
        embeddingRatePercent: (blob.length / this.capacity(cover)) * 100,
      },
    };
  },

  async extract(stego, opts: StegoExtractOptions) {
    const val = this.validate(stego);
    if (!val.ok) throw new Error(val.reason);

    const tailText = new TextDecoder().decode(
      stego.pdfBytes.subarray(Math.max(0, stego.pdfBytes.length - 2 * 1024 * 1024))
    );
    const idx = tailText.lastIndexOf(COMMENT_PREFIX);
    if (idx < 0) {
      throw new Error('NO_PDF_STEGO_COMMENT_FOUND');
    }
    const lineEnd = tailText.indexOf('\n', idx);
    const b64 = (lineEnd >= 0 ? tailText.slice(idx + COMMENT_PREFIX.length, lineEnd) : tailText.slice(idx + COMMENT_PREFIX.length)).trim();
    const raw = fromBase64Url(b64);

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
