import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ArrowsClockwise,
  CheckCircle,
  ClockCountdown,
  FloppyDisk,
  Plus,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  FormField,
  SelectInput,
  TextareaInput,
  TextInput,
  useToast,
} from '../kit';
import {
  apiGet,
  apiPost,
  formatInt,
  type FailoverStatusPayload,
} from '../api/managerApi';

export function FailoverPage() {
  const { notify } = useToast();
  const qc = useQueryClient();

  const [enabled, setEnabled] = useState(true);
  const [preferences, setPreferences] = useState<string[]>([]);
  const [avoid, setAvoid] = useState<string[]>([]);
  const [patternsText, setPatternsText] = useState('');
  const [maxRetries, setMaxRetries] = useState(5);
  const [delayMs, setDelayMs] = useState(30000);
  const [dirty, setDirty] = useState(false);

  const [selectedAddModel, setSelectedAddModel] = useState('');
  const [customAddModel, setCustomAddModel] = useState('');
  const [selectedAvoidModel, setSelectedAvoidModel] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const statusQuery = useQuery({
    queryKey: ['failover-status'],
    queryFn: () => apiGet<FailoverStatusPayload>('/api/failover/status'),
  });

  useEffect(() => {
    const cfg = statusQuery.data?.config;
    if (!cfg || dirty) return;
    setEnabled(cfg.rotation.enabled);
    setPreferences(cfg.failover.preferences);
    setAvoid(cfg.failover.avoid);
    setPatternsText(cfg.rotation.patterns.join('\n'));
    setMaxRetries(cfg.overload.maxRetries);
    setDelayMs(cfg.overload.delayMs);
  }, [statusQuery.data?.config, dirty]);

  const availableToAdd = useMemo(() => {
    const all = statusQuery.data?.availableModels ?? [];
    return all.filter((m) => !preferences.includes(m));
  }, [statusQuery.data?.availableModels, preferences]);

  const availableToAvoid = useMemo(() => {
    const all = statusQuery.data?.availableModels ?? [];
    return all.filter((m) => !avoid.includes(m));
  }, [statusQuery.data?.availableModels, avoid]);

  const movePref = (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= preferences.length) return;
    const copy = [...preferences];
    const temp = copy[index];
    copy[index] = copy[nextIdx];
    copy[nextIdx] = temp;
    setPreferences(copy);
    setDirty(true);
  };

  const removePref = (modelRef: string) => {
    setPreferences((prev) => prev.filter((item) => item !== modelRef));
    setDirty(true);
  };

  const addPreference = () => {
    const target = (customAddModel.trim() || selectedAddModel.trim());
    if (!target) {
      notify('Pilih model dari daftar atau ketik manual dengan format provider/model.');
      return;
    }
    if (!target.includes('/') || target.startsWith('/') || target.endsWith('/')) {
      notify('Format harus provider/model (contoh: groq/openai/gpt-oss-120b).');
      return;
    }
    if (preferences.includes(target)) {
      notify('Model tersebut sudah ada di urutan prioritas.');
      return;
    }
    setPreferences((prev) => [...prev, target]);
    setSelectedAddModel('');
    setCustomAddModel('');
    setDirty(true);
  };

  const addAvoid = () => {
    const target = selectedAvoidModel.trim();
    if (!target) return;
    if (!avoid.includes(target)) {
      setAvoid((prev) => [...prev, target]);
      setDirty(true);
    }
    setSelectedAvoidModel('');
  };

  const removeAvoid = (modelRef: string) => {
    setAvoid((prev) => prev.filter((item) => item !== modelRef));
    setDirty(true);
  };

  const handleSave = async () => {
    const patterns = patternsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    setBusyKey('save');
    try {
      const res = await apiPost<{
        ok: boolean;
        message: string;
        status: FailoverStatusPayload;
      }>('/api/failover/save', {
        enabled,
        patterns,
        preferences,
        avoid,
        maxRetries: Number.isFinite(maxRetries) ? maxRetries : 5,
        delayMs: Number.isFinite(delayMs) ? delayMs : 30000,
      });
      qc.setQueryData(['failover-status'], res.status);
      void qc.invalidateQueries({ queryKey: ['setup-status'] });
      setDirty(false);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi failover');
    } finally {
      setBusyKey(null);
    }
  };

  const handleResetCooldowns = async () => {
    setBusyKey('reset-cooldowns');
    try {
      const res = await apiPost<{
        ok: boolean;
        message: string;
        status: FailoverStatusPayload;
      }>('/api/failover/reset-cooldowns', {});
      qc.setQueryData(['failover-status'], res.status);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mereset cooldown');
    } finally {
      setBusyKey(null);
    }
  };

  if (statusQuery.isLoading) {
    return (
      <Card>
        <CardBody className="py-10 text-center">
          <p className="text-sm font-semibold">
            Memuat konfigurasi Auto-Failover dan status cooldown provider...
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--ink-secondary)' }}>
            Membaca opencode-key-rotator.json, state cooldown lokal, dan daftar model OpenCode.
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
              <p className="text-sm font-semibold">Gagal memuat status Auto-Failover</p>
              <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                {statusQuery.error instanceof Error
                  ? statusQuery.error.message
                  : 'Permintaan ke /api/failover/status tidak berhasil.'}
              </p>
            </div>
          </div>
          <Button variant="secondary" onClick={() => void statusQuery.refetch()}>
            <ArrowsClockwise size={16} />
            <span>Muat Ulang</span>
          </Button>
        </CardBody>
      </Card>
    );
  }

  const st = statusQuery.data;

  return (
    <div className="space-y-6">
      {/* Asimetris 7 / 5 sesuai RHYTHM 3 DESIGN.md */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Kiri (7): Urutan Prioritas Failover & Daftar Avoid */}
        <div className="space-y-6 xl:col-span-7">
          <Card>
            <CardHeader
              title="Urutan Prioritas Perpindahan Model"
              description="Saat provider aktif terkena HTTP 429 atau kuota habis, sesi berpindah ke model paling atas di daftar ini yang sedang tidak cooldown."
              action={
                <Button
                  variant="primary"
                  loading={busyKey === 'save'}
                  onClick={() => void handleSave()}
                >
                  <FloppyDisk size={16} />
                  <span>{dirty ? 'Simpan Perubahan' : 'Simpan & Reload'}</span>
                </Button>
              }
            />
            <CardBody className="space-y-4">
              {preferences.length === 0 ? (
                <div
                  className="p-5 text-center text-xs"
                  style={{
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  Daftar prioritas masih kosong. Tambahkan model dari pilihan di bawah agar
                  failover memiliki tujuan cadangan.
                </div>
              ) : (
                <ol className="space-y-2">
                  {preferences.map((refStr, idx) => {
                    const isDefault = refStr === st.defaultModel;
                    return (
                      <li
                        key={refStr}
                        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                        style={{
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: 'var(--bg-subtle)',
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="font-mono-num inline-flex h-7 w-7 shrink-0 items-center justify-center text-xs font-bold"
                            style={{
                              borderRadius: 'var(--radius-sm)',
                              backgroundColor: 'var(--accent-soft)',
                              color: 'var(--accent-ink)',
                            }}
                          >
                            {idx + 1}
                          </span>
                          <span className="font-mono-num truncate text-xs font-semibold">
                            {refStr}
                          </span>
                          {isDefault && <Badge tone="success">Default Aktif</Badge>}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            aria-label={`Naikkan urutan ${refStr}`}
                            disabled={idx === 0}
                            onClick={() => movePref(idx, -1)}
                          >
                            <ArrowUp size={15} />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            aria-label={`Turunkan urutan ${refStr}`}
                            disabled={idx === preferences.length - 1}
                            onClick={() => movePref(idx, 1)}
                          >
                            <ArrowDown size={15} />
                          </Button>
                          <Button
                            type="button"
                            variant="danger"
                            aria-label={`Hapus ${refStr} dari prioritas`}
                            onClick={() => removePref(refStr)}
                          >
                            <Trash size={15} />
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}

              {/* Tambah Model Cadangan */}
              <div
                className="space-y-3 p-4"
                style={{ borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-subtle)' }}
              >
                <p className="text-xs font-bold">Tambahkan Model ke Daftar Failover</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField id="failover-pick-model" label="Pilih dari Katalog OpenCode">
                    <SelectInput
                      id="failover-pick-model"
                      value={selectedAddModel}
                      onChange={(e) => setSelectedAddModel(e.target.value)}
                      style={{ backgroundColor: 'var(--bg-surface)' }}
                    >
                      <option value="">Pilih model...</option>
                      {availableToAdd.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </SelectInput>
                  </FormField>
                  <FormField id="failover-custom-model" label="Atau Ketik Manual (provider/model)">
                    <TextInput
                      id="failover-custom-model"
                      value={customAddModel}
                      onChange={(e) => setCustomAddModel(e.target.value)}
                      placeholder="contoh: groq/qwen/qwen3.8-27b"
                      style={{ backgroundColor: 'var(--bg-surface)' }}
                    />
                  </FormField>
                </div>
                <Button type="button" variant="secondary" onClick={addPreference}>
                  <Plus size={15} />
                  <span>Tambahkan ke Urutan Prioritas</span>
                </Button>
              </div>
            </CardBody>
          </Card>

          {/* Daftar Avoid */}
          <Card>
            <CardHeader
              title="Daftar Model yang Diturunkan (Avoid)"
              description="Model di sini tidak diblokir penuh, tetapi hanya dipilih paling akhir jika seluruh model prioritas habis atau cooldown."
            />
            <CardBody className="space-y-4">
              {avoid.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                  Belum ada model di daftar avoid.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {avoid.map((m) => (
                    <div
                      key={m}
                      className="inline-flex items-center gap-2 py-1 pr-1 pl-3"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: 'var(--bg-subtle)',
                      }}
                    >
                      <span className="font-mono-num text-xs font-medium">{m}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label={`Hapus ${m} dari avoid`}
                        onClick={() => removeAvoid(m)}
                      >
                        <Trash size={14} />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="min-w-0 flex-1">
                  <SelectInput
                    id="failover-avoid-select"
                    value={selectedAvoidModel}
                    onChange={(e) => setSelectedAvoidModel(e.target.value)}
                    aria-label="Pilih model untuk daftar avoid"
                  >
                    <option value="">Pilih model untuk diturunkan prioritasnya...</option>
                    {availableToAvoid.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </SelectInput>
                </div>
                <Button type="button" variant="outline" onClick={addAvoid}>
                  <Plus size={15} />
                  <span>Tambah ke Avoid</span>
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>

        {/* Kanan (5): Status Plugin, Cooldown Langsung, dan Kebijakan Overload */}
        <div className="space-y-6 xl:col-span-5">
          <Card>
            <CardHeader
              title="Status Plugin & Kebijakan Rotasi"
              description="Tersimpan di opencode-key-rotator.json (0600) dan ikut terbawa saat ekspor Blueprint."
              action={
                <Badge tone={st.pluginRegistered && enabled ? 'success' : 'warning'}>
                  <span className="inline-flex items-center gap-1">
                    {st.pluginRegistered && enabled ? (
                      <CheckCircle size={13} />
                    ) : (
                      <WarningCircle size={13} />
                    )}
                    <span>{st.pluginRegistered && enabled ? 'Aktif' : 'Perlu Cek'}</span>
                  </span>
                </Badge>
              }
            />
            <CardBody className="space-y-4">
              <button
                id="failover-enabled-switch"
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() => {
                  setEnabled((v) => !v);
                  setDirty(true);
                }}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold transition-colors"
                style={{
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: enabled ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                  color: enabled ? 'var(--accent-ink)' : 'var(--ink-primary)',
                }}
              >
                <span>Aktifkan Rotasi Key & Failover Otomatis</span>
                <span className="font-mono-num">{enabled ? 'ON' : 'OFF'}</span>
              </button>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField
                  id="overload-max-retries"
                  label="Maks Retry Overload"
                  hint="Sebelum pindah provider."
                >
                  <TextInput
                    id="overload-max-retries"
                    type="number"
                    min={0}
                    max={20}
                    value={maxRetries}
                    onChange={(e) => {
                      setMaxRetries(Number(e.target.value));
                      setDirty(true);
                    }}
                  />
                </FormField>
                <FormField
                  id="overload-delay-ms"
                  label="Jeda Retry (ms)"
                  hint="Contoh: 30000 = 30 detik."
                >
                  <TextInput
                    id="overload-delay-ms"
                    type="number"
                    min={1000}
                    max={300000}
                    step={1000}
                    value={delayMs}
                    onChange={(e) => {
                      setDelayMs(Number(e.target.value));
                      setDirty(true);
                    }}
                  />
                </FormField>
              </div>

              <FormField
                id="failover-patterns"
                label="Pola Regex Pemicu Limit (1 pola per baris)"
                hint="Error yang cocok dengan pola ini otomatis memicu rotasi atau pindah model."
              >
                <TextareaInput
                  id="failover-patterns"
                  rows={5}
                  className="font-mono-num text-xs"
                  value={patternsText}
                  onChange={(e) => {
                    setPatternsText(e.target.value);
                    setDirty(true);
                  }}
                />
              </FormField>

              <p
                className="font-mono-num break-all text-[11px]"
                style={{ color: 'var(--ink-secondary)' }}
              >
                Plugin: {st.pluginId}
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Cooldown Provider Langsung"
              description="Provider yang sedang limit masuk masa jeda sementara sebelum dicoba ulang."
              action={
                <Button
                  variant="outline"
                  loading={busyKey === 'reset-cooldowns'}
                  disabled={st.cooldowns.length === 0}
                  onClick={() => void handleResetCooldowns()}
                >
                  <ArrowsClockwise size={15} />
                  <span>Reset Cooldown</span>
                </Button>
              }
            />
            <CardBody className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div
                  className="p-3"
                  style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)' }}
                >
                  <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                    Percobaan Failover
                  </p>
                  <p className="font-mono-num mt-0.5 text-sm font-bold">
                    {formatInt(st.attemptsTotal)}
                  </p>
                </div>
                <div
                  className="p-3"
                  style={{ borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-subtle)' }}
                >
                  <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                    Pemulihan Output-Limit
                  </p>
                  <p className="font-mono-num mt-0.5 text-sm font-bold">
                    {formatInt(st.recoveriesTotal)}
                  </p>
                </div>
              </div>

              {st.cooldowns.length === 0 ? (
                <div
                  className="flex items-start gap-2.5 p-3.5 text-xs"
                  style={{
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <ClockCountdown size={17} className="mt-0.5 shrink-0" style={{ color: 'var(--accent-ink)' }} />
                  <span>
                    Tidak ada provider yang sedang cooldown. Semua provider sehat siap dipilih oleh
                    OpenCode.
                  </span>
                </div>
              ) : (
                <ul className="space-y-2">
                  {st.cooldowns.map((cd) => (
                    <li
                      key={cd.provider}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: 'var(--bg-subtle)',
                      }}
                    >
                      <span className="font-mono-num font-bold">{cd.provider}</span>
                      <Badge tone={cd.active ? 'warning' : 'success'}>
                        <span className="font-mono-num">
                          {cd.active ? `Jeda ${formatInt(cd.remainingSecs)} dtk` : 'Pulih'}
                        </span>
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      {/* Bawah: Riwayat Rotasi Key / Failover */}
      <Card>
        <CardHeader
          title="Riwayat Rotasi & Aktivitas Failover"
          description="Menampilkan 30 entri terbaru dari ~/.local/share/opencode/keys/rotation.log.jsonl tanpa menyertakan nilai API key."
          action={
            <Button variant="outline" onClick={() => void statusQuery.refetch()}>
              <ArrowsClockwise size={15} />
              <span>Segarkan Log</span>
            </Button>
          }
        />
        <CardBody>
          {st.logs.length === 0 ? (
            <div
              className="p-5 text-xs leading-relaxed"
              style={{
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
              }}
            >
              Belum ada insiden rotasi limit yang tercatat sejak plugin aktif. Di dalam TUI
              OpenCode, Anda dapat menjalankan perintah{' '}
              <code className="font-mono-num font-semibold">/failover-status</code> untuk memeriksa
              pool provider aktif atau{' '}
              <code className="font-mono-num font-semibold">/failover-test</code> untuk uji coba
              skenario perpindahan.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr
                    className="border-b"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-secondary)' }}
                  >
                    <th className="py-2.5 pr-4 font-semibold">Waktu</th>
                    <th className="py-2.5 pr-4 font-semibold">Provider</th>
                    <th className="py-2.5 pr-4 font-semibold">Jenis Limit</th>
                    <th className="py-2.5 pr-4 font-semibold">Keputusan</th>
                    <th className="py-2.5 pr-4 font-semibold">Perubahan Alias</th>
                    <th className="py-2.5 font-semibold">Alasan</th>
                  </tr>
                </thead>
                <tbody>
                  {st.logs.map((row, i) => (
                    <tr
                      key={`${row.timestamp}-${i}`}
                      className="border-b"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <td className="font-mono-num py-2.5 pr-4 whitespace-nowrap">
                        {row.timestamp || '-'}
                      </td>
                      <td className="font-mono-num py-2.5 pr-4 font-bold">{row.provider || '-'}</td>
                      <td className="py-2.5 pr-4">
                        <Badge tone="neutral">{row.failureKind || '-'}</Badge>
                      </td>
                      <td className="font-mono-num py-2.5 pr-4">{row.decision || '-'}</td>
                      <td className="font-mono-num py-2.5 pr-4">
                        {row.previousAlias || row.activeAlias
                          ? `${row.previousAlias || '-'} -> ${row.activeAlias || '-'}`
                          : '-'}
                      </td>
                      <td className="py-2.5" style={{ color: 'var(--ink-secondary)' }}>
                        {row.reason || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
