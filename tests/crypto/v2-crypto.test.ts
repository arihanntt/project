import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  AeadAlgorithm,
  type Argon2idParams,
} from '@/lib/crypto/v2/types';
import {
  deriveArgon2id,
  deriveLayerKeys,
  randomBytesV2,
} from '@/lib/crypto/v2/kdf';
import { aeadEncrypt, aeadDecrypt } from '@/lib/crypto/v2/aead';
import { buildKeyedPlacement } from '@/lib/crypto/v2/csprng-placement';
import {
  CONTAINER_HEADER_BYTES_V2,
  openContainerV2,
  openStegoEnvelope,
  sealContainerV2,
  sealStegoEnvelope,
} from '@/lib/crypto/v2/container';
import {
  generateX25519KeyPair,
  hpkeUnwrapDek,
  hpkeWrapDek,
} from '@/lib/crypto/v2/hpke';
import {
  createUserKeyHierarchy,
  hybridPqDecapsulate,
  hybridPqEncapsulate,
  rewrapMasterKeyPassphrase,
  signCiphertextAndMetadata,
  unwrapMasterWithSecret,
  unwrapWithMaster,
  verifySenderSignature,
} from '@/lib/crypto/v2/key-hierarchy';

// Fast Argon2id parameters strictly for unit tests (never used in production).
const TEST_KDF: Argon2idParams = {
  memoryKiB: 1024,
  iterations: 1,
  parallelism: 1,
  hashLength: 32,
};

const enc = (s: string) => new TextEncoder().encode(s);

describe('Argon2id & KDF KATs + layer separation', () => {
  it('matches deterministic Argon2id output across repeated calls', async () => {
    const salt = new Uint8Array(16).fill(0x22);
    const a = await deriveArgon2id('correct horse battery staple', salt, TEST_KDF);
    const b = await deriveArgon2id('correct horse battery staple', salt, TEST_KDF);
    expect(a).toEqual(b);
    expect(a.length).toBe(32);
  });

  it('derives independent keys per layer password', async () => {
    const salt = randomBytesV2(32);
    const single = await deriveLayerKeys('main', salt, TEST_KDF);
    expect(single.encryptionKey).not.toEqual(single.placementKey);
    expect(single.placementKey).not.toEqual(single.headerKey);
    expect(single.encryptionKey).not.toEqual(single.headerKey);

    const multi = await deriveLayerKeys(
      { encryption: 'main', placement: 'place-pw', header: 'hdr-pw' },
      salt,
      TEST_KDF
    );
    expect(multi.encryptionKey).toEqual(single.encryptionKey);
    expect(multi.placementKey).not.toEqual(single.placementKey);
    expect(multi.headerKey).not.toEqual(single.headerKey);
  });
});

describe('AEAD KAT (RFC 8439 ChaCha20-Poly1305) & AES-GCM', () => {
  it('matches RFC 8439 Section 2.8.2 test vector', async () => {
    // Key, Nonce, AAD, Plaintext from RFC 8439 §2.8.2
    const hex = (h: string) => Uint8Array.from(Buffer.from(h.replace(/\s+/g, ''), 'hex'));
    const key = hex('808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f');
    const nonce = hex('070000004041424344454647');
    const aad = hex('50515253c0c1c2c3c4c5c6c7');
    const pt = enc("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.");
    const expectedCt = hex(
      'd31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d6' +
        '3dbea45e8ca9671282fafb69da92728b1a71de0a9e060b2905d6a5b67ecd3b36' +
        '92ddbd7f2d778b8c9803aee328091b58fab324e4fad675945585808b4831d7bc' +
        '3ff4def08e4b7a9de576d26586cec64b6116'
    );
    const expectedTag = hex('1ae10b594f09e26a7e902ecbd0600691');

    const sealed = await aeadEncrypt(AeadAlgorithm.ChaCha20Poly1305, key, nonce, pt, aad);
    expect(sealed.subarray(0, sealed.length - 16)).toEqual(expectedCt);
    expect(sealed.subarray(sealed.length - 16)).toEqual(expectedTag);

    const opened = await aeadDecrypt(AeadAlgorithm.ChaCha20Poly1305, key, nonce, sealed, aad);
    expect(opened).toEqual(pt);
  });
});

