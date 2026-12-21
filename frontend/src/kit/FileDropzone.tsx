import { useCallback, useEffect, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { CloudArrowUp, Eye, FileText, Trash } from '@phosphor-icons/react';
import { Button } from './Button';
import { Modal } from './Overlay';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface PreviewEntry {
  file: File;
  url: string;
}

interface FileDropzoneProps {
  onFilesChange?: (files: File[]) => void;
  maxFiles?: number;
}

export function FileDropzone({ onFilesChange, maxFiles = 5 }: FileDropzoneProps) {
  const [entries, setEntries] = useState<PreviewEntry[]>([]);
  const [previewing, setPreviewing] = useState<PreviewEntry | null>(null);

  useEffect(() => {
    return () => {
      entries.forEach((e) => URL.revokeObjectURL(e.url));
    };
  }, [entries]);

  const onDrop = useCallback(
    (accepted: File[]) => {
      setEntries((prev) => {
        const added = accepted.map((file) => ({
          file,
          url: URL.createObjectURL(file),
        }));
        const next = [...prev, ...added].slice(0, maxFiles);
        onFilesChange?.(next.map((e) => e.file));
        return next;
      });
    },
    [maxFiles, onFilesChange]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    maxFiles,
  });

  const removeFile = (idx: number) => {
    setEntries((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.url);
      const next = prev.filter((_, i) => i !== idx);
      onFilesChange?.(next.map((e) => e.file));
      return next;
    });
  };

  const clearAll = () => {
    entries.forEach((e) => URL.revokeObjectURL(e.url));
    setEntries([]);
    onFilesChange?.([]);
  };

  return (
    <div className="space-y-3">
      <div
        {...getRootProps()}
        className="flex min-h-32 cursor-pointer flex-col items-center justify-center p-4 text-center transition-colors sm:min-h-36 sm:p-6"
        style={{
          borderRadius: 'var(--radius-md)',
          backgroundColor: isDragActive ? 'var(--accent-soft)' : 'var(--bg-subtle)',
        }}
      >
        <input {...getInputProps()} />
        <CloudArrowUp
          size={28}
          weight="regular"
          style={{ color: isDragActive ? 'var(--accent-ink)' : 'var(--ink-secondary)' }}
        />
        <p className="mt-2 text-xs font-semibold sm:text-sm" style={{ color: 'var(--ink-primary)' }}>
          {isDragActive
            ? 'Lepaskan berkas di sini...'
            : 'Tarik & lepas gambar / PDF ke sini, atau klik untuk memilih'}
        </p>
        <p className="mt-1 text-[11px] sm:text-xs" style={{ color: 'var(--ink-secondary)' }}>
          Mendukung pratinjau langsung Lightbox (maksimal {maxFiles} berkas)
        </p>
      </div>

      {entries.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono-num" style={{ color: 'var(--ink-secondary)' }}>
              {entries.length} berkas siap diunggah
            </span>
            <Button size="sm" variant="ghost" onClick={clearAll}>
              Bersihkan Semua
            </Button>
          </div>
          <ul className="space-y-2">
            {entries.map((entry, idx) => (
              <li
                key={`${entry.file.name}-${idx}`}
                className="flex items-center justify-between gap-2.5 px-3 py-2.5 sm:gap-3 sm:px-3.5"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-subtle)',
                }}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  {entry.file.type.startsWith('image/') ? (
                    <img
                      src={entry.url}
                      alt={entry.file.name}
                      className="h-9 w-9 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <FileText size={18} weight="regular" className="shrink-0" style={{ color: 'var(--accent-ink)' }} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
                      {entry.file.name}
                    </p>
                    <p className="font-mono-num truncate text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                      {formatBytes(entry.file.size)} | {entry.file.type || 'file'}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Pratinjau ${entry.file.name}`}
                    onClick={() => setPreviewing(entry)}
                  >
                    <Eye size={15} weight="regular" />
                  </Button>
                  <button
                    type="button"
                    aria-label={`Hapus ${entry.file.name}`}
                    onClick={() => removeFile(idx)}
                    className="flex h-10 w-10 items-center justify-center transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ borderRadius: 'var(--radius-sm)', color: 'var(--ink-secondary)' }}
                  >
                    <Trash size={15} weight="regular" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Lightbox Preview Modal */}
      <Modal
        open={previewing !== null}
        onClose={() => setPreviewing(null)}
        title={previewing?.file.name ?? 'Pratinjau Berkas'}
        subtitle={
          previewing
            ? `${formatBytes(previewing.file.size)} | ${previewing.file.type || 'Dokumen'}`
            : undefined
        }
      >
        {previewing && (
          <div className="space-y-4">
            {previewing.file.type.startsWith('image/') ? (
              <img
                src={previewing.url}
                alt={previewing.file.name}
                className="max-h-[60dvh] w-full rounded object-contain sm:max-h-96"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              />
            ) : previewing.file.type === 'application/pdf' ? (
              <iframe
                src={previewing.url}
                title={previewing.file.name}
                className="h-[55dvh] w-full rounded sm:h-96"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              />
            ) : (
              <div
                className="p-6 text-center text-xs sm:p-8 sm:text-sm"
                style={{
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                Pratinjau langsung tersedia untuk berkas gambar (PNG/JPG/WebP) dan PDF.
              </div>
            )}
            <div className="flex justify-end">
              <a
                href={previewing.url}
                download={previewing.file.name}
                className="inline-flex min-h-10 w-full items-center justify-center px-4 text-xs font-semibold sm:w-auto"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--accent-fill)',
                  color: 'var(--accent-on-fill)',
                }}
              >
                Unduh Berkas
              </a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
