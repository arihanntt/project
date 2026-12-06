# StealthDrop Secure

> **"Encrypt it, hide it, share it, and measure how detectable it is, all in the browser."**

StealthDrop Secure is a privacy-first steganography, client-side encryption, and forensics workbench built with Next.js App Router, WebCrypto, audited `@noble/*` / `hash-wasm` / `@hpke/core` primitives, and optional Supabase backend integration.

## Key Capabilities
- **Multi-Media Steganography (`/studio` + CLI):** Keyed ChaCha20 LSB & Adaptive Texture LSB (PNG/BMP), Spread-Spectrum & Haar DWT (`EXPERIMENTAL`), Zero-Width Unicode / Whitespace / Homoglyph text, 16-bit PCM WAV LSB & Spread-Spectrum, Lossless Video Frame-Sequence with XOR parity, and PDF/DOCX metadata embedding.
- **Cryptography v2 (`lib/crypto/v2/`):** Argon2id (`hash-wasm`), HKDF-SHA256 layer separation, AES-256-GCM & ChaCha20-Poly1305 chunked streaming AEAD, compress-before-encrypt (`fflate`), GF(256) Reed-Solomon ECC, opaque stego headers, RFC 9180 HPKE DEK wrapping, Ed25519 sender signatures, and legacy v1 decoder compatibility (`lib/legacy/`).
- **Local Zero-Knowledge Vault (`/vault`):** IndexedDB + WebCrypto encrypted storage with separate Vault Passphrase, printable Recovery Key, auto-lock, and Panic Lock.
- **Forensics & Steganalysis (`/forensics`, `/network-lab`):** Bit-plane viewer, Chi-square & RS/SPA statistical checks, magic-byte ID, PNG chunk inspector, trailing-archive scanner, and offline educational network covert-channel simulator.
- **i18n & Accessibility:** English (`en`) and Hindi (`hi`) UI dictionaries, `Ctrl/Cmd+K` command palette, and PWA manifest.

## Honest Limitations
- Not third-party audited or certified.
- Native JPEG DCT coefficient embedding is marked `BLOCKED` in browser Canvas.
- Server-mediated cross-user sharing & cloud vault sync require connecting your hosted Supabase project (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).

## Verification
```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm run e2e
```
