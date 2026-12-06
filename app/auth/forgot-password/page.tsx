'use client';

import { useState } from 'react';
import Link from 'next/link';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const baseOrigin = (process.env.NEXT_PUBLIC_SITE_URL || window.location.origin).trim();
      const redirectTo = new URL('/auth/callback?next=/auth/reset-password', baseOrigin).toString();
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo,
      });
      if (resetErr) {
        setError(resetErr.message);
        setBusy(false);
        return;
      }
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)', padding: '48px var(--page-px)' }}>
      <div style={{ maxWidth: '440px', margin: '0 auto' }}>
        <div className="card">
          <div className="card-header">
            <span style={{ fontFamily: 'var(--sans)', fontSize: '15px', fontWeight: 700, letterSpacing: '-0.02em' }}>
              Reset password
            </span>
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
              AUTH
            </span>
          </div>

          <div style={{ padding: '24px' }}>
            {submitted ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <span className="badge badge-success" style={{ alignSelf: 'flex-start' }}>Reset requested</span>
                <p style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  If an account exists for <strong>{email}</strong>, a password reset link has been sent.
                </p>
                <Link href="/auth/login" className="btn btn-outline btn-md" style={{ alignSelf: 'flex-start' }}>
                  Back to sign in
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Enter your account email and we will send you a password reset link.
                </p>
                <div>
                  <label className="field-label" htmlFor="reset-email">Email</label>
                  <input
                    id="reset-email"
                    type="email"
                    required
                    autoComplete="email"
                    className="input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>

                {error && <div className="error-box">{error}</div>}

                <button type="submit" disabled={busy} className="btn btn-dark btn-lg" style={{ width: '100%' }}>
                  {busy ? 'Sending…' : 'Send reset link'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

