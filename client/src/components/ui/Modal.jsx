import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button, cn } from './primitives';

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md', solid = false }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' }[size];

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-[#1b1d3a]/30 backdrop-blur-md animate-fade-up" role="presentation" aria-hidden="true" onClick={onClose} />
      <div
        className={cn(
          'glass-strong relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[32px] animate-scale-in sm:rounded-[32px]',
          width,
          // Near-opaque panel for content-dense dialogs (e.g. the calendar).
          solid && '!bg-white/95 !backdrop-blur-xl dark:!bg-ink/95'
        )}
      >
        <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-6">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm muted">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="btn-icon btn-ghost -mr-2 -mt-1">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-4">{children}</div>
        {/* Wraps instead of overflowing: long button labels on a narrow phone
            drop to a second row rather than off the left edge. */}
        {footer && <div className={cn('flex flex-wrap justify-end gap-2 border-t px-4 py-4 dark:border-white/10 sm:px-6', solid ? 'border-black/5' : 'border-white/60')}>{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title = 'Are you sure?', text, confirmText = 'Confirm', danger = true, loading }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
            {confirmText}
          </Button>
        </>
      }
    >
      {text && <p className="text-sm muted">{text}</p>}
    </Modal>
  );
}
