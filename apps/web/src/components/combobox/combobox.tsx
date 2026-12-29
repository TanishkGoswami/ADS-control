import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button as AriaButton,
  ComboBox as AriaComboBox,
  Group as AriaGroup,
  Input as AriaInput,
  ListBox as AriaListBox,
  ListBoxItem as AriaListBoxItem,
  Popover as AriaPopover,
} from 'react-aria-components';
import type {
  ComboBoxProps as AriaComboBoxProps,
  Key,
  ListBoxItemProps as AriaListBoxItemProps,
} from 'react-aria-components';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface ComboBoxOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface ComboBoxProps<T extends object>
  extends Omit<AriaComboBoxProps<T>, 'children' | 'className'> {
  label?: React.ReactNode;
  placeholder?: string;
  leadingIcon?: React.ComponentType<{ className?: string }>;
  emptyMessage?: React.ReactNode;
  className?: string;
  popoverClassName?: string;
  children: React.ReactNode | ((item: T) => React.ReactNode);
}

/**
 * BoardUI-style searchable ComboBox built on React Aria.
 */
export function ComboBox<T extends object>({
  label,
  placeholder = 'Select…',
  leadingIcon: LeadingIcon,
  emptyMessage = 'No results found',
  className,
  popoverClassName,
  children,
  ...props
}: ComboBoxProps<T>) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const [fieldWidth, setFieldWidth] = useState<number>();

  useEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    const sync = () => setFieldWidth(el.offsetWidth);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <AriaComboBox
      allowsEmptyCollection
      menuTrigger="focus"
      {...props}
      className={cn('group flex flex-col gap-1', className)}
    >
      {({ isOpen, isDisabled }) => (
        <>
          {label ? (
            <span className="text-[11px] font-semibold text-[#475569]">{label}</span>
          ) : null}
          <AriaGroup
            ref={fieldRef}
            className={cn(
              'flex h-[34px] w-full items-center gap-1.5 rounded-md border border-[#cfd6de] bg-white px-2.5 text-[12px] text-[#0f172a] outline-none transition-colors',
              'hover:border-[#94a3b8]',
              'focus-within:border-[#0064e0] focus-within:ring-2 focus-within:ring-[#0064e0]/15',
              isDisabled && 'cursor-not-allowed bg-[#f8fafc] text-[#94a3b8] opacity-80',
            )}
          >
            {LeadingIcon ? <LeadingIcon className="h-3.5 w-3.5 shrink-0 text-[#64748b]" /> : null}
            <AriaInput
              placeholder={placeholder}
              className="min-w-0 flex-1 bg-transparent text-[12px] text-[#0f172a] placeholder:text-[#64748b] outline-none disabled:cursor-not-allowed"
            />
            <AriaButton
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[#64748b] outline-none transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              aria-label="Toggle options"
            >
              <ChevronDown
                className={cn(
                  'h-3.5 w-3.5 transition-transform duration-150',
                  isOpen && 'rotate-180',
                )}
              />
            </AriaButton>
          </AriaGroup>

          <AriaPopover
            triggerRef={fieldRef}
            offset={4}
            style={{ minWidth: fieldWidth, width: 'max-content', maxWidth: 380 }}
            className={cn(
              'z-[110] rounded-xl border border-[#e2e8f0] bg-white p-1 shadow-[0_12px_32px_rgba(15,23,42,0.12)] outline-none',
              popoverClassName,
            )}
          >
            <AriaListBox
              renderEmptyState={() => (
                <div className="px-2.5 py-2 text-[12px] text-[#64748b]">{emptyMessage}</div>
              )}
              className="max-h-[248px] overflow-y-auto overscroll-contain outline-none flex flex-col gap-0.5"
            >
              {children}
            </AriaListBox>
          </AriaPopover>
        </>
      )}
    </AriaComboBox>
  );
}

export interface ComboBoxItemProps extends Omit<AriaListBoxItemProps, 'children'> {
  children?: React.ReactNode;
}

export function ComboBoxItem({ className, children, ...props }: ComboBoxItemProps) {
  return (
    <AriaListBoxItem
      {...props}
      className={(state) =>
        cn(
          'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[12px] text-[#0f172a] outline-none transition-colors',
          state.isFocused && 'bg-[#f1f5f9]',
          state.isSelected && 'bg-[#eff6ff] font-medium text-[#0052b8]',
          state.isDisabled && 'cursor-not-allowed text-[#94a3b8]',
          typeof className === 'function' ? className(state) : className,
        )
      }
    >
      {({ isSelected }) => (
        <>
          <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
          {isSelected ? <Check className="h-3.5 w-3.5 shrink-0 text-[#0064e0]" /> : null}
        </>
      )}
    </AriaListBoxItem>
  );
}

export interface SimpleComboBoxProps {
  value: string;
  onChange: (value: string) => void;
  options: ComboBoxOption[];
  placeholder?: string;
  label?: React.ReactNode;
  ariaLabel?: string;
  disabled?: boolean;
  searchable?: boolean;
  className?: string;
  emptyMessage?: string;
}

/**
 * Drop-in BoardUI ComboBox replacement for native `<select>` elements.
 * Supports typeahead filtering, keyboard navigation, and optional descriptions.
 */
export function SimpleComboBox({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  label,
  ariaLabel,
  disabled = false,
  searchable = true,
  className,
  emptyMessage = 'No matching options',
}: SimpleComboBoxProps) {
  const normalized = useMemo(
    () => options.map((opt) => ({ ...opt, id: opt.value === '' ? '__ALL__' : opt.value })),
    [options],
  );
  const selectedKey = value === '' ? '__ALL__' : value;

  return (
    <ComboBox
      label={label}
      aria-label={ariaLabel || (typeof label === 'string' ? label : placeholder)}
      placeholder={placeholder}
      leadingIcon={searchable ? Search : undefined}
      defaultItems={normalized}
      items={normalized}
      selectedKey={normalized.some((o) => o.id === selectedKey) ? selectedKey : null}
      onSelectionChange={(key: Key | null) => {
        if (key === null) return;
        const next = String(key);
        onChange(next === '__ALL__' ? '' : next);
      }}
      isDisabled={disabled}
      emptyMessage={emptyMessage}
      className={className}
    >
      {(item) => (
        <ComboBoxItem id={item.id} textValue={item.label} isDisabled={item.disabled}>
          <div className="min-w-0">
            <div className="truncate">{item.label}</div>
            {item.description ? (
              <div className="truncate text-[10.5px] font-normal text-[#64748b]">
                {item.description}
              </div>
            ) : null}
          </div>
        </ComboBoxItem>
      )}
    </ComboBox>
  );
}
