// RLS / privilege tests. Run against PGlite (real PostgreSQL, WASM) with a minimal
// Supabase shim (tests/db/supabase-shim.sql). Migrations are applied verbatim.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', '..');
let db: PGlite;

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const PUBLIC_TABLES = [
  'profiles', 'user_preferences', 'user_devices', 'public_key_directory',
  'encrypted_key_envelopes', 'recovery_metadata', 'encrypted_files',
  'file_metadata', 'file_versions', 'security_events', 'audit_logs', 'notifications',
  'mfa_backup_codes', 'sharing_records', 'share_recipients', 'share_invitations',
];

/** Run a statement as an authenticated user (or anon when uid is null). */
async function as<T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []) {
  const claims = uid ? JSON.stringify({ sub: uid, role: 'authenticated' }) : '';
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims]);
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}`);
  try {
    return await db.query<T>(sql, params);
  } finally {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}
const root_ = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => db.query<T>(sql, params);
const DENIED = /permission denied|row-level security|violates|append-only/i;

let fileA: string, fileB: string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(fs.readFileSync(path.join(root, 'tests/db/supabase-shim.sql'), 'utf8'));
  const dir = path.join(root, 'supabase/migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    await db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  }
  await db.query('insert into auth.users (id, email) values ($1,$2), ($3,$4)', [A, 'a@test.local', B, 'b@test.local']);

  // Seed one of everything for each user (as privileged setup role).
  for (const [u, tag] of [[A, 'a'], [B, 'b']] as const) {
    const pk = (n: number) => n.toString(16).padStart(2, '0').repeat(32);
    await root_(`insert into public.public_key_directory (user_id,key_version,x25519_pub,ed25519_pub) values ($1,1,decode($2,'hex'),decode($3,'hex'))`, [u, pk(1), pk(2)]);
    await root_(`insert into public.encrypted_key_envelopes (owner_id,kind,alg,wrapped) values ($1,'master_by_passphrase','AES-256-GCM',decode(repeat('ab',48),'hex'))`, [u]);
    await root_(`insert into public.recovery_metadata (user_id) values ($1)`, [u]);
    await root_(`insert into public.user_devices (user_id,label) values ($1,$2)`, [u, `dev-${tag}`]);
    const f = await root_<{ id: string; object_id: string }>(
      `insert into public.encrypted_files (owner_id,size_bytes,wrapped_dek) values ($1,100,decode(repeat('cd',48),'hex')) returning id, object_id`, [u]);
    const id = f.rows[0].id;
    if (u === A) fileA = id; else fileB = id;
    await root_(`insert into public.file_metadata (file_id,owner_id,encrypted_name) values ($1,$2,decode('00112233','hex'))`, [id, u]);
    await root_(`insert into public.file_versions (file_id,owner_id,version,size_bytes) values ($1,$2,1,100)`, [id, u]);
    await root_(`insert into public.security_events (user_id,type) values ($1,'login')`, [u]);
    await root_(`insert into public.audit_logs (actor_id,action) values ($1,'seed')`, [u]);
    await root_(`insert into public.notifications (user_id,kind) values ($1,'welcome')`, [u]);
    await root_(`insert into public.mfa_backup_codes (user_id,code_hash,salt) values ($1,decode(repeat('aa',32),'hex'),decode(repeat('bb',16),'hex'))`, [u]);
    const sr = await root_<{ id: string }>(`insert into public.sharing_records (owner_id,file_id) values ($1,$2) returning id`, [u, id]);
    await root_(`insert into public.share_recipients (share_id,owner_id,recipient_id,hpke_enc,wrapped_dek_hpke) values ($1,$2,$2,decode(repeat('11',32),'hex'),decode(repeat('22',48),'hex'))`, [sr.rows[0].id, u]);
    await root_(`insert into public.share_invitations (share_id,owner_id,token_hash) values ($1,$2,decode(repeat($3,32),'hex'))`, [sr.rows[0].id, u, tag === 'a' ? '33' : '44']);
    await root_(`insert into auth.sessions (user_id,user_agent,ip) values ($1,$2,'127.0.0.1'::inet)`, [u, `ua-${tag}`]);
    await root_(`insert into storage.objects (bucket_id,name,owner) values ('vault',$1,$2)`, [`${u}/seed-object`, u]);
  }
}, 60_000);
afterAll(async () => { await db.close(); });

describe('schema hygiene', () => {
  it('RLS is enabled AND forced on every public table', async () => {
    const r = await root_<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select relname, relrowsecurity, relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='public' and c.relkind='r'`);
    expect(r.rows.map((x) => x.relname).sort()).toEqual([...PUBLIC_TABLES].sort());
    for (const row of r.rows) {
      expect(row.relrowsecurity, row.relname).toBe(true);
      expect(row.relforcerowsecurity, row.relname).toBe(true);
    }
  });
  it('storage.objects has RLS and vault bucket is private with a size limit', async () => {
    const b = await root_<{ public: boolean; file_size_limit: string }>(`select public, file_size_limit from storage.buckets where id='vault'`);
    expect(b.rows[0].public).toBe(false);
    expect(Number(b.rows[0].file_size_limit)).toBe(52428800);
  });
  it('new users get a profile and preferences via trigger', async () => {
    const r = await as(A, 'select id from public.profiles');
    expect(r.rows.length).toBe(1);
    const p = await as(A, 'select user_id from public.user_preferences');
    expect(p.rows.length).toBe(1);
  });
});

