import {
  openContainerV2,
  openStegoEnvelope,
  sealContainerV2,
  sealStegoEnvelope,
} from '@/lib/crypto/v2/container';
import {
  deriveArgon2id,
  deriveLayerKeys,
  hkdfExpandSha256,
  HKDF_LABEL_PLACEMENT,
  randomBytesV2,
} from '@/lib/crypto/v2/kdf';
import {
  AeadAlgorithm,
  DEFAULT_ARGON2ID_PARAMS,
  SALT_BYTES_V2,
  type Argon2idParams,
  type LayerPasswords,
} from '@/lib/crypto/v2/types';
import { rsDecode, rsEncode, type EccLevel } from './ecc';

const PLACEMENT_DOMAIN_SALT = new Uint8Array(32).fill(0x53); // domain salt for Argon2id placement derivation

export interface PreparedStegoBlob {
  blob: Uint8Array;       // [4-byte masked len][32-byte salt][ecc(envelope)]
  placementKey: Uint8Array;
}

function xorLengthMask(len: number, placementKey: Uint8Array): Uint8Array {
  const mask = hkdfExpandSha256(placementKey, new Uint8Array(0), 'stealthdrop-v2-len-mask', 4);
  return new Uint8Array([
    ((len >>> 24) & 0xff) ^ mask[0],
    ((len >>> 16) & 0xff) ^ mask[1],
    ((len >>> 8) & 0xff) ^ mask[2],
    (len & 0xff) ^ mask[3],
  ]);
}

export function unmaskLength(masked4: Uint8Array, placementKey: Uint8Array): number {
  const mask = hkdfExpandSha256(placementKey, new Uint8Array(0), 'stealthdrop-v2-len-mask', 4);
  return (
    (((masked4[0] ^ mask[0]) << 24) |
      ((masked4[1] ^ mask[1]) << 16) |
      ((masked4[2] ^ mask[2]) << 8) |
      (masked4[3] ^ mask[3])) >>>
    0
  );
}

export async function deriveStegoPlacementKey(
  passwords: string | LayerPasswords,
  kdfParams: Argon2idParams = DEFAULT_ARGON2ID_PARAMS
): Promise<Uint8Array> {
  const pw = typeof passwords === 'string' ? passwords : passwords.placement ?? passwords.encryption;
  const base = await deriveArgon2id(pw, PLACEMENT_DOMAIN_SALT, kdfParams);
  return hkdfExpandSha256(base, new Uint8Array(0), HKDF_LABEL_PLACEMENT);
}

/**
 * Universal Stego Pipeline:
 *   plaintext -> compress -> v2 AEAD container -> opaque ChaCha20-Poly1305 envelope
 *   -> Reed-Solomon ECC -> [4-byte masked length][32-byte random salt][body]
 *
 * Produces zero plaintext magic bytes or fixed headers.
 */
export async function prepareStegoPayload(
  plaintext: Uint8Array,
  opts: {
    passwords: string | LayerPasswords;
    alg?: AeadAlgorithm;
    ecc?: EccLevel;
    kdfParams?: Argon2idParams;
  }
): Promise<PreparedStegoBlob> {
  const kdfParams = opts.kdfParams ?? DEFAULT_ARGON2ID_PARAMS;
  const ecc = opts.ecc ?? 'low';
  const salt = randomBytesV2(SALT_BYTES_V2);

  const [placementKey, layerKeys] = await Promise.all([
    deriveStegoPlacementKey(opts.passwords, kdfParams),
    deriveLayerKeys(opts.passwords, salt, kdfParams),
  ]);

  const { container } = await sealContainerV2(plaintext, {
    alg: opts.alg ?? AeadAlgorithm.Aes256Gcm,
    compress: true,
    dek: layerKeys.encryptionKey,
    kdfParams,
  });

  const envelope = await sealStegoEnvelope(layerKeys.headerKey, container);
  const eccBody = rsEncode(envelope, ecc);

  const totalBodyLen = SALT_BYTES_V2 + eccBody.length;
  const maskedLen = xorLengthMask(totalBodyLen, placementKey);

  const blob = new Uint8Array(4 + totalBodyLen);
  blob.set(maskedLen, 0);
  blob.set(salt, 4);
  blob.set(eccBody, 4 + SALT_BYTES_V2);

  return { blob, placementKey };
}

export async function recoverStegoPayload(
  extractedBody: Uint8Array, // [32-byte salt][ecc(envelope)]
  opts: {
    passwords: string | LayerPasswords;
    ecc?: EccLevel;
    kdfParams?: Argon2idParams;
  }
): Promise<Uint8Array> {
  if (extractedBody.length < SALT_BYTES_V2 + 28) {
    throw new Error('STEGO_PAYLOAD_TOO_SHORT');
  }
  const kdfParams = opts.kdfParams ?? DEFAULT_ARGON2ID_PARAMS;
  const ecc = opts.ecc ?? 'low';
  const salt = extractedBody.subarray(0, SALT_BYTES_V2);
  const eccBody = extractedBody.subarray(SALT_BYTES_V2);

  const layerKeys = await deriveLayerKeys(opts.passwords, salt, kdfParams);
  const envelope = rsDecode(eccBody, ecc);
  const container = await openStegoEnvelope(layerKeys.headerKey, envelope);
  const { plaintext } = await openContainerV2(container, {
    dek: layerKeys.encryptionKey,
  });
  return plaintext;
}
