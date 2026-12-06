'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import MaturityBadge from '@/components/MaturityBadge';
import {
  computeKeyFingerprint,
  loadContacts,
  saveContacts,
  type LocalContact,
} from '@/lib/contacts/local-contacts';
import { useVault } from '@/lib/vault/vault-context';
import { createSupabaseBrowserClient, hasSupabaseConfig } from '@/lib/supabase/client';
import { randomBytesV2 } from '@/lib/crypto/v2/kdf';
import { openContainerV2, sealContainerV2 } from '@/lib/crypto/v2/container';
import { hpkeUnwrapDek, hpkeWrapDek } from '@/lib/crypto/v2/hpke';
import { aeadDecrypt, aeadEncrypt } from '@/lib/crypto/v2/aead';
import { AeadAlgorithm } from '@/lib/crypto/v2/types';
import {
  bytesToHex,
  ensureIdentityKeysPublished,
  fromByteaHex,
  getLocalIdentityKeys,
  toByteaHex,
} from '@/lib/crypto/v2/user-keys-client';

type Tab = 'new-share' | 'shared-with-me' | 'shared-by-me' | 'contacts';

interface FoundRecipient {
  id: string;
  username: string;
  display_name: string | null;
  x25519_pub: string | null;
  fingerprint: string | null;
}

interface IncomingShareRow {
  id: string;
  share_id: string;
  owner_id: string;
  hpke_enc: string;
  wrapped_dek_hpke: string;
  created_at: string;
  file_id: string;
  storage_path: string;
  size_bytes: number;
}

interface OutgoingShareRow {
  id: string;
  file_id: string;
  revoked_at: string | null;
  created_at: string;
  expires_at: string | null;
}

