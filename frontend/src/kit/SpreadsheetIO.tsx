import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle,
  DownloadSimple,
  FileXls,
  UploadSimple,
  WarningCircle,
} from '@phosphor-icons/react';
import { Button } from './Button';
import { Badge } from './Card';
import { DataTable } from './DataTable';
import { Modal } from './Overlay';

export function exportRowsToXlsx(
  filename: string,
  sheetName: string,
  rows: Record<string, string | number | boolean | null | undefined>[]
) {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  const safeName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(workbook, safeName);
}

export function exportRowsToCsv(
  filename: string,
  rows: Record<string, string | number | boolean | null | undefined>[]
) {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(worksheet);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export async function parseSpreadsheetFile(
  file: File
): Promise<Record<string, unknown>[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return [];
  const worksheet = workbook.Sheets[firstSheet];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
  });
}

export interface ImportedRecordRow {
  title: string;
  category: string;
  owner: string;
  priority: 'rendah' | 'normal' | 'tinggi';
  notes: string;
}

interface PreviewRow extends ImportedRecordRow {
  id: string;
  rowNumber: number;
  error?: string;
}

interface ImportSpreadsheetModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (items: ImportedRecordRow[]) => Promise<void>;
}

function normalizePriority(raw: string): 'rendah' | 'normal' | 'tinggi' | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) return 'normal';
  if (clean === 'rendah' || clean === 'low') return 'rendah';
  if (clean === 'normal' || clean === 'medium') return 'normal';
  if (clean === 'tinggi' || clean === 'high') return 'tinggi';
  return null;
}

