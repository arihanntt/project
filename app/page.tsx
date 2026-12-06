'use client';

import Link from 'next/link';
import MaturityBadge from '@/components/MaturityBadge';
import { useVault } from '@/lib/vault/vault-context';

const WORKSPACES = [
  { href: '/studio', title: 'Multi-Media Studio', badge: 'BETA' as const, desc: 'Hide & reveal secrets in images, text, WAV audio, video frames, and PDF/DOCX files with guided defaults.' },
  { href: '/encode', title: 'Quick Image Encode', badge: 'STABLE' as const, desc: 'Hide a secret message inside a single PNG, JPEG, or WEBP image and download a clean PNG.' },
  { href: '/decode', title: 'Quick Image Decode', badge: 'STABLE' as const, desc: 'Upload a StealthDrop image and enter your password to unlock and read the hidden message.' },
  { href: '/image-in-image', title: 'Image in Image', badge: 'STABLE' as const, desc: 'Conceal an entire secret picture inside another ordinary cover image.' },
  { href: '/forensics', title: 'Forensics & Analysis', badge: 'BETA' as const, desc: 'Measure detectability (Chi-square, RS/SPA), inspect bit-planes, PNG chunks, and trailing data.' },
  { href: '/vault', title: 'Encrypted Vault', badge: 'BETA' as const, desc: 'Store files and notes encrypted in your browser with a separate Vault Passphrase and Recovery Key.' },
  { href: '/sharing', title: 'Sharing & Contacts', badge: 'BETA' as const, desc: 'Verify friends’ public keys using SHA-256 Safety Numbers before sharing.' },
  { href: '/security', title: 'Account & 2FA', badge: 'STABLE' as const, desc: 'Set up authenticator-app 2FA, one-time backup codes, active sessions, and enrolled devices.' },
];

export default function HomePage() {
  const { t } = useVault();
  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 56px)' }}>
      {/* Hero */}
      <section style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '40px var(--page-px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <span className="label-caps">StealthDrop Secure</span>
            <MaturityBadge level="STABLE" />
          </div>
          <h1
            className="display"
            style={{
              fontSize: 'clamp(34px, 5vw, 56px)',
              fontWeight: 800,
              letterSpacing: '-0.04em',
              maxWidth: '820px',
              marginBottom: '14px',
            }}
          >
            {t.home.heroTitle}
          </h1>
          <p style={{ fontSize: '15px', color: 'var(--text-secondary)', maxWidth: '640px', lineHeight: 1.6, marginBottom: '22px' }}>
            {t.home.heroSubtitle}
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <Link href="/studio" className="btn btn-dark btn-lg">
              {t.home.ctaStudio}
            </Link>
            <Link href="/encode" className="btn btn-outline btn-lg">
              {t.home.ctaEncode}
            </Link>
            <Link href="/decode" className="btn btn-outline btn-lg">
              {t.home.ctaDecode}
            </Link>
            <Link href="/vault" className="btn btn-ghost btn-lg">
              {t.home.ctaVault}
            </Link>
          </div>
        </div>
      </section>

      <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '24px var(--page-px)', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {/* Steganography vs Encryption side-by-side */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
          <div className="card" style={{ padding: '18px 20px' }}>
            <div className="label-caps" style={{ marginBottom: '6px' }}>What is Encryption?</div>
            <h2 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '6px' }}>Locks the message</h2>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Encryption (AES-256-GCM / ChaCha20) scrambles your text so nobody without your password can read it — even if they find the file.
            </p>
          </div>
          <div className="card" style={{ padding: '18px 20px' }}>
            <div className="label-caps" style={{ marginBottom: '6px' }}>What is Steganography?</div>
            <h2 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '6px' }}>Hides that a message exists</h2>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Steganography tucks that scrambled data inside an ordinary photo, audio clip, text, or PDF so it looks and opens like a normal file.
            </p>
          </div>
        </div>

        {/* All Workspaces */}
        <div className="card">
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '14px' }}>Everything you can do</span>
            <div style={{ display: 'flex', gap: '10px', fontSize: '12px' }}>
              <Link href="/wiki" style={{ color: 'var(--text-secondary)' }}>Wiki &amp; Formats</Link>
              <Link href="/compare" style={{ color: 'var(--text-secondary)' }}>Compare Tools</Link>
              <Link href="/network-lab" style={{ color: 'var(--text-secondary)' }}>Network Lab</Link>
            </div>
          </div>
          <div style={{ padding: '16px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
            {WORKSPACES.map((w) => (
              <Link
                key={w.href}
                href={w.href}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  padding: '14px',
                  borderRadius: '8px',
                  border: '1px solid var(--border)',
                  textDecoration: 'none',
                  color: 'inherit',
                  background: '#fff',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <strong style={{ fontSize: '14px' }}>{w.title}</strong>
                  <MaturityBadge level={w.badge} />
                </div>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{w.desc}</span>
              </Link>
            ))}
          </div>
        </div>

        {/* Honest limitations */}
        <div className="card" style={{ padding: '16px 20px', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          <strong style={{ color: 'var(--text-primary)' }}>Honest security notes:</strong> Send hidden-image PNGs as original files (social apps compress images and erase LSB data). If you lose both your Vault Passphrase and Recovery Key, encrypted vault items cannot be recovered. StealthDrop Secure has not undergone a formal third-party security audit.
        </div>
      </div>
    </div>
  );
}
