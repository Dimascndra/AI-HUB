export interface PresetItem {
  id: string;
  label: string;
  baseURL: string;
  models: string;
  note: string;
}

export interface DeskDiveProviderEntry {
  endpoint?: string;
  kind?: string;
  model?: string;
  credential_name?: string;
}

export interface OpenCodeProviderEntry {
  name?: string;
  package?: string;
  env?: string[];
  settings?: {
    baseURL?: string;
    apiKey?: string;
  };
  models?: Record<string, { name?: string }>;
}

export interface ManagerState {
  presets: PresetItem[];
  keys: Record<string, string>;
  deskdive: {
    installed: boolean;
    providers: Record<string, DeskDiveProviderEntry>;
    roles: {
      brain?: string | { provider?: string; model?: string };
      decide?: string;
      motor?: string;
      speech?: string;
      verify?: string;
    };
    execution_mode: 'dry_run' | 'confirm_all' | 'standard' | null;
    credentials: string[];
  };
  opencode: {
    installed: boolean;
    default_model: string;
    providers: Record<string, OpenCodeProviderEntry>;
    mcp_deskdive: string;
    free_models: string[];
    all_models: string[];
    service_url: string;
  };
}

export interface CombinedProvider {
  id: string;
  alias: string;
  name: string;
  baseURL: string;
  ddModel: string;
  ocModels: string[];
  inDD: boolean;
  inOC: boolean;
  keyInfo: string;
  isBrain: boolean;
  isOcDefault: boolean;
}

export interface OpenCodeStatsModel {
  model: {
    id: string;
    providerID: string;
    variant?: string;
  };
  steps: number;
  tokens: {
    input: number;
    output: number;
    reasoning: number;
    cache?: {
      read?: number;
      write?: number;
    };
  };
  cost: number;
}

export interface TelemetryPayload {
  ok: boolean;
  range: string;
  opencode: {
    sessions: number;
    subagents: number;
    prompts: number;
    steps: number;
    tokens: {
      input: number;
      output: number;
      reasoning: number;
      cache?: {
        read?: number;
        write?: number;
      };
    };
    cost: number;
    tools?: {
      totals?: {
        calls: number;
        succeeded: number;
        failed: number;
        unfinished: number;
      };
      usage?: Array<{
        tool: string;
        calls: number;
        succeeded: number;
        failed: number;
      }>;
    };
    activeDays: number;
    streak: number;
    activity?: Array<{ date: string; steps: number }>;
    models?: OpenCodeStatsModel[];
  } | null;
  deskdive_usage: {
    input_tokens: number;
    output_tokens: number;
    cached_tokens: number;
    images_sent: number;
    frames_skipped: number;
    bytes_avoided: number;
    decider_calls_saved: number;
    known_micro_usd: number;
    records: number;
    by_route?: Array<Record<string, unknown>>;
  } | null;
  deskdive_history: Array<Record<string, unknown>>;
}

export interface CatalogModel {
  id: string;
  provider: string;
  model: string;
  source: 'opencode_free' | 'custom_provider' | 'opencode_catalog' | 'deskdive_only';
  inOpenCode: boolean;
  inDeskDive: boolean;
  isDeskDiveAssigned: boolean;
  isOpenCodeDefault: boolean;
  isDeskDiveBrain: boolean;
  modality: 'vision' | 'text';
  steps: number;
  tokens: number;
  cost: number;
}

export interface DoctorCheck {
  name: string;
  detail: string;
  fix: string | null;
  ok: boolean;
}

export interface DiagnosticsPayload {
  ok: boolean;
  doctor: {
    status: string;
    checks: DoctorCheck[];
    next_steps: string[];
  } | null;
  versions: {
    deskdive: string;
    opencode: string;
    manager: string;
  };
  files: Array<{
    path: string;
    exists: boolean;
    mode: string | null;
    size_bytes: number;
  }>;
}

export interface ProbeResponse {
  ok: boolean;
  http_status: number;
  latency_ms: number;
  reply?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  } | null;
  message: string;
}

export interface SkillItem {
  id: string;
  name: string;
  description: string;
  source: 'agy_user' | 'agy_builtin' | 'agy_plugin' | 'deskdive_official' | 'custom' | string;
  plugin: string | null;
  originPath: string | null;
  path: string;
  permission: 'allow' | 'ask' | 'deny' | string;
  sizeBytes: number;
  supportFiles: number;
  alsoInAgentsDir: boolean;
}

export interface DeskDiveMemoryState {
  enabled: boolean;
  profile: string;
  entries: Array<string | Record<string, unknown>>;
}

export interface SkillsPayload {
  ok: boolean;
  skillsDir: string;
  defaultPermission: string;
  skills: SkillItem[];
  deskdiveMemory: DeskDiveMemoryState;
}

export interface SkillDetailPayload {
  ok: boolean;
  id: string;
  name: string;
  description: string;
  permission: string;
  path: string;
  files: string[];
  content: string;
}

export interface SetupCheckItem {
  id: string;
  group: string;
  label: string;
  detail: string;
  ok: boolean;
  action: string | null;
  actionLabel: string | null;
}

export interface GitRepoStatus {
  repoDir: string;
  initialized: boolean;
  branch: string;
  remoteUrl: string;
  headCommit: string;
  dirtyCount: number;
  secretGuardOk: boolean;
}

export interface SetupStatusPayload {
  ok: boolean;
  port: number;
  readyCount: number;
  totalCount: number;
  missingKeyAliases: string[];
  storedKeysCount: number;
  skillsCount: number;
  providersCount: number;
  bootstrapScriptPath: string;
  git: GitRepoStatus;
  checks: SetupCheckItem[];
}

