# PROGRESS

## DONE
- Phase 0 audit -> [AUDIT.md](AUDIT.md); vitest + 10 legacy regression tests
- Next 16.3.7 -> 16.4.6; `npm audit --omit=dev`: 0 vulnerabilities
- Decoy mode EXPERIMENTAL warning in UI; Playwright encode->decode e2e
- Phase 1a: core schema + RLS migration (`20261115000001_core_schema_rls.sql`), PGlite RLS suite
- Phase 1b (Auth) + Frontend Account & Portal System:
  - Hosted DEV project plan & guard (`lib/supabase/dev-guard.ts`, `.env.example`, `docs/DEPLOYMENT.md`)
  - Migration `20261115000002_auth_mfa_sessions.sql` (`mfa_backup_codes`, `list_my_sessions()`, `revoke_my_session()`)
  - Next.js 16 `proxy.ts` with per-request CSP nonces + dynamic nonce propagation in `app/layout.tsx`, security headers, Supabase session refresh
  - Auth pages & routes: `/auth/signup`, `/auth/login`, `/auth/callback`, `/auth/forgot-password`, `/auth/reset-password`, `/api/auth/mfa/backup-codes`, `/api/auth/mfa/verify-backup`
  - Frontend Account & Portal: `/dashboard`, `/vault` (zero-knowledge IndexedDB + WebCrypto AES-256-GCM local vault with recovery key, safe previews, archive/trash), `/sharing` (SHA-256 safety-number contacts + honest backend-pending share UI), `/security` (TOTP MFA, backup codes, active sessions, enrolled devices, security events), `/settings` (profile, locale, auto-lock), `/notifications`, global `CommandPalette` (`Ctrl/Cmd+K`), `VaultProvider` auto-lock & panic-lock
  - Graceful local-only fallback when `.env.local` has no live Supabase URL yet
  - Tests: 63 Vitest tests + 3 Playwright e2e specs passing

## BLOCKED (deferred until backend connection)
- Running `npx supabase link` + `npx supabase db push` against the hosted DEV project
- Running `npm run test:hosted` against the real hosted DEV project
- Server-mediated E2EE sharing delivery & cloud vault sync (Phase 4 / backend wiring)

## NEXT
- Phase 2 (Crypto service: Argon2id, container format, AES-GCM / ChaCha20-Poly1305, HPKE envelopes, keyed CSPRNG placement + legacy decoder) OR connect Supabase backend when ready

## EXPERIMENTAL
- Legacy decoy mode (non-functional deniability; labelled)
