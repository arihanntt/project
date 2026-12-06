import { deflateSync, inflateSync } from 'fflate';
import { aeadDecrypt, aeadEncrypt, expectedNonceBytes } from './aead';
import { deriveArgon2id, hkdfExpandSha256, HKDF_LABEL_ENCRYPTION, randomBytesV2 } from './kdf';
import {
  AeadAlgorithm,
  CompressionAlgorithm,
  CONTAINER_MAGIC_V2,
  CONTAINER_VERSION_V2,
  DEFAULT_ARGON2ID_PARAMS,
  DEFAULT_CHUNK_SIZE,
  KEY_BYTES,
  KdfAlgorithm,
  NONCE_BYTES,
  SALT_BYTES_V2,
  type Argon2idParams,
} from './types';

// Header layout (88 bytes total):
// [4]  magic ("SDR2")
// [1]  version (2)
// [1]  algId (1=AES-256-GCM, 2=ChaCha20-Poly1305)
// [1]  kdfId (1=Argon2id, 2=RawDek)
// [1]  compression (0=none, 1=deflate)
// [16] fileId
// [4]  chunkSize (u32 BE)
// [4]  kdfMemoryKiB (u32 BE)
// [4]  kdfIterations (u32 BE)
// [4]  kdfParallelism (u32 BE)
// [32] salt
// [12] baseNonce
// [4]  chunkCount (u32 BE)
export const CONTAINER_HEADER_BYTES_V2 = 88;
const MAX_DECOMPRESSED_BYTES = 128 * 1024 * 1024; // 128 MiB decompression-bomb cap

function writeU32BE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function readU32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

export function deriveChunkNonce(
  baseNonce: Uint8Array,
  chunkIndex: number,
  targetLength = baseNonce.length
): Uint8Array {
  const nonce = new Uint8Array(targetLength);
  nonce.set(baseNonce.subarray(0, Math.min(baseNonce.length, targetLength)), 0);
  const idxBytes = new Uint8Array(4);
  writeU32BE(idxBytes, 0, chunkIndex);
  for (let i = 0; i < 4; i++) {
    nonce[targetLength - 4 + i] ^= idxBytes[i];
  }
  return nonce;
}

function buildChunkAad(
  headerBytes: Uint8Array,
  chunkIndex: number,
  isFinal: boolean
): Uint8Array {
  const aad = new Uint8Array(headerBytes.length + 5);
  aad.set(headerBytes, 0);
  writeU32BE(aad, headerBytes.length, chunkIndex);
  aad[headerBytes.length + 4] = isFinal ? 1 : 0;
  return aad;
}

export interface SealContainerOptions {
  alg?: AeadAlgorithm;
  compress?: boolean;
  chunkSize?: number;
  fileId?: Uint8Array;
  kdfParams?: Argon2idParams;
  // Supply either password (Argon2id) OR raw 32-byte dek (RawDek)
  password?: string;
  dek?: Uint8Array;
}

export interface ParsedContainerHeader {
  version: number;
  alg: AeadAlgorithm;
  kdf: KdfAlgorithm;
  compression: CompressionAlgorithm;
  fileId: Uint8Array;
  chunkSize: number;
  kdfParams: Argon2idParams;
  salt: Uint8Array;
  baseNonce: Uint8Array;
  chunkCount: number;
}

