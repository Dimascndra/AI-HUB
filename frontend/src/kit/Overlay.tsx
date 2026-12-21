import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from '@phosphor-icons/react';

interface OverlayProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}

export function Modal({ open, title, subtitle, onClose, children }: OverlayProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55"
          />
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className="kit-card kit-scroll-subtle relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto p-4 sm:p-6"
            style={{ boxShadow: 'var(--shadow-overlay)' }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2
                  className="font-display text-base font-bold sm:text-lg"
                  style={{ color: 'var(--ink-primary)' }}
                >
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup panel"
                className="flex h-10 w-10 shrink-0 items-center justify-center border-0 transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-primary)',
                }}
              >
                <X size={16} weight="regular" />
              </button>
            </div>
            <div className="mt-4 sm:mt-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function SlideOverDrawer({
  open,
  title,
  subtitle,
  onClose,
  children,
}: OverlayProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55"
          />
          <motion.aside
            initial={{ x: 420 }}
            animate={{ x: 0 }}
            exit={{ x: 420 }}
            transition={{ duration: 0.2 }}
            className="kit-scroll-subtle relative z-10 flex h-full w-full max-w-md flex-col overflow-y-auto p-4 sm:p-6"
            style={{
              backgroundColor: 'var(--bg-surface)',
              boxShadow: 'var(--shadow-overlay)',
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2
                  className="font-display text-base font-bold sm:text-lg"
                  style={{ color: 'var(--ink-primary)' }}
                >
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup panel"
                className="flex h-10 w-10 shrink-0 items-center justify-center border-0 transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-primary)',
                }}
              >
                <X size={16} weight="regular" />
              </button>
            </div>
            <div className="mt-4 flex-1 sm:mt-5">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
