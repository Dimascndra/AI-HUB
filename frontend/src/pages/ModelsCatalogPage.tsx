import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowsClockwise,
  Broom,
  CheckCircle,
  Desktop,
  DownloadSimple,
  Eye,
  Flask,
  MagnifyingGlass,
  TerminalWindow,
  Trash,
} from '@phosphor-icons/react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  SegmentedTabs,
  TextInput,
  exportRowsToCsv,
  exportRowsToXlsx,
  useToast,
} from '../kit';
import {
  apiGet,
  apiPost,
  formatInt,
  formatUsd,
  type CatalogModel,
  type ManagerState,
} from '../api/managerApi';

interface ModelsCatalogPageProps {
  onOpenPlayground: (provider: string, model: string) => void;
}

export function ModelsCatalogPage({ onOpenPlayground }: ModelsCatalogPageProps) {
  const [tab, setTab] = useState<'all' | 'free' | 'custom' | 'vision' | 'active'>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pruningAll, setPruningAll] = useState(false);
  const qc = useQueryClient();
  const { notify } = useToast();

  const catalogQuery = useQuery({
    queryKey: ['manager-catalog'],
    queryFn: () => apiGet<{ ok: boolean; models: CatalogModel[] }>('/api/catalog'),
  });

  const allModels = catalogQuery.data?.models ?? [];

  const counts = useMemo(() => {
    return {
      all: allModels.length,
      free: allModels.filter((m) => m.source === 'opencode_free').length,
      custom: allModels.filter((m) => m.source === 'custom_provider' || m.source === 'deskdive_only').length,
      vision: allModels.filter((m) => m.modality === 'vision').length,
      active: allModels.filter((m) => m.isOpenCodeDefault || m.isDeskDiveBrain || m.steps > 0).length,
    };
  }, [allModels]);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allModels.filter((m) => {
      if (tab === 'free' && m.source !== 'opencode_free') return false;
      if (tab === 'custom' && m.source !== 'custom_provider' && m.source !== 'deskdive_only') return false;
      if (tab === 'vision' && m.modality !== 'vision') return false;
      if (tab === 'active' && !m.isOpenCodeDefault && !m.isDeskDiveBrain && m.steps === 0) return false;
      if (q && !m.id.toLowerCase().includes(q) && !m.provider.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allModels, search, tab]);

  const useInOpenCode = async (fullId: string) => {
    setBusyId(`oc:${fullId}`);
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/opencode/default-model',
        { model: fullId }
      );
      qc.setQueryData(['manager-state'], res.state);
      await catalogQuery.refetch();
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memilih model OpenCode');
    } finally {
      setBusyId(null);
    }
  };

  const useInDeskDive = async (m: CatalogModel) => {
    setBusyId(`dd:${m.id}`);
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/deskdive/use-model',
        { alias: m.provider, model: m.model }
      );
      qc.setQueryData(['manager-state'], res.state);
      await catalogQuery.refetch();
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengarahkan Brain DeskDive');
    } finally {
      setBusyId(null);
    }
  };

  const handlePruneAllBroken = async () => {
    setPruningAll(true);
    try {
      const res = await apiPost<{
        message: string;
        removedCount: number;
        state: ManagerState;
      }>('/api/models/prune', { alias: 'all' });
      qc.setQueryData(['manager-state'], res.state);
      await catalogQuery.refetch();
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memverifikasi dan membersihkan model');
    } finally {
      setPruningAll(false);
    }
  };

  const handleRemoveCatalogModel = async (m: CatalogModel) => {
    setBusyId(`rm:${m.id}`);
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/models/remove',
        { provider: m.provider, model: m.model }
      );
      qc.setQueryData(['manager-state'], res.state);
      await catalogQuery.refetch();
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus model');
    } finally {
      setBusyId(null);
    }
  };

  const exportCatalog = (kind: 'xlsx' | 'csv') => {
    if (filteredModels.length === 0) {
      notify('Tidak ada baris model untuk diekspor.');
      return;
    }
    const rows = filteredModels.map((m) => ({
      ID_Lengkap: m.id,
      Provider: m.provider,
      Model: m.model,
      Sumber: m.source,
      Modalitas: m.modality,
      Default_OpenCode: m.isOpenCodeDefault ? 'Ya' : 'Tidak',
      Brain_DeskDive: m.isDeskDiveBrain ? 'Ya' : 'Tidak',
      Langkah_Terpakai: m.steps,
      Token_Terpakai: m.tokens,
      Biaya_USD: m.cost,
    }));
    if (kind === 'xlsx') exportRowsToXlsx('katalog-model-ai.xlsx', 'Model AI', rows);
    else exportRowsToCsv('katalog-model-ai.csv', rows);
    notify(`Katalog model diekspor ke .${kind}`);
  };

  const columns: ColumnDef<CatalogModel, unknown>[] = useMemo(
    () => [
      {
        accessorKey: 'id',
        header: 'ID Model & Provider',
        cell: ({ row }) => {
          const m = row.original;
          return (
            <div className="space-y-1">
              <span className="font-mono-num text-xs font-bold block" style={{ color: 'var(--ink-primary)' }}>
                {m.id}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={m.source === 'opencode_free' ? 'success' : 'neutral'}>
                  {m.source === 'opencode_free'
                    ? 'Gratis Bawaan OC'
                    : m.source === 'custom_provider'
                      ? `Provider: ${m.provider}`
                      : m.source === 'deskdive_only'
                        ? 'Khusus DeskDive'
                        : m.provider}
                </Badge>
                <Badge tone={m.modality === 'vision' ? 'accent' : 'neutral'}>
                  {m.modality === 'vision' ? 'Vision / Multimodal' : 'Teks / Coding'}
                </Badge>
              </div>
            </div>
          );
        },
      },
      {
        id: 'status',
        header: 'Status Rute',
        cell: ({ row }) => {
          const m = row.original;
          if (!m.isOpenCodeDefault && !m.isDeskDiveBrain && !m.isDeskDiveAssigned) {
            return (
              <span className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                Tersedia
              </span>
            );
          }
          return (
            <div className="flex flex-wrap gap-1.5">
              {m.isOpenCodeDefault && (
                <Badge tone="accent">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle size={12} />
                    <span>Default OC</span>
                  </span>
                </Badge>
              )}
              {m.isDeskDiveBrain && (
                <Badge tone="success">
                  <span className="inline-flex items-center gap-1">
                    <Eye size={12} />
                    <span>Brain DeskDive</span>
                  </span>
                </Badge>
              )}
              {!m.isDeskDiveBrain && m.isDeskDiveAssigned && (
                <Badge tone="neutral">Terdaftar di DD</Badge>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'tokens',
        header: 'Pemakaian Tercatat',
        cell: ({ row }) => {
          const m = row.original;
          if (m.steps === 0 && m.tokens === 0) {
            return (
              <span className="font-mono-num text-xs" style={{ color: 'var(--ink-secondary)' }}>
                0 langkah
              </span>
            );
          }
          return (
            <div className="font-mono-num space-y-0.5 text-xs">
              <div className="font-semibold">{formatInt(m.tokens)} token</div>
              <div style={{ color: 'var(--ink-secondary)' }}>
                {formatInt(m.steps)} langkah | {formatUsd(m.cost)}
              </div>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: 'Aksi Rute Cepat',
        cell: ({ row }) => {
          const m = row.original;
          const canSetDd = m.source === 'custom_provider' || m.source === 'deskdive_only';
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              {m.inOpenCode && !m.isOpenCodeDefault && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busyId === `oc:${m.id}`}
                  onClick={() => useInOpenCode(m.id)}
                >
                  <TerminalWindow size={14} />
                  <span>Pakai di OC</span>
                </Button>
              )}
              {canSetDd && !m.isDeskDiveBrain && (
                <Button
                  variant="outline"
                  size="sm"
                  loading={busyId === `dd:${m.id}`}
                  onClick={() => useInDeskDive(m)}
                >
                  <Desktop size={14} />
                  <span>Set Brain DD</span>
                </Button>
              )}
              {canSetDd && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenPlayground(m.provider, m.model)}
                >
                  <Flask size={14} />
                  <span>Uji</span>
                </Button>
              )}
              {m.source !== 'opencode_free' && (
                <Button
                  variant="danger"
                  size="sm"
                  loading={busyId === `rm:${m.id}`}
                  onClick={() => handleRemoveCatalogModel(m)}
                  title="Hapus model ini dari daftar aktif"
                >
                  <Trash size={14} />
                  <span>Hapus</span>
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [busyId]
  );

  return (
    <div className="space-y-6">
      {/* Ringkasan Katalog */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <CardBody className="p-4">
            <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
              Total Model Terindeks
            </p>
            <p className="font-mono-num mt-1 text-2xl font-bold">{formatInt(counts.all)}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
              Model Gratis Bawaan OC
            </p>
            <p className="font-mono-num mt-1 text-2xl font-bold">{formatInt(counts.free)}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
              Model Provider Kustom
            </p>
            <p className="font-mono-num mt-1 text-2xl font-bold">{formatInt(counts.custom)}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
              Mendukung Vision / Layar
            </p>
            <p className="font-mono-num mt-1 text-2xl font-bold">{formatInt(counts.vision)}</p>
          </CardBody>
        </Card>
      </div>

      {/* Filter, Pencarian & Tabel Katalog */}
      <Card>
        <CardHeader
          title="Katalog Model AI (OpenCode & DeskDive)"
          description="Seluruh model yang terbaca nyata dari opencode models dan konfigurasi provider DeskDive."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                loading={pruningAll}
                onClick={handlePruneAllBroken}
                title="Uji seluruh model terdaftar secara paralel dan hapus yang non-chat atau error"
              >
                <Broom size={15} />
                <span>Bersihkan Model Error</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => catalogQuery.refetch()}>
                <ArrowsClockwise size={15} />
                <span>Segarkan</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => exportCatalog('xlsx')}>
                <DownloadSimple size={15} />
                <span>XLSX</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => exportCatalog('csv')}>
                <span>CSV</span>
              </Button>
            </div>
          }
        />
        <CardBody className="space-y-4">
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <SegmentedTabs
              id="models-catalog-tabs"
              value={tab}
              onChange={(v) => setTab(v as typeof tab)}
              items={[
                { key: 'all', label: `Semua (${counts.all})` },
                { key: 'free', label: `Gratis OC (${counts.free})` },
                { key: 'custom', label: `Kustom (${counts.custom})` },
                { key: 'vision', label: `Vision (${counts.vision})` },
                { key: 'active', label: `Aktif / Terpakai (${counts.active})` },
              ]}
            />

            <div className="relative w-full lg:w-72">
              <MagnifyingGlass
                size={16}
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
                style={{ color: 'var(--ink-secondary)' }}
              />
              <TextInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama model atau provider..."
                className="pl-9"
              />
            </div>
          </div>

          <DataTable
            columns={columns}
            data={filteredModels}
            loading={catalogQuery.isLoading}
            embedded
            emptyTitle="Tidak Ada Model yang Cocok"
            emptyDescription="Ubah filter kategori atau hapus kata kunci pencarian untuk melihat seluruh model."
            emptyAction={
              search ? (
                <Button variant="secondary" size="sm" onClick={() => setSearch('')}>
                  Reset Pencarian
                </Button>
              ) : undefined
            }
          />
        </CardBody>
      </Card>
    </div>
  );
}
