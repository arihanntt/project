'use client';

export interface StepItem {
  label: string;
  state: 'done' | 'active' | 'pending';
}

export default function WorkflowStepper({ items }: { items: StepItem[] }) {
  return (
    <ol
      aria-label="Workflow steps"
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
        gap: '10px',
        listStyle: 'none',
        marginTop: '18px',
      }}
    >
      {items.map((item, idx) => {
        const isDone = item.state === 'done';
        const isActive = item.state === 'active';
        return (
          <li
            key={item.label}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '8px 10px',
              borderRadius: '0px',
              border: '3px solid var(--ink)',
              boxShadow: isActive ? '4px 4px 0 var(--ink)' : '2px 2px 0 var(--ink)',
              background: isActive ? 'var(--accent)' : isDone ? 'var(--success-bg)' : 'var(--bg)',
              minWidth: 0,
            }}
          >
            <span
              style={{
                width: '22px',
                height: '22px',
                borderRadius: '0px',
                border: '2px solid var(--ink)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                fontFamily: 'var(--mono)',
                fontSize: '11px',
                fontWeight: 700,
                background: isDone ? 'var(--success)' : isActive ? 'var(--ink)' : 'var(--bg-muted)',
                color: isDone || isActive ? 'var(--text-invert)' : 'var(--ink)',
              }}
            >
              {isDone ? '✓' : idx + 1}
            </span>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 700,
                textTransform: 'uppercase',
                color: isDone ? 'var(--success)' : 'var(--ink)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {item.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
