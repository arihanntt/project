import { unzipSync, zipSync } from 'fflate';
import {
  deriveStegoPlacementKey,
  prepareStegoPayload,
  recoverStegoPayload,
  unmaskLength,
} from '../pipeline';
import type { DocumentCover, StegoEmbedOptions, StegoExtractOptions, StegoTechnique } from '../types';

const DOCX_ENTRY_PATH = 'docProps/stealthdrop.bin';

export const docDocxMetadataTechnique: StegoTechnique<DocumentCover> = {
  id: 'doc-docx-metadata',
  name: 'DOCX Archive Custom Part',
  media: 'document',
  maturity: 'BETA',
  supportedFormats: ['DOCX'],
  warnings: [
    'Stores an opaque encrypted binary part inside the DOCX ZIP archive without modifying document text.',
    'Re-saving the DOCX in Word/Docs will strip custom unreferenced archive entries.',
  ],

  capacity() {
    return 2 * 1024 * 1024;
  },

  validate(cover) {
    if (cover.kind !== 'document') return { ok: false, reason: 'Expected document cover' };
    try {
      const files = unzipSync(cover.pdfBytes);
      if (!files['[Content_Types].xml']) {
        return { ok: false, reason: 'Not a valid OOXML/DOCX archive ([Content_Types].xml missing)' };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: 'Invalid DOCX/ZIP archive' };
    }
  },

  async embed(cover, payload, opts: StegoEmbedOptions) {
    const val = this.validate(cover);
    if (!val.ok) throw new Error(val.reason);

    const files = unzipSync(cover.pdfBytes);
    const { blob } = await prepareStegoPayload(payload, {
      passwords: opts.passwords,
      alg: opts.alg,
      ecc: opts.ecc,
    });

    files[DOCX_ENTRY_PATH] = new Uint8Array(blob);
    const zipped = new Uint8Array(zipSync(files));

    return {
      stego: { kind: 'document', pdfBytes: zipped },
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

    const files = unzipSync(stego.pdfBytes);
    const raw = files[DOCX_ENTRY_PATH];
    if (!raw || raw.length < 4) {
      throw new Error('NO_DOCX_STEGO_ENTRY_FOUND');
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