export function ImportSpreadsheetModal({
  open,
  onClose,
  onConfirm,
}: ImportSpreadsheetModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const validRows = useMemo(() => rows.filter((r) => !r.error), [rows]);
  const invalidCount = rows.length - validRows.length;

  const previewColumns: ColumnDef<PreviewRow, unknown>[] = [
    {
      accessorKey: 'rowNumber',
      header: '#',
      cell: ({ row }) => (
        <span className="font-mono-num text-xs" style={{ color: 'var(--ink-secondary)' }}>
          {row.original.rowNumber}
        </span>
      ),
    },
    {
      accessorKey: 'title',
      header: 'Judul',
      cell: ({ row }) => (
        <span className="text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
          {row.original.title || '(Kosong)'}
        </span>
      ),
    },
    {
      accessorKey: 'category',
      header: 'Kategori',
      cell: ({ row }) => <span className="text-xs">{row.original.category}</span>,
    },
    {
      accessorKey: 'owner',
      header: 'Penanggung Jawab',
      cell: ({ row }) => <span className="text-xs">{row.original.owner}</span>,
    },
    {
      accessorKey: 'priority',
      header: 'Prioritas',
      cell: ({ row }) => <Badge tone="neutral">{row.original.priority}</Badge>,
    },
    {
      id: 'validation',
      header: 'Status Validasi',
      cell: ({ row }) =>
        row.original.error ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--status-danger)' }}>
            <WarningCircle size={14} weight="regular" />
            {row.original.error}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--status-ok)' }}>
            <CheckCircle size={14} weight="regular" />
            Valid
          </span>
        ),
    },
  ];

  const handleFile = async (file: File) => {
    setParseError(null);
    setFileName(file.name);
    try {
      const rawRows = await parseSpreadsheetFile(file);
      if (rawRows.length === 0) {
        setRows([]);
        setParseError('Berkas tidak memiliki baris data. Pastikan baris pertama berisi header kolom.');
        return;
      }

      const mapped: PreviewRow[] = rawRows.map((raw, idx) => {
        const getVal = (keys: string[]) => {
          for (const k of keys) {
            const match = Object.keys(raw).find(
              (rk) => rk.trim().toLowerCase() === k.toLowerCase()
            );
            if (match !== undefined) return String(raw[match] ?? '').trim();
          }
          return '';
        };

        const title = getVal(['judul', 'title', 'nama']);
        const category = getVal(['kategori', 'category']) || 'Operasional';
        const owner = getVal(['penanggung_jawab', 'owner', 'pic']) || 'Tim Impor';
        const rawPriority = getVal(['prioritas', 'priority']);
        const priority = normalizePriority(rawPriority);
        const notes = getVal(['catatan', 'notes', 'keterangan']);

        let error: string | undefined;
        if (title.length < 3) {
          error = 'Judul minimal 3 karakter';
        } else if (!priority) {
          error = `Prioritas tidak dikenal ("${rawPriority}")`;
        }

        return {
          id: `imp-${idx}`,
          rowNumber: idx + 2,
          title,
          category,
          owner,
          priority: priority ?? 'normal',
          notes,
          error,
        };
      });

      setRows(mapped);
    } catch {
      setRows([]);
      setParseError('Gagal membaca berkas. Pastikan format adalah .xlsx, .xls, atau .csv yang valid.');
    }
  };

  const handleDownloadTemplate = () => {
    exportRowsToXlsx('template-impor-data.xlsx', 'Data', [
      {
        judul: 'Audit Kinerja Server Q4',
        kategori: 'Infrastruktur',
        penanggung_jawab: 'Tim Platform',
        prioritas: 'tinggi',
        catatan: 'Contoh baris valid untuk impor massal',
      },
      {
        judul: 'Pembaruan Dokumentasi API',
        kategori: 'Engineering',
        penanggung_jawab: 'Tim Backend',
        prioritas: 'normal',
        catatan: 'Sinkronisasi endpoint terbaru',
      },
    ]);
  };

  const handleImportSubmit = async () => {
    if (validRows.length === 0) return;
    setSubmitting(true);
    try {
      await onConfirm(
        validRows.map(({ title, category, owner, priority, notes }) => ({
          title,
          category,
          owner,
          priority,
          notes,
        }))
      );
      setRows([]);
      setFileName(null);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Impor Data Excel (.xlsx) & CSV"
      subtitle="Unggah berkas spreadsheet untuk pratinjau dan validasi baris sebelum disimpan ke backend Rust."
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
            Kolom yang dikenali:{' '}
            <code className="font-mono-num break-words">judul, kategori, penanggung_jawab, prioritas, catatan</code>
          </p>
          <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={handleDownloadTemplate}>
            <DownloadSimple size={15} weight="regular" />
            <span>Unduh Template .xlsx</span>
          </Button>
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex w-full flex-col items-center justify-center gap-2 p-4 text-center transition-colors hover:bg-[var(--bg-hover)] sm:p-6"
          style={{
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--bg-subtle)',
          }}
        >
          <FileXls size={28} weight="regular" style={{ color: 'var(--accent-ink)' }} />
          <p className="max-w-full break-all text-xs font-semibold" style={{ color: 'var(--ink-primary)' }}>
            {fileName ? `Berkas dipilih: ${fileName}` : 'Klik untuk memilih berkas .xlsx, .xls, atau .csv'}
          </p>
          <p className="text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
            Maksimal 500 baris per sekali impor
          </p>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
              e.target.value = '';
            }}
          />
        </button>

        {parseError && (
          <div
            className="flex items-start gap-2 p-3 text-xs font-medium"
            style={{
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--status-danger-soft)',
              color: 'var(--status-danger)',
            }}
          >
            <WarningCircle size={16} weight="regular" className="mt-0.5 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {rows.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="success">{validRows.length} Baris Valid</Badge>
              {invalidCount > 0 && (
                <Badge tone="danger">{invalidCount} Baris Gagal Validasi (dilewati)</Badge>
              )}
            </div>
            <div className="kit-scroll-subtle max-h-56 overflow-y-auto sm:max-h-60" style={{ borderRadius: 'var(--radius-md)' }}>
              <DataTable
                columns={previewColumns}
                data={rows}
                selectable={false}
                hideToolbar
                hidePagination
                embedded
              />
            </div>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button variant="outline" className="w-full sm:w-auto" onClick={onClose}>
            Batal
          </Button>
          <Button
            variant="primary"
            className="w-full sm:w-auto"
            loading={submitting}
            disabled={validRows.length === 0}
            onClick={handleImportSubmit}
          >
            <UploadSimple size={15} weight="regular" />
            <span>Impor {validRows.length} Baris Valid</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
