import { useEffect, type ReactNode } from 'react';
import { AlertTriangle, Loader2, ShieldAlert, X } from 'lucide-react';

export interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  subtitle?: string;
  message: ReactNode;
  warningText?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'primary';
  loading?: boolean;
  loadingLabel?: string;
  icon?: ReactNode;
}

/**
 * Reusable Clinical Precision confirmation dialog with Level 3 elevation, backdrop blur, and theme-safe alert callout.
 */
export function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  subtitle,
  message,
  warningText,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  loading = false,
  loadingLabel = 'Processing...',
  icon,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const defaultIcon =
    variant === 'danger' ? <ShieldAlert size={20} /> : <AlertTriangle size={20} />;

  const confirmBtnClass =
    variant === 'danger' ? 'btn btn--danger' : 'btn btn--primary';

  return (
    <div
      className="modal-overlay"
      style={{ zIndex: 1100 }}
      onClick={() => !loading && onClose()}
    >
      <div
        className="modal ui-confirm-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal__header ui-confirm-modal__header">
          <div className="ui-confirm-modal__title-wrap">
            <div className={`ui-confirm-modal__icon ui-confirm-modal__icon--${variant}`}>
              {icon || defaultIcon}
            </div>
            <div>
              <h2 className="modal__title">{title}</h2>
              {subtitle && <p className="modal__subtitle">{subtitle}</p>}
            </div>
          </div>

          <button
            type="button"
            className="modal__close"
            onClick={() => !loading && onClose()}
            disabled={loading}
            aria-label={cancelLabel}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal__body">
          <div className="ui-confirm-modal__message">{message}</div>

          {warningText && (
            <div className={`ui-confirm-modal__callout ui-confirm-modal__callout--${variant}`}>
              {warningText}
            </div>
          )}
        </div>

        <div className="modal__footer ui-confirm-modal__footer">
          <button
            type="button"
            className="btn btn--secondary"
            onClick={onClose}
            disabled={loading}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={confirmBtnClass}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? (
              <>
                <Loader2 size={15} className="spinner" />
                <span>{loadingLabel}</span>
              </>
            ) : (
              <span>{confirmLabel}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