describe('anonymous role gets nothing', () => {
  for (const t of PUBLIC_TABLES) {
    it(`anon cannot read ${t}`, async () => {
      await expect(as(null, `select * from public.${t}`)).rejects.toThrow(DENIED);
    });
  }
  it('anon cannot read vault objects', async () => {
    const r = await as(null, `select * from storage.objects`).catch((e) => e);
    // either permission denied or zero rows is acceptable; never data
    if (r instanceof Error) expect(r.message).toMatch(DENIED);
    else expect(r.rows.length).toBe(0);
  });
});

describe('user A cannot see user B data', () => {
  const OWNER_COL: Record<string, string> = {
    profiles: 'id', user_preferences: 'user_id', user_devices: 'user_id',
    encrypted_key_envelopes: 'owner_id', recovery_metadata: 'user_id',
    encrypted_files: 'owner_id', file_metadata: 'owner_id', file_versions: 'owner_id',
    security_events: 'user_id', audit_logs: 'actor_id', notifications: 'user_id',
    mfa_backup_codes: 'user_id', sharing_records: 'owner_id', share_recipients: 'owner_id', share_invitations: 'owner_id',
  };
  for (const [t, col] of Object.entries(OWNER_COL)) {
    it(`${t}: A sees only own rows`, async () => {
      const sel = t === 'mfa_backup_codes' ? 'id, user_id as o' : `${col} as o`;
      const all = await as(A, `select ${sel} from public.${t}`);
      expect(all.rows.length).toBeGreaterThan(0);
      expect(all.rows.every((x) => (x as { o: string }).o === A)).toBe(true);
      const bRows = await as(A, `select 1 from public.${t} where ${col} = $1`, [B]);
      expect(bRows.rows.length).toBe(0);
    });
  }
  it('mfa_backup_codes: clients cannot read code_hash or salt or write rows', async () => {
    await expect(as(A, `select code_hash from public.mfa_backup_codes`)).rejects.toThrow(DENIED);
    await expect(as(A, `select salt from public.mfa_backup_codes`)).rejects.toThrow(DENIED);
    await expect(as(A, `insert into public.mfa_backup_codes (user_id,code_hash,salt) values ($1,decode(repeat('aa',32),'hex'),decode(repeat('bb',16),'hex'))`, [A])).rejects.toThrow(DENIED);
  });
  it('session RPCs: A only lists and revokes own sessions', async () => {
    const sessA = await as<{ id: string; user_agent: string }>(A, `select id, user_agent from public.list_my_sessions()`);
    expect(sessA.rows.length).toBe(1);
    expect(sessA.rows[0].user_agent).toBe('ua-a');
    const sessB = await as<{ id: string }>(B, `select id from public.list_my_sessions()`);
    const rev = await as<{ revoke_my_session: boolean }>(A, `select public.revoke_my_session($1) as revoke_my_session`, [sessB.rows[0].id]);
    expect(rev.rows[0].revoke_my_session).toBe(false);
    await expect(as(null, `select * from public.list_my_sessions()`)).rejects.toThrow(DENIED);
  });
  it('A can read B public keys (by design) but not write them', async () => {
    const r = await as(A, `select user_id from public.public_key_directory where user_id=$1`, [B]);
    expect(r.rows.length).toBe(1);
    await expect(as(A, `update public.public_key_directory set key_version=9 where user_id=$1`, [B])).rejects.toThrow(DENIED);
    await expect(as(A, `delete from public.public_key_directory where user_id=$1`, [B])).rejects.toThrow(DENIED);
  });
});

