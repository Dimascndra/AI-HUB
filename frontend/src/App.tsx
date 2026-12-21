import { useMemo, useState } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { queryClient } from './api/queryClient';
import {
  BookOpenText,
  ChartBar,
  Cpu,
  Desktop,
  Flask,
  GearSix,
  GitBranch,
  IconContext,
  PlugsConnected,
  Shuffle,
} from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AdminShell,
  ErrorBoundary,
  KitThemeProvider,
  NotificationCenter,
  OfflineBanner,
  ToastProvider,
  type NotificationItem,
  type ShellNavItem,
} from './kit';
import {
  apiGet,
  combineProviders,
  extractBrainAlias,
  type CatalogModel,
  type ManagerState,
  type SkillsPayload,
} from './api/managerApi';
import { UsageOverviewPage } from './pages/UsageOverviewPage';
import { ProvidersPage } from './pages/ProvidersPage';
import { ModelsCatalogPage } from './pages/ModelsCatalogPage';
import { SkillsPage } from './pages/SkillsPage';
import { PlaygroundPage } from './pages/PlaygroundPage';
import { DeskDiveSystemPage } from './pages/DeskDiveSystemPage';
import { SystemServicePage } from './pages/SystemServicePage';
import { BootstrapClonePage } from './pages/BootstrapClonePage';
import { FailoverPage } from './pages/FailoverPage';

type AdminPage =
  | 'overview'
  | 'providers'
  | 'models'
  | 'failover'
  | 'skills'
  | 'playground'
  | 'deskdive'
  | 'setup'
  | 'settings';

const PAGE_META: Record<AdminPage, { title: string; subtitle: string }> = {
  overview: {
    title: 'Ringkasan & Pemakaian AI',
    subtitle: 'Statistik token, sesi, langkah eksekusi, dan rute aktif OpenCode serta DeskDive',
  },
  providers: {
    title: 'Provider & Kredensial API',
    subtitle: 'Kelola endpoint OpenAI-compatible, preset kuota gratis, dan kunci API lokal (0600)',
  },
  models: {
    title: 'Katalog Model AI',
    subtitle: 'Daftar seluruh model yang terindeks di OpenCode dan DeskDive beserta pemilihan rute 1-klik',
  },
  failover: {
    title: 'Auto-Failover & Rotasi Kuota',
    subtitle: 'Atur urutan prioritas perpindahan model saat HTTP 429, daftar avoid, kebijakan overload, dan status cooldown',
  },
  skills: {
    title: 'Manajemen Skill & Memori Agen',
    subtitle: 'Kelola seluruh skill hasil sinkronisasi AGY di OpenCode, izin pemanggilan, editor SKILL.md, dan memori DeskDive',
  },
  playground: {
    title: 'Playground & Uji Latensi',
    subtitle: 'Uji respons HTTP dan waktu balasan antar model menggunakan kredensial lokal',
  },
  deskdive: {
    title: 'Kontrol & Diagnostik DeskDive',
    subtitle: 'Mode keamanan eksekusi layar, jembatan MCP, dan 20 pemeriksaan X11 deskdive doctor',
  },
  setup: {
    title: 'Setup Awal & Clone ke Device Baru',
    subtitle: 'Bootstrap instalasi dari nol, konfigurasi remote Git, dan ekspor/impor blueprint tanpa membocorkan kunci API',
  },
  settings: {
    title: 'Layanan, Keamanan & Tema',
    subtitle: 'Kontrol daemon OpenCode, pembuatan tautan pairing Web, audit izin berkas, dan Studio Tema',
  },
};

const PAGE_PATHS: Record<AdminPage, string> = {
  overview: '/',
  providers: '/providers',
  models: '/models',
  failover: '/failover',
  skills: '/skills',
  playground: '/playground',
  deskdive: '/deskdive',
  setup: '/setup',
  settings: '/settings',
};

function pathToPage(pathname: string): AdminPage {
  const clean = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  const found = (Object.entries(PAGE_PATHS) as [AdminPage, string][]).find(
    ([, p]) => p === clean
  );
  return found ? found[0] : 'overview';
}

function DashboardShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const page = pathToPage(location.pathname);

  const [pgTarget, setPgTarget] = useState<{ provider?: string; model?: string }>({});

  const stateQuery = useQuery({
    queryKey: ['manager-state'],
    queryFn: () => apiGet<ManagerState>('/api/state'),
  });

  const catalogQuery = useQuery({
    queryKey: ['manager-catalog'],
    queryFn: () => apiGet<{ ok: boolean; models: CatalogModel[] }>('/api/catalog'),
  });

  const skillsQuery = useQuery({
    queryKey: ['manager-skills'],
    queryFn: () => apiGet<SkillsPayload>('/api/skills'),
  });

  const providersCount = useMemo(
    () => combineProviders(stateQuery.data).length,
    [stateQuery.data]
  );
  const modelsCount = catalogQuery.data?.models?.length ?? 0;
  const skillsCount = skillsQuery.data?.skills?.length ?? 0;

  const liveNotifications: NotificationItem[] = useMemo(() => {
    const list: NotificationItem[] = [];
    const st = stateQuery.data;
    if (!st) return list;

    const mcpOk = st.opencode.mcp_deskdive === 'connected';
    list.push({
      id: 'mcp-status',
      title: mcpOk ? 'DeskDive MCP Terhubung ke OpenCode' : 'DeskDive MCP Belum Terhubung',
      body: mcpOk
        ? 'OpenCode dapat memanggil tool desktop_observe dan desktop_act secara lokal.'
        : 'Buka menu Kontrol DeskDive lalu klik Sinkronkan Ulang MCP.',
      time: 'Status langsung',
      tone: mcpOk ? 'success' : 'warning',
      read: mcpOk,
    });

    const brain = extractBrainAlias(st);
    list.push({
      id: 'brain-route',
      title: `Brain DeskDive: ${brain}`,
      body: `Mode eksekusi aktif saat ini: ${st.deskdive.execution_mode || 'dry_run'}.`,
      time: 'Konfigurasi aktif',
      tone: brain === 'disabled' ? 'warning' : 'info',
      read: brain !== 'disabled',
    });

    list.push({
      id: 'oc-default',
      title: 'Model Default OpenCode',
      body: st.opencode.default_model || 'Belum diatur',
      time: 'Konfigurasi aktif',
      tone: 'info',
      read: true,
    });

    return list;
  }, [stateQuery.data]);

  const navItems: ShellNavItem[] = [
    {
      id: 'overview',
      label: 'Pemakaian AI',
      group: 'Analitik & Rute',
      icon: <ChartBar size={18} weight="regular" />,
    },
    {
      id: 'providers',
      label: 'Provider Terdaftar',
      group: 'Manajemen AI',
      icon: <PlugsConnected size={18} weight="regular" />,
      badge: providersCount > 0 ? providersCount : undefined,
    },
    {
      id: 'models',
      label: 'Katalog Model AI',
      group: 'Manajemen AI',
      icon: <Cpu size={18} weight="regular" />,
      badge: modelsCount > 0 ? modelsCount : undefined,
    },
    {
      id: 'failover',
      label: 'Auto-Failover & Kuota',
      group: 'Manajemen AI',
      icon: <Shuffle size={18} weight="regular" />,
    },
    {
      id: 'skills',
      label: 'Manajemen Skill',
      group: 'Manajemen AI',
      icon: <BookOpenText size={18} weight="regular" />,
      badge: skillsCount > 0 ? skillsCount : undefined,
    },
    {
      id: 'playground',
      label: 'Uji & Playground',
      group: 'Manajemen AI',
      icon: <Flask size={18} weight="regular" />,
    },
    {
      id: 'deskdive',
      label: 'Kontrol DeskDive',
      group: 'Operasional Sistem',
      icon: <Desktop size={18} weight="regular" />,
    },
    {
      id: 'setup',
      label: 'Setup Awal & Clone',
      group: 'Operasional Sistem',
      icon: <GitBranch size={18} weight="regular" />,
    },
    {
      id: 'settings',
      label: 'Layanan & Tema',
      group: 'Operasional Sistem',
      icon: <GearSix size={18} weight="regular" />,
    },
  ];

  const meta = PAGE_META[page];

  const goToPage = (id: string) => {
    const dest = PAGE_PATHS[id as AdminPage] ?? '/';
    navigate(dest);
  };

  return (
    <AdminShell
      brandName="AI Hub"
      brandSubtitle="OpenCode + DeskDive Admin"
      navItems={navItems}
      activeId={page}
      onNavigate={goToPage}
      pageTitle={meta.title}
      pageSubtitle={meta.subtitle}
      topbarRight={<NotificationCenter externalItems={liveNotifications} />}
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.14 }}
        >
          <Routes>
            <Route path="/" element={<UsageOverviewPage onNavigate={goToPage} />} />
            <Route path="/providers" element={<ProvidersPage />} />
            <Route path="/models" element={<ModelsCatalogPage onOpenPlayground={(prov, mod) => { setPgTarget({ provider: prov, model: mod }); navigate('/playground'); }} />} />
            <Route path="/failover" element={<FailoverPage />} />
            <Route path="/skills" element={<SkillsPage />} />
            <Route
              path="/playground"
              element={
                <PlaygroundPage
                  initialProvider={pgTarget.provider}
                  initialModel={pgTarget.model}
                />
              }
            />
            <Route path="/deskdive" element={<DeskDiveSystemPage />} />
            <Route path="/setup" element={<BootstrapClonePage onNavigate={goToPage} />} />
            <Route path="/settings" element={<SystemServicePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </motion.div>
      </AnimatePresence>
    </AdminShell>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <IconContext.Provider value={{ weight: 'regular' }}>
            <KitThemeProvider>
              <ToastProvider>
                <OfflineBanner />
                <DashboardShell />
              </ToastProvider>
            </KitThemeProvider>
          </IconContext.Provider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