export async function sealContainerV2(
  plaintext: Uint8Array,
  opts: SealContainerOptions
): Promise<{ container: Uint8Array; header: ParsedContainerHeader }> {
  const alg = opts.alg ?? AeadAlgorithm.Aes256Gcm;
  const compress = opts.compress ?? true;
  const chunkSize = opts.chunkSize ?? DEFAULT_CHUNK_SIZE;
  if (chunkSize < 1024) throw new Error('INVALID_CHUNK_SIZE');

  const fileId = opts.fileId ?? randomBytesV2(16);
  if (fileId.length !== 16) throw new Error('INVALID_FILE_ID');

  const kdfParams = opts.kdfParams ?? DEFAULT_ARGON2ID_PARAMS;
  const salt = randomBytesV2(SALT_BYTES_V2);
  const baseNonce = randomBytesV2(NONCE_BYTES);

  let kdfId: KdfAlgorithm;
  let key: Uint8Array;
  if (opts.dek) {
    if (opts.dek.length !== KEY_BYTES) throw new Error('INVALID_DEK_LENGTH');
    kdfId = KdfAlgorithm.RawDek;
    key = opts.dek;
  } else if (opts.password !== undefined) {
    kdfId = KdfAlgorithm.Argon2id;
    const base = await deriveArgon2id(opts.password, salt, kdfParams);
    key = hkdfExpandSha256(base, new Uint8Array(0), HKDF_LABEL_ENCRYPTION);
  } else {
    throw new Error('MISSING_KEY_OR_PASSWORD');
  }

  // Compress BEFORE encrypt
  const body = compress ? deflateSync(plaintext) : plaintext;
  const compression = compress ? CompressionAlgorithm.Deflate : CompressionAlgorithm.None;

  const chunkCount = Math.max(1, Math.ceil(body.length / chunkSize));
  const headerBytes = new Uint8Array(CONTAINER_HEADER_BYTES_V2);
  let o = 0;
  headerBytes.set(CONTAINER_MAGIC_V2, o); o += 4;
  headerBytes[o++] = CONTAINER_VERSION_V2;
  headerBytes[o++] = alg;
  headerBytes[o++] = kdfId;
  headerBytes[o++] = compression;
  headerBytes.set(fileId, o); o += 16;
  writeU32BE(headerBytes, o, chunkSize); o += 4;
  writeU32BE(headerBytes, o, kdfParams.memoryKiB); o += 4;
  writeU32BE(headerBytes, o, kdfParams.iterations); o += 4;
  writeU32BE(headerBytes, o, kdfParams.parallelism); o += 4;
  headerBytes.set(salt, o); o += SALT_BYTES_V2;
  headerBytes.set(baseNonce, o); o += NONCE_BYTES;
  writeU32BE(headerBytes, o, chunkCount);

  const encryptedChunks: Uint8Array[] = [];
  let totalChunkBytes = 0;

  for (let i = 0; i < chunkCount; i++) {
    const start = i * chunkSize;
    const end = Math.min(body.length, start + chunkSize);
    const slice = body.subarray(start, end);
    const isFinal = i === chunkCount - 1;
    const nonce = deriveChunkNonce(baseNonce, i, expectedNonceBytes(alg));
    const aad = buildChunkAad(headerBytes, i, isFinal);
    const ct = await aeadEncrypt(alg, key, nonce, slice, aad);

    const frame = new Uint8Array(4 + ct.length);
    writeU32BE(frame, 0, ct.length);
    frame.set(ct, 4);
    encryptedChunks.push(frame);
    totalChunkBytes += frame.length;
  }

  const container = new Uint8Array(CONTAINER_HEADER_BYTES_V2 + totalChunkBytes);
  container.set(headerBytes, 0);
  let pos = CONTAINER_HEADER_BYTES_V2;
  for (const frame of encryptedChunks) {
    container.set(frame, pos);
    pos += frame.length;
  }

  return {
    container,
    header: parseContainerHeaderV2(headerBytes),
  };
}

export function parseContainerHeaderV2(buf: Uint8Array): ParsedContainerHeader {
  if (buf.length < CONTAINER_HEADER_BYTES_V2) {
    throw new Error('CONTAINER_TOO_SHORT');
  }
  for (let i = 0; i < 4; i++) {
    if (buf[i] !== CONTAINER_MAGIC_V2[i]) {
      throw new Error('INVALID_CONTAINER_MAGIC');
    }
  }
  const version = buf[4];
  if (version !== CONTAINER_VERSION_V2) {
    throw new Error(`UNSUPPORTED_CONTAINER_VERSION:${version}`);
  }
  const alg = buf[5] as AeadAlgorithm;
  const kdf = buf[6] as KdfAlgorithm;
  const compression = buf[7] as CompressionAlgorithm;
  const fileId = buf.slice(8, 24);
  const chunkSize = readU32BE(buf, 24);
  const memoryKiB = readU32BE(buf, 28);
  const iterations = readU32BE(buf, 32);
  const parallelism = readU32BE(buf, 36);
  const salt = buf.slice(40, 72);
  const baseNonce = buf.slice(72, 84);
  const chunkCount = readU32BE(buf, 84);

  if (chunkCount === 0 || chunkSize < 1024) {
    throw new Error('INVALID_CONTAINER_HEADER');
  }

  return {
    version,
    alg,
    kdf,
    compression,
    fileId,
    chunkSize,
    kdfParams: { memoryKiB, iterations, parallelism, hashLength: KEY_BYTES },
    salt,
    baseNonce,
    chunkCount,
  };
}

