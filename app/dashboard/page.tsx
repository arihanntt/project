'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useVault } from '@/lib/vault/vault-context';
import { hasLocalVault } from '@/lib/vault/local-vault';
import { createSupabaseBrowserClient, hasSupabaseConfig } from '@/lib/supabase/client';
import { loadContacts } from '@/lib/contacts/local-contacts';

const CORE_WORKSPACES = [
  {
    num: '01',
    href: '/studio',
    title: 'Stego Studio',
    tag: 'AES · ChaCha20 · XChaCha20',
    desc: 'Hide encrypted payloads inside PNG, WAV, PDF, DOCX, or text using 13 steganographic codecs.',
  },
  {
    num: '02',
    href: '/sharing',
    title: 'Username Sharing',
    tag: 'HPKE · E2EE Note',
    desc: 'Send encrypted files plus an optional password or secret note directly to any @username.',
  },
  {
    num: '03',
    href: '/vault',
    title: 'Encrypted Vault',
    tag: 'Argon2id · Local-First',
    desc: 'Zero-knowledge notes and files encrypted in your browser before touching disk or storage.',
  },
  {
    num: '04',
    href: '/forensics',
    title: 'Forensics Lab',
    tag: 'Chi-Square · RS · Entropy',
    desc: 'Audit carriers for statistical anomalies, trailing bytes, and invisible Unicode watermarks.',
  },
];

const UTILITIES = [
  { href: '/encode', label: 'Quick Encode', sub: 'Classic v1 PNG LSB' },
  { href: '/decode', label: 'Quick Decode', sub: 'Extract v1 / v2 PNG' },
  { href: '/image-in-image', label: 'Image-in-Image', sub: 'Hide a secret image inside a cover' },
  { href: '/security', label: 'Security & 2FA', sub: 'TOTP enrollment & active sessions' },
  { href: '/settings', label: 'Preferences', sub: 'Language & auto-lock timeout' },
  { href: '/notifications', label: 'Activity Feed', sub: 'Share & security alerts' },
  { href: '/wiki', label: 'Stego Wiki', sub: 'Codec reference & limits' },
  { href: '/compare', label: 'Method Matrix', sub: 'Compare all 13 techniques' },
  { href: '/network-lab', label: 'Network Lab', sub: 'Client-side timing & traffic guide' },
];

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
    <div style={{ background: 'var(--bg)', minHeight: 'calc(100vh - 56px)' }}>
      {/* Editorial Header */}
      <div style={{ borderBottom: '1px solid var(--border)' }}>
        <div
          style={{
            maxWidth: 'var(--page-max)',
            margin: '0 auto',
            padding: '28px var(--page-px) 22px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            gap: '16px',
          }}
        >
          <div>
            <span className="label-caps" style={{ display: 'block', marginBottom: '6px' }}>
              Workspace Index
            </span>
            <h1
              style={{
                fontFamily: 'var(--sans)',
                fontWeight: 800,
                fontSize: 'clamp(28px, 4vw, 38px)',
                letterSpacing: '-0.04em',
                lineHeight: 1.02,
                color: 'var(--text-primary)',
              }}
            >
              Dashboard
            </h1>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {authChecked && !user ? (
              <Link href="/auth/login" className="btn btn-dark btn-sm">
                Sign in to sync
              </Link>
            ) : user ? (
              <span
                style={{
                  fontFamily: 'var(--mono)',
                  fontSize: '11.5px',
                  padding: '6px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border)',
                  background: 'var(--bg-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {user.email ?? 'Signed in'}
              </span>
            ) : null}

            {isUnlocked && (
              <button
                type="button"
                onClick={panicLock}
                className="btn btn-danger-outline btn-sm"
              >
                Lock Vault Now
              </button>
            )}
          </div>
        </div>
      </div>

      <div
        style={{
          maxWidth: 'var(--page-max)',
          margin: '0 auto',
          padding: '24px var(--page-px) 48px',
          display: 'flex',
          flexDirection: 'column',
          gap: '32px',
        }}
      >
        {/* Crisp 4-cell Hairline Telemetry Strip */}
        <section
          aria-label="Security status"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            overflow: 'hidden',
            background: 'var(--border)',
            gap: '1px',
          }}
        >
          <div style={{ background: 'var(--bg)', padding: '14px 16px' }}>
            <div className="label-caps">Local Vault</div>
            <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '4px', color: 'var(--text-primary)' }}>
              {isUnlocked ? 'Unlocked' : vaultExists ? 'Locked' : 'Not created'}
            </div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
              Auto-lock {Math.round(autoLockSeconds / 60)}m
            </div>
          </div>

          <div style={{ background: 'var(--bg)', padding: '14px 16px' }}>
            <div className="label-caps">2FA / MFA</div>
            <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '4px', color: 'var(--text-primary)' }}>
              {!user ? 'Local only' : mfaEnabled ? 'Verified TOTP' : 'Off'}
            </div>
            <Link href="/security" style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px', display: 'inline-block' }}>
              Manage →
            </Link>
          </div>

          <div style={{ background: 'var(--bg)', padding: '14px 16px' }}>
            <div className="label-caps">Verified Contacts</div>
            <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '4px', color: 'var(--text-primary)' }}>
              {contactCount}
            </div>
            <Link href="/sharing" style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px', display: 'inline-block' }}>
              Share by @username →
            </Link>
          </div>

          <div style={{ background: 'var(--bg)', padding: '14px 16px' }}>
            <div className="label-caps">Alerts</div>
            <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '4px', color: 'var(--text-primary)' }}>
              {unreadCount} unread
            </div>
            <Link href="/notifications" style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px', display: 'inline-block' }}>
              Open feed →
            </Link>
          </div>
        </section>

        {/* Core 01–04 Editorial Grid */}
        <section>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '12px' }}>
            <span className="label-caps">Primary Workspaces</span>
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
              100% client-side encryption
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              border: '1px solid var(--border)',
              borderRadius: '10px',
              overflow: 'hidden',
              background: 'var(--border)',
              gap: '1px',
            }}
          >
            {CORE_WORKSPACES.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                style={{
                  background: 'var(--bg)',
                  padding: '20px',
                  textDecoration: 'none',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '14px',
                  minHeight: '148px',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                      {item.num}
                    </span>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: '10.5px', color: 'var(--navy-600)', padding: '2px 7px', borderRadius: '4px', background: 'var(--accent-soft)' }}>
                      {item.tag}
                    </span>
                  </div>
                  <h2
                    style={{
                      fontFamily: 'var(--sans)',
                      fontWeight: 700,
                      fontSize: '18px',
                      letterSpacing: '-0.02em',
                      color: 'var(--text-primary)',
                      marginBottom: '6px',
                    }}
                  >
                    {item.title}
                  </h2>
                  <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    {item.desc}
                  </p>
                </div>
                <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', fontWeight: 600, color: 'var(--accent)' }}>
                  Open →
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* Compact Directory of Tools & Reference */}
        <section>
          <span className="label-caps" style={{ display: 'block', marginBottom: '12px' }}>
            Tools &amp; Reference
          </span>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
              gap: '8px',
            }}
          >
            {UTILITIES.map((u) => (
              <Link
                key={u.href}
                href={u.href}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '11px 14px',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  background: 'var(--bg-subtle)',
                  textDecoration: 'none',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{u.label}</div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '1px' }}>{u.sub}</div>
                </div>
                <span style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--text-muted)' }}>↗</span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
