import MaturityBadge from '@/components/MaturityBadge';
import { getSupportMatrix } from '@/lib/stego/registry';
import type { MaturityLevel } from '@/components/MaturityBadge';

export default function WikiPage() {
  const matrix = getSupportMatrix();

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)' }}>
          <span className="label-caps">Documentation & Support Matrix</span>
          <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: 'clamp(28px, 4vw, 44px)', letterSpacing: '-0.04em', lineHeight: 1.0, marginTop: '8px' }}>
            Steganography Wiki
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '8px' }}>
            Generated directly from the technique registry so documentation never drifts from what actually works.
          </p>
        </div>
      </div>

      <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div className="card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 700 }}>What should I use?</h2>
          <ul style={{ paddingLeft: '20px', fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.7 }}>
            <li><strong>Need to hide a secret in an image with low distortion:</strong> use <em>Keyed ChaCha20 LSB (PNG/BMP)</em> and transfer as an uncompressed file (never via social media recompression).</li>
            <li><strong>Need higher image capacity:</strong> use <em>Adaptive Texture LSB</em> (prioritizes high-texture pixels; 2 bpc increases statistical detectability).</li>
            <li><strong>Sharing plain UTF-8 text:</strong> use <em>Zero-Width Unicode</em> (only on platforms that do not strip U+200B..U+FEFF).</li>
            <li><strong>Audio carrier:</strong> use <em>16-bit PCM WAV LSB</em> (never MP3/AAC).</li>
            <li><strong>Need resilience if a file is lost:</strong> use a <em>Carrier Chain</em> with XOR parity enabled.</li>
          </ul>
        </div>

        <div className="card">
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '15px' }}>Published Support Matrix ({matrix.length} techniques)</span>
          </div>
          <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {matrix.map((t) => (
              <div key={t.id} style={{ padding: '16px', border: '1px solid var(--border)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <strong style={{ fontSize: '15px' }}>{t.name}</strong>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--text-muted)', marginLeft: '10px' }}>
                      {t.media} · {t.supportedFormats.join(', ')}
                    </span>
                  </div>
                  <MaturityBadge level={t.maturity as MaturityLevel} />
                </div>
                {t.warnings.map((w, i) => (
                  <p key={i} style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>• {w}</p>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
