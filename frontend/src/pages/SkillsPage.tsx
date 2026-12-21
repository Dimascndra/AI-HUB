import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowsClockwise,
  BookOpenText,
  Brain,
  CheckCircle,
  CloudArrowDown,
  Copy,
  Desktop,
  DownloadSimple,
  GitBranch,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  Prohibit,
  Question,
  Trash,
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
  RadixSelect,
  SegmentedTabs,
  SlideOverDrawer,
  Switch,
  TextInput,
  TextareaInput,
  exportRowsToCsv,
  exportRowsToXlsx,
  useToast,
} from '../kit';
import {
  apiGet,
  apiPost,
  formatInt,
  type DeskDiveMemoryState,
  type SkillDetailPayload,
  type SkillItem,
  type SkillsPayload,
} from '../api/managerApi';

const NEW_SKILL_TEMPLATE = `---
name: contoh-skill-kustom
description: Jelaskan kapan agen harus memuat dan mengikuti instruksi skill ini.
---

# Judul Skill

Tuliskan langkah kerja, aturan, atau perintah spesifik yang harus dijalankan oleh OpenCode di sini.
`;

function sourceLabel(s: SkillItem): string {
  if (s.source === 'agy_user') return 'AGY User';
  if (s.source === 'agy_builtin') return 'AGY Builtin';
  if (s.source === 'agy_plugin') return s.plugin ? `Plugin: ${s.plugin}` : 'AGY Plugin';
  if (s.source === 'deskdive_official') return 'DeskDive Resmi';
  if (s.source === 'github_import') return 'GitHub cURL';
  return 'Kustom OpenCode';
}

