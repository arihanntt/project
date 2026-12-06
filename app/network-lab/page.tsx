'use client';

import { useMemo, useState } from 'react';
import MaturityBadge from '@/components/MaturityBadge';

interface SyntheticPacket {
  seq: number;
  ipv4Id: string;
  tcpSeq: string;
  gapMs: number;
  bitSummary: string;
}

export default function NetworkLabPage() {
  const [channelType, setChannelType] = useState<'header' | 'timing'>('header');
  const [message, setMessage] = useState('HELLO');

  const packets = useMemo<SyntheticPacket[]>(() => {
    const bytes = new TextEncoder().encode(message.slice(0, 16));
    const out: SyntheticPacket[] = [];

    if (channelType === 'header') {
      for (let i = 0; i < bytes.length; i += 2) {
        const hi = bytes[i];
        const lo = i + 1 < bytes.length ? bytes[i + 1] : 0;
        const idVal = (hi << 8) | lo;
        const tcpVal = ((0x4a000000 | (idVal << 8) | i) >>> 0).toString(16).padStart(8, '0');
        out.push({
          seq: out.length + 1,
          ipv4Id: `0x${idVal.toString(16).padStart(4, '0')}`,
          tcpSeq: `0x${tcpVal}`,
          gapMs: 42 + ((i * 7) % 15),
          bitSummary: `${String.fromCharCode(hi)}${lo ? String.fromCharCode(lo) : ''}`,
        });
      }
    } else {
      for (let i = 0; i < Math.min(bytes.length, 4); i++) {
        for (let b = 7; b >= 0; b--) {
          const bit = (bytes[i] >> b) & 1;
          out.push({
            seq: out.length + 1,
            ipv4Id: `0x${(0x1000 + out.length * 17).toString(16)}`,
            tcpSeq: `0x${(0x80000000 + out.length * 1460).toString(16)}`,
            gapMs: bit === 1 ? 180 : 50,
            bitSummary: `bit ${bit}`,
          });
        }
      }
    }
    return out;
  }, [channelType, message]);

  const riskNote =
    channelType === 'header'
      ? 'HIGH detection risk: non-random IPv4 IDs or ASCII-biased TCP ISNs violate OS PRNG distributions and are flagged by passive IDS/entropy checks.'
      : 'HIGH detection risk: bimodal inter-packet delays (50ms vs 180ms) create a sharp two-peak histogram detected by Kolmogorov-Smirnov & regularity tests.';

  return (
    <div style={{ background: 'var(--bg-subtle)', minHeight: 'calc(100vh - 56px)' }}>
      <div style={{ background: '#fff', borderBottom: '1px solid var(--border)' }}>
        <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '18px var(--page-px)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <span className="label-caps">Offline Synthetic Simulator</span>
            <MaturityBadge level="EDUCATIONAL" />
          </div>
          <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: '26px', letterSpacing: '-0.03em' }}>
            Network Covert-Channel Lab
          </h1>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            100% offline educational visualizer using synthetic packet structs only — no network traffic is sent or intercepted.
          </p>
        </div>
      </div>

      <div style={{ maxWidth: 'var(--page-max)', margin: '0 auto', padding: '20px var(--page-px)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="card" style={{ padding: '16px', display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={() => setChannelType('header')} className={`btn btn-sm ${channelType === 'header' ? 'btn-dark' : 'btn-outline'}`}>
              Header-Field (IPv4 ID / TCP ISN)
            </button>
            <button onClick={() => setChannelType('timing')} className={`btn btn-sm ${channelType === 'timing' ? 'btn-dark' : 'btn-outline'}`}>
              Timing Channel (Inter-Packet Delay)
            </button>
          </div>
          <input
            type="text"
            className="input"
            maxLength={16}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Demo payload (max 16 chars)"
            style={{ maxWidth: '240px' }}
          />
        </div>

        <div style={{ background: 'var(--warning-bg)', border: '1px solid var(--warning)', borderRadius: '8px', padding: '12px 14px', fontSize: '12px', color: 'var(--warning)' }}>
          <strong>Detection Analysis:</strong> {riskNote}
        </div>

        <div className="card" style={{ overflowX: 'auto' }}>
          <div className="card-header">
            <span style={{ fontWeight: 700, fontSize: '14px' }}>Synthetic Packet Trace ({packets.length} frames)</span>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', fontFamily: 'var(--mono)', textAlign: 'left' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', background: 'var(--bg-subtle)' }}>
                <th style={{ padding: '8px 12px' }}>#</th>
                <th style={{ padding: '8px 12px' }}>IPv4 ID</th>
                <th style={{ padding: '8px 12px' }}>TCP Seq</th>
                <th style={{ padding: '8px 12px' }}>Gap (ms)</th>
                <th style={{ padding: '8px 12px' }}>Encoded</th>
                <th style={{ padding: '8px 12px' }}>Timing Bar</th>
              </tr>
            </thead>
            <tbody>
              {packets.map((p) => (
                <tr key={p.seq} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '7px 12px' }}>{p.seq}</td>
                  <td style={{ padding: '7px 12px' }}>{p.ipv4Id}</td>
                  <td style={{ padding: '7px 12px' }}>{p.tcpSeq}</td>
                  <td style={{ padding: '7px 12px' }}>{p.gapMs} ms</td>
                  <td style={{ padding: '7px 12px' }}>{p.bitSummary}</td>
                  <td style={{ padding: '7px 12px', width: '160px' }}>
                    <div style={{ height: '8px', width: `${Math.min(100, (p.gapMs / 200) * 100)}%`, background: p.gapMs > 100 ? 'var(--danger)' : 'var(--text-primary)', borderRadius: '4px' }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
