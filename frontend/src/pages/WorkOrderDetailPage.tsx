import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useSocket, useAuth } from '../context';
import { formatDate, formatDateTime } from '../utils/dateUtils';
import {
  Loader2,
  Printer,
  FileText,
  Calendar,
  Building2,
  Stethoscope,
  Sparkles,
  CircleDot,
  Clock,
  PlayCircle,
  Play,
  Pause,
  CheckCircle2,
  ShieldCheck,
  AlertCircle,
  X,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  History as HistoryIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { workOrderService, type WorkOrderListItem } from '../services';
import { WorkOrderChat, QRLabelModal, ToothIcon, RoleBadge } from '../components';
import { formatAuditNote, formatDuration, extractDurationFromNote } from '../utils/audit-formatter';
import { useAppDate } from '../hooks';

const STATUS_CONFIG: Record<string, { labelKey: string; color: string; bg: string; icon: React.ReactNode }> = {
  CREATED: { labelKey: 'enums.workOrderStatus.CREATED', color: 'var(--text-secondary)', bg: 'var(--bg-muted)', icon: <CircleDot size={12} /> },
  ASSIGNED: { labelKey: 'enums.workOrderStatus.ASSIGNED', color: 'var(--primary)', bg: 'var(--primary-light)', icon: <Clock size={12} /> },
  IN_PROGRESS: { labelKey: 'enums.workOrderStatus.IN_PROGRESS', color: 'var(--warning-text)', bg: 'var(--warning-bg)', icon: <PlayCircle size={12} /> },
  INTERNAL_VERIFICATION: { labelKey: 'enums.workOrderStatus.INTERNAL_VERIFICATION', color: 'var(--info-text)', bg: 'var(--info-bg)', icon: <CheckCircle2 size={12} /> },
  EXTERNAL_VERIFICATION: { labelKey: 'enums.workOrderStatus.EXTERNAL_VERIFICATION', color: 'var(--primary)', bg: 'var(--primary-light)', icon: <CheckCircle2 size={12} /> },
  COMPLETED: { labelKey: 'enums.workOrderStatus.COMPLETED', color: 'var(--success-text)', bg: 'var(--success-bg)', icon: <CheckCircle2 size={12} /> },
  FAILED: { labelKey: 'enums.workOrderStatus.FAILED', color: 'var(--danger-text)', bg: 'var(--danger-bg)', icon: <AlertCircle size={12} /> },
  CANCELLED: { labelKey: 'enums.workOrderStatus.CANCELLED', color: 'var(--warning-text)', bg: 'var(--warning-bg)', icon: <X size={12} /> },
};

const parseNotesAndPayments = (notesString: string | null): { userNotes: string } => {
  if (!notesString) return { userNotes: '' };
  const startTag = '<!-- PAYMENTS_START -->';
  const startIndex = notesString.indexOf(startTag);

  if (startIndex !== -1) {
    const userNotes = notesString.substring(0, startIndex).trim();
    return { userNotes };
  }
  return { userNotes: notesString.trim() };
};

const getCombinedProcessLogs = (proc: any, workOrder: any, t: any) => {
  const logs: Array<{
    id: string;
    action: string;
    timestamp: string;
    notes: string | null;
  }> = [];

  // 1. Add process activity logs
  if (proc.activityLogs) {
    proc.activityLogs.forEach((log: any) => {
      // Verification processes do not pause; normalize any historical PAUSE to END
      const isVerification = proc.isVerification;
      const normalizedAction = isVerification && log.action === 'PAUSE' ? 'END' : log.action;
      logs.push({
        id: log.id,
        action: normalizedAction,
        timestamp: log.timestamp,
        notes: log.notes,
      });
    });
  }

  // 2. Add ReworkLog logs for this process step (both if it was reworked OR if this verification step triggered the rework)
  if (workOrder && workOrder.reworkLogs) {
    workOrder.reworkLogs.forEach((log: any) => {
      const initiatorName = `${log.initiatedBy?.firstName || t('enums.userRole.ADMIN', { defaultValue: 'Admin' })} ${log.initiatedBy?.lastName || ''}`.trim();

      // Check if this step was the one being reworked (production process)
      if (log.processName === proc.processName) {
        logs.push({
          id: `rework-init-${log.id}`,
          action: 'REWORK_TRIGGERED',
          timestamp: log.initiatedAt,
          notes: t('workOrder.reworkLogInitiated', {
            count: log.reworkCount,
            name: initiatorName,
            stage: log.verificationStage,
            defaultValue: `Rework cycle #${log.reworkCount} triggered by ${initiatorName} at verification step "${log.verificationStage}".${log.reworkReason ? ` Reason: ${log.reworkReason}` : ''}`
          }),
        });

        // Rework completion
        if (log.completedAt) {
          logs.push({
            id: `rework-comp-${log.id}`,
            action: 'REWORK_COMPLETED',
            timestamp: log.completedAt,
            notes: t('workOrder.reworkLogCompleted', { count: log.reworkCount, defaultValue: `Rework cycle #${log.reworkCount} completed.` }),
          });
        }

        // Rework approval
        if (log.approvedAt) {
          logs.push({
            id: `rework-appr-${log.id}`,
            action: 'REWORK_APPROVED',
            timestamp: log.approvedAt,
            notes: t('workOrder.reworkLogApproved', { count: log.reworkCount, defaultValue: `Rework cycle #${log.reworkCount} approved.` }),
          });
        }
      }

      // Check if this step was the verification step that triggered the rework
      if (proc.isVerification && log.verificationStage === proc.processName) {
        logs.push({
          id: `rework-trig-${log.id}`,
          action: 'REWORK_TRIGGERED',
          timestamp: log.initiatedAt,
          notes: t('workOrder.reworkLogTriggeredByVerification', {
            count: log.reworkCount,
            name: initiatorName,
            step: log.processName,
            defaultValue: `Rework cycle #${log.reworkCount} triggered by ${initiatorName} for step "${log.processName}".${log.reworkReason ? ` Reason: ${log.reworkReason}` : ''}`
          }),
        });
      }
    });
  }

  // 3. Add RepetitionLog logs where this process was affected
  if (workOrder && workOrder.repetitionLogs) {
    workOrder.repetitionLogs.forEach((log: any) => {
      const initiatorName = `${log.initiatedBy?.firstName || t('enums.userRole.ADMIN', { defaultValue: 'Admin' })} ${log.initiatedBy?.lastName || ''}`.trim();

      // Check if this step was reset due to this repetition (production process)
      const wasReset = log.completedSteps && log.completedSteps.split(', ').map((s: string) => s.trim()).includes(proc.processName);
      if (wasReset) {
        logs.push({
          id: `rep-reset-${log.id}`,
          action: 'REPETITION_TRIGGERED',
          timestamp: log.initiatedAt,
          notes: t('workOrder.repetitionLogReset', {
            count: log.repetitionCount,
            stage: log.verificationStage,
            name: initiatorName,
            defaultValue: `Repetition cycle #${log.repetitionCount} triggered by ${initiatorName} at step "${log.verificationStage}". This step was reset to NOT_STARTED.`
          }),
        });
      }

      // Check if this step was the one that triggered the repetition (verification process)
      if (proc.isVerification && log.verificationStage === proc.processName) {
        logs.push({
          id: `rep-trig-${log.id}`,
          action: 'REPETITION_TRIGGERED',
          timestamp: log.initiatedAt,
          notes: t('workOrder.repetitionLogTriggered', {
            count: log.repetitionCount,
            name: initiatorName,
            defaultValue: `Repetition cycle #${log.repetitionCount} triggered by ${initiatorName}. All preceding completed steps have been reset.`
          }),
        });
      }
    });
  }

  // Sort logs by timestamp descending
  return logs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
};

export function WorkOrderDetailPage() {
  const { t, i18n } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const chatOnly = searchParams.get('chatOnly') === 'true';
  const [workOrder, setWorkOrder] = useState<WorkOrderListItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedAuditRow, setExpandedAuditRow] = useState<string | null>(null);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isNotesExpanded, setIsNotesExpanded] = useState(true);

  const { socket, isConnected } = useSocket();
  const { user } = useAuth();
  const { formatDate: appFormatDate } = useAppDate();

  const sortedProcs = useMemo(() => {
    return [...(workOrder?.processes || [])].sort((a: any, b: any) => (a.sequence ?? 0) - (b.sequence ?? 0));
  }, [workOrder?.processes]);

  const isCompleted = useMemo(() => {
    if (!workOrder) return false;
    if (workOrder.status === 'COMPLETED') return true;
    return sortedProcs.length > 0 && sortedProcs.every((p: any) => p.status === 'COMPLETED');
  }, [workOrder?.status, sortedProcs]);

  const completionDate = useMemo(() => {
    if (!isCompleted || !workOrder) return null;
    const finalProc = sortedProcs.length > 0 ? sortedProcs[sortedProcs.length - 1] : null;
    return finalProc?.endedAt || workOrder.updatedAt;
  }, [isCompleted, sortedProcs, workOrder]);

  const fetchWorkOrder = useCallback((silent = false) => {
    if (!id) return;
    if (!silent) setLoading(true);
    workOrderService.getById(id)
      .then((data) => {
        setWorkOrder(data);
      })
      .catch((err) => {
        console.error(err);
        if (!silent) toast.error(t('workOrder.failedLoadDetails'));
      })
      .finally(() => {
        if (!silent) setLoading(false);
      });
  }, [id, t]);

  useEffect(() => {
    fetchWorkOrder(false);
  }, [fetchWorkOrder]);

  const isLabAdminOrOwner = ['ADMIN', 'OWNER', 'SUPER_ADMIN'].includes(user?.role || '');

  const handleProcessAction = async (processId: string, action: 'start' | 'pause' | 'resume' | 'end') => {
    if (!workOrder) return;
    const actionKeys: Record<string, string> = {
      start: 'startingProcess',
      pause: 'pausingProcess',
      resume: 'resumingProcess',
      end: 'endingProcess',
    };
    const loadingToast = toast.loading(t(`techDashboard.${actionKeys[action]}`, { defaultValue: 'Processing...' }));
    try {
      if (action === 'start') {
        await workOrderService.startProcess(workOrder.id, processId);
        toast.success(t('techDashboard.processStarted', { defaultValue: 'Process started!' }), { id: loadingToast });
      } else if (action === 'pause') {
        await workOrderService.pauseProcess(workOrder.id, processId);
        toast.success(t('techDashboard.processPaused', { defaultValue: 'Process paused!' }), { id: loadingToast });
      } else if (action === 'resume') {
        await workOrderService.resumeProcess(workOrder.id, processId);
        toast.success(t('techDashboard.processResumed', { defaultValue: 'Process resumed!' }), { id: loadingToast });
      } else if (action === 'end') {
        await workOrderService.endProcess(workOrder.id, processId);
        toast.success(t('techDashboard.processEnded', { defaultValue: 'Process completed!' }), { id: loadingToast });
      }
      fetchWorkOrder(true);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || t('techDashboard.processActionFailed', { action, defaultValue: 'Action failed' });
      toast.error(errMsg, { id: loadingToast });
    }
  };

  useEffect(() => {
    if (!socket || !id) return;

    const handleSocketUpdate = (payload?: { id?: string }) => {
      if (!payload || !payload.id || payload.id === id) {
        fetchWorkOrder(true);
      }
    };

    socket.on('work_order_updated', handleSocketUpdate);
    socket.on('work_order_created', handleSocketUpdate);

    return () => {
      socket.off('work_order_updated', handleSocketUpdate);
      socket.off('work_order_created', handleSocketUpdate);
    };
  }, [socket, id, fetchWorkOrder]);

  const prevConnectedRef = useRef(isConnected);
  useEffect(() => {
    if (!prevConnectedRef.current && isConnected && id) {
      fetchWorkOrder(true);
    }
    prevConnectedRef.current = isConnected;
  }, [isConnected, id, fetchWorkOrder]);

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', minHeight: '60vh', gap: '12px' }}>
        <Loader2 size={36} className="spinner" style={{ color: 'var(--accent-primary, #6FAED9)' }} />
        <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>{t('workOrder.loadingDetails')}</span>
      </div>
    );
  }

  if (!workOrder) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <AlertCircle size={48} style={{ color: '#EF4444', marginBottom: '1rem' }} />
        <h3>{t('workOrder.notFound')}</h3>
        <p style={{ color: 'var(--text-muted)' }}>{t('workOrder.notFoundDesc')}</p>
        <button className="btn btn--outline" onClick={() => navigate('/dashboard')} style={{ marginTop: '1rem' }}>
          {t('common.backToDashboard')}
        </button>
      </div>
    );
  }

  if (chatOnly) {
    return (
      <div className="work-order-detail-page" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '800px', margin: '0 auto', padding: '1rem 0' }}>
        {/* Simple Page Header */}
        <div className="page-header" style={{ borderBottom: '1px solid var(--border)', paddingBottom: '1rem' }}>
          <div className="page-header__left" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <button className="btn btn--ghost btn--sm" onClick={() => navigate(-1)} style={{ padding: '8px' }} title={t('common.goBack')}>
              <ArrowLeft size={20} />
            </button>
            <div>
              <h1 className="page-header__title" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <span>{t('workOrderChat.title')}</span>
                <span style={{
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: '6px',
                  backgroundColor: 'rgba(111, 174, 217, 0.1)',
                  color: 'var(--accent-primary, #6FAED9)',
                  fontFamily: 'monospace',
                  border: '1px solid rgba(111, 174, 217, 0.2)'
                }}>
                  {t('workOrder.folio')}: {workOrder.folioNumber}
                </span>
                <span style={{
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: '6px',
                  backgroundColor: 'rgba(148, 163, 184, 0.08)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border)'
                }}>
                  {workOrder.patient}
                </span>
              </h1>
              <p className="page-header__subtitle">{t('workOrderChat.subtitle')}</p>
            </div>
          </div>
        </div>

        {/* Dedicated Chat Module */}
        <WorkOrderChat workOrderId={workOrder.id} />
      </div>
    );
  }

  const sc = STATUS_CONFIG[workOrder.status] || STATUS_CONFIG.CREATED;
  const processes = workOrder.processes || [];
  const { userNotes } = parseNotesAndPayments(workOrder.notes);

  // Determine active stepper index dynamically based on 6 stages
  let finalStep = { label: t('enums.workOrderStatus.COMPLETED'), statusKey: 'COMPLETED' };
  if (workOrder.status === 'FAILED') {
    finalStep = { label: t('enums.workOrderStatus.FAILED'), statusKey: 'FAILED' };
  } else if (workOrder.status === 'CANCELLED') {
    finalStep = { label: t('enums.workOrderStatus.CANCELLED'), statusKey: 'CANCELLED' };
  }

  const steps = [
    { label: t('enums.workOrderStatus.CREATED'), statusKey: 'CREATED' },
    { label: t('enums.workOrderStatus.ASSIGNED'), statusKey: 'ASSIGNED' },
    { label: t('enums.workOrderStatus.IN_PROGRESS'), statusKey: 'IN_PROGRESS' },
    { label: t('enums.workOrderStatus.INTERNAL_VERIFICATION'), statusKey: 'INTERNAL_VERIFICATION' },
    { label: t('enums.workOrderStatus.EXTERNAL_VERIFICATION'), statusKey: 'EXTERNAL_VERIFICATION' },
    finalStep
  ];

  const currentStatusIdx = steps.findIndex(s => s.statusKey === workOrder.status);

  return (
    <div className="work-order-detail-page" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '1200px', margin: '0 auto', padding: '1rem 0' }}>

      {/* Page Header */}
      <div className="page-header" style={{ borderBottom: '1px solid var(--border)', paddingBottom: '1rem' }}>
        <div className="page-header__left" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <button className="btn btn--ghost btn--sm" onClick={() => navigate(-1)} style={{ padding: '8px' }} title={t('common.goBack')}>
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="page-header__title" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <span>{t('workOrder.details')}</span>
              <span style={{
                fontSize: '0.85rem',
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: '6px',
                backgroundColor: 'rgba(111, 174, 217, 0.1)',
                color: 'var(--accent-primary, #6FAED9)',
                fontFamily: 'monospace',
                border: '1px solid rgba(111, 174, 217, 0.2)'
              }}>
                {t('workOrder.folio')}: {workOrder.folioNumber}
              </span>
              {workOrder.boxNumber && (
                <span style={{
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: '6px',
                  backgroundColor: 'rgba(148, 163, 184, 0.08)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border)'
                }}>
                  {t('workOrder.boxNo')}: {workOrder.boxNumber}
                </span>
              )}
            </h1>
            <p className="page-header__subtitle">{t('workOrder.operationalWorkflowStatus')}</p>
          </div>
        </div>

        <div className="page-header__right" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          {isCompleted && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                backgroundColor: 'var(--success-bg, rgba(16, 185, 129, 0.1))',
                border: '1px solid rgba(16, 185, 129, 0.3)',
                padding: '0.375rem 0.75rem',
                borderRadius: '8px',
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  color: 'var(--success, #10B981)',
                  fontWeight: 700,
                  fontSize: '0.8125rem',
                }}
              >
                <CheckCircle2 size={15} />
                {t('enums.workOrderStatus.COMPLETED', { defaultValue: 'Completed' })}
              </span>
              {completionDate && (
                <span
                  style={{
                    fontSize: '0.8125rem',
                    color: 'var(--text-secondary, #6B7280)',
                    fontWeight: 500,
                    borderLeft: '1px solid rgba(16, 185, 129, 0.3)',
                    paddingLeft: '0.5rem',
                  }}
                >
                  {appFormatDate(completionDate, { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
              )}
            </div>
          )}
          {(user?.role === 'OWNER' || user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' || user?.role === 'TECHNICIAN') && (
            <button
              className="btn btn--secondary"
              onClick={() => navigate(`/work-orders/${id}/odontogram`)}
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <ToothIcon size={16} />
              <span>{t('odontogram.actionTitle', { defaultValue: 'Odontogram' })}</span>
            </button>
          )}
          <button className="btn btn--primary" onClick={() => setIsQrModalOpen(true)} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Printer size={16} />
            <span>{t('workOrder.printQRLabel')}</span>
          </button>
        </div>
      </div>

      {/* Grid: Left - General Info, Right - Spec Card */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem' }}>

        {/* General Summary Card */}
        <div style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          padding: '1.5rem',
          boxShadow: 'var(--shadow-sm)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.25rem'
        }}>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.75rem', color: 'var(--text-heading)' }}>
            <FileText size={18} style={{ color: 'var(--accent-primary)' }} />
            <span>{t('workOrder.generalInformation')}</span>
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}>{t('workOrder.patient')}</span>
              <span style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {workOrder.patient || t('workOrders.unnamedPatient', { defaultValue: 'Unnamed Patient' })}
              </span>
            </div>
            <div>
              <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}>{t('common.status')}</span>
              <span className="wo-status-badge" style={{ color: sc.color, backgroundColor: sc.bg, marginTop: '2px' }}>
                {sc.icon}
                <span style={{ marginLeft: '4px' }}>{t(sc.labelKey)}</span>
              </span>
            </div>
            <div>
              <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}><Stethoscope size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />{t('workOrder.doctor')}</span>
              <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>{workOrder.doctor?.name || '—'}</span>
              {workOrder.doctor?.clinicName && (
                <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)' }}>{workOrder.doctor.clinicName}</span>
              )}
            </div>
            <div>
              <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}><Sparkles size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />{t('workOrder.prosthesisType')}</span>
              <span style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--accent-primary)' }}>{workOrder.prosthesisType?.name || '—'}</span>
            </div>
            <div>
              <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}><CircleDot size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />{t('workOrder.color')}</span>
              <span style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)' }}>{workOrder.color}</span>
            </div>
            {workOrder.deliveryDate && (
              <div>
                <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}><Calendar size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />{t('workOrders.deliveryDate', { defaultValue: 'Delivery Date' })}</span>
                <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {formatDate(workOrder.deliveryDate, i18n.language, user?.timezone)}
                </span>
              </div>
            )}
            {workOrder.branch && (
              <div>
                <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}><Building2 size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />{t('workOrder.branch')}</span>
                <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {workOrder.branch.name} ({workOrder.branch.code})
                </span>
              </div>
            )}
            <div>
              <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}><Calendar size={12} style={{ marginRight: '4px', verticalAlign: 'middle' }} />{t('workOrder.createdDate')}</span>
              <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                {formatDate(workOrder.createdAt, i18n.language, user?.timezone)}
              </span>
            </div>
            {(() => {
              const refs = workOrder.paymentReferenceNumbers && workOrder.paymentReferenceNumbers.length > 0
                ? workOrder.paymentReferenceNumbers
                : (workOrder.paymentReferenceNumber ? [workOrder.paymentReferenceNumber] : []);
              if (refs.length === 0) return null;
              return (
                <div style={{ gridColumn: 'span 2' }}>
                  <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}>{t('workOrders.paymentReferenceNumbers', { defaultValue: 'Payment Reference Numbers' })}</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem', marginTop: '0.25rem' }}>
                    {refs.map((r: string, i: number) => (
                      <span key={i} style={{ fontSize: '0.75rem', fontWeight: 700, backgroundColor: 'var(--bg-overlay, #f1f5f9)', border: '1px solid var(--border)', padding: '2px 8px', borderRadius: '12px' }}>{r}</span>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        {/* Specification & Notes Card */}
        <div style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          padding: '1.5rem',
          boxShadow: 'var(--shadow-sm)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.25rem'
        }}>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.75rem', color: 'var(--text-heading)' }}>
            <FileText size={18} style={{ color: 'var(--accent-primary)' }} />
            <span>{t('workOrder.specificationsAndNotes')}</span>
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>{t('workOrder.specifications')}</span>
              <div style={{ fontSize: '0.875rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: '1.5', padding: '0.75rem', borderRadius: '8px', backgroundColor: 'var(--bg-overlay, #f8fafc)', border: '1px solid var(--border)' }}>
                {workOrder.specification || <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>{t('workOrder.noSpecificationDetails')}</span>}
              </div>
            </div>
            <div>
              <button
                type="button"
                onClick={() => setIsNotesExpanded(prev => !prev)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  marginBottom: '4px',
                  cursor: 'pointer',
                  color: 'var(--text-muted)',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  textTransform: 'uppercase'
                }}
              >
                <span>{t('workOrder.notes')}</span>
                {isNotesExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
              {isNotesExpanded && (
                <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', lineHeight: '1.5', padding: '0.75rem', borderRadius: '8px', backgroundColor: 'var(--bg-overlay, #f8fafc)', border: '1px solid var(--border)' }}>
                  {userNotes || <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>{t('workOrders.noNotes', { defaultValue: 'No notes recorded.' })}</span>}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Dedicated Chat Module */}
        <WorkOrderChat workOrderId={workOrder.id} />
      </div>

      {/* Workflow Stepper Progress */}
      <div style={{
        backgroundColor: 'var(--bg-surface)',
        padding: '1.75rem 1.5rem 2rem 1.5rem',
        borderRadius: '12px',
        border: '1px solid var(--border)',
        boxShadow: 'var(--shadow-sm)'
      }}>
        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-heading)', marginBottom: '1.5rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {t('workOrder.workflowTimelineProgress')}
        </h3>

        <div style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          position: 'relative',
          width: '100%',
          margin: '0 auto',
        }}>
          {/* Background Line */}
          <div style={{
            position: 'absolute',
            top: '14.5px',
            left: 'calc((100% / 6) / 2)',
            right: 'calc((100% / 6) / 2)',
            height: '3px',
            backgroundColor: 'var(--border, #E5E7EB)',
            zIndex: 1,
            borderRadius: '2px'
          }} />

          {/* Active Line Fill */}
          {currentStatusIdx > 0 && (
            <div style={{
              position: 'absolute',
              top: '14.5px',
              left: 'calc((100% / 6) / 2)',
              width: `calc(${currentStatusIdx} * (100% / 6))`,
              height: '3px',
              backgroundColor: workOrder.status === 'COMPLETED' ? 'var(--success, #10B981)' : workOrder.status === 'FAILED' ? '#EF4444' : workOrder.status === 'CANCELLED' ? '#F97316' : 'var(--accent-primary, #6FAED9)',
              boxShadow: `0 0 8px ${workOrder.status === 'COMPLETED' ? 'rgba(16, 185, 129, 0.4)' : workOrder.status === 'FAILED' ? 'rgba(239, 68, 68, 0.4)' : workOrder.status === 'CANCELLED' ? 'rgba(249, 115, 22, 0.4)' : 'var(--accent-primary-glow)'}`,
              transition: 'all 0.3s ease',
              zIndex: 1,
              borderRadius: '2px'
            }} />
          )}

          {steps.map((step, idx) => {
            const isCompleted = idx < currentStatusIdx;
            const isActive = idx === currentStatusIdx;
            const isHighlighted = idx <= currentStatusIdx;

            let circleBg = 'var(--bg-surface, #FFFFFF)';
            let circleBorder = '2px solid var(--text-muted, #94A3B8)';
            let circleColor = 'var(--text-muted, #94A3B8)';
            let circleShadow = 'none';
            let symbol: React.ReactNode = idx + 1;

            if (isHighlighted) {
              if (isCompleted) {
                circleBg = 'var(--success, #10B981)';
                circleBorder = '2px solid var(--success, #10B981)';
                circleColor = '#FFFFFF';
                symbol = '✓';
              } else if (isActive) {
                if (workOrder.status === 'COMPLETED') {
                  circleBg = 'var(--success, #10B981)';
                  circleBorder = '2px solid var(--success, #10B981)';
                  circleColor = '#FFFFFF';
                  symbol = '✓';
                  circleShadow = '0 0 0 5px rgba(16, 185, 129, 0.2)';
                } else if (workOrder.status === 'FAILED') {
                  circleBg = '#EF4444';
                  circleBorder = '2px solid #EF4444';
                  circleColor = '#FFFFFF';
                  symbol = '✕';
                  circleShadow = '0 0 0 5px rgba(239, 68, 68, 0.2)';
                } else if (workOrder.status === 'CANCELLED') {
                  circleBg = '#F97316';
                  circleBorder = '2px solid #F97316';
                  circleColor = '#FFFFFF';
                  symbol = '✕';
                  circleShadow = '0 0 0 5px rgba(249, 115, 22, 0.2)';
                } else {
                  circleBg = 'var(--accent-primary, #6FAED9)';
                  circleBorder = '2px solid var(--accent-primary, #6FAED9)';
                  circleColor = '#FFFFFF';
                  circleShadow = '0 0 0 5px var(--accent-primary-glow, rgba(111, 174, 217, 0.3))';
                }
              }
            }

            return (
              <div key={step.label} style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                position: 'relative',
                zIndex: 2,
                flex: 1
              }}>
                <div style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  backgroundColor: circleBg,
                  border: circleBorder,
                  color: circleColor,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: '0.875rem',
                  boxShadow: circleShadow,
                  transition: 'all 0.3s ease'
                }}>
                  {symbol}
                </div>
                <div style={{
                  marginTop: '0.625rem',
                  fontSize: '0.75rem',
                  fontWeight: isActive ? 800 : isHighlighted ? 700 : 500,
                  color: isActive ? (workOrder.status === 'COMPLETED' ? 'var(--success, #10B981)' : workOrder.status === 'FAILED' ? '#EF4444' : workOrder.status === 'CANCELLED' ? '#F97316' : 'var(--accent-primary)') : isHighlighted ? 'var(--text-primary)' : 'var(--text-muted)',
                  textAlign: 'center',
                  maxWidth: '96px',
                  lineHeight: '1.2'
                }}>
                  {step.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Total Completed Work Time Metric Section */}
      {(() => {
        const completedProcs = (workOrder.processes || []).filter(
          (p: any) => p.status === 'COMPLETED' || (p.totalActiveDuration && p.totalActiveDuration > 0)
        );
        const totalCompletedSeconds = (workOrder.processes || []).reduce(
          (acc: number, p: any) => acc + (p.totalActiveDuration || 0),
          0
        );
        const hours = Math.floor(totalCompletedSeconds / 3600);
        const mins = Math.floor((totalCompletedSeconds % 3600) / 60);
        const timeText = hours > 0
          ? `${hours} ${t('common.hours', { defaultValue: 'hrs' })} ${mins} ${t('common.mins', { defaultValue: 'min' })}`
          : `${mins} ${t('common.mins', { defaultValue: 'min' })}`;

        return (
          <div style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            padding: '1.25rem 1.5rem',
            boxShadow: 'var(--shadow-sm)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.875rem' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                backgroundColor: 'rgba(16, 185, 129, 0.12)',
                color: '#10B981',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Clock size={22} />
              </div>
              <div>
                <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {t('workOrders.totalCompletedWorkTime')}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  {t('workOrders.completedWorkTimeDesc')} ({completedProcs.length} {completedProcs.length === 1 ? t('common.completedSingular', { defaultValue: 'completed' }) : t('common.completedPlural', { defaultValue: 'completed' })})
                </span>
              </div>
            </div>
            <div style={{
              fontSize: '1.25rem',
              fontWeight: 800,
              color: '#10B981',
              backgroundColor: 'rgba(16, 185, 129, 0.08)',
              padding: '0.5rem 1rem',
              borderRadius: '10px',
              border: '1px solid rgba(16, 185, 129, 0.2)'
            }}>
              {timeText}
            </div>
          </div>
        );
      })()}

      {/* Detailed Processes Table */}
      <div style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border)',
        borderRadius: '12px',
        padding: '1.5rem',
        boxShadow: 'var(--shadow-sm)'
      }}>
        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-heading)', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{t('workOrder.detailedProcessFlow')}</span>
          <span style={{
            fontSize: '0.75rem',
            fontWeight: 700,
            padding: '2px 8px',
            borderRadius: '6px',
            backgroundColor: 'rgba(111, 174, 217, 0.1)',
            color: 'var(--accent-primary)',
            border: '1px solid var(--border)'
          }}>
            {t('workOrder.totalSteps')}: {processes.length}
          </span>
        </h3>

        {processes.length === 0 ? (
          <div style={{ padding: '1.5rem', textAlign: 'center', border: '1px dashed var(--border)', borderRadius: '12px', color: 'var(--text-muted)' }}>
            {t('workOrder.noProcessesConfigured')}
          </div>
        ) : (
          <div style={{
            overflowX: 'auto',
            border: '1px solid var(--border)',
            borderRadius: '8px'
          }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', backgroundColor: 'rgba(111, 174, 217, 0.04)' }}>
                  <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrder.step')}</th>
                  <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrder.processName')}</th>
                  <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrder.assignedTechnician')}</th>
                  <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrder.startTime')}</th>
                  <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrder.endTime')}</th>
                  <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrders.workTime', { defaultValue: 'Work Time' })}</th>
                  <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrder.timeAudit')}</th>
                  <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('common.status')}</th>
                  <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('common.actions', { defaultValue: 'Actions' })}</th>
                </tr>
              </thead>
              <tbody>
                {processes.map((proc: any, idx: number) => {
                  const stepStatus = proc.status || 'NOT_STARTED';

                  const formatStepDate = (dateStr: string | Date) => {
                    return formatDateTime(dateStr, i18n.language, user?.timezone, {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                  };

                  let startTimeStr = proc.startedAt ? formatStepDate(proc.startedAt) : '—';
                  let endTimeStr = proc.endedAt ? formatStepDate(proc.endedAt) : (stepStatus === 'IN_PROGRESS' ? t('workOrder.running') : stepStatus === 'PAUSED' ? t('enums.processStatus.PAUSED') : '—');

                  let badgeColor = 'var(--text-muted, #64748B)';
                  let badgeBg = 'var(--bg-overlay, rgba(148, 163, 184, 0.08))';
                  let statusLabel = t('enums.processStatus.NOT_STARTED');

                  if (stepStatus === 'COMPLETED') {
                    badgeColor = 'var(--success, #10B981)';
                    badgeBg = 'var(--success-bg, rgba(16, 185, 129, 0.08))';
                    statusLabel = t('enums.processStatus.COMPLETED');
                  } else if (stepStatus === 'IN_PROGRESS') {
                    badgeColor = 'var(--warning, #F59E0B)';
                    badgeBg = 'var(--warning-bg, rgba(245, 158, 11, 0.08))';
                    statusLabel = t('enums.processStatus.IN_PROGRESS');
                  } else if (stepStatus === 'PAUSED') {
                    badgeColor = 'var(--warning, #F59E0B)';
                    badgeBg = 'var(--warning-bg, rgba(245, 158, 11, 0.08))';
                    statusLabel = t('enums.processStatus.PAUSED');
                  } else if (stepStatus === 'FAILED') {
                    badgeColor = '#EF4444';
                    badgeBg = 'rgba(239, 68, 68, 0.08)';
                    statusLabel = t('enums.processStatus.FAILED');
                  } else if (stepStatus === 'CANCELLED') {
                    badgeColor = '#94A3B8';
                    badgeBg = 'rgba(148, 163, 184, 0.08)';
                    statusLabel = t('enums.processStatus.CANCELLED');
                  }

                  const combinedLogs = getCombinedProcessLogs(proc, workOrder, t);
                  const hasLogs = combinedLogs.length > 0;
                  const isExpanded = expandedAuditRow === proc.id;

                  const isExternal =
                    proc.processType === 'EXTERNAL_VERIFICATION' ||
                    (proc.isVerification && (!proc.technicianId || proc.technicianId === workOrder?.doctorId)) ||
                    proc.processName?.toLowerCase().includes('external');

                  const isInternal =
                    !isExternal &&
                    (proc.processType === 'INTERNAL_VERIFICATION' ||
                     proc.isVerification ||
                     proc.processName?.toLowerCase().includes('internal') ||
                     proc.processName?.toLowerCase().includes('verification'));

                  const repetitionsForStep = (workOrder?.repetitionLogs || []).filter((r: any) =>
                    r.verificationStage === proc.processName ||
                    (r.completedSteps && r.completedSteps.split(', ').map((s: string) => s.trim()).includes(proc.processName))
                  );

                  return (
                    <Fragment key={proc.id}>
                      <tr style={{
                        borderBottom: idx < processes.length - 1 ? '1px solid var(--border)' : 'none',
                        borderLeft: isExternal
                          ? '4px solid #10B981'
                          : isInternal
                            ? '4px solid #7C3AED'
                            : '4px solid transparent',
                        backgroundColor: isExternal
                          ? 'rgba(16, 185, 129, 0.04)'
                          : isInternal
                            ? 'rgba(124, 58, 237, 0.04)'
                            : stepStatus === 'IN_PROGRESS'
                              ? 'rgba(111, 174, 217, 0.03)'
                              : 'transparent',
                      }}>
                        <td style={{ padding: '0.75rem 1rem', fontWeight: 700, color: 'var(--text-muted)' }}>{idx + 1}</td>
                        <td style={{ padding: '0.75rem 1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span>{proc.processName}</span>
                            {isInternal && (
                              <span style={{
                                fontSize: '0.625rem',
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                backgroundColor: 'var(--info-bg)',
                                color: 'var(--info-text)',
                                border: '1px solid var(--info-border)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}>
                                <ShieldCheck size={10} />
                                {t('enums.processType.INTERNAL_VERIFICATION', { defaultValue: 'Internal Verification' })}
                              </span>
                            )}
                            {isExternal && (
                              <span style={{
                                fontSize: '0.625rem',
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                backgroundColor: 'var(--success-bg)',
                                color: 'var(--success-text)',
                                border: '1px solid var(--success-border)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}>
                                <Stethoscope size={10} />
                                {t('enums.processType.EXTERNAL_VERIFICATION', { defaultValue: 'External Verification' })}
                              </span>
                            )}
                            {proc.reworkActive && (
                              <span style={{
                                fontSize: '0.625rem',
                                fontWeight: 700,
                                padding: '1px 5px',
                                borderRadius: '4px',
                                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                                color: '#EF4444'
                              }}>
                                {t('workOrder.reworkActive')}
                              </span>
                            )}
                            {!proc.reworkActive && proc.reworkCount > 0 && (
                              <span style={{
                                fontSize: '0.625rem',
                                fontWeight: 700,
                                padding: '1px 5px',
                                borderRadius: '4px',
                                backgroundColor: 'rgba(245, 158, 11, 0.1)',
                                color: '#D97706'
                              }}>
                                {t('workOrder.reworkedCount', { count: proc.reworkCount })}
                              </span>
                            )}
                            {repetitionsForStep.length > 0 && (
                              <span style={{
                                fontSize: '0.625rem',
                                fontWeight: 700,
                                padding: '1px 5px',
                                borderRadius: '4px',
                                backgroundColor: 'rgba(139, 92, 246, 0.1)',
                                color: '#8B5CF6'
                              }} title={t('workOrder.stepRepeatedInCycles', { count: repetitionsForStep.length })}>
                                {t('workOrder.repeatedCount', { count: repetitionsForStep.length })}
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ padding: '0.75rem 1rem', color: 'var(--text-primary)', fontWeight: 500 }}>
                          {isExternal ? (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                              <span style={{ color: 'var(--accent-primary)', fontWeight: 600 }}>
                                {workOrder.doctor?.name
                                  ? (workOrder.doctor.clinicName
                                    ? `${workOrder.doctor.name} (${workOrder.doctor.clinicName})`
                                    : workOrder.doctor.name)
                                  : t('dashboard.unassigned')}
                              </span>
                              <RoleBadge role="DOCTOR" />
                            </div>
                          ) : proc.technician ? (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                              <span>{`${proc.technician.firstName} ${proc.technician.lastName}`}</span>
                              <RoleBadge role={proc.technician.role || (isInternal ? 'ADMIN' : 'TECHNICIAN')} />
                            </div>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>{t('dashboard.unassigned')}</span>
                          )}
                        </td>
                        <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>{startTimeStr}</td>
                        <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>{endTimeStr}</td>

                        {/* Work Time Column */}
                        <td style={{ padding: '0.75rem 1rem', verticalAlign: 'middle' }}>
                          {(() => {
                            const hasWorkTime = (proc.totalActiveDuration && proc.totalActiveDuration > 0);
                            const cycleCount = 1 + (proc.reworkCount || 0) + repetitionsForStep.length;

                            if (stepStatus === 'COMPLETED') {
                              return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                  <span style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    fontWeight: 700,
                                    color: '#10B981',
                                    backgroundColor: 'rgba(16, 185, 129, 0.08)',
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                    fontSize: '0.8125rem',
                                    border: '1px solid rgba(16, 185, 129, 0.2)',
                                    width: 'fit-content'
                                  }}>
                                    <Clock size={12} />
                                    {formatDuration(proc.totalActiveDuration)}
                                  </span>
                                  {cycleCount > 1 && (
                                    <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                                      {cycleCount} {t('workOrders.attempts', { defaultValue: 'attempts' })}
                                    </span>
                                  )}
                                </div>
                              );
                            }

                            if (hasWorkTime) {
                              return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                  <span style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    fontWeight: 700,
                                    color: '#8B5CF6',
                                    backgroundColor: 'rgba(139, 92, 246, 0.08)',
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                    fontSize: '0.8125rem',
                                    border: '1px solid rgba(139, 92, 246, 0.2)',
                                    width: 'fit-content'
                                  }}>
                                    <Clock size={12} />
                                    {formatDuration(proc.totalActiveDuration)}
                                  </span>
                                  <span style={{ fontSize: '0.6875rem', color: '#D97706', fontWeight: 600 }}>
                                    {stepStatus === 'IN_PROGRESS'
                                      ? `+ Attempt #${cycleCount} running`
                                      : stepStatus === 'PAUSED'
                                        ? `+ Attempt #${cycleCount} paused`
                                        : `(${t('workOrders.prevCycle', { defaultValue: 'Prev. cycle' })})`}
                                  </span>
                                </div>
                              );
                            }

                            if (stepStatus === 'IN_PROGRESS') {
                              return (
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  fontSize: '0.75rem',
                                  fontWeight: 600,
                                  color: '#F59E0B',
                                  backgroundColor: 'rgba(245, 158, 11, 0.08)',
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  width: 'fit-content'
                                }}>
                                  <Clock size={11} className="animate-pulse" />
                                  {t('common.running', { defaultValue: 'Running' })}
                                </span>
                              );
                            }

                            if (stepStatus === 'PAUSED') {
                              return (
                                <span style={{ fontSize: '0.75rem', color: '#F59E0B', fontStyle: 'italic' }}>
                                  {t('enums.processStatus.PAUSED', { defaultValue: 'Paused' })}
                                </span>
                              );
                            }

                            return <span style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>—</span>;
                          })()}
                        </td>

                        {/* Time Audit Column */}
                        <td style={{ padding: '0.75rem 1rem' }}>
                          {hasLogs ? (
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              style={{
                                padding: '3px 8px',
                                fontSize: '0.75rem',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                color: 'var(--accent-primary, #3B82F6)',
                                border: '1px solid var(--border)',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                backgroundColor: 'transparent'
                              }}
                              onClick={() => setExpandedAuditRow(isExpanded ? null : proc.id)}
                            >
                              <HistoryIcon size={12} />
                              <span>{isExpanded ? t('workOrder.hideAudit') : t('workOrder.viewAuditCount', { count: combinedLogs.length })}</span>
                            </button>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', fontStyle: 'italic' }}>{t('workOrder.noActivityLogs')}</span>
                          )}
                        </td>

                        <td style={{ padding: '0.75rem 1rem' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '2px 8px',
                            borderRadius: '100px',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            color: badgeColor,
                            backgroundColor: badgeBg
                          }}>
                            {statusLabel}
                          </span>
                        </td>

                        <td style={{ padding: '0.75rem 1rem' }}>
                          {!proc.isVerification && isLabAdminOrOwner && (proc.technicianId === user?.id || user?.role === 'SUPER_ADMIN') && !['COMPLETED', 'FAILED', 'CANCELLED'].includes(workOrder.status) ? (
                            (() => {
                              const precedingComplete = processes
                                .filter((p: any) => p.sequence < proc.sequence)
                                .every((p: any) => p.status === 'COMPLETED');

                              if (stepStatus === 'NOT_STARTED') {
                                if (precedingComplete) {
                                  return (
                                    <button
                                      type="button"
                                      className="btn btn--primary btn--sm"
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', backgroundColor: '#3B82F6', border: 'none', padding: '4px 10px', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                                      onClick={() => handleProcessAction(proc.id, 'start')}
                                    >
                                      <Play size={12} /> {t('workOrder.startProcess', { defaultValue: 'Start' })}
                                    </button>
                                  );
                                }
                                return (
                                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                    <Clock size={11} /> {t('techDashboard.precedingStepBlocked', { defaultValue: 'Preceding step pending' })}
                                  </span>
                                );
                              }

                              if (stepStatus === 'IN_PROGRESS') {
                                return (
                                  <div style={{ display: 'inline-flex', gap: '6px' }}>
                                    <button
                                      type="button"
                                      className="btn btn--warning btn--sm"
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', border: 'none', padding: '4px 8px', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                                      onClick={() => handleProcessAction(proc.id, 'pause')}
                                    >
                                      <Pause size={12} /> {t('workOrder.pauseProcess', { defaultValue: 'Pause' })}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn--primary btn--sm"
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', backgroundColor: '#10B981', border: 'none', padding: '4px 8px', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                                      onClick={() => handleProcessAction(proc.id, 'end')}
                                    >
                                      <CheckCircle2 size={12} /> {t('workOrder.endProcess', { defaultValue: 'Complete' })}
                                    </button>
                                  </div>
                                );
                              }

                              if (stepStatus === 'PAUSED') {
                                return (
                                  <div style={{ display: 'inline-flex', gap: '6px' }}>
                                    <button
                                      type="button"
                                      className="btn btn--success btn--sm"
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', backgroundColor: '#10B981', color: '#fff', border: 'none', padding: '4px 8px', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                                      onClick={() => handleProcessAction(proc.id, 'resume')}
                                    >
                                      <Play size={12} /> {t('workOrder.resumeProcess', { defaultValue: 'Resume' })}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn--primary btn--sm"
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', backgroundColor: '#10B981', border: 'none', padding: '4px 8px', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                                      onClick={() => handleProcessAction(proc.id, 'end')}
                                    >
                                      <CheckCircle2 size={12} /> {t('workOrder.endProcess', { defaultValue: 'Complete' })}
                                    </button>
                                  </div>
                                );
                              }

                              return <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>—</span>;
                            })()
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>—</span>
                          )}
                        </td>
                      </tr>

                      {/* Collapsible Audit Logs */}
                      {isExpanded && hasLogs && (
                        <tr style={{ backgroundColor: 'rgba(111, 174, 217, 0.02)' }}>
                          <td colSpan={9} style={{ padding: '0.75rem 1rem 1rem 2.5rem', borderBottom: '1px solid var(--border)' }}>
                            <div style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.75rem',
                              padding: '1rem',
                              border: '1px solid var(--border)',
                              borderRadius: '8px',
                              backgroundColor: 'var(--bg-surface)'
                            }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.25rem' }}>
                                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                  {t('workOrder.processActivityHistory')} &mdash; {proc.processName}
                                </div>
                                {(() => {
                                  const cycleCount = 1 + (proc.reworkCount || 0) + repetitionsForStep.length;
                                  if (!proc.totalActiveDuration && cycleCount <= 1) return null;
                                  return (
                                    <div style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '6px',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      color: '#10B981',
                                      backgroundColor: 'rgba(16, 185, 129, 0.1)',
                                      border: '1px solid rgba(16, 185, 129, 0.25)',
                                      padding: '3px 10px',
                                      borderRadius: '100px'
                                    }}>
                                      <Clock size={12} />
                                      <span>{t('workOrders.totalWorkTime', { defaultValue: 'Total Work Time' })}: {formatDuration(proc.totalActiveDuration)}</span>
                                      {cycleCount > 1 && (
                                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.7rem', fontWeight: 600 }}>
                                          • {cycleCount} {t('workOrders.attempts', { defaultValue: 'attempts' })}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })()}
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                                {(() => {
                                  const chronologicalEndLogs = combinedLogs
                                    .filter((l: any) => l.action === 'END')
                                    .sort((a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

                                  return combinedLogs.map((log: any, lidx: number) => {
                                    const durationPill = log.action === 'END' ? extractDurationFromNote(log.notes) : null;
                                    const attemptIdx = log.action === 'END'
                                      ? chronologicalEndLogs.findIndex((l: any) => l.id === log.id)
                                      : -1;
                                    const attemptLabel = (chronologicalEndLogs.length > 1 && attemptIdx !== -1)
                                      ? ` (${t('workOrders.attempt', { defaultValue: 'Attempt' })} #${attemptIdx + 1})`
                                      : '';
                                  const getActionLabel = (act: string) => {
                                    if (proc.isVerification) {
                                      if (act === 'START') return t('enums.processAction.START_VERIFICATION', { defaultValue: 'Verification Started' });
                                      if (act === 'END') return t('enums.processAction.END_VERIFICATION', { defaultValue: 'Verification Ended' });
                                    }
                                    return t(`enums.processAction.${act}`, { defaultValue: act.replace('_', ' ') });
                                  };

                                  const getActionColor = (act: string) => {
                                    switch (act) {
                                      case 'START': return 'var(--accent-primary, #3B82F6)';
                                      case 'PAUSE': return 'var(--warning, #F59E0B)';
                                      case 'RESUME': return 'var(--accent-primary, #3B82F6)';
                                      case 'END': return 'var(--success, #10B981)';
                                      case 'REWORK_TRIGGERED':
                                      case 'REWORK_ASSIGNED': return '#EF4444';
                                      case 'REWORK_COMPLETED': return '#10B981';
                                      case 'REWORK_APPROVED': return '#8B5CF6';
                                      case 'REPETITION_RESET': return '#F97316';
                                      case 'REPETITION_TRIGGERED': return '#EC4899';
                                      default: return 'var(--text-secondary)';
                                    }
                                  };

                                  return (
                                    <div key={lidx} style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                                      <div style={{
                                        width: '8px',
                                        height: '8px',
                                        borderRadius: '50%',
                                        backgroundColor: getActionColor(log.action),
                                        marginTop: '5px',
                                        flexShrink: 0
                                      }} />
                                      <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                                          <span style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                            <span style={{ color: getActionColor(log.action) }}>{getActionLabel(log.action)}{attemptLabel}</span>
                                            {durationPill && (
                                              <span style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '3px',
                                                marginLeft: '6px',
                                                padding: '1px 6px',
                                                borderRadius: '4px',
                                                fontSize: '0.7rem',
                                                fontWeight: 700,
                                                backgroundColor: 'rgba(16, 185, 129, 0.12)',
                                                color: '#10B981',
                                                border: '1px solid rgba(16, 185, 129, 0.2)'
                                              }}>
                                                <Clock size={10} />
                                                {durationPill}
                                              </span>
                                            )}
                                          </span>
                                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                            {formatDateTime(log.timestamp, i18n.language, user?.timezone)}
                                          </span>
                                        </div>
                                        {log.notes && (
                                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontStyle: 'italic', marginTop: '2px' }}>
                                            {formatAuditNote(log.notes, t)}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                  });
                                })()}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Printable QR Modal */}
      <QRLabelModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        workOrder={{
          folioNumber: workOrder.folioNumber,
          boxNumber: workOrder.boxNumber,
          patient: workOrder.patient,
          doctor: workOrder.doctor,
          qrToken: workOrder.qrToken
        }}
      />
    </div>
  );
}
