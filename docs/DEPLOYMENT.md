# Deployment & Environment Architecture

StealthDrop Secure uses free tiers only:

| Environment | App Host | Database / Auth / Storage |
|---|---|---|
| **Development** | `npm run dev` on `http://localhost:3000` | Dedicated **hosted Supabase DEV project** (free tier, no Docker) |
| **Production** | **Vercel** (free Hobby tier) | Separate **hosted Supabase PROD project** (free tier allows 2 projects) |
| **Local-only (offline)** | Static export (`STEALTHDROP_STATIC_EXPORT=1`) | None (browser-only encode/decode/analyze) |

Same application code runs locally and in production; only environment variables differ.

## 1. Environment variables (`.env.local` / Vercel)

Copy `.env.example` to `.env.local` (gitignored) and fill in values from **Supabase Dashboard → Project Settings → API**:

| Variable | Visibility | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public | `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Project `anon` / publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server only** | Admin/service-role key (never `NEXT_PUBLIC_`, never in client code) |
| `NEXT_PUBLIC_SITE_URL` | Public | `http://localhost:3000` locally; `https://<your-app>.vercel.app` in prod |
| `STEALTHDROP_DEV_SUPABASE_REF` | Local test only | `<project-ref>` of your **DEV** project (leave unset in Vercel prod) |
| `STEALTHDROP_ALLOW_HOSTED_TESTS` | Local test only | Set to `1` only when running `npm run test:hosted` against DEV |

## 2. Applying migrations without Docker

```powershell
npx supabase login
npx supabase link --project-ref <your-dev-project-ref>
npx supabase db push
```

## 3. Supabase Dashboard Auth settings

Configure in **Authentication → Providers / Sign In / URL Configuration / MFA**:

- **Site URL**: `http://localhost:3000` (dev) / `https://<your-domain>` (prod)
- **Redirect URLs**: add `http://localhost:3000/auth/callback` (dev) and `https://<your-domain>/auth/callback` (prod)
- **Password requirements**: minimum 12 characters, lowercase + uppercase + digits
- **MFA → TOTP**: enabled
- **Email confirmations**:
  - **Production**: MUST be **ON**.
  - **Dev**: may be toggled OFF if Supabase's built-in free mailer rate-limits testing (see `docs/DECISIONS.md` D-008); application code works identically either way.

