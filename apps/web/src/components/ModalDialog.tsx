import React from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { AlertDialog, Modal, ModalFooter, ModalHeader } from './modal/modal';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  confirmLabel?: string;
  cancelText?: string;
  variant?: 'danger' | 'warning' | 'info';
  onConfirm: () => void;
  onCancel: () => void;
  isLoading?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmText,
  confirmLabel,
  cancelText = 'Cancel',
  variant = 'danger',
  onConfirm,
  onCancel,
  isLoading = false,
}) => {
  const resolvedConfirmText = confirmLabel || confirmText || 'Confirm';
  const mappedVariant = variant === 'info' ? 'default' : variant;

  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open && !isLoading) onCancel();
      }}
      title={title}
      description={message}
      variant={mappedVariant}
      icon={variant === 'info' ? Info : AlertTriangle}
      confirmLabel={resolvedConfirmText}
      cancelLabel={cancelText}
      isPending={isLoading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
};

interface NotificationModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  type?: 'success' | 'error' | 'info';
  onClose: () => void;
}

export const NotificationModal: React.FC<NotificationModalProps> = ({
  isOpen,
  title,
  message,
  type = 'info',
  onClose,
}) => {
  const icon = type === 'success' ? CheckCircle2 : type === 'error' ? AlertTriangle : Info;
  const tone = type === 'success' ? 'success' : type === 'error' ? 'danger' : 'info';

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="sm"
    >
      <ModalHeader title={title} description={message} icon={icon} tone={tone} onClose={onClose} />
      <ModalFooter>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-9 items-center justify-center rounded-lg bg-[#0064e0] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#0052b8]"
        >
          OK
        </button>
      </ModalFooter>
    </Modal>
  );
};
