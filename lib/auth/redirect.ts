/**
 * Restricts post-auth redirects to safe relative paths on this origin.
 * Prevents open-redirect attacks (//evil.com, https://evil.com, /\evil.com).
 */
export function sanitizeNextPath(
  next: string | null | undefined,
  fallback = '/security'
): string {
  if (!next) return fallback;
  const trimmed = next.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback;
  if (/^\/[^a-zA-Z0-9_\-/?#=&.]/.test(trimmed)) return fallback;
  return trimmed;
}

