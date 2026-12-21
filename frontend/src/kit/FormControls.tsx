import { forwardRef, useState } from 'react';
import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import * as RadixSelectPrimitive from '@radix-ui/react-select';
import * as RadixCheckboxPrimitive from '@radix-ui/react-checkbox';
import * as RadixSliderPrimitive from '@radix-ui/react-slider';
import * as RadixSwitchPrimitive from '@radix-ui/react-switch';
import * as RadixRadioGroup from '@radix-ui/react-radio-group';
import * as Popover from '@radix-ui/react-popover';
import { DayPicker } from 'react-day-picker';
import { CalendarBlank, CaretDown, Check } from '@phosphor-icons/react';

interface FieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}

export function FormField({ id, label, hint, error, children }: FieldProps) {
  return (
    <div>
      <label
        htmlFor={id}
        className="block text-xs font-semibold"
        style={{ color: 'var(--ink-secondary)' }}
      >
        {label}
      </label>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p className="mt-1 text-xs font-medium" style={{ color: 'var(--status-danger)' }}>
          {error}
        </p>
      ) : (
        hint && (
          <p className="mt-1 text-xs" style={{ color: 'var(--ink-secondary)' }}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export const TextInput = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement>
>(function TextInput({ className = '', style, ...props }, ref) {
  return (
    <input
      ref={ref}
      className={`min-h-11 w-full border-0 px-3 text-sm outline-none transition-colors ${className}`}
      style={{
        borderRadius: 'var(--radius-sm)',
        backgroundColor: 'var(--bg-subtle)',
        color: 'var(--ink-primary)',
        ...style,
      }}
      {...props}
    />
  );
});

export function SelectInput({
  className = '',
  style,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`min-h-11 w-full border-0 px-3 text-sm outline-none ${className}`}
      style={{
        borderRadius: 'var(--radius-sm)',
        backgroundColor: 'var(--bg-subtle)',
        color: 'var(--ink-primary)',
        ...style,
      }}
      {...props}
    >
      {children}
    </select>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

interface RadixSelectProps {
  id?: string;
  value: string;
  onValueChange: (val: string) => void;
  options: SelectOption[];
  placeholder?: string;
}

export function RadixSelect({
  id,
  value,
  onValueChange,
  options,
  placeholder = 'Pilih opsi...',
}: RadixSelectProps) {
  return (
    <RadixSelectPrimitive.Root value={value} onValueChange={onValueChange}>
      <RadixSelectPrimitive.Trigger
        id={id}
        className="flex min-h-11 w-full items-center justify-between gap-2 border-0 px-3 text-left text-sm outline-none transition-colors focus-visible:shadow-none"
        style={{
          borderRadius: 'var(--radius-sm)',
          backgroundColor: 'var(--bg-subtle)',
          color: 'var(--ink-primary)',
        }}
      >
        <RadixSelectPrimitive.Value placeholder={placeholder} />
        <RadixSelectPrimitive.Icon>
          <CaretDown size={15} weight="regular" style={{ color: 'var(--ink-secondary)' }} />
        </RadixSelectPrimitive.Icon>
      </RadixSelectPrimitive.Trigger>
      <RadixSelectPrimitive.Portal>
        <RadixSelectPrimitive.Content
          position="popper"
          sideOffset={6}
          className="kit-popover z-50 w-[var(--radix-select-trigger-width)] overflow-hidden p-1.5"
        >
          <RadixSelectPrimitive.Viewport>
            {options.map((opt) => (
              <RadixSelectPrimitive.Item
                key={opt.value}
                value={opt.value}
                className="flex min-h-10 cursor-pointer items-center justify-between px-3 text-sm outline-none data-[highlighted]:bg-[var(--accent-soft)] data-[highlighted]:text-[var(--accent-ink)]"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--ink-primary)',
                }}
              >
                <RadixSelectPrimitive.ItemText>{opt.label}</RadixSelectPrimitive.ItemText>
                <RadixSelectPrimitive.ItemIndicator>
                  <Check size={15} weight="regular" style={{ color: 'var(--accent-ink)' }} />
                </RadixSelectPrimitive.ItemIndicator>
              </RadixSelectPrimitive.Item>
            ))}
          </RadixSelectPrimitive.Viewport>
        </RadixSelectPrimitive.Content>
      </RadixSelectPrimitive.Portal>
    </RadixSelectPrimitive.Root>
  );
}

export const TextareaInput = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function TextareaInput({ className = '', style, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={`w-full border-0 p-3 text-sm leading-relaxed outline-none transition-colors ${className}`}
      style={{
        borderRadius: 'var(--radius-sm)',
        backgroundColor: 'var(--bg-subtle)',
        color: 'var(--ink-primary)',
        ...style,
      }}
      {...props}
    />
  );
});

interface RadixCheckboxProps {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
}

export function RadixCheckbox({
  id,
  checked,
  onCheckedChange,
  label,
}: RadixCheckboxProps) {
  return (
    <div className="inline-flex min-h-10 items-center gap-2.5">
      <RadixCheckboxPrimitive.Root
        id={id}
        checked={checked}
        onCheckedChange={(v) => onCheckedChange(v === true)}
        className="flex h-5 w-5 shrink-0 items-center justify-center transition-colors"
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
      <label
        htmlFor={id}
        className="cursor-pointer text-sm select-none"
        style={{ color: 'var(--ink-primary)' }}
      >
        {label}
      </label>
    </div>
  );
}

