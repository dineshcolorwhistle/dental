import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ClipboardList,
  ListChecks,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { useAuth, useSocket } from '../context';
import { useTaskActions } from '../hooks';
import {
  workOrderService,
  type TasksOverviewResponse,
  type ProductionTaskItem,
  type InProgressTaskItem,
  type VerificationTaskItem,
} from '../services';
import {
  PageHeader,
  TabBar,
  FilterBar,
  SearchableSelect,
  LoadingState,
  Pagination,
  ViewWorkOrderModal,
  SendWhatsAppModal,
  ProductionTaskCard,
  InProgressTaskCard,
  VerificationTaskCard,
  VerificationOutcomeModal,
  type TaskWhatsAppPayload,
} from '../components';

type TaskCategoryTab = 'production' | 'in-progress' | 'verification';
type TaskStatusFilter = 'ALL' | 'NOT_STARTED' | 'IN_PROGRESS' | 'PAUSED';
type VerificationTypeFilter = 'ALL' | 'INTERNAL' | 'EXTERNAL';

const PAGE_SIZE = 9;
const VALID_CATEGORIES: TaskCategoryTab[] = ['production', 'in-progress', 'verification'];

const normalizeCategory = (raw: string | null): TaskCategoryTab => {
  if (raw && (VALID_CATEGORIES as string[]).includes(raw)) {
    return raw as TaskCategoryTab;
  }
  return 'production';
};

