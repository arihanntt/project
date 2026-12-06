'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { validatePasswordStrength } from '@/lib/auth/password';

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pwCheck = validatePasswordStrength(password);

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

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
      const { error: updErr } = await supabase.auth.updateUser({ password });
      if (updErr) {
        setError(updErr.message);
        setBusy(false);
        return;
      }
      router.push('/security');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password update failed.');
      setBusy(false);
    }
  };

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)', padding: '48px var(--page-px)' }}>
      <div style={{ maxWidth: '440px', margin: '0 auto' }}>
        <div className="card">
          <div className="card-header">
            <span style={{ fontFamily: 'var(--sans)', fontSize: '15px', fontWeight: 700, letterSpacing: '-0.02em' }}>
              Set new password
            </span>
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
              AUTH
            </span>
          </div>
          <div style={{ padding: '24px' }}>
            <form onSubmit={handleReset} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label className="field-label" htmlFor="new-pw">New password</label>
                <input
                  id="new-pw"
                  type="password"
                  required
                  autoComplete="new-password"
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 12 characters"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="confirm-new-pw">Confirm new password</label>
                <input
                  id="confirm-new-pw"
                  type="password"
                  required
                  autoComplete="new-password"
                  className="input"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Repeat your new password"
                />
              </div>

              {error && <div className="error-box">{error}</div>}

              <button type="submit" disabled={busy} className="btn btn-dark btn-lg" style={{ width: '100%' }}>
                {busy ? 'Updating…' : 'Update password'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

