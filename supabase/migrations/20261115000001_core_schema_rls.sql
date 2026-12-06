-- StealthDrop Secure — Phase 1a: core schema, RLS on every table, private storage.
-- Zero-knowledge: the server stores only ciphertext, public keys, wrapped keys,
-- KDF params and metadata. No plaintext, passphrases or private keys, ever.
-- Sharing tables (share_*, team_*) arrive in Phase 4 with their own RLS + tests.

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     text unique check (username ~ '^[a-z0-9_]{3,32}$'),
  display_name text check (char_length(display_name) <= 64),
  created_at   timestamptz not null default now()
);

create table public.user_preferences (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  locale     text not null default 'en' check (locale in ('en', 'hi')),
  auto_lock_seconds integer not null default 300 check (auto_lock_seconds between 30 and 86400),
  updated_at timestamptz not null default now()
);

create table public.user_devices (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  label        text not null check (char_length(label) <= 64),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at   timestamptz
);
create index user_devices_user_idx on public.user_devices (user_id);

-- Public keys are public by design; versioned, append-only (rotation = new row).
create table public.public_key_directory (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  key_version integer not null check (key_version > 0),
  x25519_pub  bytea not null check (octet_length(x25519_pub) = 32),
  ed25519_pub bytea not null check (octet_length(ed25519_pub) = 32),
  mlkem768_pub bytea check (mlkem768_pub is null or octet_length(mlkem768_pub) = 1184),
  created_at  timestamptz not null default now(),
  unique (user_id, key_version)
);

-- Wrapped (client-encrypted) key material. Server cannot unwrap any of it.
create table public.encrypted_key_envelopes (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in (
               'master_by_passphrase', 'master_by_recovery', 'master_by_webauthn',
               'x25519_private', 'ed25519_private', 'mlkem768_private')),
  alg        text not null,
  kdf_id     text,
  kdf_params jsonb,
  salt       bytea,
  wrapped    bytea not null check (octet_length(wrapped) between 16 and 8192),
  version    integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  unique (owner_id, kind, version)
);

