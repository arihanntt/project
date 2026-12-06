'use client';

import { useState } from 'react';
import Link from 'next/link';
import MaturityBadge, { type MaturityLevel } from '@/components/MaturityBadge';
import { PlainGuideCard } from '@/components/PlainGuide';
import { AeadAlgorithm, type LayerPasswords } from '@/lib/crypto/v2/types';
import type { EccLevel } from '@/lib/stego/ecc';
import {
  getTechnique,
  listTechniques,
  recommendTechniques,
  scoreImageCoverSuitability,
} from '@/lib/stego/registry';
import { inspectUnicodeText } from '@/lib/stego/techniques/text-zwc';
import { embedVideoFrameSequence, extractVideoFrameSequence } from '@/lib/stego/techniques/video-frames';
import { runStegoSelfTest } from '@/lib/analysis/steganalysis';
import { fileToImageData, imageDataToPngBlob } from '@/lib/image/utils';
import type { AdvisorGoal, ImageCover, StegoMediaKind } from '@/lib/stego/types';

const MEDIA_PLAIN_DESC: Record<StegoMediaKind, { title: string; tip: string }> = {
  image: {
    title: 'Hide inside a PNG or BMP photo',
    tip: 'Always send the result as an original file (not via WhatsApp/Instagram photo compression, which erases hidden data).',
  },
  text: {
    title: 'Hide inside ordinary text',
    tip: 'Invisible characters or whitespace are tucked inside your text. Works best in plain text or apps that preserve Unicode.',
  },
  audio: {
    title: 'Hide inside a WAV audio clip',
    tip: 'Uses uncompressed 16-bit PCM WAV files so the audio sounds identical to human ears.',
  },
  video: {
    title: 'Split across lossless PNG video frames',
    tip: 'Spread your secret across 2+ PNG frames. Turn on parity so even if 1 frame is lost, your secret still opens.',
  },
  document: {
    title: 'Hide inside a PDF or Word (.docx) file',
    tip: 'Attaches an encrypted block without changing how the document looks when opened.',
  },
};

