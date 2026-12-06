'use client';

import type { ProcessStep } from '@/types';

const STAGES = [
  { num: '01', title: 'Secret', sub: 'Payload' },
  { num: '02', title: 'Compress', sub: 'Deflate' },
  { num: '03', title: 'Encrypt', sub: 'AES-256-GCM' },
  { num: '04', title: 'Error-correct', sub: 'Parity / MAC' },
  { num: '05', title: 'Hide', sub: 'RGB-LSB' },
  { num: '06', title: 'Share', sub: 'PNG / HPKE' },
];

function resolveStageStates(
  steps?: ProcessStep[],
  mode: 'overview' | 'encode' | 'decode' = 'overview'
): { states: ('done' | 'active' | 'error' | 'pending')[]; packetIdx: number } {
  if (!steps || mode === 'overview') {
    return {
      states: STAGES.map(() => 'pending'),
      packetIdx: -1,
    };
  }

  // Map real encode (8 steps) or decode (5 steps) progress to the 6 pipeline blocks
  const mapEncode = [
    [0],       // Secret
    [1],       // Compress
    [2, 3],    // Encrypt AES-256-GCM
    [4],       // Error-correct
    [5, 6],    // Hide
    [7],       // Share
  ];
  const mapDecode = [
    [0],       // Secret (carrier)
    [1],       // Compress / locate
    [4],       // Encrypt / decrypt
    [3],       // Error-correct / auth
    [2],       // Hide / extract bits
    [4],       // Share / ready
  ];
  const mapping = mode === 'encode' ? mapEncode : mapDecode;

  let packetIdx = -1;
  const states = mapping.map((indices, stageIdx) => {
    const mapped = indices.map((i) => steps[i]).filter(Boolean);
    if (mapped.some((s) => s.status === 'error')) {
      packetIdx = stageIdx;
      return 'error';
    }
    if (mapped.some((s) => s.status === 'active')) {
      packetIdx = stageIdx;
      return 'active';
    }
    if (mapped.length > 0 && mapped.every((s) => s.status === 'done')) {
      packetIdx = stageIdx;
      return 'done';
    }
    return 'pending';
  });

  return { states, packetIdx };
}

export default function PipelineDiagram({
  steps,
  mode = 'overview',
}: {
  steps?: ProcessStep[];
  mode?: 'overview' | 'encode' | 'decode';
}) {
  const { states, packetIdx } = resolveStageStates(steps, mode);
  const allDone = mode !== 'overview' && states.every((s) => s === 'done');

  return (
    <div className="card">
      <div className="card-header">
        <span style={{ fontWeight: 700, fontSize: '14px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          Isometric Pipeline — 6 Stages
        </span>
        <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', fontWeight: 700 }}>
          {mode === 'overview'
            ? 'CLIENT-SIDE CRYPTOGRAPHY'
            : allDone
              ? 'PACKET DELIVERED ✓'
              : packetIdx >= 0
                ? `STAGE ${String(packetIdx + 1).padStart(2, '0')} / 06`
                : 'READY'}
        </span>
      </div>

      <div
        style={{
          padding: '28px 20px 24px',
          overflowX: 'auto',
          background: 'var(--bg)',
        }}
      >
        <div
          role="img"
          aria-label="Isometric 3D pipeline: Secret, Compress, Encrypt AES-256-GCM, Error-correct, Hide, Share"
          style={{
            display: 'flex',
            alignItems: 'center',
            minWidth: '760px',
            perspective: '900px',
            paddingTop: '18px',
            paddingBottom: '12px',
          }}
        >
          {STAGES.map((stage, i) => {
            const st = states[i];
            const hasPacket = packetIdx === i;
            const bg =
              st === 'active'
                ? 'var(--accent)'
                : st === 'done'
                  ? 'var(--success-bg)'
                  : st === 'error'
                    ? 'var(--danger-bg)'
                    : 'var(--bg)';

            return (
              <div
                key={stage.num}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flex: i < STAGES.length - 1 ? 1 : '0 0 auto',
                }}
              >
                {/* Isometric 3D Block */}
                <div
                  style={{
                    position: 'relative',
                    width: '112px',
                    transformStyle: 'preserve-3d',
                    transform: 'rotateX(10deg) rotateY(-8deg)',
                    transition: 'transform var(--dur-med) var(--ease-ui)',
                  }}
                >
                  {/* Real-progress Acid Yellow Packet Cube */}
                  {hasPacket && (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: '-20px',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        width: '18px',
                        height: '18px',
                        background: 'var(--accent)',
                        border: '3px solid var(--ink)',
                        boxShadow: '3px 3px 0 var(--ink)',
                        zIndex: 4,
                      }}
                    />
                  )}

                  {/* Top 3D Bevel */}
                  <div
                    aria-hidden="true"
                    style={{
                      height: '10px',
                      background: st === 'active' ? 'var(--ink)' : 'var(--bg-muted)',
                      borderTop: '3px solid var(--ink)',
                      borderLeft: '3px solid var(--ink)',
                      borderRight: '3px solid var(--ink)',
                      transform: 'skewX(-45deg) translateX(5px)',
                    }}
                  />

                  {/* Main Front Face */}
                  <div
                    style={{
                      background: bg,
                      border: '3px solid var(--ink)',
                      boxShadow: st === 'active' ? '6px 6px 0 var(--ink)' : '4px 4px 0 var(--ink)',
                      padding: '10px 10px 12px',
                      minHeight: '78px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span
                        style={{
                          fontFamily: 'var(--mono)',
                          fontSize: '11px',
                          fontWeight: 700,
                          background: st === 'done' ? 'var(--success)' : 'var(--ink)',
                          color: 'var(--bg)',
                          padding: '1px 5px',
                        }}
                      >
                        {st === 'done' ? '✓' : stage.num}
                      </span>
                    </div>
                    <div style={{ marginTop: '6px' }}>
                      <div
                        style={{
                          fontSize: '13px',
                          fontWeight: 700,
                          color: 'var(--ink)',
                          lineHeight: 1.15,
                        }}
                      >
                        {stage.title}
                      </div>
                      <div
                        style={{
                          fontFamily: 'var(--mono)',
                          fontSize: '10px',
                          color: 'var(--text-muted)',
                          marginTop: '2px',
                        }}
                      >
                        {stage.sub}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Thick Neo-Brutalist Connecting Pipe */}
                {i < STAGES.length - 1 && (
                  <div
                    aria-hidden="true"
                    style={{
                      flex: 1,
                      minWidth: '18px',
                      height: '10px',
                      background:
                        st === 'done' || st === 'active' ? 'var(--accent)' : 'var(--bg-muted)',
                      borderTop: '3px solid var(--ink)',
                      borderBottom: '3px solid var(--ink)',
                      marginInline: '2px',
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