create table public.recovery_metadata (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  confirmed_at  timestamptz,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- files (ciphertext objects live in the private 'vault' bucket)
-- ---------------------------------------------------------------------------
create table public.encrypted_files (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users (id) on delete cascade,
  object_id   uuid not null unique default gen_random_uuid(),   -- opaque storage id
  storage_path text generated always as (owner_id::text || '/' || object_id::text) stored,
  size_bytes  bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  container_version smallint not null default 1,
  wrapped_dek bytea not null check (octet_length(wrapped_dek) between 16 and 1024),
  created_at  timestamptz not null default now(),
  archived_at timestamptz,
  deleted_at  timestamptz
);
create index encrypted_files_owner_idx on public.encrypted_files (owner_id);
-- composite key so child rows can prove same-owner via FK (defence in depth)
alter table public.encrypted_files add constraint encrypted_files_id_owner_uk unique (id, owner_id);

create table public.file_metadata (
  file_id        uuid primary key,
  owner_id       uuid not null,
  encrypted_name bytea not null check (octet_length(encrypted_name) <= 2048),
  kind           text not null default 'file' check (kind in ('file', 'image', 'message', 'document', 'audio', 'video')),
  updated_at     timestamptz not null default now(),
  foreign key (file_id, owner_id) references public.encrypted_files (id, owner_id) on delete cascade
);

create table public.file_versions (
  id         uuid primary key default gen_random_uuid(),
  file_id    uuid not null,
  owner_id   uuid not null,
  version    integer not null check (version > 0),
  object_id  uuid not null unique default gen_random_uuid(),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  created_at timestamptz not null default now(),
  unique (file_id, version),
  foreign key (file_id, owner_id) references public.encrypted_files (id, owner_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- events, audit, notifications (written by service role only)
-- ---------------------------------------------------------------------------
create table public.security_events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  type       text not null,
  user_agent text check (char_length(user_agent) <= 256),
  created_at timestamptz not null default now()
);
create index security_events_user_idx on public.security_events (user_id, created_at desc);

create table public.audit_logs (
  id        bigint generated always as identity primary key,
  actor_id  uuid,           -- not an FK: log must survive account deletion
  action    text not null,
  target    text,
  at        timestamptz not null default now()
);
create index audit_logs_actor_idx on public.audit_logs (actor_id, at desc);

create function public.audit_logs_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_logs is append-only';
end $$;
create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function public.audit_logs_immutable();

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- new-user bootstrap (SECURITY DEFINER with empty search_path)
-- ---------------------------------------------------------------------------
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  insert into public.user_preferences (user_id) values (new.id);
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Privileges: start from nothing, grant the minimum (Supabase default-grants
-- everything to anon/authenticated, so revoke explicitly).
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select, update (username, display_name)            on public.profiles                 to authenticated;
grant select, insert, update, delete                     on public.user_preferences         to authenticated;
grant select, insert, update (label, last_seen_at, revoked_at) on public.user_devices      to authenticated;
grant select, insert                                     on public.public_key_directory     to authenticated;
grant select, insert, update, delete                     on public.encrypted_key_envelopes  to authenticated;
grant select, insert, update                             on public.recovery_metadata        to authenticated;
grant select, insert, update (archived_at, deleted_at), delete on public.encrypted_files    to authenticated;
grant select, insert, update, delete                     on public.file_metadata            to authenticated;
grant select, insert, delete                             on public.file_versions            to authenticated;
grant select                                             on public.security_events          to authenticated;
grant select                                             on public.audit_logs               to authenticated;
grant select, update (read_at), delete                   on public.notifications            to authenticated;

-- ---------------------------------------------------------------------------
-- Row-Level Security: enabled AND forced on every table.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','user_preferences','user_devices','public_key_directory',
    'encrypted_key_envelopes','recovery_metadata','encrypted_files',
    'file_metadata','file_versions','security_events','audit_logs','notifications']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- profiles (insert happens only via the trigger; no client insert/delete)
create policy profiles_select_own on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy prefs_all_own on public.user_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy devices_select_own on public.user_devices for select to authenticated
  using (user_id = (select auth.uid()));
create policy devices_insert_own on public.user_devices for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy devices_update_own on public.user_devices for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Public keys are readable by any signed-in user (needed to share); only the
-- owner may publish, and rows are immutable (no update/delete policy).
create policy pubkeys_select_authenticated on public.public_key_directory for select to authenticated
  using (true);
create policy pubkeys_insert_own on public.public_key_directory for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy envelopes_all_own on public.encrypted_key_envelopes for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy recovery_select_own on public.recovery_metadata for select to authenticated
  using (user_id = (select auth.uid()));
create policy recovery_insert_own on public.recovery_metadata for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy recovery_update_own on public.recovery_metadata for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy files_select_own on public.encrypted_files for select to authenticated
  using (owner_id = (select auth.uid()));
create policy files_insert_own on public.encrypted_files for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy files_update_own on public.encrypted_files for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy files_delete_own on public.encrypted_files for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy filemeta_all_own on public.file_metadata for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy fileversions_select_own on public.file_versions for select to authenticated
  using (owner_id = (select auth.uid()));
create policy fileversions_insert_own on public.file_versions for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy fileversions_delete_own on public.file_versions for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy secevents_select_own on public.security_events for select to authenticated
  using (user_id = (select auth.uid()));
create policy auditlogs_select_own on public.audit_logs for select to authenticated
  using (actor_id = (select auth.uid()));
create policy notifications_select_own on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notifications_delete_own on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Private storage: one non-public bucket; objects live under "<user_id>/...".
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vault', 'vault', false, 52428800, array['application/octet-stream'])
on conflict (id) do update
  set public = false, file_size_limit = 52428800,
      allowed_mime_types = array['application/octet-stream'];

create policy vault_select_own on storage.objects for select to authenticated
  using (bucket_id = 'vault' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy vault_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'vault' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy vault_update_own on storage.objects for update to authenticated
  using (bucket_id = 'vault' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'vault' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy vault_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'vault' and (storage.foldername(name))[1] = (select auth.uid())::text);
