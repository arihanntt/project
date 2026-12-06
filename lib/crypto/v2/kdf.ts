import { argon2id } from 'hash-wasm';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  DEFAULT_ARGON2ID_PARAMS,
  KEY_BYTES,
  type Argon2idParams,
  type LayerPasswords,
} from './types';

export const HKDF_LABEL_ENCRYPTION = 'stealthdrop-v2-encryption';
export const HKDF_LABEL_PLACEMENT = 'stealthdrop-v2-placement';
export const HKDF_LABEL_HEADER = 'stealthdrop-v2-header';
export const HKDF_LABEL_KEK = 'stealthdrop-v2-kek';

export function randomBytesV2(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  return buf;
}

export async function deriveArgon2id(
  password: string,
  salt: Uint8Array,
  params: Argon2idParams = DEFAULT_ARGON2ID_PARAMS
): Promise<Uint8Array> {
  if (salt.length < 16) {
    throw new Error('ARGON2ID_SALT_TOO_SHORT');
  }
  const derived = await argon2id({
    password: new TextEncoder().encode(password),
    salt,
    parallelism: params.parallelism,
    iterations: params.iterations,
    memorySize: params.memoryKiB,
    hashLength: params.hashLength,
    outputType: 'binary',
  });
  return new Uint8Array(derived);
}

export function hkdfExpandSha256(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: string,
  length = KEY_BYTES
): Uint8Array {
  return hkdf(sha256, ikm, salt, new TextEncoder().encode(info), length);
}

/**
 * Derives three cryptographically independent 256-bit keys for:
 *  - encryptionKey (payload AEAD)
 *  - placementKey (ChaCha20 Fisher-Yates carrier placement)
 *  - headerKey (stego header encryption, hiding magic/metadata)
 *
 * If separate layer passwords are supplied, each is stretched independently;
 * if only `encryption` is supplied, HKDF domain-separates all three from one
 * Argon2id derivation.
 */
export async function deriveLayerKeys(
  passwords: string | LayerPasswords,
  salt: Uint8Array,
  params: Argon2idParams = DEFAULT_ARGON2ID_PARAMS
): Promise<{
  encryptionKey: Uint8Array;
  placementKey: Uint8Array;
  headerKey: Uint8Array;
}> {
  const p: LayerPasswords =
    typeof passwords === 'string' ? { encryption: passwords } : passwords;

  const baseEnc = await deriveArgon2id(p.encryption, salt, params);
  const encryptionKey = hkdfExpandSha256(baseEnc, new Uint8Array(0), HKDF_LABEL_ENCRYPTION);

  const basePlace = p.placement
    ? await deriveArgon2id(p.placement, salt, params)
    : baseEnc;
  const placementKey = hkdfExpandSha256(basePlace, new Uint8Array(0), HKDF_LABEL_PLACEMENT);

  const baseHdr = p.header
    ? await deriveArgon2id(p.header, salt, params)
    : baseEnc;
  const headerKey = hkdfExpandSha256(baseHdr, new Uint8Array(0), HKDF_LABEL_HEADER);

  return { encryptionKey, placementKey, headerKey };
}
