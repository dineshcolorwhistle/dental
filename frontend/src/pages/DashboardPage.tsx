import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth, useSocket } from '../context';
import { useAppDate, useTaskActions } from '../hooks';
import { TechnicianDashboardPage } from './TechnicianDashboardPage';
import { OwnerDashboardPage } from './OwnerDashboardPage';
import { SuperAdminDashboardPage } from './SuperAdminDashboardPage';
import {
  Activity,
  ClipboardList,
  ShieldCheck,
  Clock,
  AlertCircle,
  Loader2,
  X,
  Eye,
  History,
  Wrench,
  RotateCcw,
  UserCheck,
  Plus,
  RefreshCw,
  ArrowRight,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { workOrderService, type ProductionTaskItem, type VerificationTaskItem } from '../services';
import {
  ViewWorkOrderModal,
  SendWhatsAppModal,
  ProductionTaskCard,
  VerificationTaskCard,
  VerificationOutcomeModal,
  type TaskWhatsAppPayload,
} from '../components';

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
  const [selectedWOId, setSelectedWOId] = useState<string | null>(null);
  const [showViewModal, setShowViewModal] = useState(false);
  const [hoverTooltip, setHoverTooltip] = useState<{
    type: 'rework' | 'repetition';
    tech: any;
    rect: DOMRect;
  } | null>(null);
  const [activeModalTech, setActiveModalTech] = useState<any | null>(null);
  const [activeModalType, setActiveModalType] = useState<'rework' | 'repetition' | null>(null);
  const [whatsAppModalData, setWhatsAppModalData] = useState<TaskWhatsAppPayload | null>(null);
  const [activeActionTab, setActiveActionTab] = useState<'production' | 'verification' | null>(null);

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

  const {
    selectedAlert,
    showOutcomeModal,
    outcomeSaving,
    triggerOutcomeSelection,
    closeOutcomeModal,
    handleStartVerification,
    handleEndVerification,
    handleProductionAction,
  } = useTaskActions({ onAfterAction: fetchDashboardData });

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

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return t('dashboard.greetingMorning');
    if (hour < 17) return t('dashboard.greetingAfternoon');
    return t('dashboard.greetingEvening');
  };

  const alerts: VerificationTaskItem[] = (stats?.verificationAlerts || []).filter(
    (a: VerificationTaskItem) => a.status === 'NOT_STARTED' || a.status === 'IN_PROGRESS' || a.status === 'PAUSED'
  );
  const assignedProductionTasks: ProductionTaskItem[] = stats?.assignedProductionSteps || [];

  if (loading && !stats) {
    return (
      <div className="table-loading" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '60vh' }}>
        <Loader2 size={36} className="spinner" />
        <span style={{ marginLeft: '12px' }}>{t('dashboard.loadingAnalytics')}</span>
      </div>
    );
  }

  const displayedProductionTasks = assignedProductionTasks.slice(0, 3);
  const displayedAlerts = alerts.slice(0, 3);
  const totalProductionTasksCount: number = stats?.productionTasksCount ?? assignedProductionTasks.length;
  const totalVerificationAlertsCount: number = stats?.verificationSummary?.total ?? alerts.length;
  const effectiveActionTab =
    activeActionTab || (totalProductionTasksCount > 0 || totalVerificationAlertsCount === 0 ? 'production' : 'verification');
  const statusSummary = stats?.woStatusSummary || {};
  const pendingProcs = stats?.pendingProcesses || [];
  const repetitionLogs = stats?.repetitionLogs || [];
  const technicianActivityOverview = stats?.technicianActivityOverview || [];

  // Real computed breakdowns for KPI cards (no hardcoded/mock numbers)
  const internalAlertsCount: number =
    stats?.verificationSummary?.internal ?? alerts.filter((a) => a.type === 'INTERNAL').length;
  const externalAlertsCount: number =
    stats?.verificationSummary?.external ?? alerts.filter((a) => a.type === 'EXTERNAL').length;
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
            <span className="dash-kpi-card__value">{totalVerificationAlertsCount}</span>
            <span className={`dash-kpi-chip ${totalVerificationAlertsCount > 0 ? 'dash-kpi-chip--danger' : 'dash-kpi-chip--emerald'}`}>
              {totalVerificationAlertsCount > 0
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

      {/* Unified Priority Tasks & Alerts (Top 3 most recent per category) */}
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

          <div className="dash-toolbar-right">
            <button
              type="button"
              className="dash-show-toggle-btn dash-view-all-btn"
              onClick={() => navigate('/tasks')}
            >
              <span>{t('dashboard.viewAllTasks', { defaultValue: 'View All Tasks' })}</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </div>

        <div className="dash-action-controls">
          <div className="dash-tabs-track">
            <button
              type="button"
              onClick={() => setActiveActionTab('production')}
              className={`dash-tab-btn ${effectiveActionTab === 'production' ? 'dash-tab-btn--active' : ''}`}
            >
              <ClipboardList size={14} style={{ color: effectiveActionTab === 'production' ? '#2563EB' : 'currentColor' }} />
              <span>{t('dashboard.productionTasks', { defaultValue: 'Production Tasks' })}</span>
              <span className="dash-tab-count dash-tab-count--blue">{totalProductionTasksCount}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveActionTab('verification')}
              className={`dash-tab-btn ${effectiveActionTab === 'verification' ? 'dash-tab-btn--active' : ''}`}
            >
              <ShieldCheck size={14} style={{ color: effectiveActionTab === 'verification' ? '#7C3AED' : 'currentColor' }} />
              <span>{t('dashboard.verificationTasks', { defaultValue: 'Verification Tasks' })}</span>
              <span className="dash-tab-count dash-tab-count--violet">{totalVerificationAlertsCount}</span>
            </button>
          </div>
        </div>

        {/* Tab 1: Production Tasks (3 most recent cards) */}
        {effectiveActionTab === 'production' && (
          displayedProductionTasks.length === 0 ? (
            <div className="dash-empty-box">
              <ClipboardList size={26} style={{ color: 'var(--text-muted)', opacity: 0.6 }} />
              <h4>{t('dashboard.noAssignedProductionTasks', { defaultValue: 'No production tasks currently assigned to you' })}</h4>
              <p>{t('dashboard.viewAllTasksHint', { defaultValue: 'View all branch tasks and in-progress orders on the dedicated tasks page.' })}</p>
            </div>
          ) : (
            <div className="dash-task-grid">
              {displayedProductionTasks.map((task) => (
                <ProductionTaskCard
                  key={task.id}
                  task={task}
                  onViewWO={(woId) => {
                    setSelectedWOId(woId);
                    setShowViewModal(true);
                  }}
                  onOpenWhatsApp={setWhatsAppModalData}
                  onProductionAction={handleProductionAction}
                />
              ))}
            </div>
          )
        )}

        {/* Tab 2: Verification Tasks (3 most recent cards) */}
        {effectiveActionTab === 'verification' && (
          displayedAlerts.length === 0 ? (
            <div className="dash-empty-box">
              <ShieldCheck size={26} style={{ color: '#8B5CF6', opacity: 0.6 }} />
              <h4>{t('dashboard.noOrdersInVerification', { defaultValue: 'No Orders in Verification' })}</h4>
              <p>{t('dashboard.verificationAudit', { defaultValue: 'Pending verification steps will appear here for audit review.' })}</p>
            </div>
          ) : (
            <div className="dash-task-grid">
              {displayedAlerts.map((alert) => (
                <VerificationTaskCard
                  key={alert.id}
                  alert={alert}
                  currentUserId={user?.id}
                  currentUserRole={user?.role}
                  onViewWO={(woId) => {
                    setSelectedWOId(woId);
                    setShowViewModal(true);
                  }}
                  onOpenWhatsApp={setWhatsAppModalData}
                  onStartVerification={handleStartVerification}
                  onTriggerOutcome={triggerOutcomeSelection}
                />
              ))}
            </div>
          )
        )}
      </section>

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

      <VerificationOutcomeModal
        alert={selectedAlert}
        isOpen={showOutcomeModal}
        saving={outcomeSaving}
        onClose={closeOutcomeModal}
        onSelectOutcome={handleEndVerification}
      />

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
                          className="btn-action btn-action--view"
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
                            className="btn-action btn-action--view"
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
