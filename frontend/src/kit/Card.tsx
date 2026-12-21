import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className = '' }: CardProps) {
  return <div className={`kit-card ${className}`}>{children}</div>;
}

interface CardHeaderProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

export function CardHeader({ title, description, action }: CardHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2.5 px-4 py-3.5 sm:gap-3 sm:px-5 sm:py-4">
      <div className="min-w-0 flex-1">
        <h2
          className="font-display break-words text-sm font-bold tracking-tight sm:text-base"
          style={{ color: 'var(--ink-primary)' }}
        >
          {title}
        </h2>
        {description && (
          <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            {description}
          </p>
        )}
      </div>
      {action && <div className="max-w-full shrink-0">{action}</div>}
    </div>
  );
}

export function CardBody({ children, className = '' }: CardProps) {
  const hasFullPadding = /(?:^|\s)(?:[a-z]+:)?p-(?:0|\d|\[)/.test(className);
  const hasPy = /(?:^|\s)(?:[a-z]+:)?py-(?:0|\d|\[)/.test(className);
  const hasPx = /(?:^|\s)(?:[a-z]+:)?px-(?:0|\d|\[)/.test(className);
  const padClass = hasFullPadding
    ? ''
    : hasPy && !hasPx
      ? 'px-4 sm:px-5 '
      : hasPx && !hasPy
        ? 'py-4 sm:py-5 '
        : 'p-4 sm:p-5 ';
  return <div className={`${padClass}${className}`}>{children}</div>;
}

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: BadgeTone;
}) {
  const map: Record<BadgeTone, { bg: string; color: string }> = {
    neutral: { bg: 'var(--bg-subtle)', color: 'var(--ink-secondary)' },
    accent: { bg: 'var(--accent-soft)', color: 'var(--accent-ink)' },
    success: { bg: 'var(--status-ok-soft)', color: 'var(--status-ok)' },
    warning: { bg: 'var(--status-warn-soft)', color: 'var(--status-warn)' },
    danger: { bg: 'var(--status-danger-soft)', color: 'var(--status-danger)' },
  };
  return (
    <span
      className="inline-flex items-center px-2.5 py-1 text-xs font-semibold"
      style={{
        borderRadius: 'var(--radius-sm)',
        backgroundColor: map[tone].bg,
        color: map[tone].color,
      }}
    >
      {children}
    </span>
  );
}
