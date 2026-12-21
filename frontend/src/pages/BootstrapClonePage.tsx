import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowsClockwise,
  CheckCircle,
  Copy,
  DownloadSimple,
  GitBranch,
  Key,
  ShieldCheck,
  TerminalWindow,
  UploadSimple,
  WarningCircle,
  Wrench,
} from '@phosphor-icons/react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  FormField,
  TextInput,
  useToast,
} from '../kit';
import {
  apiGet,
  apiPost,
  formatInt,
  type PortableBlueprint,
  type SetupCheckItem,
  type SetupStatusPayload,
} from '../api/managerApi';

interface BootstrapClonePageProps {
  onNavigate: (pageId: string) => void;
}

export function BootstrapClonePage({ onNavigate }: BootstrapClonePageProps) {
  const { notify } = useToast();
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [remoteInput, setRemoteInput] = useState('');
  const [remoteTouched, setRemoteTouched] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [withOpenCode, setWithOpenCode] = useState(true);
  const [withDeskDive, setWithDeskDive] = useState(true);
  const [withBrowse, setWithBrowse] = useState(true);
  const [withShortcuts, setWithShortcuts] = useState(true);

  const [stagedBlueprint, setStagedBlueprint] = useState<{
    fileName: string;
    data: PortableBlueprint;
  } | null>(null);

  const statusQuery = useQuery({
    queryKey: ['setup-status'],
    queryFn: () => apiGet<SetupStatusPayload>('/api/setup/status'),
  });

  useEffect(() => {
    if (!remoteTouched && statusQuery.data?.git?.remoteUrl) {
      setRemoteInput(statusQuery.data.git.remoteUrl);
    }
  }, [remoteTouched, statusQuery.data?.git?.remoteUrl]);

  const effectiveRemote =
    remoteInput.trim() ||
    statusQuery.data?.git?.remoteUrl ||
    'https://github.com/<USERNAME>/<NAMA_REPO>.git';

  const cloneCommand = useMemo(() => {
    const flags: string[] = [];
    if (!withOpenCode) flags.push('--skip-opencode');
    if (!withDeskDive) flags.push('--skip-deskdive');
    if (!withBrowse) flags.push('--skip-browse');
    if (!withShortcuts) flags.push('--skip-shortcuts');
    const suffix = flags.length > 0 ? ` ${flags.join(' ')}` : '';
    return `git clone ${effectiveRemote} ~/WebProject/AI-HUB && bash ~/WebProject/AI-HUB/scripts/bootstrap.sh${suffix}`;
  }, [effectiveRemote, withOpenCode, withDeskDive, withBrowse, withShortcuts]);

  const pushCommand = useMemo(() => {
    const repoDir = statusQuery.data?.git?.repoDir || '~/WebProject/AI-HUB';
    const branch = statusQuery.data?.git?.branch || 'main';
    return [
      `cd ${repoDir}`,
      'git add -A && git commit -m "chore: update AI Hub snapshot"',
      `git push -u origin ${branch}`,
    ].join('\n');
  }, [statusQuery.data?.git?.repoDir, statusQuery.data?.git?.branch]);

  const groupedChecks = useMemo(() => {
    const groups = new Map<string, SetupCheckItem[]>();
    for (const item of statusQuery.data?.checks ?? []) {
      const list = groups.get(item.group) ?? [];
      list.push(item);
      groups.set(item.group, list);
    }
    return Array.from(groups.entries());
  }, [statusQuery.data?.checks]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label} disalin ke clipboard.`);
    } catch {
      notify('Gagal menyalin otomatis. Silakan blok teks lalu salin manual.');
    }
  };

  const handleSaveRemote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = remoteInput.trim();
    if (!trimmed) {
      notify('Masukkan URL remote Git terlebih dahulu.');
      return;
    }
    setBusyKey('save-remote');
    try {
      const res = await apiPost<{
        ok: boolean;
        message: string;
        status: SetupStatusPayload;
      }>('/api/setup/git-remote', { remoteUrl: trimmed });
      qc.setQueryData(['setup-status'], res.status);
      setRemoteTouched(false);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan remote Git');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunAction = async (action: string) => {
    setBusyKey(action);
    try {
      const res = await apiPost<{
        ok: boolean;
        message: string;
        status: SetupStatusPayload;
      }>('/api/setup/run-action', { action });
      qc.setQueryData(['setup-status'], res.status);
      void qc.invalidateQueries({ queryKey: ['manager-state'] });
      void qc.invalidateQueries({ queryKey: ['manager-skills'] });
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Aksi setup gagal dijalankan');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadBlueprint = async () => {
    setBusyKey('export-blueprint');
    try {
      const res = await fetch('/api/setup/export-blueprint', {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`Gagal mengekspor blueprint (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ai-hub-blueprint.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('Berkas ai-hub-blueprint.json berhasil diunduh tanpa kunci API mentah.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengunduh blueprint');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSelectBlueprintFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as PortableBlueprint;
      if (parsed.schemaVersion !== 1 || typeof parsed !== 'object') {
        throw new Error('Format berkas bukan ai-hub-blueprint.json versi 1 yang valid.');
      }
      setStagedBlueprint({ fileName: file.name, data: parsed });
      notify(`Berkas ${file.name} siap ditinjau sebelum diterapkan.`);
    } catch (err) {
      setStagedBlueprint(null);
      notify(err instanceof Error ? err.message : 'Berkas JSON tidak dapat dibaca');
    }
  };

  const handleApplyBlueprint = async () => {
    if (!stagedBlueprint) return;
    setBusyKey('import-blueprint');
    try {
      const res = await apiPost<{
        ok: boolean;
        message: string;
        status: SetupStatusPayload;
      }>(
        '/api/setup/import-blueprint',
        stagedBlueprint.data as unknown as Record<string, unknown>
      );
      qc.setQueryData(['setup-status'], res.status);
      void qc.invalidateQueries({ queryKey: ['manager-state'] });
      void qc.invalidateQueries({ queryKey: ['manager-catalog'] });
      void qc.invalidateQueries({ queryKey: ['manager-skills'] });
      setStagedBlueprint(null);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengimpor blueprint');
    } finally {
      setBusyKey(null);
    }
  };

  if (statusQuery.isLoading) {
    return (
      <Card>
        <CardBody className="py-10 text-center">
          <p className="text-sm font-semibold">
            Memeriksa kesiapan toolchain, status repositori Git, dan berkas konfigurasi lokal...
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--ink-secondary)' }}>
            Mengumpulkan versi binary Rust, Node.js, OpenCode, DeskDive, serta OpenCode Browse.
          </p>
        </CardBody>
      </Card>
    );
  }

  if (statusQuery.isError || !statusQuery.data) {
    return (
      <Card>
        <CardBody className="space-y-4 py-8">
          <div className="flex items-start gap-3">
            <WarningCircle size={20} style={{ color: 'var(--status-danger)' }} />
            <div className="space-y-1">
              <p className="text-sm font-semibold">Gagal memuat status setup device</p>
              <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                {statusQuery.error instanceof Error
                  ? statusQuery.error.message
                  : 'Layanan lokal tidak merespons permintaan /api/setup/status.'}
              </p>
            </div>
          </div>
          <Button variant="secondary" onClick={() => void statusQuery.refetch()}>
            <ArrowsClockwise size={16} />
            <span>Muat Ulang Status</span>
          </Button>
        </CardBody>
      </Card>
    );
  }

  const st = statusQuery.data;
  const stagedProvidersCount = Object.keys(
    ((stagedBlueprint?.data?.opencodeConfig as Record<string, unknown> | undefined)?.provider as
      | Record<string, unknown>
      | undefined) ?? {}
  ).length;

  return (
    <div className="space-y-6">
      {/* Bagian Atas: Asimetris 7 / 5 sesuai RHYTHM 3 DESIGN.md */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Kolom Kiri (7): Repositori Git & Generator Perintah Clone Device Baru */}
        <Card className="xl:col-span-7">
          <CardHeader
            title="Clone & Bootstrap 1-Baris untuk Device Baru"
            description="Atur repositori Git asal dan salin perintah instalasi penuh untuk perangkat Linux lain."
            action={
              <Badge tone={st.git.secretGuardOk ? 'success' : 'warning'}>
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck size={13} />
                  <span>{st.git.secretGuardOk ? 'Proteksi .gitignore Aktif' : 'Cek .gitignore'}</span>
                </span>
              </Badge>
            }
          />
          <CardBody className="space-y-5">
            <form onSubmit={handleSaveRemote} className="space-y-3">
              <FormField
                id="git-remote-url-input"
                label="URL Remote Git (origin)"
                hint="Mendukung HTTPS atau SSH GitHub/GitLab. Kredensial API dan csrf.token dikecualikan otomatis oleh .gitignore."
              >
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="min-w-0 flex-1">
                    <TextInput
                      id="git-remote-url-input"
                      value={remoteInput}
                      onChange={(e) => {
                        setRemoteTouched(true);
                        setRemoteInput(e.target.value);
                      }}
                      placeholder="https://github.com/username/repo.git"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="secondary"
                    loading={busyKey === 'save-remote'}
                    className="shrink-0"
                  >
                    <GitBranch size={16} />
                    <span>Simpan Remote Git</span>
                  </Button>
                </div>
              </FormField>
            </form>

            {/* Ringkasan Status Git Lokal */}
            <div
              className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-3"
              style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
            >
              <div>
                <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                  Branch Aktif
                </p>
                <p className="font-mono-num mt-0.5 text-xs font-bold">
                  {st.git.initialized ? st.git.branch : 'Belum git init'}
                </p>
              </div>
              <div>
                <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                  Commit Terakhir
                </p>
                <p className="font-mono-num mt-0.5 truncate text-xs font-bold">
                  {st.git.headCommit || 'Belum ada commit'}
                </p>
              </div>
              <div>
                <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                  Perubahan Lokal
                </p>
                <p className="font-mono-num mt-0.5 text-xs font-bold">
                  {st.git.dirtyCount === 0
                    ? 'Bersih (0 berkas)'
                    : `${formatInt(st.git.dirtyCount)} berkas berubah`}
                </p>
              </div>
            </div>

            {/* Opsi Komponen Bootstrap */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                Komponen yang Dipasang Saat Bootstrap di Device Tujuan
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {[
                  {
                    id: 'opt-opencode',
                    label: 'Instal OpenCode CLI',
                    checked: withOpenCode,
                    toggle: () => setWithOpenCode((v) => !v),
                  },
                  {
                    id: 'opt-deskdive',
                    label: 'Instal DeskDive v0.4.1 (SHA-256)',
                    checked: withDeskDive,
                    toggle: () => setWithDeskDive((v) => !v),
                  },
                  {
                    id: 'opt-browse',
                    label: 'Instal OpenCode Browse MCP',
                    checked: withBrowse,
                    toggle: () => setWithBrowse((v) => !v),
                  },
                  {
                    id: 'opt-shortcuts',
                    label: 'Pasang systemd & Shortcut Vibe',
                    checked: withShortcuts,
                    toggle: () => setWithShortcuts((v) => !v),
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    id={opt.id}
                    type="button"
                    role="switch"
                    aria-checked={opt.checked}
                    onClick={opt.toggle}
                    className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs font-semibold transition-colors"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: opt.checked ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                      color: opt.checked ? 'var(--accent-ink)' : 'var(--ink-primary)',
                    }}
                  >
                    <span>{opt.label}</span>
                    <span className="font-mono-num text-[11px]">
                      {opt.checked ? 'Aktif' : 'Lewati'}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Kotak Perintah Clone */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold">
                  1. Jalankan di Terminal Device Baru (Clone + Build + Setup Penuh)
                </p>
                <Button
                  variant="primary"
                  onClick={() => void copyText(cloneCommand, 'Perintah clone & bootstrap')}
                >
                  <Copy size={15} />
                  <span>Salin Perintah Clone</span>
                </Button>
              </div>
              <pre
                className="font-mono-num overflow-x-auto p-3.5 text-xs leading-relaxed whitespace-pre-wrap break-all"
                style={{
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-primary)',
                }}
              >
                {cloneCommand}
              </pre>
            </div>

            {/* Kotak Perintah Push Update */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                  2. Perintah Push Pembaruan Kode dari Device Ini
                </p>
                <Button
                  variant="outline"
                  onClick={() => void copyText(pushCommand, 'Perintah git push')}
                >
                  <TerminalWindow size={15} />
                  <span>Salin Perintah Push</span>
                </Button>
              </div>
              <pre
                className="font-mono-num overflow-x-auto p-3.5 text-xs leading-relaxed"
                style={{
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                {pushCommand}
              </pre>
            </div>
          </CardBody>
        </Card>

        {/* Kolom Kanan (5): Blueprint Portabel Antar-Device & Pengingat Kunci API */}
        <div className="space-y-6 xl:col-span-5">
          <Card>
            <CardHeader
              title="Blueprint Konfigurasi Portabel"
              description="Pindahkan daftar provider, model aktif, konfigurasi DeskDive, dan custom skill ke device lain tanpa menyertakan API key mentah."
            />
            <CardBody className="space-y-4">
              <div
                className="space-y-1.5 p-3.5 text-xs"
                style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
              >
                <p className="font-semibold">Apa saja yang ikut di dalam berkas JSON?</p>
                <ul className="list-disc space-y-1 pl-4" style={{ color: 'var(--ink-secondary)' }}>
                  <li>
                    Endpoint & daftar model provider OpenCode (<code className="font-mono-num">{'{env:ALIAS_API_KEY}'}</code>)
                  </li>
                  <li>Path MCP otomatis dinormalisasi ke <code className="font-mono-num">$HOME</code> user baru</li>
                  <li>Routing role, mode eksekusi, dan memori DeskDive</li>
                  <li>Urutan prioritas Auto-Failover (<code className="font-mono-num">opencode-key-rotator.json</code>)</li>
                  <li>Skill kustom dan skill hasil impor URL GitHub</li>
                </ul>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  loading={busyKey === 'export-blueprint'}
                  onClick={() => void handleDownloadBlueprint()}
                >
                  <DownloadSimple size={16} />
                  <span>Unduh Blueprint JSON</span>
                </Button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => void handleSelectBlueprintFile(e)}
                />
                <Button
                  variant="secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadSimple size={16} />
                  <span>Pilih Berkas Blueprint</span>
                </Button>
              </div>

              {stagedBlueprint && (
                <div
                  className="space-y-3 p-3.5"
                  style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
                >
                  <div className="space-y-1">
                    <p className="text-xs font-bold">
                      Siap Diimpor: <span className="font-mono-num">{stagedBlueprint.fileName}</span>
                    </p>
                    <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                      Berisi {formatInt(stagedProvidersCount)} definisi provider,{' '}
                      {formatInt(stagedBlueprint.data.customSkills?.length ?? 0)} custom skill, dan{' '}
                      {formatInt(stagedBlueprint.data.requiredKeyAliases?.length ?? 0)} alias kredensial.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="primary"
                      loading={busyKey === 'import-blueprint'}
                      onClick={() => void handleApplyBlueprint()}
                    >
                      <span>Terapkan Blueprint ke Device Ini</span>
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setStagedBlueprint(null)}
                    >
                      <span>Batalkan Pilihan</span>
                    </Button>
                  </div>
                </div>
              )}
            </CardBody>
          </Card>

          {/* Status Kredensial Lokal Pasca-Clone */}
          <Card>
            <CardHeader
              title="Status Kunci API Lokal (0600)"
              description="Kunci API selalu disimpan lokal per perangkat di ~/.config/deskdive/env."
              action={
                <Badge tone={st.missingKeyAliases.length === 0 ? 'success' : 'warning'}>
                  {st.missingKeyAliases.length === 0
                    ? `${formatInt(st.storedKeysCount)} Kunci Lengkap`
                    : `${formatInt(st.missingKeyAliases.length)} Belum Diisi`}
                </Badge>
              }
            />
            <CardBody className="space-y-3">
              {st.missingKeyAliases.length === 0 ? (
                <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                  Seluruh provider terdaftar ({formatInt(st.providersCount)} provider) sudah memiliki
                  kunci API lokal di perangkat ini.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                    Provider berikut sudah terdaftar di konfigurasi, namun kunci API lokalnya belum diisi
                    di perangkat ini:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {st.missingKeyAliases.map((alias) => (
                      <Badge key={alias} tone="warning">
                        <span className="font-mono-num">{alias}</span>
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <Button variant="secondary" onClick={() => onNavigate('providers')}>
                  <Key size={16} />
                  <span>Kelola Kunci API di Halaman Provider</span>
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>

      {/* Bagian Bawah: Wizard Kesiapan & Inisialisasi Awal Device Ini */}
      <Card>
        <CardHeader
          title={`Checklist Kesiapan Device Lokal (${formatInt(st.readyCount)}/${formatInt(st.totalCount)} Siap)`}
          description="Gunakan tombol aksi di bawah untuk menyiapkan konfigurasi awal dari nol atau memperbaiki shortcut layanan setelah clone."
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                loading={busyKey === 'init_configs'}
                onClick={() => void handleRunAction('init_configs')}
              >
                <Wrench size={16} />
                <span>Inisialisasi Dasar & Sync Skill</span>
              </Button>
              <Button
                variant="secondary"
                loading={busyKey === 'install_shortcuts'}
                onClick={() => void handleRunAction('install_shortcuts')}
              >
                <TerminalWindow size={16} />
                <span>Pasang Layanan & Shortcut</span>
              </Button>
              <Button
                variant="outline"
                onClick={() => void statusQuery.refetch()}
              >
                <ArrowsClockwise size={16} />
                <span>Segarkan</span>
              </Button>
            </div>
          }
        />
        <CardBody className="space-y-5">
          {groupedChecks.map(([groupName, items]) => (
            <div key={groupName} className="space-y-2.5">
              <h3
                className="text-sm font-bold"
                style={{ color: 'var(--ink-primary)' }}
              >
                {groupName}
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {items.map((chk) => (
                  <div
                    key={chk.id}
                    className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                    style={{
                      borderRadius: 'var(--radius-md)',
                      backgroundColor: 'var(--bg-subtle)',
                    }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-bold">{chk.label}</p>
                        <Badge tone={chk.ok ? 'success' : 'warning'}>
                          <span className="inline-flex items-center gap-1">
                            {chk.ok ? <CheckCircle size={12} /> : <WarningCircle size={12} />}
                            <span>{chk.ok ? 'Siap' : 'Perlu Tindakan'}</span>
                          </span>
                        </Badge>
                      </div>
                      <p
                        className="font-mono-num break-all text-[11px]"
                        style={{ color: 'var(--ink-secondary)' }}
                      >
                        {chk.detail}
                      </p>
                    </div>

                    {chk.action && chk.actionLabel && (
                      <div className="shrink-0">
                        <Button
                          variant={chk.ok ? 'outline' : 'primary'}
                          loading={busyKey === chk.action}
                          onClick={() => void handleRunAction(chk.action!)}
                        >
                          <span>{chk.actionLabel}</span>
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
