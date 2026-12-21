import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowSquareOut,
  ArrowsClockwise,
  CheckCircle,
  Copy,
  FileLock,
  Link,
  Palette,
  Power,
  WarningCircle,
} from '@phosphor-icons/react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  SegmentedTabs,
  useKitTheme,
  useToast,
} from '../kit';
import type { AccentPreset, RadiusPreset } from '../kit/theme';
import {
  apiGet,
  apiPost,
  formatInt,
  type DiagnosticsPayload,
  type ManagerState,
} from '../api/managerApi';

export function SystemServicePage() {
  const { config, setMode, setAccent, setRadius, setNavOrientation } = useKitTheme();
  const { notify } = useToast();
  const qc = useQueryClient();

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [pairUrl, setPairUrl] = useState<string>('');

  const stateQuery = useQuery({
    queryKey: ['manager-state'],
    queryFn: () => apiGet<ManagerState>('/api/state'),
  });

  const diagQuery = useQuery({
    queryKey: ['manager-diagnostics'],
    queryFn: () => apiGet<DiagnosticsPayload>('/api/diagnostics'),
  });

  const runServiceAction = async (action: 'reload' | 'restart' | 'connect_mcp') => {
    setBusyAction(action);
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/opencode/service',
        { action }
      );
      qc.setQueryData(['manager-state'], res.state);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Aksi service gagal');
    } finally {
      setBusyAction(null);
    }
  };

  const generatePairLink = async () => {
    setBusyAction('pair');
    try {
      const res = await apiPost<{ url: string }>('/api/opencode/pair', {});
      setPairUrl(res.url);
      notify('Tautan pairing OpenCode Web berhasil dibuat (berlaku 5 menit).');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat tautan pairing');
    } finally {
      setBusyAction(null);
    }
  };

  const copyPair = async () => {
    if (!pairUrl) return;
    try {
      await navigator.clipboard.writeText(pairUrl);
      notify('Tautan pairing disalin ke clipboard.');
    } catch {
      notify('Gagal menyalin otomatis, silakan salin manual dari kotak teks.');
    }
  };

  const versions = diagQuery.data?.versions;
  const files = diagQuery.data?.files ?? [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Kontrol Service OpenCode & Pairing */}
        <Card className="xl:col-span-7">
          <CardHeader
            title="Layanan Background OpenCode & Pairing Browser"
            description="Kelola daemon lokal OpenCode dan buat tautan akses satu kali ke OpenCode Web."
          />
          <CardBody className="space-y-4">
            <div
              className="flex flex-wrap items-center justify-between gap-3 p-4"
              style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
            >
              <div className="space-y-1">
                <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  Endpoint OpenCode Service Aktif
                </p>
                <p className="font-mono-num text-sm font-bold">
                  {stateQuery.data?.opencode?.service_url || 'Tidak terdeteksi'}
                </p>
              </div>
              <Badge tone={stateQuery.data?.opencode?.service_url ? 'success' : 'warning'}>
                {stateQuery.data?.opencode?.service_url ? 'Aktif' : 'Berhenti'}
              </Badge>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                loading={busyAction === 'reload'}
                onClick={() => runServiceAction('reload')}
              >
                <ArrowsClockwise size={15} />
                <span>Reload Konfigurasi</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={busyAction === 'restart'}
                onClick={() => runServiceAction('restart')}
              >
                <Power size={15} />
                <span>Restart Service OpenCode</span>
              </Button>
              <Button
                size="sm"
                loading={busyAction === 'pair'}
                onClick={generatePairLink}
              >
                <Link size={15} />
                <span>Buat Tautan Pairing Baru</span>
              </Button>
            </div>

            {pairUrl && (
              <div
                className="space-y-2.5 p-4"
                style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
              >
                <p className="text-xs font-semibold">
                  Tautan Pairing Sekali Pakai (kedaluwarsa dalam 5 menit)
                </p>
                <p className="font-mono-num break-all text-xs" style={{ color: 'var(--accent-ink)' }}>
                  {pairUrl}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={copyPair}>
                    <Copy size={14} />
                    <span>Salin URL</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => window.open(pairUrl, '_blank', 'noopener')}
                  >
                    <span>Buka di Tab Baru</span>
                    <ArrowSquareOut size={14} />
                  </Button>
                </div>
              </div>
            )}

            {/* Versi Runtime */}
            <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
              <div className="p-3" style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)' }}>
                <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>Dashboard Backend</p>
                <p className="font-mono-num mt-1 text-xs font-bold">{versions?.manager || 'Rust Axum 0.8'}</p>
              </div>
              <div className="p-3" style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)' }}>
                <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>OpenCode CLI</p>
                <p className="font-mono-num mt-1 text-xs font-bold">{versions?.opencode || '-'}</p>
              </div>
              <div className="p-3" style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)' }}>
                <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>DeskDive CLI</p>
                <p className="font-mono-num mt-1 text-xs font-bold">{versions?.deskdive || '-'}</p>
              </div>
            </div>
          </CardBody>
        </Card>

        {/* Studio Tema & Preferensi Tampilan */}
        <Card className="xl:col-span-5">
          <CardHeader
            title="Preferensi Tampilan Editorial"
            description="Sinkron dengan tombol Studio Tema di kanan atas AdminShell."
          />
          <CardBody className="space-y-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Mode Warna (WCAG AA)
              </p>
              <SegmentedTabs
                id="sys-theme-mode"
                value={config.mode}
                onChange={(v) => setMode(v as 'light' | 'dark')}
                items={[
                  { key: 'dark', label: 'Mode Gelap' },
                  { key: 'light', label: 'Mode Terang' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Warna Aksen
              </p>
              <SegmentedTabs
                id="sys-theme-accent"
                value={config.accent}
                onChange={(v) => setAccent(v as AccentPreset)}
                items={[
                  { key: 'emerald', label: 'Emerald' },
                  { key: 'cobalt', label: 'Cobalt' },
                  { key: 'copper', label: 'Copper' },
                  { key: 'rose', label: 'Rose' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Orientasi Navigasi
              </p>
              <SegmentedTabs
                id="sys-theme-nav"
                value={config.navOrientation}
                onChange={(v) => setNavOrientation(v as 'vertical' | 'horizontal')}
                items={[
                  { key: 'vertical', label: 'Sidebar Vertikal' },
                  { key: 'horizontal', label: 'Navbar Horizontal' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Sudut Komponen
              </p>
              <SegmentedTabs
                id="sys-theme-radius"
                value={config.radius}
                onChange={(v) => setRadius(v as RadiusPreset)}
                items={[
                  { key: 'sharp', label: 'Tegas' },
                  { key: 'balanced', label: 'Seimbang' },
                  { key: 'soft', label: 'Lembut' },
                ]}
              />
            </div>

            <div
              className="flex items-center gap-2 p-3 text-xs"
              style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-secondary)' }}
            >
              <Palette size={16} style={{ color: 'var(--accent-ink)' }} />
              <span>Tekan <code className="font-mono-num">Ctrl+K</code> kapan saja untuk membuka Command Palette navigasi cepat.</span>
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Audit Izin Berkas Konfigurasi & Kredensial */}
      <Card>
        <CardHeader
          title="Audit Berkas Konfigurasi & Izin Keamanan Lokal"
          description="Memastikan berkas kredensial dan konfigurasi tersimpan dengan hak akses privat pemilik (0600/0700)."
        />
        <CardBody>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {files.map((f) => (
              <div
                key={f.path}
                className="flex items-start justify-between gap-3 p-4"
                style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <FileLock size={18} className="mt-0.5 shrink-0" style={{ color: 'var(--accent-ink)' }} />
                  <div className="min-w-0 space-y-1">
                    <p className="font-mono-num break-all text-xs font-bold">{f.path}</p>
                    <p className="font-mono-num text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                      {f.exists ? `Ukuran: ${formatInt(f.size_bytes)} byte` : 'Belum dibuat'}
                    </p>
                  </div>
                </div>
                <div className="shrink-0">
                  {f.exists ? (
                    <Badge tone={f.mode === '0600' || f.mode === '0700' ? 'success' : 'warning'}>
                      <span className="inline-flex items-center gap-1 font-mono-num">
                        <CheckCircle size={12} />
                        <span>{f.mode}</span>
                      </span>
                    </Badge>
                  ) : (
                    <Badge tone="neutral">
                      <span className="inline-flex items-center gap-1">
                        <WarningCircle size={12} />
                        <span>Kosong</span>
                      </span>
                    </Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
