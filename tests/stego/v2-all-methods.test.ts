import { describe, it, expect } from 'vitest';
import { zipSync } from 'fflate';
import { imageSpreadSpectrumTechnique } from '@/lib/stego/techniques/image-spread-spectrum';
import { imageDwtTechnique } from '@/lib/stego/techniques/image-dwt';
import { imageLsbMatchingTechnique } from '@/lib/stego/techniques/image-lsb-matching';
import { textWhitespaceTechnique } from '@/lib/stego/techniques/text-whitespace';
import { textHomoglyphTechnique } from '@/lib/stego/techniques/text-homoglyph';
import { textPunctuationTechnique } from '@/lib/stego/techniques/text-punctuation';
import { audioSpreadSpectrumTechnique } from '@/lib/stego/techniques/audio-spread-spectrum';
import { docDocxMetadataTechnique } from '@/lib/stego/techniques/doc-docx-meta';
import { embedVideoFrameSequence, extractVideoFrameSequence } from '@/lib/stego/techniques/video-frames';
import { getSupportMatrix } from '@/lib/stego/registry';
import type { AudioCover, DocumentCover, ImageCover, TextCover } from '@/lib/stego/types';

function makeImageCover(w: number, h: number): ImageCover {
  const data = new Uint8ClampedArray(w * h * 4);
  let s = 13579;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      s = (Math.imul(s, 1103515245) + 12345) >>> 0;
      const base = 40 + (((x + y) * 140) / (w + h));
      const noise = (s >>> 16) % 16;
      data[i] = (base + noise) & 0xff;
      data[i + 1] = (base + noise) & 0xff;
      data[i + 2] = (base + noise) & 0xff;
      data[i + 3] = 255;
    }
  }
  return { kind: 'image', width: w, height: h, data };
}

function makeWavCover(samples = 120_000): AudioCover {
  const dataLen = samples * 2;
  const buf = new Uint8Array(44 + dataLen);
  const v = new DataView(buf.buffer);
  buf.set(new TextEncoder().encode('RIFF'), 0);
  v.setUint32(4, 36 + dataLen, true);
  buf.set(new TextEncoder().encode('WAVEfmt '), 8);
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 44100, true);
  v.setUint32(28, 88200, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  buf.set(new TextEncoder().encode('data'), 36);
  v.setUint32(40, dataLen, true);
  return { kind: 'audio', wavBytes: buf };
}

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe('All additional steganography techniques', () => {
  it('registers all 13 techniques in the support matrix', () => {
    expect(getSupportMatrix().length).toBe(13);
  });

  it('image-spread-spectrum round-trips', async () => {
    const cover = makeImageCover(768, 768); // 2304 16x16 blocks = 288 bytes
    const { stego } = await imageSpreadSpectrumTechnique.embed(cover, enc('SS img ok'), {
      passwords: 'pw',
      ecc: 'low',
    });
    const out = await imageSpreadSpectrumTechnique.extract(stego, { passwords: 'pw', ecc: 'low' });
    expect(dec(out)).toBe('SS img ok');
  });

  it('image-dwt (Haar) round-trips', async () => {
    const cover = makeImageCover(96, 96);
    const { stego } = await imageDwtTechnique.embed(cover, enc('DWT ok'), {
      passwords: 'pw',
    });
    const out = await imageDwtTechnique.extract(stego, { passwords: 'pw' });
    expect(dec(out)).toBe('DWT ok');
  });

  it('text-whitespace round-trips on multi-line text', async () => {
    const lines = Array.from({ length: 450 }, (_, i) => `Line number ${i} of the cover text.`);
    const cover: TextCover = { kind: 'text', text: lines.join('\n') };
    const { stego } = await textWhitespaceTechnique.embed(cover, enc('WS ok'), { passwords: 'pw' });
    const out = await textWhitespaceTechnique.extract(stego, { passwords: 'pw' });
    expect(dec(out)).toBe('WS ok');
  });

  it('text-homoglyph round-trips on prose with enough Latin chars', async () => {
    const prose = 'A quiet ocean breeze crosses open capes each afternoon. '.repeat(70);
    const cover: TextCover = { kind: 'text', text: prose };
    const { stego } = await textHomoglyphTechnique.embed(cover, enc('HG ok'), { passwords: 'pw' });
    const out = await textHomoglyphTechnique.extract(stego, { passwords: 'pw' });
    expect(dec(out)).toBe('HG ok');
  });

  it('audio-spread-spectrum round-trips 16-bit PCM WAV', async () => {
    const wav = makeWavCover(120_000); // 120k / 64 = 1875 bits = 234 bytes
    const { stego } = await audioSpreadSpectrumTechnique.embed(wav, enc('SS audio'), {
      passwords: 'pw',
      ecc: 'low',
    });
    const out = await audioSpreadSpectrumTechnique.extract(stego, { passwords: 'pw', ecc: 'low' });
    expect(dec(out)).toBe('SS audio');
  });

  it('doc-docx-metadata round-trips OOXML DOCX archive', async () => {
    const docx = zipSync({
      '[Content_Types].xml': enc('<Types/>'),
      'word/document.xml': enc('<w:document><w:body><w:p/></w:body></w:document>'),
    });
    const cover: DocumentCover = { kind: 'document', pdfBytes: docx };
    const { stego } = await docDocxMetadataTechnique.embed(cover, enc('DOCX secret'), { passwords: 'pw' });
    const out = await docDocxMetadataTechnique.extract(stego, { passwords: 'pw' });
    expect(dec(out)).toBe('DOCX secret');
  });

  it('video-frame-sequence round-trips lossless frames with parity', async () => {
    const frames = [makeImageCover(96, 96), makeImageCover(96, 96), makeImageCover(96, 96)];
    const stegoFrames = await embedVideoFrameSequence(frames, enc('Video frame seq ok'), {
      passwords: 'vid-pw',
      enableParity: true,
    });
    const out = await extractVideoFrameSequence([stegoFrames[0], stegoFrames[2]], {
      passwords: 'vid-pw',
    });
    expect(dec(out)).toBe('Video frame seq ok');
  });

  it('image-lsb-matching (±1) round-trips', async () => {
    const cover = makeImageCover(96, 96);
    const { stego } = await imageLsbMatchingTechnique.embed(cover, enc('LSB-M ok'), {
      passwords: 'pw',
    });
    const out = await imageLsbMatchingTechnique.extract(stego, { passwords: 'pw' });
    expect(dec(out)).toBe('LSB-M ok');
  });

  it('text-punctuation (thin/hair space) round-trips', async () => {
    const words = Array.from({ length: 1800 }, (_, i) => `word${i}`);
    const cover: TextCover = { kind: 'text', text: words.join(' ') };
    const { stego } = await textPunctuationTechnique.embed(cover, enc('Punct ok'), {
      passwords: 'pw',
    });
    const out = await textPunctuationTechnique.extract(stego, { passwords: 'pw' });
    expect(dec(out)).toBe('Punct ok');
  });
});
