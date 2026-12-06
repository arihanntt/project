'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { validatePasswordStrength } from '@/lib/auth/password';

export default function SignupPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const pwCheck = validatePasswordStrength(password);

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUser = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,32}$/.test(cleanUser)) {
      setError('Username must be 3–32 lowercase letters, numbers, or underscores.');
      return;
    }

    if (!pwCheck.valid) {
      setError(pwCheck.errors.join(' '));
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const baseOrigin = (process.env.NEXT_PUBLIC_SITE_URL || window.location.origin).trim();
      const emailRedirectTo = new URL('/auth/callback', baseOrigin).toString();
      const { data, error: signUpErr } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo,
          data: { username: cleanUser },
        },
      });

      if (signUpErr) {
        setError(signUpErr.message);
        setBusy(false);
        return;
      }

      if (data.session) {
        router.push('/security');
        router.refresh();
        return;
      }

      setSentTo(email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed.');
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
              Create account
            </span>
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
              AUTH
            </span>
          </div>

          <div style={{ padding: '24px' }}>
            {sentTo ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <span className="badge badge-success" style={{ alignSelf: 'flex-start' }}>Verification email sent</span>
                <p style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  Check <strong>{sentTo}</strong> and open the verification link to activate your account.
                </p>
                <Link href="/auth/login" className="btn btn-outline btn-md" style={{ alignSelf: 'flex-start' }}>
                  Back to sign in
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSignup} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <label className="field-label" htmlFor="signup-username">Username (for sharing)</label>
                  <input
                    id="signup-username"
                    type="text"
                    required
                    autoComplete="username"
                    className="input"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                    placeholder="alice_42 (lowercase, 3–32 chars)"
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="signup-email">Email</label>
                  <input
                    id="signup-email"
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
                  <label className="field-label" htmlFor="signup-password">Account password</label>
                  <input
                    id="signup-password"
                    type="password"
                    required
                    autoComplete="new-password"
                    className="input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 12 characters"
                  />
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px', lineHeight: 1.4 }}>
                    Minimum 12 characters with uppercase, lowercase, and a number. Note: your future Vault passphrase will be separate from this login password.
                  </p>
                </div>

                <div>
                  <label className="field-label" htmlFor="signup-confirm">Confirm password</label>
                  <input
                    id="signup-confirm"
                    type="password"
                    required
                    autoComplete="new-password"
                    className="input"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder="Repeat your password"
                  />
                </div>

                {error && <div className="error-box">{error}</div>}

                <button type="submit" disabled={busy} className="btn btn-dark btn-lg" style={{ width: '100%' }}>
                  {busy ? 'Creating account…' : 'Create account'}
                </button>

                <div style={{ fontSize: '13px', color: 'var(--text-secondary)', textAlign: 'center', paddingTop: '6px' }}>
                  Already have an account?{' '}
                  <Link href="/auth/login" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Sign in</Link>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

