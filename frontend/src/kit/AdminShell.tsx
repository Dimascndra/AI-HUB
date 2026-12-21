import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import * as Tooltip from '@radix-ui/react-tooltip';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import {
  CaretDown,
  CaretRight,
  CaretUpDown,
  Check,
  List,
  MagnifyingGlass,
  Moon,
  Palette,
  SidebarSimple,
  Sun,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import { SlideOverDrawer } from './Overlay';
import { Button } from './Button';
import { Switch } from './FormControls';
import { CommandMenu } from './CommandMenu';
import {
  useKitTheme,
  type AccentPreset,
  type HorizontalStyle,
  type KitThemeConfig,
  type NavOrientation,
  type RadiusPreset,
  type RailStyle,
  type ShellLayout,
  type SidebarDensity,
  type SidebarScroll,
  type SidebarSide,
  type SidebarVariant,
  type SidebarWidth,
} from './theme';

export type SidebarRole = 'admin' | 'operator' | 'viewer';

export interface ShellNavChild {
  id: string;
  label: string;
  badge?: string | number;
  roles?: SidebarRole[];
  isShowcase?: boolean;
}

export interface ShellNavItem {
  id: string;
  label: string;
  group: string;
  icon: ReactNode;
  badge?: string | number;
  roles?: SidebarRole[];
  isShowcase?: boolean;
  children?: ShellNavChild[];
}

interface AdminShellProps {
  brandName: string;
  brandSubtitle: string;
  navItems: ShellNavItem[];
  activeId: string;
  onNavigate: (id: string) => void;
  pageTitle: string;
  pageSubtitle?: string;
  topbarRight?: ReactNode;
  children: ReactNode;
}

const SIDEBAR_STATE_KEY = 'rust-admin-kit-sidebar-v1';

const ACCENT_OPTIONS: { id: AccentPreset; label: string; swatch: string }[] = [
  { id: 'cobalt', label: 'Cobalt', swatch: '#1d4ed8' },
  { id: 'emerald', label: 'Emerald', swatch: '#047857' },
  { id: 'copper', label: 'Copper', swatch: '#b43e25' },
  { id: 'rose', label: 'Rose', swatch: '#be123c' },
];

const RADIUS_OPTIONS: { id: RadiusPreset; label: string }[] = [
  { id: 'sharp', label: 'Tajam (3-7px)' },
  { id: 'balanced', label: 'Seimbang (6-14px)' },
  { id: 'soft', label: 'Lembut (10-20px)' },
];

const RAIL_OPTIONS: { id: RailStyle; label: string }[] = [
  { id: 'surface', label: 'Ikuti Tema' },
  { id: 'obsidian', label: 'Selalu Gelap' },
  { id: 'tinted', label: 'Aksen Brand' },
];

const SIDEBAR_SIDE_OPTIONS: { id: SidebarSide; label: string }[] = [
  { id: 'left', label: 'Kiri' },
  { id: 'right', label: 'Kanan' },
];

const SIDEBAR_SCROLL_OPTIONS: { id: SidebarScroll; label: string }[] = [
  { id: 'sticky', label: 'Sticky (Menempel)' },
  { id: 'static', label: 'Static (Ikut Scroll)' },
];

const SIDEBAR_VARIANT_OPTIONS: { id: SidebarVariant; label: string }[] = [
  { id: 'borderless', label: 'Borderless' },
  { id: 'docked', label: 'Docked' },
  { id: 'floating', label: 'Floating' },
];

const SIDEBAR_WIDTH_OPTIONS: { id: SidebarWidth; label: string }[] = [
  { id: 'compact', label: '220px' },
  { id: 'normal', label: '260px' },
  { id: 'wide', label: '300px' },
];

const SIDEBAR_DENSITY_OPTIONS: { id: SidebarDensity; label: string }[] = [
  { id: 'comfortable', label: 'Comfortable' },
  { id: 'compact', label: 'Compact' },
];

const NAV_ORIENTATION_OPTIONS: { id: NavOrientation; label: string }[] = [
  { id: 'vertical', label: 'Vertikal (Sidebar)' },
  { id: 'horizontal', label: 'Horizontal (Atas)' },
];

const HORIZONTAL_STYLE_OPTIONS: { id: HorizontalStyle; label: string }[] = [
  { id: 'stacked', label: '2 Baris (Stacked)' },
  { id: 'single', label: '1 Baris (Compact)' },
];

const TEMPLATE_PRESETS: {
  id: string;
  label: string;
  desc: string;
  swatch: string;
  patch: Partial<KitThemeConfig>;
}[] = [
  {
    id: 'editorial',
    label: 'Editorial Slate',
    desc: 'Sidebar gelap, Inset, Cobalt',
    swatch: '#1d4ed8',
    patch: {
      mode: 'light',
      accent: 'cobalt',
      radius: 'balanced',
      rail: 'obsidian',
      layout: 'inset',
      navOrientation: 'vertical',
      sidebarSide: 'left',
      sidebarVariant: 'borderless',
      sidebarWidth: 'normal',
      sidebarDensity: 'comfortable',
    },
  },
  {
    id: 'saas-portal',
    label: 'SaaS Portal',
    desc: 'Navbar atas 2 baris, Floating, Emerald',
    swatch: '#047857',
    patch: {
      mode: 'light',
      accent: 'emerald',
      radius: 'soft',
      rail: 'surface',
      navOrientation: 'horizontal',
      horizontalStyle: 'stacked',
      sidebarVariant: 'floating',
      sidebarScroll: 'sticky',
      sidebarDensity: 'comfortable',
    },
  },
  {
    id: 'compact-ops',
    label: 'Compact Ops',
    desc: 'Dark Mode, Sidebar 220px, Rapat',
    swatch: '#3b82f6',
    patch: {
      mode: 'dark',
      accent: 'cobalt',
      radius: 'sharp',
      rail: 'obsidian',
      layout: 'edge',
      navOrientation: 'vertical',
      sidebarSide: 'left',
      sidebarVariant: 'docked',
      sidebarWidth: 'compact',
      sidebarDensity: 'compact',
    },
  },
  {
    id: 'executive-rose',
    label: 'Executive Tinted',
    desc: 'Sidebar Floating Tinted Rose, Lebar',
    swatch: '#be123c',
    patch: {
      mode: 'light',
      accent: 'rose',
      radius: 'soft',
      rail: 'tinted',
      layout: 'edge',
      navOrientation: 'vertical',
      sidebarSide: 'left',
      sidebarVariant: 'floating',
      sidebarWidth: 'wide',
      sidebarDensity: 'comfortable',
    },
  },
  {
    id: 'minimal-bar',
    label: 'Minimal Single-Bar',
    desc: 'Navbar 1 baris, Copper, Borderless',
    swatch: '#b43e25',
    patch: {
      mode: 'light',
      accent: 'copper',
      radius: 'balanced',
      rail: 'tinted',
      navOrientation: 'horizontal',
      horizontalStyle: 'single',
      sidebarVariant: 'borderless',
      sidebarScroll: 'sticky',
      sidebarDensity: 'compact',
    },
  },
];

const LAYOUT_OPTIONS: { id: ShellLayout; label: string; desc: string }[] = [
  { id: 'inset', label: 'Inset Framed', desc: 'Kanvas mengambang berbingkai modern' },
  { id: 'edge', label: 'Full-Bleed Edge', desc: 'Kanvas penuh menyentuh tepi layar' },
];

const ROLE_OPTIONS: { id: SidebarRole; label: string }[] = [
  { id: 'admin', label: 'Admin' },
  { id: 'operator', label: 'Operator' },
  { id: 'viewer', label: 'Viewer' },
];

const WORKSPACES = [
  { id: 'ws-main', name: 'Workspace Utama', env: 'Production' },
  { id: 'ws-stage', name: 'Staging Lab', env: 'Staging' },
  { id: 'ws-dev', name: 'Local Sandbox', env: 'Development' },
];

function loadSidebarState(): { collapsed: boolean; openParents: string[] } {
  if (typeof window === 'undefined') return { collapsed: false, openParents: [] };
  try {
    const raw = window.localStorage.getItem(SIDEBAR_STATE_KEY);
    if (!raw) return { collapsed: false, openParents: ['ui-group', 'forms-group'] };
    return JSON.parse(raw) as { collapsed: boolean; openParents: string[] };
  } catch {
    return { collapsed: false, openParents: ['ui-group', 'forms-group'] };
  }
}

export function AdminShell({
  brandName,
  brandSubtitle,
  navItems,
  activeId,
  onNavigate,
  pageTitle,
  pageSubtitle,
  topbarRight,
  children,
}: AdminShellProps) {
  const {
    config,
    toggleMode,
    setAccent,
    setRadius,
    setRail,
    setLayout,
    setNavOrientation,
    setHorizontalStyle,
    setSidebarSide,
    setSidebarScroll,
    setSidebarVariant,
    setSidebarWidth,
    setSidebarDensity,
    setShowSidebarSearch,
    setShowSidebarFooter,
    applyPreset,
    resetTheme,
  } = useKitTheme();

  const initialSidebar = useMemo(loadSidebarState, []);
  const [collapsed, setCollapsed] = useState(initialSidebar.collapsed);
  const [openParents, setOpenParents] = useState<string[]>(initialSidebar.openParents);
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [activeRole, setActiveRole] = useState<SidebarRole>('admin');
  const [hideShowcase, setHideShowcase] = useState(false);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [activeWorkspace, setActiveWorkspace] = useState(WORKSPACES[0]);
  const sidebarSearchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    window.localStorage.setItem(
      SIDEBAR_STATE_KEY,
      JSON.stringify({ collapsed, openParents })
    );
  }, [collapsed, openParents]);

  // Auto-expand parent group when activeId jumps directly to a child route (URL / Ctrl+K)
  useEffect(() => {
    const matchingParent = navItems.find((item) =>
      item.children?.some((child) => child.id === activeId)
    );
    if (!matchingParent) return;
    setOpenParents((prev) =>
      prev.includes(matchingParent.id) ? prev : [...prev, matchingParent.id]
    );
  }, [activeId, navItems]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      }
      if (mobileOpen && e.key === 'Escape') {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  // Filter nav items by RBAC role, showcase toggle, and sidebar quick search
  const visibleNavItems = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    return navItems
      .map((item) => {
        if (item.roles && !item.roles.includes(activeRole)) return null;
        if (hideShowcase && item.isShowcase) return null;

        if (item.children) {
          const validChildren = item.children.filter((child) => {
            if (child.roles && !child.roles.includes(activeRole)) return false;
            if (hideShowcase && child.isShowcase) return false;
            if (q) {
              return (
                child.label.toLowerCase().includes(q) ||
                item.label.toLowerCase().includes(q)
              );
            }
            return true;
          });
          if (validChildren.length === 0) return null;
          return { ...item, children: validChildren };
        }

        if (q && !item.label.toLowerCase().includes(q) && !item.group.toLowerCase().includes(q)) {
          return null;
        }
        return item;
      })
      .filter((x): x is ShellNavItem => x !== null);
  }, [navItems, activeRole, hideShowcase, sidebarSearch]);

  // Flatten items for CommandMenu (Ctrl+K)
  const flatCommandItems = useMemo<ShellNavItem[]>(() => {
    const out: ShellNavItem[] = [];
    for (const item of visibleNavItems) {
      if (item.children) {
        for (const ch of item.children) {
          out.push({
            id: ch.id,
            label: `${item.label} / ${ch.label}`,
            group: item.group,
            icon: item.icon,
          });
        }
      } else {
        out.push(item);
      }
    }
    return out;
  }, [visibleNavItems]);

  const groups = Array.from(new Set(visibleNavItems.map((item) => item.group)));
  const activeGroup =
    visibleNavItems.find(
      (i) => i.id === activeId || i.children?.some((c) => c.id === activeId)
    )?.group ?? 'Menu';

  const toggleParent = (id: string) => {
    setOpenParents((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  };

  const isRightSide = config.sidebarSide === 'right';
  const popoverSide = isRightSide ? 'left' : 'right';
  const isCompactDensity = config.sidebarDensity === 'compact';
  const isStickyScroll = config.sidebarScroll === 'sticky';

  const renderWorkspaceSwitcher = (isCollapsed: boolean) => (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={`flex min-h-11 w-full items-center gap-3 px-2 py-1.5 text-left transition-colors ${
            isCollapsed ? 'justify-center px-0' : ''
          }`}
          style={{
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--rail-surface)',
          }}
        >
          <div
            className="font-display flex h-8 w-8 shrink-0 items-center justify-center text-xs font-bold"
            style={{
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--accent-fill)',
              color: 'var(--accent-on-fill)',
            }}
          >
            {brandName.slice(0, 2).toUpperCase()}
          </div>
          {!isCollapsed && (
            <>
              <div className="min-w-0 flex-1">
                <p className="font-display truncate text-xs font-bold" style={{ color: 'var(--rail-ink)' }}>
                  {activeWorkspace.name}
                </p>
                <p className="font-mono-num truncate text-[11px]" style={{ color: 'var(--rail-muted)' }}>
                  {activeWorkspace.env} | {activeRole}
                </p>
              </div>
              <CaretUpDown size={15} weight="regular" style={{ color: 'var(--rail-muted)' }} />
            </>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side={popoverSide} sideOffset={10} align="start" className="kit-popover z-50 w-60 p-1.5">
          <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-secondary)' }}>
            Ganti Workspace
          </p>
          {WORKSPACES.map((ws) => {
            const selected = ws.id === activeWorkspace.id;
            return (
              <button
                key={ws.id}
                type="button"
                onClick={() => setActiveWorkspace(ws)}
                className="flex min-h-11 w-full items-center justify-between px-2.5 text-left text-xs font-medium transition-colors"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                  color: selected ? 'var(--accent-ink)' : 'var(--ink-primary)',
                }}
              >
                <span>
                  <span className="block font-semibold">{ws.name}</span>
                  <span className="font-mono-num text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                    {ws.env}
                  </span>
                </span>
                {selected && <Check size={15} weight="regular" />}
              </button>
            );
          })}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );

  const renderNav = (isCollapsed: boolean, onAfter?: () => void) => (
    <div className={`flex flex-1 flex-col ${isStickyScroll ? 'overflow-hidden' : ''}`}>
      {/* Quick Sidebar Search (optional via Studio Tema) */}
      {config.showSidebarSearch &&
        (isCollapsed ? (
          <div className="px-3 pt-1 pb-2">
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <button
                  type="button"
                  aria-label="Saring menu sidebar"
                  onClick={() => {
                    setCollapsed(false);
                    window.requestAnimationFrame(() => {
                      sidebarSearchRef.current?.focus();
                    });
                  }}
                  className="flex min-h-9 w-full items-center justify-center transition-colors"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--rail-surface)',
                    color: 'var(--rail-muted)',
                  }}
                >
                  <MagnifyingGlass size={15} weight="regular" />
                </button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content side={popoverSide} sideOffset={8} className="kit-tooltip z-50">
                  Saring menu...
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          </div>
        ) : (
          <div className="px-3 pt-1 pb-2">
            <div
              className="flex min-h-9 items-center gap-2 px-2.5"
              style={{
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--rail-surface)',
              }}
            >
              <MagnifyingGlass size={14} weight="regular" style={{ color: 'var(--rail-muted)' }} />
              <input
                ref={sidebarSearchRef}
                type="search"
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                placeholder="Saring menu..."
                aria-label="Saring menu sidebar"
                className="w-full bg-transparent text-xs outline-none"
                style={{ color: 'var(--rail-ink)' }}
              />
            </div>
          </div>
        ))}

      <nav
        aria-label="Navigasi utama"
        className={`kit-scroll-subtle flex-1 px-3 py-3 ${isCompactDensity ? 'space-y-3.5' : 'space-y-5'} ${
          isStickyScroll ? 'overflow-y-auto' : ''
        }`}
      >
        {groups.map((group) => (
          <div key={group}>
            {!isCollapsed && (
              <p
                className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--rail-muted)' }}
              >
                {group}
              </p>
            )}
            <div className={isCompactDensity ? 'space-y-0.5' : 'space-y-1'}>
              {visibleNavItems
                .filter((i) => i.group === group)
                .map((item) => {
                  const hasChildren = Boolean(item.children && item.children.length > 0);
                  const isChildActive = item.children?.some((c) => c.id === activeId) ?? false;
                  const isActive = item.id === activeId || (isCollapsed && isChildActive);
                  const isExpanded =
                    hasChildren &&
                    (openParents.includes(item.id) || Boolean(sidebarSearch.trim()));

                  const mainBtn = (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (hasChildren) {
                          if (isCollapsed && item.children?.[0]) {
                            onNavigate(item.children[0].id);
                            onAfter?.();
                          } else {
                            toggleParent(item.id);
                          }
                        } else {
                          onNavigate(item.id);
                          onAfter?.();
                        }
                      }}
                      aria-current={item.id === activeId ? 'page' : undefined}
                      aria-expanded={hasChildren && !isCollapsed ? isExpanded : undefined}
                      className={`relative flex w-full items-center gap-3 px-3 text-sm font-medium transition-colors ${
                        isCompactDensity ? 'min-h-9 py-1' : 'min-h-11'
                      } ${isCollapsed ? 'justify-center px-0' : ''}`}
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: isActive ? 'var(--rail-active-bg)' : 'transparent',
                        color: isActive || isChildActive ? 'var(--rail-ink)' : 'var(--rail-muted)',
                      }}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="shell-nav-active"
                          className="absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-r-full"
                          style={{ backgroundColor: 'var(--accent-fill)' }}
                          transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        />
                      )}
                      <span className="shrink-0">{item.icon}</span>
                      {!isCollapsed && (
                        <>
                          <span className="flex-1 truncate text-left">{item.label}</span>
                          {item.badge !== undefined && (
                            <span
                              className="font-mono-num px-1.5 py-0.5 text-[11px]"
                              style={{
                                borderRadius: 'var(--radius-sm)',
                                backgroundColor: 'var(--rail-surface)',
                                color: 'var(--rail-muted)',
                              }}
                            >
                              {item.badge}
                            </span>
                          )}
                          {hasChildren && (
                            <CaretDown
                              size={13}
                              weight="regular"
                              className={`shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                            />
                          )}
                        </>
                      )}
                    </button>
                  );

                  if (isCollapsed) {
                    return (
                      <Tooltip.Root key={item.id}>
                        <Tooltip.Trigger asChild>{mainBtn}</Tooltip.Trigger>
                        <Tooltip.Portal>
                          <Tooltip.Content
                            side={popoverSide}
                            sideOffset={10}
                            className="kit-popover z-50 px-3 py-1.5 text-xs font-semibold"
                            style={{ color: 'var(--ink-primary)' }}
                          >
                            {item.label}
                          </Tooltip.Content>
                        </Tooltip.Portal>
                      </Tooltip.Root>
                    );
                  }

                  return (
                    <div key={item.id}>
                      {mainBtn}
                      {hasChildren && isExpanded && (
                        <div className="mt-1 space-y-0.5 pl-8">
                          {item.children!.map((child) => {
                            const childActive = child.id === activeId;
                            return (
                              <button
                                key={child.id}
                                type="button"
                                onClick={() => {
                                  onNavigate(child.id);
                                  onAfter?.();
                                }}
                                aria-current={childActive ? 'page' : undefined}
                                className={`flex w-full items-center justify-between gap-2 px-3 text-left text-xs font-medium transition-colors ${
                                  isCompactDensity ? 'min-h-8' : 'min-h-9'
                                }`}
                                style={{
                                  borderRadius: 'var(--radius-sm)',
                                  backgroundColor: childActive
                                    ? 'var(--rail-active-bg)'
                                    : 'transparent',
                                  color: childActive ? 'var(--rail-ink)' : 'var(--rail-muted)',
                                }}
                              >
                                <span className="truncate">{child.label}</span>
                                {child.badge !== undefined && (
                                  <span
                                    className="font-mono-num px-1.5 py-0.5 text-[10px]"
                                    style={{
                                      borderRadius: 'var(--radius-sm)',
                                      backgroundColor: 'var(--rail-surface)',
                                      color: 'var(--rail-muted)',
                                    }}
                                  >
                                    {child.badge}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        ))}
      </nav>
    </div>
  );

  const renderProfileMenu = (isCollapsed: boolean) => (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={`flex min-h-11 w-full items-center gap-3 px-2.5 py-2 text-left transition-colors ${
            isCollapsed ? 'justify-center px-0' : ''
          }`}
          style={{
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--rail-surface)',
          }}
        >
          <UserCircle size={22} weight="regular" style={{ color: 'var(--rail-ink)' }} />
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold" style={{ color: 'var(--rail-ink)' }}>
                {brandName}
              </p>
              <p className="truncate text-[11px]" style={{ color: 'var(--rail-muted)' }}>
                {brandSubtitle}
              </p>
            </div>
          )}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side={popoverSide} sideOffset={10} align="end" className="kit-popover z-50 w-56 p-1.5">
          <DropdownMenu.Item
            onSelect={() => setCustomizerOpen(true)}
            className="flex min-h-10 cursor-pointer items-center gap-2.5 px-2.5 text-xs font-medium outline-none hover:bg-[var(--bg-hover)]"
            style={{ borderRadius: 'var(--radius-sm)', color: 'var(--ink-primary)' }}
          >
            <Palette size={15} weight="regular" />
            <span>Kustomisasi Tema & Sidebar</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={() => setCommandOpen(true)}
            className="flex min-h-10 cursor-pointer items-center gap-2.5 px-2.5 text-xs font-medium outline-none hover:bg-[var(--bg-hover)]"
            style={{ borderRadius: 'var(--radius-sm)', color: 'var(--ink-primary)' }}
          >
            <MagnifyingGlass size={15} weight="regular" />
            <span>Palet Perintah (Ctrl+K)</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={toggleMode}
            className="flex min-h-10 cursor-pointer items-center gap-2.5 px-2.5 text-xs font-medium outline-none hover:bg-[var(--bg-hover)]"
            style={{ borderRadius: 'var(--radius-sm)', color: 'var(--ink-primary)' }}
          >
            {config.mode === 'light' ? <Moon size={15} weight="regular" /> : <Sun size={15} weight="regular" />}
            <span>Mode {config.mode === 'light' ? 'Gelap' : 'Terang'}</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );

  const isHorizontal = config.navOrientation === 'horizontal';
  const isSingleHorizontal = isHorizontal && config.horizontalStyle === 'single';
  const isInset = config.layout === 'inset' && !isHorizontal;
  const sidebarWidthClass = collapsed
    ? 'w-[76px]'
    : config.sidebarWidth === 'compact'
      ? 'w-[220px]'
      : config.sidebarWidth === 'wide'
        ? 'w-[300px]'
        : 'w-[260px]';

  const isFloating = config.sidebarVariant === 'floating';
  const isDocked = config.sidebarVariant === 'docked';

  const renderHorizontalNavItems = () => (
    <nav
      aria-label="Navigasi horizontal"
      className="kit-scroll-subtle flex min-w-0 items-center gap-1 overflow-x-auto py-1"
    >
      {visibleNavItems.map((item) => {
        const hasChildren = Boolean(item.children && item.children.length > 0);
        const isChildActive = item.children?.some((c) => c.id === activeId) ?? false;
        const isActive = item.id === activeId || isChildActive;
        const heightCls = isCompactDensity ? 'min-h-8 py-1' : 'min-h-10 py-1.5';

        if (hasChildren) {
          return (
            <DropdownMenu.Root key={item.id}>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className={`relative flex shrink-0 items-center gap-1.5 px-3 text-xs font-semibold transition-colors ${heightCls}`}
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: isActive ? 'var(--rail-active-bg)' : 'transparent',
                    color: isActive ? 'var(--rail-ink)' : 'var(--rail-muted)',
                  }}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <span className="whitespace-nowrap">{item.label}</span>
                  <CaretDown size={12} weight="regular" className="shrink-0" />
                  {isActive && (
                    <span
                      className="absolute right-2.5 bottom-0 left-2.5 h-[2px] rounded-full"
                      style={{ backgroundColor: 'var(--accent-fill)' }}
                    />
                  )}
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  side="bottom"
                  align="start"
                  sideOffset={8}
                  className="kit-popover z-50 min-w-[200px] p-1.5"
                >
                  {item.children!.map((child) => {
                    const childActive = child.id === activeId;
                    return (
                      <DropdownMenu.Item
                        key={child.id}
                        onSelect={() => onNavigate(child.id)}
                        className="flex min-h-9 cursor-pointer items-center justify-between gap-3 px-2.5 text-xs font-medium outline-none"
                        style={{
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: childActive ? 'var(--accent-soft)' : 'transparent',
                          color: childActive ? 'var(--accent-ink)' : 'var(--ink-primary)',
                        }}
                      >
                        <span>{child.label}</span>
                        {child.badge !== undefined && (
                          <span
                            className="font-mono-num px-1.5 py-0.5 text-[10px]"
                            style={{
                              borderRadius: 'var(--radius-sm)',
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--ink-secondary)',
                            }}
                          >
                            {child.badge}
                          </span>
                        )}
                      </DropdownMenu.Item>
                    );
                  })}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          );
        }

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            aria-current={isActive ? 'page' : undefined}
            className={`relative flex shrink-0 items-center gap-1.5 px-3 text-xs font-semibold transition-colors ${heightCls}`}
            style={{
              borderRadius: 'var(--radius-sm)',
              backgroundColor: isActive ? 'var(--rail-active-bg)' : 'transparent',
              color: isActive ? 'var(--rail-ink)' : 'var(--rail-muted)',
            }}
          >
            <span className="shrink-0">{item.icon}</span>
            <span className="whitespace-nowrap">{item.label}</span>
            {item.badge !== undefined && (
              <span
                className="font-mono-num px-1.5 py-0.5 text-[10px]"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--rail-surface)',
                  color: 'var(--rail-muted)',
                }}
              >
                {item.badge}
              </span>
            )}
            {isActive && (
              <span
                className="absolute right-2.5 bottom-0 left-2.5 h-[2px] rounded-full"
                style={{ backgroundColor: 'var(--accent-fill)' }}
              />
            )}
          </button>
        );
      })}
    </nav>
  );

  const desktopAsideClass = [
    'hidden shrink-0 flex-col transition-[width] duration-200 lg:flex',
    sidebarWidthClass,
    isStickyScroll
      ? isFloating
        ? 'sticky top-3 h-[calc(100dvh-1.5rem)]'
        : 'sticky top-0 h-dvh'
      : 'min-h-dvh',
    isFloating ? 'm-3 rounded-2xl' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const desktopAsideStyle: CSSProperties = {
    backgroundColor: 'var(--rail-bg)',
    ...(isDocked
      ? isRightSide
        ? { borderLeft: '1px solid var(--rail-border)' }
        : { borderRight: '1px solid var(--rail-border)' }
      : {}),
    ...(isFloating
      ? {
          border: '1px solid var(--rail-border)',
          boxShadow: 'var(--card-shadow)',
        }
      : {}),
  };

  const horizontalHeaderClass = [
    'z-30 transition-all',
    isStickyScroll ? (isFloating ? 'sticky top-3' : 'sticky top-0') : 'relative',
    isFloating ? 'mx-auto mt-3 w-[calc(100%-1.5rem)] rounded-2xl' : 'w-full',
  ].join(' ');

  const horizontalHeaderStyle: CSSProperties = {
    backgroundColor: 'var(--rail-bg)',
    color: 'var(--rail-ink)',
    ...(isDocked ? { borderBottom: '1px solid var(--rail-border)' } : {}),
    ...(isFloating
      ? {
          border: '1px solid var(--rail-border)',
          boxShadow: 'var(--card-shadow)',
        }
      : {}),
  };

  return (
    <Tooltip.Provider delayDuration={180}>
      <div
        className={`flex min-h-dvh ${
          isHorizontal ? 'flex-col' : isRightSide ? 'lg:flex-row-reverse' : 'lg:flex-row'
        }`}
        style={{ backgroundColor: isHorizontal ? 'var(--bg-canvas)' : 'var(--shell-frame)' }}
      >
        <a href="#shell-content" className="skip-link">
          Loncat ke konten utama
        </a>

        {/* Desktop Sidebar (Vertical Mode) */}
        {!isHorizontal && (
          <aside className={desktopAsideClass} style={desktopAsideStyle}>
            <div className="p-3">{renderWorkspaceSwitcher(collapsed)}</div>
            {renderNav(collapsed)}
            {config.showSidebarFooter && <div className="p-3">{renderProfileMenu(collapsed)}</div>}
          </aside>
        )}

        {/* Horizontal Top Navbar (Horizontal Mode) */}
        {isHorizontal && (
          <header className={horizontalHeaderClass} style={horizontalHeaderStyle}>
            {/* Row 1: Utility Bar (or Single Compact Bar) */}
            <div className="flex w-full items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
              <div className="flex shrink-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMobileOpen(true)}
                  aria-label="Buka menu"
                  className="flex min-h-10 items-center gap-2 px-2.5 text-xs font-semibold lg:hidden"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--rail-surface)',
                    color: 'var(--rail-ink)',
                  }}
                >
                  <List size={16} weight="regular" />
                  <span>Menu</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('starter')}
                  className="flex items-center gap-2.5 text-left"
                >
                  <div
                    className="font-display flex h-8 w-8 shrink-0 items-center justify-center text-xs font-bold"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--accent-fill)',
                      color: 'var(--accent-on-fill)',
                    }}
                  >
                    {brandName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="hidden sm:block">
                    <p className="font-display text-xs font-bold leading-tight" style={{ color: 'var(--rail-ink)' }}>
                      {activeWorkspace.name}
                    </p>
                    <p className="font-mono-num text-[10px]" style={{ color: 'var(--rail-muted)' }}>
                      {activeWorkspace.env} | {activeRole}
                    </p>
                  </div>
                </button>
              </div>

              {/* Single-Row Horizontal Nav in the center */}
              {isSingleHorizontal && (
                <div className="hidden min-w-0 flex-1 justify-center lg:flex">
                  {renderHorizontalNavItems()}
                </div>
              )}

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCommandOpen(true)}
                  className="hidden min-h-9 items-center gap-2 px-2.5 text-xs font-medium transition-colors md:flex"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--rail-surface)',
                    color: 'var(--rail-muted)',
                  }}
                >
                  <MagnifyingGlass size={14} weight="regular" />
                  {!isSingleHorizontal && <span>Cari perintah...</span>}
                  <kbd
                    className="font-mono-num px-1.5 py-0.5 text-[10px]"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--rail-active-bg)',
                      color: 'var(--rail-ink)',
                    }}
                  >
                    Ctrl K
                  </kbd>
                </button>

                {!isSingleHorizontal && topbarRight}

                <button
                  type="button"
                  aria-label="Kustomisasi tema"
                  onClick={() => setCustomizerOpen(true)}
                  className="flex min-h-9 items-center gap-1.5 px-2.5 text-xs font-semibold transition-colors"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--rail-surface)',
                    color: 'var(--rail-ink)',
                  }}
                >
                  <Palette size={15} weight="regular" />
                  <span className="hidden sm:inline">Tema</span>
                </button>

                <button
                  type="button"
                  onClick={toggleMode}
                  aria-label={`Ubah ke mode ${config.mode === 'light' ? 'gelap' : 'terang'}`}
                  className="flex h-9 w-9 items-center justify-center transition-colors"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--rail-surface)',
                    color: 'var(--rail-ink)',
                  }}
                >
                  {config.mode === 'light' ? <Moon size={16} weight="regular" /> : <Sun size={16} weight="regular" />}
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  aria-label="Profil pengguna"
                  className="flex h-9 w-9 items-center justify-center transition-colors"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--rail-surface)',
                    color: 'var(--rail-ink)',
                  }}
                >
                  <UserCircle size={18} weight="regular" />
                </button>
              </div>
            </div>

            {/* Row 2: Stacked Navigation Bar (Desktop only) */}
            {!isSingleHorizontal && (
              <div
                className="hidden lg:block"
                style={{ borderTop: '1px solid var(--rail-border)' }}
              >
                <div className="w-full px-4 py-1 sm:px-6">
                  {renderHorizontalNavItems()}
                </div>
              </div>
            )}
          </header>
        )}

        {/* Mobile Drawer */}
        <AnimatePresence>
          {mobileOpen && (
            <div
              className={`fixed inset-0 z-50 flex lg:hidden ${isRightSide ? 'justify-end' : 'justify-start'}`}
              role="dialog"
              aria-modal="true"
              aria-label="Navigasi mobile"
            >
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setMobileOpen(false)}
                className="fixed inset-0 bg-black/60"
              />
              <motion.aside
                initial={{ x: isRightSide ? 280 : -280 }}
                animate={{ x: 0 }}
                exit={{ x: isRightSide ? 280 : -280 }}
                transition={{ duration: 0.2 }}
                className="relative z-10 flex w-[280px] max-w-[85vw] flex-col"
                style={{ backgroundColor: 'var(--rail-bg)', boxShadow: 'var(--shadow-overlay)' }}
              >
                <div className="flex items-center justify-between gap-2 p-3">
                  <div className="flex-1">{renderWorkspaceSwitcher(false)}</div>
                  <button
                    type="button"
                    onClick={() => setMobileOpen(false)}
                    aria-label="Tutup navigasi"
                    className="flex h-11 w-11 items-center justify-center"
                    style={{ color: 'var(--rail-ink)' }}
                  >
                    <X size={18} weight="regular" />
                  </button>
                </div>
                {renderNav(false, () => setMobileOpen(false))}
                {config.showSidebarFooter && <div className="p-3">{renderProfileMenu(false)}</div>}
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        {/* Main Workspace Container */}
        <div
          className={`flex min-w-0 flex-1 flex-col overflow-hidden ${
            isInset ? (isRightSide ? 'lg:my-2.5 lg:ml-2.5' : 'lg:my-2.5 lg:mr-2.5') : ''
          }`}
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderRadius: isInset ? 'var(--radius-lg)' : '0px',
          }}
        >
          {isHorizontal ? (
            <div className="px-4 pt-5 pb-1 sm:px-6">
              <div className="w-full">
                <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  <span>{activeWorkspace.name}</span>
                  <CaretRight size={11} weight="regular" />
                  <span>{activeGroup}</span>
                  <CaretRight size={11} weight="regular" />
                  <span style={{ color: 'var(--ink-primary)' }}>{pageTitle}</span>
                </div>
                <h1 className="font-display mt-0.5 text-lg font-bold tracking-tight sm:text-xl" style={{ color: 'var(--ink-primary)' }}>
                  {pageTitle}
                </h1>
              </div>
            </div>
          ) : (
            <header
              className="sticky top-0 z-30 px-3 py-2.5 backdrop-blur-md sm:px-6 sm:py-3"
              style={{ backgroundColor: 'var(--topbar-bg)' }}
            >
              <div className="flex w-full items-center justify-between gap-2 sm:gap-3">
                <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={() => setMobileOpen(true)}
                    aria-label="Buka menu"
                    className="flex h-10 w-10 shrink-0 items-center justify-center gap-2 text-xs font-semibold sm:w-auto sm:px-3 lg:hidden"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <List size={17} weight="regular" />
                    <span className="hidden sm:inline">Menu</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCollapsed((c) => !c)}
                    aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
                    className="hidden h-10 w-10 items-center justify-center transition-colors lg:flex"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <SidebarSimple size={18} weight="regular" />
                  </button>

                  <div className="min-w-0">
                    <div className="hidden items-center gap-1.5 text-[11px] font-medium sm:flex" style={{ color: 'var(--ink-secondary)' }}>
                      <span>{activeWorkspace.name}</span>
                      <CaretRight size={11} weight="regular" />
                      <span>{activeGroup}</span>
                      <CaretRight size={11} weight="regular" />
                      <span style={{ color: 'var(--ink-primary)' }}>{pageTitle}</span>
                    </div>
                    <h1 className="font-display truncate text-sm font-bold tracking-tight sm:text-lg" style={{ color: 'var(--ink-primary)' }}>
                      {pageTitle}
                    </h1>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => setCommandOpen(true)}
                    className="hidden min-h-10 items-center gap-2.5 px-3 text-xs font-medium transition-colors md:flex"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <MagnifyingGlass size={15} weight="regular" />
                    <span>Cari perintah...</span>
                    <kbd
                      className="font-mono-num px-1.5 py-0.5 text-[10px]"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      Ctrl K
                    </kbd>
                  </button>

                  {topbarRight}

                  <Button
                    variant="outline"
                    size="sm"
                    aria-label="Kustomisasi tema"
                    onClick={() => setCustomizerOpen(true)}
                  >
                    <Palette size={15} weight="regular" />
                    <span className="hidden sm:inline">Tema</span>
                  </Button>

                  <button
                    type="button"
                    onClick={toggleMode}
                    aria-label={`Ubah ke mode ${config.mode === 'light' ? 'gelap' : 'terang'}`}
                    className="flex h-10 w-10 items-center justify-center transition-colors"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    {config.mode === 'light' ? <Moon size={17} weight="regular" /> : <Sun size={17} weight="regular" />}
                  </button>

                  {/* Topbar Profile Fallback when Sidebar Footer is hidden */}
                  {!config.showSidebarFooter && (
                    <button
                      type="button"
                      onClick={() => onNavigate('profile')}
                      aria-label="Profil pengguna"
                      className="flex h-10 w-10 items-center justify-center transition-colors"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      <UserCircle size={19} weight="regular" />
                    </button>
                  )}
                </div>
              </div>
            </header>
          )}

          {pageSubtitle && (
            <div className="px-3 py-1 sm:px-6 sm:py-2">
              <p className="line-clamp-1 text-[11px] sm:line-clamp-none sm:text-xs" style={{ color: 'var(--ink-secondary)' }}>
                {pageSubtitle}
              </p>
            </div>
          )}

          <main id="shell-content" className="flex-1 p-3 sm:p-6">
            <div className="w-full">{children}</div>
          </main>
        </div>

        <CommandMenu
          open={commandOpen}
          onClose={() => setCommandOpen(false)}
          navItems={flatCommandItems}
          onNavigate={onNavigate}
          onOpenCustomizer={() => setCustomizerOpen(true)}
        />

        {/* Studio Tema, RBAC & Sidebar Drawer */}
        <SlideOverDrawer
          open={customizerOpen}
          onClose={() => setCustomizerOpen(false)}
          title="Studio Tema & Sidebar"
          subtitle="Pilih preset varian template 1-klik atau sesuaikan detail layout."
        >
          <div className="space-y-6">
            {/* 1-Click Template Presets */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Preset Varian Template (1-Klik)
              </p>
              <div className="grid grid-cols-1 gap-2">
                {TEMPLATE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.patch)}
                    className="flex min-h-11 w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-subtle)',
                    }}
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full"
                        style={{ backgroundColor: preset.swatch }}
                      />
                      <span>
                        <span className="block text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
                          {preset.label}
                        </span>
                        <span className="block text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                          {preset.desc}
                        </span>
                      </span>
                    </span>
                    <CaretRight size={14} weight="regular" style={{ color: 'var(--ink-secondary)' }} />
                  </button>
                ))}
              </div>
            </div>

            {/* RBAC Role Simulator & Showcase Toggle */}
            <div className="space-y-3">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Simulasi Peran Sidebar (RBAC Visibility)
              </p>
              <div className="grid grid-cols-3 gap-2">
                {ROLE_OPTIONS.map((r) => {
                  const active = activeRole === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setActiveRole(r.id)}
                      className="min-h-10 px-2.5 text-xs font-semibold"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        color: active ? 'var(--accent-ink)' : 'var(--ink-primary)',
                      }}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
              <Switch
                checked={hideShowcase}
                onChange={setHideShowcase}
                label="Sembunyikan Menu Showcase"
                description="Simulasi tampilan produksi (hanya menu aplikasi inti)."
              />
            </div>

            {/* Orientasi Navigasi (Vertikal vs Horizontal) */}
            <div className="space-y-3">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Orientasi Navigasi
              </p>
              <div className="grid grid-cols-2 gap-2">
                {NAV_ORIENTATION_OPTIONS.map((opt) => {
                  const active = config.navOrientation === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNavOrientation(opt.id)}
                      className="min-h-10 px-2.5 text-xs font-semibold"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        color: active ? 'var(--accent-ink)' : 'var(--ink-primary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {isHorizontal && (
                <div className="grid grid-cols-2 gap-2">
                  {HORIZONTAL_STYLE_OPTIONS.map((opt) => {
                    const active = config.horizontalStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setHorizontalStyle(opt.id)}
                        className="min-h-10 px-2.5 text-xs font-semibold"
                        style={{
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                          color: active ? 'var(--accent-ink)' : 'var(--ink-primary)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {!isHorizontal && (
              <div>
                <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                  Gaya Frame Workspace
                </p>
                <div className="mt-2.5 space-y-2">
                  {LAYOUT_OPTIONS.map((opt) => {
                    const active = config.layout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setLayout(opt.id)}
                        className="flex min-h-11 w-full items-center justify-between px-3.5 py-2.5 text-left"
                        style={{
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        }}
                      >
                        <span>
                          <span className="block text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
                            {opt.label}
                          </span>
                          <span className="block text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                            {opt.desc}
                          </span>
                        </span>
                        {active && <Check size={16} weight="regular" style={{ color: 'var(--accent-ink)' }} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Warna Aksen Utama
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                {ACCENT_OPTIONS.map((opt) => {
                  const active = config.accent === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAccent(opt.id)}
                      className="flex min-h-11 items-center gap-2.5 px-3 text-xs font-semibold"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: opt.swatch }} />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Gaya Sudut (Border Radius)
              </p>
              <div className="mt-2.5 space-y-2">
                {RADIUS_OPTIONS.map((opt) => {
                  const active = config.radius === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRadius(opt.id)}
                      className="flex min-h-11 w-full items-center justify-between px-3.5 text-xs font-semibold"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      <span>{opt.label}</span>
                      {active && <Check size={15} weight="regular" style={{ color: 'var(--accent-ink)' }} />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Skema Warna Sidebar
              </p>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                {RAIL_OPTIONS.map((opt) => {
                  const active = config.rail === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRail(opt.id)}
                      className="min-h-10 px-2 text-xs font-semibold"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        color: active ? 'var(--accent-ink)' : 'var(--ink-primary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 1. Penempatan & Perilaku Scroll */}
            <div className="space-y-3">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                {isHorizontal ? 'Perilaku Scroll Navbar' : 'Penempatan & Scroll Sidebar'}
              </p>
              {!isHorizontal && (
                <div className="grid grid-cols-2 gap-2">
                  {SIDEBAR_SIDE_OPTIONS.map((opt) => {
                    const active = config.sidebarSide === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSidebarSide(opt.id)}
                        className="min-h-10 px-2.5 text-xs font-semibold"
                        style={{
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                          color: active ? 'var(--accent-ink)' : 'var(--ink-primary)',
                        }}
                      >
                        Sisi {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                {SIDEBAR_SCROLL_OPTIONS.map((opt) => {
                  const active = config.sidebarScroll === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSidebarScroll(opt.id)}
                      className="min-h-10 px-2.5 text-xs font-semibold"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        color: active ? 'var(--accent-ink)' : 'var(--ink-primary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Gaya Wadah Navigasi */}
            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                {isHorizontal ? 'Gaya Wadah Navbar' : 'Gaya Wadah Sidebar'}
              </p>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                {SIDEBAR_VARIANT_OPTIONS.map((opt) => {
                  const active = config.sidebarVariant === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSidebarVariant(opt.id)}
                      className="min-h-10 px-2 text-xs font-semibold"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        color: active ? 'var(--accent-ink)' : 'var(--ink-primary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Ukuran Lebar & Kepadatan */}
            <div className="space-y-3">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                {isHorizontal ? 'Kepadatan Menu' : 'Lebar & Kepadatan Menu'}
              </p>
              {!isHorizontal && (
                <div className="grid grid-cols-3 gap-2">
                  {SIDEBAR_WIDTH_OPTIONS.map((opt) => {
                    const active = config.sidebarWidth === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSidebarWidth(opt.id)}
                        className="font-mono-num min-h-10 px-2 text-xs font-semibold"
                        style={{
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                          color: active ? 'var(--accent-ink)' : 'var(--ink-primary)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                {SIDEBAR_DENSITY_OPTIONS.map((opt) => {
                  const active = config.sidebarDensity === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSidebarDensity(opt.id)}
                      className="min-h-10 px-2.5 text-xs font-semibold"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        color: active ? 'var(--accent-ink)' : 'var(--ink-primary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 5. Elemen Internal Sidebar (Vertikal saja) */}
            {!isHorizontal && (
              <div className="space-y-3">
                <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                  Elemen Internal Sidebar
                </p>
                <Switch
                  checked={config.showSidebarSearch}
                  onChange={setShowSidebarSearch}
                  label="Kotak Pencarian Menu"
                  description="Tampilkan kolom saring cepat di atas navigasi."
                />
                <Switch
                  checked={config.showSidebarFooter}
                  onChange={setShowSidebarFooter}
                  label="Footer Profil Sidebar"
                  description="Jika mati, ikon profil otomatis pindah ke topbar."
                />
              </div>
            )}

            <div className="pt-2">
              <Button variant="outline" className="w-full" onClick={resetTheme}>
                Kembalikan ke Default
              </Button>
            </div>
          </div>
        </SlideOverDrawer>
      </div>
    </Tooltip.Provider>
  );
}
