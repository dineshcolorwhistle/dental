import { CheckCircle2, Eye, Pause, Play, Stethoscope } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { InProgressTaskItem } from '../../services';
import { WhatsAppIcon } from '../SendWhatsAppModal';
import type { ProductionActionType, TaskWhatsAppPayload } from './types';

interface InProgressTaskCardProps {
  workOrder: InProgressTaskItem;
  currentUserId?: string;
  currentUserRole?: string;
  onViewWO: (workOrderId: string) => void;
  onOpenWhatsApp: (payload: TaskWhatsAppPayload) => void;
  onProductionAction: (workOrderId: string, processId: string, action: ProductionActionType) => void;
}

/**
 * Task card for branch-wide In-Progress Work Orders on the dedicated Tasks page,
 * displaying active step, assigned technician, progress, and inline controls when assigned to the user.
 */
export function InProgressTaskCard({
  workOrder,
  currentUserId,
  currentUserRole,
  onViewWO,
  onOpenWhatsApp,
  onProductionAction,
}: InProgressTaskCardProps) {
  const { t } = useTranslation();

  const processes = workOrder.processes || [];
  const activeStep =
    processes.find((p) => p.status === 'IN_PROGRESS' || p.status === 'PAUSED') ||
    processes.find((p) => p.status === 'NOT_STARTED') ||
    processes[processes.length - 1];

  const completedSteps = processes.filter((p) => p.status === 'COMPLETED').length;
  const totalSteps = processes.length;
  const activeStepTech = activeStep?.technician
    ? `${activeStep.technician.firstName} ${activeStep.technician.lastName}`.trim()
    : t('dashboard.unassigned');

  const doctorPhone = workOrder.doctor?.phone || workOrder.doctor?.user?.phone || null;
  const canControlActiveStep =
    Boolean(activeStep) &&
    !activeStep.isVerification &&
    (activeStep.technicianId === currentUserId || currentUserRole === 'SUPER_ADMIN');

  const precedingComplete = activeStep
    ? processes.filter((p) => p.sequence < activeStep.sequence).every((p) => p.status === 'COMPLETED')
    : false;

  const stepStatus = activeStep?.status || 'IN_PROGRESS';
  const isPaused = stepStatus === 'PAUSED';
  const isNotStarted = stepStatus === 'NOT_STARTED';

  return (
    <article className="dash-task-card">
      <div>
        <div className="dash-task-card__badges">
          <span className="dash-chip dash-chip--folio">{workOrder.folioNumber}</span>
          <span
            className={`dash-chip ${
              isNotStarted ? 'dash-chip--neutral' : isPaused ? 'dash-chip--warning' : 'dash-chip--info'
            }`}
          >
            <span className="dash-chip__dot" aria-hidden="true" />
            {t(`enums.processStatus.${stepStatus}`, { defaultValue: stepStatus })}
          </span>
          {totalSteps > 0 && (
            <span className="dash-chip dash-chip--box">
              {t('tasks.stepProgress', {
                completed: completedSteps,
                total: totalSteps,
                defaultValue: `${completedSteps}/${totalSteps} steps`,
              })}
            </span>
          )}
          {activeStep?.reworkActive && (
            <span className="dash-chip dash-chip--danger">
              {t('workOrder.reworkActive', { defaultValue: 'Rework' })}
            </span>
          )}
          {(workOrder.repetitionCount || 0) > 0 && (
            <span className="dash-chip dash-chip--violet">
              {t('workOrders.repetition', { defaultValue: 'Repetition' })}
            </span>
          )}
        </div>

        <h3 className="dash-task-card__patient" title={workOrder.patient || ''} style={{ marginTop: '0.625rem' }}>
          {workOrder.patient || '—'}
        </h3>
        <div className="dash-task-card__meta" style={{ marginTop: '0.25rem' }}>
          <Stethoscope size={13} />
          <span>
            {t('dashboard.doctor')}: <strong>{workOrder.doctor?.name || '—'}</strong>
          </span>
        </div>
      </div>

      {activeStep && (
        <div className="dash-task-process-box">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <span className="dash-task-process-box__label">
              {t('dashboard.activeStep', { defaultValue: 'Active Step' })}:
            </span>
            <span className="dash-wo-item__tech-chip">{activeStepTech}</span>
          </div>
          <span
            className="dash-task-process-box__name"
            title={`${activeStep.processName} (#${activeStep.sequence})`}
          >
            {activeStep.processName} (#{activeStep.sequence})
          </span>
        </div>
      )}

      <div className="dash-task-card__actions">
        <div className="dash-task-card__actions-left">
          <button type="button" className="dash-btn-ghost" onClick={() => onViewWO(workOrder.id)}>
            <Eye size={13} />
            <span>{t('dashboard.viewWO')}</span>
          </button>

          {Boolean(doctorPhone) && (
            <button
              type="button"
              className="dash-btn-wa"
              title={t('dashboard.sendWhatsApp', { defaultValue: 'Send WhatsApp' })}
              onClick={() =>
                onOpenWhatsApp({
                  recipientName: workOrder.doctor?.name || 'Doctor',
                  recipientPhone: doctorPhone || '',
                  workOrderData: {
                    workOrderId: workOrder.id,
                    folioNumber: workOrder.folioNumber,
                    boxNumber: workOrder.boxNumber,
                  },
                })
              }
            >
              <WhatsAppIcon size={14} />
              <span>WhatsApp</span>
            </button>
          )}
        </div>

        {activeStep && canControlActiveStep && (
          <div className="dash-task-card__actions-right">
            {isNotStarted && precedingComplete && (
              <button
                type="button"
                className="dash-btn-primary"
                onClick={() => onProductionAction(workOrder.id, activeStep.id, 'start')}
              >
                <Play size={12} />
                <span>{t('workOrder.startProcess', { defaultValue: 'Start Process' })}</span>
              </button>
            )}

            {stepStatus === 'IN_PROGRESS' && (
              <>
                <button
                  type="button"
                  className="dash-btn-warning"
                  onClick={() => onProductionAction(workOrder.id, activeStep.id, 'pause')}
                >
                  <Pause size={12} />
                  <span>{t('workOrder.pauseProcess', { defaultValue: 'Pause' })}</span>
                </button>
                <button
                  type="button"
                  className="dash-btn-success"
                  onClick={() => onProductionAction(workOrder.id, activeStep.id, 'end')}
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
                  onClick={() => onProductionAction(workOrder.id, activeStep.id, 'resume')}
                >
                  <Play size={12} />
                  <span>{t('workOrder.resumeProcess', { defaultValue: 'Resume' })}</span>
                </button>
                <button
                  type="button"
                  className="dash-btn-primary"
                  onClick={() => onProductionAction(workOrder.id, activeStep.id, 'end')}
                >
                  <CheckCircle2 size={12} />
                  <span>{t('workOrder.endProcess', { defaultValue: 'Complete' })}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
