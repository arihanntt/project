'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useVault } from '@/lib/vault/vault-context';

const PRIMARY_NAV = [
  { href: '/studio', label: 'Studio' },
  { href: '/encode', label: 'Encode' },
  { href: '/decode', label: 'Decode' },
  { href: '/vault', label: 'Vault' },
  { href: '/sharing', label: 'Sharing' },
  { href: '/dashboard', label: 'Dashboard' },
];

export default function NavBar() {
  const pathname = usePathname();
  const { isUnlocked, panicLock, user, authChecked } = useVault();

  const openCommandPalette = () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
  };

  return (
    <header
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        height: '60px',
        background: 'var(--bg)',
        borderBottom: '3px solid var(--ink)',
      }}
    >
      <div
        style={{
          maxWidth: 'var(--page-max)',
          height: '100%',
          margin: '0 auto',
          padding: '0 var(--page-px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        <Link
          href="/"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            textDecoration: 'none',
            flexShrink: 0,
          }}
        >
          <span
            style={{
              width: '28px',
              height: '28px',
              background: 'var(--accent)',
              color: 'var(--ink)',
              border: '2px solid var(--ink)',
              boxShadow: '2px 2px 0 var(--ink)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'var(--mono)',
              fontSize: '11px',
              fontWeight: 700,
            }}
          >
            SD
          </span>
          <span
            style={{
              fontFamily: 'var(--sans)',
              fontWeight: 700,
              fontSize: '16px',
              letterSpacing: '-0.03em',
              textTransform: 'uppercase',
              color: 'var(--ink)',
            }}
          >
            StealthDrop
          </span>
        </Link>

        <nav
          aria-label="Primary"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            overflowX: 'auto',
            scrollbarWidth: 'none',
          }}
        >
          {PRIMARY_NAV.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                style={{
                  padding: '5px 10px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.02em',
                  color: 'var(--ink)',
                  background: active ? 'var(--accent)' : 'transparent',
                  border: active ? '2px solid var(--ink)' : '2px solid transparent',
                  boxShadow: active ? '2px 2px 0 var(--ink)' : 'none',
                  textDecoration: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={openCommandPalette}
            aria-label="Open command palette"
            className="btn btn-outline btn-sm"
            style={{ fontFamily: 'var(--mono)', fontSize: '11px', padding: '5px 8px' }}
          >
            ⌘K
          </button>

          {isUnlocked && (
            <button
              type="button"
              onClick={panicLock}
              className="btn btn-danger-outline btn-sm"
            >
              Lock
            </button>
          )}

          {authChecked && !user && (
            <Link href="/auth/login" className="btn btn-primary btn-sm">
              Sign in
            </Link>
          )}

          {authChecked && user && (
            <Link
              href="/settings"
              aria-label="Account settings"
              className="btn btn-outline btn-sm"
              style={{ fontFamily: 'var(--mono)', fontSize: '11px' }}
            >
              Account
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