export async function openContainerV2(
  container: Uint8Array,
  creds: { password?: string; dek?: Uint8Array; maxDecompressedBytes?: number }
): Promise<{ plaintext: Uint8Array; header: ParsedContainerHeader }> {
  const header = parseContainerHeaderV2(container);
  const headerBytes = container.subarray(0, CONTAINER_HEADER_BYTES_V2);

  let key: Uint8Array;
  if (header.kdf === KdfAlgorithm.RawDek) {
    if (!creds.dek || creds.dek.length !== KEY_BYTES) {
      throw new Error('MISSING_DEK');
    }
    key = creds.dek;
  } else if (header.kdf === KdfAlgorithm.Argon2id) {
    if (creds.password === undefined) throw new Error('MISSING_PASSWORD');
    const base = await deriveArgon2id(creds.password, header.salt, header.kdfParams);
    key = hkdfExpandSha256(base, new Uint8Array(0), HKDF_LABEL_ENCRYPTION);
  } else {
    throw new Error(`UNSUPPORTED_KDF:${header.kdf}`);
  }

  const plainChunks: Uint8Array[] = [];
  let totalPlainLen = 0;
  let pos = CONTAINER_HEADER_BYTES_V2;

  for (let i = 0; i < header.chunkCount; i++) {
    if (pos + 4 > container.length) {
      throw new Error('CONTAINER_TRUNCATED');
    }
    const ctLen = readU32BE(container, pos);
    pos += 4;
    if (ctLen < 16 || pos + ctLen > container.length) {
      throw new Error('CONTAINER_CHUNK_CORRUPT');
    }
    const ct = container.subarray(pos, pos + ctLen);
    pos += ctLen;

    const isFinal = i === header.chunkCount - 1;
    const nonce = deriveChunkNonce(header.baseNonce, i, expectedNonceBytes(header.alg));
    const aad = buildChunkAad(headerBytes, i, isFinal);
    const pt = await aeadDecrypt(header.alg, key, nonce, ct, aad);
    plainChunks.push(pt);
    totalPlainLen += pt.length;
  }

  if (pos !== container.length) {
    throw new Error('CONTAINER_TRAILING_BYTES');
  }

  const combined = new Uint8Array(totalPlainLen);
  let outPos = 0;
  for (const chunk of plainChunks) {
    combined.set(chunk, outPos);
    outPos += chunk.length;
  }

  const maxOut = creds.maxDecompressedBytes ?? MAX_DECOMPRESSED_BYTES;
  let plaintext: Uint8Array;
  if (header.compression === CompressionAlgorithm.Deflate) {
    plaintext = inflateSync(combined);
    if (plaintext.length > maxOut) {
      throw new Error('DECOMPRESSION_LIMIT_EXCEEDED');
    }
  } else if (header.compression === CompressionAlgorithm.None) {
    plaintext = combined;
  } else {
    throw new Error(`UNSUPPORTED_COMPRESSION:${header.compression}`);
  }

  return { plaintext, header };
}

/**
 * Wraps a sealed container inside an opaque ChaCha20-Poly1305 envelope for
 * steganography carriers so NO plaintext magic bytes ("SDR2") exist in the carrier.
 */
export async function sealStegoEnvelope(
  headerKey: Uint8Array,
  containerBytes: Uint8Array
): Promise<Uint8Array> {
  const nonce = randomBytesV2(NONCE_BYTES);
  const ct = await aeadEncrypt(AeadAlgorithm.ChaCha20Poly1305, headerKey, nonce, containerBytes);
  const out = new Uint8Array(NONCE_BYTES + ct.length);
  out.set(nonce, 0);
  out.set(ct, NONCE_BYTES);
  return out;
}

export async function openStegoEnvelope(
  headerKey: Uint8Array,
  envelopeBytes: Uint8Array
): Promise<Uint8Array> {
  if (envelopeBytes.length < NONCE_BYTES + 16) {
    throw new Error('STEGO_ENVELOPE_TOO_SHORT');
  }
  const nonce = envelopeBytes.subarray(0, NONCE_BYTES);
  const ct = envelopeBytes.subarray(NONCE_BYTES);
  return aeadDecrypt(AeadAlgorithm.ChaCha20Poly1305, headerKey, nonce, ct);
}
