'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import MaturityBadge from '@/components/MaturityBadge';
import { useVault } from '@/lib/vault/vault-context';
import {
  addLocalVaultItem,
  createLocalVault,
  decryptLocalVaultItem,
  deleteLocalVaultItem,
  hasLocalVault,
  listLocalVaultItems,
  unlockLocalVault,
  unlockLocalVaultWithRecovery,
  updateLocalVaultItemState,
  type DecryptedVaultItem,
  type VaultItemKind,
} from '@/lib/vault/local-vault';
import { validatePasswordStrength } from '@/lib/auth/password';

type VaultSection = 'all' | VaultItemKind | 'archived' | 'trash';

function inferKind(mime: string): VaultItemKind {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (mime === 'application/pdf' || mime.includes('document') || mime.startsWith('text/')) {
    return 'document';
  }
  return 'file';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function VaultPage() {
  const { masterKey, isUnlocked, setUnlockedMasterKey, panicLock } = useVault();
  const [vaultReady, setVaultReady] = useState<boolean | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [newRecoveryKey, setNewRecoveryKey] = useState<string | null>(null);
  const [recoverySavedAck, setRecoverySavedAck] = useState(false);

  const [items, setItems] = useState<DecryptedVaultItem[]>([]);
  const [section, setSection] = useState<VaultSection>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'size'>('newest');

  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [showNoteForm, setShowNoteForm] = useState(false);

  const [preview, setPreview] = useState<{
    name: string;
    mimeType: string;
    text?: string;
    imageUrl?: string;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    hasLocalVault().then(setVaultReady);
  }, []);

  const refreshItems = useCallback(async (key: CryptoKey) => {
    const list = await listLocalVaultItems(key);
    setItems(list);
  }, []);

  useEffect(() => {
    let active = true;
    if (masterKey) {
      listLocalVaultItems(masterKey)
        .then((list) => {
          if (active) setItems(list);
        })
        .catch((e) => {
          if (active) setError(e instanceof Error ? e.message : 'Failed to decrypt vault index.');
        });
    } else {
      Promise.resolve().then(() => {
        if (!active) return;
        setItems([]);
        setPreview((prev) => {
          if (prev?.imageUrl) URL.revokeObjectURL(prev.imageUrl);
          return null;
        });
      });
    }
    return () => {
      active = false;
    };
  }, [masterKey]);

  const handleCreateVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const check = validatePasswordStrength(passphrase);
    if (!check.valid) {
      setError(check.errors.join(' '));
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError('Vault passphrases do not match.');
      return;
    }
    setBusy(true);
    try {
      const { masterKey: mk, recoveryKey } = await createLocalVault(passphrase);
      setNewRecoveryKey(recoveryKey);
      setRecoverySavedAck(false);
      setVaultReady(true);
      setUnlockedMasterKey(mk);
      setPassphrase('');
      setConfirmPassphrase('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize vault.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const mk = useRecovery
        ? await unlockLocalVaultWithRecovery(recoveryInput)
        : await unlockLocalVault(passphrase);
      setUnlockedMasterKey(mk);
      setPassphrase('');
      setRecoveryInput('');
    } catch {
      setError(useRecovery ? 'Invalid recovery key.' : 'Wrong vault passphrase.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || !masterKey) return;
    setError(null);
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        const buf = new Uint8Array(await file.arrayBuffer());
        await addLocalVaultItem(masterKey, {
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          kind: inferKind(file.type),
          data: buf,
        });
      }
      await refreshItems(masterKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to encrypt file.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!masterKey || !noteBody.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const name = (noteTitle.trim() || 'Untitled note') + '.txt';
      await addLocalVaultItem(masterKey, {
        name,
        mimeType: 'text/plain;charset=utf-8',
        kind: 'message',
        data: new TextEncoder().encode(noteBody),
      });
      setNoteTitle('');
      setNoteBody('');
      setShowNoteForm(false);
      await refreshItems(masterKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to encrypt note.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async (id: string) => {
    if (!masterKey) return;
    setError(null);
    try {
      const dec = await decryptLocalVaultItem(masterKey, id);
      if (preview?.imageUrl) URL.revokeObjectURL(preview.imageUrl);

      // Safe previews only: never render untrusted HTML or SVG inline.
      if (dec.mimeType.startsWith('image/') && dec.mimeType !== 'image/svg+xml') {
        const copy = new Uint8Array(dec.data.byteLength);
        copy.set(dec.data);
        const url = URL.createObjectURL(new Blob([copy], { type: dec.mimeType }));
        setPreview({ name: dec.name, mimeType: dec.mimeType, imageUrl: url });
      } else if (dec.mimeType.startsWith('text/plain') || dec.kind === 'message') {
        setPreview({
          name: dec.name,
          mimeType: dec.mimeType,
          text: new TextDecoder().decode(dec.data),
        });
      } else {
        setPreview({
          name: dec.name,
          mimeType: dec.mimeType,
          text: `Binary file (${formatBytes(dec.data.byteLength)}). Download to inspect locally.`,
        });
      }
    } catch {
      setError('Failed to decrypt item.');
    }
  };

  const handleDownload = async (id: string) => {
    if (!masterKey) return;
    const dec = await decryptLocalVaultItem(masterKey, id);
    const copy = new Uint8Array(dec.data.byteLength);
    copy.set(dec.data);
    const url = URL.createObjectURL(new Blob([copy], { type: dec.mimeType }));
    const a = document.createElement('a');
    a.href = url;
    a.download = dec.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((item) => {
      if (section === 'trash') return Boolean(item.deletedAt);
      if (item.deletedAt) return false;
      if (section === 'archived') return Boolean(item.archivedAt);
      if (item.archivedAt) return false;
      if (section !== 'all' && item.kind !== section) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
    if (sortBy === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sortBy === 'size') return [...list].sort((a, b) => b.sizeBytes - a.sizeBytes);
    return list;
  }, [items, section, search, sortBy]);

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <span className="label-caps">Zero-Knowledge Storage</span>
              <MaturityBadge level="BETA" />
            </div>
            <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: 'clamp(28px, 4vw, 44px)', letterSpacing: '-0.04em', lineHeight: 1.0 }}>
              Encrypted Vault
            </h1>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '8px' }}>
              Files and notes are encrypted locally with per-item AES-256-GCM keys before storage. Cloud sync activates once backend storage routes are connected.
            </p>
          </div>
          {isUnlocked && (
            <button onClick={panicLock} className="btn btn-outline btn-sm" style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}>
              Lock Vault
            </button>
          )}
        </div>
      </div>

      <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)' }}>
        {error && <div className="error-box" style={{ marginBottom: '16px' }}>{error}</div>}

        {newRecoveryKey && !recoverySavedAck && (
          <div className="card" style={{ marginBottom: '24px', borderColor: 'var(--warning)' }}>
            <div className="card-header" style={{ background: 'var(--warning-bg)' }}>
              <span style={{ fontWeight: 700, color: 'var(--warning)' }}>Save your Recovery Key — shown once</span>
            </div>
            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                If you lose both your vault passphrase and this recovery key, your encrypted vault data is permanently unrecoverable.
              </p>
              <div style={{ fontFamily: 'var(--mono)', fontSize: '14px', padding: '12px 14px', background: 'var(--bg-subtle)', border: '1px solid var(--border)', borderRadius: '6px', wordBreak: 'break-all' }}>
                {newRecoveryKey}
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(newRecoveryKey)}
                  className="btn btn-outline btn-sm"
                >
                  Copy recovery key
                </button>
                <button
                  type="button"
                  onClick={() => setRecoverySavedAck(true)}
                  className="btn btn-dark btn-sm"
                >
                  I have saved my recovery key
                </button>
              </div>
            </div>
          </div>
        )}

        {vaultReady === null ? (
          <div className="card" style={{ padding: '24px' }}>Checking local vault…</div>
        ) : !vaultReady ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: '16px', alignItems: 'start' }}>
            <div className="card">
              <div className="card-header">
                <span style={{ fontWeight: 700, fontSize: '15px' }}>Initialize Local Vault</span>
              </div>
              <form onSubmit={handleCreateVault} style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  Create a <strong>Vault Passphrase</strong> (different from your login password). It encrypts your files right in your browser.
                </p>
                <div>
                  <label className="field-label" htmlFor="vault-create-pw">Vault passphrase</label>
                  <input id="vault-create-pw" type="password" required className="input" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} placeholder="12+ chars, upper, lower, number" />
                </div>
                <div>
                  <label className="field-label" htmlFor="vault-confirm-pw">Confirm passphrase</label>
                  <input id="vault-confirm-pw" type="password" required className="input" value={confirmPassphrase} onChange={(e) => setConfirmPassphrase(e.target.value)} placeholder="Repeat vault passphrase" />
                </div>
                <button type="submit" disabled={busy} className="btn btn-dark btn-lg" style={{ width: '100%' }}>
                  {busy ? 'Generating 256-bit Master Key…' : 'Create Encrypted Vault'}
                </button>
              </form>
            </div>
            <div className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              <strong style={{ color: 'var(--text-primary)', fontSize: '13px' }}>How your Vault stays private</strong>
              <div>• <strong>Zero-knowledge:</strong> Your passphrase never leaves this device.</div>
              <div>• <strong>Recovery Key:</strong> Next, we will show you an emergency Recovery Key once — save it in case you forget your passphrase.</div>
              <div>• <strong>Auto-lock:</strong> Your vault locks automatically if you step away.</div>
            </div>
          </div>
        ) : !isUnlocked ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: '16px', alignItems: 'start' }}>
            <div className="card">
              <div className="card-header">
                <span style={{ fontWeight: 700, fontSize: '15px' }}>Unlock Vault</span>
              </div>
              <form onSubmit={handleUnlock} style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {!useRecovery ? (
                  <div>
                    <label className="field-label" htmlFor="vault-unlock-pw">Vault passphrase</label>
                    <input id="vault-unlock-pw" type="password" required className="input" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} placeholder="Enter vault passphrase" />
                  </div>
                ) : (
                  <div>
                    <label className="field-label" htmlFor="vault-unlock-rec">Recovery key</label>
                    <input id="vault-unlock-rec" type="text" required className="input" value={recoveryInput} onChange={(e) => setRecoveryInput(e.target.value)} placeholder="XXXX-XXXX-XXXX-..." style={{ fontFamily: 'var(--mono)' }} />
                  </div>
                )}
                <button type="submit" disabled={busy} className="btn btn-dark btn-lg" style={{ width: '100%' }}>
                  {busy ? 'Unwrapping key…' : 'Unlock Vault'}
                </button>
                <button type="button" onClick={() => { setUseRecovery(!useRecovery); setError(null); }} className="btn btn-ghost btn-sm" style={{ alignSelf: 'center' }}>
                  {useRecovery ? 'Use vault passphrase instead' : 'Forgot passphrase? Unlock with recovery key'}
                </button>
              </form>
            </div>
            <div className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              <strong style={{ color: 'var(--text-primary)', fontSize: '13px' }}>Why is my Vault locked?</strong>
              <div>Your files are encrypted in your browser. Unlocking temporarily loads your key in memory so you can preview, add, or download files safely.</div>
            </div>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '24px', alignItems: 'start' }}>
            {/* Sidebar */}
            <div className="card" style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {(
                [
                  ['all', 'All files'],
                  ['image', 'Images'],
                  ['message', 'Hidden messages'],
                  ['document', 'Documents'],
                  ['audio', 'Audio'],
                  ['video', 'Video'],
                  ['archived', 'Archived'],
                  ['trash', 'Trash'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setSection(key)}
                  style={{
                    textAlign: 'left',
                    padding: '9px 12px',
                    borderRadius: '6px',
                    border: 'none',
                    background: section === key ? 'var(--bg-muted)' : 'transparent',
                    fontWeight: section === key ? 700 : 500,
                    fontSize: '13px',
                    color: 'var(--text-primary)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Main content */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="card" style={{ padding: '16px', display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: '10px', flex: 1, minWidth: '220px' }}>
                  <input
                    type="search"
                    className="input"
                    placeholder="Search decrypted names…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    style={{ padding: '8px 12px', fontSize: '13px' }}
                  />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'newest' | 'name' | 'size')}
                    className="input"
                    style={{ width: 'auto', padding: '8px 12px', fontSize: '13px' }}
                  >
                    <option value="newest">Newest</option>
                    <option value="name">Name</option>
                    <option value="size">Size</option>
                  </select>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={() => setShowNoteForm(!showNoteForm)} className="btn btn-outline btn-sm">
                    New Encrypted Note
                  </button>
                  <label className="btn btn-dark btn-sm" style={{ cursor: 'pointer' }}>
                    Encrypt & Store File
                    <input type="file" multiple style={{ display: 'none' }} onChange={(e) => handleFileUpload(e.target.files)} />
                  </label>
                </div>
              </div>

              {showNoteForm && (
                <form onSubmit={handleSaveNote} className="card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <input type="text" className="input" placeholder="Note title" value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} />
                  <textarea rows={4} required className="input" placeholder="Secret note content…" value={noteBody} onChange={(e) => setNoteBody(e.target.value)} />
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button type="submit" disabled={busy} className="btn btn-dark btn-sm">Encrypt & Save Note</button>
                    <button type="button" onClick={() => setShowNoteForm(false)} className="btn btn-ghost btn-sm">Cancel</button>
                  </div>
                </form>
              )}

              {preview && (
                <div className="card">
                  <div className="card-header">
                    <span style={{ fontWeight: 700, fontSize: '14px' }}>Safe Preview: {preview.name}</span>
                    <button onClick={() => setPreview(null)} className="btn btn-ghost btn-sm">Close</button>
                  </div>
                  <div style={{ padding: '20px' }}>
                    {preview.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={preview.imageUrl} alt={preview.name} style={{ maxWidth: '100%', maxHeight: '360px', borderRadius: '6px' }} />
                    ) : (
                      <pre style={{ fontFamily: 'var(--mono)', fontSize: '13px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: 'var(--bg-subtle)', padding: '14px', borderRadius: '6px' }}>
                        {preview.text}
                      </pre>
                    )}
                  </div>
                </div>
              )}

              <div className="card">
                <div className="card-header">
                  <span style={{ fontWeight: 700, fontSize: '14px' }}>
                    {filteredItems.length} {filteredItems.length === 1 ? 'item' : 'items'}
                  </span>
                </div>
                {filteredItems.length === 0 ? (
                  <div style={{ padding: '32px', textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
                    No encrypted items in this view yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {filteredItems.map((item) => (
                      <div key={item.id} style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '14px' }}>{item.name}</div>
                          <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                            {item.kind} · {formatBytes(item.sizeBytes)} · {new Date(item.createdAt).toLocaleString()}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button onClick={() => handlePreview(item.id)} className="btn btn-outline btn-sm">Preview</button>
                          <button onClick={() => handleDownload(item.id)} className="btn btn-outline btn-sm">Download</button>
                          {!item.deletedAt && (
                            <button
                              onClick={async () => {
                                await updateLocalVaultItemState(item.id, {
                                  archivedAt: item.archivedAt ? null : new Date().toISOString(),
                                });
                                if (masterKey) await refreshItems(masterKey);
                              }}
                              className="btn btn-ghost btn-sm"
                            >
                              {item.archivedAt ? 'Unarchive' : 'Archive'}
                            </button>
                          )}
                          {!item.deletedAt ? (
                            <button
                              onClick={async () => {
                                await updateLocalVaultItemState(item.id, { deletedAt: new Date().toISOString() });
                                if (masterKey) await refreshItems(masterKey);
                              }}
                              className="btn btn-ghost btn-sm"
                              style={{ color: 'var(--danger)' }}
                            >
                              Trash
                            </button>
                          ) : (
                            <>
                              <button
                                onClick={async () => {
                                  await updateLocalVaultItemState(item.id, { deletedAt: null });
                                  if (masterKey) await refreshItems(masterKey);
                                }}
                                className="btn btn-outline btn-sm"
                              >
                                Restore
                              </button>
                              <button
                                onClick={async () => {
                                  await deleteLocalVaultItem(item.id);
                                  if (masterKey) await refreshItems(masterKey);
                                }}
                                className="btn btn-outline btn-sm"
                                style={{ color: 'var(--danger)' }}
                              >
                                Delete forever
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
