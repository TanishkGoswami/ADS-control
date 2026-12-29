import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react';
import {
  Button as AriaButton,
  Dialog as AriaDialog,
  DialogTrigger as AriaDialogTrigger,
  Popover as AriaPopover,
} from 'react-aria-components';
import { cn } from '../../lib/utils';

export type DropdownVariant = 'comfortable' | 'compact';

const DropdownVariantContext = createContext<DropdownVariant>('comfortable');

export interface DropdownProps {
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  children: ReactNode;
}

/**
 * BoardUI-style composable popover menu built on React Aria DialogTrigger/Popover.
 */
export function Dropdown({ isOpen: controlledOpen, onOpenChange, children }: DropdownProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = controlledOpen ?? uncontrolledOpen;

  const setOpen = (next: boolean) => {
    setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  return (
    <AriaDialogTrigger isOpen={isOpen} onOpenChange={setOpen}>
      {children}
    </AriaDialogTrigger>
  );
}

export function DropdownTrigger({ className, ...props }: ComponentProps<typeof AriaButton>) {
  return (
    <AriaButton
      {...props}
      className={cn(
        'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#0064e0]/25',
        className as string,
      )}
    />
  );
}

export interface DropdownPopoverProps
  extends Pick<ComponentProps<typeof AriaPopover>, 'placement' | 'offset' | 'crossOffset'> {
  'aria-label': string;
  className?: string;
  dialogClassName?: string;
  variant?: DropdownVariant;
  children: ReactNode;
}

export function DropdownPopover({
  'aria-label': ariaLabel,
  placement = 'bottom end',
  offset = 6,
  crossOffset,
  className,
  dialogClassName,
  variant = 'comfortable',
  children,
}: DropdownPopoverProps) {
  return (
    <AriaPopover
      placement={placement}
      offset={offset}
      crossOffset={crossOffset}
      className={cn(
        'z-[110] origin-top rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_14px_38px_rgba(15,23,42,0.14)] outline-none transition duration-150 ease-out',
        'data-[entering]:opacity-0 data-[entering]:scale-95 data-[exiting]:opacity-0 data-[exiting]:scale-95',
        variant === 'compact' ? 'w-[240px] rounded-[14px] p-1.5' : 'w-[266px] p-2.5',
        className,
      )}
    >
      <AriaDialog
        aria-label={ariaLabel}
        className={cn('flex flex-col gap-1 outline-none', dialogClassName)}
      >
        <DropdownVariantContext.Provider value={variant}>
          {children}
        </DropdownVariantContext.Provider>
      </AriaDialog>
    </AriaPopover>
  );
}

export interface DropdownGroupProps {
  label?: string;
  className?: string;
  children: ReactNode;
}

export function DropdownGroup({ label, className, children }: DropdownGroupProps) {
  const compact = useContext(DropdownVariantContext) === 'compact';
  return (
    <div
      className={cn(
        'flex w-full flex-col',
        compact ? 'gap-0.5' : 'gap-1',
        label && 'pt-1',
        className,
      )}
    >
      {label ? (
        <span className="px-2 pb-0.5 text-[11px] font-semibold uppercase tracking-[0.03em] text-[#64748b]">
          {label}
        </span>
      ) : null}
      <div className="flex w-full flex-col gap-0.5">{children}</div>
    </div>
  );
}

export interface DropdownItemProps {
  selected?: boolean;
  danger?: boolean;
  onSelect?: () => void;
  className?: string;
  children: ReactNode;
}

export function DropdownItem({ selected, danger, onSelect, className, children }: DropdownItemProps) {
  const compact = useContext(DropdownVariantContext) === 'compact';
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2 rounded-lg text-left text-[12px] font-medium outline-none transition-colors',
        compact ? 'px-2 py-1.5' : 'p-2',
        danger
          ? 'text-rose-700 hover:bg-rose-50'
          : selected
            ? 'bg-[#eff6ff] text-[#0052b8]'
            : 'text-[#0f172a] hover:bg-[#f1f5f9]',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function DropdownDivider({ className }: { className?: string }) {
  const compact = useContext(DropdownVariantContext) === 'compact';
  return (
    <div
      role="separator"
      className={cn(
        'h-px shrink-0 bg-[#eef1f4]',
        compact ? '-mx-1.5 my-1' : '-mx-2.5 my-1.5',
        className,
      )}
    />
  );
}
