# Phase 0 Audit — StealthDrop (2026-11-15)

## Architecture
- Next.js 16.3.7 App Router, React 19.2.8, Tailwind v4 (via `@tailwindcss/postcss`), TypeScript 5.
- **Pure client-side, static export** (`output: "export"`, `basePath: "/project"`) deployed to **GitHub Pages** by `.github/workflows/deploy.yml`.
  - Consequence: no server, no API routes, no custom response headers (CSP nonces, HSTS, COOP/COEP), no middleware. See DECISIONS D-001 / PROGRESS BLOCKED.
- No auth, no database, no storage, no network calls in the crypto path. Zero runtime deps beyond Next/React.
- Package name is `stealthdrop-temp`; single package (not a monorepo).

## Routes
`/` (home), `/encode`, `/decode`, `/image-in-image`, `/analysis`, `/atlas`.

## Components / lib
- `components/`: AnalysisPanel, CapacityMeter, DropZone, NavBar, ProcessingTimeline.
- `lib/crypto/engine.ts` — WebCrypto: PBKDF2 → HKDF → AES-256-GCM.
- `lib/payload/serializer.ts` — binary payload (header + ciphertext), decoy layout.
- `lib/steganography/lsb.ts` — LSB embed/extract over RGB (alpha untouched), capacity, MSE/PSNR, diff image.
- `lib/steganography/scatter.ts` — Mulberry32 + Fisher-Yates placement.
- `lib/image/utils.ts` — Canvas helpers.
- `types/index.ts` — types and format constants.

## Design language (globals.css)
**Note:** the existing UI is a *pure white* light theme ("Apple-level restraint"), not dark. R11 (match existing) takes precedence over the "dark" wording in the brief.
- Surfaces `#fff / #f9f9f9 / #f3f3f3`, invert `#0a0a0a`; text `#0a0a0a / #4a4a4a / #9a9a9a`.
- Borders `rgba(0,0,0,.08)`, strong `.22`, focus `.6`. Status: success `#1a7a3a`, danger `#c0392b`, warning `#946800`.
- Fonts: Syne (display), Plus Jakarta Sans (body), JetBrains Mono. Radius 6px (buttons) / 12px (cards). Page max 1280, px 48. Subtle animated grain overlay.
- Tailwind v4: tokens are CSS variables, no `tailwind.config`.

## Current cryptography
- KDF: PBKDF2-HMAC-SHA256, **200,000 iterations** (below current OWASP guidance of 600k for PBKDF2-SHA256), 32-byte random salt per payload.
- Then HKDF-SHA256 (empty salt) with info `stealthdrop-aes-gcm` → AES-256-GCM key. 12-byte random IV, 128-bit tag. No AAD.
- Payload v1 header: `"SDRP"(4) | ver(1) | mode(1) | flags(1) | salt(32) | iv(12) | len(4 BE) | ciphertext+tag` = 55 bytes header + 16 tag.
- Decoy: two sub-payloads concatenated `[decoy][real]`; decoder tries offset 0, then offset after the first.

## Placement
- Seed = PBKDF2(password, **all-zero salt**) → HKDF `stealthdrop-prng` → only the **first 4 bytes** used → Mulberry32 → Fisher-Yates over all `w*h*3` channels with `floor(prng()*(i+1))`.
- Embedding: 1 bit per RGB channel LSB, MSB-first, RGBA canvas layout. Output PNG.

## Weaknesses
| # | Finding | Severity |
|---|---|---|
| W1 | Placement seed truncated to **32 bits** → at most 2³² distinct permutations; trivially brute-forceable offline against a known cover/stego pair or by testing candidate seeds for the SDRP magic. | High (for placement secrecy) |
| W2 | Mulberry32 is not a CSPRNG; `Math.floor(prng()*(i+1))` has modulo/float bias. | Medium |
| W3 | Fixed plaintext magic `SDRP` + version + plaintext header: trivially detectable by candidate-position testing, and a fingerprint for the tool. | High (detectability) |
| W4 | Constant zero salt for placement → same password gives same placement across all images (precomputation/rainbow-able). | Medium |
| W5 | PBKDF2 200k < OWASP 600k; no Argon2id. | Medium |
| W6 | Decoy mode: decoy password cannot locate data (placement is derived from the *real* password), so the decoy slot is not independently decodable. Header lengths in plaintext leak the layout. Not a working deniability design. | High (feature is misleading; mark EXPERIMENTAL/hide) |
| W7 | Decode builds a full-image permutation (O(n) memory) on the main thread; no cancel/progress; 2 MiB cap. | Low |
| W8 | No compression, no ECC, no AAD binding of header to ciphertext (mode/version bytes are unauthenticated). | Medium |
| W9 | No JPEG handling: lossy inputs re-encoded via canvas are fine for cover, but output must remain PNG; confirm UI states this. | Low |
| W10 | No tests, no CI checks (workflow only deploys). | Medium |
| W11 | `npm audit` reports vulnerabilities (see below); details in PROGRESS once triaged. | TBD |

## Reusable
WebCrypto wrappers (`randomBytes`, GCM), capacity/MSE/PSNR/diff, DropZone/CapacityMeter/ProcessingTimeline UI, design tokens.

## Baseline results (actually run)
- `tsc --noEmit`: exit 0.
- Regression tests (`npm test`, vitest 4.1.12): **10/10 passed** (`tests/regression/legacy-codec.test.ts`).
- Lint / build / audit details: see PROGRESS.md.

## Planned remediation (P2)
HKDF(master, "placement") → ChaCha20 keystream (@noble/ciphers) → Fisher-Yates with rejection sampling; encrypted header with no magic; Argon2id; keep `lib/legacy/` decoder for v1 files (the current code, frozen).

