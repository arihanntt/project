'use client';

import { useRef, useState } from 'react';
import MaturityBadge from '@/components/MaturityBadge';
import { extractBitPlane, runStegoSelfTest } from '@/lib/analysis/steganalysis';
import { runForensicsInspection, type ForensicsReport } from '@/lib/analysis/forensics';
import { fileToImageData } from '@/lib/image/utils';
import type { ImageCover } from '@/lib/stego/types';

export default function ForensicsPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [report, setReport] = useState<ForensicsReport | null>(null);
  const [stegoStats, setStegoStats] = useState<ReturnType<typeof runStegoSelfTest> | null>(null);
  const [imgCover, setImgCover] = useState<ImageCover | null>(null);
  const [channel, setChannel] = useState<'r' | 'g' | 'b' | 'a' | 'rgb'>('r');
  const [bit, setBit] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const renderBitPlane = (cover: ImageCover, ch: 'r' | 'g' | 'b' | 'a' | 'rgb', b: number) => {
    const plane = extractBitPlane(cover, ch, b);
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = cover.width;
    canvas.height = cover.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.putImageData(new ImageData(new Uint8ClampedArray(plane), cover.width, cover.height), 0, 0);
    }
  };

  const handleFile = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setReport(null);
    setStegoStats(null);
    setImgCover(null);

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setReport(runForensicsInspection(bytes));

      if (file.type.startsWith('image/')) {
        const img = await fileToImageData(file);
        const cover: ImageCover = { kind: 'image', width: img.width, height: img.height, data: img.data };
        setImgCover(cover);
        setStegoStats(runStegoSelfTest(cover));
        setTimeout(() => renderBitPlane(cover, channel, bit), 0);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Inspection failed.');
    }
  };

  const exportJson = () => {
    if (!report) return;
    const payload = JSON.stringify({ forensics: report, steganalysis: stegoStats }, null, 2);
    const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'stealthdrop-forensics-report.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <span className="label-caps">Read-Only Inspector</span>
            <MaturityBadge level="BETA" />
          </div>
          <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: 'clamp(28px, 4vw, 44px)', letterSpacing: '-0.04em', lineHeight: 1.0 }}>
            Steganalysis & Forensics Lab
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '8px' }}>
            Bit-plane viewer, Chi-square & RS/SPA tests, magic-byte ID, PNG chunk inspector, and trailing-archive scanner. Runs locally; never executes embedded content.
          </p>
        </div>
      </div>

      <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div className="card" style={{ padding: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <input type="file" onChange={(e) => handleFile(e.target.files?.[0] ?? null)} />
          {report && (
            <button onClick={exportJson} className="btn btn-outline btn-sm">Export JSON Report</button>
          )}
        </div>

        {error && <div className="error-box">{error}</div>}

        {report && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
            <div className="card">
              <div className="card-header"><span style={{ fontWeight: 700 }}>File & Signature Forensics</span></div>
              <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px' }}>
                <div><strong>Format:</strong> {report.magic.format} ({report.magic.mime})</div>
                <div><strong>Size:</strong> {report.sizeBytes} bytes</div>
                <div><strong>Trailing bytes after EOF:</strong> {report.trailingBytesAfterEof}</div>
                {report.toolPatternHints.length > 0 && (
                  <div style={{ background: 'var(--warning-bg)', padding: '10px', borderRadius: '6px', color: 'var(--warning)' }}>
                    {report.toolPatternHints.map((h, i) => <div key={i}>• {h}</div>)}
                  </div>
                )}
                {report.embeddedSignatures.length > 0 && (
                  <div>
                    <strong>Embedded Signatures:</strong>
                    {report.embeddedSignatures.map((s, i) => (
                      <div key={i} style={{ fontFamily: 'var(--mono)', fontSize: '12px' }}>
                        {s.signature} @ offset {s.offset} ({s.note})
                      </div>
                    ))}
                  </div>
                )}
                {report.pngChunks.length > 0 && (
                  <div>
                    <strong>PNG Chunks ({report.pngChunks.length}):</strong>
                    <div style={{ maxHeight: '180px', overflowY: 'auto', fontFamily: 'var(--mono)', fontSize: '11px', marginTop: '6px' }}>
                      {report.pngChunks.map((c, i) => (
                        <div key={i}>{c.type} ({c.length} B) @ {c.offset}{c.preview ? ` — ${c.preview}` : ''}</div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {stegoStats && imgCover && (
              <div className="card">
                <div className="card-header">
                  <span style={{ fontWeight: 700 }}>Statistical & Bit-Plane View</span>
                  <span className="badge badge-neutral">Risk: {stegoStats.risk}</span>
                </div>
                <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px' }}>
                  <div>Chi-Square: <strong>{stegoStats.chiSquare.chiSquare.toFixed(2)}</strong> (PoV ratio {(stegoStats.chiSquare.suspiciousPairsRatio * 100).toFixed(1)}%)</div>
                  <div>RS Estimated Rate: <strong>{(stegoStats.rs.estimatedRate * 100).toFixed(1)}%</strong></div>
                  <div>Shannon Entropy (R/G/B): {stegoStats.entropy.r.toFixed(2)} / {stegoStats.entropy.g.toFixed(2)} / {stegoStats.entropy.b.toFixed(2)}</div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <select
                      value={channel}
                      onChange={(e) => {
                        const c = e.target.value as 'r' | 'g' | 'b' | 'a' | 'rgb';
                        setChannel(c);
                        renderBitPlane(imgCover, c, bit);
                      }}
                      className="input"
                      style={{ width: 'auto', padding: '6px 10px', fontSize: '12px' }}
                    >
                      <option value="r">Red</option>
                      <option value="g">Green</option>
                      <option value="b">Blue</option>
                      <option value="a">Alpha</option>
                      <option value="rgb">RGB</option>
                    </select>
                    <select
                      value={bit}
                      onChange={(e) => {
                        const nb = Number(e.target.value);
                        setBit(nb);
                        renderBitPlane(imgCover, channel, nb);
                      }}
                      className="input"
                      style={{ width: 'auto', padding: '6px 10px', fontSize: '12px' }}
                    >
                      {[0, 1, 2, 3, 4, 5, 6, 7].map((b) => (
                        <option key={b} value={b}>Bit {b}{b === 0 ? ' (LSB)' : b === 7 ? ' (MSB)' : ''}</option>
                      ))}
                    </select>
                  </div>
                  <canvas ref={canvasRef} style={{ maxWidth: '100%', border: '1px solid var(--border)', borderRadius: '6px' }} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
