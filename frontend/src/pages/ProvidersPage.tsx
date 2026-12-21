import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle,
  CloudArrowDown,
  Eye,
  EyeSlash,
  PencilSimple,
  Plus,
  Pulse,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  FormField,
  Modal,
  RadixCheckbox,
  SlideOverDrawer,
  TextInput,
  useToast,
} from '../kit';
import {
  apiGet,
  apiPost,
  combineProviders,
  type CombinedProvider,
  type ManagerState,
  type PresetItem,
  type ProbeResponse,
} from '../api/managerApi';

export function ProvidersPage() {
  const qc = useQueryClient();
  const { notify } = useToast();

  const stateQuery = useQuery({
    queryKey: ['manager-state'],
    queryFn: () => apiGet<ManagerState>('/api/state'),
  });

  const state = stateQuery.data;
  const providers = useMemo(() => combineProviders(state), [state]);

  // Drawer & form state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingMode, setEditingMode] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string>('');
  const [presetNote, setPresetNote] = useState<string>('');

  const [alias, setAlias] = useState('');
  const [name, setName] = useState('');
  const [baseURL, setBaseURL] = useState('');
  const [models, setModels] = useState('');
  const [deskdiveModel, setDeskdiveModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);

  const [saveOpenCode, setSaveOpenCode] = useState(true);
  const [saveDeskDive, setSaveDeskDive] = useState(true);
  const [setOpenCodeDefault, setSetOpenCodeDefault] = useState(false);
  const [setDeskDiveBrain, setSetDeskDiveBrain] = useState(false);

  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetchedFilter, setFetchedFilter] = useState('');
  const [fetchingCatalog, setFetchingCatalog] = useState(false);

  const [probingForm, setProbingForm] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeResponse | null>(null);
  const [saving, setSaving] = useState(false);

  // Per-row test & delete confirmation modal
  const [testingAlias, setTestingAlias] = useState<string | null>(null);
  const [rowProbes, setRowProbes] = useState<Record<string, ProbeResponse>>({});
  const [deleteTarget, setDeleteTarget] = useState<CombinedProvider | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openCreateDrawer = (preset?: PresetItem) => {
    setEditingMode(false);
    setShowKey(false);
    setApiKey('');
    setFetchedModels([]);
    setFetchedFilter('');
    setProbeResult(null);
    setSaveOpenCode(true);
    setSaveDeskDive(true);
    setSetOpenCodeDefault(false);
    setSetDeskDiveBrain(false);

    if (preset) {
      setActivePresetId(preset.id);
      setPresetNote(preset.note);
      setAlias(preset.id === 'custom' ? '' : preset.id);
      setName(preset.id === 'custom' ? '' : preset.label);
      setBaseURL(preset.baseURL);
      setModels(preset.models);
      const list = preset.models.split(',').map((s) => s.trim()).filter(Boolean);
      setDeskdiveModel(list.length > 1 ? list[list.length - 1] : (list[0] || ''));
    } else {
      setActivePresetId('');
      setPresetNote('');
      setAlias('');
      setName('');
      setBaseURL('');
      setModels('');
      setDeskdiveModel('');
    }
    setDrawerOpen(true);
  };

  const openEditDrawer = (p: CombinedProvider) => {
    setEditingMode(true);
    setActivePresetId('');
    setPresetNote('');
    setAlias(p.alias);
    setName(p.name);
    setBaseURL(p.baseURL);
    const list = p.ocModels.length > 0 ? p.ocModels : (p.ddModel ? [p.ddModel] : []);
    setModels(list.join(', '));
    setDeskdiveModel(p.ddModel || list[0] || '');
    setApiKey('');
    setShowKey(false);
    setSaveOpenCode(p.inOC);
    setSaveDeskDive(p.inDD);
    setSetOpenCodeDefault(p.isOcDefault);
    setSetDeskDiveBrain(p.isBrain);
    setFetchedModels([]);
    setProbeResult(null);
    setDrawerOpen(true);
  };

  const applyPresetInDrawer = (p: PresetItem) => {
    setActivePresetId(p.id);
    setPresetNote(p.note);
    if (!editingMode) {
      setAlias(p.id === 'custom' ? '' : p.id);
      setName(p.id === 'custom' ? '' : p.label);
    }
    setBaseURL(p.baseURL);
    setModels(p.models);
    const list = p.models.split(',').map((s) => s.trim()).filter(Boolean);
    setDeskdiveModel(list.length > 1 ? list[list.length - 1] : (list[0] || ''));
    setFetchedModels([]);
  };

  const handleFetchModels = async (verifyChat = false) => {
    if (!baseURL.trim()) {
      notify('Isi Base URL terlebih dahulu sebelum memuat daftar model.');
      return;
    }
    setFetchingCatalog(true);
    try {
      const res = await apiPost<{
        ok: boolean;
        models?: string[];
        total?: number;
        filteredNonChat?: number;
        failedProbe?: number;
        message?: string;
      }>('/api/fetch-models', {
        alias: alias.trim(),
        baseURL: baseURL.trim(),
        apiKey: apiKey.trim(),
        verifyChat,
      });
      setFetchedModels(res.models ?? []);
      setFetchedFilter('');
      if (verifyChat && (res.models?.length ?? 0) > 0) {
        setModels((res.models ?? []).join(', '));
        if (!deskdiveModel.trim()) setDeskdiveModel(res.models![0]);
      }
      const extra = [
        res.filteredNonChat ? `${res.filteredNonChat} non-chat disaring` : '',
        res.failedProbe ? `${res.failedProbe} error dibuang` : '',
      ]
        .filter(Boolean)
        .join(', ');
      notify(
        `Berhasil memuat ${res.total ?? 0} model chat${extra ? ` (${extra})` : ''}.`
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memuat daftar model');
    } finally {
      setFetchingCatalog(false);
    }
  };

  const handleTestDrawer = async () => {
    const parsedModels = models.split(',').map((s) => s.trim()).filter(Boolean);
    const targetModel = deskdiveModel.trim() || parsedModels[0] || '';
    if (!baseURL.trim() || !targetModel) {
      notify('Isi Base URL dan minimal satu ID model untuk menguji koneksi.');
      return;
    }
    setProbingForm(true);
    setProbeResult(null);
    try {
      const res = await apiPost<ProbeResponse>(
        '/api/test',
        {
          alias: alias.trim(),
          baseURL: baseURL.trim(),
          model: targetModel,
          apiKey: apiKey.trim(),
        },
        true
      );
      setProbeResult(res);
      if (res.ok) notify(`Koneksi berhasil (${res.latency_ms} ms)`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Uji koneksi gagal');
    } finally {
      setProbingForm(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>('/api/provider/save', {
        alias: alias.trim(),
        name: name.trim(),
        baseURL: baseURL.trim(),
        models: models.trim(),
        deskdiveModel: deskdiveModel.trim(),
        apiKey: apiKey.trim(),
        saveOpenCode,
        saveDeskDive,
        setOpenCodeDefault,
        setDeskDiveBrain,
      });
      qc.setQueryData(['manager-state'], res.state);
      void qc.invalidateQueries({ queryKey: ['manager-catalog'] });
      setApiKey('');
      setShowKey(false);
      setDrawerOpen(false);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan provider');
    } finally {
      setSaving(false);
    }
  };

  const handleTestRow = async (p: CombinedProvider) => {
    const model = p.ddModel || p.ocModels[0] || '';
    if (!model) {
      notify('Provider ini belum memiliki ID model.');
      return;
    }
    setTestingAlias(p.alias);
    try {
      const res = await apiPost<ProbeResponse>(
        '/api/test',
        { alias: p.alias, baseURL: p.baseURL, model },
        true
      );
      setRowProbes((prev) => ({ ...prev, [p.alias]: res }));
      notify(res.ok ? `[${p.alias}] ${res.message}` : `[${p.alias}] Gagal HTTP ${res.http_status}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menguji provider');
    } finally {
      setTestingAlias(null);
    }
  };

  const handleSetBrain = async (aliasName: string) => {
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/deskdive/route-brain',
        { alias: aliasName }
      );
      qc.setQueryData(['manager-state'], res.state);
      void qc.invalidateQueries({ queryKey: ['manager-catalog'] });
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengarahkan Brain DeskDive');
    }
  };

  const handleSetOcDefault = async (fullModel: string) => {
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/opencode/default-model',
        { model: fullModel }
      );
      qc.setQueryData(['manager-state'], res.state);
      void qc.invalidateQueries({ queryKey: ['manager-catalog'] });
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengubah default OpenCode');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>('/api/provider/delete', {
        alias: deleteTarget.alias,
        target: 'both',
        removeCredential: true,
      });
      qc.setQueryData(['manager-state'], res.state);
      void qc.invalidateQueries({ queryKey: ['manager-catalog'] });
      setDeleteTarget(null);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus provider');
    } finally {
      setDeleting(false);
    }
  };

  const columns: ColumnDef<CombinedProvider, unknown>[] = useMemo(
    () => [
      {
        accessorKey: 'alias',
        header: 'Provider',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-num text-xs font-bold" style={{ color: 'var(--accent-ink)' }}>
                  {p.alias}
                </span>
                {p.name !== p.alias && (
                  <span className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    {p.name}
                  </span>
                )}
              </div>
              <p className="font-mono-num text-[11px] break-all" style={{ color: 'var(--ink-secondary)' }}>
                {p.baseURL || '-'}
              </p>
            </div>
          );
        },
      },
      {
        id: 'targets',
        header: 'Integrasi & Rute',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex flex-wrap gap-1.5">
              {p.inOC && <Badge tone="neutral">OpenCode</Badge>}
              {p.inDD && <Badge tone="neutral">DeskDive</Badge>}
              {p.isOcDefault && <Badge tone="accent">Default OC</Badge>}
              {p.isBrain && <Badge tone="success">Brain Aktif</Badge>}
            </div>
          );
        },
      },
      {
        id: 'models',
        header: 'Model Terdaftar',
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="font-mono-num space-y-1 text-xs">
              {p.ocModels.length > 0 && (
                <div>
                  <span style={{ color: 'var(--ink-secondary)' }}>OC: </span>
                  <span>{p.ocModels.join(', ')}</span>
                </div>
              )}
              {p.ddModel && (
                <div>
                  <span style={{ color: 'var(--ink-secondary)' }}>DD: </span>
                  <span>{p.ddModel}</span>
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'credential',
        header: 'Kredensial & Probe',
        cell: ({ row }) => {
          const p = row.original;
          const probe = rowProbes[p.alias];
          return (
            <div className="space-y-1 text-xs">
              {p.keyInfo ? (
                <span className="font-mono-num block" style={{ color: 'var(--ink-primary)' }}>
                  {p.keyInfo}
                </span>
              ) : (
                <Badge tone="danger">Key belum ada</Badge>
              )}
              {probe && (
                <Badge tone={probe.ok ? 'success' : 'danger'}>
                  {probe.ok ? `HTTP ${probe.http_status} (${probe.latency_ms} ms)` : `Gagal HTTP ${probe.http_status || 'ERR'}`}
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: 'Aksi',
        cell: ({ row }) => {
          const p = row.original;
          const firstOcModel = p.ocModels[0] ? `${p.alias}/${p.ocModels[0]}` : '';
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => openEditDrawer(p)}>
                <PencilSimple size={14} />
                <span>Edit</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={testingAlias === p.alias}
                onClick={() => handleTestRow(p)}
              >
                <Pulse size={14} />
                <span>Uji</span>
              </Button>
              {p.inDD && !p.isBrain && (
                <Button variant="outline" size="sm" onClick={() => handleSetBrain(p.alias)}>
                  <span>Set Brain</span>
                </Button>
              )}
              {p.inOC && firstOcModel && !p.isOcDefault && (
                <Button variant="outline" size="sm" onClick={() => handleSetOcDefault(firstOcModel)}>
                  <span>Set OC</span>
                </Button>
              )}
              <Button variant="danger" size="sm" onClick={() => setDeleteTarget(p)}>
                <Trash size={14} />
                <span>Hapus</span>
              </Button>
            </div>
          );
        },
      },
    ],
    [rowProbes, testingAlias]
  );

  const visibleFetchedModels = useMemo(() => {
    const q = fetchedFilter.trim().toLowerCase();
    if (!q) return fetchedModels;
    return fetchedModels.filter((m) => m.toLowerCase().includes(q));
  }, [fetchedFilter, fetchedModels]);

  return (
    <div className="space-y-6">
      {/* Baris Preset Cepat */}
      <Card>
        <CardHeader
          title="Tambah Cepat dari Preset OpenAI-Compatible"
          description="Pilih gateway yang menyediakan kuota gratis atau kredit uji coba untuk langsung membuka formulir konfigurasi."
          action={
            <Button onClick={() => openCreateDrawer()}>
              <Plus size={16} />
              <span>Tambah Provider Baru</span>
            </Button>
          }
        />
        <CardBody>
          <div className="flex flex-wrap gap-2">
            {(state?.presets ?? []).map((p) => (
              <Button key={p.id} variant="secondary" size="sm" onClick={() => openCreateDrawer(p)}>
                <span>{p.label}</span>
              </Button>
            ))}
          </div>
        </CardBody>
      </Card>

      {/* Tabel Utama Provider Terdaftar */}
      <Card>
        <CardHeader
          title={`Daftar Provider API Terdaftar (${providers.length})`}
          description="Seluruh kredensial disimpan dengan izin 0600 di ~/.config/deskdive/env dan disinkronkan ke OpenCode."
        />
        <CardBody>
          <DataTable
            columns={columns}
            data={providers}
            loading={stateQuery.isLoading}
            embedded
            emptyTitle="Belum Ada Provider Kustom"
            emptyDescription="Tambahkan API key Z.ai, OpenRouter, NVIDIA NIM, Groq, atau GitHub Models untuk mulai memakai model eksternal."
            emptyAction={
              <Button onClick={() => openCreateDrawer()}>
                <Plus size={16} />
                <span>Daftarkan Provider Pertama</span>
              </Button>
            }
          />
        </CardBody>
      </Card>

      {/* SlideOverDrawer Tambah / Edit Provider */}
      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingMode ? `Edit Provider: ${alias}` : 'Daftarkan Provider API'}
        subtitle="Konfigurasi endpoint OpenAI-compatible untuk OpenCode dan DeskDive sekaligus."
      >
        <form onSubmit={handleSave} className="space-y-4">
          {!editingMode && (state?.presets?.length ?? 0) > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Template Preset
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(state?.presets ?? []).map((p) => (
                  <Button
                    key={p.id}
                    type="button"
                    size="sm"
                    variant={activePresetId === p.id ? 'primary' : 'secondary'}
                    onClick={() => applyPresetInDrawer(p)}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
              {presetNote && (
                <p
                  className="p-3 text-xs"
                  style={{
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  {presetNote}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField id="prov-alias" label="Alias Provider (unik)">
              <TextInput
                id="prov-alias"
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                placeholder="Mis. openrouter, groq"
                required
                readOnly={editingMode}
              />
            </FormField>
            <FormField id="prov-name" label="Nama Tampilan">
              <TextInput
                id="prov-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Mis. OpenRouter Free"
              />
            </FormField>
          </div>

          <FormField id="prov-url" label="Base URL Endpoint">
            <TextInput
              id="prov-url"
              type="url"
              value={baseURL}
              onChange={(e) => setBaseURL(e.target.value)}
              placeholder="https://openrouter.ai/api/v1"
              required
            />
          </FormField>

          <FormField
            id="prov-models"
            label="Daftar ID Model OpenCode (pisahkan koma)"
            hint="Model audio/STT/TTS/guard disaring otomatis. Gunakan Muat & Uji Aktif untuk mengambil hanya model yang lolos HTTP 200."
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <TextInput
                id="prov-models"
                value={models}
                onChange={(e) => setModels(e.target.value)}
                placeholder="glm-4.5-flash, glm-4.6v-flash"
                required
                className="flex-1"
              />
              <Button
                type="button"
                variant="secondary"
                loading={fetchingCatalog}
                onClick={() => handleFetchModels(false)}
              >
                <CloudArrowDown size={16} />
                <span>Muat Model</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                loading={fetchingCatalog}
                onClick={() => handleFetchModels(true)}
                title="Uji setiap model ke /chat/completions dan isi hanya yang merespons HTTP 200"
              >
                <CheckCircle size={16} />
                <span>Muat &amp; Uji Aktif</span>
              </Button>
            </div>
          </FormField>

          {fetchedModels.length > 0 && (
            <div
              className="space-y-2.5 p-3"
              style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
            >
              <TextInput
                value={fetchedFilter}
                onChange={(e) => setFetchedFilter(e.target.value)}
                placeholder={`Saring dari ${fetchedModels.length} model yang dimuat...`}
              />
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pt-1">
                {visibleFetchedModels.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      const cur = models.split(',').map((s) => s.trim()).filter(Boolean);
                      if (!cur.includes(id)) cur.push(id);
                      setModels(cur.join(', '));
                      if (!deskdiveModel.trim()) setDeskdiveModel(id);
                    }}
                    className="font-mono-num min-h-9 px-2.5 py-1 text-xs transition-colors"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    + {id}
                  </button>
                ))}
              </div>
            </div>
          )}

          <FormField
            id="prov-dd-model"
            label="ID Model Khusus Brain DeskDive"
            hint="Pilih model vision (mis. glm-4.6v-flash) bila provider ini dipakai mengontrol layar."
          >
            <TextInput
              id="prov-dd-model"
              value={deskdiveModel}
              onChange={(e) => setDeskdiveModel(e.target.value)}
              placeholder="Kosongkan untuk memakai model pertama"
            />
          </FormField>

          <FormField
            id="prov-key"
            label="API Key"
            hint={
              editingMode
                ? 'Kosongkan bila tidak ingin mengganti API key yang sudah tersimpan.'
                : 'Disimpan dengan izin 0600 dan tidak pernah dikirim balik ke browser.'
            }
          >
            <div className="flex gap-2">
              <TextInput
                id="prov-key"
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={editingMode ? 'Biarkan kosong untuk memakai key lama' : 'Tempel API key di sini'}
                className="flex-1"
              />
              <Button type="button" variant="secondary" onClick={() => setShowKey((s) => !s)}>
                {showKey ? <EyeSlash size={16} /> : <Eye size={16} />}
                <span>{showKey ? 'Sembunyi' : 'Lihat'}</span>
              </Button>
            </div>
          </FormField>

          <div
            className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2"
            style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
          >
            <RadixCheckbox
              id="chk-oc"
              checked={saveOpenCode}
              onCheckedChange={setSaveOpenCode}
              label="Simpan ke OpenCode"
            />
            <RadixCheckbox
              id="chk-dd"
              checked={saveDeskDive}
              onCheckedChange={setSaveDeskDive}
              label="Simpan ke DeskDive"
            />
            <RadixCheckbox
              id="chk-oc-def"
              checked={setOpenCodeDefault}
              onCheckedChange={setSetOpenCodeDefault}
              label="Jadikan default OpenCode"
            />
            <RadixCheckbox
              id="chk-dd-brain"
              checked={setDeskDiveBrain}
              onCheckedChange={setSetDeskDiveBrain}
              label="Jadikan Brain DeskDive"
            />
          </div>

          {probeResult && (
            <div
              className="space-y-1.5 p-3.5 text-xs"
              style={{
                borderRadius: 'var(--radius-md)',
                backgroundColor: probeResult.ok ? 'var(--status-ok-soft)' : 'var(--status-danger-soft)',
                color: 'var(--ink-primary)',
              }}
            >
              <div className="font-mono-num flex items-center gap-2 font-bold">
                {probeResult.ok ? (
                  <CheckCircle size={16} style={{ color: 'var(--status-ok)' }} />
                ) : (
                  <WarningCircle size={16} style={{ color: 'var(--status-danger)' }} />
                )}
                <span>{probeResult.message}</span>
              </div>
              {probeResult.reply && (
                <p className="font-mono-num break-words">Balasan: {probeResult.reply}</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setDrawerOpen(false)}>
              Batal
            </Button>
            <Button
              type="button"
              variant="secondary"
              loading={probingForm}
              onClick={handleTestDrawer}
            >
              <Pulse size={16} />
              <span>Uji Koneksi</span>
            </Button>
            <Button type="submit" loading={saving}>
              <span>Simpan Provider</span>
            </Button>
          </div>
        </form>
      </SlideOverDrawer>

      {/* Modal Konfirmasi Hapus */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Hapus Provider ${deleteTarget?.alias ?? ''}?`}
        subtitle="Provider beserta API key tersimpannya akan dihapus dari OpenCode dan DeskDive."
      >
        <div className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
            Jika provider ini sedang menjadi model default OpenCode, rute default akan dikembalikan otomatis ke{' '}
            <code className="font-mono-num">opencode/deepseek-v4.1-flash-free</code>.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Batal
            </Button>
            <Button variant="danger" loading={deleting} onClick={confirmDelete}>
              <Trash size={16} />
              <span>Ya, Hapus Permanen</span>
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
