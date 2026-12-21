import { useEffect, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Bell, CheckCircle, Checks, Info, WarningCircle } from '@phosphor-icons/react';
import { Badge } from './Card';

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  time: string;
  tone: 'info' | 'success' | 'warning';
  read: boolean;
}

export function NotificationCenter({ externalItems }: { externalItems?: NotificationItem[] }) {
  const [readIds, setReadIds] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const source = externalItems ?? [];
  const items = source.map((it) => ({
    ...it,
    read: Boolean(it.read || readIds[it.id]),
  }));

  useEffect(() => {
    // Keep readIds pruned to current item ids
    if (!externalItems) return;
  }, [externalItems]);

  const unreadCount = items.filter((n) => !n.read).length;
  const visibleItems = filter === 'unread' ? items.filter((n) => !n.read) : items;

  const markAllRead = () => {
    const next: Record<string, boolean> = {};
    items.forEach((it) => {
      next[it.id] = true;
    });
    setReadIds(next);
  };

  const toggleRead = (id: string) => {
    setReadIds((prev) => ({ ...prev, [id]: true }));
  };

  const renderIcon = (tone: NotificationItem['tone']) => {
    if (tone === 'success') {
      return <CheckCircle size={16} weight="regular" style={{ color: 'var(--status-ok)' }} />;
    }
    if (tone === 'warning') {
      return <WarningCircle size={16} weight="regular" style={{ color: 'var(--status-warn)' }} />;
    }
    return <Info size={16} weight="regular" style={{ color: 'var(--accent-ink)' }} />;
  };

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={`Status sistem (${unreadCount} belum dibaca)`}
          className="relative flex h-11 w-11 shrink-0 items-center justify-center transition-colors"
          style={{
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--ink-primary)',
          }}
        >
          <Bell size={18} weight="regular" />
          {unreadCount > 0 && (
            <span
              className="font-mono-num absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold"
              style={{
                backgroundColor: 'var(--accent-fill)',
                color: 'var(--accent-on-fill)',
              }}
            >
              {unreadCount}
            </span>
          )}
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="kit-popover z-50 w-[calc(100vw-1.5rem)] max-w-80 overflow-hidden sm:w-96 sm:max-w-none"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <div className="flex items-center gap-2">
              <p className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
                Status Layanan Lokal
              </p>
              {unreadCount > 0 && <Badge tone="accent">{unreadCount} baru</Badge>}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex min-h-8 shrink-0 items-center gap-1 px-2 text-[11px] font-semibold transition-opacity hover:opacity-80"
                style={{ color: 'var(--accent-ink)' }}
              >
                <Checks size={14} weight="regular" />
                <span>Tandai dibaca</span>
              </button>
            )}
          </div>

          <div className="flex gap-2 px-4 pb-2">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'unread', label: `Belum Dibaca (${unreadCount})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className="min-h-9 px-3 text-xs font-semibold transition-colors"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                    color: active ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="kit-scroll-subtle max-h-[65dvh] space-y-2 overflow-y-auto px-3 pb-3 sm:max-h-80">
            {visibleItems.length === 0 ? (
              <div
                className="p-6 text-center text-xs"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                Tidak ada pemberitahuan status yang belum dibaca.
              </div>
            ) : (
              visibleItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleRead(item.id)}
                  className="flex w-full items-start gap-3 p-3 text-left transition-colors"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: item.read ? 'transparent' : 'var(--bg-subtle)',
                  }}
                >
                  <span className="mt-0.5 shrink-0">{renderIcon(item.tone)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className="text-xs font-semibold leading-snug"
                        style={{ color: 'var(--ink-primary)' }}
                      >
                        {item.title}
                      </p>
                      {!item.read && (
                        <span
                          className="mt-1 h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: 'var(--accent-fill)' }}
                        />
                      )}
                    </div>
                    <p
                      className="mt-0.5 text-[11px] leading-relaxed"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      {item.body}
                    </p>
                    <p
                      className="font-mono-num mt-1 text-[10px]"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      {item.time}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
