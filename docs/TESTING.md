# TESTING

| Command | What |
|---|---|
| `npm run typecheck` / `npm run lint` | static checks |
| `npm test` | vitest: legacy regression + auth unit tests + PGlite RLS suite (`tests/db`) |
| `npm run test:hosted` | vitest: live RLS + Storage + Auth tests against your hosted DEV Supabase project |
| `npm run e2e` | Playwright real-browser encode→decode (starts/reuses `next dev` on :3000) |

## Hosted DEV test guard
`tests/db-hosted/rls-hosted.test.ts` refuses to run unless BOTH `STEALTHDROP_ALLOW_HOSTED_TESTS=1` AND `STEALTHDROP_DEV_SUPABASE_REF` matches the subdomain in `NEXT_PUBLIC_SUPABASE_URL` (`https://<ref>.supabase.co`). Localhost and mismatched/production refs are always rejected.

## PGlite RLS suite caveat
`tests/db/rls.test.ts` runs the real migrations on real PostgreSQL (PGlite/WASM) with a minimal test shim (`tests/db/supabase-shim.sql`). Live Supabase behavior (GoTrue, PostgREST, Storage API) is verified by `npm run test:hosted`.
