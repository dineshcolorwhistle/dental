import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  TrendingUp,
  Coins,
  AlertCircle,
  Building2,
  Search,
  Percent,
  X,
  Users,
  Check,
  CheckCircle2,
  CreditCard,
  FileText,
  Loader2,
  ListFilter,
  Filter,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { financeService, branchService, workOrderService, doctorService } from '../services';
import type {
  FinanceStats,
  PendingPaymentWorkOrder,
  DoctorBalanceItem,
  DoctorBalanceWorkOrder,
  DoctorGroupListItem,
} from '../services';
import { useAuth, useSocket } from '../context';
import { DateRangePicker, Pagination, SearchableSelect } from '../components';
import { useAppDate } from '../hooks';

interface PaymentHistoryItem {
  amount: number;
  notes?: string;
  date: string;
}

interface BranchItem {
  id: string;
  name: string;
  code: string;
}

interface DoctorListMemberDetail {
  memberId: string;
  doctorId: string;
  doctorName: string;
  clinicName: string | null;
  phone: string | null;
  email: string | null;
  totalOrders: number;
  totalQuoted: number;
  totalPaid: number;
  pendingBalance: number;
  completedOutstanding: number;
  rawBalanceItem: DoctorBalanceItem | null;
}

interface DoctorListBreakdownItem {
  id: string;
  name: string;
  description?: string | null;
  branchName: string;
  branchCode: string | null;
  membersCount: number;
  memberDetails: DoctorListMemberDetail[];
  totalOrders: number;
  totalQuoted: number;
  totalPaid: number;
  totalOutstanding: number;
  totalCompletedOutstanding: number;
  pendingDoctorsCount: number;
}

const parseNotesAndPayments = (
  notesString: string | null | undefined,
): { userNotes: string; payments: PaymentHistoryItem[] } => {
  if (!notesString) return { userNotes: '', payments: [] };
  const startTag = '<!-- PAYMENTS_START -->';
  const endTag = '<!-- PAYMENTS_END -->';
  const startIndex = notesString.indexOf(startTag);
  const endIndex = notesString.indexOf(endTag);
  if (startIndex !== -1 && endIndex !== -1) {
    const userNotes = notesString.substring(0, startIndex).trim();
    const jsonStr = notesString.substring(startIndex + startTag.length, endIndex).trim();
    try {
      const payments = JSON.parse(jsonStr);
      return { userNotes, payments: Array.isArray(payments) ? payments : [] };
    } catch {
      return { userNotes, payments: [] };
    }
  }
  return { userNotes: notesString.trim(), payments: [] };
};

const stringifyNotesAndPayments = (userNotes: string, payments: PaymentHistoryItem[]): string => {
  const cleanedNotes = userNotes.trim();
  if (payments.length === 0) return cleanedNotes;
  return `${cleanedNotes}\n\n<!-- PAYMENTS_START -->${JSON.stringify(payments)}<!-- PAYMENTS_END -->`;
};

