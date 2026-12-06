import { chacha20 } from '@noble/ciphers/chacha.js';
import { KEY_BYTES, NONCE_BYTES } from './types';

/**
 * Cryptographically secure PRNG backed by ChaCha20 keystream.
 * Buffers 4 KiB blocks for fast rejection-sampled Fisher-Yates shuffles.
 */
export class ChaCha20Csprng {
  private key: Uint8Array;
  private counter = 0;
  private buffer = new Uint8Array(0);
  private offset = 0;

  constructor(key: Uint8Array) {
    if (key.length !== KEY_BYTES) {
      throw new Error('INVALID_CSPRNG_KEY_LENGTH');
    }
    this.key = new Uint8Array(key);
  }

  private refill(): void {
    const blockBytes = 4096;
    const zeros = new Uint8Array(blockBytes);
    const nonce = new Uint8Array(NONCE_BYTES);
    // Domain-separated block counter in nonce[0..3] (big-endian)
    nonce[0] = (this.counter >>> 24) & 0xff;
    nonce[1] = (this.counter >>> 16) & 0xff;
    nonce[2] = (this.counter >>> 8) & 0xff;
    nonce[3] = this.counter & 0xff;
    this.counter++;
    this.buffer = chacha20(this.key, nonce, zeros);
    this.offset = 0;
  }

  nextUint32(): number {
    if (this.offset + 4 > this.buffer.length) {
      this.refill();
    }
    const b = this.buffer;
    const o = this.offset;
    this.offset += 4;
    return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  }

  /**
   * Unbiased uniform integer in [0, upperBound) via rejection sampling.
   * Eliminates modulo bias completely.
   */
  nextIntBelow(upperBound: number): number {
    if (upperBound <= 1) return 0;
    const range = 0x100000000;
    const limit = range - (range % upperBound);
    while (true) {
      const r = this.nextUint32();
      if (r < limit) return r % upperBound;
    }
  }
}

/**
 * Generates `take` unique channel indices from [0, totalSlots) using
 * sparse Fisher-Yates with ChaCha20 + rejection sampling.
 * O(take) memory and time — never allocates an array of size `totalSlots`.
 */
export function buildKeyedPlacement(
  placementKey: Uint8Array,
  totalSlots: number,
  take: number
): Uint32Array {
  if (take > totalSlots) {
    throw new Error(`CAPACITY_EXCEEDED: need ${take} slots, have ${totalSlots}`);
  }
  if (take <= 0) return new Uint32Array(0);

  const rng = new ChaCha20Csprng(placementKey);
  const swapped = new Map<number, number>();
  const result = new Uint32Array(take);

  for (let i = 0; i < take; i++) {
    const remaining = totalSlots - i;
    const j = i + rng.nextIntBelow(remaining);
    const valI = swapped.get(i) ?? i;
    const valJ = swapped.get(j) ?? j;
    swapped.set(j, valI);
    result[i] = valJ;
  }

  return result;
}