export function TasksPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { socket, isConnected } = useSocket();
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeCategory, setActiveCategory] = useState<TaskCategoryTab>(() =>
    normalizeCategory(searchParams.get('category')),
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<TaskStatusFilter>('ALL');
  const [verificationTypeFilter, setVerificationTypeFilter] = useState<VerificationTypeFilter>('ALL');
  const [currentPage, setCurrentPage] = useState(0);

  const [tasksData, setTasksData] = useState<TasksOverviewResponse>({
    productionTasks: [],
    inProgressTasks: [],
    verificationTasks: [],
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedWOId, setSelectedWOId] = useState<string | null>(null);
  const [showViewModal, setShowViewModal] = useState(false);
  const [whatsAppModalData, setWhatsAppModalData] = useState<TaskWhatsAppPayload | null>(null);

  const fetchTasks = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    }
    try {
      const data = await workOrderService.getTasks();
      setTasksData({
        productionTasks: data?.productionTasks || [],
        inProgressTasks: data?.inProgressTasks || [],
        verificationTasks: data?.verificationTasks || [],
      });
    } catch (err) {
      console.error('Failed to load categorized tasks', err);
      toast.error(t('tasks.failedLoad', { defaultValue: 'Failed to load tasks.' }));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  const {
    selectedAlert,
    showOutcomeModal,
    outcomeSaving,
    triggerOutcomeSelection,
    closeOutcomeModal,
    handleStartVerification,
    handleEndVerification,
    handleProductionAction,
  } = useTaskActions({ onAfterAction: fetchTasks });

  useEffect(() => {
    fetchTasks();

    if (!socket) return;
    const handleSync = () => fetchTasks();
    socket.on('work_order_created', handleSync);
    socket.on('work_order_updated', handleSync);

    return () => {
      socket.off('work_order_created', handleSync);
      socket.off('work_order_updated', handleSync);
    };
  }, [socket, fetchTasks]);

  useEffect(() => {
    if (isConnected) {
      fetchTasks();
    }
  }, [isConnected, fetchTasks]);

  useEffect(() => {
    setCurrentPage(0);
  }, [activeCategory, searchQuery, statusFilter, verificationTypeFilter]);

  const handleCategoryChange = (nextCategory: string) => {
    const normalized = normalizeCategory(nextCategory);
    setActiveCategory(normalized);
    if (normalized !== 'verification') {
      setVerificationTypeFilter('ALL');
    }
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        if (normalized === 'production') {
          next.delete('category');
        } else {
          next.set('category', normalized);
        }
        return next;
      },
      { replace: true },
    );
  };

  const handleOpenViewWO = (workOrderId: string) => {
    setSelectedWOId(workOrderId);
    setShowViewModal(true);
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      statusFilter !== 'ALL' ||
      (activeCategory === 'verification' && verificationTypeFilter !== 'ALL'),
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setVerificationTypeFilter('ALL');
  };

  const filteredProductionTasks = useMemo<ProductionTaskItem[]>(() => {
    const term = searchQuery.trim().toLowerCase();
    return tasksData.productionTasks.filter((task) => {
      if (statusFilter !== 'ALL' && task.status !== statusFilter) {
        return false;
      }
      if (!term) return true;
      const fields = [
        task.folioNumber,
        task.patient,
        task.boxNumber,
        task.doctorName,
        task.doctorClinicName,
        task.prosthesisName,
        task.processName,
        task.status,
      ];
      return fields.some((val) => val && String(val).toLowerCase().includes(term));
    });
  }, [tasksData.productionTasks, searchQuery, statusFilter]);

  const filteredInProgressTasks = useMemo<InProgressTaskItem[]>(() => {
    const term = searchQuery.trim().toLowerCase();
    return tasksData.inProgressTasks.filter((wo) => {
      const processes = wo.processes || [];
      const activeStep =
        processes.find((p) => p.status === 'IN_PROGRESS' || p.status === 'PAUSED') ||
        processes.find((p) => p.status === 'NOT_STARTED') ||
        processes[processes.length - 1];

      if (statusFilter !== 'ALL' && activeStep?.status !== statusFilter) {
        return false;
      }
      if (!term) return true;

      const baseFields = [
        wo.folioNumber,
        wo.patient,
        wo.boxNumber,
        wo.doctor?.name,
        wo.doctor?.clinicName,
        wo.prosthesisType?.name,
      ];
      if (baseFields.some((val) => val && String(val).toLowerCase().includes(term))) {
        return true;
      }

      return processes.some((p) => {
        const pName = (p.processName || '').toLowerCase();
        const techName = p.technician
          ? `${p.technician.firstName} ${p.technician.lastName}`.toLowerCase()
          : '';
        return pName.includes(term) || techName.includes(term);
      });
    });
  }, [tasksData.inProgressTasks, searchQuery, statusFilter]);

  const filteredVerificationTasks = useMemo<VerificationTaskItem[]>(() => {
    const term = searchQuery.trim().toLowerCase();
    return tasksData.verificationTasks.filter((alert) => {
      if (statusFilter !== 'ALL' && alert.status !== statusFilter) {
        return false;
      }
      if (verificationTypeFilter !== 'ALL' && alert.type !== verificationTypeFilter) {
        return false;
      }
      if (!term) return true;

      const fields = [
        alert.folioNumber,
        alert.patient,
        alert.boxNumber,
        alert.doctorName,
        alert.doctorClinicName,
        alert.prosthesisName,
        alert.assignedTo,
        alert.type,
        alert.status,
        alert.externalDoctorNotes,
        alert.externalDoctorStatus,
      ];
      return fields.some((val) => val && String(val).toLowerCase().includes(term));
    });
  }, [tasksData.verificationTasks, searchQuery, statusFilter, verificationTypeFilter]);

  const activeCategoryConfig = useMemo(() => {
    if (activeCategory === 'in-progress') {
      return {
        title: t('tasks.inProgressTasks', { defaultValue: 'In-Progress Tasks' }),
        subtitle: t('tasks.inProgressSubtitle', {
          defaultValue: 'Active work orders and current technician steps across the branch',
        }),
        icon: <Activity size={17} />,
        iconModifier: 'blue',
        countModifier: 'blue',
        total: tasksData.inProgressTasks.length,
        filteredTotal: filteredInProgressTasks.length,
        noMatchTitle: t('dashboard.noMatchingWorkOrders', { defaultValue: 'No matching work orders found' }),
        emptyTitle: t('dashboard.noActiveInProgress', { defaultValue: 'No Active In-Progress Orders' }),
        emptySubtitle: t('dashboard.createOrAssign', { defaultValue: 'Create or assign work orders to get started.' }),
      };
    }

    if (activeCategory === 'verification') {
      return {
        title: t('dashboard.verificationTasks', { defaultValue: 'Verification Tasks' }),
        subtitle: t('tasks.verificationSubtitle', {
          defaultValue: 'Internal quality checks and external doctor verification queues',
        }),
        icon: <ShieldCheck size={17} />,
        iconModifier: 'violet',
        countModifier: 'violet',
        total: tasksData.verificationTasks.length,
        filteredTotal: filteredVerificationTasks.length,
        noMatchTitle: t('dashboard.noMatchingAlerts', { defaultValue: 'No matching verification alerts found' }),
        emptyTitle: t('dashboard.noOrdersInVerification', { defaultValue: 'No Orders in Verification' }),
        emptySubtitle: t('dashboard.verificationAudit', {
          defaultValue: 'Pending verification steps will appear here for audit review.',
        }),
      };
    }

    return {
      title: t('dashboard.productionTasks', { defaultValue: 'Production Tasks' }),
      subtitle: t('tasks.productionSubtitle', {
        defaultValue: 'Ready and active production steps assigned to you',
      }),
      icon: <ClipboardList size={17} />,
      iconModifier: 'blue',
      countModifier: 'blue',
      total: tasksData.productionTasks.length,
      filteredTotal: filteredProductionTasks.length,
      noMatchTitle: t('dashboard.noMatchingTasks', { defaultValue: 'No matching production tasks found' }),
      emptyTitle: t('dashboard.noAssignedProductionTasks', {
        defaultValue: 'No production tasks currently assigned to you',
      }),
      emptySubtitle: undefined,
    };
  }, [
    activeCategory,
    filteredInProgressTasks.length,
    filteredProductionTasks.length,
    filteredVerificationTasks.length,
    t,
    tasksData.inProgressTasks.length,
    tasksData.productionTasks.length,
    tasksData.verificationTasks.length,
  ]);

  const totalPages = Math.max(1, Math.ceil(activeCategoryConfig.filteredTotal / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages - 1);
  const pageStart = safePage * PAGE_SIZE;
  const pageEnd = pageStart + PAGE_SIZE;

  const paginatedProductionTasks = filteredProductionTasks.slice(pageStart, pageEnd);
  const paginatedInProgressTasks = filteredInProgressTasks.slice(pageStart, pageEnd);
  const paginatedVerificationTasks = filteredVerificationTasks.slice(pageStart, pageEnd);

  if (loading) {
    return (
      <div className="bento-page animate-fade-in">
        <LoadingState variant="spinner" height="60vh" />
      </div>
    );
  }

  return (
    <div className="bento-page animate-fade-in">
      <PageHeader
        breadcrumbs={[
          { label: t('navigation.dashboard'), to: '/dashboard' },
          { label: t('navigation.tasks', { defaultValue: 'Tasks' }) },
        ]}
        title={t('tasks.pageTitle', { defaultValue: 'Tasks & Workflow Queue' })}
        subtitle={t('tasks.pageSubtitle', {
          defaultValue: 'Manage all production tasks, in-progress work orders, and verification queues',
        })}
        icon={<ListChecks size={20} />}
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="dash-btn-ghost" onClick={() => navigate('/dashboard')}>
              <ArrowLeft size={14} />
              <span>{t('common.backToDashboard')}</span>
            </button>
            <button
              type="button"
              className="dash-hero__refresh-btn"
              onClick={() => fetchTasks(true)}
              title={t('dashboard.refreshDashboard', { defaultValue: 'Refresh data' })}
              aria-label={t('dashboard.refreshDashboard', { defaultValue: 'Refresh data' })}
            >
              <RefreshCw size={15} className={refreshing ? 'spinner' : undefined} />
            </button>
          </div>
        }
        bottomSlot={
          <TabBar
            activeTab={activeCategory}
            onChange={handleCategoryChange}
            tabs={[
              {
                id: 'production',
                label: t('dashboard.productionTasks', { defaultValue: 'Production Tasks' }),
                icon: <ClipboardList size={14} />,
                count: tasksData.productionTasks.length,
                countTone: 'blue',
              },
              {
                id: 'in-progress',
                label: t('tasks.inProgressTasks', { defaultValue: 'In-Progress Tasks' }),
                icon: <Activity size={14} />,
                count: tasksData.inProgressTasks.length,
                countTone: 'blue',
              },
              {
                id: 'verification',
                label: t('dashboard.verificationTasks', { defaultValue: 'Verification Tasks' }),
                icon: <ShieldCheck size={14} />,
                count: tasksData.verificationTasks.length,
                countTone: 'violet',
              },
            ]}
          />
        }
      />

      <FilterBar
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t('tasks.searchPlaceholder', {
          defaultValue: 'Search folio, patient, doctor, or step...',
        })}
        clearLabel={t('dashboard.clearSearch', { defaultValue: 'Clear search' })}
        resetLabel={t('common.reset', { defaultValue: 'Reset' })}
        hasActiveFilters={hasActiveFilters}
        onReset={handleResetFilters}
        filters={
          <>
            <SearchableSelect
              variant="filter"
              ariaLabel={t('common.status')}
              options={[
                { value: 'ALL', label: t('tasks.allStatuses', { defaultValue: 'All Statuses' }) },
                { value: 'NOT_STARTED', label: t('enums.processStatus.NOT_STARTED') },
                { value: 'IN_PROGRESS', label: t('enums.processStatus.IN_PROGRESS') },
                { value: 'PAUSED', label: t('enums.processStatus.PAUSED') },
              ]}
              value={statusFilter}
              onChange={(val) => setStatusFilter(val as TaskStatusFilter)}
              placeholder={t('tasks.allStatuses', { defaultValue: 'All Statuses' })}
            />

            {activeCategory === 'verification' && (
              <SearchableSelect
                variant="filter"
                ariaLabel={t('tasks.verificationTypeFilter', { defaultValue: 'Verification Type' })}
                options={[
                  { value: 'ALL', label: t('tasks.allVerificationTypes', { defaultValue: 'All Verification Types' }) },
                  { value: 'INTERNAL', label: t('enums.verificationType.INTERNAL') },
                  { value: 'EXTERNAL', label: t('enums.verificationType.EXTERNAL') },
                ]}
                value={verificationTypeFilter}
                onChange={(val) => setVerificationTypeFilter(val as VerificationTypeFilter)}
                placeholder={t('tasks.allVerificationTypes', { defaultValue: 'All Verification Types' })}
              />
            )}
          </>
        }
      />

      {/* Single Active Category Section */}
      <section className="dash-panel">
        <div className="dash-panel__header">
          <div className="dash-panel__title-wrap">
            <div className={`dash-panel__icon dash-panel__icon--${activeCategoryConfig.iconModifier}`}>
              {activeCategoryConfig.icon}
            </div>
            <div>
              <h2 className="dash-panel__title">
                <span>{activeCategoryConfig.title}</span>
                <span className={`dash-panel__count dash-panel__count--${activeCategoryConfig.countModifier}`}>
                  {hasActiveFilters
                    ? `${activeCategoryConfig.filteredTotal}/${activeCategoryConfig.total}`
                    : activeCategoryConfig.total}
                </span>
              </h2>
              <p className="dash-panel__subtitle">{activeCategoryConfig.subtitle}</p>
            </div>
          </div>
        </div>

        {activeCategoryConfig.filteredTotal === 0 ? (
          <div className="dash-empty-box">
            {hasActiveFilters ? (
              <>
                <Search size={24} style={{ color: 'var(--text-muted)', opacity: 0.6 }} />
                <h4>{activeCategoryConfig.noMatchTitle}</h4>
                <p>{t('dashboard.adjustSearchCriteria', { defaultValue: 'Try adjusting your search terms.' })}</p>
                <button type="button" className="dash-btn-ghost" onClick={handleResetFilters}>
                  {t('common.reset', { defaultValue: 'Reset' })}
                </button>
              </>
            ) : (
              <>
                <span style={{ color: activeCategory === 'verification' ? '#8B5CF6' : 'var(--text-muted)', opacity: 0.6 }}>
                  {activeCategoryConfig.icon}
                </span>
                <h4>{activeCategoryConfig.emptyTitle}</h4>
                {activeCategoryConfig.emptySubtitle && <p>{activeCategoryConfig.emptySubtitle}</p>}
              </>
            )}
          </div>
        ) : (
          <>
            <div className="dash-task-grid">
              {activeCategory === 'production' &&
                paginatedProductionTasks.map((task) => (
                  <ProductionTaskCard
                    key={task.id}
                    task={task}
                    onViewWO={handleOpenViewWO}
                    onOpenWhatsApp={setWhatsAppModalData}
                    onProductionAction={handleProductionAction}
                  />
                ))}

              {activeCategory === 'in-progress' &&
                paginatedInProgressTasks.map((wo) => (
                  <InProgressTaskCard
                    key={wo.id}
                    workOrder={wo}
                    currentUserId={user?.id}
                    currentUserRole={user?.role}
                    onViewWO={handleOpenViewWO}
                    onOpenWhatsApp={setWhatsAppModalData}
                    onProductionAction={handleProductionAction}
                  />
                ))}

              {activeCategory === 'verification' &&
                paginatedVerificationTasks.map((alert) => (
                  <VerificationTaskCard
                    key={alert.id}
                    alert={alert}
                    currentUserId={user?.id}
                    currentUserRole={user?.role}
                    onViewWO={handleOpenViewWO}
                    onOpenWhatsApp={setWhatsAppModalData}
                    onStartVerification={handleStartVerification}
                    onTriggerOutcome={triggerOutcomeSelection}
                  />
                ))}
            </div>

            <div className="tasks-pagination-wrap">
              <Pagination
                currentPage={safePage}
                totalItems={activeCategoryConfig.filteredTotal}
                pageSize={PAGE_SIZE}
                onPageChange={setCurrentPage}
              />
            </div>
          </>
        )}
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
        onUpdate={fetchTasks}
      />

      <SendWhatsAppModal
        isOpen={Boolean(whatsAppModalData)}
        onClose={() => setWhatsAppModalData(null)}
        recipientName={whatsAppModalData?.recipientName || ''}
        recipientPhone={whatsAppModalData?.recipientPhone || ''}
        workOrderData={whatsAppModalData?.workOrderData}
      />
    </div>
  );
}
