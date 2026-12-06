# DECISIONS

| ID | Date | Decision | Alternatives | Reason |
|---|---|---|---|---|
| D-000 | 2026-11-15 | Vitest 4.1.12 as test runner | Vitest 5.1.0; Jest | 5.1.0 requires `@types/node` ≥22 (repo pins ^20) and would need `--force`; 4.1.x is maintained and compatible. Revisit when Node types are bumped. |
| D-002 | 2026-11-15 | Upgrade `next` 16.3.7 → 16.4.6 (patch of same major) | stay | Non-breaking fix for published advisories. Verify with build. |
| D-003 | 2026-11-15 | Keep the existing white light theme | dark theme per brief wording | R11: match existing UI exactly. |
| D-001 | 2026-11-15 | **PENDING USER INPUT**: hosting for Phase 1 | (a) move to Vercel/Node host with real Next server, keep static `/` local-only mode as separate export; (b) stay on GitHub Pages and accept no headers/server | Security headers, rate limiting, signed URLs, admin, and audit writes need a server. Changes security guarantees → asking per section 1. |

## Dependencies added
| Package | Version | Maintenance check | Purpose |
|---|---|---|---|
| vitest (dev) | 4.1.12 | latest v4 line, published on npm, actively released (5.1.0 on 2026-11-02) | tests |


| D-004 | 2026-11-15 | Option (a) chosen: Vercel (portal) + Supabase (DB/Auth/Storage), static local-only export kept separate | | User decision. Free tiers only; ask before anything paid. |
| D-005 | 2026-11-15 | RLS tested with PGlite + Supabase shim until Docker is available | wait for Docker | Gives real-Postgres policy verification now; must be re-run on real Supabase. |
| D-006 | 2026-11-15 | Playwright for browser e2e (browser subagent had no browser tools) | manual | Real, repeatable browser verification; planned for P7 anyway. |

| @electric-sql/pglite (dev) | 0.5.16 | Apache-2.0, released 2026-11-09 | RLS tests |
| supabase CLI (dev) | 3.1.0 | MIT, released 2026-11-13 | local stack/migrations |
| @playwright/test (dev) | latest | MIT | e2e |

| D-007 | 2026-11-16 | Use free-tier hosted Supabase DEV project instead of local Docker | Docker Desktop | User has no Docker; CLI link + db push works without Docker. Guarded by STEALTHDROP_DEV_SUPABASE_REF. |
| D-008 | 2026-11-16 | Hosted DEV project may relax email confirmation if free mailer rate-limits | custom SMTP | Production keeps email confirmation ON; code handles both paths without shortcuts. |

| @supabase/supabase-js | 2.119.0 | MIT | Supabase client |
| @supabase/ssr | 0.12.7 | MIT | Next.js SSR cookie auth |
| qrcode | 1.5.4 | MIT | Client-side TOTP QR generation |

| D-009 | 2026-12-06 | Use hash-wasm Argon2id + @noble/ciphers + @noble/hashes + @noble/curves + @hpke/core + fflate + @noble/post-quantum | custom/unmaintained libs | Audited/maintained MIT libraries per R4. |

| @noble/ciphers | 2.4.0 | MIT | ChaCha20, ChaCha20-Poly1305 |
| @noble/hashes | 2.4.0 | MIT | HKDF, SHA-256 |
| @noble/curves | 2.4.0 | MIT | X25519, Ed25519 |
| hash-wasm | 4.13.0 | MIT | Argon2id WASM |
| @hpke/core | 1.10.1 | MIT | RFC 9180 HPKE |
| fflate | 0.8.3 | MIT | Compress before encrypt & PNG zlib |
| @noble/post-quantum | 0.7.1 | MIT | Experimental ML-KEM-768 |
| fast-check (dev) | latest | MIT | Property-based crypto tests |
