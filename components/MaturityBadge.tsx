export type MaturityLevel = 'STABLE' | 'BETA' | 'EXPERIMENTAL' | 'EDUCATIONAL';

const STYLES: Record<MaturityLevel, { bg: string; color: string }> = {
  STABLE: {
    bg: 'var(--success-bg)',
    color: 'var(--success)',
  },
  BETA: {
    bg: 'var(--accent)',
    color: 'var(--ink)',
  },
  EXPERIMENTAL: {
    bg: 'var(--warning-bg)',
    color: 'var(--warning)',
  },
  EDUCATIONAL: {
    bg: 'var(--bg-muted)',
    color: 'var(--ink)',
  },
};

export default function MaturityBadge({ level }: { level: MaturityLevel }) {
  const s = STYLES[level];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 8px',
        borderRadius: '0px',
        fontFamily: 'var(--mono)',
        fontSize: '10px',
        fontWeight: 700,
        letterSpacing: '0.06em',
        background: s.bg,
        color: s.color,
        border: '2px solid var(--ink)',
        boxShadow: '2px 2px 0 var(--ink)',
        whiteSpace: 'nowrap',
      }}
    >
      {level}
    </span>
  );
}
