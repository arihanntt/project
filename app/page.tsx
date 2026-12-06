'use client';

import Link from 'next/link';
import MaturityBadge from '@/components/MaturityBadge';
import PipelineDiagram from '@/components/PipelineDiagram';
import { useVault } from '@/lib/vault/vault-context';

const WORKSPACES = [
  { href: '/encode', num: '01', title: 'Quick Image Encode', badge: 'STABLE' as const, desc: 'Hide an encrypted message inside a single PNG, JPEG, or WEBP image.' },
  { href: '/decode', num: '02', title: 'Quick Image Decode', badge: 'STABLE' as const, desc: 'Authenticate and extract hidden messages from any StealthDrop PNG.' },
  { href: '/studio', num: '03', title: 'Multi-Media Studio', badge: 'BETA' as const, desc: 'Hide secrets in PNG, WAV audio, text, PDF, DOCX, and video frames.' },
  { href: '/image-in-image', num: '04', title: 'Image in Image', badge: 'STABLE' as const, desc: 'Conceal an entire secret picture inside another cover photo.' },
  { href: '/forensics', num: '05', title: 'Forensics & Analysis', badge: 'BETA' as const, desc: 'Inspect Chi-square, RS/SPA detectability, bit-planes, and PNG chunks.' },
  { href: '/vault', num: '06', title: 'Encrypted Vault', badge: 'BETA' as const, desc: 'Client-side encrypted notes and files with Recovery Key.' },
  { href: '/sharing', num: '07', title: 'Sharing & Contacts', badge: 'BETA' as const, desc: 'Send E2EE files + secret notes by @username with Safety Numbers.' },
  { href: '/security', num: '08', title: 'Account & 2FA', badge: 'STABLE' as const, desc: 'TOTP 2FA, one-time backup codes, and active session controls.' },
];