const getInitials = (name: string): string => {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

const formatAxisCurrency = (val: number): string => {
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `$${Math.round(val / 1_000)}k`;
  return `$${Math.round(val)}`;
};

const WO_STATUS_BADGE_MAP: Record<string, { color: string; bg: string; dot: string }> = {
  CREATED: { color: 'var(--text-secondary)', bg: 'rgba(148, 163, 184, 0.14)', dot: '#64748B' },
  ASSIGNED: { color: 'var(--primary-text)', bg: 'var(--primary-light)', dot: '#2563EB' },
  IN_PROGRESS: { color: 'var(--warning-text)', bg: 'var(--warning-bg)', dot: '#F59E0B' },
  INTERNAL_VERIFICATION: { color: 'var(--warning-text)', bg: 'var(--warning-bg)', dot: '#F59E0B' },
  EXTERNAL_VERIFICATION: { color: 'var(--info-text)', bg: 'var(--info-bg)', dot: '#8B5CF6' },
  COMPLETED: { color: 'var(--success-text)', bg: 'var(--success-bg)', dot: '#10B981' },
  FAILED: { color: 'var(--danger-text)', bg: 'var(--danger-bg)', dot: '#EF4444' },
  CANCELLED: { color: 'var(--text-muted)', bg: 'rgba(148, 163, 184, 0.14)', dot: '#94A3B8' },
};

export function FinancePage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { socket, isConnected } = useSocket();
  const { formatDate: appFormatDate, formatCurrency, getTodayKey } = useAppDate();

  // Active Tab: Overview | Doctor Balances | Doctor Lists
  const [activeFinanceTab, setActiveFinanceTab] = useState<'OVERVIEW' | 'DOCTOR_BALANCES' | 'DOCTOR_LISTS'>('OVERVIEW');

  // Filter State
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [startDateFilter, setStartDateFilter] = useState<string>('2000-01-01');
  const [endDateFilter, setEndDateFilter] = useState<string>(() => getTodayKey());
  const [datePreset, setDatePreset] = useState<string>('allTime');
  const [trendWindow, setTrendWindow] = useState<'3M' | '6M' | '1Y'>('6M');

  // Finance Stats
  const [stats, setStats] = useState<FinanceStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);

  // Pending Payments Tracker
  const [pendingWOs, setPendingWOs] = useState<PendingPaymentWorkOrder[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [pendingPage, setPendingPage] = useState(1);
  const [pendingLimit] = useState(10);
  const [pendingSearch, setPendingSearch] = useState('');
  const [pendingStatusFilter, setPendingStatusFilter] = useState<string>('ALL');
  const [pendingLoading, setPendingLoading] = useState(false);

  // Doctor Balances Tab
  const [doctorBalances, setDoctorBalances] = useState<DoctorBalanceItem[]>([]);
  const [doctorBalancesSummary, setDoctorBalancesSummary] = useState<{
    totalOutstanding: number;
    totalQuoted: number;
    totalPaid: number;
    totalCompletedOutstanding: number;
    totalDoctorsWithPending: number;
    totalDoctors: number;
  } | null>(null);
  const [doctorBalancesLoading, setDoctorBalancesLoading] = useState(false);
  const [doctorBalancesSearch, setDoctorBalancesSearch] = useState('');
  const [onlyWithPendingFilter, setOnlyWithPendingFilter] = useState(false);
  const [docBalancesPage, setDocBalancesPage] = useState(0);
  const DOC_BALANCES_PAGE_SIZE = 10;

  // Doctor Lists Tab
  const [doctorLists, setDoctorLists] = useState<DoctorGroupListItem[]>([]);
  const [doctorListsLoading, setDoctorListsLoading] = useState(false);
  const [doctorListsSearch, setDoctorListsSearch] = useState('');
  const [doctorListsPage, setDoctorListsPage] = useState(0);
  const [selectedDoctorListBreakdown, setSelectedDoctorListBreakdown] = useState<DoctorListBreakdownItem | null>(null);
  const DOCTOR_LISTS_PAGE_SIZE = 10;

  // Doctor Statement Modal
  const [selectedDoctorStatement, setSelectedDoctorStatement] = useState<DoctorBalanceItem | null>(null);
  const [statementTab, setStatementTab] = useState<'UNPAID' | 'ALL'>('UNPAID');
  const [statementProcessingId, setStatementProcessingId] = useState<string | null>(null);

  // UI Refs
  const [branchFilterOpen, setBranchFilterOpen] = useState(false);
  const [branchSearchQuery, setBranchSearchQuery] = useState('');
  const branchDropdownRef = useRef<HTMLDivElement>(null);
  const branchSearchInputRef = useRef<HTMLInputElement>(null);

  // Date Range ISO Calculations
  const dateRange = useMemo(() => {
    const [sYear, sMonth, sDay] = startDateFilter.split('-').map(Number);
    const start = new Date(sYear, sMonth - 1, sDay, 0, 0, 0, 0);

    const [eYear, eMonth, eDay] = endDateFilter.split('-').map(Number);
    const end = new Date(eYear, eMonth - 1, eDay, 23, 59, 59, 999);

    return { startDate: start.toISOString(), endDate: end.toISOString() };
  }, [startDateFilter, endDateFilter]);

  const branchIdsParam = useMemo(
    () => (selectedBranches.length > 0 ? selectedBranches.join(',') : 'ALL'),
    [selectedBranches],
  );

  // Load Branches (OWNER)
  useEffect(() => {
    if (user?.role !== 'OWNER') return;
    branchService
      .getAll()
      .then((data) => {
        setBranches(data.map((b) => ({ id: b.id, name: b.name, code: b.code })));
      })
      .catch((err) => {
        console.error('Failed to load branches', err);
        toast.error(t('branches.failedLoad', { defaultValue: 'Failed to load branches' }));
      });
  }, [user?.role, t]);

  // Close branch dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (branchDropdownRef.current && !branchDropdownRef.current.contains(event.target as Node)) {
        setBranchFilterOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Reset & focus search when branch popover opens
  useEffect(() => {
    if (branchFilterOpen) {
      setBranchSearchQuery('');
      const rafId = requestAnimationFrame(() => {
        branchSearchInputRef.current?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(rafId);
    }
  }, [branchFilterOpen]);

  const filteredBranchesForPopover = useMemo(() => {
    const q = branchSearchQuery.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter(
      (b) => b.name.toLowerCase().includes(q) || (b.code && b.code.toLowerCase().includes(q)),
    );
  }, [branches, branchSearchQuery]);

  // API Fetchers
  const fetchData = useCallback(async () => {
    setStatsLoading(true);
    try {
      const statsData = await financeService.getStats({
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        branchIds: branchIdsParam,
      });
      setStats(statsData);
    } catch (err) {
      console.error('Failed to fetch financial statistics', err);
      toast.error(t('finance.failedLoadStats', { defaultValue: 'Failed to load financial statistics' }));
    } finally {
      setStatsLoading(false);
    }
  }, [dateRange, branchIdsParam, t]);

  const fetchPendingPayments = useCallback(async () => {
    setPendingLoading(true);
    try {
      const pendingData = await financeService.getPendingPayments({
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        branchIds: branchIdsParam,
        page: pendingPage,
        limit: pendingLimit,
        search: pendingSearch,
        status: pendingStatusFilter,
      });
      setPendingWOs(pendingData.data);
      setPendingTotal(pendingData.meta.total);
    } catch (err) {
      console.error('Failed to fetch pending payments', err);
      toast.error(t('finance.failedLoadPending', { defaultValue: 'Failed to load pending payments list' }));
    } finally {
      setPendingLoading(false);
    }
  }, [dateRange, branchIdsParam, pendingPage, pendingLimit, pendingSearch, pendingStatusFilter, t]);

  const fetchDoctorBalances = useCallback(async () => {
    setDoctorBalancesLoading(true);
    try {
      const res = await financeService.getDoctorBalances({
        branchIds: branchIdsParam,
        search: doctorBalancesSearch,
        onlyWithPending: onlyWithPendingFilter,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      });
      setDoctorBalances(res.data);
      setDoctorBalancesSummary(res.summary);
    } catch (err) {
      console.error('Failed to load doctor balances', err);
      toast.error(t('financePage.failedLoad', { defaultValue: 'Failed to load doctor balances' }));
    } finally {
      setDoctorBalancesLoading(false);
    }
  }, [dateRange, branchIdsParam, doctorBalancesSearch, onlyWithPendingFilter, t]);

  const fetchDoctorLists = useCallback(async () => {
    setDoctorListsLoading(true);
    try {
      const branchScope =
        selectedBranches.length === 1 && selectedBranches[0] !== 'ALL' ? selectedBranches[0] : undefined;
      const lists = await doctorService.getLists(branchScope);
      setDoctorLists(lists);
    } catch (err) {
      console.error('Failed to load doctor lists', err);
      toast.error(t('doctors.failedLoadLists', { defaultValue: 'Failed to load doctor lists' }));
    } finally {
      setDoctorListsLoading(false);
    }
  }, [selectedBranches, t]);

  useEffect(() => {
    setDocBalancesPage(0);
  }, [doctorBalancesSearch, onlyWithPendingFilter]);

  useEffect(() => {
    setDoctorListsPage(0);
  }, [doctorListsSearch]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    fetchPendingPayments();
  }, [fetchPendingPayments]);

  useEffect(() => {
    fetchDoctorBalances();
  }, [fetchDoctorBalances]);

  useEffect(() => {
    if (activeFinanceTab === 'DOCTOR_LISTS') {
      fetchDoctorLists();
    }
  }, [activeFinanceTab, fetchDoctorLists]);

  // Real-time Socket Refresh
  const refreshAllRef = useRef<() => void>(() => {});
  refreshAllRef.current = () => {
    fetchData();
    fetchPendingPayments();
    fetchDoctorBalances();
    if (activeFinanceTab === 'DOCTOR_LISTS') {
      fetchDoctorLists();
    }
  };

  useEffect(() => {
    if (!socket) return;
    const handleSync = () => refreshAllRef.current();
    socket.on('work_order_created', handleSync);
    socket.on('work_order_updated', handleSync);
    return () => {
      socket.off('work_order_created', handleSync);
      socket.off('work_order_updated', handleSync);
    };
  }, [socket]);

  // Doctor Balances Subtotal & Pagination
  const doctorBalancesSubtotal = useMemo(() => {
    return doctorBalances.reduce(
      (acc, doc) => ({
        totalOrders: acc.totalOrders + (doc.totalOrders || 0),
        totalQuoted: acc.totalQuoted + (doc.totalQuoted || 0),
        totalPaid: acc.totalPaid + (doc.totalPaid || 0),
        totalOutstanding: acc.totalOutstanding + (doc.pendingBalance || 0),
        totalCompletedOutstanding: acc.totalCompletedOutstanding + (doc.completedOutstanding || 0),
      }),
      { totalOrders: 0, totalQuoted: 0, totalPaid: 0, totalOutstanding: 0, totalCompletedOutstanding: 0 },
    );
  }, [doctorBalances]);

  const paginatedDoctorBalances = useMemo(() => {
    const start = docBalancesPage * DOC_BALANCES_PAGE_SIZE;
    return doctorBalances.slice(start, start + DOC_BALANCES_PAGE_SIZE);
  }, [doctorBalances, docBalancesPage]);

  // Doctor Lists Financial Aggregates
  const doctorListsWithFinances = useMemo<DoctorListBreakdownItem[]>(() => {
    const doctorMap = new Map<string, DoctorBalanceItem>();
    for (const doc of doctorBalances) {
      doctorMap.set(doc.doctorId, doc);
    }

    return doctorLists.map((list) => {
      let totalOrders = 0;
      let totalQuoted = 0;
      let totalPaid = 0;
      let totalOutstanding = 0;
      let totalCompletedOutstanding = 0;
      let pendingDoctorsCount = 0;

      const memberDetails: DoctorListMemberDetail[] = (list.members || []).map((m) => {
        const docBal = doctorMap.get(m.doctorId);
        const orders = docBal?.totalOrders || 0;
        const quoted = docBal?.totalQuoted || 0;
        const paid = docBal?.totalPaid || 0;
        const balance = docBal?.pendingBalance || 0;
        const completedOutstanding = docBal?.completedOutstanding || 0;

        totalOrders += orders;
        totalQuoted += quoted;
        totalPaid += paid;
        totalOutstanding += balance;
        totalCompletedOutstanding += completedOutstanding;
        if (balance > 0) pendingDoctorsCount++;

        return {
          memberId: m.id,
          doctorId: m.doctorId,
          doctorName: m.doctor?.name || 'Unknown',
          clinicName: m.doctor?.clinicName || null,
          phone: m.doctor?.phone || null,
          email: m.doctor?.email || null,
          totalOrders: orders,
          totalQuoted: quoted,
          totalPaid: paid,
          pendingBalance: balance,
          completedOutstanding,
          rawBalanceItem: docBal || null,
        };
      });

      return {
        id: list.id,
        name: list.name,
        description: list.description,
        branchName: list.branch?.name || 'Unassigned',
        branchCode: list.branch?.code || null,
        membersCount: list.members?.length || 0,
        memberDetails,
        totalOrders,
        totalQuoted,
        totalPaid,
        totalOutstanding,
        totalCompletedOutstanding,
        pendingDoctorsCount,
      };
    });
  }, [doctorLists, doctorBalances]);

  const filteredDoctorLists = useMemo(() => {
    if (!doctorListsSearch.trim()) return doctorListsWithFinances;
    const q = doctorListsSearch.trim().toLowerCase();
    return doctorListsWithFinances.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        (l.description && l.description.toLowerCase().includes(q)) ||
        l.memberDetails.some(
          (m) => m.doctorName.toLowerCase().includes(q) || (m.clinicName && m.clinicName.toLowerCase().includes(q)),
        ),
    );
  }, [doctorListsWithFinances, doctorListsSearch]);

  const doctorListsSubtotal = useMemo(() => {
    return filteredDoctorLists.reduce(
      (acc, l) => ({
        totalMembers: acc.totalMembers + l.membersCount,
        totalOrders: acc.totalOrders + l.totalOrders,
        totalQuoted: acc.totalQuoted + l.totalQuoted,
        totalPaid: acc.totalPaid + l.totalPaid,
        totalOutstanding: acc.totalOutstanding + l.totalOutstanding,
        totalCompletedOutstanding: acc.totalCompletedOutstanding + (l.totalCompletedOutstanding || 0),
      }),
      { totalMembers: 0, totalOrders: 0, totalQuoted: 0, totalPaid: 0, totalOutstanding: 0, totalCompletedOutstanding: 0 },
    );
  }, [filteredDoctorLists]);

  const paginatedDoctorLists = useMemo(() => {
    const start = doctorListsPage * DOCTOR_LISTS_PAGE_SIZE;
    return filteredDoctorLists.slice(start, start + DOCTOR_LISTS_PAGE_SIZE);
  }, [filteredDoctorLists, doctorListsPage]);

  const doctorListsSummary = useMemo(() => {
    let totalOutstanding = 0;
    let totalQuoted = 0;
    let totalPaid = 0;
    let totalCompletedOutstanding = 0;
    let listsWithPending = 0;

    for (const l of doctorListsWithFinances) {
      totalOutstanding += l.totalOutstanding;
      totalQuoted += l.totalQuoted;
      totalPaid += l.totalPaid;
      totalCompletedOutstanding += l.totalCompletedOutstanding || 0;
      if (l.totalOutstanding > 0) listsWithPending++;
    }

    return {
      totalOutstanding,
      totalQuoted,
      totalPaid,
      totalCompletedOutstanding,
      listsWithPending,
      totalLists: doctorListsWithFinances.length,
    };
  }, [doctorListsWithFinances]);

  // Statement Settle Action
  const handleStatementMarkAsPaid = async (wo: DoctorBalanceWorkOrder) => {
    try {
      setStatementProcessingId(wo.id);
      const { userNotes, payments } = parseNotesAndPayments('');
      const newPayments = [
        ...payments,
        {
          amount: wo.balance,
          notes: 'Full payment settlement from doctor statement',
          date: new Date().toISOString(),
        },
      ];
      const serializedNotes = stringifyNotesAndPayments(userNotes, newPayments);

      await workOrderService.update(wo.id, {
        initialPayment: wo.totalQuote,
        notes: serializedNotes,
      });

      toast.success(t('workOrders.markAsPaidSuccess'));
      fetchDoctorBalances();
      fetchData();
      fetchPendingPayments();

      setSelectedDoctorStatement((prev) => {
        if (!prev) return null;
        const updatedAll = prev.allWorkOrders.map((w) =>
          w.id === wo.id ? { ...w, initialPayment: w.totalQuote, balance: 0, isPaid: true } : w,
        );
        const updatedPending = prev.pendingWorkOrders.filter((w) => w.id !== wo.id);
        const newPaid = prev.totalPaid + wo.balance;
        const newPending = Math.max(0, prev.totalQuoted - newPaid);
        const newCompletedOutstanding = Math.max(
          0,
          (prev.completedOutstanding || 0) - (wo.status === 'COMPLETED' ? wo.balance : 0),
        );
        return {
          ...prev,
          totalPaid: newPaid,
          pendingBalance: newPending,
          completedOutstanding: newCompletedOutstanding,
          paidOrdersCount: prev.paidOrdersCount + 1,
          unpaidOrdersCount: Math.max(0, prev.unpaidOrdersCount - 1),
          allWorkOrders: updatedAll,
          pendingWorkOrders: updatedPending,
        };
      });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('workOrders.markAsPaidError'));
    } finally {
      setStatementProcessingId(null);
    }
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPendingSearch(e.target.value);
    setPendingPage(1);
  };

  const handleBranchSelect = (id: string) => {
    setSelectedBranches((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
    setPendingPage(1);
    setDocBalancesPage(0);
    setDoctorListsPage(0);
  };

  const clearBranchFilter = () => {
    setSelectedBranches([]);
    setPendingPage(1);
    setDocBalancesPage(0);
    setDoctorListsPage(0);
  };

  // --- Computed Overview Chart & KPI Sub-Values ---
  const displayedTrends = useMemo(() => {
    const list = stats?.monthlyTrends || [];
    const sliceLen = trendWindow === '3M' ? 3 : trendWindow === '6M' ? 6 : 12;
    return list.slice(-sliceLen);
  }, [stats, trendWindow]);

  const quotedSparkData = useMemo(() => {
    const list = stats?.monthlyTrends || [];
    if (list.length === 0) return [{ value: 0 }, { value: 0 }];
    if (list.length === 1) return [{ value: list[0].quotedAmount }, { value: list[0].quotedAmount }];
    return list.map((item) => ({ value: item.quotedAmount }));
  }, [stats]);

  const paidSparkData = useMemo(() => {
    const list = stats?.monthlyTrends || [];
    if (list.length === 0) return [{ value: 0 }, { value: 0 }];
    if (list.length === 1) return [{ value: list[0].paidAmount }, { value: list[0].paidAmount }];
    return list.map((item) => ({ value: item.paidAmount }));
  }, [stats]);

  const donutChartData = useMemo(() => {
    const paid = stats?.paymentStatusDistribution?.paidCount || 0;
    const pending = stats?.paymentStatusDistribution?.pendingCount || 0;
    const total = paid + pending;
    const paidPct = total > 0 ? (paid / total) * 100 : 0;
    const pendingPct = total > 0 ? (pending / total) * 100 : 0;
    return {
      paid,
      pending,
      total,
      paidPct,
      pendingPct,
      segments: [
        { name: t('finance.paidWorkOrders', { defaultValue: 'Paid Work Orders' }), value: paid, color: '#2563EB' },
        { name: t('finance.pendingPayment', { defaultValue: 'Pending Payment' }), value: pending, color: '#EF4444' },
      ],
    };
  }, [stats, t]);

  const woStatusLabels = useMemo<Record<string, string>>(
    () => ({
      CREATED: t('enums.workOrderStatus.CREATED', { defaultValue: 'Created' }),
      ASSIGNED: t('enums.workOrderStatus.ASSIGNED', { defaultValue: 'Assigned' }),
      IN_PROGRESS: t('enums.workOrderStatus.IN_PROGRESS', { defaultValue: 'In Progress' }),
      INTERNAL_VERIFICATION: t('enums.workOrderStatus.INTERNAL_VERIFICATION', { defaultValue: 'Internal Verification' }),
      EXTERNAL_VERIFICATION: t('enums.workOrderStatus.EXTERNAL_VERIFICATION', { defaultValue: 'External Verification' }),
      COMPLETED: t('enums.workOrderStatus.COMPLETED', { defaultValue: 'Completed' }),
      FAILED: t('enums.workOrderStatus.FAILED', { defaultValue: 'Failed' }),
      CANCELLED: t('enums.workOrderStatus.CANCELLED', { defaultValue: 'Cancelled' }),
    }),
    [t],
  );

  // Overview Real Computed KPI Sub-Metrics
  const summary = stats?.summary;
  const totalQuoted = summary?.totalQuotedAmount || 0;
  const totalPaid = summary?.totalPaidAmount || 0;
  const totalOutstanding = summary?.totalOutstandingAmount || 0;
  const completedOutstanding = summary?.totalCompletedOutstandingAmount || 0;
  const collectionPct = summary?.collectionPercentage || 0;
  const avgMonthly = summary?.averageMonthlyRevenue || 0;
  const paidOrdersCount = summary?.paidWorkOrdersCount || 0;
  const pendingOrdersCount = summary?.pendingPaymentWorkOrdersCount || 0;
  const totalOrdersCount = paidOrdersCount + pendingOrdersCount;
  const outstandingPct = totalQuoted > 0 ? (totalOutstanding / totalQuoted) * 100 : 0;
  const completedSharePct = totalOutstanding > 0 ? (completedOutstanding / totalOutstanding) * 100 : 0;

  // Collection Ring Geometry (34x34px SVG)
  const ringRadius = 12;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - Math.min(100, Math.max(0, collectionPct)) / 100);

  // Recharts Custom Tooltips
  const renderTrendTooltip = ({
    active,
    payload,
    label,
  }: {
    active?: boolean;
    payload?: readonly any[];
    label?: string | number;
  }) => {
    if (!active || !payload || payload.length === 0) return null;
    const quotedEntry = payload.find((p) => p.dataKey === 'quotedAmount');
    const paidEntry = payload.find((p) => p.dataKey === 'paidAmount');
    return (
      <div className="fin-tooltip">
        <div className="fin-tooltip__label">{label}</div>
        {quotedEntry && (
          <div className="fin-tooltip__row">
            <span style={{ color: '#2563EB', fontWeight: 600 }}>
              {t('finance.revenue', { defaultValue: 'Revenue' })}:
            </span>
            <strong>{formatCurrency(Number(quotedEntry.value || 0))}</strong>
          </div>
        )}
        {paidEntry && (
          <div className="fin-tooltip__row">
            <span style={{ color: '#10B981', fontWeight: 600 }}>
              {t('finance.collected', { defaultValue: 'Collected' })}:
            </span>
            <strong>{formatCurrency(Number(paidEntry.value || 0))}</strong>
          </div>
        )}
      </div>
    );
  };

  const renderBranchBarTooltip = ({
    active,
    payload,
    label,
  }: {
    active?: boolean;
    payload?: readonly any[];
    label?: string | number;
  }) => {
    if (!active || !payload || payload.length === 0) return null;
    return (
      <div className="fin-tooltip">
        <div className="fin-tooltip__label">{label}</div>
        {payload.map((entry, idx) => (
          <div key={idx} className="fin-tooltip__row">
            <span style={{ color: entry.color || 'var(--text-secondary)', fontWeight: 600 }}>{entry.name}:</span>
            <strong>{formatCurrency(Number(entry.value || 0))}</strong>
          </div>
        ))}
      </div>
    );
  };

  const branchSummaryText =
    user?.role === 'OWNER'
      ? selectedBranches.length === 0
        ? t('common.allBranches')
        : selectedBranches.length === 1
          ? branches.find((b) => b.id === selectedBranches[0])?.name || t('branches.oneSelected', { defaultValue: '1 Branch' })
          : t('branches.nSelected', { count: selectedBranches.length, defaultValue: `${selectedBranches.length} Branches` })
      : user?.branchName || t('common.branch');

  const docBalancesCollectedPct =
    doctorBalancesSummary && doctorBalancesSummary.totalQuoted > 0
      ? (doctorBalancesSummary.totalPaid / doctorBalancesSummary.totalQuoted) * 100
      : 0;
  const docBalancesCompletedSharePct =
    doctorBalancesSummary && doctorBalancesSummary.totalOutstanding > 0
      ? (doctorBalancesSummary.totalCompletedOutstanding / doctorBalancesSummary.totalOutstanding) * 100
      : 0;

  const docListsCollectedPct =
    doctorListsSummary.totalQuoted > 0
      ? (doctorListsSummary.totalPaid / doctorListsSummary.totalQuoted) * 100
      : 0;
  const docListsCompletedSharePct =
    doctorListsSummary.totalOutstanding > 0
      ? (doctorListsSummary.totalCompletedOutstanding / doctorListsSummary.totalOutstanding) * 100
      : 0;

  return (
    <div className="fin-container animate-fade-in">
      {/* Floating Hero Header Card with Tabs & Filters Only */}
      <header className="fin-hero">
        <div className="fin-hero__top">
          <div className="fin-hero__left">
            <div className="fin-hero__title-row">
              <h1 className="fin-hero__title">
                {t('finance.overviewTitle', { defaultValue: 'Finance Overview' })}
              </h1>
              <span
                className={`fin-hero__sync-pill ${
                  isConnected ? 'fin-hero__sync-pill--live' : 'fin-hero__sync-pill--offline'
                }`}
              >
                <span className="fin-hero__sync-dot" aria-hidden="true" />
                {isConnected
                  ? t('finance.syncLive', { defaultValue: 'Live Sync' })
                  : t('finance.syncOffline', { defaultValue: 'Offline' })}
              </span>
            </div>
            <p className="fin-hero__subtitle">
              <strong>{branchSummaryText}</strong>
              <span aria-hidden="true">•</span>
              <span>
                {t('finance.overviewSubtitle', {
                  defaultValue: 'Lab financial health, collections efficiency, and branch revenue summaries',
                })}
              </span>
            </p>
          </div>

          {/* Filters Only (Date Range + OWNER Branch Selector) */}
          <div className="fin-hero__filters">
            <DateRangePicker
              showLabel={false}
              startDate={startDateFilter}
              endDate={endDateFilter}
              presetType={datePreset}
              allowedPresets={['allTime', 'thisMonth', 'lastMonth', 'last3Months', 'last6Months', 'thisYear', 'custom']}
              onChange={(start, end, preset) => {
                setStartDateFilter(start);
                setEndDateFilter(end);
                setDatePreset(preset);
                setPendingPage(1);
                setDocBalancesPage(0);
                setDoctorListsPage(0);
              }}
            />

            {user?.role === 'OWNER' && (
              <div ref={branchDropdownRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setBranchFilterOpen((prev) => !prev)}
                  className="fin-branch-btn"
                >
                  <Building2 size={15} />
                  <span>{branchSummaryText}</span>
                  {selectedBranches.length > 0 && (
                    <span
                      className="fin-branch-btn__clear"
                      onClick={(e) => {
                        e.stopPropagation();
                        clearBranchFilter();
                      }}
                      title={t('branches.clearFilter', { defaultValue: 'Clear branch filter' })}
                    >
                      <X size={11} />
                    </span>
                  )}
                </button>

                {branchFilterOpen && (
                  <div className="fin-branch-popover">
                    <div className="fin-branch-popover__search">
                      <Search size={13} className="fin-branch-popover__search-icon" />
                      <input
                        ref={branchSearchInputRef}
                        type="text"
                        className="fin-branch-popover__search-input"
                        placeholder={t('common.search')}
                        value={branchSearchQuery}
                        onChange={(e) => setBranchSearchQuery(e.target.value)}
                      />
                      {branchSearchQuery && (
                        <button
                          type="button"
                          className="fin-branch-popover__search-clear"
                          onClick={() => setBranchSearchQuery('')}
                          aria-label={t('common.clear', { defaultValue: 'Clear' })}
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                    <div className="fin-branch-popover__list">
                      {(!branchSearchQuery.trim() ||
                        t('common.allBranches')
                          .toLowerCase()
                          .includes(branchSearchQuery.trim().toLowerCase())) && (
                        <button
                          type="button"
                          onClick={() => {
                            clearBranchFilter();
                            setBranchFilterOpen(false);
                          }}
                          className={`fin-branch-popover__item ${
                            selectedBranches.length === 0 ? 'fin-branch-popover__item--active' : ''
                          }`}
                        >
                          <span>{t('common.allBranches')}</span>
                          {selectedBranches.length === 0 && <Check size={14} />}
                        </button>
                      )}
                      {filteredBranchesForPopover.map((b) => {
                        const isSel = selectedBranches.includes(b.id);
                        return (
                          <button
                            type="button"
                            key={b.id}
                            onClick={() => handleBranchSelect(b.id)}
                            className={`fin-branch-popover__item ${isSel ? 'fin-branch-popover__item--active' : ''}`}
                          >
                            <span>{b.name}</span>
                            {isSel && <Check size={14} />}
                          </button>
                        );
                      })}
                      {branchSearchQuery.trim() &&
                        filteredBranchesForPopover.length === 0 &&
                        !t('common.allBranches')
                          .toLowerCase()
                          .includes(branchSearchQuery.trim().toLowerCase()) && (
                          <div className="fin-branch-popover__empty">
                            {t('common.noResults')}
                          </div>
                        )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Sub-Navigation Tabs Row */}
        <div className="fin-hero__bottom">
          <div className="fin-tabs-track" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeFinanceTab === 'OVERVIEW'}
              className={`fin-tab-btn ${activeFinanceTab === 'OVERVIEW' ? 'fin-tab-btn--active' : ''}`}
              onClick={() => setActiveFinanceTab('OVERVIEW')}
            >
              <TrendingUp size={15} style={{ color: activeFinanceTab === 'OVERVIEW' ? '#2563EB' : 'currentColor' }} />
              <span>{t('finance.overviewTab', { defaultValue: 'Overview' })}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeFinanceTab === 'DOCTOR_BALANCES'}
              className={`fin-tab-btn ${activeFinanceTab === 'DOCTOR_BALANCES' ? 'fin-tab-btn--active' : ''}`}
              onClick={() => setActiveFinanceTab('DOCTOR_BALANCES')}
            >
              <Users size={15} style={{ color: activeFinanceTab === 'DOCTOR_BALANCES' ? '#2563EB' : 'currentColor' }} />
              <span>{t('finance.doctorBalancesTab', { defaultValue: 'Doctor Balances' })}</span>
              {doctorBalancesSummary && doctorBalancesSummary.totalDoctorsWithPending > 0 && (
                <span className="fin-tab-count fin-tab-count--rose">
                  {doctorBalancesSummary.totalDoctorsWithPending}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeFinanceTab === 'DOCTOR_LISTS'}
              className={`fin-tab-btn ${activeFinanceTab === 'DOCTOR_LISTS' ? 'fin-tab-btn--active' : ''}`}
              onClick={() => setActiveFinanceTab('DOCTOR_LISTS')}
            >
              <ListFilter size={15} style={{ color: activeFinanceTab === 'DOCTOR_LISTS' ? '#2563EB' : 'currentColor' }} />
              <span>{t('finance.doctorListsTab', { defaultValue: 'Doctor Lists' })}</span>
              {doctorLists.length > 0 && (
                <span className="fin-tab-count fin-tab-count--blue">{doctorLists.length}</span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* ═══════════════════════════════════════════════════════════
          TAB 1: FINANCE OVERVIEW
         ═══════════════════════════════════════════════════════════ */}
      {activeFinanceTab === 'OVERVIEW' && (
        <>
          {/* 5 KPI Cards Row (Completed WO Outstanding in 4th, Pending Invoices Removed) */}
          {statsLoading && !stats ? (
            <div className="fin-kpi-grid">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="shimmer fin-kpi-card" style={{ height: '126px' }} />
              ))}
            </div>
          ) : stats ? (
            <div className="fin-kpi-grid">
              {/* Card 1: Total Revenue */}
              <div className="fin-kpi-card">
                <div className="fin-kpi-card__top">
                  <span className="fin-kpi-card__label">
                    {t('finance.totalRevenue', { defaultValue: 'Total Revenue' })}
                  </span>
                  <div className="fin-kpi-card__icon fin-kpi-card__icon--blue">
                    <TrendingUp size={15} />
                  </div>
                </div>
                <div className="fin-kpi-card__mid">
                  <span className="fin-kpi-card__value" title={formatCurrency(totalQuoted)}>
                    {formatCurrency(totalQuoted)}
                  </span>
                </div>
                <div className="fin-kpi-card__footer">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }} title={`${t('finance.avgMonthly', { defaultValue: 'Avg/mo' })}: ${formatCurrency(avgMonthly)}`}>
                    {t('finance.avgMonthly', { defaultValue: 'Avg/mo' })}: <strong>{formatCurrency(avgMonthly)}</strong>
                  </span>
                  <div className="fin-kpi-card__spark" aria-hidden="true">
                    <AreaChart width={58} height={22} data={quotedSparkData}>
                      <Area
                        type="monotone"
                        dataKey="value"
                        stroke="#2563EB"
                        strokeWidth={2}
                        fill="#2563EB"
                        fillOpacity={0.14}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </div>
                </div>
              </div>

              {/* Card 2: Total Collected */}
              <div className="fin-kpi-card">
                <div className="fin-kpi-card__top">
                  <span className="fin-kpi-card__label">
                    {t('finance.totalCollected', { defaultValue: 'Total Collected' })}
                  </span>
                  <div className="fin-kpi-card__icon fin-kpi-card__icon--emerald">
                    <Coins size={15} />
                  </div>
                </div>
                <div className="fin-kpi-card__mid">
                  <span className="fin-kpi-card__value" title={formatCurrency(totalPaid)}>
                    {formatCurrency(totalPaid)}
                  </span>
                </div>
                <div className="fin-kpi-card__footer">
                  <span className="fin-chip fin-chip--emerald">
                    {t('finance.paidOrdersCount', {
                      count: paidOrdersCount,
                      defaultValue: `${paidOrdersCount} Paid Orders`,
                    })}
                  </span>
                  <div className="fin-kpi-card__spark" aria-hidden="true">
                    <AreaChart width={58} height={22} data={paidSparkData}>
                      <Area
                        type="monotone"
                        dataKey="value"
                        stroke="#10B981"
                        strokeWidth={2}
                        fill="#10B981"
                        fillOpacity={0.14}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </div>
                </div>
              </div>

              {/* Card 3: Total Outstanding */}
              <div className="fin-kpi-card">
                <div className="fin-kpi-card__top">
                  <span className="fin-kpi-card__label">
                    {t('finance.outstanding', { defaultValue: 'Outstanding' })}
                  </span>
                  <div className="fin-kpi-card__icon fin-kpi-card__icon--rose">
                    <AlertCircle size={15} />
                  </div>
                </div>
                <div className="fin-kpi-card__mid">
                  <span
                    className={`fin-kpi-card__value ${totalOutstanding > 0 ? 'fin-kpi-card__value--danger' : ''}`}
                    title={formatCurrency(totalOutstanding)}
                  >
                    {formatCurrency(totalOutstanding)}
                  </span>
                </div>
                <div className="fin-kpi-card__footer">
                  <span className="fin-chip fin-chip--rose">
                    {t('finance.pendingCountChip', {
                      count: pendingOrdersCount,
                      defaultValue: `${pendingOrdersCount} pending`,
                    })}
                  </span>
                  <strong>
                    {t('finance.ofTotalQuoted', {
                      pct: outstandingPct.toFixed(1),
                      defaultValue: `${outstandingPct.toFixed(1)}% of total`,
                    })}
                  </strong>
                </div>
              </div>

              {/* Card 4: Completed WO Outstanding (4th KPI Position) */}
              <div className="fin-kpi-card">
                <div className="fin-kpi-card__top">
                  <span className="fin-kpi-card__label">
                    {t('finance.completedWOOutstanding', { defaultValue: 'Completed WO Outstanding' })}
                  </span>
                  <div className="fin-kpi-card__icon fin-kpi-card__icon--amber">
                    <CheckCircle2 size={15} />
                  </div>
                </div>
                <div className="fin-kpi-card__mid">
                  <span
                    className={`fin-kpi-card__value ${completedOutstanding > 0 ? 'fin-kpi-card__value--amber' : ''}`}
                    title={formatCurrency(completedOutstanding)}
                  >
                    {formatCurrency(completedOutstanding)}
                  </span>
                </div>
                <div className="fin-kpi-card__footer">
                  <span className={`fin-chip ${completedOutstanding > 0 ? 'fin-chip--amber' : 'fin-chip--emerald'}`}>
                    {completedOutstanding > 0
                      ? t('finance.actionRequired', { defaultValue: 'Action Req.' })
                      : t('finance.allClear', { defaultValue: 'All Clear' })}
                  </span>
                  <strong>
                    {t('finance.ofOutstanding', {
                      pct: completedSharePct.toFixed(1),
                      defaultValue: `${completedSharePct.toFixed(1)}% of outstanding`,
                    })}
                  </strong>
                </div>
              </div>

              {/* Card 5: Collection Rate */}
              <div className="fin-kpi-card">
                <div className="fin-kpi-card__top">
                  <span className="fin-kpi-card__label">
                    {t('finance.collectionPercentage', { defaultValue: 'Collection Rate' })}
                  </span>
                  <div className="fin-kpi-card__icon fin-kpi-card__icon--violet">
                    <Percent size={15} />
                  </div>
                </div>
                <div className="fin-kpi-card__mid">
                  <span className="fin-kpi-card__value">{collectionPct.toFixed(1)}%</span>
                  <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
                    <circle
                      cx="17"
                      cy="17"
                      r={ringRadius}
                      fill="none"
                      stroke="var(--border)"
                      strokeWidth="3.5"
                    />
                    <circle
                      cx="17"
                      cy="17"
                      r={ringRadius}
                      fill="none"
                      stroke="#2563EB"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashOffset}
                      transform="rotate(-90 17 17)"
                    />
                  </svg>
                </div>
                <div className="fin-kpi-card__footer">
                  <span>
                    {t('finance.settledRatio', {
                      paid: paidOrdersCount,
                      total: totalOrdersCount,
                      defaultValue: `${paidOrdersCount} / ${totalOrdersCount} settled`,
                    })}
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          {/* Two-Column Overview Charts Row */}
          {stats && (
            <div className="fin-charts-grid">
              {/* Left: Monthly Revenue & Collections Trend (Recharts Area Chart) */}
              <section className="fin-panel">
                <div className="fin-panel__header">
                  <div className="fin-panel__title-wrap">
                    <div className="fin-panel__icon fin-panel__icon--blue">
                      <TrendingUp size={17} />
                    </div>
                    <div>
                      <h2 className="fin-panel__title">
                        {t('finance.monthlyTrendTitle', { defaultValue: 'Monthly Revenue & Collections Trend' })}
                      </h2>
                      <p className="fin-panel__subtitle">
                        {t('finance.monthlyTrendSubtitle', {
                          defaultValue: 'Billed work orders vs. realized collections over time',
                        })}
                      </p>
                    </div>
                  </div>

                  <div className="fin-range-switch">
                    {(['3M', '6M', '1Y'] as const).map((win) => (
                      <button
                        key={win}
                        type="button"
                        onClick={() => setTrendWindow(win)}
                        className={`fin-range-switch__btn ${
                          trendWindow === win ? 'fin-range-switch__btn--active' : ''
                        }`}
                      >
                        {win === '3M'
                          ? t('finance.months3', { defaultValue: '3M' })
                          : win === '6M'
                            ? t('finance.months6', { defaultValue: '6M' })
                            : t('finance.year1', { defaultValue: '1Y' })}
                      </button>
                    ))}
                  </div>
                </div>

                {displayedTrends.length === 0 ? (
                  <div className="fin-empty-box">
                    <TrendingUp size={28} style={{ opacity: 0.4 }} />
                    <p>{t('finance.noTrendData', { defaultValue: 'No trend data available for the selected range' })}</p>
                  </div>
                ) : (
                  <>
                    <div className="fin-chart-box">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={displayedTrends} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                          <defs>
                            <linearGradient id="finQuotedArea" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#2563EB" stopOpacity={0.22} />
                              <stop offset="100%" stopColor="#2563EB" stopOpacity={0.01} />
                            </linearGradient>
                            <linearGradient id="finPaidArea" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#10B981" stopOpacity={0.2} />
                              <stop offset="100%" stopColor="#10B981" stopOpacity={0.01} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--border)" />
                          <XAxis
                            dataKey="label"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: 'var(--text-muted)', fontSize: 11, fontWeight: 500 }}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            width={56}
                            tickFormatter={formatAxisCurrency}
                            tick={{ fill: 'var(--text-muted)', fontSize: 11, fontWeight: 500 }}
                          />
                          <Tooltip content={renderTrendTooltip} />
                          <Area
                            type="monotone"
                            dataKey="quotedAmount"
                            stroke="#2563EB"
                            strokeWidth={2.5}
                            fill="url(#finQuotedArea)"
                            activeDot={{ r: 5, fill: '#2563EB', stroke: '#FFFFFF', strokeWidth: 2 }}
                          />
                          <Area
                            type="monotone"
                            dataKey="paidAmount"
                            stroke="#10B981"
                            strokeWidth={2.25}
                            fill="url(#finPaidArea)"
                            activeDot={{ r: 5, fill: '#10B981', stroke: '#FFFFFF', strokeWidth: 2 }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="fin-chart-legend">
                      <span className="fin-chart-legend__item">
                        <span className="fin-chart-legend__dot" style={{ background: '#2563EB' }} />
                        <span>{t('finance.revenueQuotedDesc', { defaultValue: 'Revenue (Quoted Amount)' })}</span>
                      </span>
                      <span className="fin-chart-legend__item">
                        <span className="fin-chart-legend__dot" style={{ background: '#10B981' }} />
                        <span>{t('finance.collectionsPaidDesc', { defaultValue: 'Collections (Paid Amount)' })}</span>
                      </span>
                    </div>
                  </>
                )}
              </section>

              {/* Right: Payment Distribution Donut Chart (Recharts PieChart) */}
              <section className="fin-panel" style={{ justifyContent: 'space-between' }}>
                <div className="fin-panel__header">
                  <div className="fin-panel__title-wrap">
                    <div className="fin-panel__icon fin-panel__icon--violet">
                      <Percent size={17} />
                    </div>
                    <h2 className="fin-panel__title">
                      {t('finance.paymentDistribution', { defaultValue: 'Payment Distribution' })}
                    </h2>
                  </div>
                </div>

                {donutChartData.total === 0 ? (
                  <div className="fin-empty-box">
                    <Percent size={28} style={{ opacity: 0.4 }} />
                    <p>{t('finance.noTrendData', { defaultValue: 'No data available for the selected range' })}</p>
                  </div>
                ) : (
                  <>
                    <div className="fin-donut-stage">
                      <PieChart width={184} height={184}>
                        <Pie
                          data={donutChartData.segments}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={78}
                          paddingAngle={3}
                          stroke="none"
                        >
                          {donutChartData.segments.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Pie>
                      </PieChart>
                      <div className="fin-donut-center">
                        <span className="fin-donut-center__caption">
                          {t('finance.totalCases', { defaultValue: 'Total Cases' })}
                        </span>
                        <span className="fin-donut-center__total">{donutChartData.total}</span>
                        <span className="fin-donut-center__sub">{collectionPct.toFixed(1)}%</span>
                      </div>
                    </div>

                    <div className="fin-donut-legend">
                      <div className="fin-donut-legend__row">
                        <div className="fin-donut-legend__left">
                          <span className="fin-chart-legend__dot" style={{ background: '#EF4444' }} />
                          <span>{t('finance.pendingPayment', { defaultValue: 'Pending Payment' })}</span>
                        </div>
                        <div className="fin-donut-legend__right">
                          <strong>
                            {t('finance.countCases', {
                              count: donutChartData.pending,
                              defaultValue: `${donutChartData.pending} Cases`,
                            })}
                          </strong>{' '}
                          ({donutChartData.pendingPct.toFixed(1)}%)
                        </div>
                      </div>

                      <div className="fin-donut-legend__row">
                        <div className="fin-donut-legend__left">
                          <span className="fin-chart-legend__dot" style={{ background: '#2563EB' }} />
                          <span>{t('finance.paidWorkOrders', { defaultValue: 'Paid Work Orders' })}</span>
                        </div>
                        <div className="fin-donut-legend__right">
                          <strong>
                            {t('finance.countCases', {
                              count: donutChartData.paid,
                              defaultValue: `${donutChartData.paid} Cases`,
                            })}
                          </strong>{' '}
                          ({donutChartData.paidPct.toFixed(1)}%)
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="fin-donut-filter-btn"
                      onClick={() => {
                        setOnlyWithPendingFilter(true);
                        setActiveFinanceTab('DOCTOR_BALANCES');
                      }}
                    >
                      <Filter size={14} />
                      <span>{t('finance.filterUnpaidAccounts', { defaultValue: 'Filter Unpaid Accounts' })}</span>
                    </button>
                  </>
                )}
              </section>
            </div>
          )}

          {/* Preserved OWNER Branch Bar Charts */}
          {user?.role === 'OWNER' && stats && stats.branchPerformance.length > 0 && (
            <div className="fin-owner-charts-grid">
              {/* Revenue by Branch */}
              <section className="fin-panel">
                <div className="fin-panel__header">
                  <div className="fin-panel__title-wrap">
                    <div className="fin-panel__icon fin-panel__icon--blue">
                      <Building2 size={17} />
                    </div>
                    <h2 className="fin-panel__title">
                      {t('finance.revenueByBranch', { defaultValue: 'Revenue by Branch' })}
                    </h2>
                  </div>
                </div>
                <div className="fin-chart-box">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.branchPerformance} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--border)" />
                      <XAxis
                        dataKey="branchName"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'var(--text-muted)', fontSize: 11, fontWeight: 500 }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        width={56}
                        tickFormatter={formatAxisCurrency}
                        tick={{ fill: 'var(--text-muted)', fontSize: 11, fontWeight: 500 }}
                      />
                      <Tooltip content={renderBranchBarTooltip} />
                      <Bar
                        dataKey="quotedAmount"
                        name={t('finance.quotedRevenue', { defaultValue: 'Quoted (Revenue)' })}
                        fill="#2563EB"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={44}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              {/* Collections vs Outstanding by Branch */}
              <section className="fin-panel">
                <div className="fin-panel__header">
                  <div className="fin-panel__title-wrap">
                    <div className="fin-panel__icon fin-panel__icon--emerald">
                      <Coins size={17} />
                    </div>
                    <h2 className="fin-panel__title">
                      {t('finance.collectionVsOutstandingByBranch', {
                        defaultValue: 'Collections vs Outstanding by Branch',
                      })}
                    </h2>
                  </div>
                </div>
                <div className="fin-chart-box">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.branchPerformance} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--border)" />
                      <XAxis
                        dataKey="branchName"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'var(--text-muted)', fontSize: 11, fontWeight: 500 }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        width={56}
                        tickFormatter={formatAxisCurrency}
                        tick={{ fill: 'var(--text-muted)', fontSize: 11, fontWeight: 500 }}
                      />
                      <Tooltip content={renderBranchBarTooltip} />
                      <Bar
                        dataKey="paidAmount"
                        name={t('finance.paidCollections', { defaultValue: 'Paid (Collections)' })}
                        fill="#10B981"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={26}
                      />
                      <Bar
                        dataKey="outstandingAmount"
                        name={t('finance.outstanding', { defaultValue: 'Outstanding' })}
                        fill="#F59E0B"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={26}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            </div>
          )}

          {/* Preserved OWNER Branch Financial Performance Table (WO Table Design) */}
          {user?.role === 'OWNER' && stats && stats.branchPerformance.length > 0 && (
            <section className="fin-panel">
              <div className="fin-panel__header">
                <div className="fin-panel__title-wrap">
                  <div className="fin-panel__icon fin-panel__icon--blue">
                    <Building2 size={17} />
                  </div>
                  <h2 className="fin-panel__title">
                    {t('finance.branchPerformance', { defaultValue: 'Branch Financial Performance' })}
                  </h2>
                </div>
              </div>

              <div className="data-table-wrap">
                <div className="data-table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t('common.branch')}</th>
                        <th>{t('finance.quotedRevenue', { defaultValue: 'Quoted (Revenue)' })}</th>
                        <th>{t('finance.collectedPaid', { defaultValue: 'Collected (Paid)' })}</th>
                        <th>{t('finance.outstanding')}</th>
                        <th style={{ textAlign: 'center' }}>{t('finance.collectionPercentage')}</th>
                        <th style={{ textAlign: 'center' }}>{t('finance.paidWO', { defaultValue: 'Paid WO' })}</th>
                        <th style={{ textAlign: 'center' }}>{t('finance.pendingWO', { defaultValue: 'Pending WO' })}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.branchPerformance.map((item, idx) => {
                        const pctColor =
                          item.collectionPercentage >= 80
                            ? '#059669'
                            : item.collectionPercentage >= 50
                              ? '#D97706'
                              : '#DC2626';
                        const pctBg =
                          item.collectionPercentage >= 80
                            ? 'var(--success-bg)'
                            : item.collectionPercentage >= 50
                              ? 'var(--warning-bg)'
                              : 'var(--danger-bg)';
                        return (
                          <tr key={item.branchId || idx}>
                            <td>
                              <div className="cell-primary">
                                <div className="cell-avatar">
                                  <Building2 size={15} />
                                </div>
                                <span className="cell-primary__name">{item.branchName}</span>
                              </div>
                            </td>
                            <td style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                              {formatCurrency(item.quotedAmount)}
                            </td>
                            <td style={{ color: 'var(--success)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                              {formatCurrency(item.paidAmount)}
                            </td>
                            <td style={{ color: 'var(--warning)', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                              {formatCurrency(item.outstandingAmount)}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <span
                                className="wo-status-badge"
                                style={{ backgroundColor: pctBg, color: pctColor }}
                              >
                                {item.collectionPercentage.toFixed(1)}%
                              </span>
                            </td>
                            <td style={{ textAlign: 'center', fontWeight: 600 }}>{item.paidWorkOrdersCount}</td>
                            <td style={{ textAlign: 'center', fontWeight: 600 }}>{item.pendingPaymentWorkOrdersCount}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {/* Pending Payment Work Orders Tracker (WO Table Design) */}
          <section className="fin-panel" id="pending-receivables-tracker">
            <div className="fin-panel__header">
              <div className="fin-panel__title-wrap">
                <div className="fin-panel__icon fin-panel__icon--rose">
                  <Coins size={17} />
                </div>
                <div>
                  <h2 className="fin-panel__title">
                    <span>{t('finance.pendingTrackerTitle', { defaultValue: 'Pending Payment Work Orders Tracker' })}</span>
                    <span className="fin-chip fin-chip--rose">
                      {t('finance.countCases', { count: pendingTotal, defaultValue: `${pendingTotal} Cases` })}
                    </span>
                  </h2>
                  <p className="fin-panel__subtitle">
                    {t('finance.pendingTrackerSubtitle', {
                      defaultValue: 'Work orders with outstanding balances created in the filtered range',
                    })}
                  </p>
                </div>
              </div>

              <div className="fin-table-controls">
                <SearchableSelect
                  variant="filter"
                  ariaLabel={t('workOrders.status', { defaultValue: 'Status' })}
                  options={[
                    { value: 'ALL', label: t('workOrders.allStatuses', { defaultValue: 'All Statuses' }) },
                    { value: 'CREATED', label: woStatusLabels.CREATED },
                    { value: 'ASSIGNED', label: woStatusLabels.ASSIGNED },
                    { value: 'IN_PROGRESS', label: woStatusLabels.IN_PROGRESS },
                    { value: 'INTERNAL_VERIFICATION', label: woStatusLabels.INTERNAL_VERIFICATION },
                    { value: 'EXTERNAL_VERIFICATION', label: woStatusLabels.EXTERNAL_VERIFICATION },
                    { value: 'COMPLETED', label: woStatusLabels.COMPLETED },
                    { value: 'FAILED', label: woStatusLabels.FAILED },
                  ]}
                  value={pendingStatusFilter}
                  onChange={(val) => {
                    setPendingStatusFilter(val);
                    setPendingPage(1);
                  }}
                  placeholder={t('workOrders.allStatuses', { defaultValue: 'All Statuses' })}
                />

                <div className="fin-search-box">
                  <Search size={15} className="fin-search-box__icon" />
                  <input
                    type="text"
                    className="fin-search-box__input"
                    placeholder={t('finance.searchPendingPlaceholder', {
                      defaultValue: 'Search by Patient, Doctor or Folio...',
                    })}
                    value={pendingSearch}
                    onChange={handleSearchChange}
                  />
                  {pendingSearch && (
                    <button
                      type="button"
                      className="fin-search-box__clear"
                      onClick={() => {
                        setPendingSearch('');
                        setPendingPage(1);
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {pendingLoading ? (
              <div className="fin-empty-box">
                <Loader2 size={28} className="spinner" style={{ color: '#2563EB' }} />
                <p>{t('finance.loadingPending', { defaultValue: 'Loading pending work orders...' })}</p>
              </div>
            ) : pendingWOs.length === 0 ? (
              <div className="fin-empty-box">
                <Coins size={32} style={{ opacity: 0.35 }} />
                <h4>{t('finance.noPendingWOs', { defaultValue: 'No pending payment work orders found matching filters.' })}</h4>
              </div>
            ) : (
              <div className="data-table-wrap">
                <div className="data-table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t('workOrders.folio')}</th>
                        <th>{t('workOrders.patient')}</th>
                        <th>{t('workOrders.doctorClinic', { defaultValue: 'Doctor/Clinic' })}</th>
                        <th>{t('common.branch')}</th>
                        <th>{t('finance.quoted', { defaultValue: 'Quoted' })}</th>
                        <th>{t('common.paid')}</th>
                        <th>{t('finance.outstanding')}</th>
                        <th>{t('workOrders.estDueDate', { defaultValue: 'Est. Due Date' })}</th>
                        <th>{t('workOrders.status', { defaultValue: 'WO Status' })}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingWOs.map((wo) => {
                        const badgeStyle = WO_STATUS_BADGE_MAP[wo.status] || WO_STATUS_BADGE_MAP.CREATED;
                        return (
                          <tr key={wo.id}>
                            <td>
                              <div className="cell-primary">
                                <div className="cell-avatar">
                                  <FileText size={14} />
                                </div>
                                <span
                                  className="cell-primary__name"
                                  style={{ fontFamily: 'monospace', fontWeight: 700, letterSpacing: '0.03em' }}
                                >
                                  {wo.folioNumber}
                                </span>
                              </div>
                            </td>
                            <td>
                              <span className="cell-primary__name">{wo.patient}</span>
                            </td>
                            <td>
                              <div className="cell-user">
                                <span className="cell-user__name">{wo.doctorName}</span>
                                {wo.clinicName && <span className="cell-primary__meta">{wo.clinicName}</span>}
                              </div>
                            </td>
                            <td>
                              <span className="cell-branch">{wo.branchName}</span>
                            </td>
                            <td style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                              {formatCurrency(wo.totalQuote)}
                            </td>
                            <td style={{ color: 'var(--success)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                              {formatCurrency(wo.initialPayment)}
                            </td>
                            <td style={{ color: 'var(--danger)', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                              {formatCurrency(wo.outstandingAmount)}
                            </td>
                            <td>
                              <span className="cell-date">
                                {appFormatDate(wo.dueDate, {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                              </span>
                            </td>
                            <td>
                              <span
                                className="wo-status-badge"
                                style={{ backgroundColor: badgeStyle.bg, color: badgeStyle.color }}
                              >
                                <span
                                  style={{
                                    width: '6px',
                                    height: '6px',
                                    borderRadius: '50%',
                                    backgroundColor: badgeStyle.dot,
                                  }}
                                />
                                {woStatusLabels[wo.status] || wo.status}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <Pagination
                  currentPage={pendingPage - 1}
                  totalItems={pendingTotal}
                  pageSize={pendingLimit}
                  onPageChange={(pageZero) => setPendingPage(pageZero + 1)}
                />
              </div>
            )}
          </section>
        </>
      )}

      {/* ═══════════════════════════════════════════════════════════
          TAB 2: DOCTOR & CLINIC BALANCES (WO TABLE + MODAL STYLE)
         ═══════════════════════════════════════════════════════════ */}
      {activeFinanceTab === 'DOCTOR_BALANCES' && (
        <>
          {/* 4 KPI Cards */}
          <div className="fin-kpi-grid fin-kpi-grid--4">
            <div className="fin-kpi-card">
              <div className="fin-kpi-card__top">
                <span className="fin-kpi-card__label">
                  {t('finance.quotedRevenue', { defaultValue: 'Quoted (Revenue)' })}
                </span>
                <div className="fin-kpi-card__icon fin-kpi-card__icon--blue">
                  <TrendingUp size={15} />
                </div>
              </div>
              <div className="fin-kpi-card__mid">
                <span className="fin-kpi-card__value">
                  {formatCurrency(doctorBalancesSummary?.totalQuoted || 0)}
                </span>
              </div>
              <div className="fin-kpi-card__footer">
                <span>{t('finance.allDoctors', { defaultValue: 'All Doctors' })}</span>
                <strong>{doctorBalancesSummary?.totalDoctors || 0}</strong>
              </div>
            </div>

            <div className="fin-kpi-card">
              <div className="fin-kpi-card__top">
                <span className="fin-kpi-card__label">
                  {t('finance.totalCollected', { defaultValue: 'Total Collected' })}
                </span>
                <div className="fin-kpi-card__icon fin-kpi-card__icon--emerald">
                  <Coins size={15} />
                </div>
              </div>
              <div className="fin-kpi-card__mid">
                <span className="fin-kpi-card__value">
                  {formatCurrency(doctorBalancesSummary?.totalPaid || 0)}
                </span>
              </div>
              <div className="fin-kpi-card__footer">
                <span className="fin-chip fin-chip--emerald">
                  {t('finance.collectionShare', {
                    pct: docBalancesCollectedPct.toFixed(1),
                    defaultValue: `${docBalancesCollectedPct.toFixed(1)}% collected`,
                  })}
                </span>
              </div>
            </div>

            <div className="fin-kpi-card">
              <div className="fin-kpi-card__top">
                <span className="fin-kpi-card__label">
                  {t('finance.totalOutstandingBal', { defaultValue: 'Total Outstanding Balance' })}
                </span>
                <div className="fin-kpi-card__icon fin-kpi-card__icon--rose">
                  <AlertCircle size={15} />
                </div>
              </div>
              <div className="fin-kpi-card__mid">
                <span className="fin-kpi-card__value fin-kpi-card__value--danger">
                  {formatCurrency(doctorBalancesSummary?.totalOutstanding || 0)}
                </span>
              </div>
              <div className="fin-kpi-card__footer">
                <span className="fin-chip fin-chip--rose">
                  {t('finance.doctorsWithPendingChip', {
                    count: doctorBalancesSummary?.totalDoctorsWithPending || 0,
                    defaultValue: `${doctorBalancesSummary?.totalDoctorsWithPending || 0} with pending`,
                  })}
                </span>
              </div>
            </div>

            <div className="fin-kpi-card">
              <div className="fin-kpi-card__top">
                <span className="fin-kpi-card__label">
                  {t('finance.completedWOOutstanding', { defaultValue: 'Completed WO Outstanding' })}
                </span>
                <div className="fin-kpi-card__icon fin-kpi-card__icon--amber">
                  <CheckCircle2 size={15} />
                </div>
              </div>
              <div className="fin-kpi-card__mid">
                <span
                  className={`fin-kpi-card__value ${
                    (doctorBalancesSummary?.totalCompletedOutstanding || 0) > 0 ? 'fin-kpi-card__value--amber' : ''
                  }`}
                >
                  {formatCurrency(doctorBalancesSummary?.totalCompletedOutstanding || 0)}
                </span>
              </div>
              <div className="fin-kpi-card__footer">
                <span>{t('finance.completedReadyToCollect', { defaultValue: 'Ready for collection' })}</span>
                <strong>{docBalancesCompletedSharePct.toFixed(1)}%</strong>
              </div>
            </div>
          </div>

          {/* Doctor Balances Table Panel */}
          <section className="fin-panel">
            <div className="fin-panel__header">
              <div className="fin-panel__title-wrap">
                <div className="fin-panel__icon fin-panel__icon--blue">
                  <Users size={17} />
                </div>
                <div>
                  <h2 className="fin-panel__title">
                    <span>{t('finance.doctorBalances', { defaultValue: 'Doctor & Clinic Balances' })}</span>
                    <span className="fin-chip fin-chip--blue">{doctorBalances.length}</span>
                  </h2>
                  <p className="fin-panel__subtitle">
                    {t('finance.doctorBalancesSubtitle', {
                      defaultValue: 'Accounts receivable and pending payment balances by doctor & clinic',
                    })}
                  </p>
                </div>
              </div>

              <div className="fin-table-controls">
                <div className="fin-search-box">
                  <Search size={15} className="fin-search-box__icon" />
                  <input
                    type="text"
                    className="fin-search-box__input"
                    placeholder={t('finance.searchDoctorOrClinic', { defaultValue: 'Search doctor or clinic...' })}
                    value={doctorBalancesSearch}
                    onChange={(e) => setDoctorBalancesSearch(e.target.value)}
                  />
                  {doctorBalancesSearch && (
                    <button
                      type="button"
                      className="fin-search-box__clear"
                      onClick={() => setDoctorBalancesSearch('')}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setOnlyWithPendingFilter((prev) => !prev)}
                  className={`fin-pending-toggle ${onlyWithPendingFilter ? 'fin-pending-toggle--active' : ''}`}
                >
                  <Coins size={15} />
                  <span>{t('finance.onlyWithPending', { defaultValue: 'Only with Pending Balance' })}</span>
                </button>
              </div>
            </div>

            {doctorBalancesLoading ? (
              <div className="fin-empty-box">
                <Loader2 size={28} className="spinner" style={{ color: '#2563EB' }} />
                <p>{t('common.loading')}</p>
              </div>
            ) : doctorBalances.length === 0 ? (
              <div className="fin-empty-box">
                <Users size={32} style={{ opacity: 0.35 }} />
                <h4>
                  {t('finance.noDoctorBalancesFound', {
                    defaultValue: 'No doctor balance records found matching filters.',
                  })}
                </h4>
              </div>
            ) : (
              <div className="data-table-wrap">
                <div className="data-table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t('workOrders.doctor')}</th>
                        <th>{t('doctors.clinic')}</th>
                        {user?.role === 'OWNER' && <th>{t('common.branch')}</th>}
                        <th style={{ textAlign: 'center' }}>{t('finance.totalOrders', { defaultValue: 'Total Orders' })}</th>
                        <th>{t('finance.quoted')}</th>
                        <th>{t('finance.collected')}</th>
                        <th>{t('finance.totalOutstanding', { defaultValue: 'Total Outstanding' })}</th>
                        <th>{t('finance.completedWOOutstanding', { defaultValue: 'Completed WO Outstanding' })}</th>
                        <th style={{ textAlign: 'center' }}>{t('common.status')}</th>
                        <th style={{ textAlign: 'right' }}>{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedDoctorBalances.map((doc) => {
                        const hasBalance = doc.pendingBalance > 0;
                        return (
                          <tr key={doc.doctorId}>
                            <td>
                              <div className="cell-primary">
                                <div className="cell-avatar">{getInitials(doc.doctorName)}</div>
                                <div>
                                  <span className="cell-primary__name">{doc.doctorName}</span>
                                  {doc.phone && <span className="cell-primary__meta">{doc.phone}</span>}
                                </div>
                              </div>
                            </td>
                            <td>
                              {doc.clinicName ? (
                                <span className="cell-branch" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                  <Building2 size={13} style={{ color: 'var(--text-muted)' }} />
                                  <span>{doc.clinicName}</span>
                                </span>
                              ) : (
                                <span className="text-muted">—</span>
                              )}
                            </td>
                            {user?.role === 'OWNER' && (
                              <td>
                                <span className="cell-branch">{doc.branchName}</span>
                              </td>
                            )}
                            <td style={{ textAlign: 'center' }}>
                              <span className="fin-chip fin-chip--blue">{doc.totalOrders}</span>
                            </td>
                            <td style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                              {formatCurrency(doc.totalQuoted)}
                            </td>
                            <td style={{ color: 'var(--success)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                              {formatCurrency(doc.totalPaid)}
                            </td>
                            <td
                              style={{
                                fontWeight: 800,
                                fontVariantNumeric: 'tabular-nums',
                                color: hasBalance ? 'var(--danger)' : 'var(--success)',
                              }}
                            >
                              {formatCurrency(hasBalance ? doc.pendingBalance : 0)}
                            </td>
                            <td
                              style={{
                                fontWeight: 700,
                                fontVariantNumeric: 'tabular-nums',
                                color: (doc.completedOutstanding || 0) > 0 ? '#D97706' : 'var(--text-muted)',
                              }}
                            >
                              {formatCurrency(doc.completedOutstanding || 0)}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              {hasBalance ? (
                                <span
                                  className="wo-status-badge"
                                  style={{ backgroundColor: 'rgba(245, 158, 11, 0.12)', color: '#D97706' }}
                                >
                                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#F59E0B' }} />
                                  {doc.unpaidOrdersCount} {t('workOrders.pending')}
                                </span>
                              ) : (
                                <span
                                  className="wo-status-badge"
                                  style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                                >
                                  <Check size={12} strokeWidth={2.5} />
                                  {t('financePage.settled', { defaultValue: 'Settled' })}
                                </span>
                              )}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                type="button"
                                className="btn-action btn-action--view"
                                onClick={() => {
                                  setSelectedDoctorStatement(doc);
                                  setStatementTab(doc.pendingBalance > 0 ? 'UNPAID' : 'ALL');
                                }}
                              >
                                <FileText size={14} />
                                <span>{t('finance.viewStatement', { defaultValue: 'View Orders' })}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="fin-table-subtotal">
                        <td>
                          {t('finance.subtotal')}
                          {doctorBalancesSearch
                            ? ` (${t('finance.filteredSubtotal', { count: doctorBalances.length })})`
                            : ''}
                        </td>
                        <td className="text-muted">—</td>
                        {user?.role === 'OWNER' && <td className="text-muted">—</td>}
                        <td style={{ textAlign: 'center' }}>
                          <span className="fin-chip fin-chip--blue">{doctorBalancesSubtotal.totalOrders}</span>
                        </td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {formatCurrency(doctorBalancesSubtotal.totalQuoted)}
                        </td>
                        <td style={{ color: 'var(--success)', fontVariantNumeric: 'tabular-nums' }}>
                          {formatCurrency(doctorBalancesSubtotal.totalPaid)}
                        </td>
                        <td
                          style={{
                            color: doctorBalancesSubtotal.totalOutstanding > 0 ? 'var(--danger)' : 'var(--success)',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {formatCurrency(doctorBalancesSubtotal.totalOutstanding)}
                        </td>
                        <td
                          style={{
                            color:
                              doctorBalancesSubtotal.totalCompletedOutstanding > 0 ? '#D97706' : 'var(--text-muted)',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {formatCurrency(doctorBalancesSubtotal.totalCompletedOutstanding)}
                        </td>
                        <td style={{ textAlign: 'center' }} className="text-muted">—</td>
                        <td style={{ textAlign: 'right' }} className="text-muted">—</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <Pagination
                  currentPage={docBalancesPage}
                  totalItems={doctorBalances.length}
                  pageSize={DOC_BALANCES_PAGE_SIZE}
                  onPageChange={setDocBalancesPage}
                />
              </div>
            )}
          </section>
        </>
      )}

      {/* ═══════════════════════════════════════════════════════════
          TAB 3: DOCTOR LISTS (WO TABLE + MODAL STYLE)
         ═══════════════════════════════════════════════════════════ */}
      {activeFinanceTab === 'DOCTOR_LISTS' && (
        <>
          {/* 4 KPI Cards */}
          <div className="fin-kpi-grid fin-kpi-grid--4">
            <div className="fin-kpi-card">
              <div className="fin-kpi-card__top">
                <span className="fin-kpi-card__label">
                  {t('finance.quotedRevenue', { defaultValue: 'Quoted (Revenue)' })}
                </span>
                <div className="fin-kpi-card__icon fin-kpi-card__icon--blue">
                  <TrendingUp size={15} />
                </div>
              </div>
              <div className="fin-kpi-card__mid">
                <span className="fin-kpi-card__value">{formatCurrency(doctorListsSummary.totalQuoted)}</span>
              </div>
              <div className="fin-kpi-card__footer">
                <span>{t('finance.doctorLists', { defaultValue: 'Doctor Lists' })}</span>
                <strong>{doctorListsSummary.totalLists}</strong>
              </div>
            </div>

            <div className="fin-kpi-card">
              <div className="fin-kpi-card__top">
                <span className="fin-kpi-card__label">
                  {t('finance.totalCollected', { defaultValue: 'Total Collected' })}
                </span>
                <div className="fin-kpi-card__icon fin-kpi-card__icon--emerald">
                  <Coins size={15} />
                </div>
              </div>
              <div className="fin-kpi-card__mid">
                <span className="fin-kpi-card__value">{formatCurrency(doctorListsSummary.totalPaid)}</span>
              </div>
              <div className="fin-kpi-card__footer">
                <span className="fin-chip fin-chip--emerald">
                  {t('finance.collectionShare', {
                    pct: docListsCollectedPct.toFixed(1),
                    defaultValue: `${docListsCollectedPct.toFixed(1)}% collected`,
                  })}
                </span>
              </div>
            </div>

            <div className="fin-kpi-card">
              <div className="fin-kpi-card__top">
                <span className="fin-kpi-card__label">
                  {t('finance.totalOutstandingBal', { defaultValue: 'Total Outstanding Balance' })}
                </span>
                <div className="fin-kpi-card__icon fin-kpi-card__icon--rose">
                  <AlertCircle size={15} />
                </div>
              </div>
              <div className="fin-kpi-card__mid">
                <span className="fin-kpi-card__value fin-kpi-card__value--danger">
                  {formatCurrency(doctorListsSummary.totalOutstanding)}
                </span>
              </div>
              <div className="fin-kpi-card__footer">
                <span className="fin-chip fin-chip--rose">
                  {t('finance.listsWithPendingChip', {
                    count: doctorListsSummary.listsWithPending,
                    defaultValue: `${doctorListsSummary.listsWithPending} with pending`,
                  })}
                </span>
              </div>
            </div>

            <div className="fin-kpi-card">
              <div className="fin-kpi-card__top">
                <span className="fin-kpi-card__label">
                  {t('finance.completedWOOutstanding', { defaultValue: 'Completed WO Outstanding' })}
                </span>
                <div className="fin-kpi-card__icon fin-kpi-card__icon--amber">
                  <CheckCircle2 size={15} />
                </div>
              </div>
              <div className="fin-kpi-card__mid">
                <span
                  className={`fin-kpi-card__value ${
                    doctorListsSummary.totalCompletedOutstanding > 0 ? 'fin-kpi-card__value--amber' : ''
                  }`}
                >
                  {formatCurrency(doctorListsSummary.totalCompletedOutstanding)}
                </span>
              </div>
              <div className="fin-kpi-card__footer">
                <span>{t('finance.completedReadyToCollect', { defaultValue: 'Ready for collection' })}</span>
                <strong>{docListsCompletedSharePct.toFixed(1)}%</strong>
              </div>
            </div>
          </div>

          {/* Doctor Lists Table Panel */}
          <section className="fin-panel">
            <div className="fin-panel__header">
              <div className="fin-panel__title-wrap">
                <div className="fin-panel__icon fin-panel__icon--violet">
                  <ListFilter size={17} />
                </div>
                <div>
                  <h2 className="fin-panel__title">
                    <span>{t('finance.doctorLists', { defaultValue: 'Doctor Lists' })}</span>
                    <span className="fin-chip fin-chip--violet">{filteredDoctorLists.length}</span>
                  </h2>
                  <p className="fin-panel__subtitle">
                    {t('finance.doctorListsSubtitle', {
                      defaultValue: 'Financial report and balance summaries grouped by doctor lists',
                    })}
                  </p>
                </div>
              </div>

              <div className="fin-table-controls">
                <div className="fin-search-box">
                  <Search size={15} className="fin-search-box__icon" />
                  <input
                    type="text"
                    className="fin-search-box__input"
                    placeholder={t('finance.searchDoctorLists', { defaultValue: 'Search doctor lists...' })}
                    value={doctorListsSearch}
                    onChange={(e) => setDoctorListsSearch(e.target.value)}
                  />
                  {doctorListsSearch && (
                    <button
                      type="button"
                      className="fin-search-box__clear"
                      onClick={() => setDoctorListsSearch('')}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {doctorListsLoading ? (
              <div className="fin-empty-box">
                <Loader2 size={28} className="spinner" style={{ color: '#2563EB' }} />
                <p>{t('common.loading')}</p>
              </div>
            ) : filteredDoctorLists.length === 0 ? (
              <div className="fin-empty-box">
                <ListFilter size={32} style={{ opacity: 0.35 }} />
                <h4>
                  {t('finance.noDoctorListsFound', {
                    defaultValue: 'No doctor lists found matching filters.',
                  })}
                </h4>
              </div>
            ) : (
              <div className="data-table-wrap">
                <div className="data-table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t('finance.listName', { defaultValue: 'List Name' })}</th>
                        <th style={{ textAlign: 'center' }}>{t('finance.members', { defaultValue: 'Members' })}</th>
                        {user?.role === 'OWNER' && <th>{t('common.branch')}</th>}
                        <th style={{ textAlign: 'center' }}>{t('finance.totalOrders', { defaultValue: 'Total Orders' })}</th>
                        <th>{t('finance.quoted')}</th>
                        <th>{t('finance.collected')}</th>
                        <th>{t('finance.totalOutstanding', { defaultValue: 'Total Outstanding' })}</th>
                        <th>{t('finance.completedWOOutstanding', { defaultValue: 'Completed WO Outstanding' })}</th>
                        <th style={{ textAlign: 'center' }}>{t('common.status')}</th>
                        <th style={{ textAlign: 'right' }}>{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedDoctorLists.map((list) => {
                        const hasBalance = list.totalOutstanding > 0;
                        return (
                          <tr key={list.id}>
                            <td>
                              <div className="cell-primary">
                                <div className="cell-avatar">
                                  <ListFilter size={15} />
                                </div>
                                <div style={{ minWidth: 0 }}>
                                  <span className="cell-primary__name">{list.name}</span>
                                  {list.description && (
                                    <span
                                      className="cell-primary__meta"
                                      style={{ maxWidth: '260px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                      title={list.description}
                                    >
                                      {list.description}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <span
                                className="fin-chip fin-chip--violet"
                                style={{ cursor: 'help' }}
                                title={list.memberDetails
                                  .map((m) => `• ${m.doctorName} ${m.clinicName ? `(${m.clinicName})` : ''}`)
                                  .join('\n')}
                              >
                                {list.membersCount} {t('finance.members', { defaultValue: 'Doctors' })}
                              </span>
                            </td>
                            {user?.role === 'OWNER' && (
                              <td>
                                <span className="cell-branch">{list.branchName}</span>
                              </td>
                            )}
                            <td style={{ textAlign: 'center' }}>
                              <span className="fin-chip fin-chip--blue">{list.totalOrders}</span>
                            </td>
                            <td style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                              {formatCurrency(list.totalQuoted)}
                            </td>
                            <td style={{ color: 'var(--success)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                              {formatCurrency(list.totalPaid)}
                            </td>
                            <td
                              style={{
                                fontWeight: 800,
                                fontVariantNumeric: 'tabular-nums',
                                color: hasBalance ? 'var(--danger)' : 'var(--success)',
                              }}
                            >
                              {formatCurrency(hasBalance ? list.totalOutstanding : 0)}
                            </td>
                            <td
                              style={{
                                fontWeight: 700,
                                fontVariantNumeric: 'tabular-nums',
                                color: (list.totalCompletedOutstanding || 0) > 0 ? '#D97706' : 'var(--text-muted)',
                              }}
                            >
                              {formatCurrency(list.totalCompletedOutstanding || 0)}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              {hasBalance ? (
                                <span
                                  className="wo-status-badge"
                                  style={{ backgroundColor: 'rgba(245, 158, 11, 0.12)', color: '#D97706' }}
                                >
                                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#F59E0B' }} />
                                  {list.pendingDoctorsCount} {t('workOrders.pending')}
                                </span>
                              ) : (
                                <span
                                  className="wo-status-badge"
                                  style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                                >
                                  <Check size={12} strokeWidth={2.5} />
                                  {t('financePage.settled', { defaultValue: 'Settled' })}
                                </span>
                              )}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                type="button"
                                className="btn-action btn-action--view"
                                onClick={() => setSelectedDoctorListBreakdown(list)}
                              >
                                <FileText size={14} />
                                <span>{t('finance.viewListBreakdown', { defaultValue: 'View Breakdown' })}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="fin-table-subtotal">
                        <td>
                          {t('finance.subtotal')}
                          {doctorListsSearch
                            ? ` (${t('finance.filteredSubtotal', { count: filteredDoctorLists.length })})`
                            : ''}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="fin-chip fin-chip--violet">{doctorListsSubtotal.totalMembers}</span>
                        </td>
                        {user?.role === 'OWNER' && <td className="text-muted">—</td>}
                        <td style={{ textAlign: 'center' }}>
                          <span className="fin-chip fin-chip--blue">{doctorListsSubtotal.totalOrders}</span>
                        </td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {formatCurrency(doctorListsSubtotal.totalQuoted)}
                        </td>
                        <td style={{ color: 'var(--success)', fontVariantNumeric: 'tabular-nums' }}>
                          {formatCurrency(doctorListsSubtotal.totalPaid)}
                        </td>
                        <td
                          style={{
                            color: doctorListsSubtotal.totalOutstanding > 0 ? 'var(--danger)' : 'var(--success)',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {formatCurrency(doctorListsSubtotal.totalOutstanding)}
                        </td>
                        <td
                          style={{
                            color:
                              doctorListsSubtotal.totalCompletedOutstanding > 0 ? '#D97706' : 'var(--text-muted)',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {formatCurrency(doctorListsSubtotal.totalCompletedOutstanding)}
                        </td>
                        <td style={{ textAlign: 'center' }} className="text-muted">—</td>
                        <td style={{ textAlign: 'right' }} className="text-muted">—</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <Pagination
                  currentPage={doctorListsPage}
                  totalItems={filteredDoctorLists.length}
                  pageSize={DOCTOR_LISTS_PAGE_SIZE}
                  onPageChange={setDoctorListsPage}
                />
              </div>
            )}
          </section>
        </>
      )}

      {/* ═══════════════════════════════════════════════════════════
          DOCTOR LIST BREAKDOWN MODAL (WO MODAL & TABLE DESIGN)
         ═══════════════════════════════════════════════════════════ */}
      {selectedDoctorListBreakdown && (
        <div className="modal-overlay" onClick={() => setSelectedDoctorListBreakdown(null)}>
          <div className="modal modal--xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal__header" style={{ paddingBottom: '1rem', borderBottom: '1px solid var(--border)' }}>
              <div className="fin-panel__title-wrap">
                <div className="fin-panel__icon fin-panel__icon--violet">
                  <ListFilter size={18} />
                </div>
                <div>
                  <h3 className="modal__title">{selectedDoctorListBreakdown.name}</h3>
                  {selectedDoctorListBreakdown.description && (
                    <p className="modal__subtitle">{selectedDoctorListBreakdown.description}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="modal__close"
                onClick={() => setSelectedDoctorListBreakdown(null)}
                aria-label={t('common.close', { defaultValue: 'Close' })}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal__body">
              <div className="fin-modal-strip">
                <div>
                  <div className="fin-modal-strip__label">{t('finance.quotedRevenue', { defaultValue: 'Total Quoted' })}</div>
                  <div className="fin-modal-strip__value">{formatCurrency(selectedDoctorListBreakdown.totalQuoted)}</div>
                </div>
                <div>
                  <div className="fin-modal-strip__label">{t('finance.totalCollected', { defaultValue: 'Total Collected' })}</div>
                  <div className="fin-modal-strip__value" style={{ color: 'var(--success)' }}>
                    {formatCurrency(selectedDoctorListBreakdown.totalPaid)}
                  </div>
                </div>
                <div>
                  <div className="fin-modal-strip__label">
                    {t('finance.totalOutstandingBal', { defaultValue: 'Outstanding Balance' })}
                  </div>
                  <div
                    className="fin-modal-strip__value"
                    style={{ color: selectedDoctorListBreakdown.totalOutstanding > 0 ? 'var(--danger)' : 'var(--success)' }}
                  >
                    {formatCurrency(selectedDoctorListBreakdown.totalOutstanding)}
                  </div>
                </div>
                <div>
                  <div className="fin-modal-strip__label">
                    {t('finance.completedWOOutstanding', { defaultValue: 'Completed WO Outstanding' })}
                  </div>
                  <div
                    className="fin-modal-strip__value"
                    style={{
                      color: (selectedDoctorListBreakdown.totalCompletedOutstanding || 0) > 0 ? '#D97706' : 'var(--text-muted)',
                    }}
                  >
                    {formatCurrency(selectedDoctorListBreakdown.totalCompletedOutstanding || 0)}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
                <h4 style={{ fontSize: '0.9375rem', fontWeight: 700, margin: 0, color: 'var(--text-heading)' }}>
                  {t('finance.listMembersBreakdown', {
                    name: selectedDoctorListBreakdown.name,
                    defaultValue: 'Member Doctors and Balances',
                  })}
                </h4>

                {selectedDoctorListBreakdown.memberDetails.length === 0 ? (
                  <div className="fin-empty-box">
                    <Users size={28} style={{ opacity: 0.35 }} />
                    <p>{t('doctors.lists.noDoctorsInList', { defaultValue: 'No doctors assigned to this list yet.' })}</p>
                  </div>
                ) : (
                  <div className="data-table-wrap">
                    <div className="fin-modal-table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>{t('workOrders.doctor')}</th>
                            <th>{t('doctors.clinic')}</th>
                            <th style={{ textAlign: 'center' }}>{t('finance.totalOrders', { defaultValue: 'Orders' })}</th>
                            <th>{t('finance.quoted')}</th>
                            <th>{t('finance.collected')}</th>
                            <th>{t('finance.totalOutstanding', { defaultValue: 'Total Outstanding' })}</th>
                            <th>{t('finance.completedWOOutstanding', { defaultValue: 'Completed WO Outstanding' })}</th>
                            <th style={{ textAlign: 'right' }}>{t('common.actions')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedDoctorListBreakdown.memberDetails.map((m) => {
                            const hasBal = m.pendingBalance > 0;
                            return (
                              <tr key={m.memberId || m.doctorId}>
                                <td>
                                  <div className="cell-primary">
                                    <div className="cell-avatar" style={{ width: '30px', height: '30px', fontSize: '0.72rem' }}>
                                      {getInitials(m.doctorName)}
                                    </div>
                                    <div>
                                      <span className="cell-primary__name" style={{ fontSize: '0.8125rem' }}>
                                        {m.doctorName}
                                      </span>
                                      {m.phone && <span className="cell-primary__meta">{m.phone}</span>}
                                    </div>
                                  </div>
                                </td>
                                <td>
                                  <span className="cell-branch">{m.clinicName || '—'}</span>
                                </td>
                                <td style={{ textAlign: 'center' }}>
                                  <span className="fin-chip fin-chip--blue">{m.totalOrders}</span>
                                </td>
                                <td style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                  {formatCurrency(m.totalQuoted)}
                                </td>
                                <td style={{ color: 'var(--success)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                  {formatCurrency(m.totalPaid)}
                                </td>
                                <td
                                  style={{
                                    fontWeight: 800,
                                    fontVariantNumeric: 'tabular-nums',
                                    color: hasBal ? 'var(--danger)' : 'var(--success)',
                                  }}
                                >
                                  {formatCurrency(m.pendingBalance)}
                                </td>
                                <td
                                  style={{
                                    fontWeight: 700,
                                    fontVariantNumeric: 'tabular-nums',
                                    color: (m.completedOutstanding || 0) > 0 ? '#D97706' : 'var(--text-muted)',
                                  }}
                                >
                                  {formatCurrency(m.completedOutstanding || 0)}
                                </td>
                                <td style={{ textAlign: 'right' }}>
                                  {m.rawBalanceItem ? (
                                    <button
                                      type="button"
                                      className="btn-action btn-action--view"
                                      onClick={() => {
                                        if (!m.rawBalanceItem) return;
                                        setSelectedDoctorStatement(m.rawBalanceItem);
                                        setStatementTab(m.rawBalanceItem.pendingBalance > 0 ? 'UNPAID' : 'ALL');
                                      }}
                                    >
                                      <FileText size={13} />
                                      <span>{t('finance.viewStatement', { defaultValue: 'View Orders' })}</span>
                                    </button>
                                  ) : (
                                    <span className="text-muted">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              <div className="modal__footer">
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setSelectedDoctorListBreakdown(null)}
                >
                  {t('common.close', { defaultValue: 'Close' })}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════
          DOCTOR STATEMENT MODAL (WO MODAL & TABLE DESIGN)
         ═══════════════════════════════════════════════════════════ */}
      {selectedDoctorStatement && (
        <div className="modal-overlay" onClick={() => setSelectedDoctorStatement(null)}>
          <div className="modal modal--xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal__header" style={{ paddingBottom: '1rem', borderBottom: '1px solid var(--border)' }}>
              <div className="fin-panel__title-wrap">
                <div className="fin-panel__icon fin-panel__icon--blue">
                  <Users size={18} />
                </div>
                <div>
                  <h3 className="modal__title">{selectedDoctorStatement.doctorName}</h3>
                  {selectedDoctorStatement.clinicName && (
                    <p className="modal__subtitle">{selectedDoctorStatement.clinicName}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="modal__close"
                onClick={() => setSelectedDoctorStatement(null)}
                aria-label={t('common.close', { defaultValue: 'Close' })}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal__body">
              <div className="fin-modal-strip">
                <div>
                  <div className="fin-modal-strip__label">{t('finance.quotedRevenue', { defaultValue: 'Total Quoted' })}</div>
                  <div className="fin-modal-strip__value">{formatCurrency(selectedDoctorStatement.totalQuoted)}</div>
                </div>
                <div>
                  <div className="fin-modal-strip__label">{t('finance.totalCollected', { defaultValue: 'Total Collected' })}</div>
                  <div className="fin-modal-strip__value" style={{ color: 'var(--success)' }}>
                    {formatCurrency(selectedDoctorStatement.totalPaid)}
                  </div>
                </div>
                <div>
                  <div className="fin-modal-strip__label">
                    {t('finance.totalOutstandingBal', { defaultValue: 'Outstanding Balance' })}
                  </div>
                  <div
                    className="fin-modal-strip__value"
                    style={{ color: selectedDoctorStatement.pendingBalance > 0 ? 'var(--danger)' : 'var(--success)' }}
                  >
                    {formatCurrency(selectedDoctorStatement.pendingBalance)}
                  </div>
                </div>
                <div>
                  <div className="fin-modal-strip__label">
                    {t('finance.completedWOOutstanding', { defaultValue: 'Completed WO Outstanding' })}
                  </div>
                  <div
                    className="fin-modal-strip__value"
                    style={{
                      color: (selectedDoctorStatement.completedOutstanding || 0) > 0 ? '#D97706' : 'var(--text-muted)',
                    }}
                  >
                    {formatCurrency(selectedDoctorStatement.completedOutstanding || 0)}
                  </div>
                </div>
              </div>

              <div className="fin-tabs-track" style={{ alignSelf: 'flex-start' }}>
                <button
                  type="button"
                  className={`fin-tab-btn ${statementTab === 'UNPAID' ? 'fin-tab-btn--active' : ''}`}
                  onClick={() => setStatementTab('UNPAID')}
                >
                  <span>{t('workOrders.pending')}</span>
                  <span className="fin-tab-count fin-tab-count--rose">
                    {selectedDoctorStatement.unpaidOrdersCount}
                  </span>
                </button>
                <button
                  type="button"
                  className={`fin-tab-btn ${statementTab === 'ALL' ? 'fin-tab-btn--active' : ''}`}
                  onClick={() => setStatementTab('ALL')}
                >
                  <span>{t('common.all')}</span>
                  <span className="fin-tab-count fin-tab-count--blue">{selectedDoctorStatement.totalOrders}</span>
                </button>
              </div>

              {(() => {
                const listToDisplay =
                  statementTab === 'UNPAID'
                    ? selectedDoctorStatement.pendingWorkOrders
                    : selectedDoctorStatement.allWorkOrders;

                if (listToDisplay.length === 0) {
                  return (
                    <div className="fin-empty-box">
                      <CheckCircle2 size={30} style={{ color: 'var(--success)' }} />
                      <p style={{ fontWeight: 600 }}>
                        {t('finance.noPendingWOs', { defaultValue: 'No work orders with pending balance.' })}
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="data-table-wrap">
                    <div className="fin-modal-table-scroll">
                      <table className="data-table">
                        <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                          <tr>
                            <th>{t('workOrders.folio')}</th>
                            <th>{t('workOrders.patient')}</th>
                            <th>{t('workOrders.status', { defaultValue: 'WO Status' })}</th>
                            <th>{t('finance.quoted')}</th>
                            <th>{t('finance.collected')}</th>
                            <th>{t('finance.outstanding')}</th>
                            <th style={{ textAlign: 'right' }}>{t('common.actions')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {listToDisplay.map((wo) => {
                            const badgeStyle = WO_STATUS_BADGE_MAP[wo.status] || WO_STATUS_BADGE_MAP.CREATED;
                            return (
                              <tr key={wo.id}>
                                <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{wo.folioNumber}</td>
                                <td>
                                  <span className="cell-primary__name" style={{ fontSize: '0.8125rem' }}>
                                    {wo.patient || '—'}
                                  </span>
                                </td>
                                <td>
                                  <span
                                    className="wo-status-badge"
                                    style={{ backgroundColor: badgeStyle.bg, color: badgeStyle.color }}
                                  >
                                    <span
                                      style={{
                                        width: '6px',
                                        height: '6px',
                                        borderRadius: '50%',
                                        backgroundColor: badgeStyle.dot,
                                      }}
                                    />
                                    {woStatusLabels[wo.status] || wo.status}
                                  </span>
                                </td>
                                <td style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                  {formatCurrency(wo.totalQuote)}
                                </td>
                                <td style={{ color: 'var(--success)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                  {formatCurrency(wo.initialPayment)}
                                </td>
                                <td
                                  style={{
                                    fontWeight: 800,
                                    fontVariantNumeric: 'tabular-nums',
                                    color: wo.balance > 0 ? 'var(--danger)' : 'var(--success)',
                                  }}
                                >
                                  {formatCurrency(wo.balance)}
                                </td>
                                <td style={{ textAlign: 'right' }}>
                                  {wo.balance > 0 ? (
                                    <button
                                      type="button"
                                      className="btn-action btn-action--success"
                                      onClick={() => handleStatementMarkAsPaid(wo)}
                                      disabled={statementProcessingId === wo.id}
                                    >
                                      {statementProcessingId === wo.id ? (
                                        <>
                                          <Loader2 size={12} className="spinner" />
                                          <span>{t('common.saving')}</span>
                                        </>
                                      ) : (
                                        <>
                                          <CreditCard size={12} />
                                          <span>{t('workOrders.markAsPaid')}</span>
                                        </>
                                      )}
                                    </button>
                                  ) : (
                                    <span
                                      className="wo-status-badge"
                                      style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                                    >
                                      <Check size={12} strokeWidth={2.5} />
                                      {t('financePage.settled', { defaultValue: 'Settled' })}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

              <div className="modal__footer">
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setSelectedDoctorStatement(null)}
                >
                  {t('common.close', { defaultValue: 'Close' })}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
