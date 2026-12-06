'use client';

import { useEffect, useState } from 'react';
import MaturityBadge from '@/components/MaturityBadge';
import { useVault } from '@/lib/vault/vault-context';
import { clearLocalVaultAll } from '@/lib/vault/local-vault';
import { createSupabaseBrowserClient, hasSupabaseConfig } from '@/lib/supabase/client';
import { MESSAGES } from '@/lib/i18n/messages';

export default function SettingsPage() {
  const { user, autoLockSeconds, setAutoLockSeconds, panicLock, locale, setLocale: setAppLocale, t } = useVault();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [localeInput, setLocaleInput] = useState<'en' | 'hi'>(locale);
  const [timeoutInput, setTimeoutInput] = useState(String(autoLockSeconds));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !hasSupabaseConfig()) return;
    let active = true;
    const supabase = createSupabaseBrowserClient();
    Promise.all([
      supabase.from('profiles').select('username, display_name').eq('id', user.id).maybeSingle(),
      supabase.from('user_preferences').select('locale, auto_lock_seconds').eq('user_id', user.id).maybeSingle(),
    ]).then(([profRes, prefRes]) => {
      if (!active) return;
      if (profRes.data) {
        setUsername(profRes.data.username ?? '');
        setDisplayName(profRes.data.display_name ?? '');
      }
      if (prefRes.data) {
        const l = (prefRes.data.locale as 'en' | 'hi') ?? 'en';
        setLocaleInput(l);
        setAppLocale(l);
        if (typeof prefRes.data.auto_lock_seconds === 'number') {
          setAutoLockSeconds(prefRes.data.auto_lock_seconds);
        }
      }
    });
    return () => {
      active = false;
    };
  }, [user, setAutoLockSeconds, setAppLocale]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const parsedTimeout = Math.max(30, Math.min(86400, Number(timeoutInput) || 300));
    if (username && !/^[a-z0-9_]{3,32}$/.test(username)) {
      setError('Username must be 3–32 lowercase letters, numbers, or underscores.');
      return;
    }

    setBusy(true);
    try {
      setAutoLockSeconds(parsedTimeout);
      setAppLocale(localeInput);

      if (user && hasSupabaseConfig()) {
        const supabase = createSupabaseBrowserClient();
        const [pErr, prefErr] = await Promise.all([
          supabase
            .from('profiles')
            .update({ username: username || null, display_name: displayName || null })
            .eq('id', user.id),
          supabase
            .from('user_preferences')
            .upsert({ user_id: user.id, locale: localeInput, auto_lock_seconds: parsedTimeout }),
        ]);
        if (pErr.error) throw pErr.error;
        if (prefErr.error) throw prefErr.error;
      }

      setNotice(MESSAGES[localeInput].settings.saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearLocalVault = async () => {
    if (!window.confirm('Erase all locally stored encrypted vault items and keys in this browser? This cannot be undone.')) {
      return;
    }
    panicLock();
    await clearLocalVaultAll();
    setNotice('Local browser vault erased.');
  };

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <span className="label-caps">Preferences</span>
            <MaturityBadge level="BETA" />
          </div>
          <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: 'clamp(28px, 4vw, 44px)', letterSpacing: '-0.04em', lineHeight: 1.0 }}>
            {t.settings.title}
          </h1>
        </div>
      </div>

      <div style={{ maxWidth: '680px', margin: '0 auto', padding: '32px var(--page-px)', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {error && <div className="error-box">{error}</div>}
        {notice && (
          <div style={{ background: 'var(--success-bg)', border: '1px solid var(--success)', color: 'var(--success)', borderRadius: '8px', padding: '12px 16px', fontSize: '13px' }}>
            {notice}
          </div>
        )}

        <form onSubmit={handleSave} className="card">
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '15px' }}>Profile & Security Preferences</span>
          </div>
          <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label className="field-label" htmlFor="set-username">Username</label>
              <input id="set-username" type="text" className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="lowercase_handle" disabled={!user} />
              {!user && <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Sign in to claim a server username.</p>}
            </div>
            <div>
              <label className="field-label" htmlFor="set-display">Display name</label>
              <input id="set-display" type="text" className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your name" disabled={!user} />
            </div>
            <div>
              <label className="field-label" htmlFor="set-locale">Language (i18n)</label>
              <select id="set-locale" className="input" value={localeInput} onChange={(e) => setLocaleInput(e.target.value as 'en' | 'hi')}>
                <option value="en">English (en)</option>
                <option value="hi">हिन्दी — Hindi (hi)</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="set-autolock">Vault auto-lock idle timeout (seconds, 30–86400)</label>
              <input id="set-autolock" type="number" min={30} max={86400} className="input" value={timeoutInput} onChange={(e) => setTimeoutInput(e.target.value)} />
            </div>
            <button type="submit" disabled={busy} className="btn btn-dark btn-md" style={{ alignSelf: 'flex-start' }}>
              {busy ? 'Saving…' : 'Save Settings'}
            </button>
          </div>
        </form>

        <div className="card">
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '15px', color: 'var(--danger)' }}>Local Data Reset</span>
          </div>
          <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Permanently erase the local IndexedDB encrypted vault and key wrappers stored in this browser.
            </p>
            <button onClick={handleClearLocalVault} className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start', color: 'var(--danger)', borderColor: 'var(--danger)' }}>
              Erase Local Vault
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
