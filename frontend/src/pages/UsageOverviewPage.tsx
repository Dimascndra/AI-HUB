import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowSquareOut,
  ArrowsClockwise,
  CheckCircle,
  Cpu,
  CurrencyDollar,
  DownloadSimple,
  PlugsConnected,
  Pulse,
  TerminalWindow,
  WarningCircle,
} from '@phosphor-icons/react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  RadixSelect,
  SegmentedTabs,
  exportRowsToCsv,
  exportRowsToXlsx,
  useToast,
} from '../kit';
import {
  apiGet,
  apiPost,
  combineProviders,
  extractBrainAlias,
  formatInt,
  formatUsd,
  type DiagnosticsPayload,
  type ManagerState,
  type TelemetryPayload,
} from '../api/managerApi';

interface UsageOverviewPageProps {
  onNavigate: (page: string) => void;
}

export function UsageOverviewPage({ onNavigate }: UsageOverviewPageProps) {
  const [range, setRange] = useState<'7' | '30' | 'all'>('all');
  const [viewMode, setViewMode] = useState<'bars' | 'table'>('bars');
  const [busyMode, setBusyMode] = useState(false);
  const [busyPair, setBusyPair] = useState(false);
  const qc = useQueryClient();
  const { notify } = useToast();

  const stateQuery = useQuery({
    queryKey: ['manager-state'],
    queryFn: () => apiGet<ManagerState>('/api/state'),
  });

  const telemetryQuery = useQuery({
    queryKey: ['manager-telemetry', range],
    queryFn: () => apiGet<TelemetryPayload>(`/api/telemetry?days=${range}`),
  });

  const diagQuery = useQuery({
    queryKey: ['manager-diagnostics'],
    queryFn: () => apiGet<DiagnosticsPayload>('/api/diagnostics'),
  });

  const state = stateQuery.data;
  const telemetry = telemetryQuery.data;
  const oc = telemetry?.opencode;
  const dd = telemetry?.deskdive_usage;

  const ocInput = oc?.tokens?.input ?? 0;
  const ocOutput = oc?.tokens?.output ?? 0;
  const ocCache = oc?.tokens?.cache?.read ?? 0;
  const ocTotalTokens = ocInput + ocOutput + ocCache + (oc?.tokens?.reasoning ?? 0);

  const ddTotalTokens = (dd?.input_tokens ?? 0) + (dd?.output_tokens ?? 0) + (dd?.cached_tokens ?? 0);
  const grandTotalTokens = ocTotalTokens + ddTotalTokens;

  const totalCostUsd = (oc?.cost ?? 0) + ((dd?.known_micro_usd ?? 0) / 1_000_000);
  const providers = useMemo(() => combineProviders(state), [state]);
  const brainAlias = extractBrainAlias(state);
  const brainModel = brainAlias !== 'disabled' ? state?.deskdive?.providers?.[brainAlias]?.model || '-' : 'Belum diatur';

  const doctorChecks = diagQuery.data?.doctor?.checks ?? [];
  const doctorOkCount = doctorChecks.filter((c) => c.ok).length;

  const modelUsageRows = useMemo(() => {
    const rows = (oc?.models ?? []).map((m) => {
      const input = m.tokens?.input ?? 0;
      const output = m.tokens?.output ?? 0;
      const cache = m.tokens?.cache?.read ?? 0;
      const total = input + output + cache + (m.tokens?.reasoning ?? 0);
      return {
        fullId: `${m.model.providerID}/${m.model.id}`,
        provider: m.model.providerID,
        model: m.model.id,
        steps: m.steps ?? 0,
        inputTokens: input,
        outputTokens: output,
        cacheTokens: cache,
        totalTokens: total,
        costUsd: m.cost ?? 0,
      };
    });
    return rows.sort((a, b) => b.totalTokens - a.totalTokens || b.steps - a.steps);
  }, [oc?.models]);

  const maxModelTokens = useMemo(
    () => Math.max(1, ...modelUsageRows.map((r) => r.totalTokens)),
    [modelUsageRows]
  );

  const handleModeChange = async (mode: string) => {
    setBusyMode(true);
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/deskdive/execution-mode',
        { mode }
      );
      qc.setQueryData(['manager-state'], res.state);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengubah mode eksekusi');
    } finally {
      setBusyMode(false);
    }
  };

  const handleOpenCodeWeb = async () => {
    setBusyPair(true);
    try {
      const res = await apiPost<{ url: string }>('/api/opencode/pair', {});
      window.open(res.url, '_blank', 'noopener');
      notify('Membuka OpenCode Web dengan tautan pairing baru (aktif 5 menit).');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat link pairing OpenCode');
    } finally {
      setBusyPair(false);
    }
  };

  const refreshAll = () => {
    void stateQuery.refetch();
    void telemetryQuery.refetch();
    void diagQuery.refetch();
    notify('Data pemakaian dan status sistem dimuat ulang.');
  };

  const exportUsage = (kind: 'xlsx' | 'csv') => {
    if (modelUsageRows.length === 0) {
      notify('Belum ada riwayat pemakaian model untuk diekspor.');
      return;
    }
    const payload = modelUsageRows.map((r) => ({
      Model: r.fullId,
      Provider: r.provider,
      Langkah: r.steps,
      Token_Input: r.inputTokens,
      Token_Output: r.outputTokens,
      Token_Cache: r.cacheTokens,
      Total_Token: r.totalTokens,
      Biaya_USD: r.costUsd,
    }));
    if (kind === 'xlsx') exportRowsToXlsx(`pemakaian-ai-${range}.xlsx`, 'Pemakaian AI', payload);
    else exportRowsToCsv(`pemakaian-ai-${range}.csv`, payload);
    notify(`Laporan pemakaian diekspor ke .${kind}`);
  };

  if (stateQuery.isError || telemetryQuery.isError) {
    const errMsg =
      (stateQuery.error instanceof Error && stateQuery.error.message) ||
      (telemetryQuery.error instanceof Error && telemetryQuery.error.message) ||
      'Gagal memuat data dari backend Rust.';
    return (
      <Card>
        <CardBody className="space-y-4 p-6">
          <div className="flex items-center gap-3">
            <WarningCircle size={22} style={{ color: 'var(--status-danger)' }} />
            <p className="font-display text-base font-bold">Gagal Memuat Telemetri Sistem</p>
          </div>
          <p className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
            {errMsg}
          </p>
          <Button onClick={refreshAll}>Coba Muat Ulang</Button>
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toolbar Periode & Aksi Cepat */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          id="usage-range-tabs"
          value={range}
          onChange={(v) => setRange(v as '7' | '30' | 'all')}
          items={[
            { key: '7', label: '7 Hari Terakhir' },
            { key: '30', label: '30 Hari Terakhir' },
            { key: 'all', label: 'Semua Waktu' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={refreshAll}>
            <ArrowsClockwise size={16} />
            <span>Segarkan</span>
          </Button>
          <Button variant="secondary" size="sm" loading={busyPair} onClick={handleOpenCodeWeb}>
            <span>OpenCode Web</span>
            <ArrowSquareOut size={16} />
          </Button>
          <Button size="sm" onClick={() => onNavigate('providers')}>
            <PlugsConnected size={16} />
            <span>Kelola Provider ({providers.length})</span>
          </Button>
        </div>
      </div>

      {/* 4 Kartu KPI Nyata (OpenCode + DeskDive) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardBody className="flex items-start justify-between gap-3 p-5">
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                Total Token Terpakai
              </p>
              <p className="font-mono-num mt-1.5 text-2xl font-bold" style={{ color: 'var(--ink-primary)' }}>
                {telemetryQuery.isLoading ? '...' : formatInt(grandTotalTokens)}
              </p>
              <p className="font-mono-num mt-2 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                In {formatInt(ocInput)} | Out {formatInt(ocOutput)} | Cache {formatInt(ocCache)}
              </p>
            </div>
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center"
              style={{
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-ink)',
              }}
            >
              <Cpu size={20} />
            </span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="flex items-start justify-between gap-3 p-5">
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                Sesi &amp; Langkah Agen
              </p>
              <p className="font-mono-num mt-1.5 text-2xl font-bold" style={{ color: 'var(--ink-primary)' }}>
                {telemetryQuery.isLoading ? '...' : `${formatInt(oc?.sessions ?? 0)} sesi`}
              </p>
              <p className="font-mono-num mt-2 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                {formatInt(oc?.prompts ?? 0)} prompt | {formatInt(oc?.steps ?? 0)} langkah | {formatInt(oc?.activeDays ?? 0)} hari aktif
              </p>
            </div>
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center"
              style={{
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-ink)',
              }}
            >
              <TerminalWindow size={20} />
            </span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="flex items-start justify-between gap-3 p-5">
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                Biaya API Terukur
              </p>
              <p className="font-mono-num mt-1.5 text-2xl font-bold" style={{ color: 'var(--ink-primary)' }}>
                {telemetryQuery.isLoading ? '...' : formatUsd(totalCostUsd)}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <Badge tone={totalCostUsd === 0 ? 'success' : 'neutral'}>
                  {totalCostUsd === 0 ? 'Tier Gratis ($0)' : 'Pay-as-you-go'}
                </Badge>
                <span className="font-mono-num text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  {state?.opencode?.free_models?.length ?? 0} model gratis siap
                </span>
              </div>
            </div>
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center"
              style={{
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-ink)',
              }}
            >
              <CurrencyDollar size={20} />
            </span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="flex items-start justify-between gap-3 p-5">
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                Kesehatan Integrasi Lokal
              </p>
              <p className="font-mono-num mt-1.5 text-2xl font-bold" style={{ color: 'var(--ink-primary)' }}>
                {diagQuery.isLoading ? '...' : `${doctorOkCount}/${doctorChecks.length || 0}`}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge tone={state?.opencode?.mcp_deskdive === 'connected' ? 'success' : 'warning'}>
                  MCP: {state?.opencode?.mcp_deskdive || 'memuat'}
                </Badge>
              </div>
            </div>
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center"
              style={{
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-ink)',
              }}
            >
              <Pulse size={20} />
            </span>
          </CardBody>
        </Card>
      </div>

      {/* Layout Asimetris (RHYTHM 3): Grafik Pemakaian per Model (8 kol) + Panel Rute Aktif (4 kol) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-8">
          <CardHeader
            title="Distribusi Pemakaian Token & Langkah per Model AI"
            description="Data asli dari opencode stats berdasarkan model dan provider yang benar-benar dipanggil."
            action={
              <div className="flex flex-wrap items-center gap-2">
                <SegmentedTabs
                  id="usage-chart-view"
                  value={viewMode}
                  onChange={(v) => setViewMode(v as 'bars' | 'table')}
                  items={[
                    { key: 'bars', label: 'Visual Bar' },
                    { key: 'table', label: 'Tabel Angka' },
                  ]}
                />
                <Button variant="secondary" size="sm" onClick={() => exportUsage('xlsx')}>
                  <DownloadSimple size={15} />
                  <span>XLSX</span>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => exportUsage('csv')}>
                  <span>CSV</span>
                </Button>
              </div>
            }
          />
          <CardBody className="space-y-4">
            {telemetryQuery.isLoading ? (
              <div
                className="p-8 text-center text-sm"
                style={{
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                Mengambil statistik pemakaian dari OpenCode dan DeskDive...
              </div>
            ) : modelUsageRows.length === 0 ? (
              <div
                className="space-y-3 p-8 text-center"
                style={{
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--bg-subtle)',
                }}
              >
                <p className="font-display text-sm font-bold">Belum Ada Pemakaian pada Rentang Ini</p>
                <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  Jalankan prompt di OpenCode atau uji model melalui halaman Playground untuk melihat rincian token.
                </p>
                <Button size="sm" onClick={() => onNavigate('playground')}>
                  Buka Playground Uji Model
                </Button>
              </div>
            ) : viewMode === 'bars' ? (
              <div className="space-y-4">
                {modelUsageRows.map((row) => {
                  const pct = Math.max(4, Math.round((row.totalTokens / maxModelTokens) * 100));
                  const isActiveDefault = state?.opencode?.default_model === row.fullId;
                  return (
                    <div
                      key={row.fullId}
                      className="space-y-2 p-4"
                      style={{
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: 'var(--bg-subtle)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-num text-xs font-bold" style={{ color: 'var(--ink-primary)' }}>
                            {row.fullId}
                          </span>
                          {isActiveDefault && <Badge tone="accent">Default OpenCode</Badge>}
                        </div>
                        <span className="font-mono-num text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
                          {formatInt(row.totalTokens)} token ({formatInt(row.steps)} langkah)
                        </span>
                      </div>

                      <div
                        className="h-2.5 w-full overflow-hidden"
                        style={{
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: 'var(--bg-surface)',
                        }}
                      >
                        <div
                          className="h-full transition-transform duration-300 origin-left"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: 'var(--accent-fill)',
                            borderRadius: 'var(--radius-sm)',
                          }}
                        />
                      </div>

                      <div
                        className="font-mono-num flex flex-wrap gap-x-4 gap-y-1 text-[11px]"
                        style={{ color: 'var(--ink-secondary)' }}
                      >
                        <span>Input: {formatInt(row.inputTokens)}</span>
                        <span>Output: {formatInt(row.outputTokens)}</span>
                        <span>Cache Read: {formatInt(row.cacheTokens)}</span>
                        <span>Biaya: {formatUsd(row.costUsd)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr style={{ color: 'var(--ink-secondary)' }}>
                      <th className="py-2.5 pr-3 font-semibold">Model</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Langkah</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Input</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Output</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Cache</th>
                      <th className="py-2.5 pl-3 font-semibold text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {modelUsageRows.map((row) => (
                      <tr
                        key={row.fullId}
                        className="font-mono-num"
                        style={{ borderTop: '1px solid var(--bg-subtle)' }}
                      >
                        <td className="py-2.5 pr-3 font-semibold">{row.fullId}</td>
                        <td className="py-2.5 px-3 text-right">{formatInt(row.steps)}</td>
                        <td className="py-2.5 px-3 text-right">{formatInt(row.inputTokens)}</td>
                        <td className="py-2.5 px-3 text-right">{formatInt(row.outputTokens)}</td>
                        <td className="py-2.5 px-3 text-right">{formatInt(row.cacheTokens)}</td>
                        <td className="py-2.5 pl-3 text-right font-bold">{formatInt(row.totalTokens)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>

        {/* Kolom Kanan: Rute Aktif & Telemetri DeskDive */}
        <div className="space-y-6 xl:col-span-4">
          <Card>
            <CardHeader
              title="Patch-Bay Rute Aktif"
              description="Model utama yang saat ini melayani OpenCode dan DeskDive."
            />
            <CardBody className="space-y-4">
              <div
                className="space-y-1.5 p-3.5"
                style={{
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--bg-subtle)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    OpenCode Default
                  </span>
                  <Badge tone="accent">Coding CLI</Badge>
                </div>
                <p className="font-mono-num text-xs font-bold break-all">
                  {state?.opencode?.default_model || 'Belum diatur'}
                </p>
                <div className="pt-1">
                  <Button variant="ghost" size="sm" onClick={() => onNavigate('models')}>
                    Ganti dari Katalog Model
                  </Button>
                </div>
              </div>

              <div
                className="space-y-2 p-3.5"
                style={{
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--bg-subtle)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    DeskDive Brain
                  </span>
                  <Badge tone={brainAlias !== 'disabled' ? 'success' : 'warning'}>
                    {brainAlias}
                  </Badge>
                </div>
                <p className="font-mono-num text-xs font-bold break-all">{brainModel}</p>

                <div className="pt-1">
                  <p className="mb-1.5 text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    Mode Eksekusi Layar
                  </p>
                  <RadixSelect
                    value={state?.deskdive?.execution_mode || 'dry_run'}
                    onValueChange={handleModeChange}
                    options={[
                      { value: 'dry_run', label: 'dry_run (simulasi aman)' },
                      { value: 'confirm_all', label: 'confirm_all (konfirmasi tiap aksi)' },
                      { value: 'standard', label: 'standard (eksekusi langsung)' },
                    ]}
                  />
                  {busyMode && (
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                      Menyimpan perubahan mode ke deskdive.toml...
                    </p>
                  )}
                </div>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Telemetri DeskDive & Aktivitas"
              description="Penghematan frame visual DeskDive dan riwayat aktif harian."
            />
            <CardBody className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5 font-mono-num text-xs">
                <div className="p-3" style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)' }}>
                  <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>Sesi Terekam</p>
                  <p className="mt-1 text-base font-bold">{formatInt(dd?.records ?? 0)}</p>
                </div>
                <div className="p-3" style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)' }}>
                  <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>Gambar Dikirim</p>
                  <p className="mt-1 text-base font-bold">{formatInt(dd?.images_sent ?? 0)}</p>
                </div>
                <div className="p-3" style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)' }}>
                  <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>Frame Dilewati</p>
                  <p className="mt-1 text-base font-bold">{formatInt(dd?.frames_skipped ?? 0)}</p>
                </div>
                <div className="p-3" style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)' }}>
                  <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>Tool Calls OC</p>
                  <p className="mt-1 text-base font-bold">{formatInt(oc?.tools?.totals?.calls ?? 0)}</p>
                </div>
              </div>

              {(oc?.activity?.length ?? 0) > 0 && (
                <div className="pt-1">
                  <p className="mb-2 text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                    Tanggal Aktivitas Terbaru
                  </p>
                  <div className="space-y-1.5">
                    {(oc?.activity ?? []).slice(-5).reverse().map((act) => (
                      <div
                        key={act.date}
                        className="font-mono-num flex items-center justify-between px-3 py-2 text-xs"
                        style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)' }}
                      >
                        <span className="inline-flex items-center gap-2">
                          <CheckCircle size={14} style={{ color: 'var(--status-ok)' }} />
                          <span>{act.date}</span>
                        </span>
                        <span className="font-semibold">{formatInt(act.steps)} langkah</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
