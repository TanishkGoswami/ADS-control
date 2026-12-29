import type { ReactNode } from 'react';
import {
  Dialog as AriaDialog,
  DialogTrigger as AriaDialogTrigger,
  Modal as AriaModal,
  ModalOverlay as AriaModalOverlay,
} from 'react-aria-components';
import type { DialogRenderProps, ModalOverlayProps } from 'react-aria-components';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

export type DrawerPlacement = 'start' | 'end' | 'top' | 'bottom';
export type DrawerSize = 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<DrawerSize, string> = {
  sm: 'max-w-[340px]',
  md: 'max-w-[440px]',
  lg: 'max-w-[600px]',
};

const PLACEMENT_OVERLAY: Record<DrawerPlacement, string> = {
  end: 'justify-end',
  start: 'justify-start',
  bottom: 'items-end',
  top: 'items-start',
};

const PLACEMENT_MODAL: Record<DrawerPlacement, string> = {
  end: 'h-full',
  start: 'h-full',
  bottom: 'max-h-[85%] w-full',
  top: 'max-h-[85%] w-full',
};

export interface DrawerProps extends Omit<ModalOverlayProps, 'children' | 'className' | 'style'> {
  placement?: DrawerPlacement;
  size?: DrawerSize;
  'aria-label'?: string;
  className?: string;
  overlayClassName?: string;
  children: ReactNode | ((renderProps: DialogRenderProps) => ReactNode);
}

/**
 * BoardUI-style floating Drawer built on React Aria ModalOverlay.
 * Slides in cleanly from the edge with focus trapping and Escape/backdrop dismiss.
 */
export function Drawer({
  placement = 'end',
  size = 'lg',
  'aria-label': ariaLabel,
  className,
  overlayClassName,
  isDismissable = true,
  children,
  ...props
}: DrawerProps) {
  const isSide = placement === 'start' || placement === 'end';

  return (
    <AriaModalOverlay
      {...props}
      isDismissable={isDismissable}
      className={cn(
        'fixed inset-0 z-[100] flex p-2 sm:p-3 bg-black/35 backdrop-blur-[1px] transition-opacity duration-200',
        'data-[entering]:opacity-0 data-[exiting]:opacity-0',
        PLACEMENT_OVERLAY[placement],
        overlayClassName,
      )}
    >
      <AriaModal
        className={cn(
          'relative flex w-full flex-col outline-none transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]',
          placement === 'end' && 'data-[entering]:translate-x-full data-[exiting]:translate-x-full',
          placement === 'start' && 'data-[entering]:-translate-x-full data-[exiting]:-translate-x-full',
          placement === 'bottom' && 'data-[entering]:translate-y-full data-[exiting]:translate-y-full',
          placement === 'top' && 'data-[entering]:-translate-y-full data-[exiting]:-translate-y-full',
          PLACEMENT_MODAL[placement],
          isSide && SIZE_CLASSES[size],
        )}
      >
        <AriaDialog
          aria-label={ariaLabel}
          className={cn(
            'flex h-full flex-col overflow-hidden rounded-2xl border border-[#e4e7eb] bg-white shadow-[0_24px_60px_rgba(15,23,42,0.22)] outline-none',
            className,
          )}
        >
          {children}
        </AriaDialog>
      </AriaModal>
    </AriaModalOverlay>
  );
}

export interface DrawerHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  onClose?: () => void;
  className?: string;
}

export function DrawerHeader({ title, description, badge, onClose, className }: DrawerHeaderProps) {
  return (
    <header
      className={cn(
        'flex shrink-0 items-start justify-between gap-3 border-b border-[#e4e7eb] bg-[#fafbfc] px-5 py-4',
        className,
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-bold text-[#0f172a] truncate">{title}</h2>
          {badge}
        </div>
        {description ? <p className="mt-0.5 text-xs text-[#64748b] truncate">{description}</p> : null}
      </div>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close drawer"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-[#64748b] transition-colors hover:border-[#e2e8f0] hover:bg-white hover:text-[#0f172a]"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </header>
  );
}

export interface DrawerBodyProps {
  children: ReactNode;
  className?: string;
}

export function DrawerBody({ children, className }: DrawerBodyProps) {
  return (
    <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4', className)}>
      {children}
    </div>
  );
}

export function DrawerFooter({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <footer
      className={cn(
        'flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#e4e7eb] bg-[#fafbfc] px-5 py-3',
        className,
      )}
    >
      {children}
    </footer>
  );
}

export { AriaDialogTrigger as DrawerTrigger };
