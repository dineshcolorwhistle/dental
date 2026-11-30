import { Check, Eye, Play, UserCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { VerificationTaskItem } from '../../services';
import { WhatsAppIcon } from '../SendWhatsAppModal';
import type { TaskWhatsAppPayload } from './types';

interface VerificationTaskCardProps {
  alert: VerificationTaskItem;
  currentUserId?: string;
  currentUserRole?: string;
  onViewWO: (workOrderId: string) => void;
  onOpenWhatsApp: (payload: TaskWhatsAppPayload) => void;
  onStartVerification: (workOrderId: string, processId: string) => void;
  onTriggerOutcome: (alert: VerificationTaskItem) => void;
}

/**
 * Shared verification task card supporting Internal & External verification workflows.
 */
export function VerificationTaskCard({
  alert,
  currentUserId,
  currentUserRole,
  onViewWO,
  onOpenWhatsApp,
  onStartVerification,
  onTriggerOutcome,
}: VerificationTaskCardProps) {
  const { t } = useTranslation();

  const isNotStarted = alert.status === 'NOT_STARTED';
  const isPaused = alert.status === 'PAUSED';
  const isInternal = alert.type === 'INTERNAL';
  const isExternal = alert.type === 'EXTERNAL';
  const isAssigned = isExternal
    ? currentUserRole === 'ADMIN' || currentUserRole === 'OWNER' || currentUserRole === 'SUPER_ADMIN'
    : alert.technicianId === currentUserId || currentUserRole === 'SUPER_ADMIN';

  return (
    <article className="dash-task-card">
      <div>
        <div className="dash-task-card__badges">
          <span className="dash-chip dash-chip--folio">{alert.folioNumber}</span>
          <span className="dash-chip dash-chip--violet">
            {isInternal ? t('enums.verificationType.INTERNAL') : t('enums.verificationType.EXTERNAL')}
          </span>
          <span className={`dash-chip ${isNotStarted ? 'dash-chip--neutral' : 'dash-chip--warning'}`}>
            <span className="dash-chip__dot" aria-hidden="true" />
            {isNotStarted
              ? t('enums.processStatus.NOT_STARTED')
              : isPaused
                ? t('enums.processStatus.PAUSED')
                : t('enums.processStatus.IN_PROGRESS')}
          </span>
          {alert.externalDoctorStatus && (
            <span
              className={`dash-chip ${
                alert.externalDoctorStatus === 'SUCCESS' ? 'dash-chip--success' : 'dash-chip--danger'
              }`}
            >
              {t(`enums.externalDoctorStatus.${alert.externalDoctorStatus}`, {
                defaultValue: alert.externalDoctorStatus,
              })}
            </span>
          )}
        </div>

        <h3 className="dash-task-card__patient" title={alert.patient || ''} style={{ marginTop: '0.625rem' }}>
          {alert.patient || '—'}
        </h3>
        <div className="dash-task-card__meta" style={{ marginTop: '0.25rem' }}>
          <UserCheck size={13} />
          <span>
            {t('dashboard.assignedEvaluator')}: <strong>{alert.assignedTo}</strong>
          </span>
        </div>
      </div>

      <div className="dash-task-process-box">
        <span className="dash-task-process-box__label dash-task-process-box__label--violet">
          {t('dashboard.verificationStageLabel', { defaultValue: 'Verification Stage:' })}
        </span>
        <span className="dash-task-process-box__name">
          {isInternal
            ? t('workOrders.internalVerification', { defaultValue: 'Verification (Internal)' })
            : t('workOrders.externalVerification', { defaultValue: 'Verification (External)' })}
        </span>
      </div>

      {alert.externalDoctorNotes && (
        <div className="dash-task-notes" title={alert.externalDoctorNotes}>
          <strong>{t('dashboard.doctorNotes')}:</strong> {alert.externalDoctorNotes}
        </div>
      )}

      <div className="dash-task-card__actions">
        <div className="dash-task-card__actions-left">
          <button
            type="button"
            className="dash-btn-ghost"
            onClick={() => onViewWO(alert.workOrderId)}
          >
            <Eye size={13} />
            <span>{t('dashboard.viewWO')}</span>
          </button>

          {(alert.type === 'EXTERNAL' || !alert.technicianId) && Boolean(alert.doctorPhone) && (
            <button
              type="button"
              className="dash-btn-wa"
              title={t('dashboard.sendWhatsApp', { defaultValue: 'Send WhatsApp' })}
              onClick={() =>
                onOpenWhatsApp({
                  recipientName: alert.doctorName || alert.assignedTo || 'Doctor',
                  recipientPhone: alert.doctorPhone || '',
                  workOrderData: {
                    workOrderId: alert.workOrderId,
                    folioNumber: alert.folioNumber,
                    boxNumber: alert.boxNumber,
                  },
                })
              }
            >
              <WhatsAppIcon size={14} />
              <span>WhatsApp</span>
            </button>
          )}
        </div>

        {isAssigned && (
          <div className="dash-task-card__actions-right">
            {isNotStarted ? (
              <button
                type="button"
                className="dash-btn-violet"
                onClick={() => onStartVerification(alert.workOrderId, alert.id)}
              >
                <Play size={12} />
                <span>{t('dashboard.startVerification')}</span>
              </button>
            ) : (
              <button
                type="button"
                className="dash-btn-success"
                onClick={() => onTriggerOutcome(alert)}
              >
                <Check size={12} />
                <span>{t('dashboard.endVerification')}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
