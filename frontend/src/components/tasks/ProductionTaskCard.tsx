import { CheckCircle2, Eye, Pause, Play, Stethoscope } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ProductionTaskItem } from '../../services';
import { WhatsAppIcon } from '../SendWhatsAppModal';
import type { ProductionActionType, TaskWhatsAppPayload } from './types';

interface ProductionTaskCardProps {
  task: ProductionTaskItem;
  onViewWO: (workOrderId: string) => void;
  onOpenWhatsApp: (payload: TaskWhatsAppPayload) => void;
  onProductionAction: (workOrderId: string, processId: string, action: ProductionActionType) => void;
}

/**
 * Shared task card for ready/active production steps assigned to the current admin.
 */
export function ProductionTaskCard({
  task,
  onViewWO,
  onOpenWhatsApp,
  onProductionAction,
}: ProductionTaskCardProps) {
  const { t } = useTranslation();

  const isNotStarted = task.status === 'NOT_STARTED';
  const isInProgress = task.status === 'IN_PROGRESS';
  const isPaused = task.status === 'PAUSED' || (task.status === 'IN_PROGRESS' && Boolean(task.lastPausedAt));

  return (
    <article className="dash-task-card">
      <div>
        <div className="dash-task-card__badges">
          <span className="dash-chip dash-chip--folio">{task.folioNumber}</span>
          <span
            className={`dash-chip ${
              isNotStarted ? 'dash-chip--neutral' : isPaused ? 'dash-chip--warning' : 'dash-chip--info'
            }`}
          >
            <span className="dash-chip__dot" aria-hidden="true" />
            {isNotStarted
              ? t('enums.processStatus.NOT_STARTED')
              : isPaused
                ? t('enums.processStatus.PAUSED')
                : t('enums.processStatus.IN_PROGRESS')}
          </span>
          {task.isRework && (
            <span className="dash-chip dash-chip--danger">
              {t('workOrder.reworkActive', { defaultValue: 'Rework' })}
            </span>
          )}
          {task.isRepetition && (
            <span className="dash-chip dash-chip--violet">
              {t('workOrders.repetition', { defaultValue: 'Repetition' })}
            </span>
          )}
        </div>

        <h3 className="dash-task-card__patient" title={task.patient || ''} style={{ marginTop: '0.625rem' }}>
          {task.patient || '—'}
        </h3>
        <div className="dash-task-card__meta" style={{ marginTop: '0.25rem' }}>
          <Stethoscope size={13} />
          <span>
            {t('dashboard.doctor')}: <strong>{task.doctorName || '—'}</strong>
          </span>
        </div>
      </div>

      <div className="dash-task-process-box">
        <span className="dash-task-process-box__label">
          {t('dashboard.assignedProcessLabel', { defaultValue: 'Assigned Process:' })}
        </span>
        <span className="dash-task-process-box__name" title={`${task.processName} (#${task.sequence})`}>
          {task.processName} (#{task.sequence})
        </span>
      </div>

      <div className="dash-task-card__actions">
        <div className="dash-task-card__actions-left">
          <button
            type="button"
            className="dash-btn-ghost"
            onClick={() => onViewWO(task.workOrderId)}
          >
            <Eye size={13} />
            <span>{t('dashboard.viewWO')}</span>
          </button>

          {Boolean(task.doctorPhone) && (
            <button
              type="button"
              className="dash-btn-wa"
              title={t('dashboard.sendWhatsApp', { defaultValue: 'Send WhatsApp' })}
              onClick={() =>
                onOpenWhatsApp({
                  recipientName: task.doctorName || 'Doctor',
                  recipientPhone: task.doctorPhone || '',
                  workOrderData: {
                    workOrderId: task.workOrderId,
                    folioNumber: task.folioNumber,
                    boxNumber: task.boxNumber,
                  },
                })
              }
            >
              <WhatsAppIcon size={14} />
              <span>WhatsApp</span>
            </button>
          )}
        </div>

        <div className="dash-task-card__actions-right">
          {isNotStarted && (
            <button
              type="button"
              className="dash-btn-primary"
              onClick={() => onProductionAction(task.workOrderId, task.id, 'start')}
            >
              <Play size={12} />
              <span>{t('workOrder.startProcess', { defaultValue: 'Start Process' })}</span>
            </button>
          )}

          {isInProgress && !isPaused && (
            <>
              <button
                type="button"
                className="dash-btn-warning"
                onClick={() => onProductionAction(task.workOrderId, task.id, 'pause')}
              >
                <Pause size={12} />
                <span>{t('workOrder.pauseProcess', { defaultValue: 'Pause' })}</span>
              </button>
              <button
                type="button"
                className="dash-btn-success"
                onClick={() => onProductionAction(task.workOrderId, task.id, 'end')}
              >
                <CheckCircle2 size={12} />
                <span>{t('workOrder.endProcess', { defaultValue: 'Complete' })}</span>
              </button>
            </>
          )}

          {isPaused && (
            <>
              <button
                type="button"
                className="dash-btn-success"
                onClick={() => onProductionAction(task.workOrderId, task.id, 'resume')}
              >
                <Play size={12} />
                <span>{t('workOrder.resumeProcess', { defaultValue: 'Resume' })}</span>
              </button>
              <button
                type="button"
                className="dash-btn-primary"
                onClick={() => onProductionAction(task.workOrderId, task.id, 'end')}
              >
                <CheckCircle2 size={12} />
                <span>{t('workOrder.endProcess', { defaultValue: 'Complete' })}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
