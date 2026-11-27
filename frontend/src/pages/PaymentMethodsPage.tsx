import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  CreditCard,
  Plus,
  Search,
  X,
  AlertCircle,
  Loader2,
  Trash2,
  Pencil,
  CheckCircle2,
  XCircle,
  RotateCcw,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import {
  paymentMethodService,
  type PaymentMethodItem,
  type CreatePaymentMethodPayload,
} from '../services';
import { useAuth } from '../context';
import { useAppDate } from '../hooks';
import {
  Pagination,
  PageHeader,
  KPICard,
  StatusBadge,
  EmptyState,
  LoadingState,
  ConfirmModal,
} from '../components';

export function PaymentMethodsPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { formatDate } = useAppDate();

  const isAdmin = user?.role === 'ADMIN';
  const isOwner = user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN';
  const canManage = isAdmin || isOwner;

  const [methods, setMethods] = useState<PaymentMethodItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  const [currentPage, setCurrentPage] = useState(0);
  const PAGE_SIZE = 10;

  // Modal States
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodItem | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete State
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [methodToDelete, setMethodToDelete] = useState<PaymentMethodItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form State
  const [form, setForm] = useState<CreatePaymentMethodPayload>({
    name: '',
    description: '',
    isActive: true,
  });
  const [formErrors, setFormErrors] = useState<{ name?: string }>({});

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const data = await paymentMethodService.getAll(false);
      setMethods(data);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          t('paymentMethods.failedLoad', { defaultValue: 'Failed to load payment methods' })
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    setCurrentPage(0);
  }, [search, statusFilter]);

  const filtered = useMemo(() => {
    return methods.filter((m) => {
      if (statusFilter === 'ACTIVE' && !m.isActive) return false;
      if (statusFilter === 'INACTIVE' && m.isActive) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          (m.description && m.description.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [methods, statusFilter, search]);

  const paginated = useMemo(() => {
    return filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  }, [filtered, currentPage]);

  const stats = useMemo(() => {
    return {
      total: methods.length,
      active: methods.filter((m) => m.isActive).length,
      inactive: methods.filter((m) => !m.isActive).length,
    };
  }, [methods]);

  const handleOpenCreate = () => {
    setForm({ name: '', description: '', isActive: true });
    setFormErrors({});
    setShowCreateModal(true);
  };

  const handleOpenEdit = (method: PaymentMethodItem) => {
    setSelectedMethod(method);
    setForm({
      name: method.name,
      description: method.description || '',
      isActive: method.isActive,
    });
    setFormErrors({});
    setShowEditModal(true);
  };

  const validateForm = () => {
    const errors: { name?: string } = {};
    if (!form.name.trim()) {
      errors.name = t('validation.fieldRequired', { defaultValue: 'Name is required' });
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    try {
      setSaving(true);
      await paymentMethodService.create({
        name: form.name.trim(),
        description: form.description?.trim() || undefined,
        isActive: form.isActive,
      });
      toast.success(
        t('paymentMethods.createSuccess', { defaultValue: 'Payment method created successfully' })
      );
      setShowCreateModal(false);
      await fetchData();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          t('paymentMethods.failedCreate', { defaultValue: 'Failed to create payment method' })
      );
    } finally {
      setSaving(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMethod || !validateForm()) return;

    try {
      setSaving(true);
      await paymentMethodService.update(selectedMethod.id, {
        name: form.name.trim(),
        description: form.description?.trim() || undefined,
        isActive: form.isActive,
      });
      toast.success(
        t('paymentMethods.updateSuccess', { defaultValue: 'Payment method updated successfully' })
      );
      setShowEditModal(false);
      setSelectedMethod(null);
      await fetchData();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          t('paymentMethods.failedUpdate', { defaultValue: 'Failed to update payment method' })
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (method: PaymentMethodItem) => {
    if (!canManage) return;
    try {
      const updated = await paymentMethodService.update(method.id, {
        isActive: !method.isActive,
      });
      setMethods((prev) => prev.map((m) => (m.id === method.id ? updated : m)));
      toast.success(
        updated.isActive
          ? t('paymentMethods.activated', { defaultValue: 'Payment method activated' })
          : t('paymentMethods.deactivated', { defaultValue: 'Payment method deactivated' })
      );
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          t('paymentMethods.failedStatusUpdate', { defaultValue: 'Failed to update status' })
      );
    }
  };

  const handleDelete = async () => {
    if (!methodToDelete) return;
    try {
      setDeleting(true);
      await paymentMethodService.delete(methodToDelete.id);
      toast.success(
        t('paymentMethods.deleteSuccess', { defaultValue: 'Payment method deleted successfully' })
      );
      setDeleteModalOpen(false);
      setMethodToDelete(null);
      await fetchData();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          t('paymentMethods.failedDelete', { defaultValue: 'Failed to delete payment method' })
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="bento-page animate-fade-in">
      <PageHeader
        title={t('paymentMethods.title', { defaultValue: 'Payment Methods' })}
        subtitle={t('paymentMethods.subtitle', {
          defaultValue: 'Manage payment methods available for work order payments and invoices.',
        })}
        icon={<CreditCard size={20} />}
        actions={
          canManage ? (
            <button
              id="btn-add-payment-method"
              type="button"
              className="btn btn--primary"
              onClick={handleOpenCreate}
            >
              <Plus size={18} />
              <span>{t('paymentMethods.addMethod', { defaultValue: 'Add Payment Method' })}</span>
            </button>
          ) : undefined
        }
      />

      {/* Metrics Row */}
      <div className="bento-kpi-grid-3">
        <KPICard
          label={t('common.total', { defaultValue: 'Total Methods' })}
          value={stats.total}
          icon={<CreditCard size={20} />}
          tone="blue"
        />
        <KPICard
          label={t('common.active', { defaultValue: 'Active' })}
          value={stats.active}
          icon={<CheckCircle2 size={20} />}
          tone="emerald"
          valueTone="emerald"
        />
        <KPICard
          label={t('common.inactive', { defaultValue: 'Inactive' })}
          value={stats.inactive}
          icon={<XCircle size={20} />}
          tone="amber"
        />
      </div>

      {/* Filters & Search (Aligned with Reference WO Filter Design) */}
      <section className="wo-toolbar-panel">
        <div className="wo-toolbar__top">
          <div className="wo-search-box">
            <Search size={15} className="wo-search-box__icon" />
            <input
              type="text"
              className="wo-search-box__input"
              placeholder={t('paymentMethods.searchPlaceholder', {
                defaultValue: 'Search by method name or description...',
              })}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button type="button" className="wo-search-box__clear" onClick={() => setSearch('')}>
                <X size={14} />
              </button>
            )}
          </div>

          <div className="wo-status-pills">
            {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                className={`wo-status-pill ${statusFilter === filter ? 'wo-status-pill--active' : ''}`}
                onClick={() => setStatusFilter(filter)}
              >
                <span>
                  {filter === 'ALL'
                    ? t('common.all', { defaultValue: 'All' })
                    : filter === 'ACTIVE'
                      ? t('common.active', { defaultValue: 'Active' })
                      : t('common.inactive', { defaultValue: 'Inactive' })}
                </span>
              </button>
            ))}
            {(search || statusFilter !== 'ALL') && (
              <button
                type="button"
                className="wo-reset-btn"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('ALL');
                }}
              >
                <RotateCcw size={13} />
                <span>{t('workOrders.resetFilters', { defaultValue: 'Reset' })}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Table */}
      {loading ? (
        <LoadingState
          variant="spinner"
          height="240px"
          label={t('common.loading', { defaultValue: 'Loading payment methods...' })}
        />
      ) : paginated.length === 0 ? (
        <EmptyState
          icon={<CreditCard size={32} />}
          title={t('paymentMethods.noMethodsFound', { defaultValue: 'No payment methods found' })}
          description={
            search || statusFilter !== 'ALL'
              ? t('common.noMatchingResults', { defaultValue: 'Try adjusting your search or filters' })
              : t('paymentMethods.emptyHint', {
                  defaultValue: 'Get started by creating your first payment method.',
                })
          }
          action={
            canManage ? (
              <button type="button" className="btn btn--primary" onClick={handleOpenCreate}>
                <Plus size={16} />
                <span>{t('paymentMethods.addMethod', { defaultValue: 'Add Payment Method' })}</span>
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="data-table-wrap">
          <table className="data-table" id="payment-methods-table">
            <thead>
              <tr>
                <th>{t('paymentMethods.methodName', { defaultValue: 'Payment Method' })}</th>
                <th>{t('common.description', { defaultValue: 'Description' })}</th>
                <th style={{ width: '140px' }}>{t('common.status', { defaultValue: 'Status' })}</th>
                <th style={{ width: '160px' }}>{t('common.created', { defaultValue: 'Created' })}</th>
                {canManage && (
                  <th style={{ textAlign: 'right', width: '120px' }}>
                    {t('common.actions', { defaultValue: 'Actions' })}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {paginated.map((method) => (
                <tr key={method.id}>
                  <td>
                    <div className="cell-primary">
                      <div
                        className="cell-avatar"
                        style={{
                          background: method.isActive
                            ? 'var(--primary)'
                            : 'var(--bg-muted)',
                          color: method.isActive ? '#FFFFFF' : 'var(--text-muted)',
                        }}
                      >
                        <CreditCard size={16} />
                      </div>
                      <span className="cell-primary__name">{method.name}</span>
                    </div>
                  </td>

                  <td style={{ color: 'var(--text-secondary)' }}>
                    {method.description || (
                      <span style={{ color: 'var(--text-muted)', fontStyle: 'italic', fontSize: '0.8125rem' }}>
                        {t('common.noDescription', { defaultValue: 'No description' })}
                      </span>
                    )}
                  </td>

                  <td>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(method)}
                      disabled={!canManage}
                      title={
                        canManage
                          ? t('paymentMethods.clickToToggle', { defaultValue: 'Click to toggle status' })
                          : undefined
                      }
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        cursor: canManage ? 'pointer' : 'default',
                      }}
                    >
                      <StatusBadge
                        variant={method.isActive ? 'success' : 'neutral'}
                        dot
                        label={
                          method.isActive
                            ? t('common.active', { defaultValue: 'Active' })
                            : t('common.inactive', { defaultValue: 'Inactive' })
                        }
                      />
                    </button>
                  </td>

                  <td style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>
                    {formatDate(method.createdAt, { year: 'numeric', month: 'short', day: 'numeric' })}
                  </td>

                  {canManage && (
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        <button
                          type="button"
                          className="btn-action btn-action--edit"
                          onClick={() => handleOpenEdit(method)}
                          title={t('common.edit')}
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="btn-action btn-action--danger"
                          onClick={() => {
                            setMethodToDelete(method);
                            setDeleteModalOpen(true);
                          }}
                          title={t('common.delete')}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>

          {filtered.length > PAGE_SIZE && (
            <Pagination
              currentPage={currentPage}
              totalItems={filtered.length}
              pageSize={PAGE_SIZE}
              onPageChange={setCurrentPage}
            />
          )}
        </div>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => !saving && setShowCreateModal(false)}>
          <div className="modal modal--sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <div>
                <h2 className="modal__title">
                  {t('paymentMethods.addTitle', { defaultValue: 'Add Payment Method' })}
                </h2>
                <p className="modal__subtitle">
                  {t('paymentMethods.addSubtitle', {
                    defaultValue: 'Create a payment method option for work order invoices.',
                  })}
                </p>
              </div>
              <button
                type="button"
                className="modal__close"
                onClick={() => !saving && setShowCreateModal(false)}
                disabled={saving}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit}>
              <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="pm-name">
                    {t('paymentMethods.name', { defaultValue: 'Payment Method Name' })} *
                  </label>
                  <input
                    id="pm-name"
                    type="text"
                    className={`form-input ${formErrors.name ? 'form-input--error' : ''}`}
                    placeholder={t('paymentMethods.namePlaceholder', {
                      defaultValue: 'e.g., Credit Card, Wire Transfer, Cash',
                    })}
                    value={form.name}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, name: e.target.value }));
                      if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: undefined }));
                    }}
                    disabled={saving}
                    autoFocus
                  />
                  {formErrors.name && (
                    <span className="form-error">
                      <AlertCircle size={12} /> {formErrors.name}
                    </span>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="pm-desc">
                    {t('common.description', { defaultValue: 'Description / Instructions' })}
                  </label>
                  <textarea
                    id="pm-desc"
                    className="form-input"
                    rows={3}
                    placeholder={t('paymentMethods.descPlaceholder', {
                      defaultValue: 'Optional notes or account details for this method...',
                    })}
                    value={form.description || ''}
                    onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                    disabled={saving}
                  />
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.625rem',
                      cursor: 'pointer',
                      fontSize: '0.875rem',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                      disabled={saving}
                      style={{ width: '16px', height: '16px', accentColor: 'var(--primary)' }}
                    />
                    <span style={{ fontWeight: 600 }}>
                      {t('paymentMethods.isActiveLabel', { defaultValue: 'Active (available for selection)' })}
                    </span>
                  </label>
                </div>
              </div>

              <div className="modal__footer">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setShowCreateModal(false)}
                  disabled={saving}
                >
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn btn--primary" disabled={saving}>
                  {saving ? (
                    <>
                      <Loader2 size={16} className="spinner" /> <span>{t('common.saving')}</span>
                    </>
                  ) : (
                    <span>{t('common.create')}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEditModal && selectedMethod && (
        <div className="modal-overlay" onClick={() => !saving && setShowEditModal(false)}>
          <div className="modal modal--sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <div>
                <h2 className="modal__title">
                  {t('paymentMethods.editTitle', { defaultValue: 'Edit Payment Method' })}
                </h2>
                <p className="modal__subtitle">
                  {t('paymentMethods.editSubtitle', {
                    name: selectedMethod.name,
                    defaultValue: `Update ${selectedMethod.name}`,
                  })}
                </p>
              </div>
              <button
                type="button"
                className="modal__close"
                onClick={() => !saving && setShowEditModal(false)}
                disabled={saving}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleEditSubmit}>
              <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="edit-pm-name">
                    {t('paymentMethods.name', { defaultValue: 'Payment Method Name' })} *
                  </label>
                  <input
                    id="edit-pm-name"
                    type="text"
                    className={`form-input ${formErrors.name ? 'form-input--error' : ''}`}
                    value={form.name}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, name: e.target.value }));
                      if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: undefined }));
                    }}
                    disabled={saving}
                    autoFocus
                  />
                  {formErrors.name && (
                    <span className="form-error">
                      <AlertCircle size={12} /> {formErrors.name}
                    </span>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="edit-pm-desc">
                    {t('common.description', { defaultValue: 'Description / Instructions' })}
                  </label>
                  <textarea
                    id="edit-pm-desc"
                    className="form-input"
                    rows={3}
                    value={form.description || ''}
                    onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                    disabled={saving}
                  />
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.625rem',
                      cursor: 'pointer',
                      fontSize: '0.875rem',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                      disabled={saving}
                      style={{ width: '16px', height: '16px', accentColor: 'var(--primary)' }}
                    />
                    <span style={{ fontWeight: 600 }}>
                      {t('paymentMethods.isActiveLabel', { defaultValue: 'Active (available for selection)' })}
                    </span>
                  </label>
                </div>
              </div>

              <div className="modal__footer">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setShowEditModal(false)}
                  disabled={saving}
                >
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn btn--primary" disabled={saving}>
                  {saving ? (
                    <>
                      <Loader2 size={16} className="spinner" /> <span>{t('common.saving')}</span>
                    </>
                  ) : (
                    <span>{t('common.save')}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={deleteModalOpen && !!methodToDelete}
        onClose={() => !deleting && setDeleteModalOpen(false)}
        onConfirm={handleDelete}
        title={t('paymentMethods.deleteTitle', { defaultValue: 'Delete Payment Method' })}
        message={
          methodToDelete
            ? t('paymentMethods.deleteConfirm', {
                name: methodToDelete.name,
                defaultValue: `Are you sure you want to delete payment method "${methodToDelete.name}"? This action cannot be undone.`,
              })
            : ''
        }
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        variant="danger"
        loading={deleting}
        loadingLabel={t('common.deleting')}
      />
    </div>
  );
}
