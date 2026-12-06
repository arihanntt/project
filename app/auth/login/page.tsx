'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { sanitizeNextPath } from '@/lib/auth/redirect';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const nextPath = sanitizeNextPath(params.get('next'), '/security');
  const callbackError = params.get('error');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaStep, setMfaStep] = useState(false);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [useBackup, setUseBackup] = useState(false);
  const [backupCode, setBackupCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    callbackError === 'verification_failed'
      ? 'Verification link is invalid or expired. Please try again.'
      : null
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error: signErr } = await supabase.auth.signInWithPassword({ email, password });
      if (signErr) {
        setError(signErr.message);
        setBusy(false);
        return;
      }

      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.nextLevel === 'aal2' && aal?.currentLevel !== 'aal2') {
        const { data: factors } = await supabase.auth.mfa.listFactors();
        const totp = (factors?.totp ?? []).find((f) => f.status === 'verified');
        if (totp) {
          setFactorId(totp.id);
          setMfaStep(true);
          setBusy(false);
          return;
        }
      }

      router.push(nextPath);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTotpVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    setError(null);
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error: mfaErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: totpCode.trim(),
      });
      if (mfaErr) {
        setError('Invalid authenticator code.');
        setBusy(false);
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA verification failed.');
      setBusy(false);
    }
  };

  const handleBackupVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);

    try {
      const res = await fetch('/api/auth/mfa/verify-backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: backupCode }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? 'Invalid backup code.');
        setBusy(false);
        return;
      }
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.refreshSession();
      router.push('/security?reEnrollMfa=1');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup code verification failed.');
      setBusy(false);
    }
  };

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)', padding: '48px var(--page-px)' }}>
      <div style={{ maxWidth: '440px', margin: '0 auto' }}>
        <div className="card">
          <div className="card-header">
            <span style={{ fontFamily: 'var(--sans)', fontSize: '15px', fontWeight: 700, letterSpacing: '-0.02em' }}>
              {mfaStep ? 'Two-factor verification' : 'Sign in'}
            </span>
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
              AUTH
            </span>
          </div>

          <div style={{ padding: '24px' }}>
            {!mfaStep ? (
              <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <label className="field-label" htmlFor="login-email">Email</label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    className="input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="login-password">Password</label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    className="input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Your account password"
                  />
                </div>

                {error && <div className="error-box">{error}</div>}

                <button type="submit" disabled={busy} className="btn btn-primary btn-lg" style={{ width: '100%' }}>
                  {busy ? 'Signing in…' : 'Sign in'}
                </button>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: 'var(--text-secondary)', paddingTop: '6px' }}>
                  <Link href="/auth/forgot-password" style={{ color: 'var(--text-secondary)' }}>Forgot password?</Link>
                  <Link href="/auth/signup" style={{ color: 'var(--accent)', fontWeight: 600 }}>Create account</Link>
                </div>
              </form>
            ) : !useBackup ? (
              <form onSubmit={handleTotpVerify} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Enter the 6-digit code from your authenticator app.
                </p>
                <div>
                  <label className="field-label" htmlFor="totp-code">Authenticator code</label>
                  <input
                    id="totp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    className="input"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="000000"
                    style={{ fontFamily: 'var(--mono)', letterSpacing: '0.18em' }}
                  />
                </div>

                {error && <div className="error-box">{error}</div>}

                <button type="submit" disabled={busy} className="btn btn-primary btn-lg" style={{ width: '100%' }}>
                  {busy ? 'Verifying…' : 'Verify code'}
                </button>

                <button
                  type="button"
                  onClick={() => { setUseBackup(true); setError(null); }}
                  className="btn btn-ghost btn-sm"
                  style={{ alignSelf: 'center' }}
                >
                  Use a backup recovery code instead
                </button>
              </form>
            ) : (
              <form onSubmit={handleBackupVerify} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Enter one of your single-use backup codes (XXXX-XXXX-XXXX). Using a backup code removes your lost authenticator so you can enroll a new one.
                </p>
                <div>
                  <label className="field-label" htmlFor="backup-code">Backup code</label>
                  <input
                    id="backup-code"
                    type="text"
                    required
                    className="input"
                    value={backupCode}
                    onChange={(e) => setBackupCode(e.target.value)}
                    placeholder="ABCD-EFGH-JKLM"
                    style={{ fontFamily: 'var(--mono)' }}
                  />
                </div>

                {error && <div className="error-box">{error}</div>}

                <button type="submit" disabled={busy} className="btn btn-dark btn-lg" style={{ width: '100%' }}>
                  {busy ? 'Verifying…' : 'Verify backup code'}
                </button>

                <button
                  type="button"
                  onClick={() => { setUseBackup(false); setError(null); }}
                  className="btn btn-ghost btn-sm"
                  style={{ alignSelf: 'center' }}
                >
                  Back to authenticator code
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

