import type { ReactNode } from 'react';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'default';
  loading?: boolean;
  icon?: ReactNode;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancelar',
  tone = 'default',
  loading = false,
  icon,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={() => {
        if (!loading) onCancel();
      }}
      size="sm"
      hideClose
      dismissible={!loading}
      title={
        <span className="flex items-center gap-3">
          <span
            className={
              tone === 'danger'
                ? 'flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#4a2a24] bg-danger-soft text-danger'
                : 'flex h-9 w-9 items-center justify-center rounded-[10px] border border-line-strong bg-raised text-ink-2'
            }
          >
            {icon ?? (tone === 'danger' ? <AlertTriangle className="h-4 w-4" /> : <HelpCircle className="h-4 w-4" />)}
          </span>
          {title}
        </span>
      }
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={() => void onConfirm()}
            loading={loading}
            data-autofocus="true"
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-[13.5px] leading-relaxed text-ink-3 text-pretty">{description}</div>
    </Modal>
  );
}
