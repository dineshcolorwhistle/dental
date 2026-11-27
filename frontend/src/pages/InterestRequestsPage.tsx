import { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Trash2,
  Phone,
  Mail,
  User,
  FileText,
  Building2,
  Calendar,
  CheckCircle2,
  XCircle,
  Clock,
  MessageSquare,
  Eye,
  AlertCircle,
  RefreshCw,
  X,
  Heart,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { interestRequestService } from '../services';
import type { InterestRequestItem } from '../services';
import { useAppDate } from '../hooks';
import {
  PageHeader,
  KPICard,
  Card,
  StatusBadge,
  EmptyState,
  LoadingState,
  ConfirmModal,
} from '../components';

const STATUS_TABS = ['ALL', 'PENDING', 'CONTACTED', 'CONVERTED', 'DISCARDED'] as const;

const getStatusVariant = (status: string) => {
  switch (status) {
    case 'PENDING':
      return 'warning' as const;
    case 'CONTACTED':
      return 'info' as const;
    case 'CONVERTED':
      return 'success' as const;
    default:
      return 'neutral' as const;
  }
};

export function InterestRequestsPage() {
  const { t } = useTranslation();
  const { formatDate: appFormatDate, formatDateTime: appFormatDateTime } = useAppDate();
  const [requests, setRequests] = useState<InterestRequestItem[]>([]);
  const [allRequests, setAllRequests] = useState<InterestRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Detail Modal state
  const [selectedLead, setSelectedLead] = useState<InterestRequestItem | null>(null);

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState<InterestRequestItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      // Fetch all requests for stats
      const allData = await interestRequestService.getAll();
      setAllRequests(allData);

      // Fetch filtered requests for current table
      const params: any = {};
      if (statusFilter !== 'ALL') params.status = statusFilter;
      if (search.trim()) params.search = search.trim();
      const filteredData = await interestRequestService.getAll(params);
      setRequests(filteredData);
    } catch (err: any) {
      console.error('Failed to fetch interest requests', err);
      const msg = err?.response?.data?.message || t('errors.fetchFailed', { defaultValue: 'Failed to load data.' });
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleStatusUpdate = async (id: string, newStatus: string) => {
    try {
      await interestRequestService.updateStatus(id, newStatus);
      toast.success(t('interestRequests.statusUpdated'));
      if (selectedLead && selectedLead.id === id) {
        setSelectedLead({ ...selectedLead, status: newStatus as any });
      }
      fetchData();
    } catch {
      toast.error(t('errors.updateFailed', { defaultValue: 'Failed to update status.' }));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await interestRequestService.remove(deleteTarget.id);
      toast.success(t('interestRequests.deleteSuccess'));
      setDeleteTarget(null);
      if (selectedLead && selectedLead.id === deleteTarget.id) {
        setSelectedLead(null);
      }
      fetchData();
    } catch {
      toast.error(t('errors.deleteFailed', { defaultValue: 'Failed to delete.' }));
    } finally {
      setDeleting(false);
    }
  };

  // Stats calculation
  const totalCount = allRequests.length;
  const pendingCount = allRequests.filter((r) => r.status === 'PENDING').length;
  const contactedCount = allRequests.filter((r) => r.status === 'CONTACTED').length;
  const convertedCount = allRequests.filter((r) => r.status === 'CONVERTED').length;
  const discardedCount = allRequests.filter((r) => r.status === 'DISCARDED').length;

  const getTabCount = (tab: string) => {
    switch (tab) {
      case 'ALL':
        return totalCount;
      case 'PENDING':
        return pendingCount;
      case 'CONTACTED':
        return contactedCount;
      case 'CONVERTED':
        return convertedCount;
      case 'DISCARDED':
        return discardedCount;
      default:
        return 0;
    }
  };

  return (
    <div className="bento-page animate-fade-in">
      <PageHeader
        title={t('interestRequests.title')}
        subtitle={t('interestRequests.subtitle')}
        icon={<Heart size={20} />}
      />

      {/* KPI Stats Grid */}
      <div className="bento-kpi-grid-4">
        <KPICard
          label={t('interestRequests.statsTotal')}
          value={totalCount}
          icon={<MessageSquare size={20} />}
          tone="blue"
        />
        <KPICard
          label={t('interestRequests.statsPending')}
          value={pendingCount}
          icon={<Clock size={20} />}
          tone="amber"
          valueTone="amber"
        />
        <KPICard
          label={t('interestRequests.statsContacted')}
          value={contactedCount}
          icon={<Phone size={20} />}
          tone="indigo"
        />
        <KPICard
          label={t('interestRequests.statsConverted')}
          value={convertedCount}
          icon={<CheckCircle2 size={20} />}
          tone="emerald"
          valueTone="emerald"
        />
      </div>

      {/* Control Bar: Search & Filter Tabs */}
      <div className="table-toolbar" style={{ gap: '1rem' }}>
        <div className="search-input-wrap">
          <Search size={16} className="search-input__icon" />
          <input
            type="text"
            className="form-input search-input"
            placeholder={t('interestRequests.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button type="button" className="search-input__clear" onClick={() => setSearch('')}>
              <X size={14} />
            </button>
          )}
        </div>

        <div className="table-toolbar__filters">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab;
            const count = getTabCount(tab);
            return (
              <button
                key={tab}
                type="button"
                className={`filter-chip ${active ? 'filter-chip--active' : ''}`}
                onClick={() => setStatusFilter(tab)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <span>{t(`interestRequests.filter${tab.charAt(0) + tab.slice(1).toLowerCase()}`)}</span>
                <span
                  style={{
                    fontSize: '0.6875rem',
                    fontWeight: 700,
                    padding: '1px 6px',
                    borderRadius: '9999px',
                    backgroundColor: active ? 'rgba(255, 255, 255, 0.25)' : 'var(--bg-muted)',
                    color: active ? '#FFFFFF' : 'var(--text-muted)',
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Table / State Container */}
      {loading ? (
        <LoadingState variant="spinner" height="260px" label={t('common.loading')} />
      ) : errorMsg ? (
        <Card padding="lg">
          <div style={{ textAlign: 'center', padding: '1.5rem 1rem', color: 'var(--danger-text)' }}>
            <AlertCircle size={36} style={{ margin: '0 auto 0.75rem', opacity: 0.85 }} />
            <h3 style={{ margin: '0 0 0.5rem', fontSize: '1rem', fontWeight: 700 }}>{errorMsg}</h3>
            <p style={{ margin: '0 0 1.25rem', fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
              Please check permissions or network connection.
            </p>
            <button type="button" className="btn btn--outline btn--sm" onClick={fetchData}>
              <RefreshCw size={14} />
              <span>{t('interestRequests.retry')}</span>
            </button>
          </div>
        </Card>
      ) : requests.length === 0 ? (
        <EmptyState
          icon={<MessageSquare size={32} />}
          title={t('interestRequests.noResults')}
          description="New inquiries submitted from public QR tracking pages will appear here."
        />
      ) : (
        <div className="data-table-wrap">
          <table className="data-table" id="interest-requests-table">
            <thead>
              <tr>
                <th>{t('interestRequests.name')}</th>
                <th>{t('interestRequests.email')}</th>
                <th>{t('interestRequests.phone')}</th>
                <th>{t('interestRequests.workOrder')}</th>
                <th>{t('interestRequests.lab')}</th>
                <th>{t('interestRequests.date')}</th>
                <th>{t('interestRequests.status')}</th>
                <th style={{ textAlign: 'right' }}>{t('interestRequests.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((req) => {
                const initials = req.name
                  .split(' ')
                  .map((n) => n[0])
                  .join('')
                  .substring(0, 2)
                  .toUpperCase();

                return (
                  <tr key={req.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedLead(req)}>
                    <td>
                      <div className="cell-primary">
                        <div
                          className="cell-avatar"
                          style={{ background: 'linear-gradient(135deg, #0284C7, #2563EB)' }}
                        >
                          {initials || <User size={14} />}
                        </div>
                        <div>
                          <span className="cell-primary__name">{req.name}</span>
                          {req.notes && (
                            <span
                              className="cell-primary__meta"
                              style={{
                                maxWidth: '180px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={req.notes}
                            >
                              {req.notes}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>
                      <a
                        href={`mailto:${req.email}`}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '0.8125rem',
                          color: 'var(--text-secondary)',
                          textDecoration: 'none',
                        }}
                      >
                        <Mail size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                        {req.email}
                      </a>
                    </td>
                    <td>
                      <a
                        href={`tel:${req.phone}`}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '0.8125rem',
                          color: 'var(--text-secondary)',
                          textDecoration: 'none',
                        }}
                      >
                        <Phone size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                        {req.phone}
                      </a>
                    </td>
                    <td>
                      {req.workOrder ? (
                        <div>
                          <StatusBadge
                            variant="primary"
                            dot={false}
                            icon={<FileText size={11} />}
                            label={req.workOrder.folioNumber}
                          />
                          <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                            {req.workOrder.patient}
                            {req.workOrder.doctor && ` • ${req.workOrder.doctor.name}`}
                          </span>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.8125rem' }}>—</span>
                      )}
                    </td>
                    <td>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '0.8125rem',
                          color: 'var(--text-primary)',
                          fontWeight: 600,
                        }}
                      >
                        <Building2 size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                        {req.tenant.name}
                      </span>
                    </td>
                    <td>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '0.8125rem',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <Calendar size={13} style={{ flexShrink: 0 }} />
                        {appFormatDate(req.createdAt)}
                      </span>
                    </td>
                    <td>
                      <StatusBadge
                        variant={getStatusVariant(req.status)}
                        dot
                        label={t(`interestRequests.status${req.status.charAt(0) + req.status.slice(1).toLowerCase()}`)}
                      />
                    </td>
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'inline-flex', gap: '0.35rem', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn-action btn-action--view"
                          onClick={() => setSelectedLead(req)}
                          title={t('interestRequests.viewDetails')}
                        >
                          <Eye size={14} />
                        </button>
                        {req.status === 'PENDING' && (
                          <button
                            type="button"
                            className="btn-action btn-action--primary"
                            onClick={() => handleStatusUpdate(req.id, 'CONTACTED')}
                            title={t('interestRequests.markContacted')}
                          >
                            <Phone size={14} />
                          </button>
                        )}
                        {(req.status === 'PENDING' || req.status === 'CONTACTED') && (
                          <button
                            type="button"
                            className="btn-action btn-action--success"
                            onClick={() => handleStatusUpdate(req.id, 'CONVERTED')}
                            title={t('interestRequests.markConverted')}
                          >
                            <CheckCircle2 size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-action btn-action--danger"
                          onClick={() => setDeleteTarget(req)}
                          title={t('common.delete')}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Lead Detail Modal */}
      {selectedLead && (
        <div className="modal-overlay" onClick={() => setSelectedLead(null)} style={{ zIndex: 1100 }}>
          <div className="modal" style={{ maxWidth: '520px', width: '92%' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <h3 className="modal__title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <User size={18} style={{ color: 'var(--primary)' }} />
                {t('interestRequests.leadDetails')}
              </h3>
              <button
                type="button"
                className="modal__close"
                onClick={() => setSelectedLead(null)}
                aria-label={t('common.close')}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '1rem',
                  padding: '1rem',
                  borderRadius: '12px',
                  backgroundColor: 'var(--bg-base)',
                  border: '1px solid var(--border)',
                }}
              >
                <div
                  style={{
                    width: '48px',
                    height: '48px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, #0284C7, #2563EB)',
                    color: '#FFFFFF',
                    fontWeight: 800,
                    fontSize: '1.125rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {selectedLead.name.substring(0, 2).toUpperCase()}
                </div>
                <div>
                  <h4 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: 700, color: 'var(--text-heading)' }}>
                    {selectedLead.name}
                  </h4>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Submitted on {appFormatDateTime(selectedLead.createdAt)}
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <a href={`mailto:${selectedLead.email}`} className="btn btn--outline btn--sm">
                  <Mail size={15} />
                  <span>Send Email</span>
                </a>
                <a href={`tel:${selectedLead.phone}`} className="btn btn--outline btn--sm">
                  <Phone size={15} />
                  <span>Call Lead</span>
                </a>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                    {t('interestRequests.email')}
                  </span>
                  <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {selectedLead.email}
                  </span>
                </div>
                <div>
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                    {t('interestRequests.phone')}
                  </span>
                  <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {selectedLead.phone}
                  </span>
                </div>
                <div>
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                    {t('interestRequests.lab')}
                  </span>
                  <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {selectedLead.tenant.name}
                  </span>
                </div>
                <div>
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', marginBottom: '4px' }}>
                    {t('interestRequests.status')}
                  </span>
                  <StatusBadge
                    variant={getStatusVariant(selectedLead.status)}
                    dot
                    label={t(
                      `interestRequests.status${selectedLead.status.charAt(0) + selectedLead.status.slice(1).toLowerCase()}`
                    )}
                  />
                </div>
              </div>

              {selectedLead.workOrder && (
                <div
                  style={{
                    padding: '0.875rem 1rem',
                    borderRadius: '10px',
                    backgroundColor: 'var(--bg-base)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <span
                    style={{
                      display: 'block',
                      fontSize: '0.7rem',
                      color: 'var(--text-muted)',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      marginBottom: '6px',
                    }}
                  >
                    {t('interestRequests.workOrder')} Reference
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <StatusBadge
                      variant="primary"
                      dot={false}
                      label={selectedLead.workOrder.folioNumber}
                    />
                    <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                      Patient: {selectedLead.workOrder.patient}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <span
                  style={{
                    display: 'block',
                    fontSize: '0.7rem',
                    color: 'var(--text-muted)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  {t('interestRequests.notesHeader')}
                </span>
                <div
                  style={{
                    padding: '0.75rem 1rem',
                    borderRadius: '10px',
                    backgroundColor: 'var(--bg-base)',
                    border: '1px solid var(--border)',
                    fontSize: '0.875rem',
                    color: 'var(--text-primary)',
                    whiteSpace: 'pre-wrap',
                    lineHeight: 1.5,
                  }}
                >
                  {selectedLead.notes || <em style={{ color: 'var(--text-muted)' }}>{t('interestRequests.noNotes')}</em>}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                  paddingTop: '0.75rem',
                  borderTop: '1px solid var(--border)',
                }}
              >
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  onClick={() => handleStatusUpdate(selectedLead.id, 'CONTACTED')}
                  disabled={selectedLead.status === 'CONTACTED'}
                  style={{ flex: 1 }}
                >
                  <Phone size={13} />
                  <span>{t('interestRequests.markContacted')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  onClick={() => handleStatusUpdate(selectedLead.id, 'CONVERTED')}
                  disabled={selectedLead.status === 'CONVERTED'}
                  style={{ flex: 1 }}
                >
                  <CheckCircle2 size={13} />
                  <span>{t('interestRequests.markConverted')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => handleStatusUpdate(selectedLead.id, 'DISCARDED')}
                  disabled={selectedLead.status === 'DISCARDED'}
                  style={{ color: 'var(--text-muted)' }}
                >
                  <XCircle size={13} />
                  <span>{t('interestRequests.markDiscarded')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deleteTarget}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t('interestRequests.deleteTitle')}
        message={t('interestRequests.deleteConfirm')}
        warningText={
          deleteTarget ? (
            <>
              <strong>{deleteTarget.name}</strong> — {deleteTarget.email} • {deleteTarget.phone}
            </>
          ) : undefined
        }
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        variant="danger"
        loading={deleting}
        loadingLabel={t('common.deleting', { defaultValue: 'Deleting...' })}
      />
    </div>
  );
}
