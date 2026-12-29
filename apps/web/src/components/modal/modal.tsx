import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useId,
  useLayoutEffect,
  useState,
} from 'react';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import {
  Dialog as AriaDialog,
  DialogTrigger as AriaDialogTrigger,
  Heading as AriaHeading,
  Modal as AriaModal,
  ModalOverlay as AriaModalOverlay,
  OverlayTriggerStateContext,
  Pressable,
} from 'react-aria-components';
import type { DialogRenderProps, DialogTriggerProps, ModalOverlayProps } from 'react-aria-components';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { cn } from '../../lib/utils';

type IconComponent = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-[400px]',
  md: 'max-w-[480px]',
  lg: 'max-w-[640px]',
  xl: 'max-w-[800px]',
};

const ICON_TONES = {
  default: 'bg-[#f1f5f9] text-[#475569]',
  danger: 'bg-rose-50 text-rose-600',
  warning: 'bg-amber-50 text-amber-600',
  success: 'bg-emerald-50 text-emerald-600',
  info: 'bg-blue-50 text-[#0064e0]',
};

interface ModalContextValue {
  descriptionId: string;
  setDescribed: (described: boolean) => void;
}

const ModalContext = createContext<ModalContextValue | null>(null);

export function useModalClose() {
  const state = useContext(OverlayTriggerStateContext);
  return () => state?.close();
}

export interface ModalTriggerProps extends Omit<DialogTriggerProps, 'children'> {
  children: ReactNode;
}

export function ModalTrigger({ children, ...props }: ModalTriggerProps) {
  const [trigger, ...rest] = Children.toArray(children);
  return (
    <AriaDialogTrigger {...props}>
      {isValidElement(trigger) ? (
        <Pressable>{trigger as ReactElement<Record<string, unknown>, string>}</Pressable>
      ) : (
        trigger
      )}
      {rest}
    </AriaDialogTrigger>
  );
}

export interface ModalProps extends Omit<ModalOverlayProps, 'children' | 'className' | 'style'> {
  size?: ModalSize;
  role?: 'dialog' | 'alertdialog';
  'aria-label'?: string;
  className?: string;
  overlayClassName?: string;
  children: ReactNode | ((renderProps: DialogRenderProps) => ReactNode);
}

/**
 * BoardUI-style centered Modal built on React Aria ModalOverlay.
 * Traps focus, locks background scroll, and dismisses with Escape or backdrop click.
 */
export function Modal({
  size = 'md',
  role,
  'aria-label': ariaLabel,
  className,
  overlayClassName,
  isDismissable = true,
  children,
  ...props
}: ModalProps) {
  return (
    <AriaModalOverlay
      {...props}
      isDismissable={isDismissable}
      className={cn(
        'fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-black/45 backdrop-blur-[1px]',
        'transition-opacity duration-200 ease-out data-[entering]:opacity-0 data-[exiting]:opacity-0',
        overlayClassName,
      )}
    >
      <AriaModal
        className={cn(
          'relative flex max-h-full w-full flex-col outline-none',
          'transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]',
          'data-[entering]:opacity-0 data-[entering]:scale-95',
          'data-[exiting]:opacity-0 data-[exiting]:scale-95',
          SIZE_CLASSES[size],
        )}
      >
        <ModalDialog role={role} aria-label={ariaLabel} className={className}>
          {children}
        </ModalDialog>
      </AriaModal>
    </AriaModalOverlay>
  );
}

export interface ModalDialogProps {
  role?: 'dialog' | 'alertdialog';
  'aria-label'?: string;
  className?: string;
  children: ReactNode | ((renderProps: DialogRenderProps) => ReactNode);
}

export function ModalDialog({ role, 'aria-label': ariaLabel, className, children }: ModalDialogProps) {
  const descriptionId = useId();
  const [described, setDescribed] = useState(false);

  return (
    <AriaDialog
      role={role}
      aria-label={ariaLabel}
      aria-describedby={described ? descriptionId : undefined}
      className={cn(
        'flex min-h-0 flex-col gap-3 overflow-clip rounded-2xl border border-[#e4e7eb] bg-white py-5 shadow-[0_24px_60px_rgba(15,23,42,0.22)] outline-none',
        className,
      )}
    >
      {(renderProps) => (
        <ModalContext.Provider value={{ descriptionId, setDescribed }}>
          {typeof children === 'function' ? children(renderProps) : children}
        </ModalContext.Provider>
      )}
    </AriaDialog>
  );
}

export interface ModalHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: IconComponent;
  tone?: 'default' | 'danger' | 'warning' | 'success' | 'info';
  showCloseButton?: boolean;
  closeLabel?: string;
  onClose?: () => void;
  className?: string;
  children?: ReactNode;
}