export interface PortableBlueprint {
  schemaVersion: number;
  exportedAt: number;
  requiredKeyAliases: string[];
  opencodeConfig: Record<string, unknown>;
  deskdiveToml: string;
  keyRotatorConfig?: Record<string, unknown>;
  customSkills: Array<{
    id: string;
    content: string;
    originUrl?: string | null;
  }>;
}

export interface FailoverCooldownItem {
  provider: string;
  untilMs: number;
  remainingSecs: number;
  active: boolean;
}

export interface RotationLogItem {
  timestamp: string;
  provider: string;
  decision: string;
  failureKind: string;
  previousAlias: string;
  activeAlias: string;
  reason: string;
}

export interface FailoverConfig {
  rotation: {
    enabled: boolean;
    patterns: string[];
  };
  failover: {
    preferences: string[];
    agentPreferences: Record<string, string[]>;
    avoid: string[];
  };
  overload: {
    maxRetries: number;
    delayMs: number;
  };
}

export interface KeyAccountItem {
  id: string;
  integrationId: string;
  label: string;
  active: boolean;
}

export interface SmartRankResultItem {
  modelRef: string;
  provider: string;
  model: string;
  ok: boolean;
  httpStatus: number;
  latencyMs: number;
  error: string;
  checkedAt: number;
}

export interface SmartRankState {
  autoProbeMinutes: number;
  lastProbeAt: number | null;
  lastSummary: string;
  results: SmartRankResultItem[];
}

export interface FailoverStatusPayload {
  ok: boolean;
  pluginId: string;
  pluginRegistered: boolean;
  configPath: string;
  configExists: boolean;
  statePath: string;
  logPath: string;
  defaultModel: string;
  disabledProviders: string[];
  config: FailoverConfig;
  cooldowns: FailoverCooldownItem[];
  activeCooldownCount: number;
  attemptsTotal: number;
  recoveriesTotal: number;
  logs: RotationLogItem[];
  availableModels: string[];
  keyAccounts: KeyAccountItem[];
  smartRank: SmartRankState;
}

let cachedCsrf: string | null = null;

async function ensureCsrf(force = false): Promise<string> {
  if (cachedCsrf && !force) return cachedCsrf;
  const res = await fetch('/api/csrf', { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`Gagal memuat token keamanan lokal (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { ok: boolean; csrf: string };
  cachedCsrf = data.csrf;
  return cachedCsrf;
}

export async function apiGet<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('Tidak dapat menghubungi service lokal di 127.0.0.1:18787');
  }
  const data = (await res.json()) as T & { ok?: boolean; message?: string };
  if (!res.ok || data.ok === false) {
    throw new Error(data.message || `Permintaan gagal (HTTP ${res.status})`);
  }
  return data;
}

export async function apiPost<T>(path: string, body: Record<string, unknown>, allowNonOkPayload = false): Promise<T> {
  let token = await ensureCsrf(false);
  let res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': token,
    },
    body: JSON.stringify(body),
  });

  if (res.status === 403) {
    token = await ensureCsrf(true);
    res = await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': token,
      },
      body: JSON.stringify(body),
    });
  }

  const data = (await res.json()) as T & { ok?: boolean; message?: string };
  if (!allowNonOkPayload && (!res.ok || data.ok === false)) {
    throw new Error(data.message || `Permintaan ditolak (HTTP ${res.status})`);
  }
  return data;
}

export function extractBrainAlias(state?: ManagerState | null): string {
  const raw = state?.deskdive?.roles?.brain;
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object') return raw.provider || 'custom';
  return 'disabled';
}

export function combineProviders(state?: ManagerState | null): CombinedProvider[] {
  if (!state) return [];
  const map = new Map<string, CombinedProvider>();
  const ddProvs = state.deskdive.providers || {};
  const ocProvs = state.opencode.providers || {};
  const keys = state.keys || {};
  const brainAlias = extractBrainAlias(state);
  const ocDefault = state.opencode.default_model || '';

  for (const [alias, cfg] of Object.entries(ddProvs)) {
    map.set(alias, {
      id: alias,
      alias,
      name: alias,
      baseURL: cfg.endpoint || '',
      ddModel: cfg.model || '',
      ocModels: [],
      inDD: true,
      inOC: false,
      keyInfo: keys[alias] || '',
      isBrain: brainAlias === alias,
      isOcDefault: ocDefault.startsWith(`${alias}/`),
    });
  }

  for (const [alias, cfg] of Object.entries(ocProvs)) {
    const cur = map.get(alias) || {
      id: alias,
      alias,
      name: cfg.name || alias,
      baseURL: '',
      ddModel: '',
      ocModels: [],
      inDD: false,
      inOC: false,
      keyInfo: keys[alias] || '',
      isBrain: brainAlias === alias,
      isOcDefault: ocDefault.startsWith(`${alias}/`),
    };
    cur.inOC = true;
    cur.name = cfg.name || cur.name;
    cur.baseURL = cfg.settings?.baseURL || cur.baseURL;
    cur.ocModels = Object.keys(cfg.models || {});
    cur.keyInfo = keys[alias] || cur.keyInfo;
    map.set(alias, cur);
  }

  return Array.from(map.values()).sort((a, b) => a.alias.localeCompare(b.alias));
}

export function formatInt(n: number): string {
  return new Intl.NumberFormat('id-ID').format(Math.round(n || 0));
}

export function formatUsd(usd: number): string {
  return `$${(usd || 0).toFixed(4)}`;
}
