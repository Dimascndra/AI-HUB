import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

export type ThemeMode = 'light' | 'dark';
export type AccentPreset = 'cobalt' | 'emerald' | 'copper' | 'rose';
export type RadiusPreset = 'sharp' | 'balanced' | 'soft';
export type RailStyle = 'obsidian' | 'surface' | 'tinted';
export type ShellLayout = 'inset' | 'edge';
export type SidebarSide = 'left' | 'right';
export type SidebarScroll = 'sticky' | 'static';
export type SidebarVariant = 'docked' | 'floating' | 'borderless';
export type SidebarWidth = 'compact' | 'normal' | 'wide';
export type SidebarDensity = 'comfortable' | 'compact';
export type NavOrientation = 'vertical' | 'horizontal';
export type HorizontalStyle = 'stacked' | 'single';

export interface KitThemeConfig {
  mode: ThemeMode;
  accent: AccentPreset;
  radius: RadiusPreset;
  rail: RailStyle;
  layout: ShellLayout;
  navOrientation: NavOrientation;
  horizontalStyle: HorizontalStyle;
  sidebarSide: SidebarSide;
  sidebarScroll: SidebarScroll;
  sidebarVariant: SidebarVariant;
  sidebarWidth: SidebarWidth;
  sidebarDensity: SidebarDensity;
  showSidebarSearch: boolean;
  showSidebarFooter: boolean;
}

interface KitThemeContextValue {
  config: KitThemeConfig;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  setAccent: (accent: AccentPreset) => void;
  setRadius: (radius: RadiusPreset) => void;
  setRail: (rail: RailStyle) => void;
  setLayout: (layout: ShellLayout) => void;
  setNavOrientation: (orientation: NavOrientation) => void;
  setHorizontalStyle: (style: HorizontalStyle) => void;
  setSidebarSide: (side: SidebarSide) => void;
  setSidebarScroll: (scroll: SidebarScroll) => void;
  setSidebarVariant: (variant: SidebarVariant) => void;
  setSidebarWidth: (width: SidebarWidth) => void;
  setSidebarDensity: (density: SidebarDensity) => void;
  setShowSidebarSearch: (show: boolean) => void;
  setShowSidebarFooter: (show: boolean) => void;
  applyPreset: (partial: Partial<KitThemeConfig>) => void;
  resetTheme: () => void;
}

const STORAGE_KEY = 'ai-api-manager-editorial-theme-v1';

const DEFAULT_CONFIG: KitThemeConfig = {
  mode: 'dark',
  accent: 'emerald',
  radius: 'balanced',
  rail: 'obsidian',
  layout: 'inset',
  navOrientation: 'vertical',
  horizontalStyle: 'stacked',
  sidebarSide: 'left',
  sidebarScroll: 'sticky',
  sidebarVariant: 'borderless',
  sidebarWidth: 'normal',
  sidebarDensity: 'comfortable',
  showSidebarSearch: true,
  showSidebarFooter: true,
};

const KitThemeContext = createContext<KitThemeContextValue | null>(null);

function loadInitialConfig(): KitThemeConfig {
  if (typeof window === 'undefined') return DEFAULT_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<KitThemeConfig>) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function KitThemeProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<KitThemeConfig>(loadInitialConfig);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', config.mode);
    root.setAttribute('data-accent', config.accent);
    root.setAttribute('data-radius', config.radius);
    root.setAttribute('data-rail', config.rail);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  }, [config]);

  const value: KitThemeContextValue = {
    config,
    setMode: (mode) => setConfig((c) => ({ ...c, mode })),
    toggleMode: () =>
      setConfig((c) => ({ ...c, mode: c.mode === 'light' ? 'dark' : 'light' })),
    setAccent: (accent) => setConfig((c) => ({ ...c, accent })),
    setRadius: (radius) => setConfig((c) => ({ ...c, radius })),
    setRail: (rail) => setConfig((c) => ({ ...c, rail })),
    setLayout: (layout) => setConfig((c) => ({ ...c, layout })),
    setNavOrientation: (navOrientation) => setConfig((c) => ({ ...c, navOrientation })),
    setHorizontalStyle: (horizontalStyle) => setConfig((c) => ({ ...c, horizontalStyle })),
    setSidebarSide: (sidebarSide) => setConfig((c) => ({ ...c, sidebarSide })),
    setSidebarScroll: (sidebarScroll) => setConfig((c) => ({ ...c, sidebarScroll })),
    setSidebarVariant: (sidebarVariant) => setConfig((c) => ({ ...c, sidebarVariant })),
    setSidebarWidth: (sidebarWidth) => setConfig((c) => ({ ...c, sidebarWidth })),
    setSidebarDensity: (sidebarDensity) => setConfig((c) => ({ ...c, sidebarDensity })),
    setShowSidebarSearch: (showSidebarSearch) => setConfig((c) => ({ ...c, showSidebarSearch })),
    setShowSidebarFooter: (showSidebarFooter) => setConfig((c) => ({ ...c, showSidebarFooter })),
    applyPreset: (partial) => setConfig((c) => ({ ...c, ...partial })),
    resetTheme: () => setConfig(DEFAULT_CONFIG),
  };

  return (
    <KitThemeContext.Provider value={value}>
      {children}
    </KitThemeContext.Provider>
  );
}

export function useKitTheme(): KitThemeContextValue {
  const ctx = useContext(KitThemeContext);
  if (!ctx) {
    throw new Error('useKitTheme harus dipanggil di dalam KitThemeProvider.');
  }
  return ctx;
}