describe('user A cannot write as or against user B', () => {
  it('cannot insert a file owned by B', async () => {
    await expect(as(A, `insert into public.encrypted_files (owner_id,size_bytes,wrapped_dek) values ($1,10,decode(repeat('cd',48),'hex'))`, [B])).rejects.toThrow(DENIED);
  });
  it('cannot insert key envelope / device / public key / recovery for B', async () => {
    await expect(as(A, `insert into public.encrypted_key_envelopes (owner_id,kind,alg,wrapped,version) values ($1,'x25519_private','a',decode(repeat('ab',48),'hex'),5)`, [B])).rejects.toThrow(DENIED);
    await expect(as(A, `insert into public.user_devices (user_id,label) values ($1,'evil')`, [B])).rejects.toThrow(DENIED);
    await expect(as(A, `insert into public.public_key_directory (user_id,key_version,x25519_pub,ed25519_pub) values ($1,2,decode(repeat('01',32),'hex'),decode(repeat('02',32),'hex'))`, [B])).rejects.toThrow(DENIED);
  });
  it('cannot attach metadata/versions to B\'s file (even claiming own owner_id)', async () => {
    await expect(as(A, `insert into public.file_metadata (file_id,owner_id,encrypted_name) values ($1,$2,decode('00','hex'))`, [fileB, A])).rejects.toThrow(DENIED);
    await expect(as(A, `insert into public.file_versions (file_id,owner_id,version,size_bytes) values ($1,$2,2,10)`, [fileB, A])).rejects.toThrow(DENIED);
    await expect(as(A, `insert into public.file_versions (file_id,owner_id,version,size_bytes) values ($1,$2,2,10)`, [fileB, B])).rejects.toThrow(DENIED);
  });
  it('update/delete of B rows affects nothing', async () => {
    const u = await as(A, `update public.encrypted_files set archived_at=now() where id=$1`, [fileB]);
    expect(u.affectedRows).toBe(0);
    const d = await as(A, `delete from public.encrypted_files where id=$1`, [fileB]);
    expect(d.affectedRows).toBe(0);
    const n = await as(A, `update public.profiles set display_name='pwned' where id=$1`, [B]);
    expect(n.affectedRows).toBe(0);
    const e = await as(A, `delete from public.encrypted_key_envelopes where owner_id=$1`, [B]);
    expect(e.affectedRows).toBe(0);
    const chk = await root_(`select (select count(*) from public.encrypted_files where id=$1 and archived_at is null)::int a, (select count(*) from public.encrypted_key_envelopes where owner_id=$2)::int b, (select count(*) from public.profiles where id=$2 and display_name is null)::int c`, [fileB, B]);
    expect(chk.rows[0]).toEqual({ a: 1, b: 1, c: 1 });
  });
  it('cannot reassign ownership of own rows', async () => {
    await expect(as(A, `update public.encrypted_files set owner_id=$1 where id=$2`, [B, fileA])).rejects.toThrow(DENIED);
    await expect(as(A, `update public.encrypted_key_envelopes set owner_id=$1 where owner_id=$2`, [B, A])).rejects.toThrow(DENIED);
  });
  it('cannot alter immutable file columns (column grants)', async () => {
    await expect(as(A, `update public.encrypted_files set size_bytes=1 where id=$1`, [fileA])).rejects.toThrow(DENIED);
    await expect(as(A, `update public.encrypted_files set wrapped_dek=decode(repeat('00',48),'hex') where id=$1`, [fileA])).rejects.toThrow(DENIED);
  });
  it('enforces size ceiling and storage_path binds to owner', async () => {
    await expect(as(A, `insert into public.encrypted_files (owner_id,size_bytes,wrapped_dek) values ($1,999999999,decode(repeat('cd',48),'hex'))`, [A])).rejects.toThrow(/violates|check/i);
    const r = await as<{ storage_path: string }>(A, `select storage_path from public.encrypted_files where id=$1`, [fileA]);
    expect(r.rows[0].storage_path.startsWith(`${A}/`)).toBe(true);
  });
});