export default function SharingPage() {
  const { user, authChecked } = useVault();
  const [tab, setTab] = useState<Tab>('new-share');

  // Local contacts state
  const [contacts, setContacts] = useState<LocalContact[]>([]);
  const [label, setLabel] = useState('');
  const [handle, setHandle] = useState('');
  const [pubHex, setPubHex] = useState('');

  // Server-mediated sharing state
  const [myKeysReady, setMyKeysReady] = useState(false);
  const [lookupInput, setLookupInput] = useState('');
  const [recipient, setRecipient] = useState<FoundRecipient | null>(null);
  const [shareFile, setShareFile] = useState<File | null>(null);
  const [shareAlg, setShareAlg] = useState<AeadAlgorithm>(AeadAlgorithm.Aes256Gcm);
  const [shareSecretNote, setShareSecretNote] = useState('');
  const [expiryHours, setExpiryHours] = useState('168');
  const [incoming, setIncoming] = useState<IncomingShareRow[]>([]);
  const [outgoing, setOutgoing] = useState<OutgoingShareRow[]>([]);
  const [revealedSecret, setRevealedSecret] = useState<{ filename: string; secretNote: string } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) setContacts(loadContacts());
    });
    return () => {
      active = false;
    };
  }, []);

  const refreshServerShares = useCallback(async () => {
    if (!user || !hasSupabaseConfig()) return;
    const supabase = createSupabaseBrowserClient();

    const localKeys = await getLocalIdentityKeys(user.id);
    setMyKeysReady(Boolean(localKeys));

    const [{ data: srRows }, { data: outRows }] = await Promise.all([
      supabase
        .from('share_recipients')
        .select('id, share_id, owner_id, hpke_enc, wrapped_dek_hpke, created_at, sharing_records!inner(file_id, encrypted_files!inner(storage_path, size_bytes))')
        .eq('recipient_id', user.id)
        .is('revoked_at', null)
        .order('created_at', { ascending: false }),
      supabase
        .from('sharing_records')
        .select('id, file_id, revoked_at, created_at, expires_at')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false }),
    ]);

    const mappedIn: IncomingShareRow[] = (srRows ?? []).map((r: Record<string, unknown>) => {
      const sr = r.sharing_records as Record<string, unknown>;
      const ef = sr.encrypted_files as Record<string, unknown>;
      return {
        id: r.id as string,
        share_id: r.share_id as string,
        owner_id: r.owner_id as string,
        hpke_enc: r.hpke_enc as string,
        wrapped_dek_hpke: r.wrapped_dek_hpke as string,
        created_at: r.created_at as string,
        file_id: sr.file_id as string,
        storage_path: ef.storage_path as string,
        size_bytes: ef.size_bytes as number,
      };
    });

    setIncoming(mappedIn);
    setOutgoing((outRows as OutgoingShareRow[] | null) ?? []);
  }, [user]);

  useEffect(() => {
    if (!user || !hasSupabaseConfig()) return;
    let active = true;
    getLocalIdentityKeys(user.id).then((k) => {
      if (active) setMyKeysReady(Boolean(k));
    });
    Promise.resolve().then(() => {
      if (active) void refreshServerShares();
    });
    return () => {
      active = false;
    };
  }, [user, refreshServerShares]);

  const setupMyKeys = async () => {
    if (!user) return;
    setError(null);
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await ensureIdentityKeysPublished(supabase, user.id);
      setMyKeysReady(true);
      setNotice('Your X25519 & Ed25519 sharing keys are published! Friends can now send files to your @username.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish keys.');
    } finally {
      setBusy(false);
    }
  };

  const lookupUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setRecipient(null);
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc('lookup_user_by_username', {
        p_username: lookupInput,
      });
      if (rpcErr) throw rpcErr;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        setError('No user found with that username.');
        return;
      }
      let fingerprint: string | null = null;
      if (row.x25519_pub) {
        const pubBytes = fromByteaHex(row.x25519_pub);
        fingerprint = await computeKeyFingerprint(bytesToHex(pubBytes));
      }
      setRecipient({
        id: row.id,
        username: row.username,
        display_name: row.display_name,
        x25519_pub: row.x25519_pub,
        fingerprint,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setBusy(false);
    }
  };

  const sendEncryptedShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !recipient || !shareFile) return;
    if (!recipient.x25519_pub) {
      setError(`@${recipient.username} has not published their sharing key yet (they need to open Sharing once).`);
      return;
    }

    setError(null);
    setNotice(null);
    setBusy(true);

    try {
      const supabase = createSupabaseBrowserClient();
      await ensureIdentityKeysPublished(supabase, user.id);
      setMyKeysReady(true);

      const fileBytes = new Uint8Array(await shareFile.arrayBuffer());
      const dek = randomBytesV2(32);

      const metaJson = JSON.stringify({
        name: shareFile.name,
        ...(shareSecretNote.trim() ? { secretNote: shareSecretNote.trim() } : {}),
      });
      const metaBytes = new TextEncoder().encode(metaJson);
      if (metaBytes.length > 1900) {
        throw new Error('Attached password/note + filename is too long (max ~1,800 characters).');
      }

      // Encrypt file payload with fresh 256-bit DEK using user's chosen cipher
      const { container } = await sealContainerV2(fileBytes, {
        alg: shareAlg,
        compress: true,
        dek,
      });

      // Encrypt filename + optional password/secret note with DEK (12-byte nonce + AES-GCM ciphertext)
      const nameNonce = randomBytesV2(12);
      const encNameCt = await aeadEncrypt(
        AeadAlgorithm.Aes256Gcm,
        dek,
        nameNonce,
        metaBytes
      );
      const encNameBlob = new Uint8Array(12 + encNameCt.length);
      encNameBlob.set(nameNonce, 0);
      encNameBlob.set(encNameCt, 12);

      // Wrap DEK for recipient via RFC 9180 HPKE
      const recipPub = fromByteaHex(recipient.x25519_pub);
      const hpkeEnv = await hpkeWrapDek(recipPub, dek);

      const objectId = crypto.randomUUID();
      const storagePath = `${user.id}/${objectId}`;

      const { error: upErr } = await supabase.storage
        .from('vault')
        .upload(storagePath, container, { contentType: 'application/octet-stream' });
      if (upErr) throw upErr;

      // Owner copy of DEK (wrapped with random placeholder or local envelope for owner record)
      const { data: fileRow, error: fErr } = await supabase
        .from('encrypted_files')
        .insert({
          owner_id: user.id,
          object_id: objectId,
          size_bytes: container.length,
          container_version: 2,
          wrapped_dek: toByteaHex(hpkeEnv.ciphertext),
        })
        .select('id')
        .single();
      if (fErr) throw fErr;

      const { error: metaErr } = await supabase.from('file_metadata').insert({
        file_id: fileRow.id,
        owner_id: user.id,
        encrypted_name: toByteaHex(encNameBlob),
        kind: 'file',
      });
      if (metaErr) throw metaErr;

      const hours = Number(expiryHours) || 168;
      const expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();

      const { data: shareRow, error: sErr } = await supabase
        .from('sharing_records')
        .insert({
          owner_id: user.id,
          file_id: fileRow.id,
          expires_at: expiresAt,
        })
        .select('id')
        .single();
      if (sErr) throw sErr;

      const { error: rErr } = await supabase.from('share_recipients').insert({
        share_id: shareRow.id,
        owner_id: user.id,
        recipient_id: recipient.id,
        hpke_enc: toByteaHex(hpkeEnv.enc),
        wrapped_dek_hpke: toByteaHex(hpkeEnv.ciphertext),
      });
      if (rErr) throw rErr;

      const sentWithNote = Boolean(shareSecretNote.trim());
      const targetUsername = recipient.username;
      setShareFile(null);
      setShareSecretNote('');
      setRecipient(null);
      setLookupInput('');
      setNotice(
        sentWithNote
          ? `Encrypted and sent file + secret note to @${targetUsername}!`
          : `Encrypted and sent to @${targetUsername}!`
      );
      await refreshServerShares();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send encrypted share.');
    } finally {
      setBusy(false);
    }
  };

  const downloadIncomingShare = async (row: IncomingShareRow) => {
    if (!user) return;
    setError(null);
    setBusy(true);
    try {
      const localKeys = await getLocalIdentityKeys(user.id);
      if (!localKeys) {
        throw new Error('Your private sharing key is not on this browser.');
      }

      const supabase = createSupabaseBrowserClient();
      const { data: blob, error: dlErr } = await supabase.storage
        .from('vault')
        .download(row.storage_path);
      if (dlErr || !blob) throw dlErr ?? new Error('Download failed.');

      const dek = await hpkeUnwrapDek(localKeys.x25519PrivateKey, {
        enc: fromByteaHex(row.hpke_enc),
        ciphertext: fromByteaHex(row.wrapped_dek_hpke),
      });

      const containerBytes = new Uint8Array(await blob.arrayBuffer());
      const { plaintext } = await openContainerV2(containerBytes, { dek });

      // Decrypt filename + optional secret note if available
      let filename = `shared-${row.file_id.slice(0, 8)}.bin`;
      let secretNote: string | null = null;
      const { data: metaRow } = await supabase
        .from('file_metadata')
        .select('encrypted_name')
        .eq('file_id', row.file_id)
        .maybeSingle();
      if (metaRow?.encrypted_name) {
        const nameBytes = fromByteaHex(metaRow.encrypted_name as string);
        const namePlain = await aeadDecrypt(
          AeadAlgorithm.Aes256Gcm,
          dek,
          nameBytes.subarray(0, 12),
          nameBytes.subarray(12)
        );
        const decodedMeta = new TextDecoder().decode(namePlain);
        try {
          const parsed = JSON.parse(decodedMeta) as { name?: string; secretNote?: string };
          if (parsed && typeof parsed.name === 'string') {
            filename = parsed.name;
            if (typeof parsed.secretNote === 'string' && parsed.secretNote.length > 0) {
              secretNote = parsed.secretNote;
            }
          } else {
            filename = decodedMeta;
          }
        } catch {
          filename = decodedMeta;
        }
      }

      const url = URL.createObjectURL(new Blob([new Uint8Array(plaintext)]));
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      if (secretNote) {
        setRevealedSecret({ filename, secretNote });
        setCopiedSecret(false);
        setNotice(`Decrypted ${filename} — attached password/note unlocked below.`);
      } else {
        setRevealedSecret(null);
        setNotice(`Decrypted & downloaded ${filename}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decrypt shared file.');
    } finally {
      setBusy(false);
    }
  };

  const revokeShare = async (shareId: string) => {
    setError(null);
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase
        .from('sharing_records')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', shareId);
      setNotice('Share revoked.');
      await refreshServerShares();
    } finally {
      setBusy(false);
    }
  };

  const addContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanHex = pubHex.replace(/[^0-9a-fA-F]/g, '');
    if (cleanHex.length !== 64) {
      setError('X25519 public key must be 32 bytes (64 hex characters).');
      return;
    }
    const fingerprint = await computeKeyFingerprint(cleanHex);
    const next: LocalContact[] = [
      {
        id: crypto.randomUUID(),
        label: label.trim(),
        handle: handle.trim(),
        publicKeyHex: cleanHex.toLowerCase(),
        fingerprint,
        verified: false,
        favorite: false,
        addedAt: new Date().toISOString(),
      },
      ...contacts,
    ];
    setContacts(next);
    saveContacts(next);
    setLabel('');
    setHandle('');
    setPubHex('');
  };

  const toggleContact = (id: string, field: 'verified' | 'favorite') => {
    const next = contacts.map((c) => (c.id === id ? { ...c, [field]: !c[field] } : c));
    setContacts(next);
    saveContacts(next);
  };

  const removeContact = (id: string) => {
    const next = contacts.filter((c) => c.id !== id);
    setContacts(next);
    saveContacts(next);
  };

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 56px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '18px var(--page-px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <span className="label-caps">E2EE Sharing</span>
            <MaturityBadge level="BETA" />
          </div>
          <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: '26px', letterSpacing: '-0.03em' }}>
            Sharing &amp; Contacts
          </h1>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Send end-to-end encrypted files by <strong>@username</strong>. Only the recipient&apos;s browser can unwrap the key and decrypt.
          </p>
        </div>
      </div>

      <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '20px var(--page-px)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {(
            [
              ['new-share', 'Send by @username'],
              ['shared-with-me', `Shared with me (${incoming.length})`],
              ['shared-by-me', `Shared by me (${outgoing.length})`],
              ['contacts', 'Contacts & Safety Numbers'],
            ] as const
          ).map(([id, title]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`btn btn-sm ${tab === id ? 'btn-dark' : 'btn-outline'}`}
            >
              {title}
            </button>
          ))}
        </div>

        {error && <div className="error-box">{error}</div>}
        {notice && (
          <div style={{ background: 'var(--success-bg)', border: '1px solid var(--success)', color: 'var(--success)', borderRadius: '8px', padding: '10px 14px', fontSize: '13px' }}>
            {notice}
          </div>
        )}

        {tab !== 'contacts' && authChecked && !user ? (
          <div className="card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              Sign in with your account to send or receive encrypted files by <strong>@username</strong>.
            </p>
            <Link href="/auth/login?next=/sharing" className="btn btn-dark btn-sm" style={{ alignSelf: 'flex-start' }}>
              Sign in
            </Link>
          </div>
        ) : tab === 'new-share' && user ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: '16px', alignItems: 'start' }}>
            <div className="card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {!myKeysReady && (
                <div style={{ background: 'var(--warning-bg)', border: '1px solid var(--warning)', padding: '12px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '12px', color: 'var(--warning)' }}>
                    Publish your sharing key once so others can send you encrypted files.
                  </span>
                  <button onClick={setupMyKeys} disabled={busy} className="btn btn-dark btn-sm">
                    Publish My Sharing Key
                  </button>
                </div>
              )}

              <form onSubmit={lookupUsername} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="input"
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  placeholder="Enter friend's username (e.g. alice_42)"
                  style={{ flex: 1, minWidth: '200px' }}
                />
                <button type="submit" disabled={busy} className="btn btn-outline btn-md">
                  Find user
                </button>
              </form>

              {recipient && (
                <form onSubmit={sendEncryptedShare} style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
                  <div style={{ padding: '10px 12px', background: 'var(--bg-subtle)', borderRadius: '8px', fontSize: '13px' }}>
                    <div>Recipient: <strong>@{recipient.username}</strong></div>
                    {recipient.fingerprint ? (
                      <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                        Safety Number: {recipient.fingerprint}
                      </div>
                    ) : (
                      <div style={{ fontSize: '12px', color: 'var(--danger)', marginTop: '4px' }}>
                        User has not published a sharing key yet.
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="field-label" htmlFor="share-file-inp">Choose file to encrypt &amp; send</label>
                    <input id="share-file-inp" type="file" required onChange={(e) => setShareFile(e.target.files?.[0] ?? null)} />
                  </div>

                  <div>
                    <label className="field-label" htmlFor="share-secret-note">
                      Attach password or secret note (optional, E2EE)
                    </label>
                    <input
                      id="share-secret-note"
                      type="text"
                      className="input"
                      value={shareSecretNote}
                      onChange={(e) => setShareSecretNote(e.target.value)}
                      placeholder="e.g. Archive password, PIN, or short note for recipient"
                      maxLength={1500}
                    />
                    <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                      Encrypted inside the recipient-locked envelope — the server never sees it.
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <label className="field-label" htmlFor="share-alg" style={{ marginBottom: 0 }}>Cipher:</label>
                      <select
                        id="share-alg"
                        value={shareAlg}
                        onChange={(e) => setShareAlg(Number(e.target.value) as AeadAlgorithm)}
                        className="input"
                        style={{ width: 'auto', padding: '6px 10px', fontSize: '12px' }}
                      >
                        <option value={AeadAlgorithm.Aes256Gcm}>AES-256-GCM</option>
                        <option value={AeadAlgorithm.ChaCha20Poly1305}>ChaCha20-Poly1305</option>
                        <option value={AeadAlgorithm.XChaCha20Poly1305}>XChaCha20-Poly1305 (24B nonce)</option>
                      </select>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <label className="field-label" htmlFor="share-exp" style={{ marginBottom: 0 }}>Expires in:</label>
                      <select id="share-exp" value={expiryHours} onChange={(e) => setExpiryHours(e.target.value)} className="input" style={{ width: 'auto', padding: '6px 10px', fontSize: '12px' }}>
                        <option value="24">24 hours</option>
                        <option value="168">7 days</option>
                        <option value="720">30 days</option>
                      </select>
                    </div>
                  </div>

                  <button type="submit" disabled={busy || !recipient.x25519_pub || !shareFile} className="btn btn-dark btn-lg">
                    {busy ? 'Encrypting & Uploading…' : `Encrypt & Send to @${recipient.username}`}
                  </button>
                </form>
              )}
            </div>

            <div className="card" style={{ padding: '16px', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.55, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <strong style={{ color: 'var(--text-primary)', fontSize: '13px' }}>How username sharing stays private</strong>
              <div>1. Your browser encrypts the file with a fresh random key.</div>
              <div>2. That key is locked specifically for your friend&apos;s public key (HPKE).</div>
              <div>3. The server only ever sees scrambled ciphertext.</div>
            </div>
          </div>
        ) : tab === 'shared-with-me' && user ? (
          <div className="card">
            <div className="card-header">
              <span style={{ fontWeight: 700, fontSize: '14px' }}>Incoming Encrypted Shares</span>
              {!myKeysReady && (
                <button onClick={setupMyKeys} disabled={busy} className="btn btn-dark btn-sm">
                  Publish My Sharing Key
                </button>
              )}
            </div>
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {revealedSecret && (
                <div style={{ padding: '14px', border: '1px solid var(--navy-900)', borderRadius: 'var(--radius-btn)', background: 'var(--bg-subtle)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span className="label-caps" style={{ color: 'var(--text-primary)' }}>
                      Attached Password / Secret Note · {revealedSecret.filename}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setRevealedSecret(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <code style={{ flex: 1, fontFamily: 'var(--mono)', fontSize: '13px', padding: '8px 10px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'var(--radius-btn)', wordBreak: 'break-all' }}>
                      {revealedSecret.secretNote}
                    </code>
                    <button
                      type="button"
                      className="btn btn-dark btn-sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(revealedSecret.secretNote);
                        setCopiedSecret(true);
                      }}
                    >
                      {copiedSecret ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}
              {incoming.length === 0 ? (
                <div className="empty-state">
                  <strong style={{ color: 'var(--text-primary)', fontSize: '14px' }}>No incoming encrypted shares</strong>
                  <span style={{ fontSize: '13px' }}>Files shared with your @username will appear here once sent.</span>
                </div>
              ) : (
                incoming.map((row) => (
                  <div key={row.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px', border: '1px solid var(--border)', borderRadius: '8px', gap: '10px', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '13px' }}>Encrypted File ({row.size_bytes} bytes)</div>
                      <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                        Received {new Date(row.created_at).toLocaleString()}
                      </div>
                    </div>
                    <button onClick={() => downloadIncomingShare(row)} disabled={busy} className="btn btn-dark btn-sm">
                      Decrypt &amp; Download
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : tab === 'shared-by-me' && user ? (
          <div className="card">
            <div className="card-header">
              <span style={{ fontWeight: 700, fontSize: '14px' }}>Outgoing Shares</span>
            </div>
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {outgoing.length === 0 ? (
                <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>You haven&apos;t shared any files yet.</p>
              ) : (
                outgoing.map((row) => (
                  <div key={row.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px', border: '1px solid var(--border)', borderRadius: '8px', gap: '10px' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '13px' }}>Share {row.id.slice(0, 8)}…</div>
                      <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                        {row.revoked_at ? `Revoked ${new Date(row.revoked_at).toLocaleDateString()}` : `Active · Expires ${row.expires_at ? new Date(row.expires_at).toLocaleDateString() : 'Never'}`}
                      </div>
                    </div>
                    {!row.revoked_at && (
                      <button onClick={() => revokeShare(row.id)} disabled={busy} className="btn btn-outline btn-sm" style={{ color: 'var(--danger)' }}>
                        Revoke
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="card" style={{ padding: '14px 18px', fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              <strong style={{ color: 'var(--text-primary)' }}>How contacts &amp; Safety Numbers work:</strong> Add a friend&apos;s public key below to generate their unique Safety Number fingerprint. Compare that code with them over a phone call or in person — if it matches, you know nobody tampered with their key.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px', alignItems: 'start' }}>
              <div className="card">
                <div className="card-header">
                  <span style={{ fontWeight: 700, fontSize: '15px' }}>Add Recipient Public Key</span>
                </div>
                <form onSubmit={addContact} style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div>
                    <label className="field-label" htmlFor="c-label">Display name</label>
                    <input id="c-label" type="text" required className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Alice" />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="c-handle">Username or email</label>
                    <input id="c-handle" type="text" required className="input" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="alice@example.com" />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="c-pub">X25519 public key (64 hex chars)</label>
                    <textarea id="c-pub" rows={3} required className="input" value={pubHex} onChange={(e) => setPubHex(e.target.value)} placeholder="32-byte public key in hex" style={{ fontFamily: 'var(--mono)', fontSize: '12px' }} />
                  </div>
                  <button type="submit" className="btn btn-dark btn-md">Compute Safety Number &amp; Save</button>
                </form>
              </div>

              <div className="card">
                <div className="card-header">
                  <span style={{ fontWeight: 700, fontSize: '15px' }}>Saved Contacts ({contacts.length})</span>
                </div>
                <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {contacts.length === 0 ? (
                    <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>No contacts saved yet.</p>
                  ) : (
                    contacts.map((c) => (
                      <div key={c.id} style={{ padding: '14px', border: '1px solid var(--border)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                          <div>
                            <span style={{ fontWeight: 700, fontSize: '14px' }}>{c.label}</span>
                            <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: '8px' }}>{c.handle}</span>
                          </div>
                          <span className={`badge ${c.verified ? 'badge-success' : 'badge-neutral'}`}>
                            {c.verified ? 'Verified' : 'Unverified'}
                          </span>
                        </div>
                        <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', background: 'var(--bg-subtle)', padding: '8px 10px', borderRadius: '6px', wordBreak: 'break-all' }}>
                          Safety number: {c.fingerprint}
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button onClick={() => toggleContact(c.id, 'verified')} className="btn btn-outline btn-sm">
                            {c.verified ? 'Mark unverified' : 'Mark verified'}
                          </button>
                          <button onClick={() => toggleContact(c.id, 'favorite')} className="btn btn-ghost btn-sm">
                            {c.favorite ? '★ Favorite' : '☆ Favorite'}
                          </button>
                          <button onClick={() => removeContact(c.id)} className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}>
                            Remove
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