describe('Versioned Container v2 (chunked AEAD + compression + stego envelope)', () => {
  for (const alg of [
    AeadAlgorithm.Aes256Gcm,
    AeadAlgorithm.ChaCha20Poly1305,
    AeadAlgorithm.XChaCha20Poly1305,
  ]) {
    it(`round-trips multi-chunk compressed payload with alg=${alg}`, async () => {
      // Mix random + compressible bytes so compressed output still spans multiple 1 KiB chunks
      const plaintext = new Uint8Array(4096);
      plaintext.set(randomBytesV2(2500), 0);
      plaintext.set(enc('StealthDrop v2 '.repeat(80)), 2500);
      const { container } = await sealContainerV2(plaintext, {
        alg,
        password: 'pw',
        kdfParams: TEST_KDF,
        chunkSize: 1024, // force multiple chunks
      });
      const opened = await openContainerV2(container, { password: 'pw' });
      expect(opened.plaintext).toEqual(plaintext);
      expect(opened.header.chunkCount).toBeGreaterThan(1);
    });
  }

  it('rejects wrong password, header tampering, chunk truncation, and chunk reordering', async () => {
    const plaintext = randomBytesV2(4500);
    const { container } = await sealContainerV2(plaintext, {
      alg: AeadAlgorithm.ChaCha20Poly1305,
      password: 'pw',
      kdfParams: TEST_KDF,
      compress: false,
      chunkSize: 1024,
    });

    await expect(openContainerV2(container, { password: 'wrong' })).rejects.toThrow();

    // Header tamper (flip bit in fileId)
    const hdrTampered = new Uint8Array(container);
    hdrTampered[10] ^= 1;
    await expect(openContainerV2(hdrTampered, { password: 'pw' })).rejects.toThrow();

    // Chunk truncation (drop last chunk frame and decrement chunkCount)
    const view = new DataView(container.buffer, container.byteOffset, container.byteLength);
    const chunk0Len = view.getUint32(CONTAINER_HEADER_BYTES_V2, false);
    const truncated = container.slice(0, CONTAINER_HEADER_BYTES_V2 + 4 + chunk0Len);
    // Even if attacker updates chunkCount in header to 1, AAD mismatch + isFinal=0 rejects it
    new DataView(truncated.buffer).setUint32(84, 1, false);
    await expect(openContainerV2(truncated, { password: 'pw' })).rejects.toThrow();

    // Chunk swap (swap chunk 0 and chunk 1)
    const c0Start = CONTAINER_HEADER_BYTES_V2;
    const c0Total = 4 + chunk0Len;
    const c1Start = c0Start + c0Total;
    const chunk1Len = view.getUint32(c1Start, false);
    const c1Total = 4 + chunk1Len;
    const swapped = new Uint8Array(container);
    swapped.set(container.subarray(c1Start, c1Start + c1Total), c0Start);
    swapped.set(container.subarray(c0Start, c0Start + c0Total), c0Start + c1Total);
    await expect(openContainerV2(swapped, { password: 'pw' })).rejects.toThrow();
  });

  it('seals stego envelope without plaintext SDR2 magic bytes', async () => {
    const { container } = await sealContainerV2(enc('hidden'), {
      dek: randomBytesV2(32),
    });
    const headerKey = randomBytesV2(32);
    const env = await sealStegoEnvelope(headerKey, container);
    // SDR2 (0x53,0x44,0x52,0x32) must not appear at offset 0 or anywhere deterministic
    expect(Array.from(env.subarray(0, 4))).not.toEqual([0x53, 0x44, 0x52, 0x32]);
    const opened = await openStegoEnvelope(headerKey, env);
    expect(opened).toEqual(container);
    await expect(openStegoEnvelope(randomBytesV2(32), env)).rejects.toThrow();
  });
});

