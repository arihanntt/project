'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import MaturityBadge from '@/components/MaturityBadge';
import { useVault } from '@/lib/vault/vault-context';
import { hasLocalVault } from '@/lib/vault/local-vault';
import { createSupabaseBrowserClient, hasSupabaseConfig } from '@/lib/supabase/client';
import { loadContacts } from '@/lib/contacts/local-contacts';

export default function DashboardPage() {
  const { user, authChecked, isUnlocked, autoLockSeconds, panicLock } = useVault();
  const [vaultExists, setVaultExists] = useState(false);
  const [mfaEnabled, setMfaEnabled] = useState<boolean | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [contactCount, setContactCount] = useState(0);

  useEffect(() => {
    let active = true;
    hasLocalVault().then((exists) => {
      if (active) setVaultExists(exists);
    });
    Promise.resolve().then(() => {
      if (active) setContactCount(loadContacts().length);
    });

    if (user && hasSupabaseConfig()) {
      const supabase = createSupabaseBrowserClient();
      Promise.all([
        supabase.auth.mfa.listFactors(),
        supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null),
      ])
        .then(([factorsRes, notifRes]) => {
          if (!active) return;
          const verified = (factorsRes.data?.totp ?? []).some((f) => f.status === 'verified');
          setMfaEnabled(verified);
          setUnreadCount(notifRes.count ?? 0);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [user]);

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div
          style={{
            maxWidth: 'var(--page-max)',
            margin: '0 auto',
            padding: '32px var(--page-px)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            gap: '16px',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <span className="label-caps">Account Portal</span>
              <MaturityBadge level="BETA" />
            </div>
            <h1
              style={{
                fontFamily: 'var(--serif)',
                fontWeight: 800,
                fontSize: 'clamp(28px, 4vw, 44px)',
                letterSpacing: '-0.04em',
                lineHeight: 1.0,
              }}
            >
              Dashboard
            </h1>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '8px' }}>
              {!authChecked
                ? 'Checking session…'
                : user
                ? `Signed in as ${user.email}`
                : 'Local-only mode active (no account required for client-side encryption or local vault).'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            {isUnlocked && (
              <button onClick={panicLock} className="btn btn-outline btn-sm" style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}>
                Panic Lock Vault
              </button>
            )}
            <Link href="/vault" className="btn btn-dark btn-md">
              {isUnlocked ? 'Open Vault' : 'Unlock Vault'}
            </Link>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '20px var(--page-px)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Beginner 3-step Quick Start */}
        <div className="card" style={{ padding: '16px 20px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', background: '#fff' }}>
          <div>
            <div className="label-caps" style={{ marginBottom: '4px' }}>1 · Hide a secret</div>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Use <Link href="/studio" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Studio</Link> to lock and hide messages inside images, text, audio, or PDFs.
            </p>
          </div>
          <div>
            <div className="label-caps" style={{ marginBottom: '4px' }}>2 · Store privately</div>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Save sensitive files in your <Link href="/vault" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Encrypted Vault</Link>. Only your Vault Passphrase can unlock them.
            </p>
          </div>
          <div>
            <div className="label-caps" style={{ marginBottom: '4px' }}>3 · Stay protected</div>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Turn on <Link href="/security" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>2-Step Login (MFA)</Link> and verify friends&apos; <Link href="/sharing" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Safety Numbers</Link> before sharing.
            </p>
          </div>
        </div>

        {/* Status summary cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '16px' }}>
          <div className="card" style={{ padding: '20px' }}>
            <div className="label-caps" style={{ marginBottom: '8px' }}>Local Encrypted Vault</div>
            <div style={{ fontSize: '20px', fontWeight: 700, marginBottom: '6px' }}>
              {!vaultExists ? 'Not initialized' : isUnlocked ? 'Unlocked' : 'Locked'}
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
              Auto-lock idle timeout: {Math.round(autoLockSeconds / 60)} min
            </p>
            <Link href="/vault" style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {vaultExists ? 'Manage vault →' : 'Create vault →'}
            </Link>
          </div>

          <div className="card" style={{ padding: '20px' }}>
            <div className="label-caps" style={{ marginBottom: '8px' }}>Account & MFA</div>
            <div style={{ fontSize: '20px', fontWeight: 700, marginBottom: '6px' }}>
              {!user ? 'Signed out' : mfaEnabled ? 'TOTP Enabled' : 'Password Only'}
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
              {user ? 'Manage TOTP, backup codes, devices & sessions' : 'Sign in when backend auth is connected'}
            </p>
            <Link href={user ? '/security' : '/auth/login'} style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {user ? 'Security center →' : 'Sign in →'}
            </Link>
          </div>

          <div className="card" style={{ padding: '20px' }}>
            <div className="label-caps" style={{ marginBottom: '8px' }}>Verified Contacts</div>
            <div style={{ fontSize: '20px', fontWeight: 700, marginBottom: '6px' }}>
              {contactCount} {contactCount === 1 ? 'contact' : 'contacts'}
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
              SHA-256 safety numbers stored locally
            </p>
            <Link href="/sharing" style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
              Sharing & contacts →
            </Link>
          </div>

          <div className="card" style={{ padding: '20px' }}>
            <div className="label-caps" style={{ marginBottom: '8px' }}>Notifications</div>
            <div style={{ fontSize: '20px', fontWeight: 700, marginBottom: '6px' }}>
              {unreadCount} unread
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
              Security alerts & share events
            </p>
            <Link href="/notifications" style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
              View notifications →
            </Link>
          </div>
        </div>

        {/* Quick actions */}
        <div className="card">
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '15px' }}>Workspaces & Account</span>
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>⌘K</span>
          </div>
          <div style={{ padding: '20px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            {[
              { href: '/encode', title: 'Embed & Encrypt', desc: 'Hide encrypted text inside PNG/JPEG/WEBP', badge: 'STABLE' as const },
              { href: '/decode', title: 'Extract & Decrypt', desc: 'Recover and authenticate hidden payloads', badge: 'STABLE' as const },
              { href: '/analysis', title: 'Steganalysis Lab', desc: 'Inspect MSE, PSNR, and pixel diffs', badge: 'STABLE' as const },
              { href: '/vault', title: 'Encrypted Vault', desc: 'Zero-knowledge browser storage with recovery key', badge: 'BETA' as const },
              { href: '/sharing', title: 'Sharing Center', desc: 'Contacts, safety numbers & share controls', badge: 'BETA' as const },
              { href: '/settings', title: 'Settings', desc: 'Profile, language, auto-lock & data export', badge: 'BETA' as const },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  padding: '16px',
                  borderRadius: '8px',
                  border: '1px solid var(--border)',
                  textDecoration: 'none',
                  color: 'inherit',
                  background: '#fff',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontWeight: 700, fontSize: '14px' }}>{item.title}</span>
                  <MaturityBadge level={item.badge} />
                </div>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{item.desc}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
