export interface LocalContact {
  id: string;
  label: string;
  handle: string;
  publicKeyHex: string;
  fingerprint: string;
  verified: boolean;
  favorite: boolean;
  addedAt: string;
}

const STORAGE_KEY = 'stealthdrop:contacts';

export async function computeKeyFingerprint(publicKeyHex: string): Promise<string> {
  const clean = publicKeyHex.replace(/[^0-9a-fA-F]/g, '').toLowerCase();
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return (hex.slice(0, 32).match(/.{1,4}/g) ?? []).join('-');
}

export function loadContacts(): LocalContact[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as LocalContact[]) : [];
  } catch {
    return [];
  }
}

export function saveContacts(contacts: LocalContact[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(contacts));
}
