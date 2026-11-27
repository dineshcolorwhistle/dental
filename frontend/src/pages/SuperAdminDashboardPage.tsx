import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context';
import { tenantService, type TenantListItem } from '../services';
import { PageHeader, KPICard, Card, StatusBadge, LoadingState } from '../components';
import { Building2, ShieldCheck, ArrowRight, Rocket, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';

export function SuperAdminDashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [tenants, setTenants] = useState<TenantListItem[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchDashboardData = useCallback(async () => {
    try {
      setLoading(true);
      const data = await tenantService.getAll();
      setTenants(data);
    } catch (err) {
      toast.error(t('tenants.failedLoad', { defaultValue: 'Failed to load tenants' }));
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return t('dashboard.greetingMorning', { defaultValue: 'Good morning' });
    if (hour < 17) return t('dashboard.greetingAfternoon', { defaultValue: 'Good afternoon' });
    return t('dashboard.greetingEvening', { defaultValue: 'Good evening' });
  };

  if (loading) {
    return (
      <div className="bento-page animate-fade-in">
        <LoadingState
          variant="spinner"
          height="60vh"
          label={t('dashboard.loadingAnalytics', { defaultValue: 'Loading analytics...' })}
        />
      </div>
    );
  }

  const activeTenantsCount = tenants.filter((item) => item.status === 'ACTIVE').length;

  return (
    <div className="bento-page animate-fade-in">
      <PageHeader
        title={`${getGreeting()}, ${user?.firstName || 'Super Admin'}!`}
        subtitle={t('superAdminDashboard.subtitle', { defaultValue: 'Global system administration console' })}
        icon={<ShieldCheck size={20} />}
        badge={
          <StatusBadge
            variant="success"
            dot
            label={t('dashboard.realTimeMonitoring', { defaultValue: 'System Active' })}
          />
        }
      />

      <div className="bento-kpi-grid-3">
        <KPICard
          label={t('superAdminDashboard.totalTenants', { defaultValue: 'Total Tenants' })}
          value={tenants.length}
          icon={<Building2 size={20} />}
          tone="blue"
        />

        <KPICard
          label={t('superAdminDashboard.activeTenants', { defaultValue: 'Active Tenants' })}
          value={activeTenantsCount}
          icon={<CheckCircle2 size={20} />}
          tone="emerald"
          valueTone="emerald"
        />

        <KPICard
          label={t('superAdminDashboard.systemStatus', { defaultValue: 'System Status' })}
          value={t('superAdminDashboard.systemStatusActive', { defaultValue: 'Operational' })}
          icon={<ShieldCheck size={20} />}
          tone="indigo"
          valueTone="emerald"
        />
      </div>

      <Card
        title={t('superAdminDashboard.title', { defaultValue: 'Super Admin Dashboard' })}
        subtitle={t('superAdminDashboard.welcome', {
          defaultValue:
            'Welcome back, Super Admin! Select an action to view and manage laboratory tenants on the platform.',
        })}
        icon={<Building2 size={18} />}
        padding="lg"
      >
        <div style={{ display: 'flex', gap: '0.875rem', flexWrap: 'wrap' }}>
          <Link to="/tenants" className="btn btn--primary">
            <span>{t('superAdminDashboard.manageTenants', { defaultValue: 'Manage Tenants' })}</span>
            <ArrowRight size={16} />
          </Link>
          <Link to="/tenant-onboarding" className="btn btn--outline">
            <Rocket size={16} />
            <span>{t('navigation.onboardingTenants', { defaultValue: 'Onboarding Tenants' })}</span>
          </Link>
        </div>
      </Card>
    </div>
  );
}
