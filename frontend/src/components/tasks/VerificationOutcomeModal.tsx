import { AlertCircle, CheckCircle2, History, ShieldCheck, UserCheck, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { VerificationTaskItem } from '../../services';

interface VerificationOutcomeModalProps {
  alert: VerificationTaskItem | null;
  isOpen: boolean;
  saving: boolean;
  onClose: () => void;
  onSelectOutcome: (
    workOrderId: string,
    processId: string,
    outcome: 'SUCCESS' | 'REWORK' | 'REPETITION',
  ) => void;
}

/**
 * Outcome selection modal for resolving Internal or External verification steps.
 */
export function VerificationOutcomeModal({
  alert,
  isOpen,
  saving,
  onClose,
  onSelectOutcome,
}: VerificationOutcomeModalProps) {
  const { t } = useTranslation();

  if (!isOpen || !alert) {
    return null;
  }

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => !saving && onClose()}>
      <div className="modal" style={{ maxWidth: '400px', width: '90%' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal__header" style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border)' }}>
          <div>
            <h2 className="modal__title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <ShieldCheck size={20} style={{ color: '#8B5CF6' }} />
              <span>{t('dashboard.verifyWorkOrder')}</span>
            </h2>
            <p className="modal__subtitle">{t('dashboard.selectOutcome')}</p>
          </div>
          <button className="modal__close" onClick={() => !saving && onClose()} aria-label={t('common.close')}>
            <X size={20} />
          </button>
        </div>

        <div className="modal__body" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div
            style={{
              padding: '0.75rem 1rem',
              borderRadius: '8px',
              backgroundColor: 'var(--bg-card, #F3F4F6)',
              border: '1px solid var(--border)',
              fontSize: '0.8rem',
              color: 'var(--text-secondary)',
              marginBottom: '0.5rem',
            }}
          >
            {t('dashboard.order')}: <strong>{alert.folioNumber} ({alert.patient})</strong>
            <br />
            {t('dashboard.verificationStage')}:{' '}
            <strong>
              {alert.type === 'INTERNAL'
                ? t('workOrders.internalVerification', { defaultValue: 'Verification (Internal)' })
                : t('workOrders.externalVerification', { defaultValue: 'Verification (External)' })}
            </strong>
          </div>

          {alert.type === 'EXTERNAL' && (
            <div
              style={{
                padding: '0.85rem 1rem',
                borderRadius: '10px',
                backgroundColor:
                  alert.externalDoctorStatus === 'SUCCESS'
                    ? 'rgba(16, 185, 129, 0.08)'
                    : 'rgba(239, 68, 68, 0.08)',
                border: `1px solid ${
                  alert.externalDoctorStatus === 'SUCCESS'
                    ? 'rgba(16, 185, 129, 0.3)'
                    : 'rgba(239, 68, 68, 0.3)'
                }`,
                fontSize: '0.825rem',
                marginBottom: '0.5rem',
              }}
            >
              <div
                style={{
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  color: alert.externalDoctorStatus === 'SUCCESS' ? '#10B981' : '#EF4444',
                  marginBottom: alert.externalDoctorNotes ? '6px' : '0',
                }}
              >
                <UserCheck size={16} />
                <span>
                  {t('dashboard.doctorSubmittedFeedback')}:{' '}
                  <strong>
                    {alert.externalDoctorStatus
                      ? t(`enums.externalDoctorStatus.${alert.externalDoctorStatus}`, {
                          defaultValue: alert.externalDoctorStatus,
                        })
                      : t('dashboard.awaitingDoctorResponse')}
                  </strong>
                </span>
              </div>
              {alert.externalDoctorNotes && (
                <div
                  style={{
                    fontSize: '0.8rem',
                    color: 'var(--text-primary)',
                    padding: '6px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--bg-surface, #FFFFFF)',
                    border: '1px solid var(--border)',
                    marginTop: '4px',
                  }}
                >
                  <strong>{t('dashboard.doctorNotes')}:</strong> &ldquo;{alert.externalDoctorNotes}&rdquo;
                </div>
              )}
            </div>
          )}

          <p style={{ margin: '0 0 0.5rem 0', fontSize: '0.875rem', fontWeight: 600 }}>
            {alert.type === 'EXTERNAL' ? t('dashboard.adminDecisionNotice') : t('dashboard.selectTheOutcome')}
          </p>

          <button
            type="button"
            className="btn"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              backgroundColor: 'rgba(16, 185, 129, 0.12)',
              color: '#10B981',
              border: '1px solid rgba(16, 185, 129, 0.25)',
              padding: '0.75rem',
              fontWeight: 600,
              fontSize: '0.875rem',
              width: '100%',
              borderRadius: '8px',
              cursor: saving ? 'not-allowed' : 'pointer',
            }}
            disabled={saving}
            onClick={() => onSelectOutcome(alert.workOrderId, alert.id, 'SUCCESS')}
          >
            <CheckCircle2 size={18} /> {t('dashboard.approveSuccess')}
          </button>

          <button
            type="button"
            className="btn"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              backgroundColor: 'rgba(239, 68, 68, 0.12)',
              color: '#EF4444',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              padding: '0.75rem',
              fontWeight: 600,
              fontSize: '0.875rem',
              width: '100%',
              borderRadius: '8px',
              cursor: saving ? 'not-allowed' : 'pointer',
            }}
            disabled={saving}
            onClick={() => onSelectOutcome(alert.workOrderId, alert.id, 'REWORK')}
          >
            <AlertCircle size={18} /> {t('dashboard.flagRework')}
          </button>

          <button
            type="button"
            className="btn"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              backgroundColor: 'rgba(217, 70, 239, 0.12)',
              color: '#D946EF',
              border: '1px solid rgba(217, 70, 239, 0.25)',
              padding: '0.75rem',
              fontWeight: 600,
              fontSize: '0.875rem',
              width: '100%',
              borderRadius: '8px',
              cursor: saving ? 'not-allowed' : 'pointer',
            }}
            disabled={saving}
            onClick={() => onSelectOutcome(alert.workOrderId, alert.id, 'REPETITION')}
          >
            <History size={18} /> {t('dashboard.flagRepetition')}
          </button>
        </div>

        <div className="modal__footer" style={{ padding: '1rem 1.5rem', display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}