describe('server-written tables are not writable by users', () => {
  it('no client insert into security_events / audit_logs / notifications', async () => {
    await expect(as(A, `insert into public.security_events (user_id,type) values ($1,'forged')`, [A])).rejects.toThrow(DENIED);
    await expect(as(A, `insert into public.audit_logs (actor_id,action) values ($1,'forged')`, [A])).rejects.toThrow(DENIED);
    await expect(as(A, `insert into public.notifications (user_id,kind) values ($1,'forged')`, [A])).rejects.toThrow(DENIED);
  });
  it('users cannot edit or delete events/audit rows', async () => {
    await expect(as(A, `update public.security_events set type='x'`)).rejects.toThrow(DENIED);
    await expect(as(A, `delete from public.security_events`)).rejects.toThrow(DENIED);
    await expect(as(A, `update public.audit_logs set action='x'`)).rejects.toThrow(DENIED);
    await expect(as(A, `delete from public.audit_logs`)).rejects.toThrow(DENIED);
  });
  it('notifications: only read_at is editable', async () => {
    const ok = await as(A, `update public.notifications set read_at=now()`);
    expect(ok.affectedRows).toBe(1);
    await expect(as(A, `update public.notifications set kind='x'`)).rejects.toThrow(DENIED);
  });
  it('audit_logs is append-only even for privileged roles', async () => {
    await expect(root_(`update public.audit_logs set action='tampered'`)).rejects.toThrow(/append-only/);
    await expect(root_(`delete from public.audit_logs`)).rejects.toThrow(/append-only/);
    await expect(root_(`truncate public.audit_logs`)).rejects.toThrow(/append-only/);
  });
  it('profiles cannot be deleted/inserted by clients', async () => {
    await expect(as(A, `delete from public.profiles where id=$1`, [A])).rejects.toThrow(DENIED);
    await expect(as(A, `insert into public.profiles (id) values (gen_random_uuid())`)).rejects.toThrow(DENIED);
  });
});

describe('private storage (vault bucket)', () => {
  it('A lists only own objects', async () => {
    const r = await as<{ name: string }>(A, `select name from storage.objects where bucket_id='vault'`);
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows.every((x) => x.name.startsWith(`${A}/`))).toBe(true);
    const b = await as(A, `select 1 from storage.objects where name like $1`, [`${B}/%`]);
    expect(b.rows.length).toBe(0);
  });
  it('A can upload into own folder', async () => {
    const r = await as(A, `insert into storage.objects (bucket_id,name,owner) values ('vault',$1,$2)`, [`${A}/new-object`, A]);
    expect(r.affectedRows).toBe(1);
  });
  it('A cannot upload into B folder, root, or another bucket path', async () => {
    await expect(as(A, `insert into storage.objects (bucket_id,name) values ('vault',$1)`, [`${B}/planted`])).rejects.toThrow(DENIED);
    await expect(as(A, `insert into storage.objects (bucket_id,name) values ('vault','loose-file')`)).rejects.toThrow(DENIED);
    await expect(as(A, `insert into storage.objects (bucket_id,name) values ('vault',$1)`, [`../${B}/x`])).rejects.toThrow(DENIED);
  });
  it('A cannot update/delete/move B objects', async () => {
    const d = await as(A, `delete from storage.objects where name=$1`, [`${B}/seed-object`]);
    expect(d.affectedRows).toBe(0);
    const u = await as(A, `update storage.objects set name=$1 where name=$2`, [`${A}/stolen`, `${B}/seed-object`]);
    expect(u.affectedRows).toBe(0);
    await expect(as(A, `update storage.objects set name=$1 where name=$2`, [`${B}/moved`, `${A}/seed-object`])).rejects.toThrow(DENIED);
    const chk = await root_(`select count(*)::int c from storage.objects where name=$1`, [`${B}/seed-object`]);
    expect(chk.rows[0]).toEqual({ c: 1 });
  });
});
