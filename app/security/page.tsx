import { Suspense } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isValidSupabaseConfig } from '@/lib/supabase/client';
import SecurityClient from '@/components/SecurityClient';

export const dynamic = 'force-dynamic';

export default async function SecurityPage() {
  if (
    !isValidSupabaseConfig(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    )
  ) {
    return (
      <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)', padding: '48px var(--page-px)' }}>
        <div className="card" style={{ maxWidth: '520px', margin: '0 auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h1 style={{ fontFamily: 'var(--serif)', fontSize: '24px', fontWeight: 800 }}>Security Center</h1>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            Account authentication (TOTP MFA, sessions, devices) requires a configured Supabase project. In the meantime, your local encrypted vault and steganography tools work offline.
          </p>
          <div style={{ display: 'flex', gap: '10px' }}>
            <Link href="/vault" className="btn btn-dark btn-sm">Open Local Vault</Link>
            <Link href="/dashboard" className="btn btn-outline btn-sm">Dashboard</Link>
          </div>
        </div>
      </div>
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/auth/login?next=/security');
  }

  return (
    <Suspense>
      <SecurityClient userEmail={user.email ?? 'Unknown'} userId={user.id} />
    </Suspense>
  );
}
