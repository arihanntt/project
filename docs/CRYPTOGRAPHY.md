# Cryptography (v2)

## Key Derivation
- **Argon2id** (RFC 9106 via `hash-wasm`): default `64 MiB` (`65536 KiB`), `iterations = 3`, `parallelism = 1`, `32-byte` salt.
- **HKDF-SHA256** (`@noble/hashes/hkdf.js`): domain-separates `stealthdrop-v2-encryption`, `stealthdrop-v2-placement`, `stealthdrop-v2-header`, and `stealthdrop-v2-kek`.

## Authenticated Encryption & Container v2
- **Algorithms:** `AES-256-GCM` (default, WebCrypto) and `ChaCha20-Poly1305` (RFC 8439 via `@noble/ciphers`).
- **Compression:** `fflate` deflate applied **before** encryption (with a 128 MiB decompression cap).
- **Chunked Streaming AEAD:** 64 KiB default chunks; per-chunk nonce `XOR(baseNonce, u32BE(chunkIndex))`; AAD binds `headerBytes || u32BE(chunkIndex) || u8(isFinal)` to prevent chunk reordering or truncation.
- **Stego Envelope:** Wrapped in an opaque `ChaCha20-Poly1305` envelope (`headerKey`) so zero plaintext magic bytes appear in stego carriers.

## Key Hierarchy & Sharing
- **Master Key (256-bit random):** wrapped by Vault Passphrase (Argon2id) and printable Recovery Key (Argon2id). Password changes re-wrap only the Master Key.
- **Identity Keys:** `X25519` (RFC 9180 HPKE via `@hpke/core`) for per-recipient DEK wrapping; `Ed25519` (`@noble/curves`) for sender signatures over `SHA-256(ciphertext) || metadata`.
- **Hybrid PQ (EXPERIMENTAL, default OFF):** `ML-KEM-768` (`@noble/post-quantum`) + `X25519` combined via `SHA-256(ss_pq || ss_x25519 || ct_pq || pk_pq || ct_x25519 || pk_x25519 || "stealthdrop-hybrid-v1")`.

## Legacy Compatibility
- Legacy v1 (`SDRP` + Mulberry32 + PBKDF2-200k) is frozen in `lib/legacy/` so old files continue to decode.
