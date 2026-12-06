// ============================================================
// StealthDrop Secure — Local Zero-Knowledge Vault (IndexedDB + WebCrypto)
//
// Key hierarchy (client-side):
//   Vault Passphrase -> PBKDF2-SHA256 (600,000 iters) -> KEK --wraps--> Master Key (256-bit)
//   Recovery Key     -> PBKDF2-SHA256 (600,000 iters) -> RKEK -wraps--> Master Key (256-bit)
//   Per item: random 256-bit DEK -> AES-256-GCM (data + metadata), DEK wrapped by Master Key.
//
// Note: Argon2id + HPKE envelopes arrive in Phase 2; this local vault uses
// standard WebCrypto AES-256-GCM + OWASP 600k PBKDF2-SHA256 so it works offline today.
// ============================================================

export type VaultItemKind = 'file' | 'image' | 'message' | 'document' | 'audio' | 'video';

export interface StoredVaultRecord {
  id: string;
  kind: VaultItemKind;
  sizeBytes: number;
  createdAt: string;
  archivedAt: string | null;
  deletedAt: string | null;
  wrappedDek: Uint8Array;
  dekIv: Uint8Array;
  metaIv: Uint8Array;
  encryptedMeta: Uint8Array; // JSON { name, mimeType }
  dataIv: Uint8Array;
  encryptedData: Uint8Array;
}

export interface DecryptedVaultItem {
  id: string;
  name: string;
  mimeType: string;
  kind: VaultItemKind;
  sizeBytes: number;
  createdAt: string;
  archivedAt: string | null;
  deletedAt: string | null;
}

interface VaultKeyBundle {
  id: 'primary';
  version: number;
  kdfIterations: number;
  passphraseSalt: Uint8Array;
  passphraseIv: Uint8Array;
  wrappedByPassphrase: Uint8Array;
  recoverySalt: Uint8Array;
  recoveryIv: Uint8Array;
  wrappedByRecovery: Uint8Array;
  createdAt: string;
}

const DB_NAME = 'stealthdrop-local-vault';
const DB_VERSION = 1;
const STORE_KEYS = 'keys';
const STORE_ITEMS = 'items';
const PBKDF2_ITERS = 600_000;

function toBuf(u8: Uint8Array): ArrayBuffer {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
}

function rand(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KEYS)) {
        db.createObjectStore(STORE_KEYS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open local vault DB'));
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deriveKek(secret: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toBuf(salt), iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey']
  );
}

export function formatRecoveryKey(raw: Uint8Array): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let chars = '';
  for (let i = 0; i < raw.length; i++) {
    chars += alphabet[raw[i] % alphabet.length];
  }
  return chars.match(/.{1,4}/g)?.join('-') ?? chars;
}

export async function hasLocalVault(): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return false;
  const bundle = await idbGet<VaultKeyBundle>(STORE_KEYS, 'primary');
  return Boolean(bundle);
}

export async function createLocalVault(passphrase: string): Promise<{
  masterKey: CryptoKey;
  recoveryKey: string;
}> {
  const masterKey = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['wrapKey', 'unwrapKey', 'encrypt', 'decrypt']
  );

  const recoveryKey = formatRecoveryKey(rand(24));
  const passphraseSalt = rand(32);
  const recoverySalt = rand(32);
  const passphraseIv = rand(12);
  const recoveryIv = rand(12);

  const [kekPass, kekRec] = await Promise.all([
    deriveKek(passphrase, passphraseSalt, PBKDF2_ITERS),
    deriveKek(recoveryKey, recoverySalt, PBKDF2_ITERS),
  ]);

  const [wrappedByPassphrase, wrappedByRecovery] = await Promise.all([
    crypto.subtle.wrapKey('raw', masterKey, kekPass, { name: 'AES-GCM', iv: toBuf(passphraseIv) }),
    crypto.subtle.wrapKey('raw', masterKey, kekRec, { name: 'AES-GCM', iv: toBuf(recoveryIv) }),
  ]);

  const bundle: VaultKeyBundle = {
    id: 'primary',
    version: 1,
    kdfIterations: PBKDF2_ITERS,
    passphraseSalt,
    passphraseIv,
    wrappedByPassphrase: new Uint8Array(wrappedByPassphrase),
    recoverySalt,
    recoveryIv,
    wrappedByRecovery: new Uint8Array(wrappedByRecovery),
    createdAt: new Date().toISOString(),
  };

  await idbPut(STORE_KEYS, bundle);
  return { masterKey, recoveryKey };
}

export async function unlockLocalVault(passphrase: string): Promise<CryptoKey> {
  const bundle = await idbGet<VaultKeyBundle>(STORE_KEYS, 'primary');
  if (!bundle) throw new Error('NO_VAULT_INITIALIZED');

  const kek = await deriveKek(passphrase, bundle.passphraseSalt, bundle.kdfIterations);
  return crypto.subtle.unwrapKey(
    'raw',
    toBuf(bundle.wrappedByPassphrase),
    kek,
    { name: 'AES-GCM', iv: toBuf(bundle.passphraseIv) },
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey']
  );
}

