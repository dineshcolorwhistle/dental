import { useState, useEffect } from 'react';
import { useAuth } from '../context';
import { authService, type TenantLimitsResponse } from '../services';
import { PageHeader, Card, StatusBadge, LoadingState } from '../components';
import {
  Users,
  Wrench,
  Loader2,
  Building2,
  Sparkles,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';

export function OwnerDashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [limits, setLimits] = useState<TenantLimitsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [requestNote, setRequestNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return t('dashboard.greetingMorning');
    if (hour < 17) return t('dashboard.greetingAfternoon');
    return t('dashboard.greetingEvening');
  };

  const fetchLimits = async () => {
    try {
      setLoading(true);
      const data = await authService.getTenantLimits();
      setLimits(data);
    } catch (err) {
      console.error('Failed to load tenant limits:', err);
      toast.error(t('ownerDashboard.failedLoadLimits'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLimits();
  }, []);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestNote.trim()) {
      toast.error(t('ownerDashboard.enterRequestDetails'));
      return;
    }

    try {
      setSubmitting(true);
      await authService.requestTenantLimitIncrease(requestNote);
      toast.success(t('ownerDashboard.requestSubmitted'));
      setRequestModalOpen(false);
      setRequestNote('');
    } catch (err: any) {
      const message = err?.response?.data?.message || t('ownerDashboard.requestFailed');
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const remainingAdmins = limits ? Math.max(0, limits.maxAdmins - limits.currentAdmins) : 0;
  const remainingTechnicians = limits ? Math.max(0, limits.maxTechnicians - limits.currentTechnicians) : 0;
  const adminPercent =
    limits && limits.maxAdmins > 0 ? Math.round((limits.currentAdmins / limits.maxAdmins) * 100) : 0;
  const technicianPercent =
    limits && limits.maxTechnicians > 0
      ? Math.round((limits.currentTechnicians / limits.maxTechnicians) * 100)
      : 0;

  return (
    <div className="bento-page animate-fade-in">
      <PageHeader
        title={`${getGreeting()}, ${user?.firstName}!`}
        subtitle={t('ownerDashboard.capacityConsole')}
        icon={<Building2 size={20} />}
        badge={
          <StatusBadge
            variant="info"
            icon={<Building2 size={12} />}
            label={t('ownerDashboard.tenantConfigMode')}
          />
        }
        actions={
          <button
            className="btn btn--primary"
            onClick={() => setRequestModalOpen(true)}
          >
            <Sparkles size={16} />
            <span>{t('ownerDashboard.requestLimitIncrease')}</span>
          </button>
        }
      />

      {loading ? (
        <LoadingState variant="spinner" height="240px" />
      ) : (
        <Card
          title={t('ownerDashboard.activeLimits')}
          subtitle={t('ownerDashboard.limitsDescription')}
          icon={<ShieldCheck size={18} />}
          padding="lg"
        >
          <div className="bento-two-col">
            {/* Lab Administrators Stats */}
            <div
              style={{
                backgroundColor: 'var(--bg-base)',
                border: '1px solid var(--border)',
                borderRadius: '16px',
                padding: '1.5rem',
                transition: 'border-color var(--transition-fast)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '1.25rem' }}>
                <div
                  style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--violet-bg, rgba(139, 92, 246, 0.12))',
                    color: 'var(--violet-text, #8B5CF6)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Users size={20} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0, color: 'var(--text-heading)' }}>
                    {t('ownerDashboard.labAdministrators')}
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {t('ownerDashboard.orgWideAdmins')}
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', textAlign: 'center' }}>
                <div style={{ padding: '8px', borderRight: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '1.5rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--text-heading)' }}>
                    {limits?.currentAdmins}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    {t('ownerDashboard.assigned')}
                  </div>
                </div>
                <div style={{ padding: '8px', borderRight: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '1.5rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--text-heading)' }}>
                    {limits?.maxAdmins}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    {t('ownerDashboard.totalLimit')}
                  </div>
                </div>
                <div style={{ padding: '8px' }}>
                  <div
                    style={{
                      fontSize: '1.5rem',
                      fontWeight: 700,
                      fontVariantNumeric: 'tabular-nums',
                      color: remainingAdmins > 0 ? 'var(--primary)' : 'var(--text-muted)',
                    }}
                  >
                    {remainingAdmins}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    {t('ownerDashboard.remaining')}
                  </div>
                </div>
              </div>

              {limits && (
                <div style={{ marginTop: '1.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    <span>{t('ownerDashboard.usageLevel')}</span>
                    <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{adminPercent}%</span>
                  </div>
                  <div style={{ height: '7px', backgroundColor: 'var(--bg-muted)', borderRadius: '9999px', overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        background: 'linear-gradient(90deg, #8B5CF6, #6366F1)',
                        width: `${Math.min(100, adminPercent)}%`,
                        borderRadius: '9999px',
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Lab Technicians Stats */}
            <div
              style={{
                backgroundColor: 'var(--bg-base)',
                border: '1px solid var(--border)',
                borderRadius: '16px',
                padding: '1.5rem',
                transition: 'border-color var(--transition-fast)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '1.25rem' }}>
                <div
                  style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--primary-light)',
                    color: 'var(--primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Wrench size={20} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0, color: 'var(--text-heading)' }}>
                    {t('ownerDashboard.labTechnicians')}
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {t('ownerDashboard.assignedToWorkflows')}
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', textAlign: 'center' }}>
                <div style={{ padding: '8px', borderRight: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '1.5rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--text-heading)' }}>
                    {limits?.currentTechnicians}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    {t('ownerDashboard.assigned')}
                  </div>
                </div>
                <div style={{ padding: '8px', borderRight: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '1.5rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--text-heading)' }}>
                    {limits?.maxTechnicians}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    {t('ownerDashboard.totalLimit')}
                  </div>
                </div>
                <div style={{ padding: '8px' }}>
                  <div
                    style={{
                      fontSize: '1.5rem',
                      fontWeight: 700,
                      fontVariantNumeric: 'tabular-nums',
                      color: remainingTechnicians > 0 ? 'var(--primary)' : 'var(--text-muted)',
                    }}
                  >
                    {remainingTechnicians}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    {t('ownerDashboard.remaining')}
                  </div>
                </div>
              </div>

              {limits && (
                <div style={{ marginTop: '1.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    <span>{t('ownerDashboard.usageLevel')}</span>
                    <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{technicianPercent}%</span>
                  </div>
                  <div style={{ height: '7px', backgroundColor: 'var(--bg-muted)', borderRadius: '9999px', overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        background: 'linear-gradient(90deg, #0284C7, #2563EB)',
                        width: `${Math.min(100, technicianPercent)}%`,
                        borderRadius: '9999px',
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Upgrade Request Modal */}
      {requestModalOpen && (
        <div className="modal-overlay" onClick={() => !submitting && setRequestModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '500px', width: '100%' }}>
            <div className="modal__header">
              <h2 className="modal__title">{t('ownerDashboard.requestLimitIncrease')}</h2>
              <button
                type="button"
                className="modal__close"
                onClick={() => setRequestModalOpen(false)}
                disabled={submitting}
                aria-label={t('common.close')}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleRequestSubmit}>
              <div className="modal__body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: '1.5' }}>
                  {t('ownerDashboard.requestDescription')}
                </p>

                <div className="form-group">
                  <label className="form-label" htmlFor="request-message">
                    {t('ownerDashboard.requestDetails')}
                  </label>
                  <textarea
                    id="request-message"
                    className="form-input"
                    placeholder={t('ownerDashboard.requestPlaceholder')}
                    rows={4}
                    value={requestNote}
                    onChange={(e) => setRequestNote(e.target.value)}
                    style={{ resize: 'vertical', width: '100%', minHeight: '100px' }}
                    required
                    disabled={submitting}
                  />
                </div>
              </div>
              <div className="modal__footer">
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setRequestModalOpen(false)}
                  disabled={submitting}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={submitting}
                >
                  {submitting && <Loader2 className="animate-spin" size={14} />}
                  <span>{t('ownerDashboard.submitRequest')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
