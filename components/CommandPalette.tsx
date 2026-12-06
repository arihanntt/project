'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useVault } from '@/lib/vault/vault-context';

interface CommandItem {
  id: string;
  label: string;
  group: string;
  href?: string;
  action?: () => void;
}

export default function CommandPalette() {
  const router = useRouter();
  const { isUnlocked, panicLock, user } = useVault();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const items = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      { id: 'encode', label: 'Embed & Encrypt (Legacy v1 Image LSB)', group: 'Steganography', href: '/encode' },
      { id: 'decode', label: 'Extract & Decrypt (Legacy v1)', group: 'Steganography', href: '/decode' },
      { id: 'studio', label: 'Multi-Media Studio (v2 Engine)', group: 'Steganography', href: '/studio' },
      { id: 'network-lab', label: 'Network Covert-Channel Lab (Educational)', group: 'Steganography', href: '/network-lab' },
      { id: 'img-in-img', label: 'Image in Image', group: 'Steganography', href: '/image-in-image' },
      { id: 'analysis', label: 'Steganalysis & Metrics', group: 'Analysis', href: '/analysis' },
      { id: 'forensics', label: 'Steganalysis & Forensics Lab', group: 'Analysis', href: '/forensics' },
      { id: 'wiki', label: 'Steganography Wiki & Support Matrix', group: 'Docs', href: '/wiki' },
      { id: 'compare', label: 'How StealthDrop Compares', group: 'Docs', href: '/compare' },
      { id: 'dashboard', label: 'Account Dashboard', group: 'Account', href: '/dashboard' },
      { id: 'vault', label: 'Encrypted Vault', group: 'Account', href: '/vault' },
      { id: 'sharing', label: 'Sharing & Contacts', group: 'Account', href: '/sharing' },
      { id: 'security', label: 'Security Center (MFA & Sessions)', group: 'Account', href: '/security' },
      { id: 'notifications', label: 'Notifications', group: 'Account', href: '/notifications' },
      { id: 'settings', label: 'Settings & Preferences', group: 'Account', href: '/settings' },
    ];
    if (!user) {
      base.push(
        { id: 'login', label: 'Sign in', group: 'Auth', href: '/auth/login' },
        { id: 'signup', label: 'Create account', group: 'Auth', href: '/auth/signup' }
      );
    }
    if (isUnlocked) {
      base.unshift({
        id: 'panic-lock',
        label: 'Panic Lock Vault (wipe in-memory keys & clipboard)',
        group: 'Security Action',
        action: () => panicLock(),
      });
    }
    return base;
  }, [isUnlocked, panicLock, user]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
        setQuery('');
        setActiveIdx(0);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    const onCustomOpen = () => {
      setOpen(true);
      setQuery('');
      setActiveIdx(0);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('stealthdrop:open-palette', onCustomOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('stealthdrop:open-palette', onCustomOpen);
    };
  }, []);

  if (!open) return null;

  const execute = (item: CommandItem) => {
    setOpen(false);
    if (item.action) item.action();
    else if (item.href) router.push(item.href);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={() => setOpen(false)}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(10, 10, 10, 0.55)',
        zIndex: 10000,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '14vh',
        paddingInline: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '520px',
          background: 'var(--bg)',
          border: '3px solid var(--ink)',
          borderRadius: '0px',
          overflow: 'hidden',
          boxShadow: '8px 8px 0 var(--ink)',
        }}
      >
        <div style={{ padding: '14px 16px', borderBottom: '3px solid var(--ink)' }}>
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && filtered[activeIdx]) {
                e.preventDefault();
                execute(filtered[activeIdx]);
              }
            }}
            placeholder="Jump to page or action…"
            style={{
              width: '100%',
              border: 'none',
              outline: 'none',
              fontFamily: 'var(--sans)',
              fontSize: '15px',
              color: 'var(--text-primary)',
            }}
          />
        </div>
        <div style={{ maxHeight: '320px', overflowY: 'auto', padding: '8px' }}>
          {filtered.length === 0 ? (
            <div style={{ padding: '20px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
              No matching commands.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                onClick={() => execute(item)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: '0px',
                  border: idx === activeIdx ? '2px solid var(--ink)' : '2px solid transparent',
                  background: idx === activeIdx ? 'var(--accent)' : 'transparent',
                  textAlign: 'left',
                  fontSize: '14px',
                  fontWeight: idx === activeIdx ? 700 : 500,
                  color: 'var(--ink)',
                }}
              >
                <span>{item.label}</span>
                <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                  {item.group}
                </span>
              </button>
            ))
          )}
        </div>
        <div style={{ padding: '8px 14px', borderTop: '1px solid var(--border)', background: 'var(--bg-subtle)', display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--mono)' }}>
          <span>↑↓ navigate · ↵ open</span>
          <span>ESC close</span>
        </div>
      </div>
    </div>
  );
}
