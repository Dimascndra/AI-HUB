import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as RadixCheckboxPrimitive from '@radix-ui/react-checkbox';
import {
  ArrowsDownUp,
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUp,
  Check,
  Columns,
} from '@phosphor-icons/react';
import { Button } from './Button';
import { RadixSelect } from './FormControls';

interface DataTableProps<T extends { id: string }> {
  columns: ColumnDef<T, unknown>[];
  data: T[];
  loading?: boolean;
  selectable?: boolean;
  hideToolbar?: boolean;
  hidePagination?: boolean;
  embedded?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  bulkActions?: (selectedRows: T[], clearSelection: () => void) => ReactNode;
}

function TableCheckbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <RadixCheckboxPrimitive.Root
      checked={checked}
      onCheckedChange={onChange}
      aria-label={label}
      className="flex h-5 w-5 items-center justify-center transition-colors"
      style={{
        borderRadius: 'var(--radius-sm)',
        backgroundColor: checked ? 'var(--accent-fill)' : 'var(--bg-hover)',
        color: 'var(--accent-on-fill)',
      }}
    >
      <RadixCheckboxPrimitive.Indicator>
        <Check size={13} weight="bold" />
      </RadixCheckboxPrimitive.Indicator>
    </RadixCheckboxPrimitive.Root>
  );
}

export function DataTable<T extends { id: string }>({
  columns,
  data,
  loading = false,
  selectable = true,
  hideToolbar = false,
  hidePagination = false,
  embedded = false,
  emptyTitle = 'Belum ada data.',
  emptyDescription = 'Tambahkan baris baru untuk mengisi tabel ini.',
  emptyAction,
  bulkActions,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});

  const tableColumns: ColumnDef<T, unknown>[] = selectable
    ? [
        {
          id: '__select',
          enableSorting: false,
          enableHiding: false,
          header: ({ table }) => (
            <TableCheckbox
              checked={table.getIsAllPageRowsSelected()}
              onChange={() => table.toggleAllPageRowsSelected()}
              label="Pilih semua baris"
            />
          ),
          cell: ({ row }) => (
            <TableCheckbox
              checked={row.getIsSelected()}
              onChange={() => row.toggleSelected()}
              label="Pilih baris ini"
            />
          ),
        },
        ...columns,
      ]
    : columns;

  const table = useReactTable({
    data,
    columns: tableColumns,
    getRowId: (row) => row.id,
    state: {
      sorting,
      columnVisibility,
      rowSelection,
    },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: {
      pagination: { pageSize: 8 },
    },
  });

  if (loading) {
    return (
      <div
        className="kit-card p-6 text-center text-sm sm:p-10"
        style={{ color: 'var(--ink-secondary)' }}
        role="status"
      >
        Memuat data tabel...
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="kit-card p-6 text-center sm:p-10">
        <p className="font-display text-base font-bold sm:text-lg" style={{ color: 'var(--ink-primary)' }}>
          {emptyTitle}
        </p>
        <p className="mx-auto mt-1.5 max-w-md text-xs sm:text-sm" style={{ color: 'var(--ink-secondary)' }}>
          {emptyDescription}
        </p>
        {emptyAction && <div className="mt-4">{emptyAction}</div>}
      </div>
    );
  }

  const selectedRows = table
    .getSelectedRowModel()
    .rows.map((row) => row.original);

  return (
    <div className={embedded ? 'overflow-hidden' : 'kit-card overflow-hidden'}>
      {/* Meta bar */}
      {!hideToolbar && (
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-3 sm:gap-3 sm:px-5 sm:py-3.5"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {selectedRows.length > 0 ? (
              <>
                <span className="font-mono-num text-xs font-semibold" style={{ color: 'var(--accent-ink)' }}>
                  {selectedRows.length} baris dipilih
                </span>
                {bulkActions?.(selectedRows, () => setRowSelection({}))}
              </>
            ) : (
              <span className="font-mono-num text-xs" style={{ color: 'var(--ink-secondary)' }}>
                Menampilkan {table.getRowModel().rows.length} dari {data.length} baris
              </span>
            )}
          </div>

          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <Button size="sm" variant="outline">
                <Columns size={15} weight="regular" />
                <span>Kolom</span>
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={6} collisionPadding={12} className="kit-popover z-50 w-48 p-1.5">
                {table
                  .getAllColumns()
                  .filter((col) => col.getCanHide())
                  .map((col) => (
                    <DropdownMenu.CheckboxItem
                      key={col.id}
                      checked={col.getIsVisible()}
                      onCheckedChange={(v) => col.toggleVisibility(Boolean(v))}
                      className="flex min-h-9 cursor-pointer items-center justify-between px-2.5 text-xs font-medium outline-none hover:bg-[var(--bg-hover)]"
                      style={{ borderRadius: 'var(--radius-sm)', color: 'var(--ink-primary)' }}
                    >
                      <span className="capitalize">{col.id}</span>
                      {col.getIsVisible() && (
                        <Check size={14} weight="regular" style={{ color: 'var(--accent-ink)' }} />
                      )}
                    </DropdownMenu.CheckboxItem>
                  ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      )}

      {/* Borderless Tonal Table */}
      <div className="kit-scroll-subtle overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr
                key={headerGroup.id}
                className="text-xs uppercase tracking-wider"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  return (
                    <th key={header.id} className="whitespace-nowrap px-3.5 py-3 font-semibold sm:px-5 sm:py-3.5">
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1.5 uppercase tracking-wider transition-colors hover:text-[var(--ink-primary)]"
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc' ? (
                            <CaretUp size={13} weight="regular" />
                          ) : sorted === 'desc' ? (
                            <CaretDown size={13} weight="regular" />
                          ) : (
                            <ArrowsDownUp size={13} weight="regular" opacity={0.55} />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row, idx) => (
              <tr
                key={row.id}
                className="transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: row.getIsSelected()
                    ? 'var(--accent-soft)'
                    : idx % 2 === 1
                      ? 'var(--bg-subtle)'
                      : 'transparent',
                }}
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="px-3.5 py-3 sm:px-5 sm:py-3.5">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar */}
      {!hidePagination && (
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-3 text-xs sm:gap-3 sm:px-5 sm:py-3.5"
          style={{ color: 'var(--ink-secondary)' }}
        >
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="font-mono-num">
              <span className="sm:hidden">
                Hal {table.getState().pagination.pageIndex + 1}/{Math.max(1, table.getPageCount())}
              </span>
              <span className="hidden sm:inline">
                Halaman {table.getState().pagination.pageIndex + 1} dari{' '}
                {Math.max(1, table.getPageCount())}
              </span>
            </span>
            <div className="w-[88px] sm:w-24">
              <RadixSelect
                value={String(table.getState().pagination.pageSize)}
                onValueChange={(v) => table.setPageSize(Number(v))}
                options={[
                  { value: '5', label: '5 / hal' },
                  { value: '8', label: '8 / hal' },
                  { value: '20', label: '20 / hal' },
                ]}
              />
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Button
              size="sm"
              variant="outline"
              aria-label="Halaman sebelumnya"
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
              className="px-2.5 sm:px-3"
            >
              <CaretLeft size={14} weight="regular" />
              <span className="hidden sm:inline">Sebelumnya</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-label="Halaman berikutnya"
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
              className="px-2.5 sm:px-3"
            >
              <span className="hidden sm:inline">Berikutnya</span>
              <CaretRight size={14} weight="regular" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
