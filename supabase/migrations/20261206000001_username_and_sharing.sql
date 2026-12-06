-- StealthDrop Secure — Username lookup + Server-mediated E2EE Sharing Schema + RLS.

-- ---------------------------------------------------------------------------
-- 1. Update handle_new_user() to capture validated username from signup metadata
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_username text;
begin
  v_username := nullif(lower(trim(coalesce(new.raw_user_meta_data ->> 'username', ''))), '');
  if v_username is not null and v_username !~ '^[a-z0-9_]{3,32}$' then
    v_username := null;
  end if;

  insert into public.profiles (id, username)
  values (new.id, v_username)
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Safe username lookup RPC (returns public profile + latest public key only)
-- ---------------------------------------------------------------------------
create or replace function public.lookup_user_by_username(p_username text)
returns table (
  id           uuid,
  username     text,
  display_name text,
  x25519_pub   bytea,
  ed25519_pub  bytea,
  key_version  integer
)
language sql
security definer
set search_path = ''
as $$
  select
    p.id,
    p.username,
    p.display_name,
    k.x25519_pub,
    k.ed25519_pub,
    k.key_version
  from public.profiles p
  left join lateral (
    select pk.x25519_pub, pk.ed25519_pub, pk.key_version
    from public.public_key_directory pk
    where pk.user_id = p.id
    order by pk.key_version desc
    limit 1
  ) k on true
  where p.username = lower(regexp_replace(trim(p_username), '^@', ''))
  limit 1;
$$;

revoke all on function public.lookup_user_by_username(text) from public, anon;
grant execute on function public.lookup_user_by_username(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Sharing tables (zero-knowledge: server only sees HPKE-wrapped DEK)
-- ---------------------------------------------------------------------------
create table public.sharing_records (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references auth.users (id) on delete cascade,
  file_id       uuid not null,
  expires_at    timestamptz,
  max_downloads integer check (max_downloads is null or max_downloads > 0),
  require_mfa   boolean not null default false,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now(),
  foreign key (file_id, owner_id) references public.encrypted_files (id, owner_id) on delete cascade
);
create index sharing_records_owner_idx on public.sharing_records (owner_id);
create index sharing_records_file_idx  on public.sharing_records (file_id);

create table public.share_recipients (
  id                uuid primary key default gen_random_uuid(),
  share_id          uuid not null references public.sharing_records (id) on delete cascade,
  owner_id          uuid not null references auth.users (id) on delete cascade,
  recipient_id      uuid not null references auth.users (id) on delete cascade,
  hpke_enc          bytea not null check (octet_length(hpke_enc) = 32),
  wrapped_dek_hpke  bytea not null check (octet_length(wrapped_dek_hpke) between 32 and 512),
  sender_signature  bytea,
  download_count    integer not null default 0 check (download_count >= 0),
  first_accessed_at timestamptz,
  revoked_at        timestamptz,
  created_at        timestamptz not null default now(),
  unique (share_id, recipient_id)
);
create index share_recipients_recipient_idx on public.share_recipients (recipient_id);
create index share_recipients_owner_idx     on public.share_recipients (owner_id);

create table public.share_invitations (
  id             uuid primary key default gen_random_uuid(),
  share_id       uuid not null references public.sharing_records (id) on delete cascade,
  owner_id       uuid not null references auth.users (id) on delete cascade,
  token_hash     bytea not null unique check (octet_length(token_hash) = 32),
  expires_at     timestamptz,
  max_downloads  integer check (max_downloads is null or max_downloads > 0),
  download_count integer not null default 0 check (download_count >= 0),
  revoked_at     timestamptz,
  created_at     timestamptz not null default now()
);
create index share_invitations_owner_idx on public.share_invitations (owner_id);

-- ---------------------------------------------------------------------------
-- 4. Privileges & Forced RLS on sharing tables
-- ---------------------------------------------------------------------------
revoke all on public.sharing_records, public.share_recipients, public.share_invitations from anon, authenticated;

grant select, insert, update (revoked_at, expires_at, max_downloads), delete on public.sharing_records   to authenticated;
grant select, insert, update (revoked_at, download_count, first_accessed_at), delete on public.share_recipients to authenticated;
grant select, insert, update (revoked_at), delete on public.share_invitations to authenticated;

do $$
declare t text;
begin
  foreach t in array array['sharing_records','share_recipients','share_invitations']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

create policy sharing_records_owner_all on public.sharing_records for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy sharing_records_recipient_select on public.sharing_records for select to authenticated
  using (
    revoked_at is null
    and (expires_at is null or expires_at > now())
    and exists (
      select 1 from public.share_recipients sr
      where sr.share_id = sharing_records.id
        and sr.recipient_id = (select auth.uid())
        and sr.revoked_at is null
    )
  );

create policy share_recipients_owner_all on public.share_recipients for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy share_recipients_recipient_select on public.share_recipients for select to authenticated
  using (
    recipient_id = (select auth.uid())
    and revoked_at is null
  );

create policy share_invitations_owner_all on public.share_invitations for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. Allow recipients with an active share to read the shared file & storage object
-- ---------------------------------------------------------------------------
create policy files_select_shared on public.encrypted_files for select to authenticated
  using (
    exists (
      select 1
      from public.sharing_records s
      join public.share_recipients sr on sr.share_id = s.id
      where s.file_id = encrypted_files.id
        and s.revoked_at is null
        and (s.expires_at is null or s.expires_at > now())
        and sr.recipient_id = (select auth.uid())
        and sr.revoked_at is null
    )
  );

create policy filemeta_select_shared on public.file_metadata for select to authenticated
  using (
    exists (
      select 1
      from public.sharing_records s
      join public.share_recipients sr on sr.share_id = s.id
      where s.file_id = file_metadata.file_id
        and s.revoked_at is null
        and (s.expires_at is null or s.expires_at > now())
        and sr.recipient_id = (select auth.uid())
        and sr.revoked_at is null
    )
  );

create policy vault_select_shared on storage.objects for select to authenticated
  using (
    bucket_id = 'vault'
    and exists (
      select 1
      from public.encrypted_files ef
      join public.sharing_records s on s.file_id = ef.id
      join public.share_recipients sr on sr.share_id = s.id
      where ef.storage_path = storage.objects.name
        and s.revoked_at is null
        and (s.expires_at is null or s.expires_at > now())
        and sr.recipient_id = (select auth.uid())
        and sr.revoked_at is null
    )
  );
