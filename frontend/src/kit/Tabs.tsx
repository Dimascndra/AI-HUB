import { motion } from 'motion/react';

export interface TabItem {
  key: string;
  label: string;
}

interface SegmentedTabsProps {
  id: string;
  items: TabItem[];
  value: string;
  onChange: (key: string) => void;
}

export function SegmentedTabs({ id, items, value, onChange }: SegmentedTabsProps) {
  return (
    <div
      role="tablist"
      className="kit-scroll-subtle flex max-w-full items-center gap-1 overflow-x-auto p-1 sm:inline-flex sm:flex-wrap"
      style={{
        borderRadius: 'var(--radius-md)',
        backgroundColor: 'var(--bg-subtle)',
      }}
    >
      {items.map((tab) => {
        const active = tab.key === value;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.key)}
            className="relative min-h-10 shrink-0 whitespace-nowrap px-3 text-xs font-semibold transition-colors sm:min-h-11 sm:px-3.5"
            style={{
              borderRadius: 'var(--radius-sm)',
              color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
            }}
          >
            {active && (
              <motion.span
                layoutId={`segmented-${id}`}
                className="absolute inset-0"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-surface)',
                  boxShadow: 'var(--card-shadow)',
                }}
                transition={{ type: 'spring', stiffness: 450, damping: 35 }}
              />
            )}
            <span className="relative z-10">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
