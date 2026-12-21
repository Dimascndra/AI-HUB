import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowsClockwise,
  CheckCircle,
  PlugsConnected,
  ShieldCheck,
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
  useToast,
} from '../kit';
import {
  apiGet,
  apiPost,
  extractBrainAlias,
  type DiagnosticsPayload,
  type ManagerState,
  type TelemetryPayload,
} from '../api/managerApi';

export function DeskDiveSystemPage() {
  const [filter, setFilter] = useState<'all' | 'issues'>('all');
  const [busyMcp, setBusyMcp] = useState(false);
  const qc = useQueryClient();
  const { notify } = useToast();

  const stateQuery = useQuery({
    queryKey: ['manager-state'],
    queryFn: () => apiGet<ManagerState>('/api/state'),
  });

  const diagQuery = useQuery({
    queryKey: ['manager-diagnostics'],
    queryFn: () => apiGet<DiagnosticsPayload>('/api/diagnostics'),
  });

  const telemetryQuery = useQuery({
    queryKey: ['manager-telemetry', 'all'],
    queryFn: () => apiGet<TelemetryPayload>('/api/telemetry?days=all'),
  });

  const state = stateQuery.data;
  const checks = diagQuery.data?.doctor?.checks ?? [];
  const issuesCount = checks.filter((c) => !c.ok).length;
  const visibleChecks = useMemo(
    () => (filter === 'issues' ? checks.filter((c) => !c.ok) : checks),
    [checks, filter]
  );

  const brainAlias = extractBrainAlias(state);
  const ddProviders = Object.keys(state?.deskdive?.providers ?? {});
  const history = telemetryQuery.data?.deskdive_history ?? [];

  const handleModeChange = async (mode: string) => {
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/deskdive/execution-mode',
        { mode }
      );
      qc.setQueryData(['manager-state'], res.state);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengubah mode DeskDive');
    }
  };

  const handleBrainChange = async (alias: string) => {
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/deskdive/route-brain',
        { alias }
      );
      qc.setQueryData(['manager-state'], res.state);
      void diagQuery.refetch();
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengubah Brain DeskDive');
    }
  };

  const handleReconnectMcp = async () => {
    setBusyMcp(true);
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/opencode/service',
        { action: 'connect_mcp' }
      );
      qc.setQueryData(['manager-state'], res.state);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyambungkan MCP DeskDive');
    } finally {
      setBusyMcp(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Kontrol Eksekusi & Jembatan MCP */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader
            title="Mode Keamanan Eksekusi"
            description="Mengatur apakah DeskDive hanya simulasi atau benar-benar mengklik layar."
          />
          <CardBody className="space-y-3">
            <RadixSelect
              value={state?.deskdive?.execution_mode || 'dry_run'}
              onValueChange={handleModeChange}
              options={[
                { value: 'dry_run', label: 'dry_run (simulasi tanpa sentuh layar)' },
                { value: 'confirm_all', label: 'confirm_all (minta konfirmasi lokal)' },
                { value: 'standard', label: 'standard (eksekusi aksi rutin)' },
              ]}
            />
            <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
              Tombol darurat fisik tetap aktif: tekan <code className="font-mono-num">Escape</code> dua kali atau gerakkan mouse untuk mengambil alih kendali.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Provider Brain Aktif"
            description="Model yang menerima tangkapan layar dan merencanakan aksi."
          />
          <CardBody className="space-y-3">
            {ddProviders.length > 0 ? (
              <RadixSelect
                value={ddProviders.includes(brainAlias) ? brainAlias : ddProviders[0]}
                onValueChange={handleBrainChange}
                options={ddProviders.map((alias) => ({
                  value: alias,
                  label: `${alias} (${state?.deskdive?.providers?.[alias]?.model || '-'})`,
                }))}
              />
            ) : (
              <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                Belum ada provider yang didaftarkan ke DeskDive.
              </p>
            )}
            <div className="flex flex-wrap gap-1.5 text-xs">
              <Badge tone="neutral">Decide: {state?.deskdive?.roles?.decide || 'local'}</Badge>
              <Badge tone="neutral">Motor: {state?.deskdive?.roles?.motor || 'direct'}</Badge>
              <Badge tone="neutral">Verify: {state?.deskdive?.roles?.verify || 'os'}</Badge>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Integrasi MCP ke OpenCode"
            description="Memungkinkan OpenCode mengendalikan desktop lewat protokol stdio MCP."
          />
          <CardBody className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                Status Koneksi
              </span>
              <Badge tone={state?.opencode?.mcp_deskdive === 'connected' ? 'success' : 'warning'}>
                {state?.opencode?.mcp_deskdive || 'memuat'}
              </Badge>
            </div>
            <Button
              variant="secondary"
              size="sm"
              loading={busyMcp}
              onClick={handleReconnectMcp}
              className="w-full"
            >
              <PlugsConnected size={16} />
              <span>Daftarkan / Sinkronkan Ulang MCP</span>
            </Button>
          </CardBody>
        </Card>
      </div>

      {/* Pemeriksaan deskdive doctor --json */}
      <Card>
        <CardHeader
          title={`Diagnostik Lingkungan X11 & Desktop (${checks.length - issuesCount}/${checks.length} Lolos)`}
          description="Hasil pemeriksaan langsung dari perintah deskdive doctor --json pada sesi grafis komputer ini."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedTabs
                id="doctor-filter"
                value={filter}
                onChange={(v) => setFilter(v as 'all' | 'issues')}
                items={[
                  { key: 'all', label: `Semua (${checks.length})` },
                  { key: 'issues', label: `Perlu Perhatian (${issuesCount})` },
                ]}
              />
              <Button variant="secondary" size="sm" onClick={() => diagQuery.refetch()}>
                <ArrowsClockwise size={15} />
                <span>Periksa Ulang</span>
              </Button>
            </div>
          }
        />
        <CardBody>
          {diagQuery.isLoading ? (
            <div
              className="p-8 text-center text-sm"
              style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
            >
              Menjalankan deskdive doctor --json...
            </div>
          ) : visibleChecks.length === 0 ? (
            <div
              className="flex items-center justify-center gap-2 p-8 text-sm"
              style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
            >
              <ShieldCheck size={20} style={{ color: 'var(--status-ok)' }} />
              <span>Seluruh pemeriksaan lingkungan X11 dan konfigurasi lolos tanpa catatan.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {visibleChecks.map((chk) => (
                <div
                  key={chk.name}
                  className="flex items-start gap-3 p-3.5"
                  style={{
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--bg-subtle)',
                  }}
                >
                  <span className="mt-0.5 shrink-0">
                    {chk.ok ? (
                      <CheckCircle size={18} style={{ color: 'var(--status-ok)' }} />
                    ) : (
                      <WarningCircle size={18} style={{ color: 'var(--status-warn)' }} />
                    )}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold">{chk.name}</p>
                      <Badge tone={chk.ok ? 'success' : 'warning'}>
                        {chk.ok ? 'OK' : 'Periksa'}
                      </Badge>
                    </div>
                    <p className="font-mono-num text-xs break-words" style={{ color: 'var(--ink-secondary)' }}>
                      {chk.detail}
                    </p>
                    {chk.fix && (
                      <p className="font-mono-num text-[11px]" style={{ color: 'var(--accent-ink)' }}>
                        Saran: {chk.fix}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Riwayat Sesi DeskDive */}
      <Card>
        <CardHeader
          title={`Riwayat Sesi Interaktif DeskDive (${history.length})`}
          description="Sesi eksekusi desktop yang tercatat oleh deskdive history --json."
        />
        <CardBody>
          {history.length === 0 ? (
            <div
              className="p-6 text-center text-xs"
              style={{
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
              }}
            >
              Belum ada riwayat sesi DeskDive yang terekam. Jalankan DeskDive dari shortcut Desktop atau perintah{' '}
              <code className="font-mono-num">deskdive ui</code> untuk memulai sesi.
            </div>
          ) : (
            <pre
              className="font-mono-num max-h-72 overflow-auto p-4 text-xs"
              style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
            >
              {JSON.stringify(history, null, 2)}
            </pre>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
