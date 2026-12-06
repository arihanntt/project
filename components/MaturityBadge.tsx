export type MaturityLevel = 'STABLE' | 'BETA' | 'EXPERIMENTAL' | 'EDUCATIONAL';

const STYLES: Record<MaturityLevel, { bg: string; color: string; border: string }> = {
  STABLE: { bg: 'var(--success-bg)', color: 'var(--success)', border: 'rgba(26, 122, 58, 0.25)' },
  BETA: { bg: 'var(--bg-muted)', color: 'var(--text-primary)', border: 'var(--border-strong)' },
  EXPERIMENTAL: { bg: 'var(--warning-bg)', color: 'var(--warning)', border: 'rgba(148, 104, 0, 0.35)' },
  EDUCATIONAL: { bg: 'var(--bg-subtle)', color: 'var(--text-secondary)', border: 'var(--border)' },
};

export default function MaturityBadge({ level }: { level: MaturityLevel }) {
  const s = STYLES[level];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 8px',
        borderRadius: '4px',
        fontFamily: 'var(--mono)',
        fontSize: '10px',
        fontWeight: 600,
        letterSpacing: '0.06em',
        background: s.bg,
        color: s.color,
        border: `1px solid ${s.border}`,
      }}
    >
      {level}
    </span>
  );
}
