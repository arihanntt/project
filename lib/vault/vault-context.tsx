'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createSupabaseBrowserClient, hasSupabaseConfig } from '@/lib/supabase/client';
import { MESSAGES, type Locale, type Messages } from '@/lib/i18n/messages';

export interface AuthUserSummary {
  id: string;
  email: string;
}

interface VaultContextValue {
  user: AuthUserSummary | null;
  authChecked: boolean;
  supabaseConfigured: boolean;
  masterKey: CryptoKey | null;
  isUnlocked: boolean;
  autoLockSeconds: number;
  setAutoLockSeconds: (seconds: number) => void;
  locale: Locale;
  setLocale: (loc: Locale) => void;
  t: Messages;
  setUnlockedMasterKey: (key: CryptoKey | null) => void;
  panicLock: () => void;
}

const VaultContext = createContext<VaultContextValue | null>(null);

const AUTO_LOCK_STORAGE_KEY = 'stealthdrop:autoLockSeconds';
const LOCALE_STORAGE_KEY = 'stealthdrop:locale';

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const supabaseConfigured = hasSupabaseConfig();
  const [user, setUser] = useState<AuthUserSummary | null>(null);
  const [authChecked, setAuthChecked] = useState(!supabaseConfigured);
  const [masterKey, setMasterKey] = useState<CryptoKey | null>(null);
  const [autoLockSeconds, setAutoLockSecondsState] = useState<number>(() => {
    if (typeof window === 'undefined') return 300;
    const saved = Number(window.localStorage.getItem(AUTO_LOCK_STORAGE_KEY));
    return Number.isFinite(saved) && saved >= 30 && saved <= 86400 ? saved : 300;
  });
  const [locale, setLocaleState] = useState<Locale>(() => {
    if (typeof window === 'undefined') return 'en';
    return window.localStorage.getItem(LOCALE_STORAGE_KEY) === 'hi' ? 'hi' : 'en';
  });

  const lastActivityRef = useRef<number>(0);

  useEffect(() => {
    lastActivityRef.current = Date.now();
  }, []);

  const panicLock = useCallback(() => {
    // Drop in-memory CryptoKey reference and best-effort clear clipboard.
    // Note: JavaScript runtimes cannot guarantee immediate memory zeroization.
    setMasterKey(null);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText('').catch(() => {});
    }
  }, []);

  const setAutoLockSeconds = useCallback((seconds: number) => {
    const clamped = Math.max(30, Math.min(86400, Math.round(seconds)));
    setAutoLockSecondsState(clamped);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(AUTO_LOCK_STORAGE_KEY, String(clamped));
    }
  }, []);

  const setLocale = useCallback((loc: Locale) => {
    setLocaleState(loc);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, loc);
    }
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) {
      return;
    }

    let active = true;
    const supabase = createSupabaseBrowserClient();

    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (!active) return;
        setUser(
          data.user ? { id: data.user.id, email: data.user.email ?? 'Signed-in user' } : null
        );
        setAuthChecked(true);
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
        setAuthChecked(true);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUser(
        session?.user
          ? { id: session.user.id, email: session.user.email ?? 'Signed-in user' }
          : null
      );
      if (!session?.user) {
        setMasterKey(null);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabaseConfigured]);

  useEffect(() => {
    if (!masterKey) return;

    const touch = () => {
      lastActivityRef.current = Date.now();
    };
    const events = ['mousemove', 'keydown', 'pointerdown', 'touchstart'] as const;
    for (const ev of events) {
      window.addEventListener(ev, touch, { passive: true });
    }

    const timer = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= autoLockSeconds * 1000) {
        panicLock();
      }
    }, 5000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, touch);
      }
      window.clearInterval(timer);
    };
  }, [masterKey, autoLockSeconds, panicLock]);

  return (
    <VaultContext.Provider
      value={{
        user,
        authChecked,
        supabaseConfigured,
        masterKey,
        isUnlocked: Boolean(masterKey),
        autoLockSeconds,
        setAutoLockSeconds,
        locale,
        setLocale,
        t: MESSAGES[locale],
        setUnlockedMasterKey: setMasterKey,
        panicLock,
      }}
    >
      {children}
    </VaultContext.Provider>
  );
}

export function useVault(): VaultContextValue {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error('useVault must be used inside VaultProvider');
  return ctx;
}