export function ModalHeader({
  title,
  description,
  icon: Icon,
  tone = 'default',
  showCloseButton = true,
  closeLabel = 'Close',
  onClose,
  className,
  children,
}: ModalHeaderProps) {
  const context = useContext(ModalContext);
  const closeContext = useModalClose();
  const close = onClose ?? closeContext;
  const setDescribed = context?.setDescribed;
  const hasDescription = description != null && description !== false;

  useLayoutEffect(() => {
    if (!hasDescription || !setDescribed) return;
    setDescribed(true);
    return () => setDescribed(false);
  }, [hasDescription, setDescribed]);

  return (
    <div className={cn('flex shrink-0 items-start gap-3 px-5', className)}>
      <div className="flex min-w-0 flex-1 flex-col">
        {Icon ? (
          <span
            className={cn(
              'mb-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
              ICON_TONES[tone],
            )}
          >
            <Icon className="h-5 w-5" aria-hidden />
          </span>
        ) : null}
        <AriaHeading slot="title" className="text-[15px] font-semibold leading-6 text-[#0f172a]">
          {title}
        </AriaHeading>
        {hasDescription ? (
          <p id={context?.descriptionId} className="mt-1 text-[13px] leading-relaxed text-[#64748b] break-words">
            {description}
          </p>
        ) : null}
        {children}
      </div>
      {showCloseButton ? (
        <button
          type="button"
          onClick={close}
          aria-label={closeLabel}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

export function ModalBody({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 text-[13px] text-[#475569]', className)}>
      {children}
    </div>
  );
}

export function ModalFooter({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'mt-1 flex shrink-0 flex-col-reverse gap-2 px-5 pt-2 sm:flex-row sm:items-center sm:justify-end',
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface AlertDialogProps
  extends Omit<ModalProps, 'children' | 'role' | 'aria-label' | 'isDismissable'> {
  title: ReactNode;
  description?: ReactNode;
  variant?: 'danger' | 'warning' | 'default';
  icon?: IconComponent | false;
  confirmLabel?: ReactNode;
  cancelLabel?: ReactNode;
  onConfirm?: () => void | Promise<unknown>;
  onCancel?: () => void;
  pendingLabel?: ReactNode;
  isConfirmDisabled?: boolean;
  isDismissable?: boolean;
  isPending?: boolean;
  children?: ReactNode;
}

/**
 * BoardUI destructive-confirm AlertDialog (`role="alertdialog"`, focus starts on Cancel,
 * no backdrop dismissal by default).
 */
export function AlertDialog({
  title,
  description,
  variant = 'danger',
  icon = AlertTriangle,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  pendingLabel,
  isConfirmDisabled = false,
  isDismissable = false,
  isPending: controlledPending,
  size = 'sm',
  children,
  ...props
}: AlertDialogProps) {
  const [internalPending, setInternalPending] = useState(false);
  const pending = controlledPending ?? internalPending;

  return (
    <Modal
      {...props}
      size={size}
      role="alertdialog"
      isDismissable={isDismissable && !pending}
      isKeyboardDismissDisabled={pending}
    >
      {({ close }) => {
        const confirm = async () => {
          if (pending) return;
          const result = onConfirm?.();
          if (!result || typeof result.then !== 'function') {
            if (!props.isOpen) close();
            return;
          }
          setInternalPending(true);
          try {
            await result;
            close();
          } catch {
            // Keep dialog open so caller can display error.
          } finally {
            setInternalPending(false);
          }
        };

        const confirmBtnStyle =
          variant === 'danger'
            ? 'bg-rose-600 hover:bg-rose-700 text-white'
            : variant === 'warning'
              ? 'bg-amber-600 hover:bg-amber-700 text-white'
              : 'bg-[#0064e0] hover:bg-[#0052b8] text-white';

        return (
          <>
            <ModalHeader
              title={title}
              description={description}
              icon={icon || undefined}
              tone={variant === 'danger' ? 'danger' : variant === 'warning' ? 'warning' : 'info'}
              showCloseButton={false}
            />
            {children ? <ModalBody>{children}</ModalBody> : null}
            <ModalFooter>
              <button
                type="button"
                autoFocus
                disabled={pending}
                onClick={() => {
                  onCancel?.();
                  close();
                }}
                className="inline-flex h-9 items-center justify-center rounded-lg border border-[#d9e0e8] bg-white px-3.5 text-xs font-medium text-[#334155] transition-colors hover:bg-[#f8fafc] disabled:opacity-50"
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                disabled={isConfirmDisabled || pending}
                aria-busy={pending || undefined}
                onClick={confirm}
                className={cn(
                  'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold shadow-sm transition-colors disabled:opacity-50',
                  confirmBtnStyle,
                )}
              >
                {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>{pending && pendingLabel ? pendingLabel : confirmLabel}</span>
              </button>
            </ModalFooter>
          </>
        );
      }}
    </Modal>
  );
}
