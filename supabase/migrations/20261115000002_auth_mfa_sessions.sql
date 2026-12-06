-- StealthDrop Secure — Phase 1b: MFA backup codes + session listing/revocation RPCs.

create table public.mfa_backup_codes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  code_hash  bytea not null check (octet_length(code_hash) = 32),
  salt       bytea not null check (octet_length(salt) = 16),
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index mfa_backup_codes_user_idx on public.mfa_backup_codes (user_id);

revoke all on public.mfa_backup_codes from anon, authenticated;
-- Clients can inspect count/status of their own backup codes, never the hashes/salts.
grant select (id, user_id, used_at, created_at) on public.mfa_backup_codes to authenticated;

alter table public.mfa_backup_codes enable row level security;
alter table public.mfa_backup_codes force row level security;

create policy backup_codes_select_own on public.mfa_backup_codes
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Session listing & single-session revocation over auth.sessions (scoped strictly to auth.uid()).
create function public.list_my_sessions()
returns table (
  id         uuid,
  created_at timestamptz,
  updated_at timestamptz,
  user_agent text,
  ip         text,
  aal        text,
  not_after  timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select
    s.id,
    s.created_at,
    s.updated_at,
    s.user_agent,
    host(s.ip) as ip,
    s.aal::text as aal,
    s.not_after
  from auth.sessions s
  where s.user_id = (select auth.uid())
    and (s.not_after is null or s.not_after > now())
  order by s.updated_at desc nulls last;
$$;

create function public.revoke_my_session(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not authenticated';
  end if;

  delete from auth.sessions
  where id = p_session_id
    and user_id = (select auth.uid());

  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end $$;

revoke all on function public.list_my_sessions() from public, anon;
grant execute on function public.list_my_sessions() to authenticated;

revoke all on function public.revoke_my_session(uuid) from public, anon;
grant execute on function public.revoke_my_session(uuid) to authenticated;