export function SkillsPage() {
  const qc = useQueryClient();
  const { notify } = useToast();

  const [section, setSection] = useState<'opencode' | 'deskdive'>('opencode');
  const [sourceTab, setSourceTab] = useState<'all' | 'user' | 'builtin' | 'plugin' | 'custom' | 'restricted'>('all');
  const [search, setSearch] = useState('');

  // Sync state
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [overwriteSync, setOverwriteSync] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Create / Edit SKILL.md Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isNewSkill, setIsNewSkill] = useState(false);
  const [skillId, setSkillId] = useState('');
  const [skillContent, setSkillContent] = useState('');
  const [skillFiles, setSkillFiles] = useState<string[]>([]);
  const [alsoSaveToAgy, setAlsoSaveToAgy] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [savingSkill, setSavingSkill] = useState(false);

  // GitHub cURL importer state inside Buat Skill Baru drawer
  const [githubUrl, setGithubUrl] = useState('');
  const [curlingPreview, setCurlingPreview] = useState(false);
  const [importingRepo, setImportingRepo] = useState(false);
  const [lastCurlCommand, setLastCurlCommand] = useState('');

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<SkillItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Row & memory busy flags
  const [busyPermId, setBusyPermId] = useState<string | null>(null);
  const [busyExportId, setBusyExportId] = useState<string | null>(null);
  const [newMemoryEntry, setNewMemoryEntry] = useState('');
  const [busyMemory, setBusyMemory] = useState(false);

  const skillsQuery = useQuery({
    queryKey: ['manager-skills'],
    queryFn: () => apiGet<SkillsPayload>('/api/skills'),
  });

  const skills = skillsQuery.data?.skills ?? [];
  const ddMemory = skillsQuery.data?.deskdiveMemory;

  const stats = useMemo(() => {
    return {
      total: skills.length,
      user: skills.filter((s) => s.source === 'agy_user').length,
      builtin: skills.filter((s) => s.source === 'agy_builtin').length,
      plugin: skills.filter((s) => s.source === 'agy_plugin').length,
      custom: skills.filter(
        (s) =>
          s.source === 'custom' ||
          s.source === 'deskdive_official' ||
          s.source === 'github_import'
      ).length,
      allowed: skills.filter((s) => s.permission === 'allow').length,
      restricted: skills.filter((s) => s.permission !== 'allow').length,
    };
  }, [skills]);

  const filteredSkills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return skills.filter((s) => {
      if (sourceTab === 'user' && s.source !== 'agy_user') return false;
      if (sourceTab === 'builtin' && s.source !== 'agy_builtin') return false;
      if (sourceTab === 'plugin' && s.source !== 'agy_plugin') return false;
      if (
        sourceTab === 'custom' &&
        s.source !== 'custom' &&
        s.source !== 'deskdive_official' &&
        s.source !== 'github_import'
      )
        return false;
      if (sourceTab === 'restricted' && s.permission === 'allow') return false;
      if (
        q &&
        !s.id.toLowerCase().includes(q) &&
        !s.name.toLowerCase().includes(q) &&
        !s.description.toLowerCase().includes(q) &&
        !(s.plugin && s.plugin.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [skills, sourceTab, search]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await apiPost<{ message: string; data: SkillsPayload }>(
        '/api/skills/sync',
        { overwriteExisting: overwriteSync }
      );
      qc.setQueryData(['manager-skills'], res.data);
      setSyncModalOpen(false);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyinkronkan skill AGY');
    } finally {
      setSyncing(false);
    }
  };

  const openNewSkillDrawer = () => {
    setIsNewSkill(true);
    setSkillId('');
    setSkillContent(NEW_SKILL_TEMPLATE);
    setSkillFiles(['SKILL.md']);
    setAlsoSaveToAgy(true);
    setGithubUrl('');
    setLastCurlCommand('');
    setDrawerOpen(true);
  };

  const handleCurlToEditor = async () => {
    if (!githubUrl.trim()) {
      notify('Tempel URL repo GitHub atau tautan SKILL.md terlebih dahulu.');
      return;
    }
    setCurlingPreview(true);
    try {
      const res = await apiPost<{
        suggestedId: string;
        content: string;
        curlCommand?: string;
        message: string;
      }>('/api/skills/import-url', {
        url: githubUrl.trim(),
        skillId: skillId.trim() || undefined,
        previewOnly: true,
      });
      if (!skillId.trim() || skillId.trim() === 'contoh-skill-kustom') {
        setSkillId(res.suggestedId);
      }
      setSkillContent(res.content);
      setLastCurlCommand(res.curlCommand || '');
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal cURL SKILL.md dari GitHub');
    } finally {
      setCurlingPreview(false);
    }
  };

  const handleDirectRepoImport = async () => {
    if (!githubUrl.trim()) {
      notify('Tempel URL repo GitHub atau tautan SKILL.md terlebih dahulu.');
      return;
    }
    setImportingRepo(true);
    try {
      const res = await apiPost<{
        message: string;
        curlCommand?: string;
        data: SkillsPayload;
      }>('/api/skills/import-url', {
        url: githubUrl.trim(),
        skillId: skillId.trim() || undefined,
        previewOnly: false,
        alsoSaveToAgy,
        overwrite: true,
      });
      qc.setQueryData(['manager-skills'], res.data);
      setLastCurlCommand(res.curlCommand || '');
      setDrawerOpen(false);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengimpor repo skill dari GitHub');
    } finally {
      setImportingRepo(false);
    }
  };

  const openEditSkillDrawer = async (item: SkillItem) => {
    setIsNewSkill(false);
    setSkillId(item.id);
    setSkillContent('');
    setSkillFiles([]);
    setAlsoSaveToAgy(false);
    setDrawerOpen(true);
    setLoadingDetail(true);
    try {
      const detail = await apiGet<SkillDetailPayload>(
        `/api/skills/detail?id=${encodeURIComponent(item.id)}`
      );
      setSkillContent(detail.content);
      setSkillFiles(detail.files);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membaca isi SKILL.md');
      setDrawerOpen(false);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSaveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSkill(true);
    try {
      const res = await apiPost<{ message: string; data: SkillsPayload }>(
        '/api/skills/save',
        {
          id: skillId.trim(),
          content: skillContent,
          alsoSaveToAgy,
        }
      );
      qc.setQueryData(['manager-skills'], res.data);
      setDrawerOpen(false);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan skill');
    } finally {
      setSavingSkill(false);
    }
  };

  const updatePermissions = async (ids: string[], effect: string, clearSelection?: () => void) => {
    if (ids.length === 0) return;
    setBusyPermId(ids.length === 1 ? ids[0] : 'bulk');
    try {
      const res = await apiPost<{ message: string; data: SkillsPayload }>(
        '/api/skills/permission',
        { ids, effect }
      );
      qc.setQueryData(['manager-skills'], res.data);
      if (clearSelection) clearSelection();
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memperbarui izin skill');
    } finally {
      setBusyPermId(null);
    }
  };

  const exportToDeskDiveMemory = async (item: SkillItem) => {
    setBusyExportId(item.id);
    try {
      const res = await apiPost<{ message: string; deskdiveMemory: DeskDiveMemoryState }>(
        '/api/deskdive/memory',
        { action: 'export_skill', skillId: item.id }
      );
      qc.setQueryData<SkillsPayload | undefined>(['manager-skills'], (old) =>
        old ? { ...old, deskdiveMemory: res.deskdiveMemory } : old
      );
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengirim intisari ke DeskDive');
    } finally {
      setBusyExportId(null);
    }
  };

  const confirmDeleteSkill = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiPost<{ message: string; data: SkillsPayload }>(
        '/api/skills/delete',
        { id: deleteTarget.id, denyIfInAgents: true }
      );
      qc.setQueryData(['manager-skills'], res.data);
      setDeleteTarget(null);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus skill');
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleMemory = async (enabled: boolean) => {
    setBusyMemory(true);
    try {
      const res = await apiPost<{ message: string; deskdiveMemory: DeskDiveMemoryState }>(
        '/api/deskdive/memory',
        { action: 'toggle', enabled }
      );
      qc.setQueryData<SkillsPayload | undefined>(['manager-skills'], (old) =>
        old ? { ...old, deskdiveMemory: res.deskdiveMemory } : old
      );
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengubah status memori DeskDive');
    } finally {
      setBusyMemory(false);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemoryEntry.trim()) return;
    setBusyMemory(true);
    try {
      const res = await apiPost<{ message: string; deskdiveMemory: DeskDiveMemoryState }>(
        '/api/deskdive/memory',
        { action: 'add', entry: newMemoryEntry.trim() }
      );
      qc.setQueryData<SkillsPayload | undefined>(['manager-skills'], (old) =>
        old ? { ...old, deskdiveMemory: res.deskdiveMemory } : old
      );
      setNewMemoryEntry('');
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menambah instruksi DeskDive');
    } finally {
      setBusyMemory(false);
    }
  };

  const handleForgetMemory = async (index: number) => {
    setBusyMemory(true);
    try {
      const res = await apiPost<{ message: string; deskdiveMemory: DeskDiveMemoryState }>(
        '/api/deskdive/memory',
        { action: 'forget', index }
      );
      qc.setQueryData<SkillsPayload | undefined>(['manager-skills'], (old) =>
        old ? { ...old, deskdiveMemory: res.deskdiveMemory } : old
      );
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus memori DeskDive');
    } finally {
      setBusyMemory(false);
    }
  };

  const exportTable = (kind: 'xlsx' | 'csv') => {
    if (filteredSkills.length === 0) {
      notify('Tidak ada data skill untuk diekspor.');
      return;
    }
    const rows = filteredSkills.map((s) => ({
      ID_Skill: s.id,
      Nama: s.name,
      Sumber: sourceLabel(s),
      Izin_OpenCode: s.permission,
      Ukuran_Byte: s.sizeBytes,
      Berkas_Pendukung: s.supportFiles,
      Deskripsi: s.description,
    }));
    if (kind === 'xlsx') exportRowsToXlsx('katalog-skill-opencode.xlsx', 'Skills', rows);
    else exportRowsToCsv('katalog-skill-opencode.csv', rows);
    notify(`Daftar skill diekspor ke .${kind}`);
  };

  const columns: ColumnDef<SkillItem, unknown>[] = useMemo(
    () => [
      {
        accessorKey: 'id',
        header: 'Skill & Sumber',
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-num text-xs font-bold" style={{ color: 'var(--accent-ink)' }}>
                  {s.id}
                </span>
                <Badge
                  tone={
                    s.source === 'deskdive_official' || s.source === 'custom'
                      ? 'accent'
                      : 'neutral'
                  }
                >
                  {sourceLabel(s)}
                </Badge>
              </div>
              <p className="font-mono-num text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                {formatInt(s.sizeBytes)} B | {s.supportFiles} berkas pendukung
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: 'description',
        header: 'Deskripsi Fungsi',
        cell: ({ row }) => (
          <p className="max-w-xl text-xs leading-relaxed" style={{ color: 'var(--ink-primary)' }}>
            {row.original.description || '-'}
          </p>
        ),
      },
      {
        accessorKey: 'permission',
        header: 'Izin OpenCode',
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="w-36">
              <RadixSelect
                value={s.permission}
                onValueChange={(val) => updatePermissions([s.id], val)}
                options={[
                  { value: 'allow', label: 'Allow (Aktif)' },
                  { value: 'ask', label: 'Ask (Tanya)' },
                  { value: 'deny', label: 'Deny (Nonaktif)' },
                ]}
              />
              {busyPermId === s.id && (
                <span className="text-[10px]" style={{ color: 'var(--ink-secondary)' }}>
                  Menyimpan...
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: 'Aksi',
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => openEditSkillDrawer(s)}>
                <PencilSimple size={14} />
                <span>Baca / Edit</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                loading={busyExportId === s.id}
                onClick={() => exportToDeskDiveMemory(s)}
                title="Salin ringkasan instruksi skill ini ke memori profil DeskDive"
              >
                <Desktop size={14} />
                <span>Ke Memori DD</span>
              </Button>
              <Button variant="danger" size="sm" onClick={() => setDeleteTarget(s)}>
                <Trash size={14} />
                <span>Hapus</span>
              </Button>
            </div>
          );
        },
      },
    ],
    [busyPermId, busyExportId]
  );

  const memoryEntries = ddMemory?.entries ?? [];

  return (
    <div className="space-y-6">
      {/* 4 Kartu Ringkasan Skill */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Card>
          <CardBody className="p-4">
            <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
              Total Skill di OpenCode
            </p>
            <p className="font-mono-num mt-1 text-2xl font-bold">{formatInt(stats.total)}</p>
            <p className="font-mono-num mt-1 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
              ~/.config/opencode/skills
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
              Disinkronkan dari AGY
            </p>
            <p className="font-mono-num mt-1 text-2xl font-bold">
              {formatInt(stats.user + stats.builtin + stats.plugin)}
            </p>
            <p className="font-mono-num mt-1 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
              {stats.user} User | {stats.builtin} Builtin | {stats.plugin} Plugin
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
              Status Izin OpenCode
            </p>
            <p className="font-mono-num mt-1 text-2xl font-bold">{formatInt(stats.allowed)} aktif</p>
            <p className="font-mono-num mt-1 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
              {formatInt(stats.restricted)} dibatasi (Ask / Deny)
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <p className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
              Memori Profil DeskDive
            </p>
            <p className="font-mono-num mt-1 text-2xl font-bold">
              {formatInt(memoryEntries.length)} aturan
            </p>
            <div className="mt-1">
              <Badge tone={ddMemory?.enabled ? 'success' : 'neutral'}>
                {ddMemory?.enabled ? 'Memori Aktif' : 'Memori Nonaktif'}
              </Badge>
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Switcher Tab Utama: OpenCode Skills vs DeskDive Memory */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          id="skills-target-switch"
          value={section}
          onChange={(v) => setSection(v as 'opencode' | 'deskdive')}
          items={[
            { key: 'opencode', label: `Katalog Skill OpenCode (${stats.total})` },
            { key: 'deskdive', label: `Memori & Instruksi DeskDive (${memoryEntries.length})` },
          ]}
        />

        {section === 'opencode' && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setSyncModalOpen(true)}>
              <ArrowsClockwise size={15} />
              <span>Sinkronkan dari AGY</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={openNewSkillDrawer}>
              <GitBranch size={15} />
              <span>cURL Skill GitHub</span>
            </Button>
            <Button size="sm" onClick={openNewSkillDrawer}>
              <Plus size={15} />
              <span>Buat Skill Baru</span>
            </Button>
          </div>
        )}
      </div>

      {section === 'opencode' ? (
        <Card>
          <CardHeader
            title="Manajemen Skill OpenCode (Hasil Salinan AGY & DeskDive)"
            description="Atur izin pemanggilan skill (Allow, Ask, Deny), edit isi SKILL.md, atau teruskan intisari skill ke memori DeskDive."
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => exportTable('xlsx')}>
                  <DownloadSimple size={15} />
                  <span>XLSX</span>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => exportTable('csv')}>
                  <span>CSV</span>
                </Button>
              </div>
            }
          />
          <CardBody className="space-y-4">
            <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-center">
              <SegmentedTabs
                id="skills-source-tabs"
                value={sourceTab}
                onChange={(v) => setSourceTab(v as typeof sourceTab)}
                items={[
                  { key: 'all', label: `Semua (${stats.total})` },
                  { key: 'user', label: `AGY User (${stats.user})` },
                  { key: 'builtin', label: `AGY Builtin (${stats.builtin})` },
                  { key: 'plugin', label: `Plugin (${stats.plugin})` },
                  { key: 'custom', label: `Kustom & DD (${stats.custom})` },
                  { key: 'restricted', label: `Ask/Deny (${stats.restricted})` },
                ]}
              />

              <div className="relative w-full xl:w-80">
                <MagnifyingGlass
                  size={16}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
                  style={{ color: 'var(--ink-secondary)' }}
                />
                <TextInput
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama skill, plugin, atau topik..."
                  className="pl-9"
                />
              </div>
            </div>

            <DataTable
              columns={columns}
              data={filteredSkills}
              loading={skillsQuery.isLoading}
              selectable
              embedded
              emptyTitle="Tidak Ada Skill yang Cocok"
              emptyDescription="Ubah kategori sumber atau klik Sinkronkan dari AGY untuk menyalin seluruh skill."
              bulkActions={(selected, clear) => (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busyPermId === 'bulk'}
                    onClick={() => updatePermissions(selected.map((s) => s.id), 'allow', clear)}
                  >
                    <CheckCircle size={14} />
                    <span>Set Allow ({selected.length})</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busyPermId === 'bulk'}
                    onClick={() => updatePermissions(selected.map((s) => s.id), 'ask', clear)}
                  >
                    <Question size={14} />
                    <span>Set Ask</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    loading={busyPermId === 'bulk'}
                    onClick={() => updatePermissions(selected.map((s) => s.id), 'deny', clear)}
                  >
                    <Prohibit size={14} />
                    <span>Set Deny</span>
                  </Button>
                </div>
              )}
            />
          </CardBody>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <Card className="xl:col-span-5">
            <CardHeader
              title="Instruksi & Memori Tetap DeskDive"
              description="DeskDive standalone memakai Persistent Profile Memory untuk menyimpan aturan kerja lintas sesi."
            />
            <CardBody className="space-y-4">
              <Switch
                checked={Boolean(ddMemory?.enabled)}
                onChange={handleToggleMemory}
                label="Aktifkan Persistent Memory"
                description={`Profil aktif: ${ddMemory?.profile || 'default'}`}
              />

              <form onSubmit={handleAddMemory} className="space-y-3">
                <FormField
                  id="dd-mem-entry"
                  label="Tambah Instruksi / Aturan Baru ke DeskDive"
                  hint="Anda juga bisa menekan tombol Ke Memori DD pada baris skill mana pun di tab Katalog Skill OpenCode."
                >
                  <TextareaInput
                    id="dd-mem-entry"
                    rows={4}
                    value={newMemoryEntry}
                    onChange={(e) => setNewMemoryEntry(e.target.value)}
                    placeholder="Contoh: Selalu konfirmasi sebelum menutup tab browser atau menjalankan perintah terminal."
                    required
                  />
                </FormField>
                <Button type="submit" loading={busyMemory} className="w-full">
                  <Brain size={16} />
                  <span>Simpan ke Memori DeskDive</span>
                </Button>
              </form>
            </CardBody>
          </Card>

          <Card className="xl:col-span-7">
            <CardHeader
              title={`Daftar Aturan di Memori DeskDive (${memoryEntries.length})`}
              description="Dibaca langsung dari perintah deskdive memory list --json."
            />
            <CardBody>
              {memoryEntries.length === 0 ? (
                <div
                  className="space-y-2 p-8 text-center"
                  style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
                >
                  <p className="font-display text-sm font-bold">Memori Profil DeskDive Masih Kosong</p>
                  <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                    Tambahkan aturan di formulir kiri atau salin intisari skill dari tab Katalog Skill OpenCode.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {memoryEntries.map((entry, idx) => {
                    const text =
                      typeof entry === 'string'
                        ? entry
                        : (entry.text as string) || (entry.content as string) || JSON.stringify(entry);
                    return (
                      <div
                        key={`${idx}-${text.slice(0, 24)}`}
                        className="flex items-start justify-between gap-3 p-3.5"
                        style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
                      >
                        <div className="min-w-0 space-y-1">
                          <span className="font-mono-num text-[11px] font-bold" style={{ color: 'var(--accent-ink)' }}>
                            #{idx}
                          </span>
                          <p className="text-xs leading-relaxed break-words">{text}</p>
                        </div>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busyMemory}
                          onClick={() => handleForgetMemory(idx)}
                        >
                          <Trash size={14} />
                          <span>Hapus</span>
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {/* Drawer Baca / Edit / Buat SKILL.md */}
      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={isNewSkill ? 'Buat Skill Baru' : `Skill: ${skillId}`}
        subtitle="Format standar Agent Skills (SKILL.md dengan YAML frontmatter name dan description)."
      >
        {loadingDetail ? (
          <div className="py-12 text-center text-sm" style={{ color: 'var(--ink-secondary)' }}>
            Membaca isi SKILL.md...
          </div>
        ) : (
          <form onSubmit={handleSaveSkill} className="space-y-4">
            {isNewSkill && (
              <div
                className="space-y-3 p-3.5"
                style={{
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--bg-subtle)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <GitBranch size={15} style={{ color: 'var(--accent-ink)' }} />
                    <span>cURL dari Repo / Tautan Skill GitHub</span>
                  </p>
                  <Badge tone="accent">GitHub / Raw URL</Badge>
                </div>

                <TextInput
                  id="skill-github-url"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo atau owner/repo atau .../SKILL.md"
                />

                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                  Mendukung link repo utuh (<code className="font-mono-num">owner/repo</code>), subfolder{' '}
                  <code className="font-mono-num">/tree/branch/skills/nama</code>, maupun file{' '}
                  <code className="font-mono-num">SKILL.md</code> langsung.
                </p>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={curlingPreview}
                    onClick={handleCurlToEditor}
                  >
                    <CloudArrowDown size={15} />
                    <span>cURL ke Editor</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    loading={importingRepo}
                    onClick={handleDirectRepoImport}
                    title="Unduh dan pasang langsung termasuk folder scripts/, references/, atau multi-skill repo"
                  >
                    <GitBranch size={15} />
                    <span>Impor Repo Utuh</span>
                  </Button>
                </div>

                {lastCurlCommand && (
                  <div
                    className="flex items-center justify-between gap-2 p-2.5 text-[11px]"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface)',
                    }}
                  >
                    <code className="font-mono-num truncate" style={{ color: 'var(--ink-secondary)' }}>
                      {lastCurlCommand}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(lastCurlCommand);
                        notify('Perintah curl disalin ke clipboard.');
                      }}
                      className="inline-flex min-h-7 shrink-0 items-center gap-1 px-2 font-semibold"
                      style={{ color: 'var(--accent-ink)' }}
                    >
                      <Copy size={12} />
                      <span>Salin</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <FormField
              id="skill-id-input"
              label="ID Folder Skill"
              hint="Huruf kecil, angka, dan tanda hubung. Disimpan di ~/.config/opencode/skills/<id>/SKILL.md"
            >
              <TextInput
                id="skill-id-input"
                value={skillId}
                onChange={(e) => setSkillId(e.target.value)}
                placeholder="contoh-skill-kustom"
                readOnly={!isNewSkill}
                required
              />
            </FormField>

            {!isNewSkill && skillFiles.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                  Isi Folder Skill ({skillFiles.length} entri)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {skillFiles.map((f) => (
                    <Badge key={f} tone={f === 'SKILL.md' ? 'accent' : 'neutral'}>
                      <span className="inline-flex items-center gap-1 font-mono-num">
                        <BookOpenText size={12} />
                        <span>{f}</span>
                      </span>
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            <FormField id="skill-md-editor" label="Isi Dokumen SKILL.md">
              <TextareaInput
                id="skill-md-editor"
                rows={16}
                value={skillContent}
                onChange={(e) => setSkillContent(e.target.value)}
                className="font-mono-num text-xs"
                required
              />
            </FormField>

            <div
              className="p-3.5"
              style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
            >
              <RadixCheckbox
                id="chk-mirror-agy"
                checked={alsoSaveToAgy}
                onCheckedChange={setAlsoSaveToAgy}
                label="Simpan / perbarui juga di AGY (~/.agents/skills)"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setDrawerOpen(false)}>
                Tutup
              </Button>
              <Button type="submit" loading={savingSkill}>
                <span>Simpan SKILL.md</span>
              </Button>
            </div>
          </form>
        )}
      </SlideOverDrawer>

      {/* Modal Sinkronisasi Ulang dari AGY */}
      <Modal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        title="Sinkronkan Skill dari AGY ke OpenCode"
        subtitle="Menyalin skill dari ~/.agents/skills, builtin Antigravity, dan seluruh plugin AGY ke ~/.config/opencode/skills."
      >
        <div className="space-y-4">
          <div
            className="p-3.5"
            style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
          >
            <RadixCheckbox
              id="chk-overwrite-sync"
              checked={overwriteSync}
              onCheckedChange={setOverwriteSync}
              label="Timpa SKILL.md di OpenCode yang sudah ada dengan versi terbaru dari AGY"
            />
          </div>
          <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
            Folder runtime besar seperti <code className="font-mono-num">.venv</code> dan{' '}
            <code className="font-mono-num">node_modules</code> ditautkan secara cerdas dengan symlink agar tidak menggandakan ratusan megabyte di disk.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSyncModalOpen(false)}>
              Batal
            </Button>
            <Button loading={syncing} onClick={handleSync}>
              <ArrowsClockwise size={16} />
              <span>Mulai Sinkronisasi</span>
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Konfirmasi Hapus Skill */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Hapus Skill ${deleteTarget?.id ?? ''} dari OpenCode?`}
        subtitle="File asli milik AGY tidak akan pernah dihapus."
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            Direktori <code className="font-mono-num">~/.config/opencode/skills/{deleteTarget?.id}</code> akan dihapus.
            {deleteTarget?.alsoInAgentsDir
              ? ' Karena skill ini juga ada di ~/.agents/skills, aturan permission deny akan ditambahkan otomatis di opencode.json agar OpenCode tidak memuatnya lagi.'
              : ''}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Batal
            </Button>
            <Button variant="danger" loading={deleting} onClick={confirmDeleteSkill}>
              <Trash size={16} />
              <span>Ya, Hapus dari OpenCode</span>
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
