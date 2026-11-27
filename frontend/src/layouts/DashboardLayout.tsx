import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { useAuth, useSocket } from '../context';
import { useTheme } from '../context/ThemeContext';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard,
  LogOut,
  User,
  Menu,
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Moon,
  Sun,
  Bell,
  Building2,
  GitBranch,
  Users,
  Stethoscope,
  Sparkles,
  GitMerge,
  ClipboardList,
  PlusCircle,
  Check,
  Trash2,
  Eye,
  DollarSign,
  Package,
  Key,
  Settings as SettingsIcon,
  Layers,
  Truck,
  Sliders,
  MessageSquare,
  Heart,
  Volume2,
  VolumeX,
  Rocket,
  CreditCard,
  Receipt,
  ChevronsUpDown,
} from 'lucide-react';
import { ToothIcon } from '../components/ToothIcon';
import { useState, useRef, useEffect, useCallback } from 'react';
import {
  notificationService,
  tenantService,
  workOrderService,
  financeService,
  reminderService,
  inventoryService,
  expenseService,
  technicianPortalService,
  type NotificationItem,
} from '../services';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { playNotificationSound, isNotificationSoundEnabled, setNotificationSoundEnabled } from '../utils/notificationSound';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ChatWidget } from '../components/ChatWidget';
import { formatDateTime } from '../utils/dateUtils';
import { useAppDate } from '../hooks';
import toast from 'react-hot-toast';

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const saved = localStorage.getItem('sidebar_collapsed');
    return saved === null ? false : saved === 'true';
  });

  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isCollapsed = !isMobile && sidebarCollapsed;

  useEffect(() => {
    localStorage.setItem('sidebar_collapsed', sidebarCollapsed.toString());
  }, [sidebarCollapsed]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [notifOpen, setNotifOpen] = useState(false);

  const { formatDate, formatTime, getTodayKey, timezone } = useAppDate();
  const [currentDateTime, setCurrentDateTime] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentDateTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const [settingsExpanded, setSettingsExpanded] = useState(false);
  const [usersExpanded, setUsersExpanded] = useState(false);
  const [activeFlyout, setActiveFlyout] = useState<'users' | 'settings' | null>(null);
  const [flyoutPosition, setFlyoutPosition] = useState<{ top: number; left: number }>({ top: 0, left: 76 });
  const usersTriggerRef = useRef<HTMLDivElement>(null);
  const settingsTriggerRef = useRef<HTMLDivElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);
  const flyoutCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const location = useLocation();

  // Close flyout when sidebar collapse state changes
  useEffect(() => {
    setActiveFlyout(null);
    if (flyoutCloseTimerRef.current) {
      clearTimeout(flyoutCloseTimerRef.current);
      flyoutCloseTimerRef.current = null;
    }
  }, [isCollapsed]);

  // Close flyout when route changes
  useEffect(() => {
    setActiveFlyout(null);
  }, [location.pathname]);

  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [navCounts, setNavCounts] = useState<{
    workOrders: number | null;
    reminders: number | null;
    financeCollected: number | null;
    inventory: number | null;
    expenses: number | null;
    techOrders: number | null;
  }>({
    workOrders: null,
    reminders: null,
    financeCollected: null,
    inventory: null,
    expenses: null,
    techOrders: null,
  });

  useEffect(() => {
    if (user && user.role !== 'SUPER_ADMIN') {
      tenantService.getMyProfile()
        .then((data) => {
          setLogoUrl(data.logoUrl);
        })
        .catch((err) => {
          console.error('Failed to load logo in layout', err);
        });
    }
  }, [user]);

  useEffect(() => {
    const handleLogoUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<string | null>;
      setLogoUrl(customEvent.detail);
    };

    window.addEventListener('tenantLogoUpdated', handleLogoUpdate);
    return () => window.removeEventListener('tenantLogoUpdated', handleLogoUpdate);
  }, []);

  const isSettingsRoute = [
    '/api-keys',
    '/settings/general',
    '/settings/delivery',
    '/settings/whatsapp-templates',
    '/settings/payment-methods'
  ].some(path => location.pathname.startsWith(path));

  const isUsersRoute = [
    '/admins',
    '/technicians'
  ].some(path => location.pathname.startsWith(path));

  useEffect(() => {
    if (isSettingsRoute) {
      setSettingsExpanded(true);
    }
  }, [location.pathname, isSettingsRoute]);

  useEffect(() => {
    if (isUsersRoute) {
      setUsersExpanded(true);
    }
  }, [location.pathname, isUsersRoute]);

  const openCollapsedFlyout = useCallback((type: 'users' | 'settings') => {
    if (!isCollapsed) return;
    if (flyoutCloseTimerRef.current) {
      clearTimeout(flyoutCloseTimerRef.current);
      flyoutCloseTimerRef.current = null;
    }
    const triggerEl = type === 'users' ? usersTriggerRef.current : settingsTriggerRef.current;
    if (triggerEl) {
      const rect = triggerEl.getBoundingClientRect();
      const flyoutEstimatedHeight = type === 'users' ? 140 : 280;
      const top = Math.max(12, Math.min(rect.top, window.innerHeight - flyoutEstimatedHeight - 12));
      setFlyoutPosition({ top, left: rect.right + 6 });
    }
    setActiveFlyout(type);
  }, [isCollapsed]);

  const scheduleCloseCollapsedFlyout = useCallback(() => {
    if (!isCollapsed) return;
    if (flyoutCloseTimerRef.current) {
      clearTimeout(flyoutCloseTimerRef.current);
    }
    flyoutCloseTimerRef.current = setTimeout(() => {
      setActiveFlyout(null);
    }, 180);
  }, [isCollapsed]);

  const cancelCloseCollapsedFlyout = useCallback(() => {
    if (flyoutCloseTimerRef.current) {
      clearTimeout(flyoutCloseTimerRef.current);
      flyoutCloseTimerRef.current = null;
    }
  }, []);

  const handleUsersClick = () => {
    if (isCollapsed) {
      if (activeFlyout === 'users') {
        setActiveFlyout(null);
      } else {
        openCollapsedFlyout('users');
      }
    } else {
      setUsersExpanded((prev) => !prev);
    }
  };

  const handleSettingsClick = () => {
    if (isCollapsed) {
      if (activeFlyout === 'settings') {
        setActiveFlyout(null);
      } else {
        openCollapsedFlyout('settings');
      }
    } else {
      setSettingsExpanded((prev) => !prev);
    }
  };

  // Close flyout on click outside
  useEffect(() => {
    if (!activeFlyout) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const insideUsers = usersTriggerRef.current?.contains(target);
      const insideSettings = settingsTriggerRef.current?.contains(target);
      const insideFlyout = flyoutRef.current?.contains(target);
      if (!insideUsers && !insideSettings && !insideFlyout) {
        setActiveFlyout(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [activeFlyout]);

  // Close flyout on window scroll or resize
  useEffect(() => {
    if (!activeFlyout) return;
    const handleScrollOrResize = () => {
      setActiveFlyout(null);
    };
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [activeFlyout]);

  // Push notifications hook integration
  const {
    isSupported: isPushSupported,
    isSubscribed: isPushSubscribed,
    loading: pushLoading,
    subscribe: subscribePush,
    unsubscribe: unsubscribePush,
  } = usePushNotifications();

  const handleEnablePush = async () => {
    try {
      const success = await subscribePush();
      if (success) {
        toast.success(t('notifications.pushEnabled'));
      } else {
        toast.error(t('notifications.pushDenied'));
      }
    } catch (err: any) {
      toast.error(err.message || t('notifications.pushEnableFailed'));
    }
  };

  const handleDisablePush = async () => {
    try {
      const success = await unsubscribePush();
      if (success) {
        toast.success(t('notifications.pushDisabled'));
      } else {
        toast.error(t('notifications.pushDisableFailed'));
      }
    } catch {
      toast.error(t('notifications.pushDisableFailed'));
    }
  };
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(() => isNotificationSoundEnabled());
  const notifRef = useRef<HTMLDivElement>(null);

  const handleToggleSound = () => {
    const nextState = !soundEnabled;
    setSoundEnabled(nextState);
    setNotificationSoundEnabled(nextState);
    if (nextState) {
      playNotificationSound();
      toast.success(t('notifications.soundOn'));
    } else {
      toast.success(t('notifications.soundOff'));
    }
  };

  // Fetch notifications
  const fetchNotifications = useCallback(async () => {
    if (!user || user.role === 'SUPER_ADMIN') return;
    try {
      const [notifs, countData] = await Promise.all([
        notificationService.getAll(),
        notificationService.getUnreadCount(),
      ]);
      setNotifications(notifs);
      setUnreadCount(countData.count);
    } catch {
      // Silently fail — non-critical
    }
  }, [user]);

  const fetchNavCounts = useCallback(async () => {
    if (!user) return;
    if (user.role === 'OWNER' || user.role === 'ADMIN') {
      const todayKey = getTodayKey();
      const [ty, tm, td] = todayKey.split('-').map(Number);
      const endOfRange = new Date(Date.UTC(ty, tm - 1, td + 1, 23, 59, 59, 999)).toISOString();
      const branchScope = user.role === 'ADMIN' ? user.branchId || undefined : undefined;

      const [dashRes, remRes, finRes, invRes, expRes] = await Promise.allSettled([
        workOrderService.getDashboardStats(),
        reminderService.getAll(),
        financeService.getStats({ startDate: '2000-01-01', endDate: endOfRange }),
        inventoryService.getAllItems(branchScope ? { branchId: branchScope } : undefined),
        expenseService.getSummary(branchScope ? { branchId: branchScope } : undefined),
      ]);

      setNavCounts((prev) => {
        const next = { ...prev };
        if (dashRes.status === 'fulfilled' && dashRes.value?.woStatusSummary) {
          const summary = dashRes.value.woStatusSummary as Record<string, number>;
          next.workOrders = Object.values(summary).reduce((sum, val) => sum + Number(val || 0), 0);
        }
        if (remRes.status === 'fulfilled' && Array.isArray(remRes.value)) {
          next.reminders = remRes.value.length;
        }
        if (finRes.status === 'fulfilled' && finRes.value?.summary) {
          next.financeCollected = Number(finRes.value.summary.totalPaidAmount ?? 0);
        }
        if (invRes.status === 'fulfilled' && Array.isArray(invRes.value)) {
          next.inventory = invRes.value.length;
        }
        if (expRes.status === 'fulfilled' && expRes.value) {
          next.expenses = Number(expRes.value.totalAmount ?? 0);
        }
        return next;
      });
    } else if (user.role === 'TECHNICIAN') {
      try {
        const stats = await technicianPortalService.getDashboardStats();
        setNavCounts((prev) => ({
          ...prev,
          techOrders: (stats.pendingCount || 0) + (stats.activeCount || 0) + (stats.pausedCount || 0),
        }));
      } catch {
        // Silently fail — non-critical
      }
    }
  }, [user, getTodayKey]);

  const { socket, isConnected } = useSocket();

  useEffect(() => {
    fetchNotifications();
    fetchNavCounts();

    if (!socket) return;

    // Listen for notification updates in real time
    const handleNotificationCreated = (newNotif: NotificationItem) => {
      setNotifications((prev) => {
        // Prevent duplicate append if re-broadcasted
        if (prev.some((n) => n.id === newNotif.id)) return prev;
        return [newNotif, ...prev].slice(0, 50);
      });
      setUnreadCount((prev) => prev + 1);
      playNotificationSound();
      fetchNavCounts();
    };

    const handleWorkOrderSync = () => {
      fetchNavCounts();
    };

    socket.on('notification_created', handleNotificationCreated);
    socket.on('work_order_created', handleWorkOrderSync);
    socket.on('work_order_updated', handleWorkOrderSync);

    return () => {
      socket.off('notification_created', handleNotificationCreated);
      socket.off('work_order_created', handleWorkOrderSync);
      socket.off('work_order_updated', handleWorkOrderSync);
    };
  }, [socket, fetchNotifications, fetchNavCounts]);

  // Refetch when socket connection is established or restored
  useEffect(() => {
    if (isConnected) {
      fetchNotifications();
      fetchNavCounts();
    }
  }, [isConnected, fetchNotifications, fetchNavCounts]);

  // Refresh badge counts on route navigation (keeps reminder/work-order badges current after inline updates)
  useEffect(() => {
    fetchNavCounts();
  }, [location.pathname, fetchNavCounts]);

  const handleMarkAllRead = async () => {
    try {
      await notificationService.markAllRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // Silently fail
    }
  };

  const handleMarkRead = async (id: string) => {
    try {
      await notificationService.markRead(id);
      setNotifications((prev) => prev.map((n) => n.id === id ? { ...n, isRead: true } : n));
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      // Silently fail
    }
  };

  const handleDeleteNotification = async (id: string) => {
    try {
      await notificationService.delete(id);
      const notifToDelete = notifications.find((n) => n.id === id);
      if (notifToDelete && !notifToDelete.isRead) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    } catch {
      // Silently fail
    }
  };

  const handleDeleteAllRead = async () => {
    try {
      await notificationService.deleteAllRead();
      setNotifications((prev) => prev.filter((n) => !n.isRead));
      toast.success(t('notifications.deleteReadSuccess'));
    } catch {
      // Silently fail
    }
  };

  const handleViewNotification = (n: NotificationItem) => {
    if (!n.isRead) {
      handleMarkRead(n.id);
    }
    setNotifOpen(false);
    if (n.referenceId) {
      if (user?.role === 'TECHNICIAN') {
        navigate(`/tech/work-orders?selectWo=${n.referenceId}`);
      } else {
        navigate(`/work-orders?selectWo=${n.referenceId}`);
      }
    }
  };

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close notification dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const formatCompactAmount = (amount: number | null): string | null => {
    if (amount === null || amount <= 0) return null;
    const currency = user?.currency || 'MXN';
    const symbol = currency === 'EUR' ? '€' : '$';
    if (amount >= 999_500) {
      const m = Number((amount / 1_000_000).toFixed(1));
      if (m >= 10) {
        return `${symbol}${Math.round(amount / 1_000_000)}M`;
      }
      return `${symbol}${String(m).replace(/\.0$/, '')}M`;
    }
    if (amount >= 999.5) {
      const k = Number((amount / 1_000).toFixed(1));
      if (k >= 10) {
        return `${symbol}${Math.round(amount / 1_000)}k`;
      }
      return `${symbol}${String(k).replace(/\.0$/, '')}k`;
    }
    return `${symbol}${Math.round(amount)}`;
  };

  const financeBadgeLabel = formatCompactAmount(navCounts.financeCollected);
  const expensesBadgeLabel = formatCompactAmount(navCounts.expenses);
  const brandTitle = user?.role === 'SUPER_ADMIN' ? 'CRIMA' : (user?.tenantName || 'CRIMA');
  const brandSubtitle =
    user?.role === 'SUPER_ADMIN'
      ? t('sidebar.platformAdmin', { defaultValue: 'Platform Core' })
      : t('sidebar.dentalLabCore', { defaultValue: 'Dental Lab Core' });
  const activeBranchDisplay =
    user?.branchName ||
    (user?.role === 'OWNER'
      ? t('common.allBranches', { defaultValue: 'All Branches' })
      : user?.tenantName || 'Main Lab');

  return (
    <div className={`dashboard-layout ${isCollapsed ? 'layout--collapsed' : ''}`}>
      {/* Sidebar */}
      <aside className={`sidebar ${sidebarOpen ? 'sidebar--open' : ''}`}>
        <div className="sidebar__header">
          <div className="sidebar__brand">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={brandTitle}
                className="sidebar__brand-logo"
              />
            ) : (
              <div className="sidebar__brand-icon" aria-hidden="true">
                <ToothIcon size={18} strokeWidth={2.2} />
              </div>
            )}
            {!isCollapsed && (
              <div className="sidebar__brand-text">
                <span className="sidebar__brand-title">{brandTitle}</span>
                <span className="sidebar__brand-subtitle">{brandSubtitle}</span>
              </div>
            )}
          </div>
          <button
            type="button"
            className="sidebar__toggle"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>
          <button
            type="button"
            className="sidebar__close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={20} />
          </button>
        </div>

        {/* Active Branch Scope Card */}
        {!isCollapsed && user && user.role !== 'SUPER_ADMIN' && (
          user.role === 'OWNER' ? (
            <NavLink
              to="/branches"
              className="sidebar__branch-card sidebar__branch-card--clickable"
              onClick={() => setSidebarOpen(false)}
            >
              <div className="sidebar__branch-icon">
                <Building2 size={14} />
              </div>
              <div className="sidebar__branch-info">
                <span className="sidebar__branch-label">
                  {t('sidebar.activeBranch', { defaultValue: 'Active Branch' })}
                </span>
                <span className="sidebar__branch-name">{activeBranchDisplay}</span>
              </div>
              <ChevronsUpDown size={13} className="sidebar__branch-chevron" />
            </NavLink>
          ) : (
            <div className="sidebar__branch-card">
              <div className="sidebar__branch-icon">
                <Building2 size={14} />
              </div>
              <div className="sidebar__branch-info">
                <span className="sidebar__branch-label">
                  {t('sidebar.activeBranch', { defaultValue: 'Active Branch' })}
                </span>
                <span className="sidebar__branch-name">{activeBranchDisplay}</span>
              </div>
            </div>
          )
        )}

        <nav className="sidebar__nav">
          {/* Operations Section Header */}
          {(user?.role === 'OWNER' || user?.role === 'ADMIN' || user?.role === 'TECHNICIAN' || user?.role === 'DELIVERY' || user?.role === 'SUPER_ADMIN') && (
            <div className="sidebar__section-label sidebar__section-label--first">
              {t('sidebar.operations', { defaultValue: 'Operations' })}
            </div>
          )}

          {/* Dashboard menu item visible to SUPER_ADMIN, OWNER, ADMIN, and TECHNICIAN */}
          {(user?.role === 'SUPER_ADMIN' || user?.role === 'OWNER' || user?.role === 'ADMIN' || user?.role === 'TECHNICIAN') && (
            <NavLink
              to="/dashboard"
              end
              className={({ isActive }) =>
                `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
              }
              onClick={() => setSidebarOpen(false)}
              data-tooltip={t('navigation.dashboard')}
            >
              {({ isActive }) => (
                <>
                  <LayoutDashboard size={18} />
                  <span className="sidebar__link-text">{t('navigation.dashboard')}</span>
                  {isActive && <span className="sidebar__active-dot" aria-hidden="true" />}
                </>
              )}
            </NavLink>
          )}

          {/* OWNER & ADMIN navigation */}
          {(user?.role === 'OWNER' || user?.role === 'ADMIN') && (
            <>
              <NavLink
                to="/work-orders"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.workOrders')}
              >
                <ClipboardList size={18} />
                <span className="sidebar__link-text">{t('navigation.workOrders')}</span>
                {navCounts.workOrders !== null && navCounts.workOrders > 0 && (
                  <span className="sidebar__link-badge sidebar__link-badge--count">
                    {navCounts.workOrders}
                  </span>
                )}
              </NavLink>

              <NavLink
                to="/reminders"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.reminders')}
              >
                <Bell size={18} />
                <span className="sidebar__link-text">{t('navigation.reminders')}</span>
                {navCounts.reminders !== null && navCounts.reminders > 0 && (
                  <span className="sidebar__link-badge sidebar__link-badge--danger">
                    {navCounts.reminders}
                  </span>
                )}
              </NavLink>

              <NavLink
                to="/finance"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.finance')}
              >
                <DollarSign size={18} />
                <span className="sidebar__link-text">{t('navigation.finance')}</span>
                {financeBadgeLabel && (
                  <span className="sidebar__link-badge sidebar__link-badge--amount">
                    {financeBadgeLabel}
                  </span>
                )}
              </NavLink>

              <NavLink
                to="/inventory"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.inventory')}
              >
                <Package size={18} />
                <span className="sidebar__link-text">{t('navigation.inventory')}</span>
                {navCounts.inventory !== null && navCounts.inventory > 0 && (
                  <span className="sidebar__link-badge sidebar__link-badge--count">
                    {navCounts.inventory}
                  </span>
                )}
              </NavLink>

              <NavLink
                to="/expenses"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.expenses')}
              >
                <Receipt size={18} />
                <span className="sidebar__link-text">{t('navigation.expenses')}</span>
                {expensesBadgeLabel && (
                  <span className="sidebar__link-badge sidebar__link-badge--expense">
                    {expensesBadgeLabel}
                  </span>
                )}
              </NavLink>

              <NavLink
                to="/clinics"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.connectedClinics')}
              >
                <Building2 size={18} />
                <span className="sidebar__link-text">{t('navigation.connectedClinics')}</span>
              </NavLink>

              <NavLink
                to="/odontogram-settings"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.odontogramSettings', { defaultValue: 'Odontogram Settings' })}
              >
                <ToothIcon size={18} />
                <span className="sidebar__link-text">
                  {t('sidebar.odontogram', { defaultValue: 'Odontogram' })}
                </span>
              </NavLink>

              {/* System Config Section Header */}
              <div className="sidebar__section-label">
                {t('sidebar.systemConfig', { defaultValue: 'System Config' })}
              </div>

              {/* Users expandable group */}
              <div className="sidebar__submenu-container">
                <div
                  ref={usersTriggerRef}
                  className={`sidebar__link sidebar__settings-toggle ${isUsersRoute ? 'sidebar__link--active-parent' : ''} ${activeFlyout === 'users' && isCollapsed ? 'sidebar__link--flyout-open' : ''}`}
                  onClick={handleUsersClick}
                  onMouseEnter={() => openCollapsedFlyout('users')}
                  onMouseLeave={scheduleCloseCollapsedFlyout}
                  style={{ cursor: 'pointer', position: 'relative' }}
                  data-tooltip={isCollapsed && activeFlyout !== 'users' ? t('navigation.users') : undefined}
                >
                  <Users size={18} />
                  {!isCollapsed && <span className="sidebar__link-text">{t('navigation.users')}</span>}
                  {!isCollapsed && (
                    <span className={`sidebar__arrow-indicator ${usersExpanded ? 'sidebar__arrow-indicator--open' : ''}`}>
                      <ChevronRight size={15} strokeWidth={2} />
                    </span>
                  )}
                  {isCollapsed && (
                    <span className={`sidebar__arrow-indicator-collapsed ${activeFlyout === 'users' ? 'sidebar__arrow-indicator-collapsed--open' : ''}`} aria-hidden="true">
                      <ChevronRight size={11} strokeWidth={2.5} />
                    </span>
                  )}
                </div>

                {!isCollapsed && usersExpanded && (
                  <div className="sidebar__submenu">
                    {user?.role === 'OWNER' && (
                      <NavLink
                        to="/admins"
                        className={({ isActive }) =>
                          `sidebar__submenu-link ${isActive ? 'sidebar__submenu-link--active' : ''}`
                        }
                        onClick={() => setSidebarOpen(false)}
                      >
                        <User size={15} />
                        <span>{t('navigation.labAdmins')}</span>
                      </NavLink>
                    )}
                    <NavLink
                      to="/technicians"
                      className={({ isActive }) =>
                        `sidebar__submenu-link ${isActive ? 'sidebar__submenu-link--active' : ''}`
                      }
                      onClick={() => setSidebarOpen(false)}
                    >
                      <User size={15} />
                      <span>{t('navigation.technicians')}</span>
                    </NavLink>
                  </div>
                )}
              </div>

              <NavLink
                to="/doctors"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.doctors')}
              >
                <Stethoscope size={18} />
                <span className="sidebar__link-text">{t('navigation.doctors')}</span>
              </NavLink>

              <NavLink
                to="/prosthesis-types"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.prosthesisTypes')}
              >
                <Sparkles size={18} />
                <span className="sidebar__link-text">{t('navigation.prosthesisTypes')}</span>
              </NavLink>

              <NavLink
                to="/processes"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.processes')}
              >
                <GitMerge size={18} />
                <span className="sidebar__link-text">{t('navigation.processes')}</span>
              </NavLink>

              <NavLink
                to="/process-areas"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.processAreas')}
              >
                <Layers size={18} />
                <span className="sidebar__link-text">{t('navigation.processAreas')}</span>
              </NavLink>

              {user?.role === 'OWNER' && (
                <NavLink
                  to="/branches"
                  className={({ isActive }) =>
                    `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                  }
                  onClick={() => setSidebarOpen(false)}
                  data-tooltip={t('navigation.branches')}
                >
                  <GitBranch size={18} />
                  <span className="sidebar__link-text">{t('navigation.branches')}</span>
                </NavLink>
              )}

              {/* Settings Submenu */}
              <div className="sidebar__submenu-container">
                <div
                  ref={settingsTriggerRef}
                  className={`sidebar__link sidebar__settings-toggle ${isSettingsRoute ? 'sidebar__link--active-parent' : ''} ${activeFlyout === 'settings' && isCollapsed ? 'sidebar__link--flyout-open' : ''}`}
                  onClick={handleSettingsClick}
                  onMouseEnter={() => openCollapsedFlyout('settings')}
                  onMouseLeave={scheduleCloseCollapsedFlyout}
                  style={{ cursor: 'pointer', position: 'relative' }}
                  data-tooltip={isCollapsed && activeFlyout !== 'settings' ? t('navigation.settings') : undefined}
                >
                  <SettingsIcon size={18} className="sidebar__settings-icon" />
                  {!isCollapsed && <span className="sidebar__link-text">{t('navigation.settings')}</span>}

                  {!isCollapsed && (
                    <span className={`sidebar__arrow-indicator ${settingsExpanded ? 'sidebar__arrow-indicator--open' : ''}`}>
                      <ChevronRight size={15} strokeWidth={2} />
                    </span>
                  )}

                  {isCollapsed && (
                    <span className={`sidebar__arrow-indicator-collapsed ${activeFlyout === 'settings' ? 'sidebar__arrow-indicator-collapsed--open' : ''}`} aria-hidden="true">
                      <ChevronRight size={11} strokeWidth={2.5} />
                    </span>
                  )}
                </div>

                {!isCollapsed && settingsExpanded && (
                  <div className="sidebar__submenu">
                    <NavLink
                      to="/settings/delivery"
                      className={({ isActive }) =>
                        `sidebar__submenu-link ${isActive ? 'sidebar__submenu-link--active' : ''}`
                      }
                      onClick={(e) => {
                        e.preventDefault();
                        toast(t('common.comingSoon', { defaultValue: 'Feature coming soon!' }));
                      }}
                    >
                      <Truck size={15} />
                      <span>{t('navigation.deliveryManagement')}</span>
                    </NavLink>

                    <NavLink
                      to="/settings/general"
                      className={({ isActive }) =>
                        `sidebar__submenu-link ${isActive ? 'sidebar__submenu-link--active' : ''}`
                      }
                      onClick={() => setSidebarOpen(false)}
                    >
                      <Sliders size={15} />
                      <span>{t('navigation.otherConfigurations')}</span>
                    </NavLink>

                    <NavLink
                      to="/settings/whatsapp-templates"
                      className={({ isActive }) =>
                        `sidebar__submenu-link ${isActive ? 'sidebar__submenu-link--active' : ''}`
                      }
                      onClick={() => setSidebarOpen(false)}
                    >
                      <MessageSquare size={15} />
                      <span>{t('navigation.whatsappTemplates')}</span>
                    </NavLink>

                    <NavLink
                      to="/settings/payment-methods"
                      className={({ isActive }) =>
                        `sidebar__submenu-link ${isActive ? 'sidebar__submenu-link--active' : ''}`
                      }
                      onClick={() => setSidebarOpen(false)}
                    >
                      <CreditCard size={15} />
                      <span>{t('navigation.paymentMethods', { defaultValue: 'Payment Methods' })}</span>
                    </NavLink>

                    {user?.role === 'ADMIN' && (
                      <NavLink
                        to="/api-keys"
                        className={({ isActive }) =>
                          `sidebar__submenu-link ${isActive ? 'sidebar__submenu-link--active' : ''}`
                        }
                        onClick={() => setSidebarOpen(false)}
                      >
                        <Key size={15} />
                        <span>{t('navigation.apiKeys')}</span>
                      </NavLink>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {user?.role === 'TECHNICIAN' && (
            <>
              <NavLink
                to="/tech/work-orders"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.myWorkOrders')}
              >
                <ClipboardList size={18} />
                <span className="sidebar__link-text">{t('navigation.myWorkOrders')}</span>
                {navCounts.techOrders !== null && navCounts.techOrders > 0 && (
                  <span className="sidebar__link-badge sidebar__link-badge--count">
                    {navCounts.techOrders}
                  </span>
                )}
              </NavLink>
              <NavLink
                to="/tech/requested-work-orders"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.requestedWorkOrders')}
              >
                <PlusCircle size={18} />
                <span className="sidebar__link-text">{t('navigation.requestedWorkOrders')}</span>
              </NavLink>
            </>
          )}

          {user?.role === 'DELIVERY' && (
            <NavLink
              to="/work-orders"
              className={({ isActive }) =>
                `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
              }
              onClick={() => setSidebarOpen(false)}
              data-tooltip={t('navigation.workOrders')}
            >
              <ClipboardList size={18} />
              <span className="sidebar__link-text">{t('navigation.workOrders')}</span>
            </NavLink>
          )}

          {user?.role === 'SUPER_ADMIN' && (
            <>
              <NavLink
                to="/tenants"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.tenants')}
              >
                <Building2 size={18} />
                <span className="sidebar__link-text">{t('navigation.tenants')}</span>
              </NavLink>
              <NavLink
                to="/interest-requests"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.interestRequests', { defaultValue: 'Interest Requests' })}
              >
                <Heart size={18} />
                <span className="sidebar__link-text">
                  {t('navigation.interestRequests', { defaultValue: 'Interest Requests' })}
                </span>
              </NavLink>
              <NavLink
                to="/tenant-onboarding"
                className={({ isActive }) =>
                  `sidebar__link ${isActive ? 'sidebar__link--active' : ''}`
                }
                onClick={() => setSidebarOpen(false)}
                data-tooltip={t('navigation.onboardingTenants', { defaultValue: 'Onboarding Tenants' })}
              >
                <Rocket size={18} />
                <span className="sidebar__link-text">
                  {t('navigation.onboardingTenants', { defaultValue: 'Onboarding Tenants' })}
                </span>
              </NavLink>
            </>
          )}
        </nav>

        <div className="sidebar__footer">
          <div
            className="sidebar__sync-card"
            data-tooltip={isCollapsed ? `${t('sidebar.cloudSync', { defaultValue: 'Cloud Sync' })}: ${isConnected ? t('sidebar.syncLive', { defaultValue: 'Live' }) : t('sidebar.syncOffline', { defaultValue: 'Offline' })}` : undefined}
          >
            <div className="sidebar__sync-left">
              <span
                className={`sidebar__cloud-sync-dot ${!isConnected ? 'sidebar__cloud-sync-dot--disconnected' : ''}`}
              />
              <span className="sidebar__sync-label">
                {t('sidebar.cloudSync', { defaultValue: 'Cloud Sync' })}
              </span>
            </div>
            <span
              className={`sidebar__sync-badge ${!isConnected ? 'sidebar__sync-badge--disconnected' : ''}`}
            >
              {isConnected
                ? t('sidebar.syncLive', { defaultValue: 'Live' })
                : t('sidebar.syncOffline', { defaultValue: 'Offline' })}
            </span>
          </div>

          <button
            className="sidebar__logout-btn-full"
            onClick={handleLogout}
            aria-label={t('common.logout')}
            data-tooltip={t('common.logout')}
          >
            <LogOut size={16} />
            <span>{t('common.logout')}</span>
          </button>
        </div>
      </aside>

      {/* Collapsed Sidebar Flyout Menu (Users or Settings) */}
      {isCollapsed && activeFlyout && createPortal(
        <div
          ref={flyoutRef}
          className="sidebar__flyout-menu"
          style={{
            top: `${flyoutPosition.top}px`,
            left: `${flyoutPosition.left}px`,
          }}
          onMouseEnter={cancelCloseCollapsedFlyout}
          onMouseLeave={scheduleCloseCollapsedFlyout}
        >
          <div className="sidebar__flyout-header">
            {activeFlyout === 'users' ? <Users size={16} /> : <SettingsIcon size={16} />}
            <span>{activeFlyout === 'users' ? t('navigation.users') : t('navigation.settings')}</span>
          </div>

          <div className="sidebar__flyout-content">
            {activeFlyout === 'users' && (
              <>
                {user?.role === 'OWNER' && (
                  <NavLink
                    to="/admins"
                    className={({ isActive }) =>
                      `sidebar__flyout-link ${isActive ? 'sidebar__flyout-link--active' : ''}`
                    }
                    onClick={() => {
                      setActiveFlyout(null);
                      setSidebarOpen(false);
                    }}
                  >
                    <User size={16} />
                    <span>{t('navigation.labAdmins')}</span>
                  </NavLink>
                )}
                <NavLink
                  to="/technicians"
                  className={({ isActive }) =>
                    `sidebar__flyout-link ${isActive ? 'sidebar__flyout-link--active' : ''}`
                  }
                  onClick={() => {
                    setActiveFlyout(null);
                    setSidebarOpen(false);
                  }}
                >
                  <User size={16} />
                  <span>{t('navigation.technicians')}</span>
                </NavLink>
              </>
            )}

            {activeFlyout === 'settings' && (
              <>
                <NavLink
                  to="/settings/delivery"
                  className={({ isActive }) =>
                    `sidebar__flyout-link ${isActive ? 'sidebar__flyout-link--active' : ''}`
                  }
                  onClick={(e) => {
                    e.preventDefault();
                    toast(t('common.comingSoon', { defaultValue: 'Feature coming soon!' }));
                  }}
                >
                  <Truck size={16} />
                  <span>{t('navigation.deliveryManagement')}</span>
                </NavLink>

                <NavLink
                  to="/settings/general"
                  className={({ isActive }) =>
                    `sidebar__flyout-link ${isActive ? 'sidebar__flyout-link--active' : ''}`
                  }
                  onClick={() => {
                    setActiveFlyout(null);
                    setSidebarOpen(false);
                  }}
                >
                  <Sliders size={16} />
                  <span>{t('navigation.otherConfigurations')}</span>
                </NavLink>

                {(user?.role === 'OWNER' || user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN') && (
                  <NavLink
                    to="/settings/whatsapp-templates"
                    className={({ isActive }) =>
                      `sidebar__flyout-link ${isActive ? 'sidebar__flyout-link--active' : ''}`
                    }
                    onClick={() => {
                      setActiveFlyout(null);
                      setSidebarOpen(false);
                    }}
                  >
                    <MessageSquare size={16} />
                    <span>{t('navigation.whatsappTemplates')}</span>
                  </NavLink>
                )}

                {(user?.role === 'OWNER' || user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN') && (
                  <NavLink
                    to="/settings/payment-methods"
                    className={({ isActive }) =>
                      `sidebar__flyout-link ${isActive ? 'sidebar__flyout-link--active' : ''}`
                    }
                    onClick={() => {
                      setActiveFlyout(null);
                      setSidebarOpen(false);
                    }}
                  >
                    <CreditCard size={16} />
                    <span>{t('navigation.paymentMethods', { defaultValue: 'Payment Methods' })}</span>
                  </NavLink>
                )}

                {user?.role === 'ADMIN' && (
                  <NavLink
                    to="/api-keys"
                    className={({ isActive }) =>
                      `sidebar__flyout-link ${isActive ? 'sidebar__flyout-link--active' : ''}`
                    }
                    onClick={() => {
                      setActiveFlyout(null);
                      setSidebarOpen(false);
                    }}
                  >
                    <Key size={16} />
                    <span>{t('navigation.apiKeys')}</span>
                  </NavLink>
                )}
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Overlay for mobile */}
      {sidebarOpen && (
        <div
          className="sidebar-overlay"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Main Content */}
      <div className="dashboard-main">
        <div className="topbar-shell">
          <header className="topbar">
            <div className="topbar__left">
              <button
                type="button"
                className="topbar__menu-btn"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open menu"
              >
                <Menu size={20} />
              </button>

              <div
                className="topbar__clock"
                title={`${t('generalSettings.timezone', { defaultValue: 'Timezone' })}: ${timezone}`}
              >
                <span
                  className={`topbar__clock-dot ${isConnected ? 'topbar__clock-dot--live' : ''}`}
                  aria-hidden="true"
                />
                <span className="topbar__clock-date">
                  {formatDate(currentDateTime, {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
                <span className="topbar__clock-divider" aria-hidden="true" />
                <span className="topbar__clock-time">
                  {formatTime(currentDateTime, {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </div>
            </div>

            <div className="topbar__spacer" />

            <div className="topbar__actions">
              <LanguageSwitcher />

              <button
                type="button"
                onClick={toggleTheme}
                className="topbar__action-btn"
                aria-label="Toggle theme"
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              >
                {theme === 'dark' ? <Sun size={17} strokeWidth={1.75} /> : <Moon size={17} strokeWidth={1.75} />}
              </button>

              <div ref={notifRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="topbar__action-btn"
                  aria-label={t('notifications.title')}
                  onClick={() => setNotifOpen(!notifOpen)}
                >
                  <Bell size={17} strokeWidth={1.75} />
                  {unreadCount > 0 && (
                    <span className="notif-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>
                  )}
                </button>

              {notifOpen && (
                <div className="notif-dropdown">
                  <div className="notif-dropdown__header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="notif-dropdown__title">{t('notifications.title')}</span>
                      <button
                        className={`notif-sound-btn ${!soundEnabled ? 'notif-sound-btn--muted' : ''}`}
                        onClick={handleToggleSound}
                        title={soundEnabled ? t('notifications.soundOn') : t('notifications.soundOff')}
                        aria-label={t('notifications.toggleSound')}
                      >
                        {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                      </button>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {unreadCount > 0 && (
                        <button className="notif-dropdown__mark-all" onClick={handleMarkAllRead}>
                          <Check size={12} />
                          {t('notifications.markAllRead')}
                        </button>
                      )}
                      {notifications.some((n) => n.isRead) && (
                        <button
                          className="notif-dropdown__mark-all"
                          onClick={handleDeleteAllRead}
                          style={{ color: 'var(--danger, #EF4444)' }}
                          title={t('notifications.deleteAllRead')}
                        >
                          <Trash2 size={12} />
                          {t('notifications.deleteAllRead')}
                        </button>
                      )}
                    </div>
                  </div>
                  {isPushSupported && (
                    <>
                      {!isPushSubscribed ? (
                        <div className="push-banner">
                          <span className="push-banner__text">
                            {t('notifications.enableDesktopPush')}
                          </span>
                          <button
                            className="push-banner__btn"
                            onClick={handleEnablePush}
                            disabled={pushLoading}
                          >
                            {pushLoading ? t('notifications.enabling') : t('notifications.enableNotifications')}
                          </button>
                        </div>
                      ) : (
                        <div className="push-status-bar">
                          <span>{t('notifications.pushActive')}</span>
                          <button
                            className="push-status-bar__toggle"
                            onClick={handleDisablePush}
                            disabled={pushLoading}
                          >
                            {t('common.disable')}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  <div className="notif-dropdown__list">
                    {notifications.length === 0 ? (
                      <div className="notif-dropdown__empty">
                        <Bell size={20} style={{ opacity: 0.3 }} />
                        <span>{t('notifications.noNotifications')}</span>
                      </div>
                    ) : (
                      notifications.slice(0, 20).map((n) => (
                        <div
                          key={n.id}
                          className={`notif-dropdown__item ${!n.isRead ? 'notif-dropdown__item--unread' : ''}`}
                          style={{ position: 'relative', paddingRight: '4.5rem', cursor: n.referenceId ? 'pointer' : 'default' }}
                          onClick={() => {
                            if (n.referenceId) {
                              handleViewNotification(n);
                            } else if (!n.isRead) {
                              handleMarkRead(n.id);
                            }
                          }}
                        >
                          <div className="notif-dropdown__item-title">{n.title}</div>
                          <div className="notif-dropdown__item-msg">{n.message}</div>
                          <div className="notif-dropdown__item-time">
                            {formatDateTime(n.createdAt, i18n.language, user?.timezone, {
                              day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                            })}
                          </div>
                          <div
                            style={{
                              position: 'absolute',
                              right: '8px',
                              top: '50%',
                              transform: 'translateY(-50%)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            {n.referenceId && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleViewNotification(n);
                                }}
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  padding: '4px',
                                  borderRadius: '4px',
                                  opacity: 0.7,
                                  transition: 'opacity 0.2s',
                                  color: 'var(--primary)',
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; }}
                                onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.7'; }}
                                title={t('notifications.viewDetails')}
                              >
                                <Eye size={14} />
                              </button>
                            )}
                            {n.isRead && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteNotification(n.id);
                                }}
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  padding: '4px',
                                  borderRadius: '4px',
                                  opacity: 0.6,
                                  transition: 'opacity 0.2s',
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; }}
                                onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.6'; }}
                                title={t('notifications.deleteNotification')}
                              >
                                <Trash2 size={13} style={{ color: '#EF4444' }} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <span className="topbar__divider" aria-hidden="true" />

          <div className="topbar__user" ref={dropdownRef}>
            <button
              type="button"
              className="topbar__user-btn"
              onClick={() => setDropdownOpen(!dropdownOpen)}
            >
              <div className="topbar__user-info">
                <span className="topbar__user-name">
                  {user?.firstName} {user?.lastName}
                </span>
                <span className="topbar__user-role">
                  {t(`enums.userRole.${user?.role ?? ''}`)}
                </span>
              </div>
              <div className="topbar__avatar-wrap">
                <div className="topbar__avatar">
                  {user?.firstName?.[0]}
                  {user?.lastName?.[0]}
                </div>
                <span className="topbar__avatar-status" aria-hidden="true" />
              </div>
                <ChevronDown size={13} className={`topbar__chevron ${dropdownOpen ? 'topbar__chevron--open' : ''}`} />
              </button>

              {dropdownOpen && (
                <div className="topbar__dropdown">
                  <button
                    type="button"
                    className="topbar__dropdown-item"
                    onClick={() => { setDropdownOpen(false); }}
                  >
                    <User size={16} />
                    <span>{t('common.profile')}</span>
                  </button>
                  <div className="topbar__dropdown-divider" />
                  <button
                    type="button"
                    className="topbar__dropdown-item topbar__dropdown-item--danger"
                    onClick={handleLogout}
                  >
                    <LogOut size={16} />
                    <span>{t('common.logout')}</span>
                  </button>
                </div>
              )}
            </div>
          </header>
        </div>

        <main className="dashboard-content">
          <Outlet />
        </main>
        <ChatWidget />
      </div>
    </div>
  );
}
