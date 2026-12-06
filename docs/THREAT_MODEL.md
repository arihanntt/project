# Threat Model

## Assets Protected
- User plaintext files, hidden messages, and vault metadata.
- Vault Master Key, X25519 private key, Ed25519 signing key, and per-file DEKs.
- Account credentials, TOTP secrets, and single-use backup codes.

## Trust Boundaries
1. **Browser / CLI (Trusted Execution Environment):** All encryption, decryption, steganographic embedding, and local key wrapping happen here. JS runtimes cannot guarantee immediate RAM zeroization on lock; Panic Lock drops references and clears clipboard best-effort.
2. **Supabase / Server (Untrusted for Plaintext):** Stores only ciphertext, public keys, wrapped keys, KDF parameters, and access-control metadata. Enforced by Postgres RLS (`ENABLE` + `FORCE`) and private storage bucket policies.
3. **Transport & Social Platforms:** Lossy re-compression (JPEG, WhatsApp, X/Twitter) destroys spatial LSB payloads. Users must transfer stego PNG/BMP/WAV files unmodified.

## Out of Scope / Honest Limitations
- Compromised client device / malicious browser extension / XSS (mitigated by strict CSP with per-request nonces, `frame-ancestors 'none'`, and no inline HTML/SVG previews).
- Coerced passphrase disclosure: legacy decoy mode is `EXPERIMENTAL` and does not provide reliable deniability.
- Revoking a share prevents future server downloads; it cannot erase copies already downloaded or decrypted by a recipient.
- No third-party security audit has been completed.
