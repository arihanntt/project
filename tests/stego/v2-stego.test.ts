import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rsEncode, rsDecode } from '@/lib/stego/ecc';
import { imageKeyedLsbTechnique } from '@/lib/stego/techniques/image-lsb';
import { imageAdaptiveLsbTechnique } from '@/lib/stego/techniques/image-adaptive-lsb';
import { textZeroWidthTechnique, inspectUnicodeText } from '@/lib/stego/techniques/text-zwc';
import { audioWavLsbTechnique } from '@/lib/stego/techniques/audio-wav-lsb';
import { docPdfCommentTechnique } from '@/lib/stego/techniques/doc-pdf-comment';
import { embedCarrierChain, extractCarrierChain } from '@/lib/stego/carrier-chain';
import {
  getSupportMatrix,
  recommendTechniques,
  scoreImageCoverSuitability,
} from '@/lib/stego/registry';
import { decodePngToCover, encodeCoverToPng } from '@/lib/stego/png-codec';
import { extractBitPlane, runStegoSelfTest } from '@/lib/analysis/steganalysis';
import { identifyMagicBytes, runForensicsInspection } from '@/lib/analysis/forensics';
import { runCli } from '@/cli/stealthdrop';
import type { AudioCover, DocumentCover, ImageCover, TextCover } from '@/lib/stego/types';

function makeImageCover(w: number, h: number): ImageCover {
  const data = new Uint8ClampedArray(w * h * 4);
  let s = 99991;
  for (let i = 0; i < data.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    data[i] = i % 4 === 3 ? 255 : (s >>> 16) & 0xff;
  }
  return { kind: 'image', width: w, height: h, data };
}

function makeWavCover(samples = 40_000): AudioCover {
  const dataLen = samples * 2;
  const buf = new Uint8Array(44 + dataLen);
  const v = new DataView(buf.buffer);
  buf.set(new TextEncoder().encode('RIFF'), 0);
  v.setUint32(4, 36 + dataLen, true);
  buf.set(new TextEncoder().encode('WAVEfmt '), 8);
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, 44100, true);
  v.setUint32(28, 88200, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  buf.set(new TextEncoder().encode('data'), 36);
  v.setUint32(40, dataLen, true);
  return { kind: 'audio', wavBytes: buf };
}

function makePdfCover(): DocumentCover {
  return {
    kind: 'document',
    pdfBytes: new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
  };
}

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe('Reed-Solomon GF(256) ECC', () => {
  it('recovers from up to 8 corrupted bytes per block (low)', () => {
    const data = enc('Reed Solomon recovery test payload 1234567890');
    const encoded = rsEncode(data, 'low');
    const corrupted = new Uint8Array(encoded);
    for (let i = 0; i < 6; i++) corrupted[i * 3 + 1] ^= 0xff;
    expect(rsDecode(corrupted, 'low')).toEqual(data);
  });
});

describe('Stego v2 Techniques', () => {
  it('image-keyed-lsb round-trips, enforces multi-password layers, and rejects wrong key', async () => {
    const cover = makeImageCover(96, 96);
    const { stego, metrics } = await imageKeyedLsbTechnique.embed(cover, enc('Secret image msg'), {
      passwords: { encryption: 'enc-pw', placement: 'place-pw', header: 'hdr-pw' },
    });
    expect(metrics.usedBytes).toBeGreaterThan(0);

    const out = await imageKeyedLsbTechnique.extract(stego, {
      passwords: { encryption: 'enc-pw', placement: 'place-pw', header: 'hdr-pw' },
    });
    expect(dec(out)).toBe('Secret image msg');

    // Wrong placement password fails
    await expect(
      imageKeyedLsbTechnique.extract(stego, {
        passwords: { encryption: 'enc-pw', placement: 'wrong-place', header: 'hdr-pw' },
      })
    ).rejects.toThrow();
  });

  it('image-adaptive-lsb round-trips at density=2', async () => {
    const cover = makeImageCover(64, 64);
    const { stego } = await imageAdaptiveLsbTechnique.embed(cover, enc('Adaptive LSB test'), {
      passwords: 'pw',
      density: 2,
    });
    const out = await imageAdaptiveLsbTechnique.extract(stego, { passwords: 'pw', density: 2 });
    expect(dec(out)).toBe('Adaptive LSB test');
  });

  it('text-zero-width round-trips and Unicode inspector flags invisible chars', async () => {
    const cover: TextCover = { kind: 'text', text: 'The quick brown fox jumps over the lazy dog.' };
    const { stego } = await textZeroWidthTechnique.embed(cover, enc('Hidden in text'), {
      passwords: 'pw',
    });
    expect(stego.text.replace(/[\u200B\u200C\u200D\uFEFF]/g, '')).toBe(cover.text);
    const insp = inspectUnicodeText(stego.text);
    expect(insp.invisibleCharCount).toBeGreaterThan(20);

    const out = await textZeroWidthTechnique.extract(stego, { passwords: 'pw' });
    expect(dec(out)).toBe('Hidden in text');
  });

  it('audio-wav-lsb round-trips 16-bit PCM WAV and rejects invalid audio', async () => {
    const wav = makeWavCover();
    const { stego } = await audioWavLsbTechnique.embed(wav, enc('Audio secret 123'), {
      passwords: 'pw',
    });
    const out = await audioWavLsbTechnique.extract(stego, { passwords: 'pw' });
    expect(dec(out)).toBe('Audio secret 123');

    const bad = audioWavLsbTechnique.validate({ kind: 'audio', wavBytes: enc('not-a-wav') });
    expect(bad.ok).toBe(false);
  });

  it('doc-pdf-comment round-trips PDF and rejects non-PDF', async () => {
    const pdf = makePdfCover();
    const { stego } = await docPdfCommentTechnique.embed(pdf, enc('PDF secret'), {
      passwords: 'pw',
    });
    const out = await docPdfCommentTechnique.extract(stego, { passwords: 'pw' });
    expect(dec(out)).toBe('PDF secret');
    expect(docPdfCommentTechnique.validate({ kind: 'document', pdfBytes: enc('nope') }).ok).toBe(false);
  });
});