export default function HomePage() {
  const { t } = useVault();

  return (
    <div style={{ background: 'var(--bg)', minHeight: 'calc(100vh - 60px)' }}>
      {/* Asymmetric Neo-Brutalist Hero */}
      <section style={{ borderBottom: '3px solid var(--ink)', background: 'var(--bg)' }}>
        <div
          style={{
            maxWidth: 'var(--page-max)',
            margin: '0 auto',
            padding: '40px var(--page-px)',
          }}
          className="hero-split"
        >
          {/* Left Dominant Typographic Block */}
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '20px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontFamily: 'var(--mono)',
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '3px 9px',
                    background: 'var(--ink)',
                    color: 'var(--bg)',
                  }}
                >
                  STEALTHDROP SECURE
                </span>
                <MaturityBadge level="STABLE" />
              </div>

              <h1
                className="display"
                style={{
                  fontSize: 'clamp(36px, 5.5vw, 62px)',
                  color: 'var(--ink)',
                  marginBottom: '16px',
                }}
              >
                {t.home.heroTitle}
              </h1>

              <p
                style={{
                  fontSize: '16px',
                  fontWeight: 500,
                  color: 'var(--text-secondary)',
                  maxWidth: '600px',
                  lineHeight: 1.55,
                }}
              >
                {t.home.heroSubtitle}
              </p>
            </div>

            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
              <Link href="/studio" className="btn btn-primary btn-lg">
                {t.home.ctaStudio} →
              </Link>
              <Link href="/encode" className="btn btn-outline btn-lg">
                {t.home.ctaEncode}
              </Link>
              <Link href="/decode" className="btn btn-outline btn-lg">
                {t.home.ctaDecode}
              </Link>
            </div>
          </div>

          {/* Right Asymmetric Spec Card */}
          <div
            className="card"
            style={{
              background: 'var(--bg-muted)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div className="card-header" style={{ background: 'var(--accent)' }}>
              <span className="label-caps">ZERO-SERVER CRYPTO</span>
              <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', fontWeight: 700 }}>v2.0</span>
            </div>
            <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="metric-row" style={{ padding: '8px 0' }}>
                <span style={{ fontWeight: 700, fontSize: '13px' }}>CIPHERS</span>
                <span style={{ fontFamily: 'var(--mono)', fontSize: '12px', fontWeight: 700 }}>AES-GCM · CHACHA20</span>
              </div>
              <div className="metric-row" style={{ padding: '8px 0' }}>
                <span style={{ fontWeight: 700, fontSize: '13px' }}>KEY DERIVATION</span>
                <span style={{ fontFamily: 'var(--mono)', fontSize: '12px', fontWeight: 700 }}>ARGON2ID / PBKDF2</span>
              </div>
              <div className="metric-row" style={{ padding: '8px 0' }}>
                <span style={{ fontWeight: 700, fontSize: '13px' }}>STEGO CODECS</span>
                <span style={{ fontFamily: 'var(--mono)', fontSize: '12px', fontWeight: 700 }}>13 CLIENT-SIDE</span>
              </div>
              <Link href="/vault" className="btn btn-dark btn-md" style={{ width: '100%', marginTop: '4px' }}>
                {t.home.ctaVault}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <div
        style={{
          maxWidth: 'var(--page-max)',
          margin: '0 auto',
          padding: '32px var(--page-px) 56px',
          display: 'flex',
          flexDirection: 'column',
          gap: '32px',
        }}
      >
        {/* 01 & 02 Asymmetric Concept Split */}
        <section
          aria-label="Encryption and Steganography explained"
          className="concept-split"
        >
          <div className="card" style={{ padding: '22px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
              <span className="section-num">01</span>
              <span className="badge badge-neutral">ENCRYPTION</span>
            </div>
            <h2 style={{ fontSize: '20px', fontWeight: 700, marginBottom: '8px', textTransform: 'uppercase' }}>
              Locks the message
            </h2>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              AEAD ciphers (AES-256-GCM, ChaCha20-Poly1305, XChaCha20-Poly1305) scramble your payload so nobody without your key can read or tamper with it.
            </p>
          </div>

          <div className="card" style={{ padding: '22px', background: 'var(--accent)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
              <span className="section-num">02</span>
              <span className="badge badge-neutral" style={{ background: 'var(--bg)' }}>STEGANOGRAPHY</span>
            </div>
            <h2 style={{ fontSize: '20px', fontWeight: 700, marginBottom: '8px', textTransform: 'uppercase' }}>
              Hides that it exists
            </h2>
            <p style={{ fontSize: '14px', color: 'var(--ink)', fontWeight: 500, lineHeight: 1.55 }}>
              Steganography embeds that ciphertext inside an ordinary photo, WAV audio clip, text, or PDF so it looks and opens like a normal file.
            </p>
          </div>
        </section>

        {/* 03 Isometric Pipeline Visual */}
        <section aria-label="Security pipeline">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '14px', marginBottom: '14px' }}>
            <span className="section-num">03</span>
            <h2 style={{ fontSize: '20px', fontWeight: 700, textTransform: 'uppercase' }}>
              How every drop is protected
            </h2>
          </div>
          <PipelineDiagram mode="overview" />
        </section>

        {/* All Workspaces (2-column asymmetric index, NOT 3-card row) */}
        <section className="card">
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '14px', textTransform: 'uppercase' }}>
              Workspaces &amp; Tools
            </span>
            <div style={{ display: 'flex', gap: '12px', fontSize: '12px', fontFamily: 'var(--mono)', fontWeight: 700 }}>
              <Link href="/wiki" style={{ color: 'var(--ink)' }}>WIKI</Link>
              <Link href="/compare" style={{ color: 'var(--ink)' }}>COMPARE</Link>
              <Link href="/network-lab" style={{ color: 'var(--ink)' }}>NETWORK LAB</Link>
            </div>
          </div>
          <div
            style={{
              padding: '18px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '14px',
            }}
          >
            {WORKSPACES.map((w) => (
              <Link
                key={w.href}
                href={w.href}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  padding: '16px',
                  border: '3px solid var(--ink)',
                  boxShadow: '4px 4px 0 var(--ink)',
                  textDecoration: 'none',
                  color: 'inherit',
                  background: 'var(--bg)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: '12px', fontWeight: 700, background: 'var(--accent)', padding: '2px 6px', border: '2px solid var(--ink)' }}>
                    {w.num}
                  </span>
                  <MaturityBadge level={w.badge} />
                </div>
                <strong style={{ fontSize: '15px', textTransform: 'uppercase' }}>{w.title}</strong>
                <span style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{w.desc}</span>
              </Link>
            ))}
          </div>
        </section>

        {/* Honest security notes */}
        <div className="toast-banner">
          <span style={{ fontSize: '13px', lineHeight: 1.55 }}>
            <strong>HONEST SECURITY NOTES:</strong> Send hidden-image PNGs as original files (social apps compress images and erase LSB data). If you lose both your Vault Passphrase and Recovery Key, encrypted vault items cannot be recovered. StealthDrop Secure has not undergone a formal third-party security audit.
          </span>
        </div>
      </div>
    </div>
  );
}
