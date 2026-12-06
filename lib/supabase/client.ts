import { createBrowserClient } from '@supabase/ssr';

export function isValidSupabaseConfig(
  url: string | undefined,
  anonKey: string | undefined
): boolean {
  if (!url || !anonKey) return false;
  if (/[<>]/.test(url) || /[<>]/.test(anonKey)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function hasSupabaseConfig(): boolean {
  return isValidSupabaseConfig(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '');
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!isValidSupabaseConfig(url, anonKey)) {
    throw new Error(
      'Missing or invalid NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY in environment.'
    );
  }

  return createBrowserClient(url!, anonKey!);
}
