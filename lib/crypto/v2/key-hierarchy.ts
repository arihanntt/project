import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { aeadDecrypt, aeadEncrypt } from './aead';
import { deriveArgon2id, hkdfExpandSha256, HKDF_LABEL_KEK, randomBytesV2 } from './kdf';
import { generateX25519KeyPair } from './hpke';
import {
  AeadAlgorithm,
  DEFAULT_ARGON2ID_PARAMS,
  KEY_BYTES,
  NONCE_BYTES,
  SALT_BYTES_V2,
  type Argon2idParams,
} from './types';

export interface WrappedBlob {
  salt: Uint8Array;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
  kdfParams: Argon2idParams;
}

export interface KeyWrappedBlob {
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

export interface UserKeyHierarchyBundle {
  masterWrappedByPassphrase: WrappedBlob;
  masterWrappedByRecovery: WrappedBlob;
  recoveryKey: string; // printable, shown once
  x25519PublicKey: Uint8Array;
  x25519PrivateWrapped: KeyWrappedBlob;
  ed25519PublicKey: Uint8Array;
  ed25519PrivateWrapped: KeyWrappedBlob;
  // Experimental hybrid PQ (default OFF)
  mlkem768PublicKey?: Uint8Array;
  mlkem768PrivateWrapped?: KeyWrappedBlob;
}

export function formatPrintableRecoveryKey(raw: Uint8Array): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let chars = '';
  for (let i = 0; i < raw.length; i++) {
    chars += alphabet[raw[i] % alphabet.length];
  }
  return chars.match(/.{1,4}/g)?.join('-') ?? chars;
}

async function wrapMasterWithSecret(
  masterKey: Uint8Array,
  secret: string,
  kdfParams: Argon2idParams,
  aadLabel: string
): Promise<WrappedBlob> {
  const salt = randomBytesV2(SALT_BYTES_V2);
  const nonce = randomBytesV2(NONCE_BYTES);
  const base = await deriveArgon2id(secret, salt, kdfParams);
  const kek = hkdfExpandSha256(base, new Uint8Array(0), HKDF_LABEL_KEK);
  const ciphertext = await aeadEncrypt(
    AeadAlgorithm.Aes256Gcm,
    kek,
    nonce,
    masterKey,
    new TextEncoder().encode(aadLabel)
  );
  return { salt, nonce, ciphertext, kdfParams };
}

export async function unwrapMasterWithSecret(
  blob: WrappedBlob,
  secret: string,
  aadLabel: string
): Promise<Uint8Array> {
  const base = await deriveArgon2id(secret, blob.salt, blob.kdfParams);
  const kek = hkdfExpandSha256(base, new Uint8Array(0), HKDF_LABEL_KEK);
  return aeadDecrypt(
    AeadAlgorithm.Aes256Gcm,
    kek,
    blob.nonce,
    blob.ciphertext,
    new TextEncoder().encode(aadLabel)
  );
}

async function wrapWithMaster(
  masterKey: Uint8Array,
  secretKeyBytes: Uint8Array,
  aadLabel: string
): Promise<KeyWrappedBlob> {
  const nonce = randomBytesV2(NONCE_BYTES);
  const ciphertext = await aeadEncrypt(
    AeadAlgorithm.Aes256Gcm,
    masterKey,
    nonce,
    secretKeyBytes,
    new TextEncoder().encode(aadLabel)
  );
  return { nonce, ciphertext };
}

export async function unwrapWithMaster(
  masterKey: Uint8Array,
  blob: KeyWrappedBlob,
  aadLabel: string
): Promise<Uint8Array> {
  return aeadDecrypt(
    AeadAlgorithm.Aes256Gcm,
    masterKey,
    blob.nonce,
    blob.ciphertext,
    new TextEncoder().encode(aadLabel)
  );
}

export async function createUserKeyHierarchy(
  vaultPassphrase: string,
  opts?: { kdfParams?: Argon2idParams; enableExperimentalPq?: boolean }
): Promise<UserKeyHierarchyBundle> {
  const kdfParams = opts?.kdfParams ?? DEFAULT_ARGON2ID_PARAMS;
  const masterKey = randomBytesV2(KEY_BYTES);
  const recoveryKey = formatPrintableRecoveryKey(randomBytesV2(24));

  const [masterWrappedByPassphrase, masterWrappedByRecovery] = await Promise.all([
    wrapMasterWithSecret(masterKey, vaultPassphrase, kdfParams, 'master_by_passphrase'),
    wrapMasterWithSecret(masterKey, recoveryKey, kdfParams, 'master_by_recovery'),
  ]);

  const x25519Kp = generateX25519KeyPair();
  const edPriv = randomBytesV2(32);
  const edPub = ed25519.getPublicKey(edPriv);

  const [x25519PrivateWrapped, ed25519PrivateWrapped] = await Promise.all([
    wrapWithMaster(masterKey, x25519Kp.privateKey, 'x25519_private'),
    wrapWithMaster(masterKey, edPriv, 'ed25519_private'),
  ]);

  const bundle: UserKeyHierarchyBundle = {
    masterWrappedByPassphrase,
    masterWrappedByRecovery,
    recoveryKey,
    x25519PublicKey: x25519Kp.publicKey,
    x25519PrivateWrapped,
    ed25519PublicKey: edPub,
    ed25519PrivateWrapped,
  };

  if (opts?.enableExperimentalPq) {
    const pqKp = ml_kem768.keygen();
    bundle.mlkem768PublicKey = pqKp.publicKey;
    bundle.mlkem768PrivateWrapped = await wrapWithMaster(
      masterKey,
      pqKp.secretKey,
      'mlkem768_private'
    );
  }

  return bundle;
}