describe('Carrier Chains (mixed media + 1-missing-carrier parity recovery)', () => {
  it('recovers payload even when 1 carrier is missing (parity enabled)', async () => {
    const carriers = [
      { techniqueId: 'image-keyed-lsb', cover: makeImageCover(96, 96) },
      { techniqueId: 'text-zero-width', cover: { kind: 'text', text: 'Cover text for chain shard.' } as TextCover },
      { techniqueId: 'audio-wav-lsb', cover: makeWavCover(40_000) },
      { techniqueId: 'doc-pdf-comment', cover: makePdfCover() },
    ];

    const embedded = await embedCarrierChain(carriers, enc('Multi-carrier resilient payload!'), {
      passwords: 'chain-pw',
      enableParity: true,
    });
    expect(embedded).toHaveLength(4);

    // Drop carrier #1 (text carrier) and still recover!
    const partial = [embedded[0], embedded[2], embedded[3]].map((x) => ({
      techniqueId: x.techniqueId,
      cover: x.stego,
    }));
    const recovered = await extractCarrierChain(partial, { passwords: 'chain-pw' });
    expect(dec(recovered)).toBe('Multi-carrier resilient payload!');
  });
});

describe('Registry, Advisor, Steganalysis & Forensics', () => {
  it('scores cover suitability, recommends methods, and exposes support matrix', () => {
    const noisy = makeImageCover(128, 128);
    const flat: ImageCover = {
      kind: 'image',
      width: 64,
      height: 64,
      data: new Uint8ClampedArray(64 * 64 * 4).fill(128),
    };
    expect(scoreImageCoverSuitability(noisy).score).toBeGreaterThan(scoreImageCoverSuitability(flat).score);
    expect(recommendTechniques('stealth', 'image').length).toBeGreaterThan(0);
    expect(getSupportMatrix().length).toBeGreaterThanOrEqual(11);
  });

  it('runs bit-plane, Chi-square, RS analysis, and forensics (trailing ZIP detection)', () => {
    const img = makeImageCover(64, 64);
    const plane = extractBitPlane(img, 'r', 0);
    expect(plane.length).toBe(img.data.length);
    const analysis = runStegoSelfTest(img);
    expect(['LOW', 'MEDIUM', 'HIGH']).toContain(analysis.risk);

    // PNG + appended ZIP signature after IEND
    const png = encodeCoverToPng(img);
    const appendedZip = new Uint8Array(png.length + 12);
    appendedZip.set(png, 0);
    appendedZip.set([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00], png.length);

    expect(identifyMagicBytes(png).format).toBe('PNG');
    const report = runForensicsInspection(appendedZip);
    expect(report.trailingBytesAfterEof).toBe(12);
    expect(report.embeddedSignatures.some((s) => s.signature.includes('ZIP'))).toBe(true);

    // Malformed/hostile short buffer must not crash
    const emptyReport = runForensicsInspection(new Uint8Array([0xff, 0x00]));
    expect(emptyReport.magic.format).toBe('Unknown / Binary');
  });
});

describe('PNG codec & CLI interoperability', () => {
  it('encodes/decodes PNG and runs CLI encode -> decode -> analyze -> inspect', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-cli-'));
    const coverPath = path.join(dir, 'cover.png');
    const stegoPath = path.join(dir, 'stego.png');
    const outTxt = path.join(dir, 'out.txt');

    fs.writeFileSync(coverPath, encodeCoverToPng(makeImageCover(96, 96)));
    expect(decodePngToCover(fs.readFileSync(coverPath)).width).toBe(96);

    expect(
      await runCli([
        'encode',
        '--cover', coverPath,
        '--out', stegoPath,
        '--password', 'cli-pw',
        '--text', 'CLI roundtrip ok',
        '--json',
      ])
    ).toBe(0);

    expect(
      await runCli([
        'decode',
        '--in', stegoPath,
        '--password', 'cli-pw',
        '--out', outTxt,
        '--json',
      ])
    ).toBe(0);
    expect(fs.readFileSync(outTxt, 'utf8')).toBe('CLI roundtrip ok');

    expect(await runCli(['analyze', '--in', stegoPath, '--json'])).toBe(0);
    expect(await runCli(['inspect', '--in', stegoPath, '--json'])).toBe(0);

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