interface RadixSliderProps {
  value: number;
  onValueChange: (val: number) => void;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel?: string;
}

export function RadixSlider({
  value,
  onValueChange,
  min = 0,
  max = 100,
  step = 1,
  ariaLabel = 'Slider nilai',
}: RadixSliderProps) {
  return (
    <RadixSliderPrimitive.Root
      value={[value]}
      onValueChange={(vals) => onValueChange(vals[0] ?? value)}
      min={min}
      max={max}
      step={step}
      aria-label={ariaLabel}
      className="relative flex h-6 w-full touch-none items-center select-none"
    >
      <RadixSliderPrimitive.Track
        className="relative h-2 grow overflow-hidden rounded-full"
        style={{ backgroundColor: 'var(--bg-subtle)' }}
      >
        <RadixSliderPrimitive.Range
          className="absolute h-full rounded-full"
          style={{ backgroundColor: 'var(--accent-fill)' }}
        />
      </RadixSliderPrimitive.Track>
      <RadixSliderPrimitive.Thumb
        className="block h-5 w-5 cursor-pointer rounded-full shadow-md transition-transform hover:scale-110"
        style={{
          backgroundColor: 'var(--accent-fill)',
        }}
      />
    </RadixSliderPrimitive.Root>
  );
}

interface RadixRadioCardsProps {
  value: string;
  onValueChange: (val: string) => void;
  options: SelectOption[];
  ariaLabel?: string;
}

export function RadixRadioCards({
  value,
  onValueChange,
  options,
  ariaLabel = 'Pilihan radio',
}: RadixRadioCardsProps) {
  return (
    <RadixRadioGroup.Root
      value={value}
      onValueChange={onValueChange}
      aria-label={ariaLabel}
      className="grid grid-cols-3 gap-2"
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <RadixRadioGroup.Item
            key={opt.value}
            value={opt.value}
            className="min-h-11 cursor-pointer px-3 text-xs font-semibold transition-colors"
            style={{
              borderRadius: 'var(--radius-sm)',
              backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
              color: active ? 'var(--accent-ink)' : 'var(--ink-primary)',
            }}
          >
            {opt.label}
          </RadixRadioGroup.Item>
        );
      })}
    </RadixRadioGroup.Root>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}

export function Switch({ checked, onChange, label, description }: SwitchProps) {
  return (
    <div
      className="flex min-h-11 w-full items-center justify-between gap-4 border-0 px-4 py-3"
      style={{
        borderRadius: 'var(--radius-md)',
        backgroundColor: 'var(--bg-subtle)',
      }}
    >
      <div>
        <p className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
          {label}
        </p>
        {description && (
          <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
            {description}
          </p>
        )}
      </div>
      <RadixSwitchPrimitive.Root
        checked={checked}
        onCheckedChange={onChange}
        aria-label={label}
        className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors"
        style={{
          backgroundColor: checked ? 'var(--accent-fill)' : 'var(--bg-hover)',
        }}
      >
        <RadixSwitchPrimitive.Thumb
          className={`block h-4 w-4 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </RadixSwitchPrimitive.Root>
    </div>
  );
}

interface DatePickerProps {
  id?: string;
  value: Date | undefined;
  onChange: (date: Date | undefined) => void;
  placeholder?: string;
}

export function DatePicker({
  id,
  value,
  onChange,
  placeholder = 'Pilih tanggal...',
}: DatePickerProps) {
  const [open, setOpen] = useState(false);

  const formatted = value
    ? new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      }).format(value)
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
            color: formatted ? 'var(--ink-primary)' : 'var(--ink-secondary)',
          }}
        >
          <span>{formatted ?? placeholder}</span>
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
            mode="single"
            selected={value}
            onSelect={(d) => {
              onChange(d);
              setOpen(false);
            }}
            classNames={{
              months: 'flex flex-col',
              month_caption: 'flex justify-center py-1 text-sm font-bold',
              nav: 'flex items-center justify-between mb-2',
              button_previous:
                'h-8 w-8 inline-flex items-center justify-center rounded hover:bg-[var(--bg-hover)]',
              button_next:
                'h-8 w-8 inline-flex items-center justify-center rounded hover:bg-[var(--bg-hover)]',
              month_grid: 'w-full border-collapse',
              weekdays: 'grid grid-cols-7 text-center text-[11px] font-semibold text-[var(--ink-secondary)] mb-1',
              week: 'grid grid-cols-7',
              day: 'h-9 w-9 flex items-center justify-center text-xs rounded-[6px] hover:bg-[var(--bg-hover)]',
              day_button: 'h-full w-full flex items-center justify-center cursor-pointer',
              selected: 'bg-[var(--accent-fill)] text-[var(--accent-on-fill)] font-bold',
              today: 'border border-[var(--accent-fill)] font-semibold',
              outside: 'opacity-40',
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