describe('Keyed ChaCha20 CSPRNG placement (no modulo bias)', () => {
  it('produces unique indices in [0, totalSlots) deterministically (property-based)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 10, max: 500 }),
        fc.integer({ min: 1, max: 10 }),
        (total, div) => {
          const take = Math.max(1, Math.floor(total / div));
          const key = new Uint8Array(32).fill(7);
          const a = buildKeyedPlacement(key, total, take);
          const b = buildKeyedPlacement(key, total, take);
          expect(a).toEqual(b);
          expect(new Set(a).size).toBe(take);
          for (const idx of a) {
            expect(idx).toBeGreaterThanOrEqual(0);
            expect(idx).toBeLessThan(total);
          }
        }
      ),
      { numRuns: 30 }
    );
  });
});

describe('Key hierarchy, HPKE, Ed25519 sender auth, & Experimental Hybrid PQ', () => {
  it('wraps/unwraps master key, supports password change, and signs/verifies sender', async () => {
    const bundle = await createUserKeyHierarchy('VaultPass1!', {
      kdfParams: TEST_KDF,
      enableExperimentalPq: true,
    });

    const mk1 = await unwrapMasterWithSecret(
      bundle.masterWrappedByPassphrase,
      'VaultPass1!',
      'master_by_passphrase'
    );
    const mkRec = await unwrapMasterWithSecret(
      bundle.masterWrappedByRecovery,
      bundle.recoveryKey,
      'master_by_recovery'
    );
    expect(mk1).toEqual(mkRec);

    // Password change re-wraps Master Key only
    const rewrapped = await rewrapMasterKeyPassphrase(
      bundle.masterWrappedByPassphrase,
      'VaultPass1!',
      'NewVaultPass2!'
    );
    const mk2 = await unwrapMasterWithSecret(
      rewrapped,
      'NewVaultPass2!',
      'master_by_passphrase'
    );
    expect(mk2).toEqual(mk1);

    // HPKE wrap/unwrap DEK
    const recipKp = generateX25519KeyPair();
    const dek = randomBytesV2(32);
    const aad = enc('file-id-123');
    const env = await hpkeWrapDek(recipKp.publicKey, dek, aad);
    const unwrappedDek = await hpkeUnwrapDek(recipKp.privateKey, env, aad);
    expect(unwrappedDek).toEqual(dek);
    await expect(hpkeUnwrapDek(recipKp.privateKey, env, enc('wrong-aad'))).rejects.toThrow();

    // Ed25519 sender auth
    const edPriv = await unwrapWithMaster(mk1, bundle.ed25519PrivateWrapped, 'ed25519_private');
    const ct = randomBytesV2(128);
    const meta = enc('{"name":"doc.png"}');
    const sig = signCiphertextAndMetadata(edPriv, ct, meta);
    expect(verifySenderSignature(bundle.ed25519PublicKey, ct, meta, sig)).toBe(true);
    ct[0] ^= 1;
    expect(verifySenderSignature(bundle.ed25519PublicKey, ct, meta, sig)).toBe(false);

    // Experimental Hybrid PQ (ML-KEM-768 + X25519)
    const xPriv = await unwrapWithMaster(mk1, bundle.x25519PrivateWrapped, 'x25519_private');
    const pqPriv = await unwrapWithMaster(mk1, bundle.mlkem768PrivateWrapped!, 'mlkem768_private');
    const encap = hybridPqEncapsulate(bundle.mlkem768PublicKey!, bundle.x25519PublicKey);
    const decap = hybridPqDecapsulate(
      pqPriv,
      bundle.mlkem768PublicKey!,
      xPriv,
      bundle.x25519PublicKey,
      encap.ctPq,
      encap.ctX25519
    );
    expect(decap).toEqual(encap.sharedSecret);
  });
});
