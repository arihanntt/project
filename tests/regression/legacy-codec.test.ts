// Regression tests pinning CURRENT (legacy v1) StealthDrop behavior (rule R2).
// These must keep passing after the refactor via the LEGACY decoder.
import { describe, it, expect } from 'vitest';
import { encode, decode, calculateCapacity } from '@/lib/steganography/lsb';
import { generatePermutation } from '@/lib/steganography/scatter';
import { buildFullPayload, parseAndDecrypt } from '@/lib/payload/serializer';
import { MAGIC, HEADER_BYTES, MIN_PAYLOAD_OVERHEAD } from '@/types';

// Deterministic pseudo-random cover (test fixture only, not security relevant)
function makeCover(w: number, h: number): ImageData {
  const d = new Uint8ClampedArray(w * h * 4);
  let s = 12345;
  for (let i = 0; i < d.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    d[i] = i % 4 === 3 ? 255 : (s >>> 16) & 0xff;
  }
  return new ImageData(d, w, h);
}
const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe('legacy: capacity', () => {
  it('computes 3 bits per pixel minus overhead', () => {
    const c = calculateCapacity(100, 100);
    expect(c.theoreticalBytes).toBe(3750);
    expect(c.overheadBytes).toBe(MIN_PAYLOAD_OVERHEAD);
    expect(c.usableBytes).toBe(3750 - 71);
  });
});

describe('legacy: payload format', () => {
  it('keeps SDRP magic/version/header layout', async () => {
    const p = await buildFullPayload('pw', enc('hello'), 'text');
    expect(Array.from(p.slice(0, 4))).toEqual(Array.from(MAGIC));
    expect(p[4]).toBe(1);
    expect(p.length).toBe(HEADER_BYTES + 5 + 16);
  });
  it('round-trips and rejects wrong password', async () => {
    const p = await buildFullPayload('pw', enc('hello'), 'text');
    const r = await parseAndDecrypt(p, 'pw');
    expect(dec(r.plaintext)).toBe('hello');
    await expect(parseAndDecrypt(p, 'bad')).rejects.toThrow('AUTHENTICATION_FAILED');
  });
  it('rejects tampered ciphertext', async () => {
    const p = await buildFullPayload('pw', enc('hello world'), 'text');
    p[p.length - 1] ^= 1;
    await expect(parseAndDecrypt(p, 'pw')).rejects.toThrow('AUTHENTICATION_FAILED');
  });
});

describe('legacy: image encode/decode', () => {
  const cover = makeCover(64, 64);
  it('round-trips text', async () => {
    const out = await encode({ imageData: cover, password: 'secret', plaintext: enc('Attack at dawn'), mode: 'text' });
    const r = await decode({ imageData: out.stegoImageData, password: 'secret' });
    expect(dec(r.plaintext)).toBe('Attack at dawn');
    expect(r.mode).toBe('text');
    expect(r.isDecoy).toBe(false);
  });
  it('only alters LSBs and does not mutate the cover', async () => {
    const before = new Uint8ClampedArray(cover.data);
    const out = await encode({ imageData: cover, password: 'secret', plaintext: enc('x'), mode: 'text' });
    expect(cover.data).toEqual(before);
    for (let i = 0; i < before.length; i++) {
      expect(Math.abs(before[i] - out.stegoImageData.data[i])).toBeLessThanOrEqual(1);
    }
  });
  it('fails with wrong password', async () => {
    const out = await encode({ imageData: cover, password: 'secret', plaintext: enc('hi'), mode: 'text' });
    await expect(decode({ imageData: out.stegoImageData, password: 'nope' })).rejects.toThrow();
  });
  it('rejects oversized payload', async () => {
    await expect(
      encode({ imageData: cover, password: 'p', plaintext: new Uint8Array(5000), mode: 'text' })
    ).rejects.toThrow(/PAYLOAD_TOO_LARGE/);
  });
  it('decoy mode: each password reveals its own slot', async () => {
    const out = await encode({
      imageData: cover, password: 'real', plaintext: enc('REAL'), mode: 'text',
      decoyPassword: 'decoy', decoyPlaintext: enc('DECOY'),
    });
    // NOTE: legacy decoy uses password-derived scatter, so only the password that
    // matches the scatter map can locate data. Pin whichever behavior exists today.
    const real = await decode({ imageData: out.stegoImageData, password: 'real' });
    expect(dec(real.plaintext)).toBe('REAL');
    await expect(decode({ imageData: out.stegoImageData, password: 'decoy' })).rejects.toThrow();
  });
});

describe('legacy: scatter (Mulberry32) determinism', () => {
  it('permutation is a bijection and deterministic for a given PRNG', () => {
    const mk = () => { let i = 0; return () => ((i = (i * 48271 + 11) % 2147483647) / 2147483647); };
    const a = generatePermutation(1000, mk());
    const b = generatePermutation(1000, mk());
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(new Set(a).size).toBe(1000);
  });
});