export default function StudioPage() {
  const [mode, setMode] = useState<'embed' | 'extract'>('embed');
  const [media, setMedia] = useState<StegoMediaKind>('image');
  const [goal, setGoal] = useState<AdvisorGoal>('stealth');
  const [selectedTechId, setSelectedTechId] = useState<string>('image-keyed-lsb');
  const [density, setDensity] = useState<1 | 2>(1);
  const [alg, setAlg] = useState<AeadAlgorithm>(AeadAlgorithm.Aes256Gcm);
  const [ecc, setEcc] = useState<EccLevel>('low');
  const [videoParity, setVideoParity] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [password, setPassword] = useState('');
  const [multiLayer, setMultiLayer] = useState(false);
  const [placePw, setPlacePw] = useState('');
  const [headerPw, setHeaderPw] = useState('');

  const [secretText, setSecretText] = useState('');
  const [coverText, setCoverText] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [videoFiles, setVideoFiles] = useState<File[]>([]);
  const [origAudioUrl, setOrigAudioUrl] = useState<string | null>(null);
  const [stegoAudioUrl, setStegoAudioUrl] = useState<string | null>(null);
  const [suitability, setSuitability] = useState<ReturnType<typeof scoreImageCoverSuitability> | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultText, setResultText] = useState<string | null>(null);
  const [downloads, setDownloads] = useState<Array<{ url: string; name: string }>>([]);
  const [selfTest, setSelfTest] = useState<ReturnType<typeof runStegoSelfTest> | null>(null);

  const mediaTechniques = listTechniques(media === 'video' ? 'image' : media);
  const activeTech =
    mediaTechniques.find((t) => t.id === selectedTechId) ?? mediaTechniques[0];
  const recommendations = recommendTechniques(goal, media === 'video' ? 'image' : media);
  const zwcInspection = media === 'text' && coverText ? inspectUnicodeText(coverText) : null;

  const switchMedia = (next: StegoMediaKind) => {
    setMedia(next);
    setCoverFile(null);
    setVideoFiles([]);
    setSuitability(null);
    setError(null);
    setResultText(null);
    const list = listTechniques(next === 'video' ? 'image' : next);
    if (list[0]) setSelectedTechId(list[0].id);
  };

  const getPasswords = (): string | LayerPasswords =>
    multiLayer
      ? {
          encryption: password,
          placement: placePw || password,
          header: headerPw || password,
        }
      : password;

  const handleCoverFile = async (f: File | null) => {
    setCoverFile(f);
    setSuitability(null);
    if (origAudioUrl) {
      URL.revokeObjectURL(origAudioUrl);
      setOrigAudioUrl(null);
    }
    if (!f) return;
    if (media === 'image') {
      try {
        const img = await fileToImageData(f);
        setSuitability(
          scoreImageCoverSuitability({
            kind: 'image',
            width: img.width,
            height: img.height,
            data: img.data,
          })
        );
      } catch {
        // ignore
      }
    } else if (media === 'audio') {
      setOrigAudioUrl(URL.createObjectURL(f));
    }
  };

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResultText(null);
    setSelfTest(null);
    for (const d of downloads) URL.revokeObjectURL(d.url);
    setDownloads([]);
    if (stegoAudioUrl) {
      URL.revokeObjectURL(stegoAudioUrl);
      setStegoAudioUrl(null);
    }

    if (!password) {
      setError('Please enter a password to lock or unlock your secret.');
      return;
    }

    setBusy(true);
    try {
      const passwords = getPasswords();

      if (media === 'video') {
        if (videoFiles.length < 2) throw new Error('Select at least 2 PNG frames.');
        const frames: ImageCover[] = [];
        for (const f of videoFiles) {
          const img = await fileToImageData(f);
          frames.push({ kind: 'image', width: img.width, height: img.height, data: img.data });
        }
        if (mode === 'embed') {
          const payload = new TextEncoder().encode(secretText);
          if (payload.length === 0) throw new Error('Enter a secret message.');
          const outFrames = await embedVideoFrameSequence(frames, payload, {
            passwords,
            alg,
            ecc,
            enableParity: videoParity,
          });
          const outs: Array<{ url: string; name: string }> = [];
          for (let i = 0; i < outFrames.length; i++) {
            const f = outFrames[i];
            const blob = await imageDataToPngBlob(
              new ImageData(new Uint8ClampedArray(f.data), f.width, f.height)
            );
            outs.push({ url: URL.createObjectURL(blob), name: `frame-${String(i + 1).padStart(3, '0')}.png` });
          }
          setDownloads(outs);
        } else {
          const pt = await extractVideoFrameSequence(frames, { passwords, ecc });
          setResultText(new TextDecoder().decode(pt));
        }
        return;
      }

      if (mode === 'embed') {
        const payload = new TextEncoder().encode(secretText);
        if (payload.length === 0) throw new Error('Enter a secret message.');

        if (media === 'image') {
          if (!coverFile) throw new Error('Choose a cover image first.');
          const img = await fileToImageData(coverFile);
          const cover: ImageCover = { kind: 'image', width: img.width, height: img.height, data: img.data };
          const tech = getTechnique<ImageCover>(activeTech.id);
          const { stego } = await tech.embed(cover, payload, { passwords, alg, ecc, density });
          setSelfTest(runStegoSelfTest(stego));
          const blob = await imageDataToPngBlob(new ImageData(new Uint8ClampedArray(stego.data), stego.width, stego.height));
          setDownloads([{ url: URL.createObjectURL(blob), name: 'stealthdrop-v2.png' }]);
        } else if (media === 'text') {
          const tech = getTechnique(activeTech.id);
          const { stego } = await tech.embed({ kind: 'text', text: coverText }, payload, { passwords, alg, ecc });
          if (stego.kind === 'text') setResultText(stego.text);
        } else if (media === 'audio') {
          if (!coverFile) throw new Error('Choose a WAV audio file first.');
          const wavBytes = new Uint8Array(await coverFile.arrayBuffer());
          const tech = getTechnique(activeTech.id);
          const { stego } = await tech.embed({ kind: 'audio', wavBytes }, payload, { passwords, alg, ecc });
          if (stego.kind === 'audio') {
            const url = URL.createObjectURL(new Blob([new Uint8Array(stego.wavBytes)], { type: 'audio/wav' }));
            setStegoAudioUrl(url);
            setDownloads([{ url, name: 'stealthdrop-v2.wav' }]);
          }
        } else if (media === 'document') {
          if (!coverFile) throw new Error('Choose a PDF or Word (.docx) file first.');
          const bytes = new Uint8Array(await coverFile.arrayBuffer());
          const tech = getTechnique(activeTech.id);
          const { stego } = await tech.embed({ kind: 'document', pdfBytes: bytes }, payload, { passwords, alg, ecc });
          if (stego.kind === 'document') {
            const isDocx = activeTech.id === 'doc-docx-metadata';
            const mime = isDocx ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf';
            const ext = isDocx ? 'docx' : 'pdf';
            setDownloads([{ url: URL.createObjectURL(new Blob([new Uint8Array(stego.pdfBytes)], { type: mime })), name: `stealthdrop-v2.${ext}` }]);
          }
        }
      } else {
        if (media === 'image') {
          if (!coverFile) throw new Error('Choose the encoded PNG image.');
          const img = await fileToImageData(coverFile);
          const cover: ImageCover = { kind: 'image', width: img.width, height: img.height, data: img.data };
          const tech = getTechnique<ImageCover>(activeTech.id);
          const pt = await tech.extract(cover, { passwords, ecc, density });
          setResultText(new TextDecoder().decode(pt));
        } else if (media === 'text') {
          const tech = getTechnique(activeTech.id);
          const pt = await tech.extract({ kind: 'text', text: coverText }, { passwords, ecc });
          setResultText(new TextDecoder().decode(pt));
        } else if (media === 'audio') {
          if (!coverFile) throw new Error('Choose the encoded WAV audio file.');
          const wavBytes = new Uint8Array(await coverFile.arrayBuffer());
          const tech = getTechnique(activeTech.id);
          const pt = await tech.extract({ kind: 'audio', wavBytes }, { passwords, ecc });
          setResultText(new TextDecoder().decode(pt));
        } else if (media === 'document') {
          if (!coverFile) throw new Error('Choose the encoded PDF or DOCX file.');
          const bytes = new Uint8Array(await coverFile.arrayBuffer());
          const tech = getTechnique(activeTech.id);
          const pt = await tech.extract({ kind: 'document', pdfBytes: bytes }, { passwords, ecc });
          setResultText(new TextDecoder().decode(pt));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Check your password and file format.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 56px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '18px var(--page-px)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className="label-caps">All-in-One Workspace</span>
              <MaturityBadge level="BETA" />
            </div>
            <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: '26px', letterSpacing: '-0.03em' }}>
              Multi-Media Studio
            </h1>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
              Everything runs locally in your browser. Safe encryption defaults are already picked for you.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Link href="/network-lab" className="btn btn-outline btn-sm">Network Lab</Link>
            <Link href="/forensics" className="btn btn-outline btn-sm">Inspect a File</Link>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '20px var(--page-px)', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 330px', gap: '16px', alignItems: 'start' }}>
        <form onSubmit={run} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Step 1 */}
          <div className="card" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Step 1 — Choose action &amp; file type
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button type="button" onClick={() => setMode('embed')} className={`btn btn-sm ${mode === 'embed' ? 'btn-dark' : 'btn-outline'}`}>Hide a secret</button>
              <button type="button" onClick={() => setMode('extract')} className={`btn btn-sm ${mode === 'extract' ? 'btn-dark' : 'btn-outline'}`}>Reveal a secret</button>
              <span style={{ borderLeft: '1px solid var(--border)', height: '18px', marginInline: '4px' }} />
              {(['image', 'text', 'audio', 'video', 'document'] as const).map((m) => (
                <button key={m} type="button" onClick={() => switchMedia(m)} className={`btn btn-sm ${media === m ? 'btn-dark' : 'btn-outline'}`}>
                  {m === 'video' ? 'Video Frames' : m.charAt(0).toUpperCase() + m.slice(1)}
                </button>
              ))}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
              <strong>{MEDIA_PLAIN_DESC[media].title}:</strong> {MEDIA_PLAIN_DESC[media].tip}
            </div>
          </div>

          {/* Step 2 */}
          <div className="card" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Step 2 — {mode === 'embed' ? 'Add your cover file & secret message' : 'Upload the file to unlock'}
            </div>
            {media === 'text' ? (
              <>
                <textarea rows={3} className="input" value={coverText} onChange={(e) => setCoverText(e.target.value)} placeholder={mode === 'embed' ? 'Paste normal text to hide your secret inside…' : 'Paste the text that contains the hidden secret…'} />
                {zwcInspection && zwcInspection.warnings.length > 0 && (
                  <div style={{ fontSize: '12px', color: 'var(--warning)', background: 'var(--warning-bg)', padding: '8px 10px', borderRadius: '6px' }}>
                    {zwcInspection.warnings.join(' ')}
                  </div>
                )}
              </>
            ) : media === 'video' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <input type="file" multiple accept="image/png" aria-label="Choose lossless PNG frames" onChange={(e) => setVideoFiles(Array.from(e.target.files ?? []))} />
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                  <input type="checkbox" checked={videoParity} onChange={(e) => setVideoParity(e.target.checked)} />
                  Backup parity (recommended: recovers your secret even if 1 frame is missing)
                </label>
              </div>
            ) : (
              <input
                type="file"
                aria-label="Choose carrier file"
                accept={media === 'image' ? 'image/png,image/bmp,image/*' : media === 'audio' ? 'audio/wav' : '.pdf,.docx'}
                onChange={(e) => handleCoverFile(e.target.files?.[0] ?? null)}
              />
            )}

            {suitability && (
              <div style={{ fontSize: '12px', padding: '8px 10px', borderRadius: '6px', background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
                Image quality for hiding: <strong>{suitability.score}/100 ({suitability.rating})</strong>
                {suitability.warnings.length > 0 && ` — ${suitability.warnings.join(' ')}`}
              </div>
            )}

            {(origAudioUrl || stegoAudioUrl) && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                {origAudioUrl && (
                  <div>
                    <div className="label-caps" style={{ marginBottom: '4px' }}>Before</div>
                    <audio controls src={origAudioUrl} style={{ width: '100%', height: '32px' }} />
                  </div>
                )}
                {stegoAudioUrl && (
                  <div>
                    <div className="label-caps" style={{ marginBottom: '4px' }}>After (with secret)</div>
                    <audio controls src={stegoAudioUrl} style={{ width: '100%', height: '32px' }} />
                  </div>
                )}
              </div>
            )}

            {mode === 'embed' && (
              <div>
                <label className="field-label" htmlFor="studio-secret" style={{ marginBottom: '4px' }}>Your secret message</label>
                <textarea id="studio-secret" rows={3} className="input" value={secretText} onChange={(e) => setSecretText(e.target.value)} placeholder="Type the confidential message you want to hide…" />
              </div>
            )}
          </div>

          {/* Step 3 */}
          <div className="card" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Step 3 — Password lock
              </span>
              <button type="button" onClick={() => setShowAdvanced(!showAdvanced)} className="btn btn-ghost btn-sm">
                {showAdvanced ? 'Hide advanced options' : 'Advanced options (optional)'}
              </button>
            </div>
            <input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter a strong password (never sent to any server)" />

            {showAdvanced && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '8px', borderTop: '1px solid var(--border)' }}>
                {media !== 'video' && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: '12px', fontWeight: 600 }}>Hiding method:</span>
                    <select value={activeTech?.id} onChange={(e) => setSelectedTechId(e.target.value)} className="input" style={{ width: 'auto', padding: '6px 10px', fontSize: '12px' }}>
                      {mediaTechniques.map((t) => (
                        <option key={t.id} value={t.id}>{t.name} ({t.maturity})</option>
                      ))}
                    </select>
                    {activeTech && <MaturityBadge level={activeTech.maturity as MaturityLevel} />}
                    {activeTech?.id === 'image-adaptive-lsb' && (
                      <select value={density} onChange={(e) => setDensity(Number(e.target.value) as 1 | 2)} className="input" style={{ width: 'auto', padding: '6px 10px', fontSize: '12px' }}>
                        <option value={1}>1 bit/channel (stealthier)</option>
                        <option value={2}>2 bits/channel (2× space)</option>
                      </select>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {mode === 'embed' && (
                    <select value={alg} onChange={(e) => setAlg(Number(e.target.value) as AeadAlgorithm)} className="input" style={{ width: 'auto', padding: '6px 10px', fontSize: '12px' }}>
                      <option value={AeadAlgorithm.Aes256Gcm}>AES-256-GCM (Standard)</option>
                      <option value={AeadAlgorithm.ChaCha20Poly1305}>ChaCha20-Poly1305 (Fast mobile)</option>
                      <option value={AeadAlgorithm.XChaCha20Poly1305}>XChaCha20-Poly1305 (24-byte nonce)</option>
                    </select>
                  )}
                  <select value={ecc} onChange={(e) => setEcc(e.target.value as EccLevel)} className="input" style={{ width: 'auto', padding: '6px 10px', fontSize: '12px' }}>
                    <option value="low">Error protection: Standard (recommended)</option>
                    <option value="high">Error protection: High (extra recovery)</option>
                    <option value="none">Error protection: Off (max space)</option>
                  </select>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={multiLayer} onChange={(e) => setMultiLayer(e.target.checked)} />
                  Use separate passwords for where data is hidden vs. encryption
                </label>
                {multiLayer && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <input type="password" className="input" value={placePw} onChange={(e) => setPlacePw(e.target.value)} placeholder="Placement password" />
                    <input type="password" className="input" value={headerPw} onChange={(e) => setHeaderPw(e.target.value)} placeholder="Header password" />
                  </div>
                )}
              </div>
            )}
          </div>

          {error && <div className="error-box">{error}</div>}

          <button type="submit" disabled={busy} className="btn btn-dark btn-lg">
            {busy ? 'Working…' : mode === 'embed' ? 'Encrypt & Hide Secret' : 'Unlock & Reveal Secret'}
          </button>

          {downloads.length > 0 && (
            <div className="card" style={{ padding: '14px 16px', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="badge badge-success">Done ({downloads.length})</span>
              {downloads.map((d) => (
                <a key={d.name} href={d.url} download={d.name} className="btn btn-dark btn-sm">
                  Download {d.name}
                </a>
              ))}
            </div>
          )}

          {resultText !== null && (
            <div className="card" style={{ padding: '14px 16px' }}>
              <div className="field-label">{mode === 'embed' ? 'Copy this text (contains your hidden secret)' : 'Revealed secret'}</div>
              <pre style={{ fontFamily: 'var(--mono)', fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: 'var(--bg-subtle)', padding: '10px', borderRadius: '6px' }}>
                {resultText}
              </pre>
            </div>
          )}

          {selfTest && (
            <div className="card" style={{ padding: '12px 16px', fontSize: '12px' }}>
              <strong>Detectability check:</strong>{' '}
              <span className={`badge ${selfTest.risk === 'LOW' ? 'badge-success' : 'badge-neutral'}`}>{selfTest.risk} RISK</span>
              {' · '}Looks {selfTest.risk === 'LOW' ? 'natural' : 'slightly altered'} to statistical pixel checks.
            </div>
          )}
        </form>

        {/* Side-by-side Plain-English Guide + Advisor */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <PlainGuideCard
            title="What's happening here?"
            items={[
              {
                label: '1. Locked before hiding',
                text: 'Your message is scrambled with your password (Argon2id + AES-256-GCM) first, so even if someone finds where it is hidden, they only see random noise.',
              },
              {
                label: '2. No telltale fingerprints',
                text: 'Unlike older tools, v2 hides the header too — there are no plaintext magic markers for scanners to spot.',
              },
              {
                label: `3. Current method: ${activeTech?.name ?? 'Frame Sequence'}`,
                text: activeTech?.warnings[0] ?? 'Distributes your encrypted secret across multiple lossless PNG frames.',
              },
            ]}
          />

          <div className="card">
            <div className="card-header">
              <span style={{ fontWeight: 700, fontSize: '13px' }}>Which method should I pick?</span>
            </div>
            <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <select value={goal} onChange={(e) => setGoal(e.target.value as AdvisorGoal)} className="input" style={{ padding: '6px 10px', fontSize: '12px' }}>
                <option value="stealth">I want it to look completely normal</option>
                <option value="capacity">I want to fit a larger message</option>
                <option value="compression_robustness">What survives compression?</option>
                <option value="resize_robustness">What survives resizing?</option>
              </select>
              {recommendations.slice(0, 2).map((r) => (
                <div key={r.techniqueId} style={{ padding: '10px', border: '1px solid var(--border)', borderRadius: '6px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <strong style={{ fontSize: '12px' }}>{r.name}</strong>
                    <MaturityBadge level={r.maturity as MaturityLevel} />
                  </div>
                  <p style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>{r.reason}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
