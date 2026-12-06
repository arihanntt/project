// Client-side identity key storage (IndexedDB) + public key publishing to Supabase.
import { ed25519 } from '@noble/curves/ed25519.js';
import { generateX25519KeyPair } from './hpke';
import { randomBytesV2 } from './kdf';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface LocalIdentityKeys {
  userId: string;
  keyVersion: number;
  x25519PublicKey: Uint8Array;
  x25519PrivateKey: Uint8Array;
  ed25519PublicKey: Uint8Array;
  ed25519PrivateKey: Uint8Array;
}

const DB_NAME = 'stealthdrop-identity-keys';
const STORE = 'identities';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'userId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function bytesToHex(b: Uint8Array): string {
  return Array.from(b)
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
}

export function toByteaHex(b: Uint8Array): string {
  return `\\x${bytesToHex(b)}`;
}

export function fromByteaHex(val: string): Uint8Array {
  const clean = val.startsWith('\\x') ? val.slice(2) : val;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function getLocalIdentityKeys(userId: string): Promise<LocalIdentityKeys | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(userId);
    req.onsuccess = () => resolve((req.result as LocalIdentityKeys | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function ensureIdentityKeysPublished(
  supabase: SupabaseClient,
  userId: string
): Promise<LocalIdentityKeys> {
  let local = await getLocalIdentityKeys(userId);
  if (!local) {
    const xKp = generateX25519KeyPair();
    const edPriv = randomBytesV2(32);
    const edPub = ed25519.getPublicKey(edPriv);
    local = {
      userId,
      keyVersion: 1,
      x25519PublicKey: xKp.publicKey,
      x25519PrivateKey: xKp.privateKey,
      ed25519PublicKey: edPub,
      ed25519PrivateKey: edPriv,
    };

    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(local);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // Publish public key to directory if not yet registered
  const { data: existing } = await supabase
    .from('public_key_directory')
    .select('key_version')
    .eq('user_id', userId)
    .order('key_version', { ascending: false })
    .limit(1);

  if (!existing || existing.length === 0) {
    const { error } = await supabase.from('public_key_directory').insert({
      user_id: userId,
      key_version: local.keyVersion,
      x25519_pub: toByteaHex(local.x25519PublicKey),
      ed25519_pub: toByteaHex(local.ed25519PublicKey),
    });
    if (error) throw error;
  }

  return local;
}
