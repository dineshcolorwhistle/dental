import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth, useSocket } from '../context';
import {
  Search,
  Clock,
  Play,
  Pause,
  CheckCircle2,
  Lock,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  X,
  Calendar,
  User,
  Activity,
  Clipboard,
  ShieldCheck,
  AlertTriangle,
  History,
  FileText,
  QrCode,
  MessageCircle,
} from 'lucide-react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-hot-toast';
import {
  technicianPortalService,
  messagingService,
  workOrderService,
  type TechnicianWorkOrderListItem,
  type TechnicianProcessItem,
} from '../services';
import { formatDate, formatDateTime, formatTime } from '../utils/dateUtils';
import { useAppDate } from '../hooks';
import { QRLabelModal, WorkOrderChat, RoleBadge, ToothIcon } from '../components';
import { formatAuditNote } from '../utils/audit-formatter';
import { NoteHistoryThread } from '../components/NoteHistoryThread';

// Digital timer sub-component for premium visual effect
function ProcessTimer({ startedAt, lastPausedAt, totalPauseDuration, status }: {
  startedAt: string | null;
  lastPausedAt: string | null;
  totalPauseDuration: number;
  status: string;
}) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!startedAt) {
      setSeconds(0);
      return;
    }

    const calculateElapsed = () => {
      const startTime = new Date(startedAt).getTime();
      const now = new Date().getTime();

      let pauseTime = totalPauseDuration * 1000;
      if (status === 'PAUSED' && lastPausedAt) {
        const pauseStart = new Date(lastPausedAt).getTime();
        pauseTime += (now - pauseStart);
      }

      const elapsed = Math.max(0, now - startTime - pauseTime);
      setSeconds(Math.floor(elapsed / 1000));
    };

    calculateElapsed();

    if (status !== 'IN_PROGRESS') {
      return;
    }

    const interval = setInterval(calculateElapsed, 1000);
    return () => clearInterval(interval);
  }, [startedAt, lastPausedAt, totalPauseDuration, status]);

  const formatTime = (totalSecs: number) => {
    const hrs = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    return [
      hrs.toString().padStart(2, '0'),
      mins.toString().padStart(2, '0'),
      secs.toString().padStart(2, '0')
    ].join(':');
  };

  return (
    <div style={{
      fontFamily: 'monospace',
      fontSize: '1.25rem',
      fontWeight: 700,
      color: status === 'PAUSED' ? 'var(--warning)' : 'var(--accent-primary)',
      backgroundColor: status === 'PAUSED' ? 'rgba(241,196,15,0.08)' : 'rgba(111,174,217,0.08)',
      padding: '4px 12px',
      borderRadius: '6px',
      border: `1px solid ${status === 'PAUSED' ? 'var(--warning)' : 'var(--accent-primary)'}`,
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px'
    }}>
      <Clock size={16} />
      <span>{formatTime(seconds)}</span>
    </div>
  );
}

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

export function TechnicianWorkOrdersPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { formatDate: appFormatDate } = useAppDate();
  const { socket, isConnected } = useSocket();
  const [workOrders, setWorkOrders] = useState<TechnicianWorkOrderListItem[]>([]);
  const [unreadChatCounts, setUnreadChatCounts] = useState<Record<string, number>>({});
  const [onlyUnreadFilter, setOnlyUnreadFilter] = useState(false);

  const unreadWOCount = useMemo(() => {
    return Object.values(unreadChatCounts).filter((c) => c > 0).length;
  }, [unreadChatCounts]);

  const workOrdersRef = useRef<TechnicianWorkOrderListItem[]>([]);
  useEffect(() => {
    workOrdersRef.current = workOrders;
  }, [workOrders]);
  const [selectedOrder, setSelectedOrder] = useState<TechnicianWorkOrderListItem | null>(null);
  const [activeTab, setActiveTab] = useState<'ALL' | 'PENDING' | 'IN_PROGRESS' | 'COMPLETED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrWO, setQrWO] = useState<any>(null);

  const [detailTab, setDetailTab] = useState<'general' | 'process' | 'chat'>('general');
  const [isNotesExpanded, setIsNotesExpanded] = useState(false);

  const handleCloseDetailModal = () => {
    if (selectedOrder?.id) {
      setUnreadChatCounts((prev) => ({ ...prev, [selectedOrder.id]: 0 }));
    }
    setSelectedOrder(null);
  };

  const handleAddNote = async (content: string) => {
    if (!selectedOrder) return;
    const newNote = await workOrderService.addNote(selectedOrder.id, content);
    setSelectedOrder((prev: any) =>
      prev
        ? {
            ...prev,
            notesList: [...(prev.notesList || []), newNote],
          }
        : null
    );
  };

  const handleUpdateNote = async (noteId: string, content: string) => {
    if (!selectedOrder) return;
    const updated = await workOrderService.updateNote(selectedOrder.id, noteId, content);
    setSelectedOrder((prev: any) =>
      prev
        ? {
            ...prev,
            notesList: (prev.notesList || []).map((n: any) =>
              n.id === noteId ? updated : n
            ),
          }
        : null
    );
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!selectedOrder) return;
    await workOrderService.deleteNote(selectedOrder.id, noteId);
    setSelectedOrder((prev: any) =>
      prev
        ? {
            ...prev,
            notesList: (prev.notesList || []).filter((n: any) => n.id !== noteId),
          }
        : null
    );
  };

  useEffect(() => {
    if (!selectedOrder) {
      setDetailTab('general');
    }
  }, [selectedOrder]);

  const fetchWorkOrders = useCallback(async () => {
    try {
      const [data, counts] = await Promise.all([
        technicianPortalService.getAssignedWorkOrders(activeTab),
        messagingService.getWorkOrderUnreadCounts(),
      ]);
      setWorkOrders(data);
      setUnreadChatCounts(counts);

      // Refresh selected order details if drawer is open to update stepper and logs
      if (selectedOrder) {
        const updated = await technicianPortalService.getWorkOrderDetail(selectedOrder.id);
        setSelectedOrder(updated);
      }
    } catch {
      toast.error(t('workOrder.failedRetrieveWorkOrders'));
    } finally {
      setLoading(false);
    }
  }, [activeTab, selectedOrder?.id, t]);

  useEffect(() => {
    fetchWorkOrders();
  }, [activeTab]);

  useEffect(() => {
    const selectWoId = searchParams.get('selectWo');
    if (selectWoId && !selectedOrder) {
      const found = workOrders.find((w) => w.id === selectWoId);
      if (found) {
        setSelectedOrder(found);
        setSearchParams(
          (params) => {
            const next = new URLSearchParams(params);
            next.delete('selectWo');
            return next;
          },
          { replace: true }
        );
      } else if (!loading) {
        workOrderService
          .getById(selectWoId)
          .then((wo) => {
            if (wo) {
              setSelectedOrder(wo as any);
              setSearchParams(
                (params) => {
                  const next = new URLSearchParams(params);
                  next.delete('selectWo');
                  return next;
                },
                { replace: true }
              );
            }
          })
          .catch(() => {
            // Ignore if error
          });
      }
    }
  }, [searchParams, setSearchParams, workOrders, selectedOrder, loading]);

  useEffect(() => {
    if (!socket) return;

    const handleSocketUpdate = () => {
      fetchWorkOrders();
    };

    const handleMessageReceived = (msg: any) => {
      if (msg.conversation?.workOrderId) {
        const woId = msg.conversation.workOrderId;
        setUnreadChatCounts((prev) => ({
          ...prev,
          [woId]: (prev[woId] || 0) + 1,
        }));

        const targetWO = workOrdersRef.current.find((w) => w.id === woId);
        const folio = targetWO?.folioNumber || 'Work Order';
        const patient = targetWO?.patient ? ` (${targetWO.patient})` : '';

        toast(
          (tToast) => (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', width: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <MessageCircle size={18} style={{ color: '#8B5CF6', flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-heading, #1E293B)' }}>
                    {t('workOrderChat.newMessage', { defaultValue: 'New Message' })}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #64748B)' }}>
                    {folio}{patient}
                  </div>
                </div>
              </div>
              <button
                className="btn btn--sm btn--primary"
                style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
                onClick={() => {
                  toast.dismiss(tToast.id);
                  if (targetWO) {
                    setSelectedOrder(targetWO);
                    setDetailTab('chat');
                    setUnreadChatCounts((prev) => ({ ...prev, [woId]: 0 }));
                  }
                }}
              >
                {t('common.view', { defaultValue: 'Open' })}
              </button>
            </div>
          ),
          { duration: 6000, id: `wo-msg-${woId}` }
        );
      }
    };

    socket.on('work_order_created', handleSocketUpdate);
    socket.on('work_order_updated', handleSocketUpdate);
    socket.on('message_received', handleMessageReceived);

    return () => {
      socket.off('work_order_created', handleSocketUpdate);
      socket.off('work_order_updated', handleSocketUpdate);
      socket.off('message_received', handleMessageReceived);
    };
  }, [socket, fetchWorkOrders, t]);

  useEffect(() => {
    if (isConnected) {
      fetchWorkOrders();
    }
  }, [isConnected, fetchWorkOrders]);

  // Drawer clicked backdrop is handled directly via overlay onClick event.

  const handleSelectOrder = async (order: TechnicianWorkOrderListItem) => {
    try {
      setLoading(true);
      setDetailTab('general');
      const detail = await technicianPortalService.getWorkOrderDetail(order.id);
      setSelectedOrder(detail);
    } catch {
      toast.error(t('workOrder.failedLoadDetails'));
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (processId: string, action: 'start' | 'pause' | 'resume' | 'end') => {
    let actionLoadingKey = 'startingProcess';
    if (action === 'pause') actionLoadingKey = 'pausingProcess';
    else if (action === 'resume') actionLoadingKey = 'resumingProcess';
    else if (action === 'end') actionLoadingKey = 'endingProcess';

    const loadingToast = toast.loading(t(`techDashboard.${actionLoadingKey}`));
    try {
      if (action === 'start') {
        await technicianPortalService.startProcess(processId);
        toast.success(t('techDashboard.processStarted'), { id: loadingToast });
      } else if (action === 'pause') {
        await technicianPortalService.pauseProcess(processId);
        toast.success(t('techDashboard.processPaused'), { id: loadingToast });
      } else if (action === 'resume') {
        await technicianPortalService.resumeProcess(processId);
        toast.success(t('techDashboard.processResumed'), { id: loadingToast });
      } else if (action === 'end') {
        await technicianPortalService.endProcess(processId);
        toast.success(t('techDashboard.processEnded'), { id: loadingToast });
      }
      fetchWorkOrders();
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || t('techDashboard.processActionFailed', { action: t(`techDashboard.action.${action}`) });
      toast.error(errMsg, { id: loadingToast });
    }
  };

  // Helper check if previous sequence steps are completed
  const isPrecedingStepCompleted = (currentProc: TechnicianProcessItem, processes: TechnicianProcessItem[]) => {
    return processes
      .filter((p) => p.sequence < currentProc.sequence)
      .every((p) => p.status === 'COMPLETED');
  };

  // Filter local items by search query and unread filter
  const filteredOrders = workOrders
    .filter((wo) => {
      if (onlyUnreadFilter && !(unreadChatCounts[wo.id] > 0)) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        wo.folioNumber.toLowerCase().includes(q) ||
        (wo.patient && wo.patient.toLowerCase().includes(q)) ||
        (wo.doctor?.name && wo.doctor.name.toLowerCase().includes(q)) ||
        (wo.doctor?.clinicName && wo.doctor.clinicName.toLowerCase().includes(q)) ||
        (wo.prosthesisType?.name && wo.prosthesisType.name.toLowerCase().includes(q)) ||
        (wo.boxNumber && wo.boxNumber.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      if (onlyUnreadFilter) {
        const unreadA = unreadChatCounts[a.id] || 0;
        const unreadB = unreadChatCounts[b.id] || 0;
        if (unreadA !== unreadB) return unreadB - unreadA;
      }
      return 0;
    });

  const getMyStep = (wo: TechnicianWorkOrderListItem) => {
    // 1. Try to find an active step (IN_PROGRESS or PAUSED) assigned to the technician
    const activeStep = wo.processes.find(
      (p) => p.technicianId === user?.id && (p.status === 'IN_PROGRESS' || p.status === 'PAUSED')
    );
    if (activeStep) return activeStep;

    // 2. Try to find an active rework step assigned to the technician
    const reworkStep = wo.processes.find(
      (p) => p.technicianId === user?.id && p.reworkActive && p.status !== 'COMPLETED'
    );
    if (reworkStep) return reworkStep;

    // 3. Try to find a pending step (NOT_STARTED) assigned to the technician
    const pendingStep = wo.processes.find(
      (p) => p.technicianId === user?.id && p.status === 'NOT_STARTED'
    );
    if (pendingStep) return pendingStep;

    // 4. Fallback to the last completed step or any step assigned to the technician
    const mySteps = wo.processes.filter((p) => p.technicianId === user?.id);
    if (mySteps.length > 0) {
      return mySteps[mySteps.length - 1];
    }
    return undefined;
  };

  const getActionBadgeColor = (status: string) => {
    switch (status) {
      case 'COMPLETED':
        return 'rgba(46,204,113,0.1)';
      case 'IN_PROGRESS':
        return 'rgba(111,174,217,0.1)';
      case 'PAUSED':
        return 'rgba(241,196,15,0.1)';
      default:
        return 'var(--bg-card)';
    }
  };

  const getActionTextColor = (status: string) => {
    switch (status) {
      case 'COMPLETED':
        return 'var(--success)';
      case 'IN_PROGRESS':
        return 'var(--accent-primary)';
      case 'PAUSED':
        return 'var(--warning)';
      default:
        return 'var(--text-secondary)';
    }
  };

  const formatActivityTime = (timeStr: string) => {
    return formatTime(timeStr, i18n.language, user?.timezone, {
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
    });
  };

  const formatDurationString = (secs: number) => {
    if (secs < 60) return `${secs}s`;
    const mins = Math.round(secs / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remainingMins = mins % 60;
    return `${hrs}h ${remainingMins}m`;
  };

  if (loading && workOrders.length === 0) {
    return (
      <div className="loading-container" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '60vh' }}>
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div className="work-orders-page animate-fade-in" style={{ position: 'relative' }}>
      {/* Search and Tabs Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
        <div>
          <h1 className="dashboard-page__title">{t('navigation.workOrders')}</h1>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', margin: '4px 0 0 0' }}>
            {t('workOrder.manageAssignedProcesses')}
          </p>
        </div>

        <div className="search-input-wrap">
          <Search size={16} className="search-input__icon" />
          <input
            id="input-tech-wo-search"
            type="text"
            className="form-input search-input"
            placeholder={t('workOrders.searchPlaceholder', { defaultValue: 'Search by folio, patient, doctor...' })}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="search-input__clear"
              onClick={() => setSearchQuery('')}
              title={t('common.clear', { defaultValue: 'Clear' })}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Tabs Row */}
      <div style={{ display: 'flex', gap: '0.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.75rem', marginBottom: '1.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        {(['ALL', 'PENDING', 'IN_PROGRESS', 'COMPLETED'] as const).map((tab) => (
          <button
            key={tab}
            className={`btn btn--sm ${activeTab === tab && !onlyUnreadFilter ? 'btn--primary' : 'btn--outline'}`}
            style={{ padding: '0.35rem 1rem', borderRadius: '100px', fontSize: '0.75rem', textTransform: 'capitalize' }}
            onClick={() => { setActiveTab(tab); setSelectedOrder(null); setOnlyUnreadFilter(false); }}
          >
            {tab === 'ALL' ? t('workOrder.allAssigned') : tab === 'PENDING' ? t('enums.processStatus.NOT_STARTED') : tab === 'IN_PROGRESS' ? t('workOrder.inProgressPausedTab') : t('enums.processStatus.COMPLETED')}
          </button>
        ))}

        {/* Unread Chats Filter */}
        <button
          type="button"
          className={`btn btn--sm ${onlyUnreadFilter ? 'btn--primary' : 'btn--outline'}`}
          style={{
            padding: '0.35rem 1rem',
            borderRadius: '100px',
            fontSize: '0.75rem',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            borderColor: onlyUnreadFilter ? '#7C3AED' : unreadWOCount > 0 ? 'var(--info-border)' : undefined,
            backgroundColor: onlyUnreadFilter ? '#7C3AED' : unreadWOCount > 0 ? 'var(--info-bg)' : undefined,
            color: onlyUnreadFilter ? '#FFFFFF' : unreadWOCount > 0 ? 'var(--info-text)' : undefined,
            cursor: 'pointer',
          }}
          onClick={() => {
            setOnlyUnreadFilter((prev) => !prev);
            setSelectedOrder(null);
          }}
        >
          <MessageCircle size={14} />
          <span>{t('workOrders.unreadChats', { defaultValue: 'Unread Chats' })}</span>
          {unreadWOCount > 0 && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: '16px',
                height: '16px',
                padding: '0 4px',
                borderRadius: '9999px',
                fontSize: '0.65rem',
                fontWeight: 700,
                backgroundColor: onlyUnreadFilter ? '#ffffff' : '#EF4444',
                color: onlyUnreadFilter ? '#7C3AED' : '#ffffff',
              }}
            >
              {unreadWOCount}
            </span>
          )}
        </button>
      </div>

      {/* Main Container: Full width card list since detail drawer is now a premium modal */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {filteredOrders.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '4rem 2rem', border: '1.5px dashed var(--border)', borderRadius: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
            <Clipboard size={42} style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
            <h4 style={{ fontWeight: 500 }}>{t('workOrder.noAssignedFound')}</h4>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', maxWidth: '320px', margin: '0' }}>
              {t('workOrder.noAssignedFoundDesc')}
            </p>
          </div>
        ) : (
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
            gap: '1.5rem'
          }}>
            {filteredOrders.map((wo) => {
              const myStep = getMyStep(wo);
              const isSelected = selectedOrder?.id === wo.id;
              if (!myStep) return null;

              return (
                <div
                  key={wo.id}
                  className="card active-card animate-fade-in"
                  style={{
                    padding: '1.5rem',
                    borderRadius: '12px',
                    border: isSelected ? '2px solid var(--accent-primary)' : '1px solid var(--border)',
                    backgroundColor: 'var(--bg-surface)',
                    boxShadow: 'var(--shadow-sm)',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '1.25rem',
                  }}
                  onClick={() => handleSelectOrder(wo)}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                      <div>
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)', backgroundColor: 'var(--accent-primary-light)', padding: '2px 8px', borderRadius: '100px', marginRight: '6px' }}>
                          {wo.folioNumber}
                        </span>
                        <h4 style={{ display: 'inline', fontWeight: 600, fontSize: '0.9rem' }}>{wo.patient}</h4>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <button
                          type="button"
                          style={{
                            border: 'none',
                            background: 'transparent',
                            cursor: 'pointer',
                            color: 'var(--accent-primary, #6FAED9)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '2px',
                            position: 'relative',
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedOrder(wo);
                            setDetailTab('chat');
                            setUnreadChatCounts((prev) => ({
                              ...prev,
                              [wo.id]: 0,
                            }));
                          }}
                          title={t('workOrderChat.title')}
                        >
                          <MessageCircle size={16} />
                          {unreadChatCounts[wo.id] > 0 && (
                            <span style={{
                              position: 'absolute',
                              top: '-2px',
                              right: '-2px',
                              width: '8px',
                              height: '8px',
                              borderRadius: '50%',
                              backgroundColor: '#EF4444',
                              border: '1.5px solid var(--bg-surface)'
                            }} />
                          )}
                        </button>
                        <button
                          type="button"
                          style={{
                            border: 'none',
                            background: 'transparent',
                            cursor: 'pointer',
                            color: '#0284C7',
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '2px',
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/work-orders/${wo.id}/odontogram`);
                          }}
                          title={t('odontogram.actionTitle', { defaultValue: 'Odontogram' })}
                        >
                          <ToothIcon size={16} />
                        </button>
                        <button
                          type="button"
                          style={{
                            border: 'none',
                            background: 'transparent',
                            cursor: 'pointer',
                            color: 'var(--text-muted)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '2px',
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setQrWO(wo);
                            setShowQrModal(true);
                          }}
                          title={t('workOrder.printQRLabel')}
                        >
                          <QrCode size={16} />
                        </button>
                      </div>
                    </div>

                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '0.75rem' }}>
                      <div>{t('dashboard.prosthesis')}: <strong>{wo.prosthesisType?.name}</strong></div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span>{t('dashboard.doctor')}: <strong>{wo.doctor?.name}{wo.doctor?.clinicName ? ` (${wo.doctor.clinicName})` : ''}</strong></span>
                        {wo.doctor && <RoleBadge role="DOCTOR" size="xs" />}
                      </div>
                      <div>{t('workOrder.boxNo')}: <strong>{wo.boxNumber || t('common.na')}</strong></div>
                      {wo.deliveryDate && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--warning-text)', fontWeight: 600 }}>
                          <Calendar size={13} style={{ color: 'var(--warning-text)', flexShrink: 0 }} />
                          <span>{t('workOrders.deliveryDate', { defaultValue: 'Delivery Date' })}: <strong>{appFormatDate(wo.deliveryDate)}</strong></span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    {/* Step assigned to this technician highlight block */}
                    <div style={{
                      backgroundColor: getActionBadgeColor(myStep.status),
                      padding: '0.5rem 0.75rem',
                      borderRadius: '8px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      border: '1px solid var(--border)'
                    }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <span style={{ fontSize: '0.625rem', color: 'var(--text-muted)' }}>{t('workOrder.myStepAssignment')}</span>
                        <span style={{ fontSize: '0.8rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span>
                            {myStep.isVerification
                              ? myStep.technicianId
                                ? t('workOrders.internalVerification', { defaultValue: 'Verification (Internal)' })
                                : t('workOrders.externalVerification', { defaultValue: 'Verification (External)' })
                              : myStep.processName}
                          </span>
                          {myStep.reworkActive && (
                            <span style={{ fontSize: '0.625rem', fontWeight: 700, padding: '1px 4px', borderRadius: '4px', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#EF4444' }}>{t('dashboard.rework')}</span>
                          )}
                          {!myStep.reworkActive && (myStep.reworkCount || 0) > 0 && (
                            <span style={{ fontSize: '0.625rem', fontWeight: 700, padding: '1px 4px', borderRadius: '4px', backgroundColor: 'rgba(245, 158, 11, 0.1)', color: '#D97706' }}>{t('workOrder.reworkedCount', { count: myStep.reworkCount })}</span>
                          )}
                          {(() => {
                            const repetitions = (wo.repetitionLogs || []).filter((r: any) =>
                              r.verificationStage === myStep.processName ||
                              (r.completedSteps && r.completedSteps.split(', ').map((s: string) => s.trim()).includes(myStep.processName))
                            );
                            if (repetitions.length > 0) {
                              return (
                                <span style={{ fontSize: '0.625rem', fontWeight: 700, padding: '1px 4px', borderRadius: '4px', backgroundColor: 'rgba(139, 92, 246, 0.1)', color: '#8B5CF6' }}>{t('workOrder.repeatedCount', { count: repetitions.length })}</span>
                              );
                            }
                            return null;
                          })()}
                        </span>
                      </div>
                      <span style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        color: getActionTextColor(myStep.status),
                        textTransform: 'uppercase',
                        letterSpacing: '0.02em'
                      }}>
                        {t(`enums.processStatus.${myStep.status}`)}
                      </span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.75rem' }}>
                      <span style={{ fontSize: '0.6875rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                        {t('workOrder.created')}: {formatDate(wo.createdAt, i18n.language, user?.timezone, { day: 'numeric', month: 'short' })}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '2px', fontSize: '0.7rem', color: 'var(--accent-primary)', fontWeight: 600 }}>
                        {t('workOrder.viewDetailsStepper')} <ChevronRight size={12} />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Details Stepper Premium Modal */}
      {selectedOrder && (() => {
        const myStep = getMyStep(selectedOrder);
        const isCompleted = myStep ? myStep.status === 'COMPLETED' : false;
        const isActive = myStep ? myStep.status === 'IN_PROGRESS' : false;
        const isPaused = myStep ? myStep.status === 'PAUSED' : false;
        const isReady = myStep ? myStep.status === 'NOT_STARTED' && isPrecedingStepCompleted(myStep, selectedOrder.processes) : false;
        const isBlocked = myStep ? myStep.status === 'NOT_STARTED' && !isReady : false;

        const activeRework = myStep ? (selectedOrder.reworkLogs || []).find(
          (r: any) => r.processName === myStep.processName && (r.status === 'Pending' || r.status === 'In Progress')
        ) : null;

        const latestRepetition = myStep ? (selectedOrder.repetitionLogs || []).find((r: any) =>
          r.completedSteps && r.completedSteps.split(', ').map((s: string) => s.trim()).includes(myStep.processName)
        ) : null;

        return (
        <div className="modal-overlay" onClick={handleCloseDetailModal}>
          <div
            className="modal modal--lg animate-fade-in"
            style={{ maxHeight: '90vh', width: '95%', display: 'flex', flexDirection: 'column' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal__header" style={{ padding: '1.5rem 1.75rem 1rem 1.75rem', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
              <div>
                <h2 className="modal__title" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 800, color: 'var(--text-primary)' }}>
                    {t('workOrder.woFolio', { folio: selectedOrder.folioNumber })}
                  </span>
                  <span style={{
                    fontSize: '0.875rem',
                    fontWeight: 600,
                    padding: '3px 10px',
                    borderRadius: '6px',
                    backgroundColor: 'rgba(111, 174, 217, 0.1)',
                    color: 'var(--accent-primary)',
                    border: '1px solid rgba(111, 174, 217, 0.2)'
                  }}>
                    {selectedOrder.patient}
                  </span>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    style={{
                      padding: '3px 10px',
                      fontSize: '0.75rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      borderRadius: '6px',
                      height: '26px'
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setQrWO(selectedOrder);
                      setShowQrModal(true);
                    }}
                  >
                    <QrCode size={13} />
                    <span>{t('workOrder.printQR')}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    style={{
                      padding: '3px 10px',
                      fontSize: '0.75rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      borderRadius: '6px',
                      height: '26px',
                      color: 'var(--primary)',
                      borderColor: 'var(--info-border)'
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/work-orders/${selectedOrder.id}/odontogram`);
                    }}
                    title={t('odontogram.actionTitle', { defaultValue: 'Odontogram' })}
                  >
                    <ToothIcon size={13} />
                    <span>{t('odontogram.actionTitle', { defaultValue: 'Odontogram' })}</span>
                  </button>
                </h2>
                <p className="modal__subtitle" style={{ marginTop: '4px' }}>
                  {t('workOrder.interactiveStepperSubtitle')}
                </p>
              </div>
              <button
                className="modal__close"
                onClick={handleCloseDetailModal}
                aria-label={t('common.close')}
              >
                <X size={20} />
              </button>
            </div>

            {/* Persistent Top Action Bar for Current / Next Process */}
            {myStep && (
              <div
                style={{
                  padding: '0.875rem 1.75rem',
                  backgroundColor: 'var(--bg-card)',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.625rem',
                  flexShrink: 0
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.75rem'
                  }}
                >
                  {/* Process Info */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        color: 'var(--accent-primary)',
                        backgroundColor: 'rgba(59, 130, 246, 0.1)',
                        padding: '3px 8px',
                        borderRadius: '4px',
                        border: '1px solid rgba(59, 130, 246, 0.2)'
                      }}
                    >
                      {t('workOrder.step')} {myStep.sequence + 1} / {selectedOrder.processes.length}
                    </span>
                    <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-heading)' }}>
                      {myStep.isVerification
                        ? myStep.technicianId
                          ? t('workOrders.internalVerification', { defaultValue: 'Verification (Internal)' })
                          : t('workOrders.externalVerification', { defaultValue: 'Verification (External)' })
                        : myStep.processName}
                    </span>

                    {/* State Badge */}
                    {myStep.reworkActive && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          color: '#EF4444',
                          backgroundColor: 'rgba(239, 68, 68, 0.12)',
                          padding: '3px 9px',
                          borderRadius: '12px',
                          border: '1px solid rgba(239, 68, 68, 0.25)'
                        }}
                      >
                        <AlertTriangle size={12} />
                        {t('workOrder.reworkActive', { defaultValue: 'Rework Active' })} #{activeRework?.reworkCount || myStep.reworkCount || 1}
                      </span>
                    )}

                    {!myStep.reworkActive && latestRepetition && !isCompleted && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          color: '#8B5CF6',
                          backgroundColor: 'rgba(139, 92, 246, 0.12)',
                          padding: '3px 9px',
                          borderRadius: '12px',
                          border: '1px solid rgba(139, 92, 246, 0.25)'
                        }}
                      >
                        <History size={12} />
                        {t('workOrder.repeatedCount', { count: latestRepetition.repetitionCount, defaultValue: `Repeat Cycle #${latestRepetition.repetitionCount}` })}
                      </span>
                    )}

                    {isActive && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: 'var(--accent-primary)',
                          backgroundColor: 'rgba(59, 130, 246, 0.12)',
                          padding: '3px 9px',
                          borderRadius: '12px'
                        }}
                      >
                        <span
                          style={{
                            width: '6px',
                            height: '6px',
                            borderRadius: '50%',
                            backgroundColor: 'var(--accent-primary)'
                          }}
                          className="animate-pulse"
                        />
                        {t('enums.processStatus.IN_PROGRESS', { defaultValue: 'In Progress' })}
                      </span>
                    )}

                    {isPaused && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: 'var(--warning)',
                          backgroundColor: 'rgba(245, 158, 11, 0.12)',
                          padding: '3px 9px',
                          borderRadius: '12px'
                        }}
                      >
                        <Pause size={12} />
                        {t('enums.processStatus.PAUSED', { defaultValue: 'Paused' })}
                      </span>
                    )}

                    {isCompleted && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: 'var(--success)',
                          backgroundColor: 'rgba(16, 185, 129, 0.12)',
                          padding: '3px 9px',
                          borderRadius: '12px'
                        }}
                      >
                        <CheckCircle2 size={12} />
                        {t('enums.processStatus.COMPLETED', { defaultValue: 'Completed' })}
                      </span>
                    )}

                    {isReady && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: '#0284C7',
                          backgroundColor: 'rgba(2, 132, 199, 0.1)',
                          padding: '3px 9px',
                          borderRadius: '12px'
                        }}
                      >
                        <Play size={11} />
                        {t('enums.processStatus.NOT_STARTED', { defaultValue: 'Ready to Start' })}
                      </span>
                    )}

                    {isBlocked && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: 'var(--text-muted)',
                          backgroundColor: 'rgba(148, 163, 184, 0.15)',
                          padding: '3px 9px',
                          borderRadius: '12px'
                        }}
                      >
                        <Lock size={12} />
                        {t('workOrder.blockedSequenceMsg')}
                      </span>
                    )}
                  </div>

                  {/* Timer & Action Buttons */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                    {(isActive || isPaused) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Clock size={15} style={{ color: 'var(--text-muted)' }} />
                        <ProcessTimer
                          startedAt={myStep.startedAt}
                          lastPausedAt={myStep.lastPausedAt}
                          totalPauseDuration={myStep.totalPauseDuration}
                          status={myStep.status}
                        />
                      </div>
                    )}

                    {/* Action buttons */}
                    {myStep.status === 'NOT_STARTED' && !isBlocked && (
                      <button
                        type="button"
                        className={myStep.reworkActive ? 'btn btn--danger' : 'btn btn--primary'}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '0.55rem 1.35rem',
                          fontWeight: 700,
                          fontSize: '0.875rem',
                          backgroundColor: myStep.reworkActive ? '#DC2626' : undefined,
                          borderColor: myStep.reworkActive ? '#DC2626' : undefined,
                          color: myStep.reworkActive ? '#ffffff' : undefined,
                          boxShadow: myStep.reworkActive ? '0 2px 8px rgba(220, 38, 38, 0.35)' : '0 2px 8px rgba(59, 130, 246, 0.35)'
                        }}
                        onClick={() => handleAction(myStep.id, 'start')}
                      >
                        <Play size={16} /> {myStep.reworkActive ? t('workOrder.startRework', { defaultValue: 'Start Rework' }) : t('workOrder.startProcess')}
                      </button>
                    )}

                    {isActive && (
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="btn btn--warning"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '0.5rem 1rem',
                            fontWeight: 600,
                            fontSize: '0.85rem'
                          }}
                          onClick={() => handleAction(myStep.id, 'pause')}
                        >
                          <Pause size={15} /> {t('workOrder.pauseProcess')}
                        </button>
                        <button
                          type="button"
                          className="btn btn--primary"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '0.5rem 1rem',
                            fontWeight: 600,
                            fontSize: '0.85rem'
                          }}
                          onClick={() => handleAction(myStep.id, 'end')}
                        >
                          <CheckCircle2 size={15} /> {t('workOrder.endProcess')}
                        </button>
                      </div>
                    )}

                    {isPaused && (
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="btn btn--success"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '0.5rem 1rem',
                            fontWeight: 600,
                            fontSize: '0.85rem',
                            color: '#fff'
                          }}
                          onClick={() => handleAction(myStep.id, 'resume')}
                        >
                          <Play size={15} /> {t('workOrder.resumeProcess')}
                        </button>
                        <button
                          type="button"
                          className="btn btn--primary"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '0.5rem 1rem',
                            fontWeight: 600,
                            fontSize: '0.85rem'
                          }}
                          onClick={() => handleAction(myStep.id, 'end')}
                        >
                          <CheckCircle2 size={15} /> {t('workOrder.endProcess')}
                        </button>
                      </div>
                    )}

                    {isCompleted && (
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          color: 'var(--success)',
                          fontWeight: 600,
                          fontSize: '0.85rem',
                          backgroundColor: 'rgba(16, 185, 129, 0.08)',
                          padding: '0.45rem 0.85rem',
                          borderRadius: '6px',
                          border: '1px solid rgba(16, 185, 129, 0.2)'
                        }}
                      >
                        <CheckCircle2 size={16} />
                        <span>
                          {t('workOrder.completedTotalActiveTime', {
                            duration: formatDurationString(myStep.totalActiveDuration)
                          })}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Active rework banner */}
                {myStep.reworkActive && activeRework && (
                  <div
                    style={{
                      display: 'flex',
                      gap: '8px',
                      alignItems: 'flex-start',
                      backgroundColor: 'rgba(231,76,60,0.06)',
                      border: '1px solid rgba(231,76,60,0.2)',
                      borderRadius: '6px',
                      padding: '0.45rem 0.75rem',
                      fontSize: '0.78rem',
                      color: 'var(--text-primary)'
                    }}
                  >
                    <AlertTriangle size={15} style={{ color: 'var(--danger)', flexShrink: 0, marginTop: '2px' }} />
                    <div style={{ flex: 1 }}>
                      <strong style={{ color: 'var(--danger)', marginRight: '6px' }}>
                        ⚠️ {t('workOrder.assignedReworkTitle', { count: activeRework.reworkCount })}:
                      </strong>
                      <span>
                        {t('workOrder.flaggedReworkDesc', {
                          name: `${activeRework.initiatedBy?.firstName || t('enums.userRole.ADMIN')} ${activeRework.initiatedBy?.lastName || ''}`,
                          stage: activeRework.verificationStage,
                          date: formatDateTime(activeRework.initiatedAt, i18n.language, user?.timezone, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                        })}
                      </span>
                    </div>
                  </div>
                )}

                {/* Repetition banner */}
                {!myStep.reworkActive && latestRepetition && !isCompleted && (
                  <div
                    style={{
                      display: 'flex',
                      gap: '8px',
                      alignItems: 'center',
                      backgroundColor: 'rgba(139, 92, 246, 0.06)',
                      border: '1px solid rgba(139, 92, 246, 0.2)',
                      borderRadius: '6px',
                      padding: '0.45rem 0.75rem',
                      fontSize: '0.78rem',
                      color: 'var(--text-primary)'
                    }}
                  >
                    <History size={15} style={{ color: '#8B5CF6', flexShrink: 0 }} />
                    <div>
                      <strong style={{ color: '#8B5CF6', marginRight: '6px' }}>
                        🔄 {t('workOrder.partRepetitionTitle', { count: latestRepetition.repetitionCount })}:
                      </strong>
                      <span>
                        {t('workOrder.partRepetitionDesc', {
                          stage: latestRepetition.verificationStage,
                          name: `${latestRepetition.initiatedBy?.firstName || t('enums.userRole.ADMIN')} ${latestRepetition.initiatedBy?.lastName || ''}`
                        })}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Modal Tabs navigation */}
            <div style={{ padding: '0 1.75rem', marginTop: '0.75rem', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
              <div className="modal-tabs" style={{ display: 'flex', gap: '1.5rem' }}>
                <button
                  type="button"
                  className={`modal-tab-btn ${detailTab === 'general' ? 'modal-tab-btn--active' : ''}`}
                  onClick={() => setDetailTab('general')}
                  style={{
                    padding: '0.75rem 0.5rem',
                    fontWeight: 600,
                    border: 'none',
                    borderBottom: detailTab === 'general' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                    color: detailTab === 'general' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    fontSize: '0.875rem'
                  }}
                >
                  {t('workOrder.generalInformation')}
                </button>
                <button
                  type="button"
                  className={`modal-tab-btn ${detailTab === 'process' ? 'modal-tab-btn--active' : ''}`}
                  onClick={() => setDetailTab('process')}
                  style={{
                    padding: '0.75rem 0.5rem',
                    fontWeight: 600,
                    border: 'none',
                    borderBottom: detailTab === 'process' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                    color: detailTab === 'process' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    fontSize: '0.875rem'
                  }}
                >
                  {t('workOrder.processAndAudit')}
                </button>
                <button
                  type="button"
                  className={`modal-tab-btn ${detailTab === 'chat' ? 'modal-tab-btn--active' : ''}`}
                  onClick={() => setDetailTab('chat')}
                  style={{
                    padding: '0.75rem 0.5rem',
                    fontWeight: 600,
                    border: 'none',
                    borderBottom: detailTab === 'chat' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                    color: detailTab === 'chat' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    fontSize: '0.875rem'
                  }}
                >
                  {t('workOrders.chatTab', { defaultValue: 'Chat' })}
                </button>
              </div>
            </div>

            <div className="modal__body" style={{ padding: '1.75rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              {detailTab === 'general' && (
                <>
                  {/* General Specs Block */}
                  <div style={{ borderBottom: '1px solid var(--border)', paddingBottom: '1.25rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.25rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                      <div>
                        <span style={{ display: 'block', fontSize: '0.6875rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}>{t('workOrder.createdOn')}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 500, color: 'var(--text-primary)' }}>
                          <Calendar size={14} style={{ color: 'var(--accent-primary)' }} />
                          <span>{appFormatDate(selectedOrder.createdAt, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                        </div>
                      </div>
                      {selectedOrder.deliveryDate && (
                        <div>
                          <span style={{ display: 'block', fontSize: '0.6875rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}>
                            {t('workOrders.deliveryDate', { defaultValue: 'Delivery Date' })}
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, color: '#D97706' }}>
                            <Calendar size={14} style={{ color: '#D97706' }} />
                            <span>{appFormatDate(selectedOrder.deliveryDate, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                          </div>
                        </div>
                      )}
                      <div>
                        <span style={{ display: 'block', fontSize: '0.6875rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}>{t('workOrder.doctor')}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 500, color: 'var(--text-primary)', flexWrap: 'wrap' }}>
                          <User size={14} style={{ color: 'var(--accent-primary)' }} />
                          <span>{selectedOrder.doctor?.name}{selectedOrder.doctor?.clinicName ? ` (${selectedOrder.doctor.clinicName})` : ''}</span>
                          {selectedOrder.doctor && <RoleBadge role="DOCTOR" size="xs" />}
                        </div>
                      </div>
                      <div>
                        <span style={{ display: 'block', fontSize: '0.6875rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}>{t('workOrder.color')}</span>
                        <span style={{
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          color: 'var(--text-primary)',
                          backgroundColor: 'rgba(111, 174, 217, 0.1)',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          border: '1px solid var(--border)',
                          display: 'inline-block'
                        }}>{selectedOrder.color}</span>
                      </div>
                      {selectedOrder.boxNumber && (
                        <div>
                          <span style={{ display: 'block', fontSize: '0.6875rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '2px' }}>{t('workOrder.boxNumber')}</span>
                          <span style={{
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            color: 'var(--text-primary)',
                            backgroundColor: 'rgba(148, 163, 184, 0.08)',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--border)',
                            display: 'inline-block'
                          }}>{selectedOrder.boxNumber}</span>
                        </div>
                      )}
                    </div>
                    {selectedOrder.specification && (
                      <div style={{
                        marginTop: '1rem',
                        padding: '0.75rem 1rem',
                        backgroundColor: 'var(--bg-card)',
                        borderRadius: '8px',
                        fontSize: '0.8rem',
                        border: '1px solid var(--border)',
                        lineHeight: '1.5',
                        color: 'var(--text-primary)'
                      }}>
                        <strong style={{ display: 'block', fontSize: '0.6875rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>{t('workOrder.dentalSpecInstructions')}</strong>
                        {selectedOrder.specification}
                      </div>
                    )}

                    {/* Odontogram Quick Access */}
                    <div style={{
                      marginTop: '1rem',
                      padding: '0.875rem 1rem',
                      backgroundColor: 'rgba(2, 132, 199, 0.05)',
                      borderRadius: '8px',
                      border: '1px solid rgba(2, 132, 199, 0.2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.75rem'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
                        <div style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '6px',
                          backgroundColor: 'var(--primary-light)',
                          color: 'var(--primary)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}>
                          <ToothIcon size={18} />
                        </div>
                        <div>
                          <span style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)', display: 'block' }}>
                            {t('odontogram.actionTitle', { defaultValue: 'Odontogram' })}
                          </span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                            {t('odontogram.technicianSubtitle', { defaultValue: 'View and edit teeth diagnostics and treatment plan' })}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          color: 'var(--primary)',
                          borderColor: 'var(--info-border)',
                          backgroundColor: 'var(--bg-surface)',
                          fontSize: '0.8rem',
                          fontWeight: 600
                        }}
                        onClick={() => {
                          navigate(`/work-orders/${selectedOrder.id}/odontogram`);
                        }}
                      >
                        <ToothIcon size={14} />
                        <span>{t('odontogram.openOdontogram', { defaultValue: 'Open Odontogram' })}</span>
                      </button>
                    </div>
                  </div>

                  {/* Collapsible Notes Section */}
                  <div style={{
                    borderBottom: '1px solid var(--border)',
                    paddingBottom: '1rem',
                  }}>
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
                        padding: '0.375rem 0',
                        cursor: 'pointer',
                        color: 'var(--text-heading)',
                        fontWeight: 700,
                        fontSize: '0.875rem'
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <FileText size={16} />
                        <span>{t('workOrders.notesHistory', { defaultValue: 'Notes & Thread' })}</span>
                        {((selectedOrder as any).notesList?.length || selectedOrder.notes) ? (
                          <span style={{ fontSize: '0.75rem', backgroundColor: 'rgba(59, 130, 246, 0.1)', color: 'var(--accent-primary, #3B82F6)', padding: '1px 6px', borderRadius: '10px' }}>
                            {((selectedOrder as any).notesList?.length || 0) + (selectedOrder.notes ? 1 : 0)}
                          </span>
                        ) : null}
                      </span>
                      {isNotesExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>

                    {isNotesExpanded && (
                      <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                        {/* Admin Notes (Read-only for Technicians) */}
                        {selectedOrder.notes && (
                          <div style={{
                            backgroundColor: 'var(--bg-overlay, #f8fafc)',
                            padding: '0.75rem',
                            borderRadius: '8px',
                            border: '1px solid var(--border)'
                          }}>
                            <span style={{ display: 'block', fontSize: '0.6875rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: '0.25rem' }}>
                              {t('workOrder.adminNotes', { defaultValue: 'Admin Notes' })}
                            </span>
                            <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', lineHeight: '1.5' }}>
                              {selectedOrder.notes}
                            </div>
                          </div>
                        )}

                        {/* Notes History Thread */}
                        <NoteHistoryThread
                          notesList={(selectedOrder as any).notesList || []}
                          currentUserId={user?.id || ''}
                          userRole={user?.role || ''}
                          onAddNote={handleAddNote}
                          onUpdateNote={handleUpdateNote}
                          onDeleteNote={handleDeleteNote}
                        />
                      </div>
                    )}
                  </div>
                </>
              )}

              {detailTab === 'process' && (
                <>
                  {/* Stepper Timeline Tracker */}
                  <div style={{ borderBottom: '1px solid var(--border)', paddingBottom: '1.25rem' }}>
                    <h4 style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Activity size={14} /> {t('workOrder.workflowStepperSequence')}
                    </h4>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      {selectedOrder.processes.map((proc, index) => {
                        const isCompleted = proc.status === 'COMPLETED';
                        const isActive = proc.status === 'IN_PROGRESS';
                        const isPaused = proc.status === 'PAUSED';
                        const isAssignedToMe = proc.technicianId === user?.id;
                        const isReady = proc.status === 'NOT_STARTED' && isPrecedingStepCompleted(proc, selectedOrder.processes);
                        const isBlocked = proc.status === 'NOT_STARTED' && !isReady;

                        const isExternal =
                          proc.processType === 'EXTERNAL_VERIFICATION' ||
                          (proc.isVerification && (!proc.technicianId || proc.technicianId === selectedOrder?.doctorId)) ||
                          proc.processName?.toLowerCase().includes('external');

                        const isInternal =
                          !isExternal &&
                          (proc.processType === 'INTERNAL_VERIFICATION' ||
                           proc.isVerification ||
                           proc.processName?.toLowerCase().includes('internal') ||
                           proc.processName?.toLowerCase().includes('verification'));

                        const assignedRole = isExternal
                          ? 'DOCTOR'
                          : proc.technician
                            ? (proc.technician.role || (isInternal ? 'ADMIN' : 'TECHNICIAN'))
                            : null;

                        return (
                          <div
                            key={proc.id}
                            style={{
                              display: 'flex',
                              gap: '12px',
                              alignItems: 'center',
                              position: 'relative'
                            }}
                          >
                            {/* Vertically linking timeline lines */}
                            {index < selectedOrder.processes.length - 1 && (
                              <div style={{
                                position: 'absolute',
                                left: '11px',
                                top: '24px',
                                bottom: '-12px',
                                width: '2px',
                                backgroundColor: isCompleted ? 'var(--success)' : 'var(--border)',
                                zIndex: 1
                              }} />
                            )}

                            {/* Timeline Dot/Icon */}
                            <div
                              style={{
                                width: '24px',
                                height: '24px',
                                borderRadius: '50%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                zIndex: 2,
                                backgroundColor: isCompleted
                                  ? 'var(--success)'
                                  : isPaused
                                    ? 'var(--warning)'
                                    : isActive
                                      ? 'var(--accent-primary)'
                                      : isBlocked
                                        ? 'var(--border)'
                                        : 'var(--bg-card)',
                                border: `1.5px solid ${isCompleted ? 'var(--success)' : isPaused ? 'var(--warning)' : isActive ? 'var(--accent-primary)' : 'var(--text-muted)'}`,
                                color: '#fff',
                              }}
                              className={isActive ? 'animate-pulse' : ''}
                            >
                              {isCompleted ? (
                                <CheckCircle2 size={13} />
                              ) : isBlocked ? (
                                <Lock size={10} style={{ color: 'var(--text-muted)' }} />
                              ) : (
                                <span style={{ fontSize: '0.65rem', fontWeight: 700, color: isActive || isPaused ? '#fff' : 'var(--text-secondary)' }}>
                                  {proc.sequence + 1}
                                </span>
                              )}
                            </div>

                            {/* Process Card Item Details */}
                            <div style={{
                              flex: 1,
                              padding: '0.6rem 0.75rem',
                              borderRadius: '8px',
                              backgroundColor: (isActive || isPaused) ? 'var(--bg-card)' : 'var(--bg-surface)',
                              border: `1px solid ${(isActive || isPaused) ? 'var(--accent-primary)' : 'var(--border)'}`,
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center'
                            }}>
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: '0.8rem', fontWeight: 600, color: (isActive || isPaused) ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                                    {proc.isVerification
                                      ? proc.technicianId
                                        ? t('workOrders.internalVerification', { defaultValue: 'Verification (Internal)' })
                                        : t('workOrders.externalVerification', { defaultValue: 'Verification (External)' })
                                      : proc.processName}
                                  </span>
                                  {isAssignedToMe && (
                                    <span style={{ fontSize: '0.58rem', fontWeight: 700, color: 'var(--success)', backgroundColor: 'rgba(46,204,113,0.08)', padding: '1px 6px', borderRadius: '4px', border: '1px solid rgba(46,204,113,0.2)' }}>
                                      {t('workOrder.assignedToMe')}
                                    </span>
                                  )}
                                  {proc.reworkActive && (
                                    <span style={{ fontSize: '0.58rem', fontWeight: 700, color: '#EF4444', backgroundColor: 'rgba(239, 68, 68, 0.08)', padding: '1px 6px', borderRadius: '4px', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
                                      {t('workOrder.reworkActive')}
                                    </span>
                                  )}
                                  {!proc.reworkActive && (proc.reworkCount || 0) > 0 && (
                                    <span style={{ fontSize: '0.58rem', fontWeight: 700, color: '#D97706', backgroundColor: 'rgba(245, 158, 11, 0.08)', padding: '1px 6px', borderRadius: '4px', border: '1px solid rgba(245, 158, 11, 0.2)' }}>
                                      {t('workOrder.reworkedCount', { count: proc.reworkCount })}
                                    </span>
                                  )}
                                  {(() => {
                                    const repetitions = (selectedOrder?.repetitionLogs || []).filter((r: any) =>
                                      r.verificationStage === proc.processName ||
                                      (r.completedSteps && r.completedSteps.split(', ').map((s: string) => s.trim()).includes(proc.processName))
                                    );
                                    if (repetitions.length > 0) {
                                      return (
                                        <span style={{ fontSize: '0.58rem', fontWeight: 700, color: '#8B5CF6', backgroundColor: 'rgba(139, 92, 246, 0.08)', padding: '1px 6px', borderRadius: '4px', border: '1px solid rgba(139, 92, 246, 0.2)' }} title={t('workOrder.stepRepeatedInCycles', { count: repetitions.length })}>
                                          {t('workOrder.repeatedCount', { count: repetitions.length })}
                                        </span>
                                      );
                                    }
                                    return null;
                                  })()}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                                    {isExternal ? t('workOrder.doctor', { defaultValue: 'Doctor' }) : t('workOrder.tech', { defaultValue: 'Tech' })}:{' '}
                                    <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>
                                      {isExternal
                                        ? (selectedOrder.doctor 
                                            ? (selectedOrder.doctor.clinicName 
                                                ? `${selectedOrder.doctor.name} (${selectedOrder.doctor.clinicName})` 
                                                : selectedOrder.doctor.name) 
                                            : t('dashboard.unassigned'))
                                        : proc.technician 
                                          ? `${proc.technician.firstName} ${proc.technician.lastName[0] ? `${proc.technician.lastName[0]}.` : proc.technician.lastName}` 
                                          : t('dashboard.unassigned')}
                                    </span>
                                  </span>
                                  {assignedRole && (
                                    <RoleBadge role={assignedRole} size="xs" />
                                  )}
                                </div>
                              </div>

                              {proc.totalActiveDuration > 0 && isCompleted && (
                                <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                  <ShieldCheck size={11} style={{ color: 'var(--success)' }} />
                                  {formatDurationString(proc.totalActiveDuration)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Audit Trail Timeline Logs */}
                  {(() => {
                    const myStep = getMyStep(selectedOrder);
                    if (!myStep) return null;

                    const combinedLogs = getCombinedProcessLogs(myStep, selectedOrder, t);
                    if (combinedLogs.length === 0) return null;

                    const getActionLabel = (act: string) => {
                      if (myStep.isVerification) {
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
                      <div style={{ marginTop: '1.25rem' }}>
                        <h4 style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <History size={14} /> {t('workOrder.processLogAuditTrail')}
                        </h4>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', paddingLeft: '8px', borderLeft: '2px solid var(--border)' }}>
                          {combinedLogs.map((log) => (
                            <div key={log.id} style={{ position: 'relative', fontSize: '0.75rem', display: 'flex', flexDirection: 'column' }}>
                              {/* Dot marker */}
                              <div style={{
                                position: 'absolute',
                                left: '-13px',
                                top: '4px',
                                width: '8px',
                                height: '8px',
                                borderRadius: '50%',
                                backgroundColor: getActionColor(log.action)
                              }} />
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                                <span style={{ color: getActionColor(log.action) }}>
                                  {getActionLabel(log.action)}
                                </span>
                                <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>
                                  {formatActivityTime(log.timestamp)}
                                </span>
                              </div>
                              {log.notes && (
                                <span style={{ color: 'var(--text-secondary)', marginTop: '2px', fontSize: '0.7rem' }}>
                                  {formatAuditNote(log.notes, t)}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </>
              )}
              {detailTab === 'chat' && (
                <div style={{ paddingTop: '0.25rem' }}>
                  <WorkOrderChat workOrderId={selectedOrder.id} />
                </div>
              )}
            </div>
          </div>
        </div>
        );
      })()}

      <QRLabelModal
        isOpen={showQrModal}
        onClose={() => {
          setShowQrModal(false);
          setQrWO(null);
        }}
        workOrder={qrWO}
      />
    </div>
  );
}
