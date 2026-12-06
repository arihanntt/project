import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { AeadAlgorithm, KEY_BYTES, NONCE_BYTES } from './types';

function toBuf(arr: Uint8Array): ArrayBuffer {
  return arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength) as ArrayBuffer;
}

function assertKeyNonce(key: Uint8Array, nonce: Uint8Array): void {
  if (key.length !== KEY_BYTES) throw new Error('INVALID_AEAD_KEY_LENGTH');
  if (nonce.length !== NONCE_BYTES) throw new Error('INVALID_AEAD_NONCE_LENGTH');
}

export async function aeadEncrypt(
  alg: AeadAlgorithm,
  key: Uint8Array,
  nonce: Uint8Array,
  plaintext: Uint8Array,
  aad?: Uint8Array
): Promise<Uint8Array> {
  assertKeyNonce(key, nonce);

  if (alg === AeadAlgorithm.ChaCha20Poly1305) {
    const cipher = chacha20poly1305(key, nonce, aad);
    return cipher.encrypt(plaintext);
  }

  if (alg === AeadAlgorithm.Aes256Gcm) {
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      toBuf(key),
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
    const params: AesGcmParams = aad
      ? { name: 'AES-GCM', iv: toBuf(nonce), additionalData: toBuf(aad) }
      : { name: 'AES-GCM', iv: toBuf(nonce) };
    const ct = await crypto.subtle.encrypt(params, cryptoKey, toBuf(plaintext));
    return new Uint8Array(ct);
  }

  throw new Error(`UNSUPPORTED_AEAD_ALG:${alg}`);
}

export async function aeadDecrypt(
  alg: AeadAlgorithm,
  key: Uint8Array,
  nonce: Uint8Array,
  ciphertext: Uint8Array,
  aad?: Uint8Array
): Promise<Uint8Array> {
  assertKeyNonce(key, nonce);

  if (alg === AeadAlgorithm.ChaCha20Poly1305) {
    const cipher = chacha20poly1305(key, nonce, aad);
    return cipher.decrypt(ciphertext);
  }

  if (alg === AeadAlgorithm.Aes256Gcm) {
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      toBuf(key),
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const params: AesGcmParams = aad
      ? { name: 'AES-GCM', iv: toBuf(nonce), additionalData: toBuf(aad) }
      : { name: 'AES-GCM', iv: toBuf(nonce) };
    const pt = await crypto.subtle.decrypt(params, cryptoKey, toBuf(ciphertext));
    return new Uint8Array(pt);
  }

  throw new Error(`UNSUPPORTED_AEAD_ALG:${alg}`);
}
