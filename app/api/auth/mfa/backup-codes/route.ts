import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { generateBackupCodes, hashBackupCode } from '@/lib/auth/backup-codes';

function toByteaHex(buf: Buffer): string {
  return `\\x${buf.toString('hex')}`;
}

export async function POST() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser();

  if (userErr || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [{ data: aal }, { data: factors }] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);

  const verifiedTotp = (factors?.totp ?? []).filter((f) => f.status === 'verified');
  if (verifiedTotp.length === 0) {
    return NextResponse.json(
      { error: 'Enroll and verify TOTP MFA before generating backup codes.' },
      { status: 400 }
    );
  }

  if (aal?.currentLevel !== 'aal2') {
    return NextResponse.json(
      { error: 'Step-up MFA verification (AAL2) required.' },
      { status: 403 }
    );
  }

  const codes = generateBackupCodes(10);
  const rows = codes.map((c) => {
    const { hash, salt } = hashBackupCode(c);
    return {
      user_id: user.id,
      code_hash: toByteaHex(hash),
      salt: toByteaHex(salt),
    };
  });

  const admin = createSupabaseAdminClient();
  const { error: delErr } = await admin
    .from('mfa_backup_codes')
    .delete()
    .eq('user_id', user.id);

  if (delErr) {
    return NextResponse.json({ error: 'Failed to rotate backup codes.' }, { status: 500 });
  }

  const { error: insErr } = await admin.from('mfa_backup_codes').insert(rows);
  if (insErr) {
    return NextResponse.json({ error: 'Failed to store backup codes.' }, { status: 500 });
  }

  await Promise.all([
    admin.from('security_events').insert({ user_id: user.id, type: 'mfa_backup_codes_generated' }),
    admin.from('audit_logs').insert({ actor_id: user.id, action: 'mfa_backup_codes_generated' }),
  ]);

  return NextResponse.json({ codes });
}

