import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, useSocket } from '../context';
import {
  Activity,
  Play,
  Pause,
  Clock,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  AlertCircle,
  AlertTriangle,
  Eye,
  Calendar,
  Search,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-hot-toast';
import { useAppDate } from '../hooks';
import {
  ToothIcon,
  PageHeader,
  KPICard,
  Card,
  StatusBadge,
  EmptyState,
  LoadingState,
} from '../components';
import {
  technicianPortalService,
  type TechnicianDashboardStats,
  type TechnicianWorkOrderListItem,
  type TechnicianProcessItem,
} from '../services';

// Toggle flag to control display of Quick QR Scan section (hidden by default, can be set to true if needed)
const SHOW_QUICK_QR_SCAN = false;

export function TechnicianDashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { formatDate: appFormatDate } = useAppDate();
  const [stats, setStats] = useState<TechnicianDashboardStats | null>(null);
  const [assignedJobs, setAssignedJobs] = useState<TechnicianWorkOrderListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Helper check if previous sequence steps are completed
  const isPrecedingStepCompleted = useCallback((currentProc: TechnicianProcessItem, processes: TechnicianProcessItem[]) => {
    return processes
      .filter((p) => p.sequence < currentProc.sequence)
      .every((p) => p.status === 'COMPLETED');
  }, []);

  const fetchDashboardData = useCallback(async () => {
    try {
      const [statsData, jobsData] = await Promise.all([
        technicianPortalService.getDashboardStats(),
        technicianPortalService.getAssignedWorkOrders('ALL'),
      ]);
      setStats(statsData);

      // Filter work orders to ONLY show those that are ready to start, in progress, or paused
      const readyOrActiveJobs = jobsData.filter((wo) => {
        const activeStep = wo.processes.find(
          (p) => p.technicianId === user?.id && (p.status === 'IN_PROGRESS' || p.status === 'PAUSED')
        );
        if (activeStep) return true;

        const pendingStep = wo.processes.find(
          (p) => p.technicianId === user?.id && p.status === 'NOT_STARTED'
        );
        if (pendingStep) {
          return isPrecedingStepCompleted(pendingStep, wo.processes);
        }

        return false;
      });

      setAssignedJobs(readyOrActiveJobs);
    } catch {
      toast.error(t('techDashboard.failedLoadDashboard'));
    } finally {
      setLoading(false);
    }
  }, [t, user?.id, isPrecedingStepCompleted]);

  const { socket, isConnected } = useSocket();

  useEffect(() => {
    fetchDashboardData();

    if (!socket) return;

    socket.on('work_order_created', fetchDashboardData);
    socket.on('work_order_updated', fetchDashboardData);

    return () => {
      socket.off('work_order_created', fetchDashboardData);
      socket.off('work_order_updated', fetchDashboardData);
    };
  }, [socket, fetchDashboardData]);

  useEffect(() => {
    if (isConnected) {
      fetchDashboardData();
    }
  }, [isConnected, fetchDashboardData]);

  const handleAction = async (
    e: React.MouseEvent,
    processId: string,
    action: 'start' | 'pause' | 'resume' | 'end'
  ) => {
    e.preventDefault();
    e.stopPropagation();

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
      fetchDashboardData();
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message ||
        t('techDashboard.processActionFailed', { action: t(`techDashboard.action.${action}`) });
      toast.error(errMsg, { id: loadingToast });
    }
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return t('dashboard.greetingMorning');
    if (hour < 17) return t('dashboard.greetingAfternoon');
    return t('dashboard.greetingEvening');
  };

  // Find process assigned to this technician in a work order
  const getAssignedProcess = useCallback(
    (wo: TechnicianWorkOrderListItem) => {
      const activeStep = wo.processes.find(
        (p) => p.technicianId === user?.id && (p.status === 'IN_PROGRESS' || p.status === 'PAUSED')
      );
      if (activeStep) return activeStep;

      return wo.processes.find((p) => p.technicianId === user?.id && p.status === 'NOT_STARTED');
    },
    [user?.id]
  );

  const filteredJobs = useMemo(() => {
    if (!searchQuery.trim()) return assignedJobs;
    const q = searchQuery.toLowerCase().trim();
    return assignedJobs.filter((wo) => {
      const folioMatch = wo.folioNumber?.toLowerCase().includes(q);
      const patientMatch = wo.patient?.toLowerCase().includes(q);
      const doctorMatch = wo.doctor?.name?.toLowerCase().includes(q);
      const clinicMatch = wo.doctor?.clinicName?.toLowerCase().includes(q);
      const prosthesisMatch = wo.prosthesisType?.name?.toLowerCase().includes(q);
      const boxMatch = wo.boxNumber?.toLowerCase().includes(q);
      const proc = getAssignedProcess(wo);
      const processMatch = proc?.processName?.toLowerCase().includes(q);
      return folioMatch || patientMatch || doctorMatch || clinicMatch || prosthesisMatch || boxMatch || processMatch;
    });
  }, [assignedJobs, searchQuery, getAssignedProcess]);

  if (loading && !stats) {
    return (
      <div className="bento-page animate-fade-in">
        <LoadingState variant="spinner" height="60vh" />
      </div>
    );
  }

  return (
    <div className="bento-page animate-fade-in">
      <PageHeader
        title={`${getGreeting()}, ${user?.firstName}!`}
        subtitle={t('dashboard.techWorkspaceSubtitle')}
        icon={<Activity size={20} />}
        badge={
          <StatusBadge
            variant={isConnected ? 'success' : 'neutral'}
            dot
            label={
              isConnected
                ? t('dashboard.live', { defaultValue: 'Live Sync' })
                : t('common.offline', { defaultValue: 'Offline' })
            }
          />
        }
      />

      {/* Clinical Precision KPI Row */}
      <div className="bento-kpi-grid-4">
        <KPICard
          label={t('techDashboard.pendingSteps')}
          value={stats?.pendingCount ?? 0}
          icon={<Clock size={20} />}
          tone="blue"
        />

        <KPICard
          label={t('techDashboard.activeSteps')}
          value={stats?.activeCount ?? 0}
          icon={<Activity size={20} className="animate-pulse" />}
          tone="emerald"
          valueTone="emerald"
        />

        <KPICard
          label={t('techDashboard.pausedSteps')}
          value={stats?.pausedCount ?? 0}
          icon={<Pause size={20} />}
          tone="amber"
          valueTone="amber"
        />

        <KPICard
          label={t('dashboard.completedToday')}
          value={stats?.completedTodayCount ?? 0}
          icon={<CheckCircle2 size={20} />}
          tone="indigo"
        />
      </div>

      <div className="tech-dash-split">
        {/* Work Queue Control Section */}
        <Card
          title={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span>{t('techDashboard.myWorkQueue')}</span>
              <StatusBadge
                variant="primary"
                dot={false}
                label={
                  filteredJobs.length !== assignedJobs.length
                    ? `${filteredJobs.length} / ${assignedJobs.length}`
                    : filteredJobs.length
                }
              />
            </span>
          }
          icon={<Activity size={18} style={{ color: 'var(--success)' }} />}
          headerActions={
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <div className="ui-search-box" style={{ minWidth: '200px', maxWidth: '260px' }}>
                <Search size={14} className="ui-search-box__icon" />
                <input
                  id="input-tech-queue-search"
                  type="text"
                  className="ui-search-box__input"
                  style={{ height: '34px', fontSize: '0.8125rem' }}
                  placeholder={t('workOrders.searchPlaceholder', {
                    defaultValue: 'Search by folio, patient, doctor...',
                  })}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="ui-search-box__clear"
                    onClick={() => setSearchQuery('')}
                    title={t('common.clear', { defaultValue: 'Clear' })}
                    aria-label={t('common.clear', { defaultValue: 'Clear' })}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <Link to="/tech/work-orders" className="btn btn--outline btn--sm">
                <span>{t('techDashboard.viewAllQueue')}</span>
                <ChevronRight size={14} />
              </Link>
            </div>
          }
        >
          {filteredJobs.length === 0 ? (
            <EmptyState
              compact
              icon={<ClipboardList size={28} />}
              title={
                searchQuery
                  ? t('common.noResultsFound', { defaultValue: 'No results found' })
                  : t('techDashboard.noQueueWorkOrders')
              }
              description={
                searchQuery
                  ? t('processesPage.adjustFilters', { defaultValue: 'Try adjusting your search or filter criteria.' })
                  : t('techDashboard.noQueueWorkOrdersDesc')
              }
              action={
                searchQuery ? (
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    onClick={() => setSearchQuery('')}
                  >
                    {t('common.clear', { defaultValue: 'Clear' })}
                  </button>
                ) : (
                  <Link to="/tech/work-orders" className="btn btn--primary btn--sm">
                    {t('techDashboard.openMyWorkOrders')}
                  </Link>
                )
              }
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {filteredJobs.map((wo) => {
                const proc = getAssignedProcess(wo);
                if (!proc) return null;

                const isActive = proc.status === 'IN_PROGRESS';
                const isPaused = proc.status === 'PAUSED';
                const isNotStarted = proc.status === 'NOT_STARTED';
                const isReady = isNotStarted && isPrecedingStepCompleted(proc, wo.processes);

                const borderColor = isActive
                  ? 'var(--primary)'
                  : isPaused
                    ? 'var(--warning)'
                    : isReady
                      ? 'var(--success)'
                      : 'var(--border)';

                const statusVariant = isActive
                  ? 'success'
                  : isPaused
                    ? 'warning'
                    : isReady
                      ? 'primary'
                      : 'neutral';

                const statusLabel = isActive
                  ? t('enums.processStatus.IN_PROGRESS')
                  : isPaused
                    ? t('enums.processStatus.PAUSED')
                    : isReady
                      ? t('techDashboard.readyToStart')
                      : t('techDashboard.precedingStepBlocked');

                return (
                  <div
                    key={wo.id}
                    className="animate-fade-in"
                    style={{
                      padding: '1.125rem 1.25rem',
                      borderRadius: '16px',
                      border: `1px solid ${borderColor}`,
                      backgroundColor: 'var(--bg-base)',
                      position: 'relative',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        height: '3px',
                        backgroundColor: borderColor,
                      }}
                    />

                    {/* Header Row */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        flexWrap: 'wrap',
                        gap: '8px',
                        marginBottom: '0.75rem',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <StatusBadge variant="primary" dot={false} label={`WO#: ${wo.folioNumber}`} />
                          <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-heading)' }}>
                            {wo.patient}
                          </span>
                        </div>
                        <p
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--text-secondary)',
                            margin: '6px 0 0 0',
                            display: 'flex',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '8px',
                          }}
                        >
                          <span>
                            {wo.prosthesisType?.name} • {t('workOrder.boxNo')}: {wo.boxNumber || t('common.na')}
                          </span>
                          {wo.deliveryDate && (
                            <span
                              style={{
                                color: 'var(--warning-text)',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Calendar size={12} />
                              {t('workOrders.deliveryDate', { defaultValue: 'Delivery' })}:{' '}
                              {appFormatDate(wo.deliveryDate)}
                            </span>
                          )}
                        </p>
                      </div>

                      <StatusBadge variant={statusVariant} dot label={statusLabel} />
                    </div>

                    {/* Step Details Box */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        backgroundColor: 'var(--bg-surface)',
                        padding: '0.75rem 1rem',
                        borderRadius: '10px',
                        marginBottom: '1rem',
                        border: '1px solid var(--border)',
                        gap: '0.75rem',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <span
                          style={{
                            fontSize: '0.6875rem',
                            color: 'var(--text-muted)',
                            textTransform: 'uppercase',
                            letterSpacing: '0.05em',
                            fontWeight: 600,
                          }}
                        >
                          {t('techDashboard.currentStep')}
                        </span>
                        <span
                          style={{
                            fontSize: '0.85rem',
                            fontWeight: 600,
                            color: 'var(--text-heading)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span>
                            Step {proc.sequence + 1}: {proc.processName}
                          </span>
                          {proc.reworkActive && (
                            <StatusBadge variant="danger" dot={false} label={t('workOrder.reworkActive')} />
                          )}
                        </span>
                      </div>

                      {proc.pauseCount > 0 && (
                        <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column' }}>
                          <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                            {t('techDashboard.pauses')}
                          </span>
                          <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-heading)' }}>
                            {t('techDashboard.xTimes', { count: proc.pauseCount })}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Action Control Panel */}
                    <div
                      style={{
                        display: 'flex',
                        gap: '0.5rem',
                        justifyContent: 'flex-end',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                      }}
                    >
                      <Link
                        to={`/work-orders/${wo.id}/odontogram`}
                        className="btn btn--outline btn--sm"
                        style={{ color: 'var(--primary)', borderColor: 'var(--info-border)' }}
                        title={t('odontogram.actionTitle', { defaultValue: 'Odontogram' })}
                      >
                        <ToothIcon size={14} />
                        <span>{t('odontogram.actionTitle', { defaultValue: 'Odontogram' })}</span>
                      </Link>

                      <Link
                        to={`/tech/work-orders?selectWo=${wo.id}`}
                        className="btn btn--outline btn--sm"
                      >
                        <Eye size={14} />
                        <span>{t('techDashboard.viewDetails')}</span>
                      </Link>

                      {isNotStarted && isReady && (
                        <button
                          className="btn btn--primary btn--sm"
                          onClick={(e) => handleAction(e, proc.id, 'start')}
                        >
                          <Play size={14} />
                          <span>{t('workOrder.startProcess')}</span>
                        </button>
                      )}

                      {isNotStarted && !isReady && (
                        <span
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--text-muted)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontStyle: 'italic',
                          }}
                        >
                          <Clock size={13} /> {t('techDashboard.precedingStepBlocked')}
                        </span>
                      )}

                      {isActive && (
                        <>
                          <button
                            className="btn btn--warning btn--sm"
                            onClick={(e) => handleAction(e, proc.id, 'pause')}
                          >
                            <Pause size={14} />
                            <span>{t('workOrder.pauseProcess')}</span>
                          </button>
                          <button
                            className="btn btn--primary btn--sm"
                            onClick={(e) => handleAction(e, proc.id, 'end')}
                          >
                            <CheckCircle2 size={14} />
                            <span>{t('workOrder.endProcess')}</span>
                          </button>
                        </>
                      )}

                      {isPaused && (
                        <>
                          <button
                            className="btn btn--success btn--sm"
                            onClick={(e) => handleAction(e, proc.id, 'resume')}
                          >
                            <Play size={14} />
                            <span>{t('workOrder.resumeProcess')}</span>
                          </button>
                          <button
                            className="btn btn--primary btn--sm"
                            onClick={(e) => handleAction(e, proc.id, 'end')}
                          >
                            <CheckCircle2 size={14} />
                            <span>{t('workOrder.endProcess')}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Sidebar Info Section */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Quick QR Scan Section - Controlled by SHOW_QUICK_QR_SCAN flag */}
          {SHOW_QUICK_QR_SCAN && (
            <Card
              title={t('techDashboard.quickQRScan')}
              subtitle={t('techDashboard.quickQRScanDesc')}
              icon={<AlertCircle size={18} style={{ color: 'var(--primary)' }} />}
            >
              <div
                style={{
                  border: '2px dashed var(--border)',
                  borderRadius: '12px',
                  padding: '1.5rem',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'var(--bg-base)',
                  gap: '8px',
                  cursor: 'not-allowed',
                  opacity: 0.8,
                }}
              >
                <div
                  style={{
                    width: '56px',
                    height: '56px',
                    backgroundColor: 'var(--bg-muted)',
                    borderRadius: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <span style={{ fontSize: '1.5rem' }}>📷</span>
                </div>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {t('techDashboard.cameraScanDisabled')}
                </span>
                <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                  {t('techDashboard.requiresHttpsApp')}
                </span>
              </div>
            </Card>
          )}

          <Card
            title={t('techDashboard.workflowRules')}
            icon={<AlertTriangle size={18} style={{ color: 'var(--warning)' }} />}
          >
            <ul
              style={{
                paddingLeft: '1.15rem',
                fontSize: '0.8125rem',
                color: 'var(--text-secondary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.625rem',
                margin: 0,
                lineHeight: 1.5,
              }}
            >
              <li>
                <strong style={{ color: 'var(--text-heading)' }}>
                  {t('techDashboard.ruleStrictSequencingTitle')}
                </strong>{' '}
                {t('techDashboard.ruleStrictSequencingDesc')}
              </li>
              <li>
                <strong style={{ color: 'var(--text-heading)' }}>
                  {t('techDashboard.ruleAutomaticHandoffTitle')}
                </strong>{' '}
                {t('techDashboard.ruleAutomaticHandoffDesc')}
              </li>
              <li>
                <strong style={{ color: 'var(--text-heading)' }}>
                  {t('techDashboard.rulePauseLoggingTitle')}
                </strong>{' '}
                {t('techDashboard.rulePauseLoggingDesc')}
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
