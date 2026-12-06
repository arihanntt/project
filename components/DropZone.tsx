'use client';

import { useState, useRef, useCallback } from 'react';
import type { ImageInfo } from '@/types';

interface Props {
  id: string;
  label: string;
  subtitle?: string;
  onImageLoaded: (info: ImageInfo) => void;
  imageInfo: ImageInfo | null;
  onClear: () => void;
  minHeight?: number;
}

export default function DropZone({ id, label, subtitle, onImageLoaded, imageInfo, onClear, minHeight = 220 }: Props) {
  const [dragging, setDragging] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const process = useCallback((file: File) => {
    setErr(null);
    if (!file.type.startsWith('image/')) { setErr('Must be an image file.'); return; }
    if (file.size > 50 * 1024 * 1024) { setErr('File must be under 50 MB.'); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      const url = e.target?.result as string;
      const img = new Image();
      img.onload = () => onImageLoaded({ file, width: img.naturalWidth, height: img.naturalHeight, sizeBytes: file.size, dataUrl: url });
      img.src = url;
    };
    reader.readAsDataURL(file);
  }, [onImageLoaded]);

  const fmt = (b: number) => b < 1048576 ? `${(b/1024).toFixed(1)} KB` : `${(b/1048576).toFixed(2)} MB`;

  if (imageInfo) {
    return (
      <div className="dropzone dropzone-loaded" style={{ minHeight, cursor: 'default', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'stretch' }}>
        <div style={{ position: 'relative', flex: 1, minHeight: Math.max(140, minHeight - 56), background: 'var(--bg-muted)' }}>
          <img src={imageInfo.dataUrl} alt={`Selected cover image ${imageInfo.file.name}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
        <div style={{
          width: '100%', display: 'flex',
          alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', gap: '10px',
          background: 'var(--ink)', color: 'var(--text-invert)', borderTop: '3px solid var(--ink)',
        }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: 'var(--sans)', fontSize: '13px', fontWeight: 700, color: 'var(--text-invert)', marginBottom: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '240px' }}>
              {imageInfo.file.name}
            </div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--accent)' }}>
              {imageInfo.width} × {imageInfo.height} · {fmt(imageInfo.sizeBytes)}
            </div>
          </div>
          <button type="button" onClick={(e) => { e.stopPropagation(); onClear(); }}
            className="btn btn-primary btn-sm"
            style={{ flexShrink: 0 }}>
            Replace
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <div id={id} className={`dropzone ${dragging ? 'dragging' : ''}`}
        style={{ minHeight, flexDirection: 'column', gap: '12px', padding: '20px' }}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) process(f); }}
        role="button" tabIndex={0} aria-label={label}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
      >
        {/* Icon */}
        <div style={{ width: 44, height: 44, border: '2px solid var(--ink)', background: 'var(--accent)', boxShadow: '3px 3px 0 var(--ink)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter">
            <rect x="2" y="2" width="18" height="18" />
            <path d="M2 14l5-5 4 4 3-3 6 6" />
            <circle cx="7.5" cy="7.5" r="1.5" />
          </svg>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontFamily: 'var(--sans)', fontSize: '15px', fontWeight: 700, color: 'var(--ink)', marginBottom: '4px', textTransform: 'uppercase' }}>{label}</div>
          {subtitle && <div style={{ fontFamily: 'var(--sans)', fontSize: '13px', color: 'var(--text-secondary)' }}>{subtitle}</div>}
        </div>
        <div style={{ fontFamily: 'var(--mono)', fontSize: '12px', fontWeight: 700, color: 'var(--ink)', background: 'var(--bg-muted)', border: '2px solid var(--ink)', padding: '5px 12px' }}>
          DROP FILE OR CLICK TO BROWSE
        </div>
        <input ref={inputRef} type="file" id={`${id}-input`} accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) process(f); e.target.value = ''; }} style={{ display: 'none' }} />
      </div>
      {err && <div style={{ fontSize: '13px', color: 'var(--danger)', fontFamily: 'var(--sans)', paddingLeft: '4px' }}>{err}</div>}
    </div>
  );
}
