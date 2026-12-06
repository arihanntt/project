'use client';

import { useState } from 'react';

interface Props {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel?: string;
  afterLabel?: string;
}

export default function BeforeAfterSlider({
  beforeUrl,
  afterUrl,
  beforeLabel = 'ORIGINAL',
  afterLabel = 'STEGO PNG',
}: Props) {
  const [pos, setPos] = useState(50);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div
        style={{
          position: 'relative',
          borderRadius: '0px',
          overflow: 'hidden',
          border: '3px solid var(--ink)',
          boxShadow: '4px 4px 0 var(--ink)',
          background: 'var(--bg-muted)',
          userSelect: 'none',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={afterUrl}
          alt={afterLabel}
          style={{ width: '100%', display: 'block' }}
        />

        <div
          style={{
            position: 'absolute',
            inset: 0,
            clipPath: `inset(0 ${100 - pos}% 0 0)`,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={beforeUrl}
            alt={beforeLabel}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        </div>

        {/* Vertical divider line */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: `${pos}%`,
            width: '4px',
            background: 'var(--accent)',
            borderLeft: '1px solid var(--ink)',
            borderRight: '1px solid var(--ink)',
            transform: 'translateX(-2px)',
            pointerEvents: 'none',
          }}
        />

        {/* Sticker Labels */}
        <span
          style={{
            position: 'absolute',
            top: '10px',
            left: '10px',
            padding: '3px 8px',
            border: '2px solid var(--ink)',
            background: 'var(--bg)',
            color: 'var(--ink)',
            fontFamily: 'var(--mono)',
            fontSize: '10.5px',
            fontWeight: 700,
          }}
        >
          {beforeLabel}
        </span>
        <span
          style={{
            position: 'absolute',
            top: '10px',
            right: '10px',
            padding: '3px 8px',
            border: '2px solid var(--ink)',
            background: 'var(--accent)',
            color: 'var(--ink)',
            fontFamily: 'var(--mono)',
            fontSize: '10.5px',
            fontWeight: 700,
          }}
        >
          {afterLabel}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <label
          htmlFor="before-after-range"
          style={{
            fontFamily: 'var(--mono)',
            fontSize: '11.5px',
            fontWeight: 700,
            color: 'var(--ink)',
            whiteSpace: 'nowrap',
          }}
        >
          SPLIT ({pos}%)
        </label>
        <input
          id="before-after-range"
          type="range"
          min={0}
          max={100}
          value={pos}
          onChange={(e) => setPos(Number(e.target.value))}
          aria-label="Before and after image comparison slider"
          style={{ flex: 1, accentColor: 'var(--ink)', cursor: 'ew-resize' }}
        />
      </div>
    </div>
  );
}
