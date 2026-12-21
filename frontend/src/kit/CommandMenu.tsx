import { useEffect } from 'react';
import { Command } from 'cmdk';
import { AnimatePresence, motion } from 'motion/react';
import {
  MagnifyingGlass,
  Moon,
  Palette,
  Sun,
  Layout,
} from '@phosphor-icons/react';
import { useKitTheme } from './theme';
import type { ShellNavItem } from './AdminShell';

interface CommandMenuProps {
  open: boolean;
  onClose: () => void;
  navItems: ShellNavItem[];
  onNavigate: (id: string) => void;
  onOpenCustomizer: () => void;
}

export function CommandMenu({
  open,
  onClose,
  navItems,
  onNavigate,
  onOpenCustomizer,
}: CommandMenuProps) {
  const { config, toggleMode, setLayout } = useKitTheme();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) onClose();
      }
      if (open && e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center p-3 pt-12 sm:p-4 sm:pt-20"
          role="dialog"
          aria-modal="true"
          aria-label="Palet perintah cepat"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55"
          />

          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="kit-popover relative z-10 w-full max-w-xl overflow-hidden"
          >
            <Command label="Perintah Cepat">
              <div className="p-2.5 pb-1.5 sm:p-3 sm:pb-2">
                <div
                  className="flex items-center gap-2.5 border-0 px-3 py-1.5 sm:px-3.5"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--bg-subtle)',
                  }}
                >
                  <MagnifyingGlass
                    size={17}
                    weight="regular"
                    className="shrink-0"
                    style={{ color: 'var(--ink-secondary)' }}
                  />
                  <Command.Input
                    autoFocus
                    placeholder="Cari halaman, komponen, atau tema..."
                    className="min-h-10 w-full border-0 bg-transparent text-sm outline-none"
                    style={{ color: 'var(--ink-primary)' }}
                  />
                  <kbd
                    className="font-mono-num hidden shrink-0 px-1.5 py-0.5 text-[11px] sm:inline-block"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    ESC
                  </kbd>
                  <button
                    type="button"
                    onClick={onClose}
                    className="shrink-0 px-2 py-1 text-xs font-semibold sm:hidden"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    Tutup
                  </button>
                </div>
              </div>

              <Command.List className="kit-scroll-subtle max-h-[60dvh] overflow-y-auto p-2 sm:max-h-80">
                <Command.Empty
                  className="py-8 text-center text-sm"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  Tidak ada perintah yang cocok.
                </Command.Empty>

                <Command.Group heading="Navigasi Halaman">
                  {navItems.map((item) => (
                    <Command.Item
                      key={item.id}
                      value={`${item.label} ${item.group}`}
                      onSelect={() => {
                        onNavigate(item.id);
                        onClose();
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="shrink-0">{item.icon}</span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span
                        className="font-mono-num shrink-0 text-[10px] sm:text-[11px]"
                        style={{ color: 'var(--ink-secondary)' }}
                      >
                        {item.group}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>

                <Command.Group heading="Tema & Layout">
                  <Command.Item
                    value="Ganti Mode Terang Gelap Theme"
                    onSelect={() => {
                      toggleMode();
                      onClose();
                    }}
                  >
                    <span className="flex items-center gap-2.5">
                      {config.mode === 'light' ? (
                        <Moon size={16} weight="regular" />
                      ) : (
                        <Sun size={16} weight="regular" />
                      )}
                      <span>
                        Ubah ke Mode {config.mode === 'light' ? 'Gelap' : 'Terang'}
                      </span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="Ganti Layout Inset Framed Edge"
                    onSelect={() => {
                      setLayout(config.layout === 'inset' ? 'edge' : 'inset');
                      onClose();
                    }}
                  >
                    <span className="flex items-center gap-2.5">
                      <Layout size={16} weight="regular" />
                      <span>
                        Ganti Gaya Shell ke{' '}
                        {config.layout === 'inset' ? 'Full-Bleed Edge' : 'Inset Framed'}
                      </span>
                    </span>
                  </Command.Item>

                  <Command.Item
                    value="Buka Panel Kustomisasi Warna Radius"
                    onSelect={() => {
                      onClose();
                      onOpenCustomizer();
                    }}
                  >
                    <span className="flex items-center gap-2.5">
                      <Palette size={16} weight="regular" />
                      <span>Buka Panel Tema & Layout</span>
                    </span>
                  </Command.Item>
                </Command.Group>
              </Command.List>
            </Command>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