/** Password change re-wraps ONLY the Master Key; per-file DEKs remain untouched. */
export async function rewrapMasterKeyPassphrase(
  oldBlob: WrappedBlob,
  oldPassphrase: string,
  newPassphrase: string,
  newKdfParams?: Argon2idParams
): Promise<WrappedBlob> {
  const masterKey = await unwrapMasterWithSecret(oldBlob, oldPassphrase, 'master_by_passphrase');
  return wrapMasterWithSecret(
    masterKey,
    newPassphrase,
    newKdfParams ?? oldBlob.kdfParams,
    'master_by_passphrase'
  );
}

/**
 * Sender authentication: Ed25519 signature over SHA-256(ciphertext) || metadata.
 */
export function signCiphertextAndMetadata(
  ed25519PrivateKey: Uint8Array,
  ciphertext: Uint8Array,
  metadataBytes: Uint8Array
): Uint8Array {
  const ctHash = sha256(ciphertext);
  const msg = new Uint8Array(ctHash.length + metadataBytes.length);
  msg.set(ctHash, 0);
  msg.set(metadataBytes, ctHash.length);
  return ed25519.sign(msg, ed25519PrivateKey);
}

export function verifySenderSignature(
  ed25519PublicKey: Uint8Array,
  ciphertext: Uint8Array,
  metadataBytes: Uint8Array,
  signature: Uint8Array
): boolean {
  const ctHash = sha256(ciphertext);
  const msg = new Uint8Array(ctHash.length + metadataBytes.length);
  msg.set(ctHash, 0);
  msg.set(metadataBytes, ctHash.length);
  return ed25519.verify(signature, msg, ed25519PublicKey);
}

/**
 * EXPERIMENTAL Hybrid PQ KEM (ML-KEM-768 + X25519) with explicit SHA-256 combiner:
 *   ss = SHA256(ss_pq || ss_x25519 || ct_pq || pk_pq || ct_x25519 || pk_x25519 || "stealthdrop-hybrid-v1")
 */
function combineHybridSecret(
  ssPq: Uint8Array,
  ssX: Uint8Array,
  ctPq: Uint8Array,
  pkPq: Uint8Array,
  ctX: Uint8Array,
  pkX: Uint8Array
): Uint8Array {
  const label = new TextEncoder().encode('stealthdrop-hybrid-v1');
  const buf = new Uint8Array(
    ssPq.length + ssX.length + ctPq.length + pkPq.length + ctX.length + pkX.length + label.length
  );
  let o = 0;
  for (const part of [ssPq, ssX, ctPq, pkPq, ctX, pkX, label]) {
    buf.set(part, o);
    o += part.length;
  }
  return sha256(buf);
}

export function hybridPqEncapsulate(
  recipientMlkemPub: Uint8Array,
  recipientX25519Pub: Uint8Array
): { sharedSecret: Uint8Array; ctPq: Uint8Array; ctX25519: Uint8Array } {
  const pq = ml_kem768.encapsulate(recipientMlkemPub);
  const eph = generateX25519KeyPair();
  const ssX = x25519.getSharedSecret(eph.privateKey, recipientX25519Pub);
  const sharedSecret = combineHybridSecret(
    pq.sharedSecret,
    ssX,
    pq.cipherText,
    recipientMlkemPub,
    eph.publicKey,
    recipientX25519Pub
  );
  return { sharedSecret, ctPq: pq.cipherText, ctX25519: eph.publicKey };
}

export function hybridPqDecapsulate(
  recipientMlkemPriv: Uint8Array,
  recipientMlkemPub: Uint8Array,
  recipientX25519Priv: Uint8Array,
  recipientX25519Pub: Uint8Array,
  ctPq: Uint8Array,
  ctX25519: Uint8Array
): Uint8Array {
  const ssPq = ml_kem768.decapsulate(ctPq, recipientMlkemPriv);
  const ssX = x25519.getSharedSecret(recipientX25519Priv, ctX25519);
  return combineHybridSecret(
    ssPq,
    ssX,
    ctPq,
    recipientMlkemPub,
    ctX25519,
    recipientX25519Pub
  );
}
