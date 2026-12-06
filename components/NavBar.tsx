'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useVault } from '@/lib/vault/vault-context';

const NAV_PRIMARY = [
  { href: '/studio', label: 'Studio' },
  { href: '/encode', label: 'Encode' },
  { href: '/decode', label: 'Decode' },
  { href: '/forensics', label: 'Forensics' },
  { href: '/vault', label: 'Vault' },
  { href: '/dashboard', label: 'Dashboard' },
];

const NAV_UTILITY = [
  { href: '/wiki', label: 'Wiki' },
  { href: '/security', label: 'Security' },
];

function NavLink({ href, label, pathname }: { href: string; label: string; pathname: string }) {
  const active = pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
  return (
    <Link href={href} className={`nav-link${active ? ' active' : ''}`} style={{ fontSize: '13px', padding: '4px 6px' }}>
      {label}
    </Link>
  );
}

export default function NavBar() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const { user, isUnlocked, panicLock, t } = useVault();

  const navPrimary = [
    { href: '/studio', label: t.nav.studio },
    { href: '/encode', label: t.nav.encode },
    { href: '/decode', label: t.nav.decode },
    { href: '/forensics', label: t.nav.forensics },
    { href: '/vault', label: t.nav.vault },
    { href: '/dashboard', label: t.nav.dashboard },
  ];

  const navUtility = [
    { href: '/wiki', label: t.nav.wiki },
    { href: '/security', label: t.nav.security },
  ];

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className={`nav-root${scrolled ? ' scrolled' : ''}`} style={{ height: '56px' }}>
      <div className="nav-inner" style={{ height: '56px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', overflowX: 'auto' }}>
          <Link href="/" className="nav-wordmark" aria-label="StealthDrop home" style={{ fontSize: '15px', marginRight: '4px' }}>
            StealthDrop
          </Link>
          <nav className="nav-links" aria-label="Primary navigation" style={{ gap: '4px' }}>
            {navPrimary.map((n) => (
              <NavLink key={n.href} href={n.href} label={n.label} pathname={pathname} />
            ))}
          </nav>
        </div>

        <nav className="nav-links nav-links-right" aria-label="Account and utilities" style={{ alignItems: 'center', gap: '6px' }}>
          {navUtility.map((n) => (
            <NavLink key={n.href} href={n.href} label={n.label} pathname={pathname} />
          ))}
          {isUnlocked && (
            <button
              type="button"
              onClick={panicLock}
              title="Panic Lock Vault"
              className="btn btn-outline btn-sm"
              style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
            >
              {t.nav.lock}
            </button>
          )}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('stealthdrop:open-palette'))}
            aria-label="Open command palette"
            className="btn btn-ghost btn-sm"
            style={{ fontFamily: 'var(--mono)' }}
          >
            ⌘K
          </button>
          {!user && (
            <Link href="/auth/login" className="btn btn-dark btn-sm">
              {t.nav.signIn}
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
