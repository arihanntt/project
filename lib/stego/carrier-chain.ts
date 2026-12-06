import { openContainerV2, sealContainerV2 } from '@/lib/crypto/v2/container';
import { randomBytesV2 } from '@/lib/crypto/v2/kdf';
import { AeadAlgorithm, type LayerPasswords } from '@/lib/crypto/v2/types';
import { getTechnique } from './registry';
import type { StegoCover, StegoEmbedOptions, StegoExtractOptions } from './types';

export interface ChainCarrierInput {
  techniqueId: string;
  cover: StegoCover;
}

export interface ChainShareHeader {
  chainId: Uint8Array; // 16 bytes
  partIndex: number;
  totalDataParts: number;
  hasParity: boolean;
  totalCipherLen: number;
}

const CHAIN_HEADER_BYTES = 25;

function encodeShard(hdr: ChainShareHeader, shard: Uint8Array): Uint8Array {
  const out = new Uint8Array(CHAIN_HEADER_BYTES + shard.length);
  const view = new DataView(out.buffer);
  out.set(hdr.chainId, 0);
  view.setUint16(16, hdr.partIndex, false);
  view.setUint16(18, hdr.totalDataParts, false);
  out[20] = hdr.hasParity ? 1 : 0;
  view.setUint32(21, hdr.totalCipherLen, false);
  out.set(shard, CHAIN_HEADER_BYTES);
  return out;
}

function decodeShard(bytes: Uint8Array): { hdr: ChainShareHeader; shard: Uint8Array } {
  if (bytes.length < CHAIN_HEADER_BYTES) throw new Error('CHAIN_SHARD_TOO_SHORT');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    hdr: {
      chainId: bytes.slice(0, 16),
      partIndex: view.getUint16(16, false),
      totalDataParts: view.getUint16(18, false),
      hasParity: bytes[20] === 1,
      totalCipherLen: view.getUint32(21, false),
    },
    shard: bytes.subarray(CHAIN_HEADER_BYTES),
  };
}

/**
 * Splits one encrypted payload across N carriers (or N data + 1 parity carrier
 * when `enableParity` is true, tolerating any 1 missing carrier).
 */
export async function embedCarrierChain(
  carriers: ChainCarrierInput[],
  plaintext: Uint8Array,
  opts: StegoEmbedOptions & { enableParity?: boolean }
): Promise<Array<{ techniqueId: string; stego: StegoCover }>> {
  const enableParity = Boolean(opts.enableParity);
  const minCarriers = enableParity ? 3 : 2;
  if (carriers.length < minCarriers) {
    throw new Error(`CARRIER_CHAIN_MIN:${minCarriers}`);
  }

  const totalDataParts = enableParity ? carriers.length - 1 : carriers.length;
  const passwordStr =
    typeof opts.passwords === 'string' ? opts.passwords : opts.passwords.encryption;

  const { container } = await sealContainerV2(plaintext, {
    alg: opts.alg ?? AeadAlgorithm.Aes256Gcm,
    compress: true,
    password: passwordStr,
  });

  const shardLen = Math.ceil(container.length / totalDataParts);
  const chainId = randomBytesV2(16);
  const dataShards: Uint8Array[] = [];

  for (let i = 0; i < totalDataParts; i++) {
    const shard = new Uint8Array(shardLen);
    const start = i * shardLen;
    if (start < container.length) {
      shard.set(container.subarray(start, Math.min(container.length, start + shardLen)), 0);
    }
    dataShards.push(shard);
  }

  const allShards = [...dataShards];
  if (enableParity) {
    const parity = new Uint8Array(shardLen);
    for (const s of dataShards) {
      for (let b = 0; b < shardLen; b++) parity[b] ^= s[b];
    }
    allShards.push(parity);
  }

  const results: Array<{ techniqueId: string; stego: StegoCover }> = [];
  for (let i = 0; i < carriers.length; i++) {
    const tech = getTechnique(carriers[i].techniqueId);
    const framed = encodeShard(
      {
        chainId,
        partIndex: i,
        totalDataParts,
        hasParity: enableParity,
        totalCipherLen: container.length,
      },
      allShards[i]
    );
    const { stego } = await tech.embed(carriers[i].cover, framed, opts);
    results.push({ techniqueId: tech.id, stego });
  }

  return results;
}

/**
 * Reassembles and decrypts a carrier chain. If parity is enabled and 1 carrier
 * is missing, reconstructs the missing shard via XOR before decrypting.
 */
export async function extractCarrierChain(
  carriers: ChainCarrierInput[],
  opts: StegoExtractOptions
): Promise<Uint8Array> {
  if (carriers.length === 0) throw new Error('EMPTY_CARRIER_CHAIN');

  const parsed: Array<{ hdr: ChainShareHeader; shard: Uint8Array }> = [];
  for (const c of carriers) {
    const tech = getTechnique(c.techniqueId);
    const raw = await tech.extract(c.cover, opts);
    parsed.push(decodeShard(raw));
  }

  const ref = parsed[0].hdr;
  const totalExpected = ref.hasParity ? ref.totalDataParts + 1 : ref.totalDataParts;
  const shardMap = new Map<number, Uint8Array>();

  for (const item of parsed) {
    if (!item.hdr.chainId.every((b, idx) => b === ref.chainId[idx])) {
      throw new Error('CHAIN_ID_MISMATCH');
    }
    shardMap.set(item.hdr.partIndex, item.shard);
  }

  if (shardMap.size < ref.totalDataParts) {
    throw new Error(`CHAIN_INSUFFICIENT_CARRIERS:${shardMap.size}:${ref.totalDataParts}`);
  }

  const shardLen = parsed[0].shard.length;
  // Reconstruct any 1 missing data shard if parity shard is present
  for (let i = 0; i < ref.totalDataParts; i++) {
    if (!shardMap.has(i)) {
      if (!ref.hasParity || !shardMap.has(ref.totalDataParts)) {
        throw new Error(`CHAIN_MISSING_PART:${i}`);
      }
      const recovered = new Uint8Array(shardLen);
      for (let idx = 0; idx < totalExpected; idx++) {
        if (idx === i) continue;
        const other = shardMap.get(idx);
        if (!other) throw new Error('CHAIN_TOO_MANY_MISSING');
        for (let b = 0; b < shardLen; b++) recovered[b] ^= other[b];
      }
      shardMap.set(i, recovered);
    }
  }

  const reassembled = new Uint8Array(ref.totalCipherLen);
  let pos = 0;
  for (let i = 0; i < ref.totalDataParts; i++) {
    const s = shardMap.get(i)!;
    const take = Math.min(s.length, ref.totalCipherLen - pos);
    reassembled.set(s.subarray(0, take), pos);
    pos += take;
  }

  const passwordStr =
    typeof opts.passwords === 'string'
      ? opts.passwords
      : (opts.passwords as LayerPasswords).encryption;
  const { plaintext } = await openContainerV2(reassembled, { password: passwordStr });
  return plaintext;
}
