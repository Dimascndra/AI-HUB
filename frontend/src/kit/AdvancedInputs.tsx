import { useEffect, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { DayPicker, type DateRange } from 'react-day-picker';
import { NumericFormat, PatternFormat } from 'react-number-format';
import {
  CalendarBlank,
  CaretUpDown,
  Check,
  Code,
  Eraser,
  ListBullets,
  ListNumbers,
  MagnifyingGlass,
  TextAlignCenter,
  TextAlignLeft,
  TextB,
  TextHTwo,
  TextItalic,
  TextUnderline,
  X,
} from '@phosphor-icons/react';
import type { SelectOption } from './FormControls';

/* 1. Select2 Single (Searchable Combobox via cmdk + Radix Popover) */
interface SearchableSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
}

export function SearchableSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Pilih opsi...',
  searchPlaceholder = 'Ketik untuk mencari...',
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          className="flex min-h-11 w-full items-center justify-between gap-2 border-0 px-3 text-left text-sm outline-none transition-colors focus-visible:shadow-none"
          style={{
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-subtle)',
            color: selected ? 'var(--ink-primary)' : 'var(--ink-secondary)',
          }}
        >
          <span className="truncate">{selected?.label ?? placeholder}</span>
          <CaretUpDown size={15} weight="regular" style={{ color: 'var(--ink-secondary)' }} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="kit-popover z-50 w-[var(--radix-popover-trigger-width)] overflow-hidden p-1.5"
        >
          <Command>
            <div
              className="mb-1.5 flex items-center gap-2 px-2.5 py-1.5"
              style={{
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-subtle)',
              }}
            >
              <MagnifyingGlass size={15} weight="regular" style={{ color: 'var(--ink-secondary)' }} />
              <Command.Input
                placeholder={searchPlaceholder}
                className="min-h-8 w-full border-0 bg-transparent text-xs outline-none"
                style={{ color: 'var(--ink-primary)' }}
              />
            </div>
            <Command.List className="max-h-56 overflow-y-auto">
              <Command.Empty
                className="py-4 text-center text-xs"
                style={{ color: 'var(--ink-secondary)' }}
              >
                Tidak ditemukan.
              </Command.Empty>
              {options.map((opt) => (
                <Command.Item
                  key={opt.value}
                  value={opt.label}
                  onSelect={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  <span className="truncate">{opt.label}</span>
                  {opt.value === value && (
                    <Check size={15} weight="regular" style={{ color: 'var(--accent-ink)' }} />
                  )}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* 2. Select2 Multiple (Multi-Select Combobox with Chips) */
interface MultiSelectProps {
  id?: string;
  values: string[];
  onChange: (values: string[]) => void;
  options: SelectOption[];
  placeholder?: string;
}

export function MultiSelect({
  id,
  values,
  onChange,
  options,
  placeholder = 'Pilih satu atau lebih...',
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);

  const toggle = (val: string) => {
    if (values.includes(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <div
          id={id}
          role="combobox"
          tabIndex={0}
          aria-expanded={open}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setOpen((o) => !o);
            }
          }}
          className="flex min-h-11 w-full cursor-pointer flex-wrap items-center justify-between gap-2 border-0 px-2.5 py-1.5 text-sm outline-none"
          style={{
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-subtle)',
          }}
        >
          <div className="flex flex-1 flex-wrap gap-1.5">
            {values.length === 0 ? (
              <span className="px-1 text-sm" style={{ color: 'var(--ink-secondary)' }}>
                {placeholder}
              </span>
            ) : (
              values.map((val) => {
                const label = options.find((o) => o.value === val)?.label ?? val;
                return (
                  <span
                    key={val}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold"
                    style={{
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-ink)',
                    }}
                  >
                    <span>{label}</span>
                    <button
                      type="button"
                      aria-label={`Hapus ${label}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle(val);
                      }}
                    >
                      <X size={12} weight="regular" />
                    </button>
                  </span>
                );
              })
            )}
          </div>
          <CaretUpDown size={15} weight="regular" style={{ color: 'var(--ink-secondary)' }} />
        </div>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="kit-popover z-50 w-[var(--radix-popover-trigger-width)] overflow-hidden p-1.5"
        >
          <Command>
            <div
              className="mb-1.5 flex items-center gap-2 px-2.5 py-1.5"
              style={{
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-subtle)',
              }}
            >
              <MagnifyingGlass size={15} weight="regular" style={{ color: 'var(--ink-secondary)' }} />
              <Command.Input
                placeholder="Cari pilihan..."
                className="min-h-8 w-full border-0 bg-transparent text-xs outline-none"
                style={{ color: 'var(--ink-primary)' }}
              />
            </div>
            <Command.List className="max-h-56 overflow-y-auto">
              <Command.Empty
                className="py-4 text-center text-xs"
                style={{ color: 'var(--ink-secondary)' }}
              >
                Tidak ditemukan.
              </Command.Empty>
              {options.map((opt) => {
                const checked = values.includes(opt.value);
                return (
                  <Command.Item
                    key={opt.value}
                    value={opt.label}
                    onSelect={() => toggle(opt.value)}
                  >
                    <span className="truncate">{opt.label}</span>
                    {checked && (
                      <Check size={15} weight="regular" style={{ color: 'var(--accent-ink)' }} />
                    )}
                  </Command.Item>
                );
              })}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* 3. Date Range Picker (react-day-picker mode="range") */
interface DateRangePickerProps {
  id?: string;
  value: DateRange | undefined;
  onChange: (range: DateRange | undefined) => void;
  placeholder?: string;
}

export function DateRangePicker({
  id,
  value,
  onChange,
  placeholder = 'Pilih rentang tanggal...',
}: DateRangePickerProps) {
  const [open, setOpen] = useState(false);

  const fmt = (d: Date) =>
    new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);

  const label = value?.from
    ? value.to
      ? `${fmt(value.from)} s/d ${fmt(value.to)}`
      : fmt(value.from)
    : null;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          id={id}
          type="button"
          className="flex min-h-11 w-full items-center justify-between gap-2 border-0 px-3 text-left text-sm outline-none transition-colors focus-visible:shadow-none"
          style={{
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-subtle)',
            color: label ? 'var(--ink-primary)' : 'var(--ink-secondary)',
          }}
        >
          <span className="truncate">{label ?? placeholder}</span>
          <CalendarBlank size={16} weight="regular" style={{ color: 'var(--ink-secondary)' }} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="kit-popover z-50 p-3 text-sm"
          style={{ color: 'var(--ink-primary)' }}
        >
          <DayPicker
            mode="range"
            selected={value}
            onSelect={onChange}
            classNames={{
              months: 'flex flex-col',
              month_caption: 'flex justify-center py-1 text-sm font-bold',
              nav: 'flex items-center justify-between mb-2',
              button_previous:
                'h-8 w-8 inline-flex items-center justify-center rounded hover:bg-[var(--bg-hover)]',
              button_next:
                'h-8 w-8 inline-flex items-center justify-center rounded hover:bg-[var(--bg-hover)]',
              month_grid: 'w-full border-collapse',
              weekdays:
                'grid grid-cols-7 text-center text-[11px] font-semibold text-[var(--ink-secondary)] mb-1',
              week: 'grid grid-cols-7',
              day: 'h-9 w-9 flex items-center justify-center text-xs rounded-[6px] hover:bg-[var(--bg-hover)]',
              day_button: 'h-full w-full flex items-center justify-center cursor-pointer',
              range_start: 'bg-[var(--accent-fill)] text-[var(--accent-on-fill)] font-bold',
              range_end: 'bg-[var(--accent-fill)] text-[var(--accent-on-fill)] font-bold',
              range_middle: 'bg-[var(--accent-soft)] text-[var(--accent-ink)]',
              outside: 'opacity-40',
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* 4. Currency Input (react-number-format) */
interface CurrencyInputProps {
  id?: string;
  value: string;
  onValueChange: (val: string) => void;
  placeholder?: string;
}

export function CurrencyInput({
  id,
  value,
  onValueChange,
  placeholder = 'Rp 0',
}: CurrencyInputProps) {
  return (
    <NumericFormat
      id={id}
      value={value}
      onValueChange={(v) => onValueChange(v.value)}
      thousandSeparator="."
      decimalSeparator=","
      prefix="Rp "
      allowNegative={false}
      placeholder={placeholder}
      className="font-mono-num min-h-11 w-full border-0 px-3 text-sm outline-none"
      style={{
        borderRadius: 'var(--radius-sm)',
        backgroundColor: 'var(--bg-subtle)',
        color: 'var(--ink-primary)',
      }}
    />
  );
}

/* 5. Pattern / Mask Input (Phone, NPWP, Card, Code) */
interface PatternInputProps {
  id?: string;
  format: string;
  value: string;
  onValueChange: (val: string) => void;
  placeholder?: string;
}

export function PatternInput({
  id,
  format,
  value,
  onValueChange,
  placeholder,
}: PatternInputProps) {
  return (
    <PatternFormat
      id={id}
      format={format}
      mask="_"
      value={value}
      onValueChange={(v) => onValueChange(v.value)}
      placeholder={placeholder}
      className="font-mono-num min-h-11 w-full border-0 px-3 text-sm outline-none"
      style={{
        borderRadius: 'var(--radius-sm)',
        backgroundColor: 'var(--bg-subtle)',
        color: 'var(--ink-primary)',
      }}
    />
  );
}

/* 6. Lightweight Color Picker */
const PRESET_COLORS = ['#1d4ed8', '#047857', '#b43e25', '#be123c', '#7c3aed', '#0f172a'];

export function ColorPicker({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <label
        htmlFor={id}
        className="flex min-h-11 cursor-pointer items-center gap-2 border-0 px-3 text-xs font-semibold"
        style={{
          borderRadius: 'var(--radius-sm)',
          backgroundColor: 'var(--bg-subtle)',
          color: 'var(--ink-primary)',
        }}
      >
        <input
          id={id}
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
        />
        <span className="font-mono-num uppercase">{value}</span>
      </label>
      <div className="flex gap-1.5">
        {PRESET_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Pilih warna ${c}`}
            onClick={() => onChange(c)}
            className="h-8 w-8 rounded-full transition-transform hover:scale-110"
            style={{
              backgroundColor: c,
              transform: value === c ? 'scale(1.15)' : undefined,
              boxShadow: value === c ? '0 4px 12px rgba(0,0,0,0.25)' : undefined,
            }}
          />
        ))}
      </div>
    </div>
  );
}

/* 7. Lightweight Real WYSIWYG Rich Text Editor (Zero Markdown Symbols, Zero Heavy Bundle) */
export function RichTextEditor({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: string;
  onChange: (html: string) => void;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [showHtml, setShowHtml] = useState(false);

  useEffect(() => {
    if (editorRef.current && editorRef.current.innerHTML !== value) {
      editorRef.current.innerHTML = value;
    }
  }, [value, showHtml]);

  const exec = (cmd: string, arg?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, arg);
    if (editorRef.current) {
      onChange(editorRef.current.innerHTML);
    }
  };

  const insertInlineCode = () => {
    const sel = window.getSelection();
    const text = sel?.toString() || 'kode';
    exec(
      'insertHTML',
      `<code style="font-family:IBM Plex Mono,monospace;padding:2px 6px;border-radius:4px;background:var(--accent-soft);color:var(--accent-ink);font-size:0.85em;">${text}</code>&nbsp;`
    );
  };

  const tools = [
    { label: 'Tebal', Icon: TextB, run: () => exec('bold') },
    { label: 'Miring', Icon: TextItalic, run: () => exec('italic') },
    { label: 'Garis Bawah', Icon: TextUnderline, run: () => exec('underline') },
    { label: 'Judul H2', Icon: TextHTwo, run: () => exec('formatBlock', 'h3') },
    { label: 'Daftar Bullet', Icon: ListBullets, run: () => exec('insertUnorderedList') },
    { label: 'Daftar Nomor', Icon: ListNumbers, run: () => exec('insertOrderedList') },
    { label: 'Kode Inline', Icon: Code, run: insertInlineCode },
    { label: 'Rata Kiri', Icon: TextAlignLeft, run: () => exec('justifyLeft') },
    { label: 'Rata Tengah', Icon: TextAlignCenter, run: () => exec('justifyCenter') },
    { label: 'Bersihkan Format', Icon: Eraser, run: () => exec('removeFormat') },
  ];

  return (
    <div
      className="overflow-hidden"
      style={{
        borderRadius: 'var(--radius-md)',
        backgroundColor: 'var(--bg-subtle)',
      }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
        style={{ backgroundColor: 'var(--bg-hover)' }}
      >
        <div className="flex flex-wrap items-center gap-1">
          {tools.map(({ label, Icon, run }) => (
            <button
              key={label}
              type="button"
              title={label}
              aria-label={label}
              onMouseDown={(e) => {
                e.preventDefault();
                run();
              }}
              className="flex h-8 w-8 items-center justify-center rounded transition-colors hover:bg-[var(--bg-surface)]"
              style={{ color: 'var(--ink-primary)' }}
            >
              <Icon size={16} weight="regular" />
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowHtml((p) => !p)}
          className="px-2.5 py-1 text-xs font-semibold transition-colors"
          style={{
            borderRadius: 'var(--radius-sm)',
            color: showHtml ? 'var(--accent-ink)' : 'var(--ink-secondary)',
            backgroundColor: showHtml ? 'var(--accent-soft)' : 'var(--bg-surface)',
          }}
        >
          {showHtml ? 'Mode Visual' : 'Lihat HTML'}
        </button>
      </div>

      {showHtml ? (
        <pre
          className="font-mono-num min-h-36 overflow-x-auto whitespace-pre-wrap p-4 text-xs leading-relaxed"
          style={{ color: 'var(--ink-secondary)' }}
        >
          {value}
        </pre>
      ) : (
        <div
          id={id}
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={(e) => onChange((e.currentTarget as HTMLDivElement).innerHTML)}
          className="min-h-36 p-4 text-sm leading-relaxed outline-none [&_h3]:mb-1.5 [&_h3]:text-lg [&_h3]:font-bold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5"
          style={{ color: 'var(--ink-primary)' }}
        />
      )}
    </div>
  );
}
