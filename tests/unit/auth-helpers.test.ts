import { describe, it, expect } from 'vitest';
import {
  extractSupabaseProjectRef,
  assertSafeHostedDevTarget,
} from '@/lib/supabase/dev-guard';
import { validatePasswordStrength } from '@/lib/auth/password';
import {
  generateBackupCodes,
  hashBackupCode,
  verifyBackupCodeHash,
  normalizeBackupCode,
} from '@/lib/auth/backup-codes';
import { sanitizeNextPath } from '@/lib/auth/redirect';

describe('hosted dev project guard', () => {
  const VALID_REF = 'abcdefghijklmnopqrst';

  it('extracts valid supabase.co project refs and rejects localhost/http/other hosts', () => {
    expect(extractSupabaseProjectRef(`https://${VALID_REF}.supabase.co`)).toBe(VALID_REF);
    expect(extractSupabaseProjectRef(`http://${VALID_REF}.supabase.co`)).toBeNull();
    expect(extractSupabaseProjectRef('http://127.0.0.1:54321')).toBeNull();
    expect(extractSupabaseProjectRef('http://localhost:54321')).toBeNull();
    expect(extractSupabaseProjectRef('https://evil.example.com')).toBeNull();
  });

  it('blocks unless STEALTHDROP_ALLOW_HOSTED_TESTS=1 and refs match', () => {
    expect(() =>
      assertSafeHostedDevTarget({
        STEALTHDROP_ALLOW_HOSTED_TESTS: '0',
        STEALTHDROP_DEV_SUPABASE_REF: VALID_REF,
        NEXT_PUBLIC_SUPABASE_URL: `https://${VALID_REF}.supabase.co`,
      })
    ).toThrow(/HOSTED_TEST_BLOCKED/);

    expect(() =>
      assertSafeHostedDevTarget({
        STEALTHDROP_ALLOW_HOSTED_TESTS: '1',
        STEALTHDROP_DEV_SUPABASE_REF: VALID_REF,
        NEXT_PUBLIC_SUPABASE_URL: 'https://zzzzzzzzzzzzzzzzzzzz.supabase.co',
      })
    ).toThrow(/does not match/);

    expect(() =>
      assertSafeHostedDevTarget({
        STEALTHDROP_ALLOW_HOSTED_TESTS: '1',
        STEALTHDROP_DEV_SUPABASE_REF: VALID_REF,
        NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
      })
    ).toThrow(/HOSTED_TEST_BLOCKED/);

    expect(
      assertSafeHostedDevTarget({
        STEALTHDROP_ALLOW_HOSTED_TESTS: '1',
        STEALTHDROP_DEV_SUPABASE_REF: VALID_REF,
        NEXT_PUBLIC_SUPABASE_URL: `https://${VALID_REF}.supabase.co`,
      })
    ).toEqual({
      url: `https://${VALID_REF}.supabase.co`,
      projectRef: VALID_REF,
    });
  });
});

describe('password strength policy', () => {
  it('enforces 12+ chars with upper, lower, digit', () => {
    expect(validatePasswordStrength('Short1a').valid).toBe(false);
    expect(validatePasswordStrength('alllowercase1234').valid).toBe(false);
    expect(validatePasswordStrength('ALLUPPERCASE1234').valid).toBe(false);
    expect(validatePasswordStrength('NoDigitsHereAtAll').valid).toBe(false);
    expect(validatePasswordStrength('ValidPass1234').valid).toBe(true);
  });
});

describe('MFA backup codes', () => {
  it('generates unique 12-char formatted codes and verifies with per-code salt', () => {
    const codes = generateBackupCodes(10);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) {
      expect(c).toMatch(/^[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$/);
    }

    const { hash, salt } = hashBackupCode(codes[0]);
    expect(hash.length).toBe(32);
    expect(salt.length).toBe(16);

    expect(verifyBackupCodeHash(codes[0], salt, hash)).toBe(true);
    expect(verifyBackupCodeHash(normalizeBackupCode(codes[0]).toLowerCase(), salt, hash)).toBe(true);
    expect(verifyBackupCodeHash(codes[1], salt, hash)).toBe(false);
  });
});

describe('open-redirect sanitization', () => {
  it('allows relative paths and blocks protocol-relative or external URLs', () => {
    expect(sanitizeNextPath('/security')).toBe('/security');
    expect(sanitizeNextPath('/encode?mode=text')).toBe('/encode?mode=text');
    expect(sanitizeNextPath('//evil.com')).toBe('/security');
    expect(sanitizeNextPath('https://evil.com')).toBe('/security');
    expect(sanitizeNextPath('/\\evil.com')).toBe('/security');
    expect(sanitizeNextPath(null)).toBe('/security');
  });
});

