import React from 'react';

export function PlainGuideCard({
  title,
  items,
}: {
  title: string;
  items: Array<{ label: string; text: string }>;
}) {
  return (
    <div className="card" style={{ background: '#fff' }}>
      <div className="card-header">
        <span style={{ fontWeight: 700, fontSize: '13px' }}>{title}</span>
        <span className="label-caps">Guide</span>
      </div>
      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {items.map((item) => (
          <div key={item.label} style={{ fontSize: '12px', lineHeight: 1.5 }}>
            <strong style={{ display: 'block', color: 'var(--text-primary)', marginBottom: '2px' }}>
              {item.label}
            </strong>
            <span style={{ color: 'var(--text-secondary)' }}>{item.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
