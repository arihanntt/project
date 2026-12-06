export interface HostedDevTarget {
  url: string;
  projectRef: string;
}

const PROJECT_REF_RE = /^[a-z0-9]{16,32}$/;

/**
 * Extracts the Supabase project ref from a hosted Supabase URL.
 * Returns null for localhost, IP addresses, or non-HTTPS URLs.
 */
export function extractSupabaseProjectRef(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const match = /^([a-z0-9]{16,32})\.supabase\.co$/i.exec(parsed.hostname);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Safety gate for scripts and integration tests that touch a hosted Supabase DB.
 * Refuses to run unless BOTH:
 *  1) STEALTHDROP_ALLOW_HOSTED_TESTS=1 is explicitly set, AND
 *  2) STEALTHDROP_DEV_SUPABASE_REF is set and matches NEXT_PUBLIC_SUPABASE_URL's
 *     project ref exactly.
 *
 * This prevents test/seed scripts from ever mutating a production project.
 */
export function assertSafeHostedDevTarget(
  env: Record<string, string | undefined>
): HostedDevTarget {
  if (env.STEALTHDROP_ALLOW_HOSTED_TESTS !== '1') {
    throw new Error(
      'HOSTED_TEST_BLOCKED: Set STEALTHDROP_ALLOW_HOSTED_TESTS=1 to run tests against your hosted dev project.'
    );
  }

  const expectedRef = (env.STEALTHDROP_DEV_SUPABASE_REF ?? '').trim().toLowerCase();
  if (!PROJECT_REF_RE.test(expectedRef)) {
    throw new Error(
      'HOSTED_TEST_BLOCKED: STEALTHDROP_DEV_SUPABASE_REF is missing or invalid (must be a 16-32 char lowercase project ref).'
    );
  }

  const rawUrl = (env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
  const actualRef = extractSupabaseProjectRef(rawUrl);
  if (!actualRef) {
    throw new Error(
      'HOSTED_TEST_BLOCKED: NEXT_PUBLIC_SUPABASE_URL must be an https://<ref>.supabase.co URL (localhost and non-Supabase hosts are refused).'
    );
  }

  if (actualRef !== expectedRef) {
    throw new Error(
      `HOSTED_TEST_BLOCKED: Refusing to run — NEXT_PUBLIC_SUPABASE_URL ref "${actualRef}" does not match STEALTHDROP_DEV_SUPABASE_REF "${expectedRef}".`
    );
  }

  return {
    url: `https://${actualRef}.supabase.co`,
    projectRef: actualRef,
  };
}

