import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Broom,
  CheckCircle,
  Clock,
  PaperPlaneRight,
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
  RadixSelect,
  TextInput,
  TextareaInput,
  useToast,
} from '../kit';
import {
  apiGet,
  apiPost,
  combineProviders,
  formatInt,
  type ManagerState,
  type ProbeResponse,
} from '../api/managerApi';

interface PlaygroundRun {
  id: string;
  time: string;
  alias: string;
  model: string;
  prompt: string;
  result: ProbeResponse;
}

interface PlaygroundPageProps {
  initialProvider?: string;
  initialModel?: string;
}

export function PlaygroundPage({ initialProvider, initialModel }: PlaygroundPageProps) {
  const { notify } = useToast();
  const qc = useQueryClient();
  const stateQuery = useQuery({
    queryKey: ['manager-state'],
    queryFn: () => apiGet<ManagerState>('/api/state'),
  });

  const providers = useMemo(() => combineProviders(stateQuery.data), [stateQuery.data]);

  const [selectedAlias, setSelectedAlias] = useState<string>('');
  const [baseURL, setBaseURL] = useState<string>('');
  const [model, setModel] = useState<string>('');
  const [prompt, setPrompt] = useState<string>('Jelaskan fungsi kamu dalam satu kalimat singkat berbahasa Indonesia.');
  const [running, setRunning] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [removingModelId, setRemovingModelId] = useState<string | null>(null);
  const [history, setHistory] = useState<PlaygroundRun[]>([]);

  useEffect(() => {
    if (providers.length === 0) return;
    const targetAlias = initialProvider && providers.some((p) => p.alias === initialProvider)
      ? initialProvider
      : selectedAlias && providers.some((p) => p.alias === selectedAlias)
        ? selectedAlias
        : providers[0].alias;

    const found = providers.find((p) => p.alias === targetAlias);
    if (found && targetAlias !== selectedAlias) {
      setSelectedAlias(found.alias);
      setBaseURL(found.baseURL);
      const defaultMod =
        initialModel && initialProvider === found.alias
          ? initialModel
          : found.ocModels[0] || found.ddModel || '';
      setModel(defaultMod);
    } else if (found && initialModel && initialProvider === found.alias) {
      setModel(initialModel);
    }
  }, [providers, initialProvider, initialModel]);

  const activeProvider = useMemo(
    () => providers.find((p) => p.alias === selectedAlias),
    [providers, selectedAlias]
  );

  const suggestedModels = useMemo(() => {
    if (!activeProvider) return [];
    const set = new Set<string>([...activeProvider.ocModels]);
    if (activeProvider.ddModel) set.add(activeProvider.ddModel);
    return Array.from(set);
  }, [activeProvider]);

  const handleSelectProvider = (aliasVal: string) => {
    setSelectedAlias(aliasVal);
    const found = providers.find((p) => p.alias === aliasVal);
    if (found) {
      setBaseURL(found.baseURL);
      setModel(found.ocModels[0] || found.ddModel || '');
    }
  };

  const handlePruneProviderModels = async () => {
    setPruning(true);
    try {
      const res = await apiPost<{
        message: string;
        removedCount: number;
        state: ManagerState;
      }>('/api/models/prune', { alias: selectedAlias || 'all' });
      qc.setQueryData(['manager-state'], res.state);
      void qc.invalidateQueries({ queryKey: ['manager-catalog'] });
      const updated = combineProviders(res.state).find((p) => p.alias === selectedAlias);
      if (updated) {
        const remaining = [...updated.ocModels];
        if (updated.ddModel && !remaining.includes(updated.ddModel)) remaining.push(updated.ddModel);
        if (remaining.length > 0 && !remaining.includes(model)) {
          setModel(remaining[0]);
        }
      }
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membersihkan model error');
    } finally {
      setPruning(false);
    }
  };

  const handleRemoveSingleModel = async (provAlias: string, modelId: string) => {
    const key = `${provAlias}/${modelId}`;
    setRemovingModelId(key);
    try {
      const res = await apiPost<{ message: string; state: ManagerState }>(
        '/api/models/remove',
        { provider: provAlias, model: modelId }
      );
      qc.setQueryData(['manager-state'], res.state);
      void qc.invalidateQueries({ queryKey: ['manager-catalog'] });
      setHistory((prev) => prev.filter((h) => !(h.alias === provAlias && h.model === modelId)));
      const updated = combineProviders(res.state).find((p) => p.alias === provAlias);
      if (updated && model === modelId) {
        setModel(updated.ocModels[0] || updated.ddModel || '');
      }
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus model');
    } finally {
      setRemovingModelId(null);
    }
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!baseURL.trim() || !model.trim()) {
      notify('Pilih provider, Base URL, dan ID model terlebih dahulu.');
      return;
    }
    setRunning(true);
    try {
      const res = await apiPost<ProbeResponse>(
        '/api/test',
        {
          alias: selectedAlias,
          baseURL: baseURL.trim(),
          model: model.trim(),
          prompt: prompt.trim(),
        },
        true
      );
      const entry: PlaygroundRun = {
        id: `${Date.now()}`,
        time: new Date().toLocaleTimeString('id-ID'),
        alias: selectedAlias || 'custom',
        model: model.trim(),
        prompt: prompt.trim(),
        result: res,
      };
      setHistory((prev) => [entry, ...prev]);
      notify(res.ok ? `Respons diterima dalam ${res.latency_ms} ms` : `Gagal: HTTP ${res.http_status}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengirim permintaan uji');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Panel Konfigurasi Uji */}
      <Card className="xl:col-span-5">
        <CardHeader
          title="Uji Koneksi & Latensi Model"
          description="Kirim prompt nyata menggunakan kredensial lokal yang tersimpan di backend Rust."
        />
        <CardBody>
          {providers.length === 0 && !stateQuery.isLoading ? (
            <div
              className="p-4 text-xs"
              style={{
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
              }}
            >
              Belum ada provider terdaftar. Anda tetap dapat menguji endpoint publik tanpa key atau mendaftarkan provider terlebih dahulu di menu Provider Terdaftar.
            </div>
          ) : null}

          <form onSubmit={handleRun} className="mt-2 space-y-4">
            {providers.length > 0 && (
              <FormField id="pg-provider" label="Provider Terdaftar (otomatis memakai API key lokal)">
                <RadixSelect
                  id="pg-provider"
                  value={selectedAlias}
                  onValueChange={handleSelectProvider}
                  options={providers.map((p) => ({
                    value: p.alias,
                    label: `${p.alias} (${p.name})`,
                  }))}
                />
              </FormField>
            )}

            <FormField id="pg-url" label="Base URL Endpoint">
              <TextInput
                id="pg-url"
                type="url"
                value={baseURL}
                onChange={(e) => setBaseURL(e.target.value)}
                placeholder="https://api.groq.com/openai/v1"
                required
              />
            </FormField>

            <FormField id="pg-model" label="ID Model">
              <div className="flex flex-col gap-2 sm:flex-row">
                <TextInput
                  id="pg-model"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="openai/gpt-oss-120b"
                  required
                  className="flex-1"
                />
                {selectedAlias && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={pruning}
                    onClick={handlePruneProviderModels}
                    title="Uji semua model provider ini secara paralel dan hapus yang gagal / non-chat"
                  >
                    <Broom size={15} />
                    <span>Bersihkan Error</span>
                  </Button>
                )}
              </div>
              {suggestedModels.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {suggestedModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setModel(m)}
                      className="font-mono-num min-h-8 px-2.5 py-1 text-xs"
                      style={{
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: model === m ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        color: model === m ? 'var(--accent-ink)' : 'var(--ink-secondary)',
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </FormField>

            <FormField id="pg-prompt" label="Prompt Pengujian">
              <TextareaInput
                id="pg-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                required
              />
            </FormField>

            <Button type="submit" loading={running} className="w-full">
              <PaperPlaneRight size={16} />
              <span>Kirim &amp; Ukur Latensi</span>
            </Button>
          </form>
        </CardBody>
      </Card>

      {/* Panel Hasil & Perbandingan Latensi */}
      <Card className="xl:col-span-7">
        <CardHeader
          title={`Riwayat Pengujian Sesi Ini (${history.length})`}
          description="Bandingkan waktu respons HTTP, token, dan kualitas jawaban antar provider secara langsung."
          action={
            history.length > 0 ? (
              <Button variant="ghost" size="sm" onClick={() => setHistory([])}>
                <Trash size={15} />
                <span>Bersihkan</span>
              </Button>
            ) : undefined
          }
        />
        <CardBody>
          {history.length === 0 ? (
            <div
              className="p-10 text-center"
              style={{
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--bg-subtle)',
              }}
            >
              <p className="font-display text-sm font-bold">Belum Ada Permintaan Uji</p>
              <p className="mt-1 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                Pilih salah satu provider di kiri lalu klik Kirim &amp; Ukur Latensi untuk melihat respons mentah dan kecepatannya.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="space-y-3 p-4"
                  style={{
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--bg-subtle)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.result.ok ? (
                        <CheckCircle size={16} style={{ color: 'var(--status-ok)' }} />
                      ) : (
                        <WarningCircle size={16} style={{ color: 'var(--status-danger)' }} />
                      )}
                      <span className="font-mono-num text-xs font-bold">
                        {item.alias}/{item.model}
                      </span>
                      <Badge tone={item.result.ok ? 'success' : 'danger'}>
                        HTTP {item.result.http_status || 'ERR'}
                      </Badge>
                    </div>

                    <div className="font-mono-num flex items-center gap-3 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                      <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--ink-primary)' }}>
                        <Clock size={14} />
                        <span>{formatInt(item.result.latency_ms)} ms</span>
                      </span>
                      <span>{item.time}</span>
                      {!item.result.ok && item.alias && item.alias !== 'custom' && (
                        <Button
                          variant="danger"
                          size="sm"
                          loading={removingModelId === `${item.alias}/${item.model}`}
                          onClick={() => handleRemoveSingleModel(item.alias, item.model)}
                        >
                          <Trash size={13} />
                          <span>Hapus Model</span>
                        </Button>
                      )}
                    </div>
                  </div>

                  <div
                    className="p-3 text-xs"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface)',
                    }}
                  >
                    <p className="mb-1 text-[11px] font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                      Balasan Endpoint
                    </p>
                    <p className="font-mono-num whitespace-pre-wrap break-words text-xs">
                      {item.result.ok ? item.result.reply : item.result.message}
                    </p>
                  </div>

                  {item.result.usage && (
                    <div className="font-mono-num flex flex-wrap gap-4 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                      {item.result.usage.prompt_tokens !== undefined && (
                        <span>Prompt: {formatInt(item.result.usage.prompt_tokens)} tok</span>
                      )}
                      {item.result.usage.completion_tokens !== undefined && (
                        <span>Completion: {formatInt(item.result.usage.completion_tokens)} tok</span>
                      )}
                      {item.result.usage.total_tokens !== undefined && (
                        <span>Total: {formatInt(item.result.usage.total_tokens)} tok</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
