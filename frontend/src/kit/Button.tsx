import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-10 px-3 text-xs',
  md: 'min-h-11 px-4 text-sm',
  lg: 'min-h-12 px-5 text-sm',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  style,
  children,
  ...props
}: ButtonProps) {
  const variantStyles: Record<ButtonVariant, React.CSSProperties> = {
    primary: {
      backgroundColor: 'var(--accent-fill)',
      color: 'var(--accent-on-fill)',
      border: '1px solid transparent',
    },
    secondary: {
      backgroundColor: 'var(--accent-soft)',
      color: 'var(--accent-ink)',
      border: '1px solid transparent',
    },
    outline: {
      backgroundColor: 'var(--bg-subtle)',
      color: 'var(--ink-primary)',
      border: 'none',
    },
    ghost: {
      backgroundColor: 'transparent',
      color: 'var(--ink-secondary)',
      border: 'none',
    },
    danger: {
      backgroundColor: 'var(--status-danger-soft)',
      color: 'var(--status-danger)',
      border: 'none',
    },
  };

  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55 ${SIZE_CLASSES[size]} ${className}`}
      style={{
        borderRadius: 'var(--radius-sm)',
        ...variantStyles[variant],
        ...style,
      }}
      {...props}
    >
      {loading && (
        <span
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  );
}
