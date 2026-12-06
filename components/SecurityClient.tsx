'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';

interface SessionRow {
  id: string;
  created_at: string | null;
  updated_at: string | null;
  user_agent: string | null;
  ip: string | null;
  aal: string | null;
}

interface DeviceRow {
  id: string;
  label: string;
  created_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
}

interface SecurityEventRow {
  id: string;
  type: string;
  user_agent: string | null;
  created_at: string;
}

interface SecurityClientProps {
  userEmail: string;
  userId: string;
}

export default function SecurityClient({ userEmail, userId }: SecurityClientProps) {
  const router = useRouter();
  const params = useSearchParams();
  const reEnrollNotice = params.get('reEnrollMfa') === '1';

  const [aal, setAal] = useState<'aal1' | 'aal2' | string>('aal1');
  const [totpFactorId, setTotpFactorId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [enrollFactorId, setEnrollFactorId] = useState<string | null>(null);
  const [enrollSecret, setEnrollSecret] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [unusedBackupCount, setUnusedBackupCount] = useState<number>(0);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [deviceLabel, setDeviceLabel] = useState('');
  const [events, setEvents] = useState<SecurityEventRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    reEnrollNotice ? 'Backup code accepted and previous authenticator removed. Please enroll a new TOTP authenticator.' : null
  );

  const fetchSecurityState = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    const [{ data: aalData }, { data: factorsData }, { data: codesData }, { data: sessData }, { data: devData }, { data: evtData }] =
      await Promise.all([
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        supabase.auth.mfa.listFactors(),
        supabase.from('mfa_backup_codes').select('id, used_at'),
        supabase.rpc('list_my_sessions'),
        supabase.from('user_devices').select('id, label, created_at, last_seen_at, revoked_at').order('created_at', { ascending: false }),
        supabase.from('security_events').select('id, type, user_agent, created_at').order('created_at', { ascending: false }).limit(15),
      ]);

    const verified = (factorsData?.totp ?? []).find((f) => f.status === 'verified');
    return {
      aal: aalData?.currentLevel ?? 'aal1',
      totpFactorId: verified?.id ?? null,
      unusedBackupCount: (codesData ?? []).filter((c) => !c.used_at).length,
      sessions: (sessData as SessionRow[] | null) ?? [],
      devices: (devData as DeviceRow[] | null) ?? [],
      events: (evtData as SecurityEventRow[] | null) ?? [],
    };
  }, []);

  const loadState = useCallback(async () => {
    const next = await fetchSecurityState();
    setAal(next.aal);
    setTotpFactorId(next.totpFactorId);
    setUnusedBackupCount(next.unusedBackupCount);
    setSessions(next.sessions);
    setDevices(next.devices);
    setEvents(next.events);
  }, [fetchSecurityState]);

  useEffect(() => {
    let active = true;
    fetchSecurityState().then((next) => {
      if (!active) return;
      setAal(next.aal);
      setTotpFactorId(next.totpFactorId);
      setUnusedBackupCount(next.unusedBackupCount);
      setSessions(next.sessions);
      setDevices(next.devices);
      setEvents(next.events);
    });
    return () => {
      active = false;
    };
  }, [fetchSecurityState]);

  const startEnroll = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `StealthDrop (${new Date().toISOString().slice(0, 10)})`,
      });
      if (enrollErr || !data) {
        setError(enrollErr?.message ?? 'Could not start MFA enrollment.');
        return;
      }
      const dataUrl = await QRCode.toDataURL(data.totp.uri, { width: 200, margin: 1 });
      setEnrollFactorId(data.id);
      setEnrollSecret(data.totp.secret);
      setQrDataUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enrollment failed.');
    } finally {
      setBusy(false);
    }
  };

  const confirmEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollFactorId) return;
    setError(null);
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error: verErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId: enrollFactorId,
        code: verifyCode.trim(),
      });
      if (verErr) {
        setError('Verification code did not match. Try the current 6-digit code.');
        setBusy(false);
        return;
      }

      setEnrollFactorId(null);
      setEnrollSecret(null);
      setQrDataUrl(null);
      setVerifyCode('');

      // Automatically issue 10 single-use backup codes on MFA enrollment
      const res = await fetch('/api/auth/mfa/backup-codes', { method: 'POST' });
      const body = await res.json();
      if (res.ok && Array.isArray(body.codes)) {
        setBackupCodes(body.codes);
      }
      setNotice('TOTP two-factor authentication is now enabled.');
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const regenerateBackupCodes = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/mfa/backup-codes', { method: 'POST' });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? 'Could not regenerate backup codes.');
        return;
      }
      setBackupCodes(body.codes);
      setNotice('New backup codes generated. Previous codes are now invalid.');
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to regenerate backup codes.');
    } finally {
      setBusy(false);
    }
  };

  const unenrollTotp = async () => {
    if (!totpFactorId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: unErr } = await supabase.auth.mfa.unenroll({ factorId: totpFactorId });
      if (unErr) {
        setError(unErr.message);
        return;
      }
      setBackupCodes(null);
      setNotice('TOTP two-factor authentication removed.');
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disable MFA.');
    } finally {
      setBusy(false);
    }
  };

  const revokeSession = async (sessionId: string) => {
    setError(null);
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc('revoke_my_session', { p_session_id: sessionId });
      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }
      setNotice('Session revoked.');
      await loadState();
    } finally {
      setBusy(false);
    }
  };

  const signOutScope = async (scope: 'local' | 'others' | 'global') => {
    setError(null);
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: outErr } = await supabase.auth.signOut({ scope });
      if (outErr) {
        setError(outErr.message);
        setBusy(false);
        return;
      }
      if (scope === 'others') {
        setNotice('Signed out all other sessions.');
        await loadState();
      } else {
        router.push('/auth/login');
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: 'clamp(28px, 4vw, 44px)', letterSpacing: '-0.04em', lineHeight: 1.0 }}>
              Account Security
            </h1>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '8px' }}>
              Signed in as <strong>{userEmail}</strong> · ID <code style={{ fontFamily: 'var(--mono)', fontSize: '12px' }}>{userId.slice(0, 8)}…</code>
            </p>
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            <span className={`badge ${aal === 'aal2' ? 'badge-success' : 'badge-neutral'}`}>
              {aal.toUpperCase()}
            </span>
            <button onClick={() => signOutScope('local')} disabled={busy} className="btn btn-outline btn-sm">
              Sign out
            </button>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {error && <div className="error-box">{error}</div>}
        {notice && (
          <div style={{ background: 'var(--success-bg)', border: '1px solid var(--success)', color: 'var(--success)', borderRadius: '8px', padding: '12px 16px', fontSize: '13px' }}>
            {notice}
          </div>
        )}

        {/* TOTP MFA */}
        <div className="card">
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '15px' }}>Two-factor authentication (TOTP)</span>
            <span className={`badge ${totpFactorId ? 'badge-success' : 'badge-neutral'}`}>
              {totpFactorId ? 'Enabled' : 'Not enrolled'}
            </span>
          </div>
          <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {!totpFactorId && !qrDataUrl && (
              <>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  <strong>Why turn this on?</strong> Even if someone steals your password, they cannot log in without the 6-digit code from your phone&apos;s authenticator app (like Google Authenticator or 1Password). QR codes are generated locally in your browser.
                </p>
                <button onClick={startEnroll} disabled={busy} className="btn btn-dark btn-md" style={{ alignSelf: 'flex-start' }}>
                  Enable TOTP MFA
                </button>
              </>
            )}

            {qrDataUrl && (
              <form onSubmit={confirmEnroll} style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '420px' }}>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Scan this QR code in your authenticator app, then enter the 6-digit code to confirm.
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrDataUrl} alt="TOTP QR code" width={200} height={200} style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '8px', background: '#fff' }} />
                {enrollSecret && (
                  <div style={{ fontFamily: 'var(--mono)', fontSize: '12px', background: 'var(--bg-subtle)', padding: '10px 12px', borderRadius: '6px', border: '1px solid var(--border)', wordBreak: 'break-all' }}>
                    Secret: {enrollSecret}
                  </div>
                )}
                <div>
                  <label className="field-label" htmlFor="enroll-verify">6-digit verification code</label>
                  <input
                    id="enroll-verify"
                    type="text"
                    inputMode="numeric"
                    required
                    className="input"
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                    placeholder="000000"
                    style={{ fontFamily: 'var(--mono)', letterSpacing: '0.18em' }}
                  />
                </div>
                <button type="submit" disabled={busy} className="btn btn-dark btn-md" style={{ alignSelf: 'flex-start' }}>
                  Verify and activate
                </button>
              </form>
            )}

            {totpFactorId && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <p style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>
                  Authenticator app active. Remaining unused backup codes: <strong>{unusedBackupCount}</strong>.
                </p>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <button onClick={regenerateBackupCodes} disabled={busy || aal !== 'aal2'} className="btn btn-outline btn-sm">
                    Regenerate backup codes
                  </button>
                  <button onClick={unenrollTotp} disabled={busy || aal !== 'aal2'} className="btn btn-outline btn-sm" style={{ color: 'var(--danger)' }}>
                    Disable TOTP MFA
                  </button>
                </div>
                {aal !== 'aal2' && (
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Sign out and sign back in with your TOTP code to reach AAL2 before changing MFA settings.
                  </p>
                )}
              </div>
            )}

            {backupCodes && (
              <div style={{ background: 'var(--warning-bg)', border: '1px solid var(--warning)', borderRadius: '8px', padding: '16px' }}>
                <p style={{ fontSize: '13px', fontWeight: 700, color: 'var(--warning)', marginBottom: '10px' }}>
                  Save these single-use backup codes now — they will not be shown again.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '8px', fontFamily: 'var(--mono)', fontSize: '13px' }}>
                  {backupCodes.map((c) => (
                    <div key={c} style={{ background: '#fff', padding: '6px 10px', borderRadius: '4px', border: '1px solid var(--border)' }}>
                      {c}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Active Sessions */}
        <div className="card">
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '15px' }}>Active sessions ({sessions.length})</span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button onClick={() => signOutScope('others')} disabled={busy} className="btn btn-outline btn-sm">
                Revoke other sessions
              </button>
              <button onClick={() => signOutScope('global')} disabled={busy} className="btn btn-outline btn-sm" style={{ color: 'var(--danger)' }}>
                Sign out everywhere
              </button>
            </div>
          </div>
          <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {sessions.length === 0 ? (
              <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No active session rows returned.</p>
            ) : (
              sessions.map((s) => (
                <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '12px 14px', border: '1px solid var(--border)', borderRadius: '8px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 600 }}>
                      {s.user_agent ? s.user_agent.slice(0, 72) : 'Unknown client'}
                    </span>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                      IP: {s.ip ?? 'unknown'} · {(s.aal ?? 'aal1').toUpperCase()} · Updated {s.updated_at ? new Date(s.updated_at).toLocaleString() : '—'}
                    </span>
                  </div>
                  <button onClick={() => revokeSession(s.id)} disabled={busy} className="btn btn-outline btn-sm">
                    Revoke
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Enrolled Devices */}
        <div className="card">
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '15px' }}>Enrolled devices ({devices.length})</span>
          </div>
          <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!deviceLabel.trim()) return;
                setBusy(true);
                const supabase = createSupabaseBrowserClient();
                const { error: devErr } = await supabase
                  .from('user_devices')
                  .insert({ user_id: userId, label: deviceLabel.trim().slice(0, 64), last_seen_at: new Date().toISOString() });
                if (devErr) setError(devErr.message);
                else {
                  setDeviceLabel('');
                  await loadState();
                }
                setBusy(false);
              }}
              style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}
            >
              <input
                type="text"
                className="input"
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                placeholder="Register this device (e.g. Work Laptop)"
                maxLength={64}
                style={{ flex: 1, minWidth: '220px', padding: '8px 12px', fontSize: '13px' }}
              />
              <button type="submit" disabled={busy} className="btn btn-dark btn-sm">Enroll device</button>
            </form>

            {devices.length === 0 ? (
              <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No devices enrolled yet.</p>
            ) : (
              devices.map((d) => (
                <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '12px 14px', border: '1px solid var(--border)', borderRadius: '8px' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '13px' }}>{d.label}</div>
                    <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                      Added {new Date(d.created_at).toLocaleDateString()} {d.revoked_at ? `· Revoked ${new Date(d.revoked_at).toLocaleDateString()}` : '· Active'}
                    </div>
                  </div>
                  {!d.revoked_at && (
                    <button
                      onClick={async () => {
                        setBusy(true);
                        const supabase = createSupabaseBrowserClient();
                        await supabase.from('user_devices').update({ revoked_at: new Date().toISOString() }).eq('id', d.id);
                        await loadState();
                        setBusy(false);
                      }}
                      disabled={busy}
                      className="btn btn-outline btn-sm"
                      style={{ color: 'var(--danger)' }}
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Security Events */}
        <div className="card">
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '15px' }}>Recent security events</span>
          </div>
          <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {events.length === 0 ? (
              <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No security events recorded yet.</p>
            ) : (
              events.map((ev) => (
                <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', border: '1px solid var(--border)', borderRadius: '6px', fontSize: '13px' }}>
                  <span style={{ fontFamily: 'var(--mono)', fontWeight: 600 }}>{ev.type}</span>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                    {new Date(ev.created_at).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

