# DATABASE_SCHEMA (Phase 1a)

Migration: `supabase/migrations/20261115000001_core_schema_rls.sql`. Zero-knowledge: only ciphertext, public keys, wrapped keys, KDF params and metadata are stored.

| Table | Client access (authenticated) | Notes |
|---|---|---|
| profiles | select own; update username/display_name | row created by `handle_new_user` trigger |
| user_preferences | CRUD own | |
| user_devices | select/insert own; update label/last_seen/revoked | |
| public_key_directory | select ALL (public keys); insert own; immutable | rotation = new `key_version` row |
| encrypted_key_envelopes | CRUD own | client-wrapped keys; server cannot unwrap |
| recovery_metadata | select/insert/update own | |
| encrypted_files | select/insert/delete own; update archived_at/deleted_at only | opaque `object_id`; `storage_path` generated = `<owner>/<object>`; size = 50 MiB |
| file_metadata | CRUD own | name stored encrypted; composite FK proves same owner as file |
| file_versions | select/insert/delete own | composite FK to file+owner |
| security_events | select own | writes: service role only |
| audit_logs | select own | writes: service role only; append-only trigger (UPDATE/DELETE/TRUNCATE blocked for everyone) |
| notifications | select/delete own; update read_at only | writes: service role only |

- RLS is ENABLED and FORCED on all 12 tables; `anon` has no privileges on any.
- The migration revokes Supabase's default grants, then grants the minimum (column-level where needed).
- Storage: private bucket `vault` (50 MiB limit, `application/octet-stream` only). Policies require the first path folder to equal `auth.uid()`.
- Deferred to later phases: sharing_records, share_recipients, share_permissions, share_invitations, steganography_jobs, carrier_chains, team_memberships, notification_preferences, admin RBAC.
