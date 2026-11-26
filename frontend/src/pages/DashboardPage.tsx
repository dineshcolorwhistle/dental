import { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth, useSocket } from '../context';
import { useAppDate } from '../hooks';
import { TechnicianDashboardPage } from './TechnicianDashboardPage';
import { OwnerDashboardPage } from './OwnerDashboardPage';
import { SuperAdminDashboardPage } from './SuperAdminDashboardPage';
import {
  Activity,
  ClipboardList,
  ShieldCheck,
  Play,
  Pause,
  Check,
  Clock,
  AlertCircle,
  Loader2,
  CheckCircle2,
  X,
  Eye,
  History,
  Wrench,
  RotateCcw,
  UserCheck,
  ChevronDown,
  ChevronUp,
  Search,
  Plus,
  RefreshCw,
  Stethoscope,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { workOrderService } from '../services';
import { ViewWorkOrderModal, SendWhatsAppModal, WhatsAppIcon } from '../components';

export function DashboardPage() {
  const { user } = useAuth();

  if (user?.role === 'SUPER_ADMIN') {
    return <SuperAdminDashboardPage />;
  }

  if (user?.role === 'TECHNICIAN') {
    return <TechnicianDashboardPage />;
  }

  if (user?.role === 'OWNER') {
    return <OwnerDashboardPage />;
  }

  return <AdminDashboardPage />;
}

function AdminDashboardPage() {
  const { t } = useTranslation();
  const { formatDateTime } = useAppDate();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedAlert, setSelectedAlert] = useState<any>(null);
  const [showOutcomeModal, setShowOutcomeModal] = useState(false);
  const [outcomeSaving, setOutcomeSaving] = useState(false);
  const [selectedWOId, setSelectedWOId] = useState<string | null>(null);
  const [showViewModal, setShowViewModal] = useState(false);
  const [hoverTooltip, setHoverTooltip] = useState<{
    type: 'rework' | 'repetition';
    tech: any;
    rect: DOMRect;
  } | null>(null);
  const [activeModalTech, setActiveModalTech] = useState<any | null>(null);
  const [activeModalType, setActiveModalType] = useState<'rework' | 'repetition' | null>(null);
  const [whatsAppModalData, setWhatsAppModalData] = useState<{
    recipientName: string;
    recipientPhone: string;
    workOrderData: {
      workOrderId: string;
      folioNumber: string;
      boxNumber?: string | null;
    };
  } | null>(null);
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [showAllProductionTasks, setShowAllProductionTasks] = useState(false);
  const [activeActionTab, setActiveActionTab] = useState<'production' | 'verification' | null>(null);
  const [actionCenterSearch, setActionCenterSearch] = useState('');
  const [inProgressSearch, setInProgressSearch] = useState('');
  const [verificationSearch, setVerificationSearch] = useState('');

  const fetchDashboardData = useCallback(async () => {
    try {
      const data = await workOrderService.getDashboardStats();
      setStats(data);
    } catch (err) {
      console.error('Failed to load dashboard statistics', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const { socket, isConnected } = useSocket();

  useEffect(() => {
    const handleDismissTooltip = () => setHoverTooltip(null);
    window.addEventListener('scroll', handleDismissTooltip, true);
    window.addEventListener('resize', handleDismissTooltip);
    return () => {
      window.removeEventListener('scroll', handleDismissTooltip, true);
      window.removeEventListener('resize', handleDismissTooltip);
    };
  }, []);

  useEffect(() => {
    fetchDashboardData();

    if (!socket) return;

    // Listen to real-time events to reload dashboard stats
    socket.on('work_order_created', fetchDashboardData);
    socket.on('work_order_updated', fetchDashboardData);

    return () => {
      socket.off('work_order_created', fetchDashboardData);
      socket.off('work_order_updated', fetchDashboardData);
    };
  }, [socket, fetchDashboardData]);

  // Handle connection restore
  useEffect(() => {
    if (isConnected) {
      fetchDashboardData();
    }
  }, [isConnected, fetchDashboardData]);

  const handleStartVerification = async (workOrderId: string, processId: string) => {
    const loadingToast = toast.loading(t('dashboard.startingVerification'));
    try {
      await workOrderService.startVerification(workOrderId, processId);
      toast.success(t('dashboard.verificationStarted'), { id: loadingToast });
      fetchDashboardData();
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || t('dashboard.verificationFailed');
      toast.error(errMsg, { id: loadingToast });
    }
  };

  const triggerOutcomeSelection = (alertItem: any) => {
    setSelectedAlert(alertItem);
    setShowOutcomeModal(true);
  };

  const handleEndVerification = async (workOrderId: string, processId: string, outcome: 'SUCCESS' | 'REWORK' | 'REPETITION') => {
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
      fetchDashboardData();
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || t('dashboard.verificationCompleteFailed');
      toast.error(errMsg, { id: loadingToast });
    } finally {
      setOutcomeSaving(false);
    }
  };

  const handleProductionAction = async (workOrderId: string, processId: string, action: 'start' | 'pause' | 'resume' | 'end') => {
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
      fetchDashboardData();
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || t('techDashboard.processActionFailed', { action, defaultValue: 'Action failed' });
      toast.error(errMsg, { id: loadingToast });
    }
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return t('dashboard.greetingMorning');
    if (hour < 17) return t('dashboard.greetingAfternoon');
    return t('dashboard.greetingEvening');
  };

  const alerts = (stats?.verificationAlerts || []).filter((a: any) => a.status === 'NOT_STARTED' || a.status === 'IN_PROGRESS');
  const assignedProductionTasks = stats?.assignedProductionSteps || [];

  const filteredProductionTasks = useMemo(() => {
    if (!actionCenterSearch.trim()) return assignedProductionTasks;
    const term = actionCenterSearch.trim().toLowerCase();
    return assignedProductionTasks.filter((task: any) => {
      const folio = (task.folioNumber || '').toLowerCase();
      const patient = (task.patient || '').toLowerCase();
      const box = task.boxNumber ? String(task.boxNumber).toLowerCase() : '';
      const processName = (task.processName || '').toLowerCase();
      const doctor = (task.doctorName || '').toLowerCase();
      const status = (task.status || '').toLowerCase();
      return (
        folio.includes(term) ||
        patient.includes(term) ||
        box.includes(term) ||
        processName.includes(term) ||
        doctor.includes(term) ||
        status.includes(term)
      );
    });
  }, [assignedProductionTasks, actionCenterSearch]);

  const filteredAlerts = useMemo(() => {
    if (!actionCenterSearch.trim()) return alerts;
    const term = actionCenterSearch.trim().toLowerCase();
    return alerts.filter((alert: any) => {
      const folio = (alert.folioNumber || '').toLowerCase();
      const patient = (alert.patient || '').toLowerCase();
      const box = alert.boxNumber ? String(alert.boxNumber).toLowerCase() : '';
      const assignedTo = (alert.assignedTo || '').toLowerCase();
      const type = (alert.type || '').toLowerCase();
      const status = (alert.status || '').toLowerCase();
      const docNotes = (alert.externalDoctorNotes || '').toLowerCase();
      const docStatus = (alert.externalDoctorStatus || '').toLowerCase();
      return (
        folio.includes(term) ||
        patient.includes(term) ||
        box.includes(term) ||
        assignedTo.includes(term) ||
        type.includes(term) ||
        status.includes(term) ||
        docNotes.includes(term) ||
        docStatus.includes(term)
      );
    });
  }, [alerts, actionCenterSearch]);

  if (loading && !stats) {
    return (
      <div className="table-loading" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '60vh' }}>
        <Loader2 size={36} className="spinner" />
        <span style={{ marginLeft: '12px' }}>{t('dashboard.loadingAnalytics')}</span>
      </div>
    );
  }

  const displayedProductionTasks = actionCenterSearch.trim()
    ? filteredProductionTasks
    : (showAllProductionTasks ? filteredProductionTasks : filteredProductionTasks.slice(0, 3));
  const displayedAlerts = actionCenterSearch.trim()
    ? filteredAlerts
    : (showAllAlerts ? filteredAlerts : filteredAlerts.slice(0, 3));
  const effectiveActionTab = activeActionTab || (assignedProductionTasks.length > 0 ? 'production' : 'verification');
  const statusSummary = stats?.woStatusSummary || {};
  const pendingProcs = stats?.pendingProcesses || [];
  const inProgressWOs = stats?.inProgressWOs || [];
  const verificationWOs = stats?.verificationWOs || [];

  const filteredInProgressWOs = inProgressWOs.filter((wo: any) => {
    if (!inProgressSearch.trim()) return true;
    const term = inProgressSearch.trim().toLowerCase();
    const folio = (wo.folioNumber || '').toLowerCase();
    const patient = (wo.patient || '').toLowerCase();
    const doctor = (wo.doctor?.name || '').toLowerCase();
    const boxNumber = wo.boxNumber ? String(wo.boxNumber).toLowerCase() : '';

    const hasMatchingProcess = (wo.processes || []).some((p: any) => {
      const pName = (p.processName || '').toLowerCase();
      const techFirst = (p.technician?.firstName || '').toLowerCase();
      const techLast = (p.technician?.lastName || '').toLowerCase();
      const techFull = `${techFirst} ${techLast}`.trim();
      return pName.includes(term) || techFull.includes(term);
    });

    return (
      folio.includes(term) ||
      patient.includes(term) ||
      doctor.includes(term) ||
      boxNumber.includes(term) ||
      hasMatchingProcess
    );
  });

  const filteredVerificationWOs = verificationWOs.filter((wo: any) => {
    if (!verificationSearch.trim()) return true;
    const term = verificationSearch.trim().toLowerCase();
    const folio = (wo.folioNumber || '').toLowerCase();
    const patient = (wo.patient || '').toLowerCase();
    const doctor = (wo.doctor?.name || '').toLowerCase();
    const clinic = (wo.doctor?.clinicName || '').toLowerCase();
    const boxNumber = wo.boxNumber ? String(wo.boxNumber).toLowerCase() : '';

    const hasMatchingProcess = (wo.processes || []).some((p: any) => {
      const pName = (p.processName || '').toLowerCase();
      const techFirst = (p.technician?.firstName || '').toLowerCase();
      const techLast = (p.technician?.lastName || '').toLowerCase();
      const techFull = `${techFirst} ${techLast}`.trim();
      return pName.includes(term) || techFull.includes(term);
    });

    return (
      folio.includes(term) ||
      patient.includes(term) ||
      doctor.includes(term) ||
      clinic.includes(term) ||
      boxNumber.includes(term) ||
      hasMatchingProcess
    );
  });
  const repetitionLogs = stats?.repetitionLogs || [];
  const technicianActivityOverview = stats?.technicianActivityOverview || [];

  // Real computed breakdowns for KPI cards (no hardcoded/mock numbers)
  const internalAlertsCount = alerts.filter((a: any) => a.type === 'INTERNAL').length;
  const externalAlertsCount = alerts.filter((a: any) => a.type === 'EXTERNAL').length;
  const assignedPendingStepsCount = pendingProcs.filter(
    (p: any) => p.technicianName && p.technicianName !== 'Unassigned'
  ).length;
  const unassignedPendingStepsCount = Math.max(0, pendingProcs.length - assignedPendingStepsCount);
  const techStepsTodayCount = technicianActivityOverview.reduce(
    (sum: number, tech: any) => sum + Number(tech.completedToday || 0),
    0
  );

  return (
    <div className="dash-container animate-fade-in">
      {/* Greeting Header Banner */}
      <div className="dash-hero">
        <div className="dash-hero__left">
          <div className="dash-hero__title-row">
            <h1 className="dash-hero__title">
              {getGreeting()}, {user?.firstName}! 👋
            </h1>
            {isAdmin && user?.branchId && (
              <span className="dash-hero__scope-pill">
                <span className="dash-hero__scope-dot" aria-hidden="true" />
                {t('dashboard.branchScoped').replace(/[()]/g, '')}
              </span>
            )}
          </div>
          <p className="dash-hero__subtitle">
            <span>{t('dashboard.branchManagementConsole')}</span>
            {user?.branchName && (
              <>
                <span aria-hidden="true">•</span>
                <strong>{user.branchName}</strong>
              </>
            )}
            <span aria-hidden="true">•</span>
            <span>
              {isConnected
                ? t('dashboard.realTimeMonitoring')
                : t('sidebar.syncOffline', { defaultValue: 'Offline' })}
            </span>
          </p>
        </div>

        <div className="dash-hero__actions">
          {isAdmin && (
            <button
              type="button"
              className="dash-hero__cta"
              onClick={() => navigate('/work-orders')}
            >
              <Plus size={16} strokeWidth={2.25} />
              <span>{t('workOrders.newWorkOrder', { defaultValue: 'New Work Order' })}</span>
            </button>
          )}
          <button
            type="button"
            className="dash-hero__refresh-btn"
            onClick={fetchDashboardData}
            title={t('dashboard.refreshDashboard', { defaultValue: 'Refresh data' })}
            aria-label={t('dashboard.refreshDashboard', { defaultValue: 'Refresh data' })}
          >
            <RefreshCw size={15} className={loading ? 'spinner' : undefined} />
          </button>
        </div>
      </div>

      {/* 4 KPI Cards Row (100% Real Data) */}
      <div className="dash-kpi-grid">
        <div className="dash-kpi-card">
          <div className="dash-kpi-card__top">
            <span className="dash-kpi-card__label">{t('dashboard.activeOrders')}</span>
            <div className="dash-kpi-card__icon dash-kpi-card__icon--blue">
              <Activity size={16} />
            </div>
          </div>
          <div className="dash-kpi-card__main">
            <span className="dash-kpi-card__value">{stats?.inProgressWorkOrders ?? 0}</span>
            <span className="dash-kpi-chip dash-kpi-chip--blue">
              {t('dashboard.inProductionCount', {
                count: statusSummary.IN_PROGRESS || 0,
                defaultValue: `${statusSummary.IN_PROGRESS || 0} in production`,
              })}
            </span>
          </div>
          <div className="dash-kpi-card__footer">
            <span>
              {t('dashboard.assignedOrdersCount', {
                count: statusSummary.ASSIGNED || 0,
                defaultValue: `Assigned: ${statusSummary.ASSIGNED || 0}`,
              })}
            </span>
            <strong>
              {t('dashboard.createdOrdersCount', {
                count: statusSummary.CREATED || 0,
                defaultValue: `Created: ${statusSummary.CREATED || 0}`,
              })}
            </strong>
          </div>
        </div>

        <div className="dash-kpi-card">
          <div className="dash-kpi-card__top">
            <span className="dash-kpi-card__label">{t('dashboard.pendingVerifications')}</span>
            <div className="dash-kpi-card__icon dash-kpi-card__icon--violet">
              <ShieldCheck size={16} />
            </div>
          </div>
          <div className="dash-kpi-card__main">
            <span className="dash-kpi-card__value">{alerts.length}</span>
            <span className={`dash-kpi-chip ${alerts.length > 0 ? 'dash-kpi-chip--danger' : 'dash-kpi-chip--emerald'}`}>
              {alerts.length > 0
                ? t('dashboard.actionRequired', { defaultValue: 'Action Req.' })
                : t('dashboard.allClear', { defaultValue: 'All Clear' })}
            </span>
          </div>
          <div className="dash-kpi-card__footer">
            <span>
              {t('dashboard.internalCount', {
                count: internalAlertsCount,
                defaultValue: `${internalAlertsCount} Internal`,
              })}
            </span>
            <strong>
              {t('dashboard.externalCount', {
                count: externalAlertsCount,
                defaultValue: `${externalAlertsCount} External`,
              })}
            </strong>
          </div>
        </div>

        <div className="dash-kpi-card">
          <div className="dash-kpi-card__top">
            <span className="dash-kpi-card__label">{t('dashboard.pendingTechSteps')}</span>
            <div className="dash-kpi-card__icon dash-kpi-card__icon--amber">
              <Clock size={16} />
            </div>
          </div>
          <div className="dash-kpi-card__main">
            <span className="dash-kpi-card__value">{pendingProcs.length}</span>
            <span className="dash-kpi-chip dash-kpi-chip--amber">
              {t('dashboard.readyQueue', { defaultValue: 'Ready Queue' })}
            </span>
          </div>
          <div className="dash-kpi-card__footer">
            <span>
              {t('dashboard.assignedStepsCount', {
                count: assignedPendingStepsCount,
                defaultValue: `Assigned: ${assignedPendingStepsCount}`,
              })}
            </span>
            <strong>
              {t('dashboard.unassignedStepsCount', {
                count: unassignedPendingStepsCount,
                defaultValue: `Unassigned: ${unassignedPendingStepsCount}`,
              })}
            </strong>
          </div>
        </div>

        <div className="dash-kpi-card">
          <div className="dash-kpi-card__top">
            <span className="dash-kpi-card__label">{t('dashboard.completedToday')}</span>
            <div className="dash-kpi-card__icon dash-kpi-card__icon--emerald">
              <ClipboardList size={16} />
            </div>
          </div>
          <div className="dash-kpi-card__main">
            <span className="dash-kpi-card__value">{stats?.completedWorkOrders ?? 0}</span>
            <span className="dash-kpi-chip dash-kpi-chip--emerald">
              {t('dashboard.allTimeCompleted', {
                count: statusSummary.COMPLETED || 0,
                defaultValue: `All-time: ${statusSummary.COMPLETED || 0}`,
              })}
            </span>
          </div>
          <div className="dash-kpi-card__footer">
            <span>
              {t('dashboard.techStepsToday', {
                count: techStepsTodayCount,
                defaultValue: `${techStepsTodayCount} tech steps today`,
              })}
            </span>
            <strong>{t('dashboard.completed')}</strong>
          </div>
        </div>
      </div>

      {/* Unified Priority Tasks & Verification Alerts */}
      {(assignedProductionTasks.length > 0 || alerts.length > 0) && (
        <section className="dash-panel">
          <div className="dash-panel__header">
            <div className="dash-panel__title-wrap">
              <div className="dash-panel__icon dash-panel__icon--violet">
                <Wrench size={17} />
              </div>
              <div>
                <h2 className="dash-panel__title">
                  {t('dashboard.priorityTasksTitle', { defaultValue: 'Priority Tasks & Alerts' })}
                </h2>
                <p className="dash-panel__subtitle">
                  {t('dashboard.priorityTasksSubtitle', { defaultValue: 'Technician pipeline & verification queues' })}
                </p>
              </div>
            </div>

            {/* Search Bar & Show All / Show Top 3 Toggle */}
            <div className="dash-toolbar-right">
              <div className="dash-search-box">
                <Search size={14} className="dash-search-box__icon" />
                <input
                  type="text"
                  className="dash-search-box__input"
                  placeholder={
                    effectiveActionTab === 'production'
                      ? t('dashboard.searchTasksOrFolios', { defaultValue: 'Search tasks or folios...' })
                      : t('dashboard.searchVerificationAlerts', { defaultValue: 'Search verification alerts...' })
                  }
                  value={actionCenterSearch}
                  onChange={(e) => setActionCenterSearch(e.target.value)}
                />
                {actionCenterSearch && (
                  <button
                    type="button"
                    className="dash-search-box__clear"
                    onClick={() => setActionCenterSearch('')}
                    title={t('dashboard.clearSearch', { defaultValue: 'Clear search' })}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {effectiveActionTab === 'production' && !actionCenterSearch.trim() && assignedProductionTasks.length > 3 && (
                <button
                  type="button"
                  className="dash-show-toggle-btn"
                  onClick={() => setShowAllProductionTasks((prev) => !prev)}
                >
                  <span>
                    {showAllProductionTasks
                      ? t('dashboard.showTop3', { defaultValue: 'Show top 3' })
                      : t('dashboard.showAllWithCount', {
                          count: assignedProductionTasks.length,
                          defaultValue: `Show all (${assignedProductionTasks.length})`,
                        })}
                  </span>
                  {showAllProductionTasks ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              )}

              {effectiveActionTab === 'verification' && !actionCenterSearch.trim() && alerts.length > 3 && (
                <button
                  type="button"
                  className="dash-show-toggle-btn"
                  onClick={() => setShowAllAlerts((prev) => !prev)}
                >
                  <span>
                    {showAllAlerts
                      ? t('dashboard.showTop3', { defaultValue: 'Show top 3' })
                      : t('dashboard.showAllWithCount', {
                          count: alerts.length,
                          defaultValue: `Show all (${alerts.length})`,
                        })}
                  </span>
                  {showAllAlerts ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              )}
            </div>
          </div>

          <div className="dash-action-controls">
            {/* Segmented Tabs */}
            <div className="dash-tabs-track">
              {assignedProductionTasks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveActionTab('production')}
                  className={`dash-tab-btn ${effectiveActionTab === 'production' ? 'dash-tab-btn--active' : ''}`}
                >
                  <ClipboardList size={14} style={{ color: effectiveActionTab === 'production' ? '#2563EB' : 'currentColor' }} />
                  <span>{t('dashboard.myProductionTasks', { defaultValue: 'My Production Tasks' })}</span>
                  <span className="dash-tab-count dash-tab-count--blue">
                    {actionCenterSearch.trim() && effectiveActionTab === 'production'
                      ? `${filteredProductionTasks.length}/${assignedProductionTasks.length}`
                      : assignedProductionTasks.length}
                  </span>
                </button>
              )}

              {alerts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveActionTab('verification')}
                  className={`dash-tab-btn ${effectiveActionTab === 'verification' ? 'dash-tab-btn--active' : ''}`}
                >
                  <ShieldCheck size={14} style={{ color: effectiveActionTab === 'verification' ? '#7C3AED' : 'currentColor' }} />
                  <span>{t('dashboard.verificationAlerts', { defaultValue: 'Verification Alerts' })}</span>
                  <span className="dash-tab-count dash-tab-count--violet">
                    {actionCenterSearch.trim() && effectiveActionTab === 'verification'
                      ? `${filteredAlerts.length}/${alerts.length}`
                      : alerts.length}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Tab 1: My Production Tasks 3-Col Card Grid */}
          {effectiveActionTab === 'production' && (
            filteredProductionTasks.length === 0 ? (
              <div className="dash-empty-box">
                <Search size={24} style={{ color: 'var(--text-muted)', opacity: 0.6 }} />
                <h4>{t('dashboard.noMatchingTasks', { defaultValue: 'No matching production tasks found' })}</h4>
                <p>{t('dashboard.adjustSearchCriteria', { defaultValue: 'Try adjusting your search terms.' })}</p>
                <button
                  type="button"
                  className="dash-btn-ghost"
                  onClick={() => setActionCenterSearch('')}
                >
                  {t('dashboard.clearSearch', { defaultValue: 'Clear search' })}
                </button>
              </div>
            ) : (
              <div
                className={`dash-task-grid ${(showAllProductionTasks || Boolean(actionCenterSearch.trim())) ? 'dash-task-grid--scrollable' : ''}`}
              >
                {displayedProductionTasks.map((task: any) => {
                  const isNotStarted = task.status === 'NOT_STARTED';
                  const isInProgress = task.status === 'IN_PROGRESS';
                  const isPaused = task.status === 'PAUSED' || (task.status === 'IN_PROGRESS' && Boolean(task.lastPausedAt));

                  return (
                    <article key={task.id} className="dash-task-card">
                      <div>
                        <div className="dash-task-card__badges">
                          <span className="dash-chip dash-chip--folio">{task.folioNumber}</span>
                          {task.boxNumber && (
                            <span className="dash-chip dash-chip--box">
                              {t('workOrders.boxNumber', { defaultValue: 'Box' })} #{task.boxNumber}
                            </span>
                          )}
                          <span
                            className={`dash-chip ${
                              isNotStarted
                                ? 'dash-chip--neutral'
                                : isPaused
                                  ? 'dash-chip--warning'
                                  : 'dash-chip--info'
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

                        <h3 className="dash-task-card__patient" title={task.patient} style={{ marginTop: '0.625rem' }}>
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
                            onClick={() => {
                              setSelectedWOId(task.workOrderId);
                              setShowViewModal(true);
                            }}
                          >
                            <Eye size={13} />
                            <span>{t('dashboard.viewWO')}</span>
                          </button>

                          {Boolean(task.doctorPhone) && (
                            <button
                              type="button"
                              className="dash-btn-wa"
                              title={t('dashboard.sendWhatsApp', { defaultValue: 'Send WhatsApp' })}
                              onClick={() => {
                                setWhatsAppModalData({
                                  recipientName: task.doctorName || 'Doctor',
                                  recipientPhone: task.doctorPhone,
                                  workOrderData: {
                                    workOrderId: task.workOrderId,
                                    folioNumber: task.folioNumber,
                                    boxNumber: task.boxNumber,
                                  },
                                });
                              }}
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
                              onClick={() => handleProductionAction(task.workOrderId, task.id, 'start')}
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
                                onClick={() => handleProductionAction(task.workOrderId, task.id, 'pause')}
                              >
                                <Pause size={12} />
                                <span>{t('workOrder.pauseProcess', { defaultValue: 'Pause' })}</span>
                              </button>
                              <button
                                type="button"
                                className="dash-btn-success"
                                onClick={() => handleProductionAction(task.workOrderId, task.id, 'end')}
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
                                onClick={() => handleProductionAction(task.workOrderId, task.id, 'resume')}
                              >
                                <Play size={12} />
                                <span>{t('workOrder.resumeProcess', { defaultValue: 'Resume' })}</span>
                              </button>
                              <button
                                type="button"
                                className="dash-btn-primary"
                                onClick={() => handleProductionAction(task.workOrderId, task.id, 'end')}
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
                })}
              </div>
            )
          )}

          {/* Tab 2: Verification Alerts 3-Col Card Grid */}
          {effectiveActionTab === 'verification' && (
            filteredAlerts.length === 0 ? (
              <div className="dash-empty-box">
                <Search size={24} style={{ color: 'var(--text-muted)', opacity: 0.6 }} />
                <h4>{t('dashboard.noMatchingAlerts', { defaultValue: 'No matching verification alerts found' })}</h4>
                <p>{t('dashboard.adjustSearchCriteria', { defaultValue: 'Try adjusting your search terms.' })}</p>
                <button
                  type="button"
                  className="dash-btn-ghost"
                  onClick={() => setActionCenterSearch('')}
                >
                  {t('dashboard.clearSearch', { defaultValue: 'Clear search' })}
                </button>
              </div>
            ) : (
              <div
                className={`dash-task-grid ${(showAllAlerts || Boolean(actionCenterSearch.trim())) ? 'dash-task-grid--scrollable' : ''}`}
              >
                {displayedAlerts.map((alert: any) => {
                  const isNotStarted = alert.status === 'NOT_STARTED';
                  const isInternal = alert.type === 'INTERNAL';
                  const isExternal = alert.type === 'EXTERNAL';
                  const isAssigned = isExternal
                    ? (user?.role === 'ADMIN' || user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN')
                    : (alert.technicianId === user?.id || user?.role === 'SUPER_ADMIN');

                  return (
                    <article key={alert.id} className="dash-task-card">
                      <div>
                        <div className="dash-task-card__badges">
                          <span className="dash-chip dash-chip--folio">{alert.folioNumber}</span>
                          <span className="dash-chip dash-chip--violet">
                            {isInternal ? t('enums.verificationType.INTERNAL') : t('enums.verificationType.EXTERNAL')}
                          </span>
                          <span className={`dash-chip ${isNotStarted ? 'dash-chip--neutral' : 'dash-chip--warning'}`}>
                            <span className="dash-chip__dot" aria-hidden="true" />
                            {isNotStarted ? t('enums.processStatus.NOT_STARTED') : t('enums.processStatus.IN_PROGRESS')}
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

                        <h3 className="dash-task-card__patient" title={alert.patient} style={{ marginTop: '0.625rem' }}>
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
                            onClick={() => {
                              setSelectedWOId(alert.workOrderId);
                              setShowViewModal(true);
                            }}
                          >
                            <Eye size={13} />
                            <span>{t('dashboard.viewWO')}</span>
                          </button>

                          {(alert.type === 'EXTERNAL' || !alert.technicianId) && Boolean(alert.doctorPhone) && (
                            <button
                              type="button"
                              className="dash-btn-wa"
                              title={t('dashboard.sendWhatsApp', { defaultValue: 'Send WhatsApp' })}
                              onClick={() => {
                                setWhatsAppModalData({
                                  recipientName: alert.doctorName || alert.assignedTo || 'Doctor',
                                  recipientPhone: alert.doctorPhone,
                                  workOrderData: {
                                    workOrderId: alert.workOrderId,
                                    folioNumber: alert.folioNumber,
                                    boxNumber: alert.boxNumber,
                                  },
                                });
                              }}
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
                                onClick={() => handleStartVerification(alert.workOrderId, alert.id)}
                              >
                                <Play size={12} />
                                <span>{t('dashboard.startVerification')}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="dash-btn-success"
                                onClick={() => triggerOutcomeSelection(alert)}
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
                })}
              </div>
            )
          )}
        </section>
      )}

      {/* Workflow Pipelines: In-Progress and Verification WOs Segregated */}
      <div className="dash-two-col">
        {/* In-Progress Work Orders */}
        <section className="dash-panel">
          <div className="dash-panel__header">
            <div className="dash-panel__title-wrap">
              <div className="dash-panel__icon dash-panel__icon--blue">
                <Activity size={17} />
              </div>
              <h2 className="dash-panel__title">
                <span>{t('dashboard.inProgressWorkOrders')}</span>
                <span className="dash-panel__count dash-panel__count--blue">
                  {inProgressSearch.trim() ? `${filteredInProgressWOs.length}/${inProgressWOs.length}` : inProgressWOs.length}
                </span>
              </h2>
            </div>

            <div className="dash-search-box" style={{ minWidth: '170px', maxWidth: '220px' }}>
              <Search size={14} className="dash-search-box__icon" />
              <input
                type="text"
                className="dash-search-box__input"
                placeholder={t('dashboard.searchWorkOrders', { defaultValue: 'Search work orders...' })}
                value={inProgressSearch}
                onChange={(e) => setInProgressSearch(e.target.value)}
              />
              {inProgressSearch && (
                <button
                  type="button"
                  className="dash-search-box__clear"
                  onClick={() => setInProgressSearch('')}
                  title={t('dashboard.clearSearch', { defaultValue: 'Clear search' })}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {inProgressWOs.length === 0 ? (
            <div className="dash-empty-box">
              <CheckCircle2 size={30} style={{ color: 'var(--success)', opacity: 0.6 }} />
              <h4>{t('dashboard.noActiveInProgress')}</h4>
              <p>{t('dashboard.createOrAssign')}</p>
            </div>
          ) : filteredInProgressWOs.length === 0 ? (
            <div className="dash-empty-box">
              <Search size={26} style={{ color: 'var(--text-muted)', opacity: 0.6 }} />
              <h4>{t('dashboard.noMatchingWorkOrders', { defaultValue: 'No matching work orders found' })}</h4>
              <p>{t('dashboard.adjustSearchCriteria', { defaultValue: 'Try adjusting your search terms.' })}</p>
              <button
                type="button"
                className="dash-btn-ghost"
                onClick={() => setInProgressSearch('')}
              >
                {t('dashboard.clearSearch', { defaultValue: 'Clear search' })}
              </button>
            </div>
          ) : (
            <div className="dash-scroll-list">
              {filteredInProgressWOs.map((wo: any) => {
                const activeStep = wo.processes.find((p: any) => p.status === 'IN_PROGRESS' || p.status === 'PAUSED')
                  || wo.processes.find((p: any) => p.status === 'NOT_STARTED')
                  || wo.processes[wo.processes.length - 1];

                const activeStepTech = activeStep?.technician
                  ? `${activeStep.technician.firstName} ${activeStep.technician.lastName}`
                  : t('dashboard.unassigned');

                return (
                  <div key={wo.id} className="dash-wo-item">
                    <div className="dash-wo-item__top">
                      <div className="dash-wo-item__ident">
                        <span className="dash-wo-item__folio">{wo.folioNumber}</span>
                        <span className="dash-wo-item__patient" title={wo.patient}>
                          {wo.patient}
                        </span>
                      </div>
                      <div className="dash-wo-item__actions">
                        <button
                          type="button"
                          className="dash-icon-pill"
                          onClick={() => {
                            setSelectedWOId(wo.id);
                            setShowViewModal(true);
                          }}
                          title={t('dashboard.viewWorkOrder')}
                        >
                          <Eye size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="dash-wo-item__meta">
                      <span>
                        {t('dashboard.doctor')}: <strong>{wo.doctor?.name || '—'}</strong>
                      </span>
                    </div>

                    {activeStep && (
                      <div className="dash-wo-item__step-strip">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: 1, minWidth: 0 }}>
                          <span className="dash-wo-item__step-name">
                            {t('dashboard.activeStep')}: <strong>{activeStep.processName}</strong>
                          </span>
                          <span className="dash-wo-item__tech-chip">{activeStepTech}</span>
                        </div>

                        {!activeStep.isVerification && (activeStep.technicianId === user?.id || user?.role === 'SUPER_ADMIN') && (
                          <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                            {activeStep.status === 'NOT_STARTED' && (() => {
                              const precedingComplete = (wo.processes || [])
                                .filter((p: any) => p.sequence < activeStep.sequence)
                                .every((p: any) => p.status === 'COMPLETED');
                              return precedingComplete ? (
                                <button
                                  type="button"
                                  className="dash-btn-primary"
                                  style={{ height: '26px', padding: '0 8px' }}
                                  onClick={() => handleProductionAction(wo.id, activeStep.id, 'start')}
                                >
                                  <Play size={10} />
                                  <span>{t('workOrder.startProcess', { defaultValue: 'Start' })}</span>
                                </button>
                              ) : null;
                            })()}
                            {activeStep.status === 'IN_PROGRESS' && (
                              <>
                                <button
                                  type="button"
                                  className="dash-btn-warning"
                                  style={{ height: '26px', padding: '0 8px' }}
                                  onClick={() => handleProductionAction(wo.id, activeStep.id, 'pause')}
                                >
                                  <Pause size={10} />
                                  <span>{t('workOrder.pauseProcess', { defaultValue: 'Pause' })}</span>
                                </button>
                                <button
                                  type="button"
                                  className="dash-btn-success"
                                  style={{ height: '26px', padding: '0 8px' }}
                                  onClick={() => handleProductionAction(wo.id, activeStep.id, 'end')}
                                >
                                  <CheckCircle2 size={10} />
                                  <span>{t('workOrder.endProcess', { defaultValue: 'Complete' })}</span>
                                </button>
                              </>
                            )}
                            {activeStep.status === 'PAUSED' && (
                              <>
                                <button
                                  type="button"
                                  className="dash-btn-success"
                                  style={{ height: '26px', padding: '0 8px' }}
                                  onClick={() => handleProductionAction(wo.id, activeStep.id, 'resume')}
                                >
                                  <Play size={10} />
                                  <span>{t('workOrder.resumeProcess', { defaultValue: 'Resume' })}</span>
                                </button>
                                <button
                                  type="button"
                                  className="dash-btn-primary"
                                  style={{ height: '26px', padding: '0 8px' }}
                                  onClick={() => handleProductionAction(wo.id, activeStep.id, 'end')}
                                >
                                  <CheckCircle2 size={10} />
                                  <span>{t('workOrder.endProcess', { defaultValue: 'Complete' })}</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Work Orders in Verification */}
        <section className="dash-panel">
          <div className="dash-panel__header">
            <div className="dash-panel__title-wrap">
              <div className="dash-panel__icon dash-panel__icon--violet">
                <ShieldCheck size={17} />
              </div>
              <h2 className="dash-panel__title">
                <span>{t('dashboard.workOrdersInVerification')}</span>
                <span className="dash-panel__count dash-panel__count--violet">
                  {verificationSearch.trim() ? `${filteredVerificationWOs.length}/${verificationWOs.length}` : verificationWOs.length}
                </span>
              </h2>
            </div>

            <div className="dash-search-box" style={{ minWidth: '170px', maxWidth: '220px' }}>
              <Search size={14} className="dash-search-box__icon" />
              <input
                type="text"
                className="dash-search-box__input"
                placeholder={t('dashboard.searchWorkOrders', { defaultValue: 'Search work orders...' })}
                value={verificationSearch}
                onChange={(e) => setVerificationSearch(e.target.value)}
              />
              {verificationSearch && (
                <button
                  type="button"
                  className="dash-search-box__clear"
                  onClick={() => setVerificationSearch('')}
                  title={t('dashboard.clearSearch', { defaultValue: 'Clear search' })}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {verificationWOs.length === 0 ? (
            <div className="dash-empty-box">
              <ShieldCheck size={30} style={{ color: '#8B5CF6', opacity: 0.6 }} />
              <h4>{t('dashboard.noOrdersInVerification')}</h4>
              <p>{t('dashboard.verificationAudit')}</p>
            </div>
          ) : filteredVerificationWOs.length === 0 ? (
            <div className="dash-empty-box">
              <Search size={26} style={{ color: 'var(--text-muted)', opacity: 0.6 }} />
              <h4>{t('dashboard.noMatchingWorkOrders', { defaultValue: 'No matching work orders found' })}</h4>
              <p>{t('dashboard.adjustSearchCriteria', { defaultValue: 'Try adjusting your search terms.' })}</p>
              <button
                type="button"
                className="dash-btn-ghost"
                onClick={() => setVerificationSearch('')}
              >
                {t('dashboard.clearSearch', { defaultValue: 'Clear search' })}
              </button>
            </div>
          ) : (
            <div className="dash-scroll-list">
              {filteredVerificationWOs.map((wo: any) => {
                const activeVerification = wo.processes.find(
                  (p: any) => p.isVerification && (p.status === 'NOT_STARTED' || p.status === 'IN_PROGRESS' || p.status === 'PAUSED')
                );
                const isNotStarted = activeVerification?.status === 'NOT_STARTED';
                const evaluator = activeVerification?.technicianId && activeVerification.technician
                  ? `${activeVerification.technician.firstName} ${activeVerification.technician.lastName}`
                  : (wo.doctor?.name
                      ? (wo.doctor.clinicName
                          ? `${wo.doctor.name} (${wo.doctor.clinicName})`
                          : wo.doctor.name)
                      : t('dashboard.unassigned'));

                const isExternal = activeVerification ? !activeVerification.technicianId : false;
                const isAssigned = activeVerification
                  ? (isExternal
                      ? (user?.role === 'ADMIN' || user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN')
                      : (activeVerification.technicianId === user?.id || user?.role === 'SUPER_ADMIN'))
                  : false;

                return (
                  <div key={wo.id} className="dash-wo-item">
                    <div className="dash-wo-item__top">
                      <div className="dash-wo-item__ident">
                        <span className="dash-wo-item__folio">{wo.folioNumber}</span>
                        <span className="dash-wo-item__patient" title={wo.patient}>
                          {wo.patient}
                        </span>
                      </div>
                      <div className="dash-wo-item__actions">
                        {wo.status === 'EXTERNAL_VERIFICATION' && Boolean(wo.doctor?.phone || wo.doctor?.user?.phone) && (
                          <button
                            type="button"
                            className="dash-btn-wa"
                            style={{ height: '28px', padding: '0 7px' }}
                            onClick={() => {
                              setWhatsAppModalData({
                                recipientName: wo.doctor?.name || 'Doctor',
                                recipientPhone: wo.doctor?.phone || wo.doctor?.user?.phone || '',
                                workOrderData: {
                                  workOrderId: wo.id,
                                  folioNumber: wo.folioNumber,
                                  boxNumber: wo.boxNumber,
                                },
                              });
                            }}
                            title={t('dashboard.sendWhatsApp', { defaultValue: 'Send WhatsApp' })}
                          >
                            <WhatsAppIcon size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="dash-icon-pill"
                          onClick={() => {
                            setSelectedWOId(wo.id);
                            setShowViewModal(true);
                          }}
                          title={t('dashboard.viewWorkOrder')}
                        >
                          <Eye size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="dash-wo-item__meta">
                      <span>
                        {t('dashboard.doctor')}: <strong>{wo.doctor?.name || '—'}</strong>
                      </span>
                      <span>
                        {t('dashboard.evaluator')}: <strong>{evaluator}</strong>
                      </span>
                    </div>

                    {activeVerification && isAssigned && (
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        {isNotStarted ? (
                          <button
                            type="button"
                            className="dash-btn-violet"
                            style={{ height: '28px' }}
                            onClick={() => handleStartVerification(wo.id, activeVerification.id)}
                          >
                            <Play size={11} />
                            <span>{t('dashboard.startVerification')}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="dash-btn-success"
                            style={{ height: '28px' }}
                            onClick={() => triggerOutcomeSelection({
                              id: activeVerification.id,
                              workOrderId: wo.id,
                              folioNumber: wo.folioNumber,
                              patient: wo.patient,
                              type: activeVerification.technicianId ? 'INTERNAL' : 'EXTERNAL',
                              externalDoctorStatus: activeVerification.externalDoctorStatus,
                              externalDoctorNotes: activeVerification.externalDoctorNotes,
                            })}
                          >
                            <Check size={11} />
                            <span>{t('dashboard.endVerification')}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Technician Activity and Repetition Work Orders */}
      <div className="dash-two-col">
        {/* Technician Activity & Involvement */}
        <section className="dash-panel">
          <div className="dash-panel__header">
            <div className="dash-panel__title-wrap">
              <div className="dash-panel__icon dash-panel__icon--teal">
                <Wrench size={17} />
              </div>
              <h2 className="dash-panel__title">{t('dashboard.technicianActivity')}</h2>
            </div>
            <span className="dash-kpi-chip dash-kpi-chip--blue">
              {t('dashboard.realTimeMonitoring')}
            </span>
          </div>

          {technicianActivityOverview.length === 0 ? (
            <div className="dash-empty-box">
              <UserCheck size={30} style={{ color: 'var(--text-muted)', opacity: 0.6 }} />
              <h4>{t('dashboard.noActiveTechnicians')}</h4>
            </div>
          ) : (
            <div style={{ overflowX: 'auto', flex: 1 }}>
              <table className="dash-tech-table">
                <thead>
                  <tr>
                    <th>{t('navigation.technician')}</th>
                    <th style={{ textAlign: 'center' }}>{t('dashboard.completed')}</th>
                    <th style={{ textAlign: 'center' }}>{t('dashboard.reworks')}</th>
                    <th style={{ textAlign: 'center' }}>{t('dashboard.repetitions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {technicianActivityOverview.map((tech: any) => (
                    <tr key={tech.id}>
                      <td style={{ fontWeight: 600 }}>{tech.name}</td>
                      <td style={{ textAlign: 'center', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        {tech.completedToday}
                      </td>
                      <td style={{ textAlign: 'center', position: 'relative' }}>
                        <div style={{ position: 'relative', display: 'inline-block' }}>
                          <button
                            type="button"
                            disabled={tech.reworkCount === 0}
                            onClick={() => {
                              if (tech.reworkCount > 0) {
                                setActiveModalTech(tech);
                                setActiveModalType('rework');
                                setHoverTooltip(null);
                              }
                            }}
                            onMouseEnter={(e) => {
                              if (tech.reworkCount > 0) {
                                const rect = e.currentTarget.getBoundingClientRect();
                                setHoverTooltip({ type: 'rework', tech, rect });
                              }
                            }}
                            onMouseLeave={() => setHoverTooltip(null)}
                            className={`dash-chip ${tech.reworkCount > 0 ? 'dash-chip--danger' : 'dash-chip--neutral'}`}
                            style={{
                              minWidth: '30px',
                              justifyContent: 'center',
                              border: 'none',
                              cursor: tech.reworkCount > 0 ? 'pointer' : 'default',
                            }}
                            title={tech.reworkCount > 0 ? t('dashboard.clickToViewWO') : undefined}
                          >
                            {tech.reworkCount}
                          </button>
                        </div>
                      </td>
                      <td style={{ textAlign: 'center', position: 'relative' }}>
                        <div style={{ position: 'relative', display: 'inline-block' }}>
                          <button
                            type="button"
                            disabled={tech.repetitionCount === 0}
                            onClick={() => {
                              if (tech.repetitionCount > 0) {
                                setActiveModalTech(tech);
                                setActiveModalType('repetition');
                                setHoverTooltip(null);
                              }
                            }}
                            onMouseEnter={(e) => {
                              if (tech.repetitionCount > 0) {
                                const rect = e.currentTarget.getBoundingClientRect();
                                setHoverTooltip({ type: 'repetition', tech, rect });
                              }
                            }}
                            onMouseLeave={() => setHoverTooltip(null)}
                            className={`dash-chip ${tech.repetitionCount > 0 ? 'dash-chip--violet' : 'dash-chip--neutral'}`}
                            style={{
                              minWidth: '30px',
                              justifyContent: 'center',
                              border: 'none',
                              cursor: tech.repetitionCount > 0 ? 'pointer' : 'default',
                            }}
                            title={tech.repetitionCount > 0 ? t('dashboard.clickToViewWO') : undefined}
                          >
                            {tech.repetitionCount}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Repetition Work Orders List */}
        <section className="dash-panel">
          <div className="dash-panel__header">
            <div className="dash-panel__title-wrap">
              <div className="dash-panel__icon dash-panel__icon--danger">
                <History size={17} />
              </div>
              <h2 className="dash-panel__title">
                <span>{t('dashboard.repetitionWO')}</span>
                <span className="dash-panel__count dash-panel__count--danger">{repetitionLogs.length}</span>
              </h2>
            </div>
          </div>

          {repetitionLogs.length === 0 ? (
            <div className="dash-empty-box">
              <History size={30} style={{ color: '#8B5CF6', opacity: 0.6 }} />
              <h4>{t('dashboard.noRepetitionsTriggered')}</h4>
              <p>{t('dashboard.repetitionWillAppear')}</p>
            </div>
          ) : (
            <div className="dash-scroll-list">
              {repetitionLogs.map((log: any) => (
                <div key={log.id} className="dash-rep-card">
                  <div className="dash-wo-item__top">
                    <div className="dash-wo-item__ident">
                      <span className="dash-chip dash-chip--danger">{log.workOrder.folioNumber}</span>
                      <span className="dash-wo-item__patient" title={log.workOrder.patient}>
                        {log.workOrder.patient}
                      </span>
                    </div>
                    <div className="dash-wo-item__actions">
                      <span className="dash-chip dash-chip--violet">
                        {t('dashboard.repetitionNumber', { count: log.repetitionCount })}
                      </span>
                      <button
                        type="button"
                        className="dash-icon-pill"
                        onClick={() => {
                          setSelectedWOId(log.workOrder.id);
                          setShowViewModal(true);
                        }}
                        title={t('dashboard.viewWorkOrder')}
                      >
                        <Eye size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="dash-wo-item__meta">
                    <span>
                      {t('dashboard.triggeredBy')}:{' '}
                      <strong>
                        {log.initiatedBy ? `${log.initiatedBy.firstName} ${log.initiatedBy.lastName}` : t('dashboard.system')}
                      </strong>
                    </span>
                    <span>
                      {t('dashboard.triggeredAt')}: <strong>{formatDateTime(log.initiatedAt)}</strong>
                    </span>
                  </div>

                  <div className="dash-rep-card__steps">
                    {t('dashboard.stage')}: <strong>{log.verificationStage}</strong> • {t('dashboard.resetSteps')}:{' '}
                    <strong>{log.completedSteps}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Work Order Status Summary (8 Stages) */}
      <section className="dash-panel">
        <div className="dash-panel__header">
          <div className="dash-panel__title-wrap">
            <div className="dash-panel__icon dash-panel__icon--blue">
              <ClipboardList size={17} />
            </div>
            <div>
              <h2 className="dash-panel__title">{t('dashboard.workOrderStatusSummary')}</h2>
            </div>
          </div>
          <span className="dash-kpi-chip dash-kpi-chip--blue">
            {t('dashboard.stagesActive', { defaultValue: '8 Stages' })}
          </span>
        </div>

        <div className="dash-status-grid">
          {[
            { key: 'CREATED', label: t('enums.workOrderStatus.CREATED'), mod: 'created' },
            { key: 'ASSIGNED', label: t('enums.workOrderStatus.ASSIGNED'), mod: 'assigned' },
            { key: 'IN_PROGRESS', label: t('enums.workOrderStatus.IN_PROGRESS'), mod: 'in-progress' },
            { key: 'INTERNAL_VERIFICATION', label: t('enums.workOrderStatus.INTERNAL_VERIFICATION'), mod: 'internal' },
            { key: 'EXTERNAL_VERIFICATION', label: t('enums.workOrderStatus.EXTERNAL_VERIFICATION'), mod: 'external' },
            { key: 'COMPLETED', label: t('enums.workOrderStatus.COMPLETED'), mod: 'completed' },
            { key: 'FAILED', label: t('enums.workOrderStatus.FAILED'), mod: 'failed' },
            { key: 'CANCELLED', label: t('enums.workOrderStatus.CANCELLED'), mod: 'cancelled' },
          ].map((item) => (
            <div key={item.key} className={`dash-status-tile dash-status-tile--${item.mod}`}>
              <span className="dash-status-tile__count">{statusSummary[item.key] || 0}</span>
              <span className="dash-status-tile__label">{item.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Custom End Verification Outcome Selection Modal */}
      {showOutcomeModal && selectedAlert && (
        <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => !outcomeSaving && setShowOutcomeModal(false)}>
          <div className="modal" style={{ maxWidth: '400px', width: '90%' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header" style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border)' }}>
              <div>
                <h2 className="modal__title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <ShieldCheck size={20} style={{ color: '#8B5CF6' }} />
                  <span>{t('dashboard.verifyWorkOrder')}</span>
                </h2>
                <p className="modal__subtitle">{t('dashboard.selectOutcome')}</p>
              </div>
              <button
                className="modal__close"
                onClick={() => !outcomeSaving && setShowOutcomeModal(false)}
                aria-label={t('common.close')}
              >
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                backgroundColor: 'var(--bg-card, #F3F4F6)',
                border: '1px solid var(--border)',
                fontSize: '0.8rem',
                color: 'var(--text-secondary)',
                marginBottom: '0.5rem'
              }}>
                {t('dashboard.order')}: <strong>{selectedAlert.folioNumber} ({selectedAlert.patient})</strong><br />
                {t('dashboard.verificationStage')}: <strong>{selectedAlert.type === 'INTERNAL' ? t('workOrders.internalVerification', { defaultValue: 'Verification (Internal)' }) : t('workOrders.externalVerification', { defaultValue: 'Verification (External)' })}</strong>
              </div>

              {selectedAlert.type === 'EXTERNAL' && (
                <div style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '10px',
                  backgroundColor: selectedAlert.externalDoctorStatus === 'SUCCESS' ? 'rgba(16, 185, 129, 0.08)' : 'rgba(239, 68, 68, 0.08)',
                  border: `1px solid ${selectedAlert.externalDoctorStatus === 'SUCCESS' ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
                  fontSize: '0.825rem',
                  marginBottom: '0.5rem'
                }}>
                  <div style={{
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    color: selectedAlert.externalDoctorStatus === 'SUCCESS' ? '#10B981' : '#EF4444',
                    marginBottom: selectedAlert.externalDoctorNotes ? '6px' : '0'
                  }}>
                    <UserCheck size={16} />
                    <span>{t('dashboard.doctorSubmittedFeedback')}: <strong>{selectedAlert.externalDoctorStatus ? t(`enums.externalDoctorStatus.${selectedAlert.externalDoctorStatus}`, { defaultValue: selectedAlert.externalDoctorStatus }) : t('dashboard.awaitingDoctorResponse')}</strong></span>
                  </div>
                  {selectedAlert.externalDoctorNotes && (
                    <div style={{
                      fontSize: '0.8rem',
                      color: 'var(--text-primary)',
                      padding: '6px 10px',
                      borderRadius: '6px',
                      backgroundColor: 'var(--bg-surface, #FFFFFF)',
                      border: '1px solid var(--border)',
                      marginTop: '4px'
                    }}>
                      <strong>{t('dashboard.doctorNotes')}:</strong> "{selectedAlert.externalDoctorNotes}"
                    </div>
                  )}
                </div>
              )}

              <p style={{ margin: '0 0 0.5rem 0', fontSize: '0.875rem', fontWeight: 600 }}>
                {selectedAlert.type === 'EXTERNAL' ? t('dashboard.adminDecisionNotice') : t('dashboard.selectTheOutcome')}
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
                  cursor: outcomeSaving ? 'not-allowed' : 'pointer'
                }}
                disabled={outcomeSaving}
                onClick={() => selectedAlert && handleEndVerification(selectedAlert.workOrderId, selectedAlert.id, 'SUCCESS')}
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
                  cursor: outcomeSaving ? 'not-allowed' : 'pointer'
                }}
                disabled={outcomeSaving}
                onClick={() => selectedAlert && handleEndVerification(selectedAlert.workOrderId, selectedAlert.id, 'REWORK')}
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
                  cursor: outcomeSaving ? 'not-allowed' : 'pointer'
                }}
                disabled={outcomeSaving}
                onClick={() => selectedAlert && handleEndVerification(selectedAlert.workOrderId, selectedAlert.id, 'REPETITION')}
              >
                <History size={18} /> {t('dashboard.flagRepetition')}
              </button>
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.5rem', display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setShowOutcomeModal(false)}
                disabled={outcomeSaving}
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      <ViewWorkOrderModal
        isOpen={showViewModal}
        onClose={() => {
          setShowViewModal(false);
          setSelectedWOId(null);
        }}
        workOrderId={selectedWOId}
        onUpdate={fetchDashboardData}
      />

      {/* Rework Involvement Modal */}
      {activeModalTech && activeModalType === 'rework' && (
        <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => setActiveModalTech(null)}>
          <div className="modal" style={{ maxWidth: '600px', width: '95%' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header" style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border)' }}>
              <div>
                <h2 className="modal__title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <AlertCircle size={20} style={{ color: '#EF4444' }} />
                  <span>{t('dashboard.reworkInvolvement', { name: activeModalTech.name })}</span>
                </h2>
                <p className="modal__subtitle">{t('dashboard.processesReworked')}</p>
              </div>
              <button className="modal__close" onClick={() => setActiveModalTech(null)} aria-label={t('common.close')}>
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '1.5rem', maxHeight: '400px', overflowY: 'auto' }}>
              {activeModalTech.reworkDetails.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                  {t('dashboard.noReworkProcesses')}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {activeModalTech.reworkDetails.map((rework: any) => (
                    <div key={rework.id} style={{
                      padding: '1rem',
                      borderRadius: '8px',
                      backgroundColor: 'var(--bg-overlay)',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '12px'
                    }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span 
                            style={{ fontSize: '0.75rem', fontWeight: 700, fontFamily: 'monospace', color: 'var(--accent-primary)', backgroundColor: 'var(--accent-primary-light)', padding: '2px 6px', borderRadius: '4px', cursor: 'pointer' }}
                            onClick={() => {
                              setSelectedWOId(rework.workOrderId);
                              setShowViewModal(true);
                              setActiveModalTech(null);
                            }}
                            title={t('dashboard.clickToViewWO')}
                          >
                            {rework.folioNumber}
                          </span>
                          <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>{rework.patient}</span>
                        </div>
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          {t('dashboard.process')}: <strong>{rework.processName}</strong> • {t('dashboard.reworkCountLabel')}: <strong>{rework.reworkCount}</strong>
                        </span>
                        <span style={{ fontSize: '0.725rem', color: 'var(--text-muted)' }}>
                          {t('dashboard.flaggedIn')}: <strong>{rework.verificationStage}</strong> • {formatDateTime(rework.initiatedAt)}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '100px',
                          backgroundColor: rework.status === 'Approved' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(245, 158, 11, 0.1)',
                          color: rework.status === 'Approved' ? '#10B981' : '#F59E0B'
                        }}>
                          {rework.status === 'Approved' ? t('enums.processAction.REWORK_APPROVED') : rework.status === 'In Progress' ? t('enums.processStatus.IN_PROGRESS') : rework.status === 'Completed' ? t('enums.processStatus.COMPLETED') : rework.status}
                        </span>
                        <button
                          type="button"
                          className="btn-action"
                          style={{
                            color: 'var(--accent-primary, #3B82F6)',
                            backgroundColor: 'var(--accent-primary-light, #EFF6FF)',
                            border: 'none',
                            borderRadius: '4px',
                            padding: '4px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer'
                          }}
                          onClick={() => {
                            setSelectedWOId(rework.workOrderId);
                            setShowViewModal(true);
                            setActiveModalTech(null);
                          }}
                          title={t('dashboard.viewWorkOrder')}
                        >
                          <Eye size={15} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.5rem', display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn--ghost btn--sm" onClick={() => setActiveModalTech(null)}>
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Repetition Involvement Modal */}
      {activeModalTech && activeModalType === 'repetition' && (
        <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => setActiveModalTech(null)}>
          <div className="modal" style={{ maxWidth: '600px', width: '95%' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header" style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border)' }}>
              <div>
                <h2 className="modal__title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <RotateCcw size={20} style={{ color: '#D946EF' }} />
                  <span>{t('dashboard.repetitionInvolvement', { name: activeModalTech.name })}</span>
                </h2>
                <p className="modal__subtitle">{t('dashboard.repetitionInvolvementSubtitle')}</p>
              </div>
              <button className="modal__close" onClick={() => setActiveModalTech(null)} aria-label={t('common.close')}>
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '1.5rem', maxHeight: '400px', overflowY: 'auto' }}>
              {activeModalTech.repetitionDetails.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                  {t('dashboard.noRepetitionInvolvement')}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {activeModalTech.repetitionDetails.map((wo: any) => (
                    <div key={wo.id} style={{
                      padding: '1rem',
                      borderRadius: '8px',
                      backgroundColor: 'var(--bg-overlay)',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span 
                            style={{ fontSize: '0.75rem', fontWeight: 700, fontFamily: 'monospace', color: 'var(--accent-primary)', backgroundColor: 'var(--accent-primary-light)', padding: '2px 6px', borderRadius: '4px', cursor: 'pointer' }}
                            onClick={() => {
                              setSelectedWOId(wo.id);
                              setShowViewModal(true);
                              setActiveModalTech(null);
                            }}
                            title={t('dashboard.clickToViewWO')}
                          >
                            {wo.folioNumber}
                          </span>
                          <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>{wo.patient}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            backgroundColor: 'rgba(217, 70, 239, 0.1)',
                            color: '#D946EF',
                            padding: '2px 8px',
                            borderRadius: '100px'
                          }}>
                            {t('dashboard.xRepetitions', { count: wo.repetitionCount })}
                          </span>
                          <button
                            type="button"
                            className="btn-action"
                            style={{
                              color: 'var(--accent-primary, #3B82F6)',
                              backgroundColor: 'var(--accent-primary-light, #EFF6FF)',
                              border: 'none',
                              borderRadius: '4px',
                              padding: '4px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer'
                            }}
                            onClick={() => {
                              setSelectedWOId(wo.id);
                              setShowViewModal(true);
                              setActiveModalTech(null);
                            }}
                            title={t('dashboard.viewWorkOrder')}
                          >
                            <Eye size={15} />
                          </button>
                        </div>
                      </div>
                      
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px', borderTop: '1px dashed var(--border)', paddingTop: '6px' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>{t('dashboard.triggeredRepetitionEvents')}</span>
                        {wo.repetitionLogs.map((log: any) => (
                          <div key={log.id} style={{
                            fontSize: '0.725rem',
                            color: 'var(--text-muted)',
                            backgroundColor: 'var(--bg-surface)',
                            padding: '6px 8px',
                            borderRadius: '4px',
                            border: '1px solid var(--border)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '4px'
                          }}>
                            <span>{t('dashboard.stage')}: <strong>{log.verificationStage}</strong> ({t('dashboard.triggeredBy')}: {log.initiatedBy})</span>
                            <span>{formatDateTime(log.initiatedAt)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.5rem', display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn--ghost btn--sm" onClick={() => setActiveModalTech(null)}>
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Send WhatsApp Modal */}
      <SendWhatsAppModal
        isOpen={Boolean(whatsAppModalData)}
        onClose={() => setWhatsAppModalData(null)}
        recipientName={whatsAppModalData?.recipientName || ''}
        recipientPhone={whatsAppModalData?.recipientPhone || ''}
        workOrderData={whatsAppModalData?.workOrderData}
      />

      {/* Floating portal tooltip for rework / repetition hover without layout shift or blinking */}
      {hoverTooltip && typeof document !== 'undefined' && createPortal(
        <div
          style={{
            position: 'fixed',
            top: `${hoverTooltip.rect.bottom + 6}px`,
            left: `${Math.max(16, Math.min(window.innerWidth - 300, hoverTooltip.rect.left + hoverTooltip.rect.width / 2 - 140))}px`,
            zIndex: 99999,
            width: '280px',
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            boxShadow: 'var(--shadow-lg)',
            padding: '0.75rem',
            fontSize: '0.75rem',
            textAlign: 'left',
            pointerEvents: 'none'
          }}
        >
          {hoverTooltip.type === 'rework' ? (
            <>
              <h4 style={{ fontWeight: 700, marginBottom: '6px', borderBottom: '1px solid var(--border)', paddingBottom: '4px', color: 'var(--text-heading)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <AlertCircle size={12} style={{ color: '#EF4444' }} />
                {t('dashboard.reworkProcesses', { count: hoverTooltip.tech.reworkCount })}
              </h4>
              {hoverTooltip.tech.reworkDetails.length === 0 ? (
                <div style={{ color: 'var(--text-muted)' }}>{t('dashboard.noReworks')}</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
                  {hoverTooltip.tech.reworkDetails.map((detail: any, idx: number) => (
                    <div key={idx} style={{ display: 'flex', flexDirection: 'column', borderBottom: idx < hoverTooltip.tech.reworkDetails.length - 1 ? '1px dashed var(--border)' : 'none', paddingBottom: idx < hoverTooltip.tech.reworkDetails.length - 1 ? '4px' : 0 }}>
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                        {detail.folioNumber ? `${detail.folioNumber} • ` : ''}{detail.patient ? `${detail.patient} (${detail.processName})` : detail.processName}
                      </span>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.7rem' }}>
                        {t('dashboard.reworkCount', { count: detail.reworkCount })} • {detail.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <h4 style={{ fontWeight: 700, marginBottom: '6px', borderBottom: '1px solid var(--border)', paddingBottom: '4px', color: 'var(--text-heading)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <RotateCcw size={12} style={{ color: '#D946EF' }} />
                {t('dashboard.repetitionWorkOrders', { count: hoverTooltip.tech.repetitionCount })}
              </h4>
              {hoverTooltip.tech.repetitionDetails.length === 0 ? (
                <div style={{ color: 'var(--text-muted)' }}>{t('dashboard.noRepetitions')}</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
                  {hoverTooltip.tech.repetitionDetails.map((detail: any, idx: number) => (
                    <div key={idx} style={{ display: 'flex', flexDirection: 'column', borderBottom: idx < hoverTooltip.tech.repetitionDetails.length - 1 ? '1px dashed var(--border)' : 'none', paddingBottom: idx < hoverTooltip.tech.repetitionDetails.length - 1 ? '4px' : 0 }}>
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{detail.folioNumber} ({detail.patient})</span>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.7rem' }}>{t('dashboard.totalRepetitions', { count: detail.repetitionCount })}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          <div style={{ marginTop: '8px', paddingTop: '6px', borderTop: '1px dashed var(--border)', fontSize: '0.7rem', color: 'var(--text-muted)', textAlign: 'center' }}>
            {t('dashboard.clickToViewWO')}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
