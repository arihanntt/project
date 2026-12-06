import {
  Aes256Gcm,
  CipherSuite,
  DhkemX25519HkdfSha256,
  HkdfSha256,
} from '@hpke/core';
import { x25519 } from '@noble/curves/ed25519.js';
import { randomBytesV2 } from './kdf';

const suite = new CipherSuite({
  kem: new DhkemX25519HkdfSha256(),
  kdf: new HkdfSha256(),
  aead: new Aes256Gcm(),
});

function toBuf(arr: Uint8Array): ArrayBuffer {
  return arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength) as ArrayBuffer;
}

export function generateX25519KeyPair(): {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
} {
  const privateKey = randomBytesV2(32);
  const publicKey = x25519.getPublicKey(privateKey);
  return { publicKey, privateKey };
}

export interface HpkeEnvelope {
  enc: Uint8Array;        // 32-byte encapsulated key
  ciphertext: Uint8Array; // wrapped DEK + GCM tag
}

/**
 * Wraps a per-file 256-bit DEK to a recipient's X25519 public key using RFC 9180 HPKE.
 */
export async function hpkeWrapDek(
  recipientX25519Pub: Uint8Array,
  dek: Uint8Array,
  aad?: Uint8Array
): Promise<HpkeEnvelope> {
  const recipientKey = await suite.kem.deserializePublicKey(toBuf(recipientX25519Pub));
  const sender = await suite.createSenderContext({
    recipientPublicKey: recipientKey,
    info: new TextEncoder().encode('stealthdrop-hpke-dek-v1').buffer,
  });
  const ct = await sender.seal(toBuf(dek), aad ? toBuf(aad) : undefined);
  return {
    enc: new Uint8Array(sender.enc),
    ciphertext: new Uint8Array(ct),
  };
}

/**
 * Unwraps a per-file DEK using the recipient's X25519 private key.
 */
export async function hpkeUnwrapDek(
  recipientX25519Priv: Uint8Array,
  envelope: HpkeEnvelope,
  aad?: Uint8Array
): Promise<Uint8Array> {
  const recipientKey = await suite.kem.deserializePrivateKey(toBuf(recipientX25519Priv));
  const recipient = await suite.createRecipientContext({
    recipientKey,
    enc: toBuf(envelope.enc),
    info: new TextEncoder().encode('stealthdrop-hpke-dek-v1').buffer,
  });
  const pt = await recipient.open(
    toBuf(envelope.ciphertext),
    aad ? toBuf(aad) : undefined
  );
  return new Uint8Array(pt);
}
