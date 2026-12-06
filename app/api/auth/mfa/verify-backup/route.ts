import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { normalizeBackupCode, verifyBackupCodeHash } from '@/lib/auth/backup-codes';

function fromByteaHex(val: string): Buffer {
  return Buffer.from(val.startsWith('\\x') ? val.slice(2) : val, 'hex');
}

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser();

  if (userErr || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { code?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const candidate = typeof body.code === 'string' ? body.code : '';
  if (normalizeBackupCode(candidate).length !== 12) {
    return NextResponse.json({ error: 'Invalid backup code.' }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: rows, error: selErr } = await admin
    .from('mfa_backup_codes')
    .select('id, code_hash, salt')
    .eq('user_id', user.id)
    .is('used_at', null);

  if (selErr || !rows || rows.length === 0) {
    return NextResponse.json({ error: 'Invalid backup code.' }, { status: 401 });
  }

  let matchedId: string | null = null;
  for (const row of rows) {
    const saltBuf = fromByteaHex(row.salt as string);
    const hashBuf = fromByteaHex(row.code_hash as string);
    if (verifyBackupCodeHash(candidate, saltBuf, hashBuf)) {
      matchedId = row.id as string;
      break;
    }
  }

  if (!matchedId) {
    return NextResponse.json({ error: 'Invalid backup code.' }, { status: 401 });
  }

  // Atomic single-use consumption
  const { data: updated, error: updErr } = await admin
    .from('mfa_backup_codes')
    .update({ used_at: new Date().toISOString() })
    .eq('id', matchedId)
    .is('used_at', null)
    .select('id');

  if (updErr || !updated || updated.length === 0) {
    return NextResponse.json({ error: 'Backup code already used.' }, { status: 409 });
  }

  // Remove lost TOTP factor(s) so user can complete sign-in and re-enroll a new authenticator.
  const { data: factors } = await admin.auth.admin.mfa.listFactors({ userId: user.id });
  for (const f of factors?.factors ?? []) {
    await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: user.id });
  }

  await Promise.all([
    admin.from('security_events').insert({ user_id: user.id, type: 'mfa_backup_code_used' }),
    admin.from('audit_logs').insert({ actor_id: user.id, action: 'mfa_backup_code_used' }),
  ]);

  return NextResponse.json({
    ok: true,
    note: 'Backup code accepted. Your previous TOTP factor was removed — please re-enroll MFA in Security.',
  });
}

