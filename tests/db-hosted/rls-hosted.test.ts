// Live RLS + Storage + Auth integration test against the user's hosted DEV Supabase project.
// Protected by assertSafeHostedDevTarget(): refuses to run unless STEALTHDROP_ALLOW_HOSTED_TESTS=1
// AND STEALTHDROP_DEV_SUPABASE_REF matches NEXT_PUBLIC_SUPABASE_URL.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { assertSafeHostedDevTarget } from '@/lib/supabase/dev-guard';

function loadEnvLocal(): Record<string, string | undefined> {
  const merged: Record<string, string | undefined> = { ...process.env };
  const envPath = path.resolve(import.meta.dirname, '../../.env.local');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && !merged[m[1]]) {
        merged[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
      }
    }
  }
  return merged;
}

const env = loadEnvLocal();
const target = assertSafeHostedDevTarget(env);
const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY!;
if (!anonKey || !serviceKey) {
  throw new Error('Missing NEXT_PUBLIC_SUPABASE_ANON_KEY or SUPABASE_SERVICE_ROLE_KEY in .env.local');
}

const admin = createClient(target.url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let userAId = '';
let userBId = '';
let clientA: SupabaseClient;
let clientB: SupabaseClient;
let anonClient: SupabaseClient;
let fileBId = '';

beforeAll(async () => {
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const pw = 'HostedRlsTest!2026';

  const resA = await admin.auth.admin.createUser({
    email: `rls-a-${tag}@example.com`,
    password: pw,
    email_confirm: true,
  });
  const resB = await admin.auth.admin.createUser({
    email: `rls-b-${tag}@example.com`,
    password: pw,
    email_confirm: true,
  });
  if (resA.error || !resA.data.user) throw resA.error ?? new Error('Failed creating user A');
  if (resB.error || !resB.data.user) throw resB.error ?? new Error('Failed creating user B');
  userAId = resA.data.user.id;
  userBId = resB.data.user.id;

  clientA = createClient(target.url, anonKey, { auth: { persistSession: false } });
  clientB = createClient(target.url, anonKey, { auth: { persistSession: false } });
  anonClient = createClient(target.url, anonKey, { auth: { persistSession: false } });

  await clientA.auth.signInWithPassword({ email: resA.data.user.email!, password: pw });
  await clientB.auth.signInWithPassword({ email: resB.data.user.email!, password: pw });

  const insB = await clientB
    .from('encrypted_files')
    .insert({ owner_id: userBId, size_bytes: 128, wrapped_dek: '\\x' + 'ab'.repeat(32) })
    .select('id')
    .single();
  if (insB.error) throw insB.error;
  fileBId = insB.data.id;

  await clientB.storage
    .from('vault')
    .upload(`${userBId}/secret.bin`, new Uint8Array([1, 2, 3, 4]), {
      contentType: 'application/octet-stream',
    });
});

afterAll(async () => {
  if (userAId) {
    await admin.storage.from('vault').remove([`${userAId}/test.bin`]);
    await admin.auth.admin.deleteUser(userAId);
  }
  if (userBId) {
    await admin.storage.from('vault').remove([`${userBId}/secret.bin`]);
    await admin.auth.admin.deleteUser(userBId);
  }
});

describe('hosted Supabase RLS & private storage', () => {
  it('anon cannot read profiles or encrypted_files', async () => {
    const p = await anonClient.from('profiles').select('*');
    expect(p.error).not.toBeNull();
    const f = await anonClient.from('encrypted_files').select('*');
    expect(f.error).not.toBeNull();
  });

  it('User A cannot read, update, or delete User B files', async () => {
    const sel = await clientA.from('encrypted_files').select('*').eq('id', fileBId);
    expect(sel.data ?? []).toHaveLength(0);

    const upd = await clientA
      .from('encrypted_files')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', fileBId)
      .select('id');
    expect(upd.data ?? []).toHaveLength(0);

    const del = await clientA.from('encrypted_files').delete().eq('id', fileBId).select('id');
    expect(del.data ?? []).toHaveLength(0);
  });

  it('User A cannot insert a file owned by User B', async () => {
    const ins = await clientA
      .from('encrypted_files')
      .insert({ owner_id: userBId, size_bytes: 64, wrapped_dek: '\\x' + 'cd'.repeat(32) });
    expect(ins.error).not.toBeNull();
  });

  it('User A cannot select code_hash or salt from mfa_backup_codes', async () => {
    const res = await clientA.from('mfa_backup_codes').select('code_hash');
    expect(res.error).not.toBeNull();
  });

  it('User A can upload to own vault folder but cannot upload or download in User B folder', async () => {
    const ok = await clientA.storage
      .from('vault')
      .upload(`${userAId}/test.bin`, new Uint8Array([9, 8, 7]), {
        contentType: 'application/octet-stream',
      });
    expect(ok.error).toBeNull();

    const badUp = await clientA.storage
      .from('vault')
      .upload(`${userBId}/planted.bin`, new Uint8Array([1]), {
        contentType: 'application/octet-stream',
      });
    expect(badUp.error).not.toBeNull();

    const badDown = await clientA.storage.from('vault').download(`${userBId}/secret.bin`);
    expect(badDown.error).not.toBeNull();
  });

  it('Session RPCs list only own sessions and refuse revoking User B session', async () => {
    const sessA = await clientA.rpc('list_my_sessions');
    expect(sessA.error).toBeNull();
    expect((sessA.data ?? []).length).toBeGreaterThan(0);

    const sessB = await clientB.rpc('list_my_sessions');
    const bSessionId = sessB.data?.[0]?.id;
    expect(bSessionId).toBeTruthy();

    const rev = await clientA.rpc('revoke_my_session', { p_session_id: bSessionId });
    expect(rev.data).toBe(false);
  });

  it('lookup_user_by_username returns public profile without leaking email and anon cannot call it', async () => {
    const uname = `u_${Date.now().toString(36)}`;
    await clientB.from('profiles').update({ username: uname }).eq('id', userBId);
    const found = await clientA.rpc('lookup_user_by_username', { p_username: `@${uname}` });
    expect(found.error).toBeNull();
    expect(found.data?.[0]?.username).toBe(uname);
    expect((found.data?.[0] as Record<string, unknown>)?.email).toBeUndefined();

    const anonRes = await anonClient.rpc('lookup_user_by_username', { p_username: uname });
    expect(anonRes.error).not.toBeNull();
  });
});