export async function unlockLocalVaultWithRecovery(recoveryKey: string): Promise<CryptoKey> {
  const bundle = await idbGet<VaultKeyBundle>(STORE_KEYS, 'primary');
  if (!bundle) throw new Error('NO_VAULT_INITIALIZED');

  const normalized = recoveryKey.trim().toUpperCase();
  const kek = await deriveKek(normalized, bundle.recoverySalt, bundle.kdfIterations);
  return crypto.subtle.unwrapKey(
    'raw',
    toBuf(bundle.wrappedByRecovery),
    kek,
    { name: 'AES-GCM', iv: toBuf(bundle.recoveryIv) },
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey']
  );
}

export async function addLocalVaultItem(
  masterKey: CryptoKey,
  params: { name: string; mimeType: string; kind: VaultItemKind; data: Uint8Array }
): Promise<DecryptedVaultItem> {
  const dek = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );

  const dekIv = rand(12);
  const metaIv = rand(12);
  const dataIv = rand(12);
  const metaBytes = new TextEncoder().encode(
    JSON.stringify({ name: params.name, mimeType: params.mimeType })
  );

  const [wrappedDek, encryptedMeta, encryptedData] = await Promise.all([
    crypto.subtle.wrapKey('raw', dek, masterKey, { name: 'AES-GCM', iv: toBuf(dekIv) }),
    crypto.subtle.encrypt({ name: 'AES-GCM', iv: toBuf(metaIv) }, dek, toBuf(metaBytes)),
    crypto.subtle.encrypt({ name: 'AES-GCM', iv: toBuf(dataIv) }, dek, toBuf(params.data)),
  ]);

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  const record: StoredVaultRecord = {
    id,
    kind: params.kind,
    sizeBytes: params.data.byteLength,
    createdAt,
    archivedAt: null,
    deletedAt: null,
    wrappedDek: new Uint8Array(wrappedDek),
    dekIv,
    metaIv,
    encryptedMeta: new Uint8Array(encryptedMeta),
    dataIv,
    encryptedData: new Uint8Array(encryptedData),
  };

  await idbPut(STORE_ITEMS, record);

  return {
    id,
    name: params.name,
    mimeType: params.mimeType,
    kind: params.kind,
    sizeBytes: params.data.byteLength,
    createdAt,
    archivedAt: null,
    deletedAt: null,
  };
}

export async function listLocalVaultItems(masterKey: CryptoKey): Promise<DecryptedVaultItem[]> {
  const records = await idbGetAll<StoredVaultRecord>(STORE_ITEMS);
  const items: DecryptedVaultItem[] = [];

  for (const rec of records) {
    const dek = await crypto.subtle.unwrapKey(
      'raw',
      toBuf(rec.wrappedDek),
      masterKey,
      { name: 'AES-GCM', iv: toBuf(rec.dekIv) },
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const metaPlain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toBuf(rec.metaIv) },
      dek,
      toBuf(rec.encryptedMeta)
    );
    const meta = JSON.parse(new TextDecoder().decode(metaPlain)) as {
      name: string;
      mimeType: string;
    };
    items.push({
      id: rec.id,
      name: meta.name,
      mimeType: meta.mimeType,
      kind: rec.kind,
      sizeBytes: rec.sizeBytes,
      createdAt: rec.createdAt,
      archivedAt: rec.archivedAt,
      deletedAt: rec.deletedAt,
    });
  }

  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function decryptLocalVaultItem(
  masterKey: CryptoKey,
  id: string
): Promise<{ name: string; mimeType: string; kind: VaultItemKind; data: Uint8Array }> {
  const rec = await idbGet<StoredVaultRecord>(STORE_ITEMS, id);
  if (!rec) throw new Error('ITEM_NOT_FOUND');

  const dek = await crypto.subtle.unwrapKey(
    'raw',
    toBuf(rec.wrappedDek),
    masterKey,
    { name: 'AES-GCM', iv: toBuf(rec.dekIv) },
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const [metaPlain, dataPlain] = await Promise.all([
    crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBuf(rec.metaIv) }, dek, toBuf(rec.encryptedMeta)),
    crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBuf(rec.dataIv) }, dek, toBuf(rec.encryptedData)),
  ]);

  const meta = JSON.parse(new TextDecoder().decode(metaPlain)) as {
    name: string;
    mimeType: string;
  };

  return {
    name: meta.name,
    mimeType: meta.mimeType,
    kind: rec.kind,
    data: new Uint8Array(dataPlain),
  };
}

export async function updateLocalVaultItemState(
  id: string,
  patch: { archivedAt?: string | null; deletedAt?: string | null }
): Promise<void> {
  const rec = await idbGet<StoredVaultRecord>(STORE_ITEMS, id);
  if (!rec) return;
  await idbPut(STORE_ITEMS, {
    ...rec,
    ...(patch.archivedAt !== undefined ? { archivedAt: patch.archivedAt } : {}),
    ...(patch.deletedAt !== undefined ? { deletedAt: patch.deletedAt } : {}),
  });
}

export async function deleteLocalVaultItem(id: string): Promise<void> {
  await idbDelete(STORE_ITEMS, id);
}

export async function clearLocalVaultAll(): Promise<void> {
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_KEYS, STORE_ITEMS], 'readwrite');
    tx.objectStore(STORE_KEYS).clear();
    tx.objectStore(STORE_ITEMS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
