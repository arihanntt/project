export default function ComparePage() {
  const rows = [
    { tool: 'StealthDrop Secure', runsIn: 'Browser + Node CLI', crypto: 'Argon2id + AES-256-GCM / ChaCha20 + HPKE', media: 'PNG, BMP, Text, WAV, PDF + Carrier Chains', analysis: 'Chi-square, RS/SPA, Bit-planes, Forensics', note: 'Combines stego, E2EE vault/sharing, and self-test in one place.' },
    { tool: 'OpenPuff', runsIn: 'Windows Desktop', crypto: 'Multi-cipher cascade', media: 'Images, Audio, Video, Flash', analysis: 'None', note: 'Stronger raw carrier/format count on desktop; no web/sharing/CLI.' },
    { tool: 'OpenStego', runsIn: 'Desktop (Java)', crypto: 'AES / DES', media: 'Images (LSB, watermarking)', analysis: 'None', note: 'Mature desktop watermarking; no browser/E2EE sharing.' },
    { tool: 'Steghide', runsIn: 'Desktop CLI (C++)', crypto: 'Rijndael / Graph-theoretic', media: 'JPEG, BMP, WAV, AU', analysis: 'None', note: 'Supports native JPEG DCT coefficient embedding; StealthDrop does not yet.' },
    { tool: 'StegCloak', runsIn: 'JS / Web / CLI', crypto: 'AES-256-CTR + HMAC', media: 'Zero-width text', analysis: 'None', note: 'Focused specifically on text ZWC steganography.' },
    { tool: "Aperi'Solve", runsIn: 'Web', crypto: 'N/A (analysis)', media: 'Images', analysis: 'zsteg, steghide, binwalk, strings, exiftool, bit-planes', note: 'Much deeper multi-tool server-side analyzer suite; does not embed or share.' },
    { tool: 'Proton Drive / Tresorit', runsIn: 'Web / Mobile / Desktop', crypto: 'E2EE (PGP / NaCl / AES)', media: 'Any file (cloud storage)', analysis: 'None', note: 'Full enterprise compliance & mature mobile apps; no steganography.' },
  ];

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 60px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)' }}>
          <span className="label-caps">Honest Positioning</span>
          <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: 'clamp(28px, 4vw, 44px)', letterSpacing: '-0.04em', lineHeight: 1.0, marginTop: '8px' }}>
            How StealthDrop Compares
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '8px' }}>
            Encrypt it, hide it, share it, and measure how detectable it is, all in the browser — including where other tools are stronger.
          </p>
        </div>
      </div>

      <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '32px var(--page-px)' }}>
        <div className="card" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: 'var(--bg-subtle)', borderBottom: '1px solid var(--border)' }}>
                <th style={{ padding: '14px 16px' }}>Tool</th>
                <th style={{ padding: '14px 16px' }}>Platform</th>
                <th style={{ padding: '14px 16px' }}>Crypto</th>
                <th style={{ padding: '14px 16px' }}>Media</th>
                <th style={{ padding: '14px 16px' }}>Analysis</th>
                <th style={{ padding: '14px 16px' }}>Honest Tradeoff</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.tool} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '14px 16px', fontWeight: 700 }}>{r.tool}</td>
                  <td style={{ padding: '14px 16px' }}>{r.runsIn}</td>
                  <td style={{ padding: '14px 16px' }}>{r.crypto}</td>
                  <td style={{ padding: '14px 16px' }}>{r.media}</td>
                  <td style={{ padding: '14px 16px' }}>{r.analysis}</td>
                  <td style={{ padding: '14px 16px', color: 'var(--text-secondary)' }}>{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
