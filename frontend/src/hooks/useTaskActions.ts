import { useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { workOrderService, type VerificationTaskItem } from '../services';

interface UseTaskActionsOptions {
  onAfterAction: () => Promise<void> | void;
}

/**
 * Shared hook encapsulating production process step controls and verification resolution flows
 * used by both the Lab Admin Dashboard and the dedicated Tasks page.
 */
export function useTaskActions({ onAfterAction }: UseTaskActionsOptions) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [selectedAlert, setSelectedAlert] = useState<VerificationTaskItem | null>(null);
  const [showOutcomeModal, setShowOutcomeModal] = useState(false);
  const [outcomeSaving, setOutcomeSaving] = useState(false);

  const handleStartVerification = useCallback(
    async (workOrderId: string, processId: string) => {
      const loadingToast = toast.loading(t('dashboard.startingVerification'));
      try {
        await workOrderService.startVerification(workOrderId, processId);
        toast.success(t('dashboard.verificationStarted'), { id: loadingToast });
        await onAfterAction();
      } catch (err: any) {
        const errMsg = err?.response?.data?.message || t('dashboard.verificationFailed');
        toast.error(errMsg, { id: loadingToast });
      }
    },
    [onAfterAction, t],
  );

  const triggerOutcomeSelection = useCallback((alertItem: VerificationTaskItem) => {
    setSelectedAlert(alertItem);
    setShowOutcomeModal(true);
  }, []);

  const closeOutcomeModal = useCallback(() => {
    if (!outcomeSaving) {
      setShowOutcomeModal(false);
    }
  }, [outcomeSaving]);

  const handleEndVerification = useCallback(
    async (workOrderId: string, processId: string, outcome: 'SUCCESS' | 'REWORK' | 'REPETITION') => {
      if (outcome === 'REWORK') {
        setShowOutcomeModal(false);
        setSelectedAlert(null);
        navigate('/work-orders', {
          state: {
            editWorkOrderId: workOrderId,
            activeTab: 'processes',
            isReworkFlow: true,
            reworkVerificationProcessId: processId,
          },
        });
        return;
      }

      setOutcomeSaving(true);
      const loadingToast = toast.loading(t('dashboard.completingVerification', { outcome }));
      try {
        await workOrderService.endVerification(workOrderId, processId, outcome);
        toast.success(t('dashboard.verificationCompleted', { outcome }), { id: loadingToast });
        setShowOutcomeModal(false);
        setSelectedAlert(null);
        await onAfterAction();
      } catch (err: any) {
        const errMsg = err?.response?.data?.message || t('dashboard.verificationCompleteFailed');
        toast.error(errMsg, { id: loadingToast });
      } finally {
        setOutcomeSaving(false);
      }
    },
    [navigate, onAfterAction, t],
  );

  const handleProductionAction = useCallback(
    async (workOrderId: string, processId: string, action: 'start' | 'pause' | 'resume' | 'end') => {
      const actionKeys: Record<string, string> = {
        start: 'startingProcess',
        pause: 'pausingProcess',
        resume: 'resumingProcess',
        end: 'endingProcess',
      };
      const loadingToast = toast.loading(t(`techDashboard.${actionKeys[action]}`, { defaultValue: 'Processing...' }));
      try {
        if (action === 'start') {
          await workOrderService.startProcess(workOrderId, processId);
          toast.success(t('techDashboard.processStarted', { defaultValue: 'Process started!' }), { id: loadingToast });
        } else if (action === 'pause') {
          await workOrderService.pauseProcess(workOrderId, processId);
          toast.success(t('techDashboard.processPaused', { defaultValue: 'Process paused!' }), { id: loadingToast });
        } else if (action === 'resume') {
          await workOrderService.resumeProcess(workOrderId, processId);
          toast.success(t('techDashboard.processResumed', { defaultValue: 'Process resumed!' }), { id: loadingToast });
        } else if (action === 'end') {
          await workOrderService.endProcess(workOrderId, processId);
          toast.success(t('techDashboard.processEnded', { defaultValue: 'Process completed!' }), { id: loadingToast });
        }
        await onAfterAction();
      } catch (err: any) {
        const errMsg =
          err?.response?.data?.message || t('techDashboard.processActionFailed', { action, defaultValue: 'Action failed' });
        toast.error(errMsg, { id: loadingToast });
      }
    },
    [onAfterAction, t],
  );

  return {
    selectedAlert,
    showOutcomeModal,
    outcomeSaving,
    triggerOutcomeSelection,
    closeOutcomeModal,
    handleStartVerification,
    handleEndVerification,
    handleProductionAction,
  };
}
